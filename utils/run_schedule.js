import path from "path";
import util from "util";
import {
    pathToFileURL,
} from "node:url";

import {
    wait_for_client,
} from "./wait_for_client.js";
import {
    asleep,
} from "./sleep.js";
import {
    get_logger,
} from "./logger.js";
import {
    readSchedule,
} from "./file.js";
import DogClient from "./customs/client.js";

const logger = get_logger({ nodc: true });

/** @type {{ [k: string]: boolean }} */
let run_lock = {};

/**
 * Run a function intervally
 * @param {number} per_sec
 * @param {(client: DogClient, file: string, per: string) => Promise<void>} execute
 * @param {string} file
 * @param  {...unknown} args
 */
async function interval(per_sec, execute, file, ...args) {
    while (true) {
        const start = Date.now();
        try {
            const tuple = /** @type {[DogClient, string, string]} */ (args);
            await execute(...tuple);
        } catch (error) {
            const errorStack = util.inspect(error, { depth: null });

            logger.error(`[interval] 每${per_sec}秒的排程，${file}執行錯誤: ${errorStack}`);

            await asleep(Math.max(per_sec * 1000, 1000));
            continue;
        };

        const elapsed = Date.now() - start;
        const delay = per_sec * 1000 - elapsed;
        if (delay > 0) {
            await asleep(delay);
        } else {
            // 如果執行時間超過預定時間，至少等待100ms
            await asleep(100);
        };
    };
};

/**
 * Set up a schedule
 * @param {number} per_sec
 * @param {(client: DogClient, file: string, per: string) => Promise<void>} execute
 * @param {string} file
 * @param {DogClient | null} [client]
 * @param  {...unknown} args
 */
async function setup_schedule(per_sec, execute, file, client = null, ...args) {
    if (!client) client = await wait_for_client();

    setTimeout(async () => {
        await interval(per_sec, execute, file, client, ...args)
    }, 0);

    // #region [worker]
    // const workerScript = `
    //     parentPort.once("message", async ({ per_sec, args }) => {
    //         await interval(per_sec, await import(pathToFileURL("${__filename}").href).scheduleFunc, ...args);
    //     });
    // `;

    // const worker = new Worker(workerScript, { eval: true });
    // worker.postMessage({ per_sec, args: [client, ...args] });
    // #endregion


    // #region [scheduleJob]
    // schedule.scheduleJob(spec, async function () {
    //     await execute(client, ...args);
    // });
    // #endregion
};

/**
 *
 * @param {string} basename
 * @param {number} timeout
 * @param {number} check_per
 * @returns {Promise<boolean>}
 */
async function wait_for_lock(basename, timeout = 5000, check_per = 100) {
    const start = Date.now();

    while (run_lock[basename]) {
        if (Date.now() - start >= timeout) {
            logger.warn(`等待鎖 ${basename} 超時`);
            return false;
        };

        await asleep(check_per);
    };

    run_lock[basename] = true;
    return true;
};

/**
 * A function to run schedule with lock (run once)
 * @param {DogClient} client - Discord Client
 * @param {string} file - schedule file path
 * @param {string} per - unit of interval of the schedule
 * @returns {Promise<void>}
 */
async function scheduleFunc(client, file, per) {
    const basename = path.basename(file, path.extname(file));

    // 等待鎖釋放
    const lockAcquired = await wait_for_lock(basename, 20000);
    if (!lockAcquired) {
        logger.warn(`無法獲取鎖 ${basename}，跳過此次執行`);
        return;
    };

    try {
        const schedule = await import(pathToFileURL(file).href);

        const execute = schedule?.execute || schedule?.default?.execute;
        if (execute) {
            await execute(client);
        } else {
            logger.warn(`排程 ${basename} 沒有 export execute`);
        };
    } catch (error) {
        const errorStack = util.inspect(error, { depth: null });

        logger.error(`處理每${per}排程 ${basename} 時出錯：${errorStack}`);
    } finally {
        run_lock[basename] = false;
    };
};

/**
 * Run all schedules
 * @param {DogClient | null} [client]
 * @returns {Promise<number>} Number of schedule set up
 */
async function run_schedule(client = global._client) {
    const [everysec, everymin, every5min] = await readSchedule();

    for (const file of everysec) {
        await setup_schedule(1, scheduleFunc, file, client, file, "秒");
    };

    for (const file of everymin) {
        await setup_schedule(60, scheduleFunc, file, client, file, "分鐘");
    };

    for (const file of every5min) {
        await setup_schedule(300, scheduleFunc, file, client, file, "5分鐘");
    };

    return everysec.length + everymin.length + every5min.length;
};

export {
    run_schedule,
};
