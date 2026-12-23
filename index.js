import {
    inspect,
} from "util";
import {
    loadEnvFile,
} from "node:process";
import {
    Events,
} from "discord.js";

import "./utils/globalsetup.ts"; // setup global values
import "./utils/check.env.js"; // check .env file
import {
    get_logger,
    isLoggerDebug,
} from "./utils/logger.js";
import {
    startProgress,
    finishProgress,
} from "./utils/progress.ts";
import {
    load_cogs,
} from "./utils/load_cogs.ts";
import {
    check_item_data,
} from "./utils/rpg.ts";
import {
    registcmd,
} from "./register_commands.js";
import {
    getCacheManager,
} from "./utils/cache.js";
import {
    musicSearchEngine,
} from "./utils/config.ts";
import {
    safeshutdown,
} from "./utils/safeshutdown.js";
import {
    hot_reload_cogs,
} from "./utils/hot_reload.js";
import {
    check_language_keys,
} from "./utils/language.js";
import {
    create_tables,
} from "./utils/db/create_tables.js";
import {
    update_tables,
} from "./utils/db/update_tables.ts";
import {
    wait_for_client,
} from "./utils/wait_for_client.js";
import {
    should_register_cmd,
} from "./utils/auto_register.js";
import {
    update_items,
} from "./utils/db/update_items_table.js";
import {
    check_help_rpg_info,
} from "./cogs/rpg/interactions.js";
import {
    saveAllMusicStates,
} from "./utils/music/persistence.js";
import {
    validateTableCreateSql,
} from "./utils/db/check_table_sql.ts";
import {
    getQueues,
    IsFFprobeInstalled,
} from "./utils/music/music.js";
import {
    checkDBFilesExists,
    checkDBFilesCorrupted,
} from "./utils/check_db_files.js";
import DogClient from "./utils/customs/client.js";
import get_areadline from "./utils/readline.js";

loadEnvFile(); // load .env file

const TOKEN = !global.isBeta
    ? process.env.TOKEN
    : process.env.BETA_TOKEN;

const client = new DogClient();

const logger = get_logger();

// 未捕獲的 Promise Rejection 處理
process.on("unhandledRejection", (reason) => {
    let errorStack = reason;

    if (reason instanceof Error) {
        errorStack = inspect(reason, { depth: null });
    };

    const errorStack_str = String(errorStack);

    if (errorStack_str.includes("Missing Access")) return;
    if (errorStack_str.includes("Missing Permissions")) return;
    if (errorStack_str.includes("Unknown interaction")) return;

    logger.error(`未捕獲的 Promise Rejection:\n${errorStack_str}`);
});

// 未捕獲的異常處理
process.on("uncaughtException", (error) => {
    const errorStack = inspect(error, { depth: null });

    if (errorStack.includes("Missing Access")) return;
    if (errorStack.includes("Missing Permissions")) return;
    if (errorStack.includes("Unknown interaction")) return;
    if (/^Error: getaddrinfo ENOTFOUND c-[0-9a-z\\-]+\.discord\.media$/m.test(errorStack)) {
        return;
    };

    logger.error(`未捕獲的異常:\n${errorStack}`);
});

// CPU 和記憶體監控
let lastCpuUsage = process.cpuUsage();
let lastMemoryWarning = 0;
const memoryLimitMB = 500;

setInterval(() => {
    const memUsage = process.memoryUsage();
    const memUsedMB = Math.round(memUsage.heapUsed / 1024 / 1024);
    const memTotalMB = Math.round(memUsage.heapTotal / 1024 / 1024);

    // 記憶體使用超過限制時警告（每5分鐘最多警告一次）
    if (memUsedMB > memoryLimitMB && Date.now() - lastMemoryWarning > 300000) {
        logger.warn(`記憶體使用過高: ${memUsedMB}MB / ${memTotalMB}MB`);
        lastMemoryWarning = Date.now();
    };

    // CPU 使用率監控
    const currentCpuUsage = process.cpuUsage(lastCpuUsage);
    lastCpuUsage = process.cpuUsage();

    // 計算 CPU 使用率（百分比）
    const cpuPercent = ((currentCpuUsage.user + currentCpuUsage.system) / 1000000 / 30) * 100;

    if (cpuPercent > 80) {
        logger.warn(`CPU 使用率過高: ${cpuPercent.toFixed(2)}%`);
    };
}, 30000); // 每30秒檢查一次

const split_line = "=".repeat(10);
logger.info(`${split_line}機器人正在啟動....${split_line}`);

