import {
    SlashCommandBuilder,
    MessageFlags,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    TextChannel,
    ThreadChannel,
} from "discord.js";
import {
    getVoiceConnection,
    joinVoiceChannel,
} from "@discordjs/voice";
import {
    Soundcloud,
} from "soundcloud.ts";

import {
    get_logger,
} from "../../utils/logger.js";
import {
    getNowPlayingEmbed,
} from "./nowplaying.js";
import {
    generateSessionId,
} from "../../utils/random.js";
import {
    get_emojis,
    get_emoji,
} from "../../utils/rpg.ts";
import {
    search_until,
    IsValidURL,
    getQueue,
    youHaveToJoinVC_Embed,
    fixStructure,
    getPlayingPlayers,
    URLAvaliable,
    GDriveDirectLink,
    IsSupportMusicURL,
} from "../../utils/music/music.js";
import {
    formatMinutesSeconds,
} from "../../utils/timestamp.js";
import {
    embed_error_color,
    musicPlayingPlayerLimit,
    musicTrackSessionTTL,
} from "../../utils/config.ts";
import {
    get_lang_data,
} from "../../utils/language.js";
import EmbedBuilder from "../../utils/customs/embedBuilder.js";

const DEBUG = false;

/** @type {Soundcloud} */
let sc = global._sc ?? new Soundcloud();
global._sc = sc;

