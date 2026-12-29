import {
    inspect,
} from "node:util";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    Events,
    MessageFlags,
    TextChannel,
    ThreadChannel,
    VoiceChannel,
} from "discord.js";

import {
    get_logger,
} from "../utils/logger.js";
import {
    get_emoji,
    get_loophole_embed,
} from "../utils/rpg.ts";
import {
    getComponentCount,
    getMusicPlayerLimitEmbed,
    getPlayBatchVoiceChannel,
    isMusicPlayerLimitReached,
    isPlayBatchCacheExpired,
    isValidPlayBatchMode,
} from "../slashcmd/music/playbatch.ts";
import {
    getAudioTitle,
    getQueue,
    IsSupportMusicURL,
    IsValidURL,
    MusicTrack,
    search_until,
    URLAvaliable,
    youHaveToJoinVC_Embed,
} from "../utils/music/music.js";
import {
    asyncFilter,
} from "../utils/load_cogs.ts";
import {
    generateSessionId,
} from "../utils/random.js";
import {
    embed_default_color,
} from "../utils/config.ts";
import EmbedBuilder from "../utils/customs/embedBuilder.js";
import type DogClient from "../utils/customs/client.js";
import {
    savePlayBatchUrlSessions,
    savePlayBatchFileSessions,
    forgetPlayBatchUrlSession,
    forgetPlayBatchFileSession,
} from "../utils/session_persistence.ts";

const logger = get_logger();

