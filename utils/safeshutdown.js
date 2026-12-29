import {
    shutdown,
} from "./logger.js";
import {
    saveDvoiceData,
} from "./file.js";
import {
    getCacheManager,
} from "./cache.js";
import {
    saveAllMusicStates,
} from "./music/persistence.js";
import {
    saveAllSessions,
} from "./session_persistence.ts";
import {
    BotName,
} from "./config.ts";
import {
    getRunner,
} from "./run_schedule.ts";
import DogClient from "./customs/client.js";

/**
 * exit the process safely.
 * @param {DogClient} client
 */
async function safeshutdown(client) {
    try {
        console.log("正在關機...");

        await getRunner()?.stopAndWait();
        console.log("排程已結束！");

        await saveDvoiceData(client.dvoice.entries().toArray());
        console.log("成功保存dvoice資料！");

        await saveAllMusicStates();
        console.log("成功保存音樂狀態！");

        await saveAllSessions(client);
        console.log("成功保存 session 狀態！");

        await shutdown(true);
        console.log("已關閉所有logger");

        await client?.destroy?.();
        console.log(`🛑 ${client?.name || BotName || client?.user?.tag} 已關機！`);
    } finally {
        getCacheManager(false)?.destroy?.();
        process.exit();
    };
};

export {
    safeshutdown,
};
