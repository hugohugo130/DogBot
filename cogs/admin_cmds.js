import {
    Events,
    Message,
} from "discord.js";
import {
    inspect,
} from "util";

import {
    get_logger,
} from "../utils/logger.js";
import {
    get_id_of_name,
    get_name_of_id,
    get_loophole_embed,
} from "../utils/rpg.ts";
import {
    load_inventory,
    load_rpg_data,
    set_cooldown,
} from "../utils/db/rpg.ts";
import {
    mentions_users,
} from "../utils/message.js";
import {
    adminIDs,
} from "../utils/config.ts";
import {
    item_exists,
} from "./rpg/msg_handler.js";
import DogClient from "../utils/customs/client.js";

const logger = get_logger();

/**
 * @param {Message} message
 * @param {string[]} args
 * @returns {Promise<Message>}
 */
async function handleMoneyCommand(message, args) {
    const user = (await mentions_users(message)).first();
    const amount = parseInt(args[1]);

    if (!user) return await message.reply("請標記一個用戶！");
    if (!amount || !Number.isSafeInteger(amount)) return await message.reply("amount must be a number");

    const rpg_data = await load_rpg_data(user.id);

    try {
        if (amount > 0) {
            await rpg_data.add_money({ amount, original_user: message.author.id, target_user: user.id, type: "管理員調整", record_transaction: false });
        } else {
            await rpg_data.remove_money({ amount: -amount, original_user: message.author.id, target_user: user.id, type: "管理員調整", record_transaction: false });
        };
    } catch (err) {
        logger.error(`管理員調整 ${user.id} 金錢失敗: ${err instanceof Error ? err.stack || err.message : String(err)}`);
        return await message.reply("調整金錢失敗，請稍後再試");
    };

    return await message.reply(`done adding ${user.toString()}'s money. +${amount}`);
};

/**
 * @param {Message} message
 * @param {string[]} args
 * @returns {Promise<Message>}
 */
async function handleInvCommand(message, args) {
    const user = (await mentions_users(message)).first();
    const item = args[1];
    const amount = parseInt(args[2]);

    if (!item_exists(item)) return await message.reply("無效的物品");
    if (isNaN(amount)) return message.reply("amount must be a number");
    if (!user) return message.reply("請標記一個用戶！");

    const inventory = await load_inventory(user.id);
    await inventory.set_item(item, amount);

    return await message.reply(`done setting ${user.toString()}'s ${item} to ${amount}`);
};

/**
 * @param {Message} message
 * @param {string[]} args
 * @returns {Promise<Message>}
 */
async function handleGive2Command(message, args) {
    if (args.length !== 2) {
        return message.reply("用法: !give @user OBJECT");
    };

    /*
    object:
    {
        "中文文件名稱": AMOUNT,
    }
    */
    let [_, object] = args;
    try {
        object = JSON.parse(object)
    } catch {
        return message.reply("object must be a valid json string");
    };

    const user = (await mentions_users(message)).first();

    if (!user) {
        return message.reply("請標記一個用戶！");
    };

    const inventory = await load_inventory(user.id);
    let log = "";
    for (let [item, amount] of Object.entries(object)) {
        item = get_id_of_name(item);
        if (!item_exists(item)) continue;

        try {
            await inventory.add_item(item, parseInt(amount));
            log += `added ${get_name_of_id(item)}\\*${amount} to user ${user.toString()}'s inventory\n`;
        } catch (err) {
            if (err instanceof Error) await message.reply(`error adding item ${item} to user ${user.toString()}'s inventory: ${err.message}`);
            continue;
        };
    };

    return message.reply(`done adding user ${user.toString()} 's inventory:\n${log}`);
};

export const name = Events.MessageCreate;

/**
 * @param {DogClient} client
 * @param {Message} message
 */
export async function execute(client, message) {
    try {
        if (!adminIDs.includes(message.author.id)) return;
        if (!message.content.startsWith(global.isBeta ? "@" : "!")) return;

        // 提取指令和參數
        let args = message.content.split(" ");
        args = args.map(arg => arg.trim());
        args = args.filter(arg => arg !== "");

        const command = args[0].substring(1); // 移除開頭的 prefix
        const commandArgs = args.slice(1); // 獲取所有參數

        const rpg_data = await load_rpg_data(message.author.id);

        // 使用 switch 處理不同的指令
        switch (command) {
            case "give":
                await handleGiveCommand(message, commandArgs);
                break;

            case "give2": {
                let give2args = message.content.split(" ");
                give2args = give2args.map(arg => arg.trim());
                give2args = give2args.filter(arg => arg !== "");
                give2args = give2args.slice(1);

                const userMention = give2args[0];
                const object = give2args.slice(1).join(" ");

                await handleGive2Command(message, [userMention, object]);
                break;
            };

            case "money":
                await handleMoneyCommand(message, commandArgs);
                break;

            case "inv":
                await handleInvCommand(message, commandArgs);
                break;

            case "resjob":
                await Promise.all([
                    set_cooldown(message.author.id, "job", new Date(0)),
                    rpg_data.set_job(null),
                    message.reply("e, ok."),
                ]);

                break;

            case "resfjob":
                await rpg_data.set_fightjob(null);

                await message.reply("e ok!");
                break;
        };

        /**
         * @param {Message} message
         * @param {string[]} args
         * @returns {Promise<Message | void>}
         */
        async function handleGiveCommand(message, args) {
            if (args.length < 3) {
                return message.reply("用法: !give @user item amount");
            };

            let [_, item, amount] = args;
            item = get_id_of_name(item);
            if (!item_exists(item)) return message.reply("物品不存在");

            const user = (await mentions_users(message)).first();

            if (!user) {
                return message.reply("請標記一個用戶！");
            };

            const inventory = await load_inventory(user.id);
            await inventory.add_item(item, parseInt(amount));

            return message.reply(`done adding user ${user.toString()} 's inventory: ${item}*${amount}`);
        };
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const errorStack = inspect(err, { depth: null });

        logger.error(`admin cmds 錯誤: ${msg}`);
        await message.reply({ embeds: await get_loophole_embed(err instanceof Error ? err : errorStack, null, client) });
    };
};
