import dns from "node:dns/promises";
import net from "node:net";
import {
    URL,
} from "node:url";

/**
 * 判斷 IPv4 是否為私有/保留位址
 */
function isPrivateIPv4(ip: string) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) return true;

    const [a, b, c] = parts;
    return (
        a === 0 ||                                  // 0.0.0.0/8
        a === 10 ||                                 // 10.0.0.0/8
        (a === 100 && b >= 64 && b <= 127) ||       // 100.64.0.0/10 (CGNAT)
        a === 127 ||                                // 127.0.0.0/8
        (a === 169 && b === 254) ||                 // 169.254.0.0/16
        (a === 172 && b >= 16 && b <= 31) ||        // 172.16.0.0/12
        (a === 192 && b === 168) ||                 // 192.168.0.0/16
        (a === 192 && b === 0 && c === 0) ||        // 192.0.0.0/24
        (a === 192 && b === 0 && c === 2) ||        // 192.0.2.0/24
        (a === 192 && b === 88 && c === 99) ||      // 192.88.99.0/24
        (a === 198 && (b === 18 || b === 19)) ||    // 198.18.0.0/15
        (a === 198 && b === 51 && c === 100) ||     // 198.51.100.0/24
        (a === 203 && b === 0 && c === 113) ||      // 203.0.113.0/24
        a >= 224                                    // 224.0.0.0/4 (Multicast) + 240.0.0.0/4
    );
};

/**
 * 將 IPv6 字串展開成 16 bytes；格式錯誤回傳 null。
 */
function ipv6ToBytes(ip: string) {
    if (ip.includes("%")) return null;

    let input = ip.toLowerCase();
    const lastColon = input.lastIndexOf(":");
    if (lastColon !== -1 && input.slice(lastColon + 1).includes(".")) {
        const v4 = input.slice(lastColon + 1);
        if (!net.isIPv4(v4)) return null;
        const [a, b, c, d] = v4.split(".").map(Number);
        input = `${input.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    };

    const halves = input.split("::");
    if (halves.length > 2) return null;

    const parsePart = (part: string) => {
        if (part === "") return [];
        const pieces = part.split(":");
        if (pieces.some(piece => !/^[0-9a-f]{1,4}$/.test(piece))) return null;
        return pieces.map(piece => parseInt(piece, 16));
    };

    const head = parsePart(halves[0]);
    const tail = halves.length === 2 ? parsePart(halves[1]) : [];
    if (!head || !tail) return null;

    let groups: number[];
    if (halves.length === 1) {
        if (head.length !== 8) return null;
        groups = head;
    } else {
        const missing = 8 - head.length - tail.length;
        if (missing < 1) return null;
        groups = [...head, ...Array(missing).fill(0), ...tail];
    };

    return groups.flatMap(group => [group >> 8, group & 0xff]);
};

/**
 * 判斷 IPv6 是否為私有/保留位址
 */
function isPrivateIPv6(ip: string) {
    const bytes = ipv6ToBytes(ip);
    if (!bytes) return true;

    // ::/96 包含 unspecified、loopback、IPv4-compatible
    if (bytes.slice(0, 10).every(byte => byte === 0)) {
        // ::ffff:0:0/96 IPv4-mapped
        if (bytes[10] === 0xff && bytes[11] === 0xff) {
            return isPrivateIPv4(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`);
        };
        return true;
    };

    // 64:ff9b::/96 NAT64
    if (
        bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b
        && bytes.slice(4, 12).every(byte => byte === 0)
    ) {
        return isPrivateIPv4(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`);
    };

    if (bytes[0] === 0xff) return true; // ff00::/8 multicast
    if ((bytes[0] & 0xfe) === 0xfc) return true; // fc00::/7 unique local
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true; // fe80::/10 link-local
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) return true; // fec0::/10 site-local
    return false;
};

/**
 * 去掉 IPv6 literal hostname 的方括號
 * @param {string} hostname
 * @returns {string}
 */
function normalizeHostname(hostname: string) {
    if (hostname.startsWith("[") && hostname.endsWith("]")) {
        return hostname.slice(1, -1);
    };
    return hostname;
};

export interface SafeURLTarget {
    url: URL;
    address: string;
    family: 4 | 6;
};

/**
 * 檢查 URL 並解析出安全的目標位址（DNS 解析一次，避免 rebinding）。
 * @param {string} urlString
 * @returns {Promise<SafeURLTarget | null>}
 */
export async function resolveSafeURL(urlString: string): Promise<SafeURLTarget | null> {
    let url: URL;
    try {
        url = new URL(urlString);
    } catch {
        return null;
    };

    // 只允許 http / https
    if (!["http:", "https:"].includes(url.protocol)) return null;

    // 主機名稱不能為空
    if (!url.hostname) return null;

    // 拒絕 zone id 等特殊表示法
    if (url.hostname.includes("%")) return null;

    const hostname = normalizeHostname(url.hostname);
    if (!hostname) return null;

    // 如果主機名稱是 IP，直接檢查
    const ipFamily = net.isIP(hostname);
    if (ipFamily === 4) {
        return isPrivateIPv4(hostname) ? null : { url, address: hostname, family: 4 };
    };
    if (ipFamily === 6) {
        return isPrivateIPv6(hostname) ? null : { url, address: hostname, family: 6 };
    };

    // 解析 DNS，檢查所有回傳的 IP
    try {
        const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
        if (!addresses.length) return null;

        for (const { address, family } of addresses) {
            if (family === 4 && isPrivateIPv4(address)) return null;
            if (family === 6 && isPrivateIPv6(address)) return null;
        };

        const chosen = addresses.find(entry => entry.family === 4) ?? addresses[0];
        return {
            url,
            address: chosen.address,
            family: chosen.family === 6 ? 6 : 4,
        };
    } catch {
        return null; // DNS 解析失敗
    };
};

export type PinnedLookup = (
    hostname: string,
    options: object,
    callback: (err: Error | null, address: string, family?: 4 | 6) => void,
) => void;

/**
 * 建立固定使用已驗證 IP 的 lookup 函式（給 axios / http request 使用）。
 * @param {SafeURLTarget} target
 * @returns {PinnedLookup}
 */
export function createPinnedLookup(target: SafeURLTarget): PinnedLookup {
    return (_hostname, _options, callback) => {
        callback(null, target.address, target.family);
    };
};

/**
 * 檢查 URL 是否安全（非私有 IP、非本地）
 * @param {string} urlString
 * @returns {Promise<boolean>}
 */
export async function isSafeURL(urlString: string): Promise<boolean> {
    return (await resolveSafeURL(urlString)) !== null;
};
