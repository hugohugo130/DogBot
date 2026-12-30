import fsp from "fs/promises";
import path from "path";
import util from "util";
import {
    type ClientEvents,
} from "discord.js";
import {
    pathToFileURL,
} from "node:url";

import {
    readdir,
} from "./file.js";
import {
    get_logger,
    isLoggerDebug,
} from "./logger.js";
import {
    startProgress,
    updateProgress,
    clearProgress,
    finishProgress,
} from "./progress.ts";
import {
    cogsFolder,
} from "./config.ts";
import {
    get_message_jump_url,
} from "./discord.ts";
import DogClient from "./customs/client.js";

const extensions: string[] = [".js", ".ts"];
const load_skiplist: string[] = [];
const logger = get_logger();

type AsyncPredicate<T> = (
    value: T,
    index: number,
    array: readonly T[]
) => boolean | Promise<boolean>;

export const asyncFilter = async <T>(
    arr: readonly T[],
    predicate: AsyncPredicate<T>
): Promise<T[]> => {
    const results = await Promise.all(arr.map(predicate));
    return arr.filter((_value, index) => results[index]);
};

async function load_cog(
    client: DogClient,
    cog: {
        name: keyof ClientEvents;
        execute: (client: DogClient, ...args: unknown[]) => PromiseLike<unknown>;
        once?: boolean;
    },
    itemPath: string,
): Promise<number> {
    async function run_execute(...args: unknown[]): Promise<void> {
        try {
            await cog.execute(client, ...args);
        } catch (err) {
            const errorStack = util.inspect(err, { depth: null });
            if (errorStack.includes("Unknown Interaction")) return;

            const jump_url = get_message_jump_url(args[0]);
            const msg = `執行 ${itemPath} 時發生錯誤: ${errorStack}`;

            clearProgress();
            logger.error(msg, jump_url ? { jump_url } : undefined);
        };
    };

    if (!Object.hasOwn(cog, "execute")) {
        clearProgress();
        logger.warn(`找不到 cog ${itemPath} 的 execute 屬性`);
        return 0;
    };

    if (cog.name) {
        const event_name = cog.name;
        const once = cog.once ?? false;

        if (once) client.once(event_name, run_execute);
        else client.on(event_name, run_execute);

        if (!client.eventListeners.has(event_name)) {
            client.eventListeners.set(event_name, new Set());
        };

        client.eventListeners.get(event_name)!.add(run_execute);
    } else {
        await run_execute(client);
    };

    return 1;
};

async function collect_cog_candidates(): Promise<{ relativePath: string, itemPath: string }[]> {
    const items = await readdir(cogsFolder, {
        recursive: true,
        encoding: "utf-8",
    });

    const candidates: { relativePath: string, itemPath: string }[] = [];
    for (const relativePath of items) {
        const parts = relativePath.split(path.sep);
        if (parts.some((p) => load_skiplist.includes(p))) continue;
        if (!extensions.some((ext) => relativePath.endsWith(ext))) continue;

        const itemPath = path.join(cogsFolder, relativePath);
        const stat = await fsp.stat(itemPath);
        if (!stat.isFile()) continue;

        candidates.push({ relativePath, itemPath });
    };

    return candidates;
}

/**
 * 預先匯入所有 cog 模組，不註冊任何 handler。
 * 任一匯入失敗即回報失敗，呼叫端應保留既有 handler 不拆。
 */
export async function preflight_cogs(): Promise<{ ok: boolean, modules: Map<string, unknown>, errors: string[] }> {
    const candidates = await collect_cog_candidates();
    const modules = new Map<string, unknown>();
    const errors: string[] = [];

    for (const { itemPath } of candidates) {
        try {
            const cogUrl = pathToFileURL(itemPath).href;
            modules.set(itemPath, await import(cogUrl));
        } catch (err) {
            errors.push(itemPath);
            logger.error(`預檢加載 ${itemPath} 時發生錯誤: ${util.inspect(err, { depth: null })}`);
        };
    };

    return { ok: errors.length === 0, modules, errors };
}

export async function load_cogs(client: DogClient, quiet: boolean = false, options: { preimported?: Map<string, unknown> } = {}): Promise<number> {
    try {
        const candidates = options.preimported
            ? [...options.preimported.keys()].map((itemPath) => ({ relativePath: itemPath.replace(cogsFolder, "").replace(/^[/\\]/, ""), itemPath }))
            : await collect_cog_candidates();

        if (!quiet && !isLoggerDebug()) startProgress("cogs");

        let loaded = 0;

        for (const { relativePath, itemPath } of candidates) {
            try {
                const cog = options.preimported?.get(itemPath);
                if (cog !== undefined) {
                    const success = await load_cog(client, cog as Parameters<typeof load_cog>[1], itemPath);
                    if (!success) continue;
                    loaded++;
                    if (!quiet) {
                        if (isLoggerDebug()) {
                            logger.info(`✅ Loaded ${relativePath}`);
                        } else {
                            updateProgress(`Loaded ${loaded}/${candidates.length}: ${relativePath}`);
                        };
                    };
                    continue;
                };

                const cogUrl = pathToFileURL(itemPath).href;
                // 因為有 hotreload_loader，所以import不需要加 update?= 來停用緩存
                const imported = await import(cogUrl);
                const success = await load_cog(client, imported as Parameters<typeof load_cog>[1], itemPath);
                if (!success) continue;

                loaded++;
                if (!quiet) {
                    if (isLoggerDebug()) {
                        logger.info(`✅ Loaded ${relativePath}`);
                    } else {
                        updateProgress(`Loaded ${loaded}/${candidates.length}: ${relativePath}`);
                    };
                };
            } catch (err) {
                clearProgress();
                logger.error(`加載 ${itemPath} 時發生錯誤: ${util.inspect(err, { depth: null })}`);
            };
        };

        return loaded;
    } catch (error) {
        clearProgress();
        logger.error(`加載程式碼(cogs)時出錯:\n${util.inspect(error, { depth: null })}`);
        return 0;
    } finally {
        finishProgress();
    };
};
