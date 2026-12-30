import {
    User,
    Guild,
} from "discord.js";

import {
    DATABASE_FILES,
    DEFAULT_VALUES,
    priorityGuildIDs,
} from "./config.ts";
import {
    readJson,
    writeJson,
    exists,
    join_db_folder,
} from "./file.js";
import {
    get_logger,
    isLoggerDebug,
} from "./logger.js";
import {
    wait_for_client,
} from "./wait_for_client.js";
import {
    load_rpg_data,
    save_rpg_data,
} from "./db/rpg.ts";
import DogClient from "./customs/client.js";

const logger = get_logger();
const logger_nodc = get_logger({ nodc: true });

/**
 * @param {string} file
 * @returns {file is keyof typeof DEFAULT_VALUES['single']}
 */
export function inSingleDefaultValues(file) {
    return file in DEFAULT_VALUES.single;
};

/**
 * @param {string} file
 * @returns {file is import("./types").ValueOf<DATABASE_FILES>}
 */
export function inDATABASE_FILES(file) {
    return /** @type {readonly string[]} */ (DATABASE_FILES).includes(file);
};

/**
 * @returns {Promise<void>}
 */
async function checkDBFilesExists() {
    for (let file of DATABASE_FILES) {
        if (!inSingleDefaultValues(file)) continue;
        const defaultValue = DEFAULT_VALUES?.single?.[file] || {};

        const filePath = join_db_folder(file);
        if (!(await exists(filePath)) && defaultValue) {
            await writeJson(filePath, defaultValue);
            logger.warn(`資料庫檔案 ${file} 不存在，已建立 (預設值為: ${defaultValue})`);
        };
    };
};

/**
 * @returns {Promise<void>}
 */
async function checkDBFilesCorrupted() {
    let errored = false;

    for (let file of DATABASE_FILES) {
        const filepath = join_db_folder(file);
        if (!(await exists(filepath))) continue;

        try {
            await readJson(filepath);
        } catch (err) {
            // 如果含有 "SyntaxError: Expected property name"，則警告並且退出程式
            if (err instanceof SyntaxError) {
                logger_nodc.error(`資料庫檔案 ${file} 已損毀，請檢查檔案內容！`);
                errored = true;
            } else throw err;
        };
    };

    if (errored) process.exit(1);
};

/**
 *
 * @param {User[]} users
 * @param {Guild[]} guilds
 * @returns {Promise<void>}
 */ /* eslint-disable */
async function make_db_compatible(users, guilds) {
    for (const user of users) {
        continue;
        if (!(user instanceof User)) continue;

        const rpg_data = await load_rpg_data(user.id);
        let modified = false;

        // #region [2025 12 02]
        /*
        2025 12 02:
        - 把db.count的mine, hew, herd, brew, fish, fell，合併成work，並刪除
        - 增加work鍵
        */
        // #endregion

        // #region [2025 12 02] [CODE]
        /*
        if (!rpg_data.count) {
            rpg_data.count = {};
            modified = true;
        };

        const keys = ["mine", "hew", "herd", "brew", "fish", "fell"];
        for (const key of keys) {
            if (!rpg_data.count.work) {
                rpg_data.count.work = 0
                modified = true;
            };

            if (typeof rpg_data.count.work === "string") {
                logger.warn(`[userId ${user.id}] rpg_data.count.work is string, converted to number: ${rpg_data.count.work}`);

                rpg_data.count.work = parseInt(rpg_data.count.work);
                modified = true;
            };

            if (rpg_data.count.work[key]) {
                if (typeof rpg_data.count.work[key] === "number") {
                    rpg_data.count.work += rpg_data.count.work[key];
                };

                delete rpg_data.count.work[key];
                modified = true;
            };
        };
        */
        // #endregion

        // #region [2026 01 21]
        /*
        2026 01 21:
        - feat: 每日簽到 (增加daily鍵)
        */
        // #endregion

        // #region [2026 01 21] [CODE]
        /*
        if (!rpg_data.daily && rpg_data.daily !== 0) {
            rpg_data.daily = 0;
            modified = true;
        };

        if (!rpg_data.daily_times && rpg_data.daily_times !== 0) {
            rpg_data.daily_times = 0;
            modified = true;
        };
        */
        // #endregion

        // #region [2026 01 25]
        /*
        2026 01 25:
        - feat: daily設定 (是否私訊)
        */
        // #endregion

        // #region [2026 01 25] [CODE]
        // if (!rpg_data.daily_msg && rpg_data.daily_msg !== false) {
        //     rpg_data.daily_msg = false;
        //     modified = true;
        // };
        // #endregion

        // #region [2026 03 11]
        /*
        2026 03 11:
        - fix(rpg): cooldown keys, hew and fell are the same, now use the `fell` key only.
        */
        // #endregion

        // #region [2026 03 11] [CODE]
        // /** @type {string[]} */
        // const lst = ['mine', 'herd', 'brew', 'fish', 'farm_water', 'fell'];
        // for (const LRT_id of Object.keys(rpg_data.lastRunTimestamp)) {
        //     if (lst.includes(LRT_id)) continue;

        //     delete rpg_data.lastRunTimestamp[LRT_id];
        //     modified = true;
        // };
        // #endregion

        // #region [2026 03 14]
        /*
        2026 03 14:
        - fix(rpg): work count
        */
        // #endregion

        // #region [2026 03 14] [CODE]
        // if (!rpg_data.lastRunTimestamp.work) rpg_data.lastRunTimestamp.work = 0;
        // delete rpg_data.lastRunTimestamp.work;
        // modified = true;
        // #endregion
        // =================================================================

        if (modified) await save_rpg_data(user.id, rpg_data);
    };

    for (const guild of guilds) {
        continue;
        if (!(guild instanceof Guild)) continue;

        /*
        2025 12 05:
        - 更好的自定義前綴(prefix)
        -> prefix: "&" -> prefix: ["&"]
        */

        /*
        const guild_data = await loadData(guild.id);

        const prefix = guild_data.prefix;
        if (typeof prefix === "string") {
            guild_data.prefix = [guild_data.prefix];
        };

        await saveData(guild.id, guild_data);
        */
    };
};/* eslint-enable */

