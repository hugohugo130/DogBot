import {
    Events,
    Colors,
    MessageFlags,
} from "discord.js";

import {
    loadData,
} from "../utils/file.js";
import EmbedBuilder from "../utils/customs/embedBuilder.js";
import DogClient from "../utils/customs/client.js";
import {
    get_logger,
} from "../utils/logger.js";

const logger = get_logger();

/**
 * @param {import("discord.js").VoiceBasedChannel | null} channel
 * @param {import("discord.js").MessageCreateOptions} payload
 */
async function sendNotification(channel, payload) {
    if (!channel || !channel.isSendable?.()) return;

    try {
        await channel.send(payload);
    } catch (error) {
        logger.error(`語音通知發送失敗 (${channel.id}): ${error instanceof Error ? error.message : String(error)}`);
    };
};

export const name = Events.VoiceStateUpdate;

/**
 * @param {DogClient} _client
 * @param {import("discord.js").VoiceState} oldState
 * @param {import("discord.js").VoiceState} newState
 */
export async function execute(_client, oldState, newState) {
    const guild = newState.guild;
    const member = newState.member;
    const user = member?.user;

    if (!user || user.bot) return;

    const guildData = await loadData(guild.id);
    if (!guildData["voiceNotification"]) return;

    if (
        oldState.channel === null
        && newState.channel !== null
    ) { // 加入
        const channel = newState.channel;

        const embed = new EmbedBuilder()
            .setColor(Colors.Green)
            .setDescription(`:inbox_tray: ${member.toString()}`)
            .setTimestamp();

        await sendNotification(channel, { embeds: [embed], flags: [MessageFlags.SuppressNotifications] });

    } else if (
        oldState.channel !== null
        && newState.channel === null
    ) { // 離開
        const channel = oldState.channel;

        const embed = new EmbedBuilder()
            .setColor(Colors.Red)
            .setDescription(`:outbox_tray: ${member.toString()}`)
            .setTimestamp();

        await sendNotification(channel, { embeds: [embed], flags: [MessageFlags.SuppressNotifications] })

    } else if (
        oldState.channel !== null
        && newState.channel !== null
        && oldState.channel !== newState.channel
    ) { // 移動
        const before_channel = oldState.channel;
        const after_channel = newState.channel;

        const before_embed = new EmbedBuilder()
            .setColor(Colors.Blue)
            .setDescription(`:arrows_counterclockwise: ${member.toString()} (:outbox_tray: ➜ ${after_channel.toString()})`)
            .setTimestamp();

        await sendNotification(before_channel, { embeds: [before_embed], flags: [MessageFlags.SuppressNotifications] });

        const after_embed = new EmbedBuilder()
            .setColor(Colors.Blue)
            .setDescription(`:arrows_counterclockwise: ${member.toString()} (${before_channel.toString()} ➜ :inbox_tray:`)
            .setTimestamp();

        await sendNotification(after_channel, { embeds: [after_embed], flags: [MessageFlags.SuppressNotifications] });
    };
};
