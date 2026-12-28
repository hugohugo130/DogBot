import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import type { ResolveHookSync } from "node:module";

const BLOCKED_EXTENSIONS: readonly string[] = [".cjs", ".d.ts"];
const ALLOWED_EXTENSIONS: readonly string[] = [".js", ".ts", ".mjs"];
const SELF_NAMES: Set<string> = new Set(["hotreload_loader.ts", "hotreload_loader.js", "index.js"]);

type Cache = {
    mtimeMs: number;
    size: number;
    hash: string;
};

// path -> { mtimeMs, size, hash }
const hashCache: Map<string, Cache> = new Map();

function isProjectSourceFile(filePath: string): boolean {
    const normalized = filePath.replace(/\\/g, "/");

    if (
        (normalized.includes("/node_modules/") || normalized.startsWith("node_modules/"))
        || (SELF_NAMES.has(normalized.split("/").pop() ?? ""))
        || (BLOCKED_EXTENSIONS.some((ext) => normalized.endsWith(ext)))
        || (!ALLOWED_EXTENSIONS.some((ext) => normalized.endsWith(ext)))
    ) return false;

    // 只處理專案根目錄（cwd）內的檔案；node_modules 已排除
    const cwd = process.cwd().replace(/\\/g, "/").replace(/\/$/, "");
    if (!normalized.startsWith(cwd + "/")) return false;

    return true;
};

function computeHash(filePath: string): string {
    const stat = fs.statSync(filePath);
    const cached = hashCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        return cached.hash;
    };

    const hash = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").slice(0, 16);
    hashCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, hash });
    return hash;
};

export const resolveHook: ResolveHookSync = (specifier, context, nextResolve) => {
    const result = nextResolve(specifier, context);
    if (typeof result.url !== "string" || !result.url.startsWith("file:")) return result;

    let targetUrl: URL | undefined;
    try {
        targetUrl = new URL(result.url);
    } catch {
        return result;
    };

    let filePath: string | undefined;
    try {
        if (targetUrl) filePath = fileURLToPath(targetUrl);
    } catch {
        return result;
    };

    if (!filePath || !isProjectSourceFile(filePath)) return result;

    try {
        const hash = computeHash(filePath);
        const busted = new URL(result.url);
        busted.search = `v=${hash}`;
        busted.hash = "";

        return { ...result, url: busted.href };
    } catch {
        return result;
    };
};