client.once(Events.ClientReady, async () => {
    const rl = get_areadline(true);

    rl.on("line", async (input) => {
        input = input.trim();

        const [command, ...args] = input.split(" ");

        switch (command) {
            case "stop": {
                rl.close();
                await safeshutdown(client);

                break;
            }

            case "fstop": {
                process.exit(0);

                break;
            }

            case "music": {
                const musicQueues = getQueues();

                const playingPlayers = musicQueues.filter(queue => queue.isPlaying()).size;
                const playersCount = musicQueues.size;
                const totalTracks = musicQueues.reduce((acc, queue) => {
                    return acc + (queue.isPlaying() ? 1 + queue.tracks.length : 0);
                }, 0);

                logger.info(`\n- 連接用戶 (音樂播放器)：${playersCount}\n- 正在播放總人數: ${playingPlayers}\n- 正在播放 ${totalTracks} 首音樂。`);

                break;
            }

            case "ping": {
                logger.info(`Pong! ${client.ws.ping}ms`);

                break;
            }

            case "musicd": {
                const [depth] = args;

                const depthNum = parseInt(depth) || null;

                logger.info(inspect(getQueues(), { depth: depthNum }));

                break;
            }

            case "cache": {
                const [option] = args;

                switch (option) {
                    case "clear": {
                        const cachemgr = getCacheManager();

                        cachemgr.clear();
                        logger.info(`[cacheManager] cleaned all caches successfully`);
                        break;
                    }

                    case "stats": {
                        const cachemgr = getCacheManager();

                        logger.info(inspect(cachemgr.getStats(), { depth: null }));
                        break;
                    }
                };

                break;
            }

            case "debug": {
                const [option] = args;

                switch (option) {
                    case "music-persistence": {
                        await saveAllMusicStates();
                        break;
                    }
                    case "get-client": {
                        const start = performance.now();

                        await wait_for_client();

                        const duration = performance.now() - start;
                        logger.debug(`got client! duration: ${duration.toFixed(5)}ms`);
                    }
                };

                break;
            }

            case "reload": {
                const [reload_what] = args;

                switch (reload_what) {
                    case "cog":
                    case "cogs": {
                        const reloaded_cogs = await hot_reload_cogs({ quiet: true });

                        logger.info(`✅ Reloaded ${reloaded_cogs} cogs`);

                        break;
                    }
                };

                break;
            }
        };

        logger.info("=".repeat(20));
    })
});

if (import.meta.main) {
    const [checkDBCorruptedPromise, ffprobePromise] = [
        checkDBFilesCorrupted(),
        musicSearchEngine.length ? IsFFprobeInstalled() : 0,
    ];

    await validateTableCreateSql();
    if (isLoggerDebug()) {
        const created_tables = await create_tables(!global.noCache);
        await update_tables(!global.noCache, created_tables);
    } else {
        const db_logger = get_logger({ name: "Database" });
        startProgress("Database");
        try {
            const created_tables = await create_tables(!global.noCache);
            const updateStats = await update_tables(!global.noCache, created_tables);
            finishProgress();
            if (created_tables.size > 0 || updateStats.columnsAdded > 0 || updateStats.constraintsAddedOrUpdated > 0 || updateStats.indexesAdded > 0) {
                const parts = [];
                if (created_tables.size > 0) parts.push(`新建 ${created_tables.size} 張表`);
                if (updateStats.columnsAdded > 0) parts.push(`補欄位 ${updateStats.columnsAdded}`);
                if (updateStats.constraintsAddedOrUpdated > 0) parts.push(`補/改約束 ${updateStats.constraintsAddedOrUpdated}`);
                if (updateStats.indexesAdded > 0) parts.push(`補索引 ${updateStats.indexesAdded}`);
                db_logger.info(`資料庫表結構檢查完成：${parts.join("、")}`);
            };
        } catch (err) {
            finishProgress();
            throw err;
        };
    };

    const [_, __, ffprobeInstalled] = await Promise.all([
        update_items(),
        checkDBCorruptedPromise,
        ffprobePromise,
    ]);

    if (musicSearchEngine.length && !ffprobeInstalled) {
        logger.warn(`如果FFprobe沒有安裝，那麼將無法偵測音樂功能中，播放自定義URL的音訊長度`);
    };

    check_help_rpg_info();
    check_language_keys();
    check_item_data();
    await checkDBFilesExists();

    const cogs = await load_cogs(client);
    logger.info(`✅ Loaded ${cogs} cogs`);

    if (await should_register_cmd()) {
        await registcmd(true, true);
    };

    await client.login(TOKEN);

    global._client = client;
};
