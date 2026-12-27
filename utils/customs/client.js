import {
    Client,
    GatewayIntentBits,
    Collection,
    Guild,
    GuildMember,
    Locale,
    Options,
    Partials,
} from "discord.js";

import {
    authorName,
    BotName,
} from "../config.ts";
import {
    loadslashcmd,
    get_context_menus,
} from "../loadslashcmd.js";
import {
    loadDvoiceData,
} from "../file.js";
import {
    MusicTrack,
} from "../music/music.js";

/** @import { ItemKey, FoodKey } from "../rpg.ts" */
/** @import { ClientEvents } from "discord.js" */
/** @import { PlayBatchCache } from "../../slashcmd/music/playbatch.ts" */

/**
 * @typedef OvenBakeSession
 * @property {string} item_id
 * @property {number} amount
 * @property {number} coal_amount
 * @property {number} duration
 * @property {{ item: ItemKey, amount: number }[]} item_need
 * @property {string} userId
 * @property {number} [expiresAt]
 */

/**
 * @typedef SmelterSession
 * @property {string} userId
 * @property {ItemKey} item_id
 * @property {number} amount
 * @property {{ item: ItemKey, amount: number }[]} item_need
 * @property {number} [expiresAt]
 */

/**
 * @typedef CookSession
 * @property {string} userId
 * @property {{ input: { name: ItemKey, amount: number }[], output: FoodKey, amount: number }} recipe
 * @property {{ item: ItemKey, amount: number}[]} inputed_foods
 * @property {{ item: ItemKey, amount: number}[]} item_needed
 * @property {number} amount
 * @property {number} cooked
 * @property {number} last_cook_time
 */

/**
 * @typedef GbmiSession
 * @property {{ item: ItemKey, amount: number }[]} item_needed
 * @property {string} userId
 * @property {string} cookSessionId
 */

class DogClient extends Client {
    constructor() {
        /** @type {import("discord.js").ClientOptions} */
        const options = {
            intents: [
                GatewayIntentBits.Guilds,
                GatewayIntentBits.GuildMembers,
                GatewayIntentBits.GuildMessages,
                GatewayIntentBits.DirectMessages,
                GatewayIntentBits.MessageContent,
                GatewayIntentBits.GuildVoiceStates,
                GatewayIntentBits.GuildPresences,
            ],
            partials: [
                Partials.Channel,
                Partials.Message,
            ],
            rest: {
                timeout: 15000,
                retries: 3
            },
            allowedMentions: {
                repliedUser: false,
            },
            sweepers: {
                ...Options.DefaultSweeperSettings,
                users: {
                    interval: 3_600,

                    filter: () =>
                        (user) => {
                            if (user.id === this.user?.id) return false;
                            if (user.bot) return true;
                            // 非任何伺服器成員的用戶才清
                            for (const guild of this.guilds.cache.values()) {
                                if (guild.members.cache.has(user.id)) return false;
                            };
                            return true;
                        },
                },
                presences: {
                    interval: 3_600,

                    filter: () =>
                        (presence) => presence.status === "offline",
                },
                voiceStates: {
                    interval: 3_600,

                    filter: () =>
                        (voiceState) => !voiceState.channelId,
                },
                messages: {
                    interval: 3_600,
                    lifetime: 1_800,
                },
            },
        };

        super(options);

        /** @type {string} */
        this.author = authorName || "哈狗";

        /** @type {Collection<string, import("../config").DvoiceData>} */
        this.dvoice = new Collection();

        /** @type {Collection<string, import("../types").Slash>} */
        this.commands = new Collection();

        /** @type {Collection<string, import("../types").ContextMenu>} */
        this.context_menus = new Collection();

        /** @type {Collection<string, Record<string, { track: MusicTrack, next: boolean, custom_track_name: string | null }[]> & { expiresAt?: number }>} */
        this.musicTrackSession = new Collection();

        /** @type {Collection<string, OvenBakeSession>} */
        this.oven_sessions = new Collection();

        /** @type {Collection<string, SmelterSession>} */
        this.smelter_sessions = new Collection();

        /** @type {Collection<string, CookSession>} */
        this.cook_sessions = new Collection();

        /** @type {Collection<string, GbmiSession>} */
        this.gbmi_sessions = new Collection();

        /** @type {Collection<string, Locale>} */
        this.locales = new Collection();

        //                   GuildID  Timestamp(ms)
        /** @type {Collection<string, number>} */
        this.counting_warning_cooldown = new Collection();

        //                   SessionID
        /** @type {Collection<string, PlayBatchCache>} */
        this.music_playbatch_cache_url = new Collection();

        //                   SessionID
        /** @type {Collection<string, PlayBatchCache>} */
        this.music_playbatch_cache_file = new Collection();


        /** @type {string} */
        this.name = BotName; // will be set when the client is ready and BotName is not set

        /**
         * @type {{ rpg_handler: Set<string>, rpg_button: Set<string>, playbatch: Set<string> }}
         */
        this.lock = {
            rpg_handler: new Set(),
            rpg_button: new Set(),
            playbatch: new Set(),
        };

        /** @type {Collection<keyof ClientEvents, Set<(...args: unknown[]) => unknown>>} */
        this.eventListeners = new Collection();

        this.setMaxListeners(Infinity);
    };

