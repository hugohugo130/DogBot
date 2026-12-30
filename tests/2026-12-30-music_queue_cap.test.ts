import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
    isMusicQueueFull,
    MUSIC_QUEUE_MAX_TRACKS,
} from "../utils/music/queue_cap.ts";

describe("isMusicQueueFull", () => {
    test("佇列未滿時允許新增", () => {
        assert.equal(isMusicQueueFull(0), false);
        assert.equal(isMusicQueueFull(MUSIC_QUEUE_MAX_TRACKS - 1), false);
    });

    test("佇列達上限時拒收", () => {
        assert.equal(isMusicQueueFull(MUSIC_QUEUE_MAX_TRACKS), true);
        assert.equal(isMusicQueueFull(MUSIC_QUEUE_MAX_TRACKS + 1), true);
    });
});
