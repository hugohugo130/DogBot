import {
    process_send_queue,
} from "../utils/logger.js";

export default {
    interval: "1s",
    enabled: true,
    execute: async function () {
        await process_send_queue();
    },
};