/** @type {import("../../utils/types").Slash<["guild"]>} */
export const playSlash = {
    builder: new SlashCommandBuilder()
        .setName("play")
        .setNameLocalizations({
            "zh-TW": "播放",
            "zh-CN": "播放",
        })
        .setDescription("Play music in the voice channel")
        .setDescriptionLocalizations({
            "zh-TW": "在語音頻道內播放音樂",
            "zh-CN": "在语音频道内播放音乐",
        })
        .addStringOption(option => // query
            option.setName("query")
                .setNameLocalizations({
                    "zh-TW": "關鍵字或連結",
                    "zh-CN": "关键字或链接",
                })
                .setDescription("Enter a keyword or URL to search for music")
                .setDescriptionLocalizations({
                    "zh-TW": "使用關鍵字來搜尋音樂、支持第三方連結播放",
                    "zh-CN": "使用关键字来搜索音乐、支持第三方链接播放",
                })
                .setRequired(false)
            // .setAutocomplete(true),
        )
        .addAttachmentOption(option => // file
            option.setName("file")
                .setNameLocalizations({
                    "zh-TW": "檔案",
                    "zh-CN": "文件",
                })
                .setDescription("Upload a file to play")
                .setDescriptionLocalizations({
                    "zh-TW": "上傳檔案來播放",
                    "zh-CN": "上传文件来播放",
                })
                .setRequired(false),
        )
        .addStringOption(option => // track_name
            option.setName("track_name")
                .setNameLocalizations({
                    "zh-TW": "曲目名稱",
                    "zh-CN": "曲目名称",
                })
                .setDescription("Set a custom name of this track")
                .setDescriptionLocalizations({
                    "zh-TW": "設定這首曲目的名稱",
                    "zh-CN": "设定这首曲目的名称",
                })
                .setRequired(false),
        )
        .addBooleanOption(option => // next
            option.setName("next")
                .setNameLocalizations({
                    "zh-TW": "next",
                    "zh-CN": "next",
                })
                .setDescription("Insert the music to be played into the next song (for single track use only)")
                .setDescriptionLocalizations({
                    "zh-TW": "將播放的音樂插入到下一首歌 (限單曲使用)",
                    "zh-CN": "将播放的音乐插入到下一首歌 (限单曲使用)",
                })
                .setRequired(false),
        )
        .addBooleanOption(option => // hide
            option.setName("hide")
                .setNameLocalizations({
                    "zh-TW": "隱藏",
                    "zh-CN": "隐藏",
                })
                .setDescription("Hide command output")
                .setDescriptionLocalizations({
                    "zh-TW": "隱藏指令輸出",
                    "zh-CN": "隐藏指令输出",
                })
                .setRequired(false),
        )
        .addBooleanOption(option => // direct_url
            option.setName("direct_url")
                .setNameLocalizations({
                    "zh-TW": "直接連結",
                    "zh-CN": "直接链接",
                })
                .setDescription("Treat the query as a direct audio URL without searching")
                .setDescriptionLocalizations({
                    "zh-TW": "將關鍵字視為直接音訊連結，不進行搜尋",
                    "zh-CN": "将关键字视为直接音频链接，不进行搜索",
                })
                .setRequired(false),
        ),
    // .addBooleanOption(option =>
    //     option.setName("shuffle")
    //         .setNameLocalizations({
    //             "zh-TW": "隨機播放",
    //             "zh-CN": "随机播放",
    //         })
    //         .setDescription("Shuffle the playlist")
    //         .setDescriptionLocalizations({
    //             "zh-TW": "隨機播放",
    //             "zh-CN": "随机播放",
    //         })
    //         .setRequired(false),
    // )
    permissions: {
        bot: ["ViewChannel", "SendMessages"],
    },
    allowedContext: ["guild"],
    stage: "beta",
    music: true,

    async execute(interaction, client) {
        const query = interaction.options.getString("query", false) ?? null;
        const file = interaction.options.getAttachment("file", false) ?? null;
        const next = interaction.options.getBoolean("next", false) ?? false;
        const custom_track_name = interaction.options.getString("track_name", false) ?? null;
        const hide = interaction.options.getBoolean("hide", false) ?? false;
        const direct_url = interaction.options.getBoolean("direct_url", false) ?? null;
        // const shuffle = interaction.options.getBoolean("shuffle") ?? false;

        if (!query && !file) {
            // 你必須提供一個搜尋字串或文件來播放
            // You must provide a query or file to play
            const lang_no_query = get_lang_data(interaction.locale, "/play", "no_query");

            const emoji_cross = await get_emoji("crosS", client);

            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | ${lang_no_query}`)
                .setEmbedFooter(interaction);

            return await interaction.reply({
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });
        };

        const isAudioFile = file?.waveform || file?.duration || file?.contentType?.startsWith('audio/');
        if (file && !isAudioFile) {
            // 你必須提供一個音頻文件
            // You must provide an audio file
            const lang_not_audio_file = get_lang_data(interaction.locale, "/play", "not_audio_file");

            const emoji_cross = await get_emoji("crosS", client);

            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | ${lang_not_audio_file}`)
                .setEmbedFooter(interaction);

            return await interaction.reply({
                embeds: [embed],
                flags: MessageFlags.Ephemeral,
            });
        };

        let voiceChannel = null;

        if (interaction.member && 'voice' in interaction.member) {
            const channel = interaction.member.voice?.channel;
            if (channel && 'speakable' in channel) {
                voiceChannel = channel;
            };
        };

        const guildId = interaction.guildId;

        if (!voiceChannel?.joinable || !voiceChannel?.speakable || !guildId) {
            return await interaction.reply({
                embeds: [await youHaveToJoinVC_Embed(interaction, client)],
                flags: MessageFlags.Ephemeral,
            });
        };

        const logger = get_logger();

        if (getPlayingPlayers().size >= musicPlayingPlayerLimit) {
            if (DEBUG) logger.debug(`達到了播放器數量: ${musicPlayingPlayerLimit}`);

            const emoji_cross = await get_emoji("crosS", client);

            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 無法播放`)
                .setDescription(`正在播放音樂的播放器數量已達到限制 (${musicPlayingPlayerLimit} 個)`)
                .setEmbedFooter(interaction);

            return await interaction.reply({
                embeds: [embed],
                flags: !hide ? undefined : MessageFlags.Ephemeral,
            })
        };

        const custom_file_duration = file?.duration
            ? file.duration * 1000
            : null;

        const queryOrURL =
            /** @type {string} */
            (query || file?.url);

        const voiceConnection = getVoiceConnection(guildId);

        // 連接到語音頻道
        if (voiceConnection?.joinConfig?.channelId && voiceConnection.joinConfig.channelId !== voiceChannel.id) {
            const emoji_cross = await get_emoji("crosS", client);

            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 我們不在同一個頻道`)
                .setDescription(`你必須待在 <#${voiceConnection.joinConfig.channelId}> 裡面`)
                .setEmbedFooter(interaction);

            return await interaction.reply({
                embeds: [embed],
                flags: !hide ? undefined : MessageFlags.Ephemeral,
            });
        };

        const [_, [
            emoji_cross,
            emoji_search,
        ]] = await Promise.all([
            interaction.deferReply({ flags: hide ? MessageFlags.Ephemeral : undefined }),
            get_emojis([
                "crosS",
                "search",
            ], client),
        ]);

        await interaction.editReply({ content: `${emoji_search} | 正在從音樂的海洋中撈取...` });

        const will_play_audio_url = IsValidURL(queryOrURL);
        const converted_gdrive_custom_url_or_query = will_play_audio_url && GDriveDirectLink(queryOrURL);
        const custom_url_or_query = converted_gdrive_custom_url_or_query || queryOrURL;
        const isSupportMusic = !converted_gdrive_custom_url_or_query && await IsSupportMusicURL(custom_url_or_query);

        if (DEBUG) logger.debug(`是否自定義url: ${will_play_audio_url}`);
        if (DEBUG) logger.debug(`轉換後的gdrive url: ${converted_gdrive_custom_url_or_query}`);
        if (DEBUG) logger.debug(`使用的自定義url: ${custom_url_or_query}`);
        if (DEBUG) logger.debug(`是否是支援的音樂串流平臺: ${isSupportMusic}`);
        if (DEBUG) logger.debug(`上傳檔案: ${!!file}`);

        let audioerr = null;
        try { // 檢查自定義url是否可訪問
            if (will_play_audio_url && !isSupportMusic) {
                if (DEBUG) logger.debug(`正在檢查自定義url是否可訪問`);

                if (!(await URLAvaliable(custom_url_or_query))) {
                    throw new Error("URL無法訪問，請檢查拼字或稍後再試");
                };
            };
        } catch (error) {
            audioerr = error instanceof Error ? error.message : String(error);
        };

        if (will_play_audio_url && audioerr) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setDescription(`${emoji_cross} | 播放自定義url (\`${custom_url_or_query}\`) 時遇到問題: \n\`\`\`${audioerr}\`\`\``.slice(0, 4090))
                .setEmbedFooter(interaction);

            return await interaction.editReply({ content: "", embeds: [embed] });
        };

        const downloadNow = !!(
            will_play_audio_url
            && !isSupportMusic
            && (file || direct_url === true)
        );

        if (DEBUG) logger.debug(`正在搜尋曲目`);
        let tracks;
        try {
            tracks = await search_until(custom_url_or_query, 25, {
                enable: will_play_audio_url,
                isSupportMusic,
                URLOnly: direct_url === null ? !!file : direct_url, // direct_url 最優先，並且 false 可以覆蓋 file 為 true
                duration: custom_file_duration,
                track_name: custom_track_name,
                downloadNow,
                fallback_title: file ? (file.title || file.name) : null,
            });
        } catch (err) {
            if (err && typeof err === "object" && "code" in err && err.code === "DOWNLOAD_FAILED") {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 無法下載音訊檔案`)
                    .setDescription("下載音訊檔案失敗，請稍後再試或改用其他來源。")
                    .setEmbedFooter(interaction);
                return await interaction.editReply({ content: "", embeds: [embed] });
            };
            throw err;
        };

        if (DEBUG) logger.debug(`搜到了${tracks.length}首曲目`);

        if (!tracks.length) return await interaction.editReply(`${emoji_cross} | 沒有找到任何音樂`);

        if (tracks.length === 1) {
            const track = (await fixStructure(tracks))[0];

            if (custom_track_name) track.title = custom_track_name;

            const queue = getQueue(guildId);

            if (!queue.voiceChannel) queue.setVoiceChannel(voiceChannel);
            if (
                !queue.textChannel
                && interaction.channel
                && (
                    interaction.channel instanceof TextChannel
                    || interaction.channel instanceof ThreadChannel
                )
            ) queue.setTextChannel(interaction.channel);
            if (!queue.connection && interaction.guild) {
                const connection = getVoiceConnection(guildId) || joinVoiceChannel({
                    channelId: voiceChannel.id,
                    guildId: guildId,
                    selfMute: false,
                    selfDeaf: true,
                    adapterCreator: interaction.guild.voiceAdapterCreator,
                });

                queue.setConnection(connection);
            };

            queue.subscribe();

            const [embed, rows] = await getNowPlayingEmbed(queue, track, interaction, client, true);

            const accepted = await queue.addOrPlay(track, next ? 0 : null);
            if (!accepted) {
                const emoji_cross = await get_emoji("crosS", client);
                const errorEmbed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 無法新增曲目`)
                    .setDescription("無法播放或加入佇列，請稍後再試")
                    .setEmbedFooter(interaction);
                return await interaction.editReply({ content: "", embeds: [errorEmbed], components: [] });
            }

            return await interaction.editReply({ content: "", embeds: [embed], components: rows });
        };

        const maxTrackIdLength = Math.max(...tracks.map(track => String(track.id).length));
        const optionValueLengthLimit = 100;
        const reserved_length = 10;
        const trackSessionID = generateSessionId(optionValueLengthLimit - 1 - maxTrackIdLength - reserved_length);

        const selectMenu =
            /** @type {ActionRowBuilder<StringSelectMenuBuilder>} */
            (new ActionRowBuilder()
                .addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(`play-s|${interaction.user.id}`)
                        .setPlaceholder("選擇音樂")
                        .addOptions(
                            ...tracks.map((track) => ({
                                label: track.title.slice(0, 100),
                                description: `${track.author} · ${formatMinutesSeconds(track.duration)}`.slice(0, 100),
                                value: `${trackSessionID}|${track.id}`
                            }))
                        ),
                ));

        client.musicTrackSession.set(trackSessionID, {
            expiresAt: Date.now() + musicTrackSessionTTL,
            ...Object.fromEntries(
                tracks.map((track) => {
                    const id = track.id;

                    return [[id], [{
                        track,
                        next,
                        custom_track_name,
                    }]];
                }),
            ),
        });

        await interaction.editReply({ content: "選擇要播放的音樂", components: [selectMenu] });
    },
};