    /**
     * @returns {Promise<void>}
     */
    async on_ready() {
        const [loadedCommands, loadedContextMenus, rawDvoiceData] = await Promise.all([
            (!this.commands.size) ? loadslashcmd(true) : this.commands,
            (!this.context_menus.size) ? get_context_menus(false) : this.context_menus,
            loadDvoiceData(),
        ]);

        this.commands = loadedCommands;
        this.context_menus = loadedContextMenus;
        this.dvoice = new Collection(rawDvoiceData);

        if (!this.name && this.user?.displayName) this.name = this.user.displayName;
    };

    /**
     * Get all guilds from all shards.
     * @returns {Promise<Guild[]>}
     */
    async getAllGuilds() {
        const shard = this.shard;
        if (shard) {
            /** @type {Guild[]} */
            const guilds = [];

            for (const item of (await shard.fetchClientValues("guilds.cache"))) {
                if (item instanceof Collection) {
                    guilds.push(...item.values());
                };
            };

            return guilds;
        };

        // 非分片模式：直接返回本地的 guilds.cache 的值
        return Array.from(this.guilds.cache.values());
    };

    /**
     * Get all members from a guild.
     * @param {Guild} guild
     * @param {boolean | "necessary"} [fetch] - 是否fetch guild的member而不是使用cache
     * @param {number} [fetch_timeout] - fetch members的timeout
     * @returns {Promise<GuildMember[]>}
     */
    async getGuildMembers(guild, fetch = true, fetch_timeout = 360) {
        let members;

        if (fetch) {
            try {
                if (fetch === "necessary") {
                    members = guild.members.cache || await guild.members.fetch({ time: fetch_timeout * 1000 });
                } else {
                    members = await guild.members.fetch({ time: fetch_timeout * 1000 });
                };
            } catch (err) {
                if (err instanceof Error && err.stack && !err.stack.includes("GuildMembersTimeout")) throw err;

                members = guild.members.cache;
            };
        } else {
            members = guild.members.cache;
        };

        return Array.from(members.values())
            .flat()
        // .filter(Boolean);
    };

    /**
     * Get all members from all guilds.
     * @param {boolean | "necessary"} fetch - 是否fetch guild的member而不是使用cache
     * @param {number} [fetch_timeout] - fetch members的timeout
     * @returns {Promise<GuildMember[]>}
     */
    async getAllGuildMembers(fetch = true, fetch_timeout = 360) {
        const guilds = await this.getAllGuilds();

        const members = await Promise.all(guilds.map(guild => this.getGuildMembers(guild, fetch, fetch_timeout)));

        return Array.from(members.values())
            .flat()
        // .filter(Boolean);
    };

    /**
     * Get the locale cached of a user
     * @param {string} userId
     * @returns {Locale | undefined}
     */
    get_user_locale = (userId) => this.locales.get(userId);

    /**
     * Save the locale cached of a user
     * @param {string} userId
     * @param {Locale} locale
     * @returns {Collection<string, Locale>}
     */
    save_user_locale = (userId, locale) => this.locales.set(userId, locale);
};

export default DogClient;
export { DogClient };