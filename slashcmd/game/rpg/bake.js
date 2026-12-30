import {
    SlashCommandBuilder,
    SlashCommandSubcommandBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    Collection,
} from "discord.js";

import {
    notEnoughItemEmbed,
    wrong_job_embed,
    get_emojis,
    bake,
    oven_slots,
    food_data,
    get_name_of_id,
    isFoodKey,
} from "../../../utils/rpg.ts";
import {
    load_bake_data,
    save_bake_data,
    withLock,
} from "../../../utils/file.js";
import {
    load_inventory,
    load_rpg_data,
} from "../../../utils/db/rpg.ts";
import {
    generateSessionId,
} from "../../../utils/random.js";
import {
    embed_error_color,
    embed_default_color,
    ovenSessionTTL,
} from "../../../utils/config.ts";
import EmbedBuilder from "../../../utils/customs/embedBuilder.js";
import DogClient from "../../../utils/customs/client.js";
import {
    saveOvenSessions,
} from "../../../utils/session_persistence.ts";

/** @import { ItemKey } from "../../../utils/rpg.ts" */

/**
 * Divide an amount by a number
 * @param {number} amount
 * @param {number} by
 * @returns {number[]}
 */
export function divide(amount, by) {
    // 檢查 amount 和 by 是否為整數（沒有小數點）
    if (!Number.isInteger(amount) || !Number.isInteger(by)) {
        throw new Error("amount 和 by 必須是整數");
    };

    // 檢查 by 是否為 0
    if (by === 0) {
        throw new Error("by 不能為 0");
    };

    // 如果 amount 可以被 by 整除
    if (amount % by === 0) {
        const value = amount / by;
        return Array(by).fill(value);
    };

    // 如果不能整除
    const baseValue = Math.floor(amount / by);
    const remainder = amount % by;

    // 創建結果陣列，先全部填充基礎值
    const result = Array(by).fill(baseValue);

    // 將餘數分配到最後幾個元素（每個加 1）
    for (let i = result.length - 1; i >= result.length - remainder; i--) {
        result[i]++;
    };

    return result;
};

/**
 * Handle /bake bake
 * @param {import("../../../utils/types").ChatInputCommandInteraction} interaction
 * @param {string} userId
 * @param {keyof typeof bake} item_id
 * @param {number} amount
 * @param {DogClient} client
 * @param {number} mode 1 = interaction.editReply, 2 = interaction.followUp
 * @returns {Promise<number | void>}
 */
