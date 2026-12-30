import {
    loadEnvFile,
} from "node:process";

import {
    get_logger,
} from "./logger.js";

const logger = get_logger();

const tokenChecks = {
    TOKEN: ["YOUR_BOT_TOKEN", "無效的機器人 TOKEN"],
    BETA_TOKEN: ["YOUR_BETA_BOT_TOKEN", "無效的 beta 機器人 TOKEN"],
};

const checks = {
    "DATABASE_URL": ["postgresql://user:pass@host:5432/dogbot", "無效的資料庫連線 URL"],
};

/**
 * @returns {void}
 */
function checkEnvFile() {
    loadEnvFile();

    const tokenKey = global.isBeta ? "BETA_TOKEN" : "TOKEN";
    const [defaultValue, errMsg] = tokenChecks[tokenKey];
    if (!process.env[tokenKey] || process.env[tokenKey] === defaultValue) {
        logger.error(errMsg);
        process.exit(1);
    };

    for (const [key, [default_value, err_msg]] of Object.entries(checks)) {
        if (!process.env[key] || process.env[key] === default_value) {
            logger.error(err_msg);
            process.exit(1);
        };
    };
};

checkEnvFile();
