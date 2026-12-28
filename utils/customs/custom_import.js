import {
    resolve,
} from 'node:path';
import {
    pathToFileURL,
} from 'node:url';

import {
    getCallerModuleName,
} from "../logger.js";

/**
 * @param {string} module
 * @returns {Promise<unknown>}
 */
export async function importModules(module) {
    if (!(URL.canParse(module) && new URL(module).protocol === 'file:')) {
        let caller_path = getCallerModuleName("url", [import.meta.url]);

        if (!caller_path) {
            throw new Error("can't get the caller path")
        };

        // 剝除 ?v= / ?update= / ?expire 等版本化查詢，避免污染解析基準
        const queryStart = caller_path.search(/[?#]/);
        if (queryStart !== -1) caller_path = caller_path.slice(0, queryStart);

        try {
            new URL(caller_path);
        } catch {
            caller_path = pathToFileURL(resolve(caller_path)).href;
        };

        module = new URL(module, caller_path).href;
    };

    // 不需要 update?= 因為有 hotreload_loader
    return await import(module);
};