async function bake_bake(interaction, userId, item_id, amount, client, mode = 1) {
    if (![1, 2].includes(mode)) throw new Error("mode must be 1 or 2");

    const [emoji_cross, emoji_drumstick] = await get_emojis(["crosS", "drumstick"], client);

    const [inventory, bake_data] = await Promise.all([
        load_inventory(userId),
        load_bake_data(userId)
    ]);

    const oven_remain_slots = oven_slots - (bake_data?.length || 0);

    if (oven_remain_slots <= 0) {
        const embed = new EmbedBuilder()
            .setColor(embed_error_color)
            .setTitle(`${emoji_cross} | 你的烤箱已經滿了`)
            .setEmbedFooter(interaction);

        if (mode === 1) {
            await interaction.editReply({ embeds: [embed] })
        } else {
            await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral })
        };

        return;
    };

    const allFoods = interaction.options.getBoolean("all") ?? false;

    // if (allFoods && !auto_amount) amount = inventory[first_food] || 0;
    if (allFoods) amount = inventory.get(item_id) ?? 0;

    const target_food = bake[item_id];
    if (!target_food) {
        throw new Error(`Cannot find the baking output of the food ${item_id}`);
    };
    const target_food_hunger = food_data[target_food];

    const duration = 60 * amount * target_food_hunger;

    const coal_amount = Math.ceil(amount / 2);

    /** @type { { item: ItemKey, amount: number }[] } */
    const item_need = [
        {
            item: item_id,
            amount,
        },
        {
            item: "coal",
            amount: coal_amount,
        },
    ];
    const item_missing = [];

    for (const need_item of item_need) {
        const current_item_id = need_item.item;
        const need_amount = need_item.amount;
        const have_amount = (inventory.get(current_item_id) || 0);

        if (have_amount < need_amount) {
            item_missing.push({
                item: current_item_id,
                amount: need_amount - have_amount,
            });
        };
    };

    if (item_missing.length > 0) {
        const embed = await notEnoughItemEmbed(item_missing, interaction, client);

        if (mode === 1) {
            await interaction.editReply({ embeds: [embed], components: [] });
        } else {
            await interaction.followUp({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
        };

        return 1;
    };

    const embed = new EmbedBuilder()
        .setColor(embed_default_color)
        .setTitle(`${emoji_drumstick} | 烘烤確認`)
        .setDescription(
            `將要烘烤 \`${amount}\` 個 \`${get_name_of_id(item_id)}\`
花費 \`${coal_amount}\` 個煤炭
預估時間：\`${duration / 60}\` 分鐘`)
        .setEmbedFooter(interaction);

    // 生成一個簡短的識別碼來代替完整的 item_need JSON
    const session_id = `${userId}_${generateSessionId(16)}`;

    // 將 item_need 資料儲存在全域變數或快取中
    if (!client.oven_sessions) client.oven_sessions = new Collection();

    client.oven_sessions.set(session_id, {
        userId,
        item_id,
        amount,
        coal_amount,
        duration,
        item_need,
        expiresAt: Date.now() + ovenSessionTTL,
    });

    await saveOvenSessions(client);

    const confirm_button = new ButtonBuilder()
        .setCustomId(`oven_bake|${userId}|${session_id}`)
        .setLabel("確認")
        .setStyle(ButtonStyle.Success);

    const cancel_button = new ButtonBuilder()
        .setCustomId(`cancel|${userId}|bake|${session_id}`)
        .setLabel("取消")
        .setStyle(ButtonStyle.Danger);

    const help_buy_coal_button = new ButtonBuilder()
        .setCustomId(`help|${userId}|command|rpg|buy`)
        .setLabel("購買煤炭？")
        .setStyle(ButtonStyle.Secondary);

    const row =
        /** @type {ActionRowBuilder<ButtonBuilder>} */
        (new ActionRowBuilder()
            .addComponents(confirm_button, cancel_button, help_buy_coal_button));

    const replyOption = { embeds: [embed], components: [row] };

    if (mode === 1) {
        await interaction.editReply(replyOption);
    } else {
        await interaction.followUp(replyOption);
    };

    return 0;
};

/**
 * @typedef BakeItemData
 * @property {string} userId
 * @property {number} coal_amount
 * @property {ItemKey} item_id
 * @property {ItemKey} output_item_id
 * @property {number} amount - output amount
 * @property {number} end_time
 */

/** @type {import("../../../utils/types").Slash} */
export const bakeSlash = {
    builder: new SlashCommandBuilder()
        .setName("bake")
        .setDescription("烤箱相關指令")
        .setNameLocalizations({
            "zh-TW": "烤箱",
            "zh-CN": "烤箱",
            "en-US": "bake",
        })
        .setDescriptionLocalizations({
            "zh-TW": "烤箱相關指令",
            "zh-CN": "烤箱相关指令",
            "en-US": "Oven related commands",
        })
        .addSubcommand(new SlashCommandSubcommandBuilder() // bake
            .setName("bake")
            .setNameLocalizations({
                "zh-TW": "烘烤",
                "zh-CN": "烘烤",
                "en-US": "bake",
            })
            .setDescription("烘烤食物")
            .setDescriptionLocalizations({
                "zh-TW": "烘烤食物",
                "zh-CN": "烘烤食物",
                "en-US": "bake delicious food",
            })
            .addStringOption(option =>
                option.setName("food")
                    .setNameLocalizations({
                        "zh-TW": "食物",
                        "zh-CN": "食物",
                        "en-US": "food",
                    })
                    .setDescription("Food that needs to be baked.")
                    .setDescriptionLocalizations({
                        "zh-TW": "需要烘烤的食物",
                        "zh-CN": "需要烘烤的食物",
                        "en-US": "Food that needs to be baked.",
                    })
                    .setRequired(false)
                    .setAutocomplete(true),
            )
            .addIntegerOption(option =>
                option.setName("amount")
                    .setNameLocalizations({
                        "zh-TW": "數量",
                        "zh-CN": "数量",
                        "en-US": "amount",
                    })
                    .setDescription("Baking quantity")
                    .setDescriptionLocalizations({
                        "zh-TW": "烘烤數量",
                        "zh-CN": "烘烤数量",
                        "en-US": "Baking quantity",
                    })
                    .setMinValue(1)
                    .setRequired(false),
            )
            .addBooleanOption(option =>
                option.setName("all")
                    .setNameLocalizations({
                        "zh-TW": "全部",
                        "zh-CN": "全部",
                        "en-US": "all",
                    })
                    .setDescription("Bake all selected foods")
                    .setDescriptionLocalizations({
                        "zh-TW": "烘焙全部選擇的食材",
                        "zh-CN": "烘焙全部选择的食材",
                        "en-US": "Bake all selected foods",
                    })
                    .setRequired(false),
            )
            .addStringOption(option => option
                .setName("auto_dispense_food")
                .setNameLocalizations({
                    "zh-TW": "自動分配食物",
                    "zh-CN": "自动分配食物",
                    "en-US": "auto_dispense_food",
                })
                .setDescription("Smartly distribute food or amount of food to the oven")
                .setDescriptionLocalizations({
                    "zh-TW": "智能分配食物或食物的數量到烤箱中",
                    "zh-CN": "智能分配食物或食物的数量到烤箱中",
                    "en-US": "Smartly distribute food or amount of food to the oven",
                })
                .setRequired(false)
                .addChoices(
                    {
                        name: `物品數量`,
                        value: `amount`,
                    },
                    {
                        name: `食物`,
                        value: `foods`,
                    },
                ),
            ),
        )
        .addSubcommand(new SlashCommandSubcommandBuilder() // info
            .setName("info")
            .setNameLocalizations({
                "zh-TW": "資訊",
                "zh-CN": "资讯",
                "en-US": "info",
            })
            .setDescription("查看目前烤箱狀態")
            .setDescriptionLocalizations({
                "zh-TW": "查看目前烤箱狀態",
                "zh-CN": "查看目前烤箱状态",
                "en-US": "View current oven status",
            })
        )
        .addSubcommand(new SlashCommandSubcommandBuilder() // get
            .setName("get")
            .setNameLocalizations({
                "zh-TW": "取出",
                "zh-CN": "取出",
                "en-US": "get",
            })
            .setDescription("從烤箱取出食物")
            .setDescriptionLocalizations({
                "zh-TW": "從烤箱取出食物",
                "zh-CN": "从烤箱取出食物",
                "en-US": "Take food out from oven",
            })
            .addIntegerOption(option =>
                option.setName("id")
                    .setNameLocalizations({
                        "zh-TW": "編號",
                        "zh-CN": "编号",
                        "en-US": "id",
                    })
                    .setDescription("The item id to be retrieved (1, 2, 3...)")
                    .setDescriptionLocalizations({
                        "zh-TW": "要取出的物品編號 (1, 2, 3...)",
                        "zh-CN": "要取出的物品编号 (1, 2, 3...)",
                        "en-US": "The item id to be retrieved (1, 2, 3...)",
                    })
                    .setRequired(false)
                    .setMinValue(1)
                    .setMaxValue(oven_slots),
            )
            .addBooleanOption(option =>
                option.setName("all")
                    .setNameLocalizations({
                        "zh-TW": "全部",
                        "zh-CN": "全部",
                        "en-US": "all",
                    })
                    .setDescription("Bake all selected foods")
                    .setDescriptionLocalizations({
                        "zh-TW": "烘焙全部選擇的食材",
                        "zh-CN": "烘焙全部选择的食材",
                        "en-US": "Bake all selected foods",
                    })
                    .setRequired(false),
            ),
        ),
    allowedContext: ["guild"],
    stage: "beta",

    async execute(interaction, client) {
        const userId = interaction.user.id;

        const first_food = interaction.options.getString("food", false);
        const auto_amount = interaction.options.getString("auto_dispense_food", false) ?? false;

        return await withLock("bake", userId, async () => {
            let rpg_data = await load_rpg_data(userId);
            const [inventory, bake_data, [wrongJobEmbed, row], [emoji_cross, emoji_drumstick]] = await Promise.all([
                load_inventory(userId),
                load_bake_data(userId),
                wrong_job_embed(rpg_data, "/bake", userId, interaction, client),
                get_emojis(["crosS", "drumstick"], client),
            ]);

            if (wrongJobEmbed) return await interaction.reply({ embeds: [wrongJobEmbed], components: row ? [row] : [], flags: MessageFlags.Ephemeral });

            switch (interaction.options.getSubcommand()) {
                case "bake": {
                    const oven_remain_slots = oven_slots - (bake_data?.length || 0);

                    if (oven_remain_slots < 1) {
                        const error_embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你的烤箱已經滿了`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [error_embed], flags: MessageFlags.Ephemeral });
                    };

                    if (!first_food || !isFoodKey(first_food) || !bake[first_food]) {
                        const error_embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 找不到這個烘培配方`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [error_embed], flags: MessageFlags.Ephemeral });
                    };

                    if (first_food && !inventory.get(first_food)) {
                        const error_embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你沒有這個食物`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [error_embed], flags: MessageFlags.Ephemeral });
                    };

                    let items = first_food ? [first_food] : [];
                    let amounts = [interaction.options.getInteger("amount") ?? 1];
                    const allFoods = interaction.options.getBoolean("all") ?? false;

                    if (!first_food && !allFoods && !auto_amount) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你什麼也沒有選擇`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (!first_food && amounts[0] && !allFoods && !auto_amount) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的數量`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (first_food && auto_amount === "foods") {
                        const item_name = get_name_of_id(first_food);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 指定食物和自動分配食物不能一起用`)
                            .setDescription(`如果你想要自動分配${item_name}的數量，可以改成自動分配物品數量`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (allFoods && auto_amount) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 烘培所有指定食物和自動挑選食物不能一起用`)
                            .setDescription(`如果你想要自動挑選食物，可以直接選"自動挑選食物"，會自動幫你選可以烘培、最多的物品`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (!first_food && auto_amount === "amount") {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 自動選擇數量需要指定食物`)
                            .setDescription("這樣才可以自動分配目前所有食物的數量，並放進目前可以烘培的位置")
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (allFoods && !auto_amount && first_food) {
                        amounts = [inventory.get(first_food) || 1];
                    } else if (auto_amount) {
                        if (auto_amount === "amount" && first_food) {
                            amounts = divide(inventory.get(first_food) ?? 0, oven_remain_slots);
                        } else { // auto_amount === "foods"
                            const entries = /** @type {[keyof typeof bake, number][]} */ (inventory.entries().toArray()
                                .filter(([key]) => key in bake))                   // 過濾掉不可烘烤的物品
                                .sort(([, valueA], [, valueB]) => valueB - valueA) // 按數量降序排序
                                .slice(0, oven_remain_slots);                      // 取前 {oven_remain_slots} 個物品

                            items = entries.map(([key]) => key);
                            amounts = entries.map(([, value]) => value);
                        };
                    };

                    // 每項烘烤的煤炭需求為 ceil(amount / 2)，不可聚合後再取 ceil，否則多個奇數 amount 會低估
                    const total_need_coal = amounts.reduce((sum, amount) => sum + Math.ceil(amount / 2), 0);
                    const coal_amount = inventory.get("coal") ?? 0;

                    if (coal_amount < total_need_coal) {
                        const item_list = [{
                            item: "coal",
                            amount: total_need_coal - coal_amount,
                        }];

                        return await interaction.reply({ embeds: [await notEnoughItemEmbed(item_list)] });
                    };

                    await interaction.deferReply();

                    let handled = false;
                    for (const [index, item] of items.entries()) {
                        const amount = amounts[index];
                        if (!amount) continue;

                        handled = true;
                        await bake_bake(interaction, userId, item, amount, client, index === 0 ? 1 : 2);
                    };

                    if (!handled) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 沒有可以烘烤的食物`)
                            .setEmbedFooter(interaction);

                        await interaction.editReply({ embeds: [embed] });
                    };

                    break;
                }

                case "info": {
                    await interaction.deferReply();

                    const used_slots = bake_data ? bake_data.length : 0;
                    const current_time = Math.floor(Date.now() / 1000);

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_drumstick} | 你的烤箱使用狀況`)
                        .setDescription(`使用率 \`[${used_slots} / ${oven_slots}]\``)
                        .setEmbedFooter(interaction);

                    if (!bake_data || bake_data.length === 0) {
                        embed.setDescription(`使用率 \`[${used_slots} / ${oven_slots}]\`\n\n你的烤箱目前是空的`);
                    } else {
                        for (let i = 0; i < Math.min(25, bake_data.length); i++) {
                            const item = bake_data[i];
                            const input_name = get_name_of_id(item.item_id);
                            const output_name = get_name_of_id(item.output_item_id);

                            const total_duration = item.amount * 60;
                            const start_time = item.end_time - total_duration;
                            const elapsed_time = current_time - start_time;
                            const progress = Math.min(100, Math.max(0, (elapsed_time / total_duration) * 100));

                            const time_ago = `<t:${item.end_time}:R>`;

                            embed.addFields({
                                name: `${i + 1}. ${input_name} x${item.amount}`,
                                value: `=> ${output_name}x${item.amount} (完成度：${Math.round(progress)}% ${time_ago})`,
                                inline: false
                            });
                        };
                    };

                    await interaction.editReply({ embeds: [embed] });
                    break;
                }

                case "get": {
                    await interaction.deferReply();

                    if (!bake_data || bake_data.length === 0) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你的烤箱是空的`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ embeds: [embed] });
                    };

                    const embeds = [];
                    const current_time = Math.floor(Date.now() / 1000);

                    /** @param {number} index */
                    const getBakeItemEmbed = async (index) => {
                        const item = bake_data[index];
                        if (current_time < item.end_time) {
                            return new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 烘烤還沒完成`)
                                .setEmbedFooter(interaction);
                        };

                        // 從烤箱移除該物品
                        bake_data.splice(index, 1);

                        await Promise.all([
                            inventory.add_item(item.output_item_id, item.amount),
                            save_bake_data(userId, bake_data),
                        ]);

                        return new EmbedBuilder()
                            .setColor(embed_default_color)
                            .setTitle(`${emoji_drumstick} | 成功從烤箱取出了 ${get_name_of_id(item.output_item_id)}x${item.amount}`)
                            .setEmbedFooter(interaction);
                    };

                    if (interaction.options.getBoolean("all")) {
                        // 由後往前處理，避免 splice 後索引位移
                        for (let index = bake_data.length - 1; index >= 0; index--) {
                            embeds.unshift(await getBakeItemEmbed(index));
                        };
                    } else {
                        const index = (interaction.options.getInteger("id") ?? 1) - 1;

                        if (index < 0 || index >= bake_data.length) {
                            embeds.push(
                                new EmbedBuilder()
                                    .setColor(embed_error_color)
                                    .setTitle(`${emoji_cross} | 錯誤的物品編號`)
                                    .setEmbedFooter(interaction),
                            );
                        } else {
                            embeds.push(await getBakeItemEmbed(index));
                        };
                    };

                    await interaction.editReply({ embeds });
                    break;
                }
            };
        });
    },
};
