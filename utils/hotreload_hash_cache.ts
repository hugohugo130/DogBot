type HashCacheEntry = {
    mtimeMs: number;
    size: number;
    hash: string;
};

export const HOTRELOAD_HASH_CACHE_MAX = 500;

/**
 * 有上限的檔案雜湊快取：達到上限時淘汰最舊的條目，防止熱重載解析快取無界增長。
 */
export class HotreloadHashCache {
    #entries = new Map<string, HashCacheEntry>();

    readonly #maxEntries: number;

    constructor(maxEntries: number = HOTRELOAD_HASH_CACHE_MAX) {
        if (!Number.isSafeInteger(maxEntries) || maxEntries <= 0) {
            throw new Error("maxEntries must be a positive safe integer");
        };
        this.#maxEntries = maxEntries;
    }

    /**
     * @param filePath 檔案路徑
     * @param mtimeMs 檔案修改時間
     * @param size 檔案大小
     * @returns 命中快取時的既有雜湊，否則 undefined
     */
    get(filePath: string, mtimeMs: number, size: number): string | undefined {
        const cached = this.#entries.get(filePath);
        if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
            return cached.hash;
        }
        return undefined;
    }

    /**
     * 記錄檔案雜湊；超出上限時淘汰最舊的條目。
     */
    set(filePath: string, mtimeMs: number, size: number, hash: string): void {
        if (this.#entries.has(filePath)) {
            this.#entries.delete(filePath);
        } else if (this.#entries.size >= this.#maxEntries) {
            const oldest = this.#entries.keys().next().value;
            if (oldest !== undefined) this.#entries.delete(oldest);
        }
        this.#entries.set(filePath, { mtimeMs, size, hash });
    }
}
