import {
    Events,
    Message,
} from "discord.js";

import {
    load_rpg_data,
} from "../utils/db/rpg.ts";
import {
    withLock,
} from "../utils/file.js";
import {
    get_emoji,
} from "../utils/rpg.ts";
import {
    randint,
} from "../utils/random.js";
import {
    wait_for_client,
} from "../utils/wait_for_client.js";
import {
    daily_sign_guildIDs,
    embed_default_color,
} from "../utils/config.ts";
import DogClient from "../utils/customs/client.js";
import EmbedBuilder from "../utils/customs/embedBuilder.js";

/**
 * @param {number} days
 * @returns {number}
 */
function getReward(days) {
    let base = 160 + 2 * (days - 1);
    let extra = 2 * randint(0, days);
    return base + extra;
};

/**
 * 判斷用戶今天是否已簽到和斷簽
 * @param {Date | string | number | null} lastSignTime - 上次簽到時間
 * @returns {[boolean, boolean]} [今天是否已簽到, 是否斷簽]
 */
export function hasSignedTodayOrBrokeSign(lastSignTime) {
    // 沒有簽到過，不算斷簽
    if (!lastSignTime) return [false, false];

    const current = new Date();
    const lastSign = new Date(lastSignTime);

    // 計算兩個日期之間的天數差
    const lastSignDate = new Date(
        lastSign.getFullYear(),
        lastSign.getMonth(),
        lastSign.getDate()
    );

    const currentDate = new Date(
        current.getFullYear(),
        current.getMonth(),
        current.getDate()
    );

    const timeDiff = currentDate.getTime() - lastSignDate.getTime();
    const dayDiff = Math.floor(timeDiff / (1000 * 3600 * 24));

    // 如果時間差大於1天，則表示斷簽
    return [dayDiff === 0, dayDiff > 1];
};

/**
 * Sign Function
 * @param {Message} message - Discord Message
 * @param {DogClient | null} [client] - Discord Client
 * @returns {Promise<boolean>} true if signed successfully, otherwise false
 */
export async function sign(message, client = null) {
    if (!client) client = await wait_for_client();
    const user = message.author;
    if (!user) return false;

    return await withLock("daily_sign", user.id, async () => {
        const fresh_rpg_data = await load_rpg_data(user.id);

        if (!fresh_rpg_data.job) return false;
        if (hasSignedTodayOrBrokeSign(fresh_rpg_data.daily)[0]) return false;

        let daily_times = typeof fresh_rpg_data.daily_times === "number" && fresh_rpg_data.daily_times > 0
            ? fresh_rpg_data.daily_times
            : 0;
        daily_times++;

        const amount = getReward(daily_times);
        await fresh_rpg_data.add_money({
            amount,
            original_user: "系統",
            target_user: user.toString(),
            type: "每日簽到",
        });

        let sign_msg_send_promise;

        if (fresh_rpg_data.daily_msg) {
            const emoji_calendar = await get_emoji("calendar", client);

            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle(`${emoji_calendar} | 每日簽到`)
                .setDescription(`你連續簽到了 \`${daily_times}\` 天，獲得了\`${amount}$\``)
                .setEmbedFooter(user.id);

            sign_msg_send_promise = user.send({ embeds: [embed] })
                .catch(error => {
                    if (error?.code === 50007) return;
                    throw error;
                });
        };

        await Promise.all([
            message.react("💰"),
            fresh_rpg_data.setDailyInfo({
                daily: new Date(),
                daily_times,
                daily_msg: fresh_rpg_data.daily_msg,
            }),
            sign_msg_send_promise || null,
        ]);

        return true;
    });
};

export const name = Events.MessageCreate;

/**
 *
 * @param {DogClient} client - Discord Client
 * @param {Message} message - Message Object
 */
export async function execute(client, message) {
    const { author: user, guild } = message;

    if (user.bot || !guild || !daily_sign_guildIDs.includes(guild.id)) return;

    await sign(message, client);
};