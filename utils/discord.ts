import emojiRegex from "emoji-regex";
import {
    Message,
    Guild,
    GuildMember,
    User,
    parseEmoji,
    VoiceChannel,
    MessageComponentInteraction,
    InteractionResponse,
    RESTJSONErrorCodes,
    DiscordAPIError,
    type Channel,
    type VoiceBasedChannel,
    type TextBasedChannel,
    type PartialEmoji,
    type InteractionUpdateOptions,
    MessageFlags,
} from "discord.js";

import {
    wait_for_client,
} from "./wait_for_client.js";
import type DogClient from "../utils/customs/client.js";

type JoinChannelConfig =
    & import("@discordjs/voice").CreateVoiceConnectionOptions
    & import("@discordjs/voice").JoinVoiceChannelOptions
    & Omit<import("@discordjs/voice").JoinConfig, "group">;

/**
 * Get all members in a guild by its ID
 * @param guildID - Guild ID
 * @param fetch - 是否fetch
 */
export async function get_members_of_guild(
    guildID: string,
    fetch: boolean = true,
    client: DogClient | null = global._client,
): Promise<GuildMember[]> {
    if (!client) client = await wait_for_client();

    const guild = await get_guild(guildID, client);
    if (!guild) return [];

    const guildMemberManager = fetch
        ? await guild.members.fetch()
        : guild.members.cache;

    return Array.from(guildMemberManager.values());
};

/** Get all users of a guild */
export async function get_users_of_guild(
    guildID: string,
    client: DogClient | null = global._client,
): Promise<User[]> {
    if (!client) client = await wait_for_client();

    const members = await get_members_of_guild(guildID, true, client);

    return members.map(m => m.user);
};

/** Get user by its ID */
export async function get_user(
    userID: string,
    client: DogClient | null = global._client,
): Promise<User | null> {
    try {
        if (!client) client = await wait_for_client();

        return (
            client.users.cache.get(userID)
            || await client.users.fetch(userID)
        );
    } catch {
        return null;
    };
};

/** Get user by its username */
export async function get_user_by_username(
    username: string,
    guild: Guild | null = null,
    client: DogClient | null = global._client,
): Promise<User | null> {
    try {
        if (!client) client = await wait_for_client();

        const normalized = username.toLowerCase();

        const cachedUser = client.users.cache.find(u => u.username.toLowerCase() === normalized);
        if (cachedUser) return cachedUser;

        if (guild) {
            const cachedMember = guild.members.cache.find(m => m.user.username.toLowerCase() === normalized);
            if (cachedMember) return cachedMember.user;

            try {
                const results = await guild.members.search({ query: username, limit: 5 });
                const found = results.find(m => m.user.username.toLowerCase() === normalized);
                if (found) return found.user;
            } catch {
                // 退回到 null
            };

            return null;
        };

        for (const g of client.guilds.cache.values()) {
            const member = g.members.cache.find(m => m.user.username.toLowerCase() === normalized);
            if (member) return member.user;
        };

        return null;
    } catch {
        return null;
    };
};

export async function get_member(
    user_id: string,
    guild: Guild,
): Promise<GuildMember | null> {
    try {
        return (
            guild.members.cache.get(user_id)
            || await guild.members.fetch(user_id)
        );
    } catch {
        return null;
    };
};

/** get the bot member of a guild */
export async function get_me(
    guild: Guild,
): Promise<GuildMember> {
    return (
        guild.members.me
        || await guild.members.fetchMe()
    );
};

/** Get a Guild object by its ID */
export async function get_guild(
    guildID: string,
    client: DogClient | null = global._client,
): Promise<Guild | null> {
    if (!client) client = await wait_for_client();

    try {
        return (
            client.guilds.cache.get(guildID)
            || await client.guilds.fetch(guildID)
        );
    } catch {
        return null;
    };
};

/** Get all channels in a guild */
export async function get_channels(
    guild: Guild,
    fetch_first: boolean = false,
): Promise<Channel[]> {
    if (!guild) return [];

    let channels = fetch_first
        ? await guild.channels.fetch()
        : guild.channels.cache

    if (!channels && !fetch_first) channels = await guild.channels.fetch();

    return Array
        .from(channels.values())
        .filter(e => e !== null);
};

/** Get a channel by its ID */
export async function get_channel(
    channelId: string | null = null,
    guild: Guild | null = null,
    fetch_first: boolean = false,
): Promise<Channel | VoiceBasedChannel | null> {
    try {
        if (!channelId) return null;

        /** @type {Guild | DogClient} */
        const guild_or_client: Guild | DogClient = guild ?? global._client ?? await wait_for_client();

        let channel = fetch_first
            ? await guild_or_client.channels.fetch(channelId)
            : guild_or_client.channels.cache.get(channelId);

        if (!channel && !fetch_first) channel = await guild_or_client.channels.fetch(channelId);

        return channel ?? null;
    } catch {
        return null;
    };
};

