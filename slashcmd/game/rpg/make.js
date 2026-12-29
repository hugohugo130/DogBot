import {
    SlashCommandBuilder,
    MessageFlags,
} from "discord.js";

import {
    get_name_of_id,
    get_emojis,
    recipes,
    tags,
    get_id_of_name,
    isRecipe,
    getTagKey,
    isTagKey,
} from "../../../utils/rpg.ts";
import {
    load_inventory,
} from "../../../utils/db/rpg.ts";
import {
    embed_error_color,
    embed_default_color,
} from "../../../utils/config.ts";
import {
    item_exists,
} from "../../../cogs/rpg/msg_handler.js";
import EmbedBuilder from "../../../utils/customs/embedBuilder.js";

/** @type {import("../../../utils/types").Slash} */
export const makeSlash = {
    builder: new SlashCommandBuilder()
        .setName("make")
        .setDescription("Craft items and weapons")
        .setNameLocalizations({
            "zh-TW": "製作",
            "zh-CN": "制作",
        })
        .setDescriptionLocalizations({
            "zh-TW": "合成製作武器和物品",
            "zh-CN": "合成制造武器和物品",
        })
        .addStringOption(option =>
            option.setName("item")
                .setNameLocalizations({
                    "zh-TW": "物品",
                    "zh-CN": "物品",
                })
                .setDescription("The item to be crafted")
                .setDescriptionLocalizations({
                    "zh-TW": "要合成的物品",
                    "zh-CN": "要合成的物品",
                })
                .setAutocomplete(true)
                .setRequired(true),
        )
        .addIntegerOption(option =>
            option.setName("amount")
                .setNameLocalizations({
                    "zh-TW": "數量",
                    "zh-CN": "数量",
                })
                .setDescription("The amount to be crafted")
                .setDescriptionLocalizations({
                    "zh-TW": "要合成的數量",
                    "zh-CN": "要合成的数量",
                })
                .setMinValue(1)
                .setRequired(false),
        ),
    allowedContext: ["dm", "guild"],
    stage: "beta",

    async execute(interaction, client) {
        const userid = interaction.user.id;

        const [inventory, [emoji_toolbox, emoji_cross]] = await Promise.all([
            load_inventory(userid),
            get_emojis(["toolbox", "crosS"], client),
        ]);

        const original_item_id = interaction.options.getString("item", true);
        const amount = interaction.options.getInteger("amount") ?? 1;

        const item_id = get_id_of_name(
            original_item_id
                .split("(")[0]
                .trim()
        );

        if (!item_exists(item_id)) {
            const error_embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 我不知道 ${original_item_id} 是什麼`)
                .setEmbedFooter(interaction);

            return await interaction.reply({ embeds: [error_embed], flags: MessageFlags.Ephemeral });
        };

        if (!isRecipe(item_id)) {
            const error_embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 這種物品不能被製作`)
                .setEmbedFooter(interaction);

            return await interaction.reply({ embeds: [error_embed], flags: MessageFlags.Ephemeral });
        };

        const item_required = recipes[item_id].input;

        /** @type {Partial<Record<import("../../../utils/rpg.ts").ItemKey, number>>} */
        const item_need = {};

        /** @type {{ name: import("../../../utils/rpg.ts").NameReverseKey, amount: number }[]} */
        const item_missing = [];

        for (const { item: need_item, amount: count } of item_required) {
            const item_id = !isTagKey(need_item)
                ? need_item
                : (() => {
                    const items_of_tag = tags[getTagKey(need_item)];
                    const needed = count * amount;
                    return items_of_tag.find(item => (inventory.get(item) ?? 0) >= needed)
                        ?? items_of_tag.reduce(
                            (best, item) => (inventory.get(item) ?? 0) > (inventory.get(best) ?? 0) ? item : best,
                            items_of_tag[0],
                        );
                })();

            const current_value = item_need[item_id] ?? 0
            item_need[item_id] = current_value + (count * amount);
        };

        for (const [need_item, amount] of /** @type {[import("../../../utils/rpg.ts").ItemKey, number][]} */ (Object.entries(item_need))) {
            const have_amount = (inventory.get(need_item) ?? 0);
            if (have_amount < amount) {
                item_missing.push({
                    name: get_name_of_id(need_item),
                    amount: amount - have_amount,
                });
            };
        };

        if (item_missing.length) {
            const embed = new EmbedBuilder()
                .setTitle(`${emoji_cross} | 你沒有足夠的材料`)
                .setColor(embed_error_color)
                .setDescription(`你缺少了 ${item_missing.map(missing => `${missing.name} \`x${missing.amount}\`個`).join("、")}`)
                .setEmbedFooter(interaction);

            return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        };

        const output_amount = recipes[item_id].amount * amount;

        await Promise.all([
            ... /** @type {[import("../../../utils/rpg.ts").ItemKey, number][]} */(Object
                .entries(item_need))
                .map(([item, amount]) => inventory.subtract_item(item, amount)),
            inventory.add_item(item_id, output_amount),
            interaction.deferReply(),
        ]);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_toolbox} | 製作物品`)
            .setDescription(`你製作出了 \`${output_amount}\` 個 ${get_name_of_id(item_id)}`)
            .setEmbedFooter(interaction);

        await interaction.editReply({ embeds: [embed] });
    },
};
