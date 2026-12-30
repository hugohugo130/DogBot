import path from "path";
import util from "util";
import {
    readdir,
} from "node:fs/promises";
import {
    pathToFileURL,
} from "node:url";

import {
    wait_for_client,
} from "./wait_for_client.js";
import {
    asleep,
} from "./sleep.js";
import {
    get_logger,
} from "./logger.js";
import {
    scheduleFolder,
} from "./config.ts";
import {
    exists,
} from "./file.js";
import DogClient from "./customs/client.js";

const logger = get_logger({ nodc: true });
const exts = /\.(?:js|mjs|cjs|ts|mts|cts)$/i; // 不能有g和y flag

const UNIT_MS = {
    ms: 1, s: 1000, sec: 1000, m: 60000, min: 60000, h: 3600000, hr: 3600000,
} as const;
type Unit = keyof typeof UNIT_MS;

interface Schedule {
    name: string;
    file: string;
    interval: number;
    execute: (client: DogClient) => unknown;
    timeout: number | undefined;
    enabled: boolean;
    runCount: number;
    errorCount: number;
    lastRunAt: number | null;
    lastDurationMs: number | null;
    lastError: unknown;
};

/** 支援 "500ms" / "30s" / "5m" / "1h" 或毫秒數字 */
function parseInterval(value: unknown) {
    if (typeof value === "number") {
        return Number.isFinite(value) && value > 0 ? value : null;
    };

    if (typeof value === "string") {
        const m = value.trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|m|min|h|hr)?$/i);
        if (!m) return null;
        const num = parseFloat(m[1]);
        const unit = (m[2] || "ms").toLowerCase() as Unit;
        const mult = UNIT_MS[unit];
        const ms = num * mult;
        return Number.isFinite(ms) && ms > 0 ? ms : null;
    };

    return null;
};

/** 遞迴掃描排程檔 */
async function discoverScheduleFiles(dir: string) {
    if (!(await exists(dir))) return [];

    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries
        .filter((e) => e.isFile() && exts.test(e.name))
        .map((e) => path.join(e.parentPath ?? dir, e.name))
        .sort();
};

export const getRunner = () => global.scheduleRunner;

export class ScheduleRunner {
    client: DogClient;
    schedules: Map<string, Schedule>;    // name -> meta (Schedule)
    timers: Map<string, NodeJS.Timeout>; // name -> timer (NodeJS.Timeout)
    running: Set<string>;
    activeRuns: Set<Promise<unknown>>;
    stopped: boolean;

    constructor(client: DogClient) {
        this.client = client;
        this.schedules = new Map();
        this.timers = new Map();
        this.running = new Set();
        this.activeRuns = new Set();
        this.stopped = false;
    };

    async load(files: string[], root = process.cwd()) {
        for (const file of files) {
            const name = path.relative(root, file).replace(/\\/g, "/");
            try {
                const mod = await import(pathToFileURL(file).href);
                const config = (mod.default && typeof mod.default.execute === "function")
                    ? mod.default : mod;

                const interval = parseInterval(config.interval);
                if (interval === null) {
                    logger.warn(`排程 ${name} 沒有有效的 interval，跳過`);
                    continue;
                };

                if (typeof config.execute !== "function") {
                    logger.warn(`排程 ${name} 沒有 export execute，跳過`);
                    continue;
                };

                this.schedules.set(name, {
                    name, file, interval,
                    execute: config.execute,
                    timeout: typeof config.timeout === "number" ? config.timeout : undefined,
                    enabled: config.enabled !== false,
                    runCount: 0,
                    errorCount: 0,
                    lastRunAt: null,
                    lastDurationMs: null,
                    lastError: null,
                });
            } catch (err) {
                logger.error(`載入排程 ${name} 失敗: ${util.inspect(err, { depth: null })}`);
            };
        };

        return this.schedules.size;
    };

