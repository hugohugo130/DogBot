import {
    get_logger,
} from "./logger.js";
import {
    load_cogs,
    preflight_cogs,
} from "./load_cogs.ts";
import {
    wait_for_client,
} from "./wait_for_client.js";
import DogClient from "./customs/client.js";

const DEBUG = false;
const logger = get_logger();

let reloading = false;

/**
 * Hot reload cogs
 * 先預檢全部 cog 匯入；預檢失敗時保留既有 handler 不拆。
 * @param {object} [options]
 * @param {boolean} [options.quiet]
 * @param {DogClient | null} [options.client]
 * @returns {Promise<number>} The number of cogs loaded.
 */
async function hot_reload_cogs({ quiet = false, client = global._client } = {}) {
    if (reloading) {
        logger.warn("hot reload 正在進行中，忽略重複請求");
        return 0;
    };

    if (!client) client = await wait_for_client();

    const preflight = await preflight_cogs();
    if (!preflight.ok) {
        logger.error(`hot reload 預檢失敗（${preflight.errors.length} 個 cog 無法匯入），保留既有 handler`);
        return 0;
    };

    reloading = true;
    try {
        for (const [event_name, listeners] of client.eventListeners) {
            for (const listener of listeners) {
                client.removeListener(event_name, listener);
            };
            if (DEBUG) logger.debug(`removed listener for ${event_name}`);
        };
        client.eventListeners.clear();

        return await load_cogs(client, quiet, { preimported: preflight.modules });
    } finally {
        reloading = false;
    };
};

export {
    hot_reload_cogs,
};
