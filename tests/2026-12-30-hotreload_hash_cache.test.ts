import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
    HotreloadHashCache,
} from "../utils/hotreload_hash_cache.ts";

describe("HotreloadHashCache", () => {
    test("相同 mtime/size 命中快取", () => {
        const cache = new HotreloadHashCache(3);
        cache.set("/a.js", 100, 10, "hash-a");
        assert.equal(cache.get("/a.js", 100, 10), "hash-a");
    });

    test("mtime 或 size 變更不命中", () => {
        const cache = new HotreloadHashCache(3);
        cache.set("/a.js", 100, 10, "hash-a");
        assert.equal(cache.get("/a.js", 101, 10), undefined);
        assert.equal(cache.get("/a.js", 100, 11), undefined);
    });

    test("達到上限時淘汰最舊條目", () => {
        const cache = new HotreloadHashCache(2);
        cache.set("/a.js", 1, 1, "hash-a");
        cache.set("/b.js", 1, 1, "hash-b");
        cache.set("/c.js", 1, 1, "hash-c");
        assert.equal(cache.get("/a.js", 1, 1), undefined);
        assert.equal(cache.get("/c.js", 1, 1), "hash-c");
    });

    test("更新既有條目不計入新增淘汰", () => {
        const cache = new HotreloadHashCache(2);
        cache.set("/a.js", 1, 1, "hash-a");
        cache.set("/b.js", 1, 1, "hash-b");
        cache.set("/a.js", 2, 1, "hash-a2");
        assert.equal(cache.get("/b.js", 1, 1), "hash-b");
        assert.equal(cache.get("/a.js", 2, 1), "hash-a2");
    });
});