    start() {
        if (this.stopped) return;
        for (const meta of this.schedules.values()) {
            if (meta.enabled) this.#tick(meta);
        };
    };

    stop() {
        this.stopped = true;
        for (const id of this.timers.values()) clearTimeout(id);
        this.timers.clear();
    };

    async stopAndWait(graceMs = 5000) {
        this.stop();
        const deadline = Date.now() + graceMs;
        while ((
            this.running.size > 0
            || this.activeRuns.size > 0
        ) && Date.now() < deadline) await asleep(50);
    };

    status() {
        return [...this.schedules.values()].map((m) => ({
            name: m.name,
            interval: m.interval,
            enabled: m.enabled,
            running: this.running.has(m.name),
            runCount: m.runCount,
            errorCount: m.errorCount,
            lastRunAt: m.lastRunAt,
            lastDurationMs: m.lastDurationMs,
            lastError: m.lastError,
        }));
    };

    #scheduleNext(meta: Schedule) {
        if (this.stopped) return;
        const id = setTimeout(() => this.#tick(meta), meta.interval);
        this.timers.set(meta.name, id);
    };

    async #tick(meta: Schedule) {
        if (this.stopped || this.running.has(meta.name)) return;

        const runStart = Date.now();
        this.running.add(meta.name);
        meta.runCount++;

        let timeoutHandle: NodeJS.Timeout | undefined;
        let timedOut = false;
        const run = Promise.resolve().then(() => meta.execute(this.client));
        this.activeRuns.add(run);
        try {
            if (meta.timeout) {
                try {
                    await Promise.race([
                        run,
                        new Promise((_, rej) => {
                            timeoutHandle = setTimeout(
                                () => rej(new Error(`執行超時 (${meta.timeout}ms)`)),
                                meta.timeout,
                            );
                        }),
                    ]);
                } catch (err) {
                    // 逾時：不等待底層任務結束（無法取消），改為在 finally 保留
                    // running / activeRuns 直到其實際結束後才解除並排下次
                    timedOut = true;
                    throw err;
                };
            } else {
                await run;
            };

            meta.lastError = null;
        } catch (err) {
            meta.errorCount++;
            meta.lastError = String(err);
            logger.error(`[${meta.name}] 執行錯誤: ${util.inspect(err, { depth: null })}`);
        } finally {
            if (timeoutHandle) clearTimeout(timeoutHandle);
            if (timedOut) {
                // 逾時任務仍在執行：不解除 running / activeRuns，也不排下一次
                // 等其實際結束後才解除並排下次，避免重疊執行
                const cleanup = () => {
                    meta.lastRunAt = Date.now();
                    meta.lastDurationMs = Date.now() - runStart;
                    this.activeRuns.delete(run);
                    this.running.delete(meta.name);
                    if (!this.stopped) this.#scheduleNext(meta);
                };
                run.then(cleanup, cleanup);
            } else {
                meta.lastRunAt = Date.now();
                meta.lastDurationMs = Date.now() - runStart;
                this.activeRuns.delete(run);
                this.running.delete(meta.name);
            };
        };

        if (this.stopped || timedOut) return;
        this.#scheduleNext(meta);
    };
};

/** 啟動排程系統 */
export async function run_schedule(
    client: DogClient | null = global._client,
    options: { dir?: string } = {}
): Promise<number> {
    if (!client) client = await wait_for_client();
    const dir = options.dir ?? scheduleFolder;

    if (global.scheduleRunner) {
        // 換 runner 前等待舊任務結束，但以有限寬限上限（預設 5 秒）避免永久卡死
        // 仍在執行的舊任務會被其 running / activeRuns 守衛阻擋重入
        await global.scheduleRunner.stopAndWait();
    };

    const files = await discoverScheduleFiles(dir);
    const runner = new ScheduleRunner(client);
    const count = await runner.load(files, dir);
    runner.start();
    global.scheduleRunner = runner;

    return count;
};
