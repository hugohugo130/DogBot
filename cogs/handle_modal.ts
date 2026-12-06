import {
    inspect,
} from "node:util";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    Events,
    MessageFlags,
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
    isValidMode,
} from "../slashcmd/music/playbatch.ts";
import {
    getAudioTitle,
    getQueue,
    IsSupportMusicURL,
    IsValidURL,
    MusicTrack,
    search_until,
    URLAvaliable,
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
<<<<<<< HEAD
import DogClient from "../utils/customs/client.js";
=======
>>>>>>> 3b24f0a (refactor: import formatting)
import EmbedBuilder from "../utils/customs/embedBuilder.js";
import type DogClient from "../utils/customs/client.js";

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
                if (!isValidMode(mode)) throw new Error(`Invalid Mode: ${mode}`);
                if (!total_amount_str) throw new Error("Not enough args");

                let current = parseInt(current_str) || 0;
                const total_amount = parseInt(total_amount_str) || 0;
                const sessionID = given_sessionID || generateSessionId(32);

                switch (mode) {
                    case "url": {
                        const current_cache = client.music_playbatch_cache_url.get(sessionID) || {
                            owner: user.id,
                            tracks: [] as MusicTrack[],
                        };

                        if (current_cache.owner !== user.id) {
                            throw new Error("This session belongs to another user");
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
                                    && await URLAvaliable(url)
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

                                const result = await search_until(url, 1, {
                                    enable: true,
                                    URLOnly: true,
                                    isSupportMusic,
                                    track_name,
                                });

                                return result?.[0] ?? null;
                            }),
                        )).filter(t => t !== null);

                        const merged_tracks = current_tracks.concat(tracks);
                        const submitted_valid_length = tracks.length;

                        client.music_playbatch_cache_url.set(sessionID, {
                            ...current_cache,
                            tracks: merged_tracks,
                        });

                        current += fieldCount;

                        if (current < total_amount) {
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
                            client.music_playbatch_cache_url.delete(sessionID);
                            const emoji_playlist = await get_emoji("playlist", client);

                            const queue = getQueue(guild.id);
                            await Promise.all([
                                queue.addTracks(merged_tracks, true),
                                interaction.editReply({ content: `${emoji_playlist} | 成功新增了 \`${merged_tracks.length}\` 項曲目` }),
                            ]);
                        };

                        break;
                    }

                    case "file": {
                        const current_cache = client.music_playbatch_cache_file.get(sessionID) || {
                            owner: user.id,
                            tracks: [] as MusicTrack[],
                        };

                        if (current_cache.owner !== user.id) {
                            throw new Error("This session belongs to another user");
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
                                ?? []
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

                                const result = await search_until(url, 1, {
                                    enable: true,
                                    URLOnly: true,
                                    isSupportMusic: false,
                                    duration,
                                    track_name,
                                });

                                return result?.[0] ?? null;
                            }),
                        )).filter(t => t !== null);

                        const merged_tracks = current_tracks.concat(tracks);
                        const submitted_valid_length = tracks.length;

                        client.music_playbatch_cache_file.set(sessionID, {
                            ...current_cache,
                            tracks: merged_tracks,
                        });

                        current += uploaded_attachments.length;

                        if (current < total_amount) {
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
                            client.music_playbatch_cache_file.delete(sessionID);
                            const emoji_playlist = await get_emoji("playlist", client);

                            const queue = getQueue(guild.id);
                            await Promise.all([
                                queue.addTracks(merged_tracks, true),
                                interaction.editReply({ content: `${emoji_playlist} | 成功新增了 \`${merged_tracks.length}\` 項曲目` }),
                            ]);
                        };

                        break;
                    }
                };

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
