import Soundcloud from "soundcloud.ts";
import {
    Interface,
} from "readline/promises";

import {
    CacheManager,
} from "./utils/cache.js";
import {
    ScheduleRunner,
} from "./utils/run_schedule.js";
import type DogClient from "./utils/customs/client.js";

declare global {
    var _cacheManager: CacheManager | null;
    var _client: DogClient | null;
    var _areadline: Interface | null | undefined;
    var _sc: Soundcloud | null | undefined;
    var debug: boolean | undefined;
    var isBeta: boolean | undefined;
    var noCache: boolean | undefined;
    var sendQueue: import("logform").TransformableInfo[] | undefined;
    var online: boolean | undefined;
    var scheduleRunner: ScheduleRunner | null;
};

export { };
