import net from "node:net";
import dns from "node:dns/promises";

import {
    asleep,
} from "./sleep.js";
import {
    getConnectionStringDomainPort,
} from "./db/db.ts";

type TcpTarget = {
    readonly host: string;
    readonly port: number;
};

interface IsOnlineOptions {
    /** 整體超時（毫秒）*/
    readonly timeoutMs?: number;
    /** 要 TCP 探測的目標 */
    readonly tcpTargets?: readonly TcpTarget[];
    /** 要經 c-ares 解析的主機名稱。 */
    readonly dnsNames?: readonly string[];
};

// #region [config]

const DEFAULT_TIMEOUT_MS = 3000;

const DEFAULT_TCP_TARGETS = (): readonly TcpTarget[] => {
    const targets: TcpTarget[] = [
        { host: "1.1.1.1", port: 443 },                // Cloudflare DoH
        { host: "1.1.1.1", port: 53 },                 // Cloudflare DNS
        { host: "8.8.8.8", port: 53 },                 // Google DNS
        { host: "2606:4700:4700::1111", port: 443 },   // Cloudflare IPv6
    ];

    try {
        targets.push(getConnectionStringDomainPort());
    } catch {
        // 沒有 DATABASE_URL 或格式錯誤時，略過 DB 探測目標
    };

    return targets;
};

const DEFAULT_DNS_NAMES: readonly string[] = [
    "cloudflare.com",
    "google.com",
];

// #endregion [config]

/** 建立 TCP 連線；成功連上 => resolve，失敗或中止 => reject。 */
function tcpConnect(target: TcpTarget, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        if (signal.aborted) return reject(signal.reason);

        const socket = net.createConnection(target);
        const finish = (err?: unknown) => {
            signal.removeEventListener("abort", onAbort);
            socket.destroy();
            if (err) {
                reject(err);
            } else {
                resolve();
            };
        };
        const onAbort = () => finish(signal.reason);

        socket.once("connect", () => finish());
        socket.once("error", finish);
        signal.addEventListener("abort", onAbort, { once: true });
    });
};

/** 以 c-ares 做真實 DNS 查詢（不讀 /etc/hosts）；A 或 AAAA 任一成功即可。 */
async function dnsLookup(hostname: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw signal.reason;

    const query = Promise.any([dns.resolve4(hostname), dns.resolve6(hostname)]);
    void query.catch(() => { });

    await Promise.race([
        query,
        new Promise<never>((_, reject) => {
            signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
    ]);
};

/**
 * 檢查是否已連上網絡。
 *
 * 並行探測多個目標，任一成功即視為上線：
 *   1. TCP 連上公共 DNS（繞過本地 DNS 快取 / hosts 檔）
 *   2. 以 c-ares 做真實 DNS 解析（同樣忽略 hosts 檔）
 *
 * 任一成功 => 已連線；全部失敗或整體超時 => 離線。
 *
 * 注意：本函式僅做粗判，無法分辨 captive portal（連上 Wi-Fi 但需登入）、
 * 亦可能因嚴格防火牆、私網隔離或 DNS 被劫持而誤判。
 * 不應作為安全敏感決策的唯一依據。
 */
export async function isOnline(options: IsOnlineOptions = {}): Promise<boolean> {
    const {
        timeoutMs = DEFAULT_TIMEOUT_MS,
        tcpTargets = DEFAULT_TCP_TARGETS(),
        dnsNames = DEFAULT_DNS_NAMES,
    } = options;

    if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
        throw new RangeError("timeoutMs must be a positive safe integer");
    };

    if (tcpTargets.length === 0 && dnsNames.length === 0) {
        throw new Error("isOnline requires at least one probe target");
    };

    const controller = new AbortController();
    const timer = setTimeout(
        () => controller.abort(new Error("timeout")),
        timeoutMs,
    );
    timer.unref();

    let result;
    try {
        await Promise.any([
            ...tcpTargets.map((t) => tcpConnect(t, controller.signal)),
            ...dnsNames.map((h) => dnsLookup(h, controller.signal)),
        ]);
        result = true;
    } catch {
        result = false;
    } finally {
        clearTimeout(timer);
        controller.abort(); // 讓其餘探測立即釋放 socket / timer
    };

    global.online = result;
    return result;
};

/**
 * @param timeoutMs - 0 means unlimited
 * @param checkBy
 * @returns true for real online, false for timed out
 */
export async function waitForOnline(
    timeoutMs: number = 0,
    checkTimeout: number = 3000,
    sleepMs: number = 1000,
): Promise<boolean> {
    const start = Date.now();
    while (!(await isOnline({ timeoutMs: checkTimeout }))) {
        if (timeoutMs && Date.now() >= start + timeoutMs) return false;
        await asleep(sleepMs);
    };

    return true;
};