/**
 * @warning run this before client.login and with no given args may block forever
 * @param {DogClient | null} [client] - The Discord Client
 * @returns {Promise<void>}
 */
async function checkDBFilesDefault(client = global._client) {
    if (isLoggerDebug()) {
        logger.info("開始更新資料庫檔案 (用戶和伺服器的預設值)");
    };
    if (!client) client = await wait_for_client();

    const start_time = Date.now();

    const user_files = DEFAULT_VALUES.user;
    const guild_files = DEFAULT_VALUES.guild;

    const targetFiles = [...Object.keys(user_files), ...Object.keys(guild_files)];
    if (targetFiles.length && (await Promise.all(targetFiles.map(async (file) => !(await exists(join_db_folder(file)))))).every(Boolean)) {
        return;
    };

    const guilds = (await client.getAllGuilds())
        .sort((a, b) => {
            if (priorityGuildIDs.filter(e => a.id.includes(e)).length) return -1;
            if (priorityGuildIDs.filter(e => b.id.includes(e)).length) return 1;
            if (a.id.length !== b.id.length) return a.id.length - b.id.length;
            return a.id.localeCompare(b.id);
        });

    const users = (await client.getAllGuildMembers(true))
        .map(member => member.user)
        .sort((a, b) => {
            if (priorityGuildIDs.filter(e => a.id.includes(e)).length) return -1;
            if (priorityGuildIDs.filter(e => b.id.includes(e)).length) return 1;
            if (a.id.length !== b.id.length) return a.id.length - b.id.length;
            return a.id.localeCompare(b.id);
        });

    for (const [file, default_value] of Object.entries(user_files)) {
        let modified = false;
        const filePath = join_db_folder(file);
        if (!(await exists(filePath))) continue;

        /** @type {{ [k: string]: object }} */
        const data = await readJson(filePath);
        if (!default_value) {
            logger.warn(`警告：資料庫檔案 ${file} 缺失預設值，請及時補充。`);
            continue;
        };

        for (const user of users) {
            const userid = user.id;
            if (data[userid]) continue;
            data[userid] = default_value;
            modified = true;
        };

        if (modified) await writeJson(filePath, data);
    };

    for (const [file, default_value] of Object.entries(guild_files)) {
        let modified = false;
        const filePath = join_db_folder(file);
        if (!(await exists(filePath))) continue;

        /** @type {{ [k: string]: object }} */
        const data = await readJson(filePath);
        if (!default_value) {
            logger.warn(`警告：資料庫檔案 ${file} 缺失預設值，請及時補充。`);
            continue;
        };

        for (const guild of guilds) {
            const guildID = guild.id;
            if (data[guildID]) continue;
            data[guildID] = default_value;
            modified = true;
        };

        if (modified) await writeJson(filePath, data);
    };

    logger.info(`資料庫檔案檢查完成, 耗時 ${Date.now() - start_time}ms`);
};

export {
    checkDBFilesExists,
    checkDBFilesCorrupted,
    checkDBFilesDefault,
};
