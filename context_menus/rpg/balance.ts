import {
    ApplicationCommandType,
    ApplicationIntegrationType,
    ContextMenuCommandBuilder,
    InteractionContextType,
    MessageFlags,
} from "discord.js";

import type {
    ContextMenu,
} from "../../utils/types.d.ts";
import {
    in_privacy,
    load_rpg_data,
} from "../../utils/db/rpg.ts";
import {
    embed_default_color,
    embed_error_color,
} from "../../utils/config.ts";
import {
    firstPrefix,
    get_emoji,
} from "../../utils/rpg.ts";
import {
    MockMessage,
    rpg_handler,
} from "../../cogs/rpg/msg_handler.js";
import EmbedBuilder from "../../utils/customs/embedBuilder.js";

export const BalanceMenu: ContextMenu = {
    builder: new ContextMenuCommandBuilder()
        .setName("balance")
        .setNameLocalizations({
            "zh-CN": "金钱",
            "zh-TW": "金錢",
        })
        .setType(ApplicationCommandType.User)
        .setContexts(InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel)
        .setIntegrationTypes(ApplicationIntegrationType.UserInstall),

    async execute(interaction, client) {
        if (!interaction.isUserContextMenuCommand()) return;
        const { user, targetUser, guild, channel } = interaction;

        const isMe = user.id === targetUser.id;

        if (
            !isMe
            && !(await in_privacy(targetUser.id, "money"))
        ) {
            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 對方不允許其他人偷看他的金錢`)
                .setEmbedFooter(interaction);

            return await interaction.reply({
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });
        };

        if (isMe) { // 換成執行 &m
            const prefix = await firstPrefix(guild?.id);

            const res = await rpg_handler({
                client,
                message: new MockMessage(`${prefix}m`, null, user, guild),
                bypass_rpg_check: true,
                dm: channel?.isDMBased(),
                mode: 1,
            });

            await interaction.reply(res);
        } else {
            const targetUserRPGData = await load_rpg_data(targetUser.id);
            const { money } = targetUserRPGData;

            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle("💰 | 對方的金錢")
                .setDescription(`對方現在有 \`${money.toLocaleString()}$\``)
                .setTimestamp();

            return await interaction.reply({
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });
        };
    },
};
