import {
    get_logger,
} from "../utils/logger.js";
import {
    isOnline,
} from "../utils/online.ts";

const logger = get_logger({ nodc: true });

export default {
    interval: "5m",
    enabled: true,
    execute: async function () {
        const prev = global.online ?? true;
        global.online = await isOnline({
            timeoutMs: 60000,
        });

        if (prev === true && global.online === false) {
            logger.warn(`偵測到斷網`);
        } else if (prev === false && global.online === true) {
            logger.info("偵測到網絡恢復");
        };
    },
};
