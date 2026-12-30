import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
    SessionWriteTracker,
} from "../utils/session_write_tracker.ts";

describe("SessionWriteTracker", () => {
    test("首次寫入不跳過，相同內容第二次跳過", () => {
        const tracker = new SessionWriteTracker();
        assert.equal(tracker.shouldSkip("cook", JSON.stringify({ a: 1 })), false);
        tracker.record("cook", JSON.stringify({ a: 1 }));
        assert.equal(tracker.shouldSkip("cook", JSON.stringify({ a: 1 })), true);
    });

    test("內容變更時不跳過", () => {
        const tracker = new SessionWriteTracker();
        tracker.record("cook", JSON.stringify({ a: 1 }));
        assert.equal(tracker.shouldSkip("cook", JSON.stringify({ a: 2 })), false);
    });

    test("清空後重複清空可跳過，重新寫入不跳過", () => {
        const tracker = new SessionWriteTracker();
        tracker.record("oven", null);
        assert.equal(tracker.shouldSkip("oven", null), true);
        assert.equal(tracker.shouldSkip("oven", JSON.stringify({ a: 1 })), false);
    });

    test("不同種類互不影響", () => {
        const tracker = new SessionWriteTracker();
        tracker.record("cook", JSON.stringify({ a: 1 }));
        assert.equal(tracker.shouldSkip("smelter", JSON.stringify({ a: 1 })), false);
    });
});