export const name = Events.InteractionCreate;
export const execute = async function (
    client: DogClient,
    interaction: import("discord.js").Interaction,
): Promise<unknown> {
    if (!interaction.isModalSubmit?.()) return;

    const { customId, fields, guild, user } = interaction;
    const [category, ...otherCustomIDs] = customId.split("|");

    if (!guild) return; // 斜線指令的 allowedContext 需要調整為 ["guild"]

    try {
        switch (category) {
            case "music_playbatch": {
                // url / file; 總檔案/URL 數量; 目前給了多少個檔案/URL; sessionID
                const [mode, total_amount_str, current_str = "0", given_sessionID = null] = otherCustomIDs;
                if (!isValidPlayBatchMode(mode)) throw new Error(`Invalid Mode: ${mode}`);
                if (!total_amount_str) throw new Error("Not enough args");

                let current = parseInt(current_str) || 0;
                const total_amount = parseInt(total_amount_str) || 0;
                const sessionID = given_sessionID || generateSessionId(32);

                const playbatchLockKey = given_sessionID
                    ? sessionID
                    : `new:${user.id}:${mode}`;

                if (client.lock.playbatch.has(playbatchLockKey)) {
                    throw new Error("Playbatch session is already being processed");
                };

                client.lock.playbatch.add(playbatchLockKey);

                try {
                    switch (mode) {
                        case "url": {
                            const existing_cache = client.music_playbatch_cache_url.get(sessionID);
                            if (given_sessionID) {
                                if (!existing_cache || isPlayBatchCacheExpired(existing_cache)) {
                                    client.music_playbatch_cache_url.delete(sessionID);
                                    void forgetPlayBatchUrlSession(sessionID);
                                    throw new Error("Playbatch session expired or does not exist");
                                };

                                if (existing_cache.owner !== user.id) {
                                    throw new Error("This session belongs to another user");
                                };
                            };

                            const current_cache = existing_cache ?? {
                                owner: user.id,
                                tracks: [] as MusicTrack[],
                                updatedAt: Date.now(),
                            };

                            const { tracks: current_tracks } = current_cache;
                            const fieldCount = getComponentCount(mode, total_amount, current);
                            if (fieldCount <= 0) throw new Error("No fields to read (progress already at total)");

                            const [
                                /* discarded */,
                                urls,
                            ] = await Promise.all([
                                interaction.deferReply({ flags: MessageFlags.Ephemeral }),
                                asyncFilter(
                                    [...Array(fieldCount).keys()]
                                        .map(i => fields.getTextInputValue(`url_${i}`)),

                                    async (url) =>
                                        url !== ""
                                        && IsValidURL(url)
                                        && await URLAvaliable(url),
                                ),
                            ] as const);

                            const tracks = (await Promise.all(
                                urls.map(async (url) => {
                                    const [
                                        track_name,
                                        isSupportMusic,
                                    ] = await Promise.all([
                                        getAudioTitle(url),
                                        IsSupportMusicURL(url),
                                    ] as const);

                                    try {
                                        const result = await search_until(url, 1, {
                                            enable: true,
                                            URLOnly: true,
                                            isSupportMusic,
                                            track_name,
                                        });

                                        return result?.[0] ?? null;
                                    } catch {
                                        return null;
                                    };
                                }),
                            )).filter(t => t !== null);

                            const merged_tracks = current_tracks.concat(tracks);
                            const submitted_valid_length = tracks.length;

                            current += fieldCount;

                            if (current < total_amount) {
                                client.music_playbatch_cache_url.set(sessionID, {
                                    ...current_cache,
                                    tracks: merged_tracks,
                                    updatedAt: Date.now(),
                                });

                                await savePlayBatchUrlSessions(client);

                                const emoji_Tick = await get_emoji("Tick", client);
                                const embed = new EmbedBuilder()
                                    .setColor(embed_default_color)
                                    .setTitle(`${emoji_Tick} | 提交成功! (提交了 ${submitted_valid_length} 則有效曲目)`)
                                    .setDescription(`按下方的「繼續」按鈕填寫下一批 URL，或者按「取消」`)
                                    .setEmbedFooter(interaction);

                                const row = new ActionRowBuilder<ButtonBuilder>()
                                    .addComponents(
                                        new ButtonBuilder()
                                            .setCustomId(`music|${user.id}|playbatch_continue|${mode}|${total_amount}|${current}|${sessionID}`)
                                            .setLabel("繼續")
                                            .setStyle(ButtonStyle.Primary),

                                        new ButtonBuilder()
                                            .setCustomId(`music|${user.id}|playbatch_cancel|${mode}|${sessionID}`)
                                            .setLabel("取消")
                                            .setStyle(ButtonStyle.Danger),
                                    );

                                await interaction.editReply({ embeds: [embed], components: [row] });
                            } else {
                                const voiceChannel = getPlayBatchVoiceChannel(interaction);
                                const limitReached = isMusicPlayerLimitReached();

                                if (!voiceChannel || limitReached) {
                                    // 保留已累積的 session，讓使用者排除原因後可以重試
                                    const embed = !voiceChannel
                                        ? await youHaveToJoinVC_Embed(interaction, client)
                                        : await getMusicPlayerLimitEmbed(client, interaction);

                                    const retryRow = new ActionRowBuilder<ButtonBuilder>()
                                        .addComponents(
                                            new ButtonBuilder()
                                                .setCustomId(`music|${user.id}|playbatch_continue|${mode}|${total_amount}|${current - fieldCount}|${sessionID}`)
                                                .setLabel("重試")
                                                .setStyle(ButtonStyle.Primary),
                                        );

                                    await interaction.editReply({
                                        embeds: [embed],
                                        components: existing_cache ? [retryRow] : [],
                                    });
                                } else {
                                    client.music_playbatch_cache_url.delete(sessionID);
                                    void forgetPlayBatchUrlSession(sessionID);

                                    const queue = getQueue(guild.id);
                                    if (voiceChannel instanceof VoiceChannel && queue.voiceChannel?.id !== voiceChannel.id && !queue.isPlaying() && !queue.currentTrack) {
                                        queue.setVoiceChannel(voiceChannel);
                                    };

                                    if (
                                        !queue.textChannel
                                        && interaction.channel
                                        && interaction.channel.isSendable()
                                    ) {
                                        queue.setTextChannel(interaction.channel);
                                    };

                                    const added = await queue.addTracks(merged_tracks, true);
                                    let content;

                                    if (added <= 0) {
                                        const emoji_cross = await get_emoji("crosS", client);

                                        content = `${emoji_cross} | 未能新增任何曲目`;
                                    } else if (!queue.isPlaying() && !queue.currentTrack) {
                                        const emoji_playlist = await get_emoji("playlist", client);

                                        content = `${emoji_playlist} | 已加入 \`${added}\` 項曲目，但未能立即播放`;
                                    } else {
                                        const emoji_playlist = await get_emoji("playlist", client);

                                        content = `${emoji_playlist} | 成功新增了 \`${added}\` 項曲目`;
                                    };

                                    await interaction.editReply({
                                        content,
                                        embeds: [],
                                        components: [],
                                    });
                                };
                            };

                            break;
                        }

                        case "file": {
                            const existing_cache = client.music_playbatch_cache_file.get(sessionID);
                            if (given_sessionID) {
                                if (!existing_cache || isPlayBatchCacheExpired(existing_cache)) {
                                    client.music_playbatch_cache_file.delete(sessionID);
                                    void forgetPlayBatchFileSession(sessionID);
                                    throw new Error("Playbatch session expired or does not exist");
                                };

                                if (existing_cache.owner !== user.id) {
                                    throw new Error("This session belongs to another user");
                                };
                            };

                            const current_cache = existing_cache ?? {
                                owner: user.id,
                                tracks: [] as MusicTrack[],
                                updatedAt: Date.now(),
                            };

                            const { tracks: current_tracks } = current_cache;
                            const fieldCount = getComponentCount(mode, total_amount, current);
                            if (fieldCount <= 0) throw new Error("No fields to read (progress already at total)");

                            const uploaded_attachments = [...Array(fieldCount).keys()]
                                .map(i =>
                                    fields
                                        .getUploadedFiles(`file_${i}`)
                                        ?.values()
                                        .toArray()
                                    ?? [],
                                )
                                .flat();

                            const [
                            /* discarded */,
                                attachments,
                            ] = await Promise.all([
                                interaction.deferReply({ flags: MessageFlags.Ephemeral }),
                                asyncFilter(
                                    uploaded_attachments,
                                    async (attachment) => {
                                        const url = attachment.url;
                                        return !!(
                                            url
                                            && IsValidURL(url)
                                            && await URLAvaliable(url)
                                            && attachment.duration // <----------------
                                        );                                        //  |
                                    },                                            //  |
                                ),                                                //  |
                            ] as const);                                          //  |
                            //                                                        |
                            const tracks = (await Promise.all(                    //  |
                                attachments.map(async (att) => {                  //  |
                                    const url = att.url;                          //  |
                                    const duration: number = att.duration! * 1000 // -|

                                    const track_name = (
                                        await getAudioTitle(url)
                                        || att.title
                                        || att.name
                                    );

                                    try {
                                        const result = await search_until(url, 1, {
                                            enable: true,
                                            URLOnly: true,
                                            isSupportMusic: false,
                                            duration,
                                            track_name,
                                        });

                                        return result?.[0] ?? null;
                                    } catch {
                                        return null;
                                    }
                                }),
                            )).filter(t => t !== null);

                            const merged_tracks = current_tracks.concat(tracks);
                            const submitted_valid_length = tracks.length;

                            current += uploaded_attachments.length;

                            if (current < total_amount) {
                                client.music_playbatch_cache_file.set(sessionID, {
                                    ...current_cache,
                                    tracks: merged_tracks,
                                    updatedAt: Date.now(),
                                });

                                await savePlayBatchFileSessions(client);

                                const emoji_Tick = await get_emoji("Tick", client);
                                const embed = new EmbedBuilder()
                                    .setColor(embed_default_color)
                                    .setTitle(`${emoji_Tick} | 提交成功! (提交了 ${submitted_valid_length} 則有效曲目)`)
                                    .setDescription(`按下方的「繼續」按鈕填寫下一批檔案，或者按「取消」`)
                                    .setEmbedFooter(interaction);

                                const row = new ActionRowBuilder<ButtonBuilder>()
                                    .addComponents(
                                        new ButtonBuilder()
                                            .setCustomId(`music|${user.id}|playbatch_continue|${mode}|${total_amount}|${current}|${sessionID}`)
                                            .setLabel("繼續")
                                            .setStyle(ButtonStyle.Primary),

                                        new ButtonBuilder()
                                            .setCustomId(`music|${user.id}|playbatch_cancel|${mode}|${sessionID}`)
                                            .setLabel("取消")
                                            .setStyle(ButtonStyle.Danger),
                                    );

                                await interaction.editReply({ embeds: [embed], components: [row] });
                            } else {
                                const voiceChannel = getPlayBatchVoiceChannel(interaction);
                                const limitReached = isMusicPlayerLimitReached();

                                if (!voiceChannel || limitReached) {
                                    // 保留已累積的 session，讓使用者排除原因後可以重試
                                    const embed = !voiceChannel
                                        ? await youHaveToJoinVC_Embed(interaction, client)
                                        : await getMusicPlayerLimitEmbed(client, interaction);

                                    const retryRow = new ActionRowBuilder<ButtonBuilder>()
                                        .addComponents(
                                            new ButtonBuilder()
                                                .setCustomId(`music|${user.id}|playbatch_continue|${mode}|${total_amount}|${current - uploaded_attachments.length}|${sessionID}`)
                                                .setLabel("重試")
                                                .setStyle(ButtonStyle.Primary),
                                        );

                                    await interaction.editReply({
                                        embeds: [embed],
                                        components: existing_cache ? [retryRow] : [],
                                    });
                                } else {
                                    client.music_playbatch_cache_file.delete(sessionID);
                                    void forgetPlayBatchFileSession(sessionID);

                                    const queue = getQueue(guild.id);
                                    if (voiceChannel instanceof VoiceChannel && queue.voiceChannel?.id !== voiceChannel.id && !queue.isPlaying() && !queue.currentTrack) {
                                        queue.setVoiceChannel(voiceChannel);
                                    };

                                    if (!queue.textChannel
                                        && interaction.channel
                                        && (interaction.channel instanceof TextChannel || interaction.channel instanceof ThreadChannel)
                                        && interaction.channel.isSendable()) {
                                        queue.setTextChannel(interaction.channel);
                                    };

                                    const added = await queue.addTracks(merged_tracks, true);
                                    let content;

                                    if (added <= 0) {
                                        const emoji_cross = await get_emoji("crosS", client);

                                        content = `${emoji_cross} | 未能新增任何曲目`;
                                    } else if (!queue.isPlaying() && !queue.currentTrack) {
                                        const emoji_playlist = await get_emoji("playlist", client);

                                        content = `${emoji_playlist} | 已加入 \`${added}\` 項曲目，但未能立即播放`;
                                    } else {
                                        const emoji_playlist = await get_emoji("playlist", client);

                                        content = `${emoji_playlist} | 成功新增了 \`${added}\` 項曲目`;
                                    };

                                    await interaction.editReply({
                                        content,
                                        embeds: [],
                                        components: [],
                                    });
                                }
                            };

                            break;
                        }
                    };
                } finally {
                    client.lock.playbatch.delete(playbatchLockKey);
                }

                break;
            }
        };
    } catch (error) {
        const errorStack = inspect(error, { depth: null });

        if (errorStack.includes("Unknown Interaction")) return;
        logger.error(`處理模態框 (Modal) 時出錯：${errorStack}`);

        const embeds = await get_loophole_embed(error instanceof Error ? error : errorStack, interaction, client);
        try {
            if (interaction.deferred || interaction.replied) {
                await interaction.followUp({ content: "", embeds, components: [], flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ embeds, flags: MessageFlags.Ephemeral });
            };
        } catch {
            // 忽略所有錯誤 :D
        };
    };
};
