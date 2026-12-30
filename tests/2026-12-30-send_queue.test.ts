import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
    enqueueSendQueue,
    SEND_QUEUE_MAX,
} from "../utils/send_queue.ts";

describe("enqueueSendQueue", () => {
    test("佇列未滿時允許入列", () => {
        const queue: unknown[] = [];
        assert.equal(enqueueSendQueue(queue, { level: "info" }), true);
        assert.equal(queue.length, 1);
    });

    test("佇列已滿時拒收新項目", () => {
        const queue: unknown[] = Array(SEND_QUEUE_MAX).fill({ level: "info" });
        assert.equal(enqueueSendQueue(queue, { level: "info" }), false);
        assert.equal(queue.length, SEND_QUEUE_MAX);
    });

    test("非陣列目標拒收", () => {
        assert.equal(enqueueSendQueue(undefined, { level: "info" }), false);
        assert.equal(enqueueSendQueue(null, { level: "info" }), false);
    });
});