/** Get message by its ID and guild */
export async function get_message_by_guild(
    guild: Guild,
    messageId: string,
    fetch: boolean = false,
    client: DogClient | null = null,
): Promise<Message | null> {
    if (!client) client = await wait_for_client();

    const channels_fetched = fetch
        ? await guild.channels.fetch()
        : guild.channels.cache;

    const channels = Array.from(channels_fetched.values()).filter(c => c !== null && c.isTextBased());

    for (const channel of channels) {
        try {
            const message = await channel.messages.fetch(messageId);

            if (message) return message;
        } catch {
            continue;
        };
    };

    if (!fetch) {
        return await get_message_by_guild(guild, messageId, true, client);
    };

    return null;
};

/** Get message by its ID and channel */
export async function get_message_by_channel(
    channel: TextBasedChannel,
    messageId: string,
    fetch: boolean = false,
    client: DogClient | null = null,
): Promise<Message | null> {
    if (!client) client = await wait_for_client();

    try {
        const message = fetch
            ? await channel.messages.fetch(messageId)
            : channel.messages.cache.get(messageId);

        if (message) return message;
    } catch {
        return null;
    };

    if (!fetch) {
        return await get_message_by_channel(channel, messageId, true, client);
    };

    return null;
};

/**
 * 取得訊息跳轉 URL
 * @param source - Message 或含有 message 的互動（例如按鈕互動）
 * @returns 跳轉 URL；若無法取得則回傳 null
 */
export function get_message_jump_url(source: unknown): string | null {
    if (!source || typeof source !== "object") return null;

    const sourceObj = source as { message?: unknown };
    // 互動物件帶有 message 屬性（按鈕/選單互動才會有實際訊息）；Message 本身沒有。
    const target = (
        "message" in sourceObj
            ? sourceObj.message
            : source
    ) as { url?: unknown } | null;

    if (
        !target
        || typeof target !== "object"
        || typeof target.url !== "string"
        || !target.url
    ) return null;

    return target.url;
};

export const VCJoinConfig = (
    voiceChannel: VoiceChannel,
    guild: Guild,
): JoinChannelConfig => {
    return {
        "channelId": voiceChannel.id,
        "guildId": guild.id,
        "selfDeaf": true,
        "selfMute": false,
        "adapterCreator": guild.voiceAdapterCreator,
    };
};

function isSingleUnicodeEmoji(str: string): boolean {
    const matches = str.match(emojiRegex());
    return matches !== null && matches.length === 1 && matches[0] === str;
};

/** 從 parseEmoji 的結果中取得自訂 emoji 的 ID */
function getEmojiId(parsed: PartialEmoji): string | null {
    if (parsed.id) return parsed.id;

    // 支援使用者直接輸入純 ID
    if (parsed.name && /^\d{17,20}$/.test(parsed.name)) {
        return parsed.name;
    };

    return null;
};

/**
 * 檢查一個 emoji 字串是否可用。
 * - Unicode emoji：直接視為可用
 * - 自訂 emoji（<:name:id> 或純 ID）：確認機器人是否看得到
 */
export async function isUsableEmoji(input: string, client: DogClient | null = null): Promise<boolean> {
    if (!client) client = await wait_for_client();

    if (typeof input !== "string") return false;

    const str = input.trim();
    if (!str) return false;

    const parsed = parseEmoji(str);
    if (!parsed) return false;

    const id = getEmojiId(parsed);

    // 沒有 ID → Unicode emoji，直接可用
    if (!id) return isSingleUnicodeEmoji(str);

    // 自訂 emoji → 確認機器人是否看得到
    return client.emojis.cache.has(id);
};

// #region [interaction wrapper]

declare const nonEphemeralBrand: unique symbol;

type NonEphemeralInteraction<T extends MessageComponentInteraction = MessageComponentInteraction> =
    T & {
        readonly [nonEphemeralBrand]: true;
    };

export interface InteractionExtras {
    safeUpdate(options: string | InteractionUpdateOptions): Promise<Message | InteractionResponse>;
    isNonEphemeral(): this is this & NonEphemeralInteraction;
};

export type ExtendedMsgCompInteraction<T extends MessageComponentInteraction = MessageComponentInteraction> =
    T & InteractionExtras;

export function extendMsgCompInteraction<T extends MessageComponentInteraction>(
    interaction: T,
): ExtendedMsgCompInteraction<T> {
    const ext = interaction as ExtendedMsgCompInteraction<T>;

    const originalUpdate = interaction.update.bind(interaction);

    ext.isNonEphemeral = function (
        this: ExtendedMsgCompInteraction<T>,
    ): this is ExtendedMsgCompInteraction<T> & NonEphemeralInteraction {
        return !interaction.message.flags.has(MessageFlags.Ephemeral);
    };

    ext.safeUpdate = async function update(options) {
        try {
            const result = await originalUpdate(options);

            return result;
        } catch (err) {
            if (
                err instanceof DiscordAPIError
                && err.code === RESTJSONErrorCodes.UnknownInteraction
            ) {
                const msg = interaction.message;
                if (ext.isNonEphemeral()) {
                    return await msg.edit(options);
                };
            };

            throw err;
        };
    };

    return ext;
};

// #endregion [interaction wrapper]
