import {
    Events,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    Message,
    User,
    StringSelectMenuOptionBuilder,
    Guild,
    BaseInteraction,
    MessageFlags,
} from "discord.js";
import {
    inspect,
} from "util";

import {
    get_logger,
} from "../../utils/logger.js";
import {
    get_message_jump_url,
} from "../../utils/discord.ts";
import {
    randint,
} from "../../utils/random.js";
import {
    convertToSecondTimestamp,
} from "../../utils/timestamp.js";
import {
    get_loophole_embed,
    get_emoji,
    ls_function,
    is_cooldown_finished,
    get_emojis,
    get_number_of_items,
    firstPrefix,
    InPrefix,
    get_name_of_id,
    get_id_of_name,
    choose_job_row,
    get_failed_embed,
    get_cooldown_embed,
    wrong_job_embed,
    startsWith_prefixes,
    foods,
    name,
    fish,
    ingots,
    mine_gets,
    food_data,
    foods_crops,
    foods_meat,
    shop_lowest_price,
    sell_data,
    userHaveNotEnoughItems,
    valid_job_id,
    isFoodKey,
    isFailedItem,
    autoEatCommand,
    getCooldownCommandEmbed,
    isRPGCooldownKey,
    try_get_fed_by_partner,
    get_intimacy_str,
    get_hunger_str,
} from "../../utils/rpg.ts";
import {
    load_shop_data,
    save_shop_data,
    withShopLock,
    loadData,
} from "../../utils/file.js";
import {
    embed_default_color,
    embed_warn_color,
    embed_error_color,
    embed_job_color,
    embed_fell_color,
    embed_marry_color,
    max_hunger,
    cannot_sell,
    probabilities,
    jobs,
    PrivacySettings,
    embed_sign_color,
    INVITE_LINK,
    daily_sign_guildIDs,
    fightjobs,
    default_prefix,
} from "../../utils/config.ts";
import {
    mentions_users,
} from "../../utils/message.js";
import {
    hasSignedTodayOrBrokeSign,
} from "../dailySign.js";
import {
    load_rpg_data,
    load_inventory,
    get_cooldowns,
    load_user_privacy,
    set_count,
    get_count,
    try_claim_cooldown,
    increment_count,
    getAutoEatOrder,
    load_partner,
    set_partner_feed_time,
    add_random_intimacy,
    get_intimacy,
} from "../../utils/db/rpg.ts";
import {
    withTimeout,
} from "../../utils/music/music.js";
import {
    safeCalculate,
} from "../../utils/math.ts";
import {
    RPGData,
} from "../../utils/db/tables.ts";
import {
    addCategorizedFields,
    addInventoryFields,
} from "../../utils/rpg/categorize.ts";
import EmbedBuilder from "../../utils/customs/embedBuilder.js";
import DogClient from "../../utils/customs/client.js";

const logger = get_logger();

class MockMessage {
    /**
     * @param {string | null} [content]
     * @param {import("discord.js").SendableChannels | null} [channel]
     * @param {User | null} [author]
     * @param {Guild | null} [guild]
     * @param {User | null} [mention_user]
     */
    constructor(content = null, channel = null, author = null, guild = null, mention_user = null) {
        /** @type {string | null | undefined} */
        this.content = content;

        /** @type {import("discord.js").SendableChannels | null} */
        this.channel = channel;

        /** @type {User | null} */
        this.author = author;

        /** @type {Guild | null} */
        this.guild = guild;

        this.mentions = {
            users: {
                first: () => mention_user,
                cache: new Map([[mention_user?.id, mention_user]])
            }
        };
    };

    async reply() {
        return this;
    };

    async delete() {
        return this;
    };
};

/**
 * Check whether a item exists by its ID or name
 * @param {string | null | undefined} item
 * @returns {item is import("../../utils/rpg.ts").ItemKey}
 */
export function item_exists(item) {
    return !!(item && get_name_of_id(get_id_of_name(item), null));
};


/**
 * @param {string} item
 * @param {User} user
 * @param {string} amount_str
 * @returns {Promise<number>}
 */
async function get_amount(item, user, amount_str) {
    const default_value = 1;

    if (amount_str === "all" && item && user) {
        return await get_number_of_items(item, user.id);
    };

    const amount = parseInt(amount_str);

    if (!amount && amount !== 0) return default_value;
    if (isNaN(amount)) return default_value;

    return amount;
};

/**
 * Redirect to another command
 *
 * @overload
 * @param {object} options
 * @param {DogClient} options.client
 * @param {Message | MockMessage} options.message
 * @param {string} options.command
 * @param {0} [options.mode]
 * @returns {Promise<void | Message | null>}
 *
 * @overload
 * @param {object} options
 * @param {DogClient} options.client
 * @param {Message | MockMessage} options.message
 * @param {string} options.command
 * @param {1} options.mode
 * @returns {Promise<void | Exclude<import("../../utils/types").RPGHandlerReturn, MockMessage> | null>}
 *
 * @overload
 * @param {object} options
 * @param {DogClient} options.client
 * @param {Message | MockMessage} options.message
 * @param {string} options.command
 * @param {0 | 1} [options.mode]
 * @returns {Promise<void | import("../../utils/types").RPGHandlerReturn | Message | null>}
 *
 * @param {object} options
 * @param {DogClient} options.client
 * @param {Message | MockMessage} options.message
 * @param {string} options.command
 * @param {0 | 1} [options.mode]
 * @throws {TypeError} When the mode argument is not valid
 * @throws {Error} When there is no guild property of the message object
 */
async function redirect({ client, message, command, mode = 0 }) {
    /*
    m = 0: 也回復訊息
    m = 1: 只回傳訊息參數
    */

    if (![0, 1].includes(mode)) throw new TypeError("Invalid mode");

    const { channel, author, guild } = message;
    if (channel && !channel.isSendable()) throw new Error("Channel is not sendable");

    const [
        prefix,
        mentioned_users,
    ] = await Promise.all([
        firstPrefix(guild?.id),
        mentions_users(message),
    ]);

    if (!command.includes(prefix)) command = prefix + command;
    const msg = new MockMessage(command, channel, author, guild, mentioned_users.first());
    const message_args = await rpg_handler({ client, message: msg, bypass_rpg_check: true, bypass_botcheck: true, mode: 1 });
    if (!message_args || message_args instanceof Message || message_args instanceof MockMessage) return message_args;

    if (mode === 1) return message_args;
    return await message.reply(message_args);
};

/**
 * Show marry info or betray info of a user
 * @param {object} options
 * @param {string} options.source_user_id
 * @param {import("../../utils/config.ts").ThirdPartyInfo | import("../../utils/config.ts").MarryInfo} options.info
 * @param {"marry" | "third_party"} options.mode
 * @param {BaseInteraction | null} [options.interaction]
 * @param {DogClient | null} [options.client]
 */
export async function show_relationship_info({ source_user_id, info, mode, interaction = null, client = global._client }) {
    const { status, with: TP_with, time } = info;
    if (!status || !time) throw new Error(`relationship does not exist`);

    const relationship = mode === "marry"
        ? "結婚"
        : "小三"; // mode === "third_party"

    const [
        emoji_check,
        intimacy,
        TP_rpg_data,
    ] = await Promise.all([
        get_emoji("check", client),
        get_intimacy(source_user_id, TP_with),
        load_rpg_data(TP_with),
    ]);

    const intimacyStr = get_intimacy_str(intimacy);
    const hungerStr = get_hunger_str(TP_rpg_data.hunger);
    const marryTime = convertToSecondTimestamp(time);

    const embed = new EmbedBuilder()
        .setTitle(`${emoji_check} ${relationship}資訊`)
        .setColor(embed_marry_color)
        .setDescription(`
你和 <@${info.with}> ❤️

${relationship}紀念日 - <t:${marryTime}:R>
${intimacyStr}
${hungerStr}`
        )
        .setEmbedFooter(interaction);

    return embed;
};

/**
 * command_name: "{c} will be replaced with the command execution times"
 */
const rpg_cooldown = /** @type {const} */({
    // 單位: 秒
    // mine: "180 + {c} * 30",
    // hew: "180 + {c} * 30",
    // herd: "195 + {c} * 30",
    // brew: "145 + {c} * 25",
    // fish: "90 + {c} * 20",
    mine: "60 * 5",
    herd: "60 * 5",
    brew: "60 * 5",
    fish: "60 * 5",
    fell: "60 * 5",
    farm_water: "60 * 60 * 12" // 12小時
});

/** @type {{ [k: string]: [string, string] }} */
const rpg_actions = {
    挖礦: ["挖", "礦"],
    伐木: ["伐", "木"],
    放牧: ["放牧", ""],
    釀造: ["釀造", "藥水"],
    抓魚: ["抓", "魚"],
};

/** @type {{ [k: string]: string }} */
const redirect_data = {
    hew: "fell",
    wood: "fell",
    item: "items",
    bag: "items",
    ls: "items",
    food: "eat",
    mo: "money",
    m: "money",
    store: "shop",
    love: "marry",
    unmarry: "divorce",
    fj: "fightjob",
};

/** @type {string[]} */
const rpg_work = [... new Set(
    [
        ...Object.keys(rpg_cooldown),
        ...Object.values(redirect_data).filter(key => key in rpg_cooldown),
    ]
        .filter(work_id => !Object.keys(redirect_data).includes(work_id)),
)];

const redirect_data_reverse = Object.entries(redirect_data).reduce((acc, [key, value]) => {
    acc[value] = key;
    return acc;
},
    /** @type {{ [k: string]: string }} */
    ({})
);

/**
 * @param {import("../../utils/types").RandomItem | null | undefined} random_item
 * @returns {asserts random_item is import("../../utils/types").RandomItem}
 */
function assertRandomItem(random_item) {
    if (!random_item) {
        throw new Error("Random Item is not given");
    };
};

/**
 * @param {RPGData | null | undefined} rpg_data
 * @returns {asserts rpg_data is RPGData}
 */
function assertRPGData(rpg_data) {
    if (!(rpg_data instanceof RPGData)) throw new Error("rpg data must be given");
};

/**
 * @param {string[]} args
 * @param {string[]} [more]
 * @returns {string[]}
 */
const removeMentionsInArgs = (args, more = []) => args.filter(arg => !arg.includes("@") && !more.includes(arg));

/** @type {{ [commandName: string]: import("../../utils/types").RPGCommand }} */
const rpg_commands = {
    mine: ["挖礦", async function ({ client, message, rpg_data, mode, random_item }) {
        const userid = message.author?.id;
        if (!userid) return;
        assertRPGData(rpg_data);
        assertRandomItem(random_item);

        const [inventory, emoji_ore] = await Promise.all([
            load_inventory(userid),
            get_emoji("ore", client),
        ]);

        const { item, amount } = random_item;
        const ore_name = await inventory.add_random_item(random_item);

        let description;
        if (item === "stone") {
            description = `你尋找了很久，最終發現只有 \`${amount}\` 個${ore_name}。`;
        } else if (item === "diamond_ore") {
            const min = -64;
            const max = 16;
            const y_pos = Math.floor(Math.random() * (max - min + 1)) + min;
            description = `你尋找了很久，最終在Y座標\`${y_pos}\` 發現了 \`${amount}\` 個${ore_name}。`;
        } else {
            description = `在洞口處發現了 \`${amount}\` 個${ore_name}！`;
        };

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_ore} | 挖礦`)
            .setDescription(description)
            .setEmbedFooter(userid, { text: "", rpg_data });

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    fell: ["伐木", async function ({ client, message, rpg_data, mode, random_item }) {
        if (!message.author) return;
        const userid = message.author.id;
        assertRPGData(rpg_data);
        assertRandomItem(random_item);

        const [inventory, emoji_wood] = await Promise.all([
            load_inventory(userid),
            get_emoji("wood", client),
        ]);

        const { item, amount } = random_item;
        const log_name = await inventory.add_random_item(random_item);

        let description;
        if (item === "god_wood") {
            description = `本來是平常的一天，居然遇到了神木，於是你砍下了它並獲得了 \`${amount}\` 塊${log_name}！`;
        } else {
            description = `你來到了森林，並且砍了 \`${amount}\` 塊${log_name}`;
        };

        const embed = new EmbedBuilder()
            .setColor(embed_fell_color)
            .setTitle(`${emoji_wood} | ${item === "god_wood" ? "是神?!" : "平常的一天"}`)
            .setDescription(description)
            .setEmbedFooter(userid, { text: "", rpg_data });

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    herd: ["放牧", async function ({ client, message, rpg_data, mode, random_item }) {
        if (!message.author) return;
        const userid = message.author.id;
        assertRPGData(rpg_data);
        assertRandomItem(random_item);

        const { item, amount } = random_item;

        const [inventory, emoji_cow] = await Promise.all([
            load_inventory(userid),
            get_emoji("cow", client),
        ]);

        await inventory.add_item(item, amount);

        const product_name = get_name_of_id(item);
        const animal_name = product_name.replace("生", "").replace("肉", "");

        let title = `是${animal_name}`;
        let desc = null;
        let extra_desc = "";
        let quantifier = "隻";
        if (item === "raw_beef") {
            title = "哞";
            quantifier = "頭";
        } else if (item === "raw_chicken") {
            const egg_amount = randint(1, 3);
            extra_desc = `\n不僅如此！你還發現了 \`${egg_amount}\` 顆 ${get_name_of_id("egg")}！`;
            await inventory.add_item("egg", egg_amount);
        } else if (item === "raw_pork") {
            title = "佩佩豬";
        } else if (item === "raw_duck") {
            title = `呱!`;
            desc = `呱呱呱呱呱，呱呱呱呱 \`${amount}\` 呱呱呱！`;
        } else if (item === "raw_hugo") {
            title = `哈狗!`;
            desc = `你把哈狗的巢穴連根拔起，並且抓到了 \`${amount}\` 隻 ${product_name} 然後逃走了！`;
        } else if (item === "dogdog") {
            title = `🐶 汪!`;
            desc = `你偷走了機器犬的幼崽！拿到了 \`${amount}\` 隻 ${product_name}`;
        };

        const description = (
            desc === null
                ? `你宰了一${quantifier}${animal_name}，獲得了 \`${amount}\` 個 ${product_name}！`
                : desc
        ) + extra_desc;

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_cow} | ${title}`)
            .setDescription(description)
            .setEmbedFooter(userid, { text: "", rpg_data });

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    brew: ["釀造", async function ({ client, message, rpg_data, mode, random_item }) {
        if (!message.author) return;
        const userid = message.author.id;
        assertRPGData(rpg_data);
        assertRandomItem(random_item);

        const [inventory, emoji_potion] = await Promise.all([
            load_inventory(userid),
            get_emoji("potion", client),
        ]);

        const { amount } = random_item;
        const potion_name = await inventory.add_random_item(random_item);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_potion} | 釀造`)
            .setDescription(`你研究了許久，獲得了 \`${amount}\` 個${potion_name}`)
            .setEmbedFooter(userid, { text: "", rpg_data });
        // .setTitle(`${emoji_potion} | 回復藥水可以幹嘛?`)
        // .setDescription(`你研究了許久，獲得了 \`${amount}\` 個${potion_name}\n\n之後推出的冒險可以用上`);

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    fish: ["抓魚", async function ({ client, message, rpg_data, mode, random_item }) {
        if (!message.author) return;
        const userid = message.author.id;
        assertRPGData(rpg_data);
        assertRandomItem(random_item);

        const [inventory, emoji_fisher] = await Promise.all([
            load_inventory(userid),
            get_emoji("fisher", client),
        ]);

        const { item, amount } = random_item;
        const fish_name = await inventory.add_random_item(random_item);

        let fish_text;
        let description;
        if (item === "raw_salmon") {
            fish_text = "🐢魚"
            description = `你等待了幾個小時，獲得了 \`${amount}\` 條${fish_name}！`
        } else if (item === "raw_shrimp") {
            fish_text = "太蝦了把"
            description = `你打撈了一片蝦子上來，獲得了 \`${amount}\` 個${fish_name}！`
        } else if (item === "raw_tuna") {
            fish_text = "呼"
            description = `你等待了幾個小時，打撈到了 \`${amount}\` 條${fish_name}！`
        } else {
            if (Math.round(Math.random()) === 0) {
                fish_text = "好吃的魚魚！但要怎麼烤呢？"
                description = `你等待了幾個小時，打撈到了 \`${amount}\` 條${fish_name}！`
            } else {
                fish_text = "好欸！"
                description = `有 \`${amount}\` 條 ${fish_name} 衝到岸上送到你手上了！`
            };
        };

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_fisher} | ${fish_text}`)
            .setDescription(description)
            .setEmbedFooter(userid, { text: "", rpg_data });

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    shop: ["商店", async function ({ client, message, args, mode }) {
        if (!message.author) return;

        const subcommand = args[0];
        const userid = message.author.id;

        const [
            emoji_store,
            emoji_cross,
        ] = await get_emojis([
            "store",
            "crosS",
        ], client);

        switch (subcommand) {
            case "add": {
                return await withShopLock(userid, async () => {
                    if (!message.author) return;
                    /*
                    指令: shop add <商品名稱/ID> <數量> <售價>
                    範例: shop add 鑽石礦 2 600
                    範例2: shop add diamond_ore 2 600
                    */
                    let [_, item_name, given_amount, given_price] = args;
                    item_name = get_name_of_id(item_name); // 物品名稱
                    const item = /** @type {import("../../utils/rpg.ts").ItemKey} */ (get_id_of_name(item_name)); // 物品id

                    const [shop_data, inventory, inventory_item_amount] = await Promise.all([
                        load_shop_data(userid),
                        load_inventory(userid),
                        given_amount === "all" ? await get_number_of_items(item, userid) : parseInt(given_amount) // 獲取所有物品數量
                    ]);

                    const status = shop_data.status ? "營業中" : "打烊";
                    let amount = inventory_item_amount || 1;

                    if (!
                        Object.keys(name)
                            .concat(Object.values(name))
                            .includes(args[1])
                    ) {
                        return await redirect({ client, message, command: "help shop", mode });
                    };

                    if (amount < 1) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的數量`)
                            .setEmbedFooter(message.author.id);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    const item_exist = shop_data.items[item];
                    // let price = parseInt(args[3]) || item_exist?.price || shop_lowest_price[item];
                    let price = parseInt(given_price) || item_exist?.price;
                    if (!price || price < 1 || price >= 1000000000) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的價格`)
                            .setEmbedFooter(message.author.id);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (price < shop_lowest_price[item]) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 價格低於最低價格`)
                            .setDescription(`請至少販賣一件 \`${shop_lowest_price[item].toLocaleString()}$\``)
                            .setEmbedFooter(message.author.id);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    const item_amount = inventory.get(item);
                    if (!item_amount) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你沒有這個物品`)
                            .setEmbedFooter(message.author.id);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (item_amount < amount) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你沒有足夠的物品`)
                            .setEmbedFooter(message.author.id);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    await inventory.subtract_item(item, amount);

                    if (item_exist) {
                        item_exist.amount += amount;
                        if (price) item_exist.price = price;
                        shop_data.items[item] = item_exist;
                    } else {
                        shop_data.items[item] = {
                            name: item,
                            amount,
                            price,
                        };
                    };

                    ({ amount, price } = shop_data.items[item]);

                    await save_shop_data(userid, shop_data);

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_store} | 成功上架`)
                        .setDescription(`你的店面狀態為: \`${status}\`，現在架上有 \`${amount.toLocaleString()}\` 個 \`${item_name}\`，售價為 \`${price.toLocaleString()}$\``)
                        .setEmbedFooter(userid);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                });
            }

            case "remove": {
                return await withShopLock(userid, async () => {
                    const [inventory, shop_data] = await Promise.all([
                        load_inventory(userid),
                        load_shop_data(userid),
                    ]);
                    const item_id = args[1];

                    if (!item_id) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 請輸入要下架的物品`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (!item_exists(item_id)) {
                        const emoji_cross = await get_emoji("crosS", client);

                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 無效的物品`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    const item_name = get_name_of_id(item_id);

                    const item_exist = shop_data.items[item_id];
                    if (!item_exist) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你的商店沒有這個物品`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    const remove_amount = args[2];
                    const amount = parseInt(remove_amount) || item_exist.amount;

                    if (amount < 1) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的數量`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (amount > item_exist.amount) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 商店沒有足夠的物品`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    await inventory.add_item(item_id, amount);

                    item_exist.amount -= amount;
                    if (item_exist.amount <= 0) {
                        delete shop_data.items[item_id];
                    } else {
                        shop_data.items[item_id] = item_exist;
                    };

                    await save_shop_data(userid, shop_data);

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_store} | 成功下架了 \`${amount.toLocaleString()}\` 個 ${item_name}`)
                        .setEmbedFooter(userid);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                });
            }

            case "list": {
                const user = (await mentions_users(message)).first() || message.author;

                const [shop_data, [emoji_cross, emoji_store, emoji_ore, emoji_bread]] = await Promise.all([
                    load_shop_data(user.id),
                    get_emojis(["crosS", "store", "ore", "bread"], client),
                ]);

                if (!shop_data.status && user.id != message.author.id) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_store} | 該商店目前已經打烊了`)
                        .setEmbedFooter(userid);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                };

                const status = shop_data.status ? "營業中" : "已打烊";

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setAuthor({
                        name: `${user.username} 的商店 (${status})`,
                        iconURL: user.displayAvatarURL()
                    })
                    .setEmbedFooter(userid);

                /** @type {import("../../utils/rpg/categorize.ts").CategoryDef<{ price: number; amount: number }>[]} */
                const shopCategories = [
                    { // ores
                        key: "ores",
                        label: "礦物",
                        emojiKey: "ore",
                        match: i =>
                            /** @type {readonly string[]} */(mine_gets).includes(i)
                            || /** @type {readonly string[]} */ (ingots).includes(i),
                        formatItem: (id, d) =>
                            `${get_name_of_id(id)} \`${d.price.toLocaleString()}$\` / 個 (現有 \`${d.amount.toLocaleString()}\` 個)`,
                        sortKey: id => id,
                        chunk: true,
                    },
                    { // food
                        key: "food",
                        label: "食物",
                        emojiKey: "bread",
                        match: i => /** @type {readonly string[]} */(foods).includes(i),
                        formatItem: (id, d) =>
                            `${get_name_of_id(id)} \`${d.price.toLocaleString()}$\` / 個 (現有 \`${d.amount.toLocaleString()}\` 個)`,
                        sortKey: id => id,
                        chunk: true,
                    },
                    { // other
                        key: "other",
                        label: "📦 其他物品",
                        match: () => true,
                        formatItem: (id, d) =>
                            `${get_name_of_id(id)} \`${d.price.toLocaleString()}$\` / 個 (現有 \`${d.amount.toLocaleString()}\` 個)`,
                        sortKey: id => id,
                        chunk: true,
                    },
                ];

                addCategorizedFields(
                    embed,
                    shop_data.items,
                    shopCategories,
                    { ore: emoji_ore, bread: emoji_bread },
                    false, // inline: false
                );

                const empty_shop = !embed.data.fields?.length;
                if (empty_shop) {
                    embed.setColor(embed_error_color)
                    embed.setTitle(`${emoji_cross} | 商店裡沒有販賣任何東西`);
                    embed.setAuthor(null);
                };

                const buyItemButton = new ButtonBuilder()
                    .setCustomId(`help|${message.author.id}|command|rpg|buy`)
                    .setLabel("購買食物")
                    .setEmoji(emoji_store)
                    .setStyle(ButtonStyle.Primary);

                const row =
                    /** @type {ActionRowBuilder<ButtonBuilder>} */
                    (new ActionRowBuilder()
                        .addComponents(buyItemButton));

                const options = {
                    embeds: [embed],
                    components: empty_shop ? [] : [row]
                };
                if (mode === 1) return options;
                return await message.reply(options);
            }

            case "open":
            case "on": {
                return await withShopLock(userid, async () => {
                    const shop_data = await load_shop_data(userid);

                    shop_data.status = true;
                    await save_shop_data(userid, shop_data);

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_store} | 你的商店開始營業啦！`)
                        .setEmbedFooter(userid);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                });
            }

            case "close":
            case "off": {
                return await withShopLock(userid, async () => {
                    const shop_data = await load_shop_data(userid);

                    shop_data.status = false;
                    await save_shop_data(userid, shop_data);

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_store} | 你拉下了商店鐵捲門`)
                        .setEmbedFooter(userid);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                });
            }

            case "status": {
                const shop_data = await load_shop_data(userid);

                const status = shop_data.status ? "營業中" : "打烊";

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_store} | 你的商店狀態為: ${status}`)
                    .setEmbedFooter(userid);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            }

            case "edit": {
                let [_, item_name, amount_str = null, price_str = null] = args;
                item_name = get_name_of_id(item_name); // 物品名稱
                const item = get_id_of_name(item_name); // 物品id

                if (!item_exists(item)) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 未知的物品`)
                        .setEmbedFooter(userid);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                };

                // 未上架時改用 &shop add
                // 要注意 shop add 也有withShopLock，所以不能在 Lock 裡面再執行有 lock 的指令，不然會造成死鎖
                if (!(await load_shop_data(userid)).items?.[item]) return await redirect({
                    client,
                    message,
                    command: `shop add ${item} ${amount_str || 1} ${price_str || 1}`,
                    mode,
                });

                return await withShopLock(userid, async () => {
                    const [inventory, shop_data] = await Promise.all([
                        load_inventory(userid),
                        load_shop_data(userid),
                    ]);

                    const status = shop_data.status ? "營業中" : "打烊";

                    const item_exist = shop_data.items?.[item];

                    if (!item_exist) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你的商店沒有這個物品`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (!amount_str) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的數量`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (!price_str) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的價格`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    const amount = amount_str === "all"
                        ? ((item_exist.amount || 0) + await get_number_of_items(item, userid)) || 1
                        : parseInt(amount_str);
                    const price = parseInt(price_str);

                    if (!Number.isSafeInteger(amount) || amount < 1) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的數量`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (!Number.isSafeInteger(price) || price < 1 || price >= 1000000000) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 錯誤的價格`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (typeof shop_lowest_price[item] === "number" && price < shop_lowest_price[item]) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 價格低於最低價格`)
                            .setDescription(`請至少販賣一件 \`${shop_lowest_price[item].toLocaleString()}$\``)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    const item_amount_needed = amount - item_exist.amount;

                    if (item_amount_needed > 0 && userHaveNotEnoughItems(inventory, item, item_amount_needed)) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你沒有足夠的物品`)
                            .setEmbedFooter(userid);

                        if (mode === 1) return { embeds: [embed] };
                        return await message.reply({ embeds: [embed] });
                    };

                    if (item_amount_needed > 0) {
                        await inventory.subtract_item(item, item_amount_needed);
                    } else if (item_amount_needed < 0) {
                        await inventory.add_item(item, -item_amount_needed);
                    };

                    item_exist.amount = amount;
                    item_exist.price = price;
                    shop_data.items[item] = item_exist;
                    await save_shop_data(userid, shop_data);

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_store} | 成功編輯`)
                        .setDescription(`你的店面狀態為: \`${status}\`，現在架上有 \`${amount.toLocaleString()}\` 個 \`${item_name}\`，售價為 \`${price.toLocaleString()}$\``)
                        .setEmbedFooter(userid);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                });
            }

            default: {
                const user = (await mentions_users(message)).first();

                if (user) {
                    return await redirect({ client, message, command: `shop list ${user.id}`, mode });
                };

                if (mode === 1) return {};
                return;
            }
        };
    }, true],
    items: ["查看背包", async function ({ client, message, mode }) {
        const user = message.author;
        if (!user) return;

        return await ls_function({ client, message, userid: user.id, mode, interaction: null })
    }, false],
    buy: ["購買", async function ({ client, message, rpg_data, args, mode }) {
        assertRPGData(rpg_data);
        if (!message.author) return;

        const userid = message.author.id;
        const [target_users, [emoji_cross, emoji_store]] = await Promise.all([
            mentions_users(message),
            get_emojis(["crosS", "store"], client),
        ]);

        const target_user = target_users.first();
        if (!target_user) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 錯誤的使用者`)
                .setEmbedFooter(userid);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (target_user?.id && target_user.id === userid) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 不能購買自己的物品`)
                .setEmbedFooter(userid);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        args = removeMentionsInArgs(args, [target_user.id]);

        /** @type {string | null} */
        let item = args[0];
        item = get_id_of_name(item);

        if ((args.length === 0 && target_user) || !item_exists(item)) {
            return await redirect({ client, message, command: `shop list ${target_user.id}`, mode });
        };

        const shop_data = await load_shop_data(target_user.id);
        if (Object.keys(shop_data.items).length === 0) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 商店裡沒有販賣任何東西`)
                .setEmbedFooter(userid);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const item_name = get_name_of_id(item);

        const item_exist = shop_data.items[item];
        if (!item_exist) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 沒有販賣這項物品`)
                .setEmbedFooter(userid);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const amount_str = args[1];
        const amount = (amount_str === "all"
            ? item_exist.amount
            : parseInt(amount_str.replace(/\D/g, ""))) || 0;

        if (amount < 1 || amount > item_exist.amount) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 錯誤的數量`)
                .setEmbedFooter(userid);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (rpg_data.money < item_exist.price * amount) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 歐不！你沒錢了！`)
                .setDescription(`你還差 \`${(item_exist.price * amount - rpg_data.money).toLocaleString()}$\``)
                .setEmbedFooter(userid);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const buyer_mention = message.author.toString();
        const targetUserMention = target_user.toString();
        const total_price = (item_exist.price * amount).toLocaleString();
        const pricePerOne = item_exist.price.toLocaleString();

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_store} | 購買確認`)
            .setDescription(`
${buyer_mention} 將要花費 \`${total_price}$ (${pricePerOne}$ / 個)\` 購買 ${targetUserMention} 的 ${item_name} \`x${amount.toLocaleString()}\`${shop_data.status ? "" : "，\n請等待店主同意該交易。"}

請確認價格和商店正確，我們不處理購買糾紛，
如果價格有誤請和賣家確認好。`)
            .setEmbedFooter(userid);

        const confirmButton = new ButtonBuilder()
            .setCustomId(`buy|${message.author.id}|${message.author.id}|${target_user.id}|${amount}|${item_exist.price}|${item}`)
            .setLabel("確認購買")
            .setDisabled(!shop_data.status)
            .setStyle(ButtonStyle.Success);

        const cancelButton = new ButtonBuilder()
            .setCustomId(`cancel|${message.author.id}`)
            .setLabel("取消")
            .setStyle(ButtonStyle.Danger);

        const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(confirmButton, cancelButton));

        if (!shop_data.status) {
            const solderConfirmButton = new ButtonBuilder()
                .setCustomId(`buyc|${target_user.id}|${message.author.id}|${target_user.id}|${amount}|${item_exist.price}|${item}`)
                .setLabel("店主確認")
                .setStyle(ButtonStyle.Primary);

            row.addComponents(solderConfirmButton);
        };

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    }, true],
    money: ["查看餘額", async function ({ message, rpg_data, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const button = new ButtonBuilder()
            .setCustomId(`rpg_transaction|${message.author.id}`)
            .setLabel("查看交易紀錄")
            .setStyle(ButtonStyle.Secondary);

        const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(button));

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setAuthor({
                name: message.author.username,
                iconURL: message.author.displayAvatarURL(),
            })
            .setDescription(`你目前有 \`${rpg_data.money.toLocaleString()}$\``)
            .setTimestamp();

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    }, false],
    cd: ["查看冷卻剩餘時間", async function ({ message, mode }) {
        const user = message.author;
        if (!user?.id) return;

        const embed = await getCooldownCommandEmbed(user.id);

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    cdd: ["[簡易]查看冷卻剩餘時間", async function ({ message, mode }) {
        const user = message.author;
        if (!user) return;

        const embed = await getCooldownCommandEmbed(user.id, false);

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    pay: ["付款", async function ({ client, message, rpg_data, args, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const [target_users, [emoji_cross, emoji_top]] = await Promise.all([
            mentions_users(message),
            get_emojis(["crosS", "top"], client),
        ]);

        const target_user = target_users.first();

        if (!target_user) {
            return await redirect({ client, message, command: `help`, mode });
        };

        if (target_user.id === message.author?.id) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 不能自己付款給自己啊www`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        args = args.filter(arg => !arg.includes(target_user.id));

        const amount = safeCalculate(args[0]) || 1;
        if (typeof amount !== "number" || isNaN(amount) || amount <= 0) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 錯誤的數量`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (rpg_data.money < amount) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 歐不!`)
                .setDescription(`你還差 \`${(amount - rpg_data.money).toLocaleString()}$\``)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const confirmButton = new ButtonBuilder()
            .setCustomId(`pay_confirm|${message.author.id}|${target_user.id}|${amount}`)
            .setLabel("確認付款")
            .setStyle(ButtonStyle.Danger);

        const cancelButton = new ButtonBuilder()
            .setCustomId(`cancel|${message.author.id}`)
            .setLabel("取消付款")
            .setStyle(ButtonStyle.Success);

        const row =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(confirmButton, cancelButton));

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_top} | 確認付款`)
            .setDescription(`你確定要付款 \`${amount.toLocaleString()}$\` 給 ${target_user.toString()} ?`)
            .setEmbedFooter(message.author.id);

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    }, true],
    help: ["查看指令", async function ({ client, message, args, mode }) {
        let specific_cmd = args[0];

        const [emoji_cross, emoji_slash] = await get_emojis(["crosS", "slash"], client);

        if (specific_cmd && specific_cmd !== "help") {
            specific_cmd = redirect_data[specific_cmd] ?? specific_cmd;
            const { get_help_command } = /** @type {typeof import("./interactions.js")} */ (await import(new URL("./interactions.js", import.meta.url).href));
            const embed = await get_help_command("rpg", specific_cmd, message.guild?.id, null, client);

            if (!embed) {
                const error_embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 我不認識 ${specific_cmd}`)
                    .setEmbedFooter(message.author?.id);

                if (mode === 1) return { embeds: [error_embed] };
                return await message.reply({ embeds: [error_embed] });
            };

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`help|any|category`)
            .setPlaceholder(`指令教學`)
            .addOptions([
                {
                    label: `一般`,
                    description: `查詢類型的指令`,
                    value: `general`,
                },
                {
                    label: `音樂`,
                    description: `想要聽音樂的靠過來`,
                    value: `music`,
                },
                {
                    label: `RPG系統`,
                    description: `找不到手游玩就來玩RPG`,
                    value: `rpg`,
                },
                {
                    label: `特殊`,
                    description: `特殊功能等你去挖掘`,
                    value: `special`,
                },
                {
                    label: `開發者使用`,
                    description: `開發者使用`,
                    value: `dev`,
                },
            ]);

        const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(selectMenu));

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setDescription(`
嗨嗨 d(･∀･)b 我是${client.name}，
我的目標是讓你快速建立優質的中文 Discord 伺服器!

${emoji_slash} 正在努力轉移部分功能的指令到斜線指令
-# 免責聲明：我是${client.author}參考 YEE式機器龍 製作的，${client.author}不是機器龍的開發者owob`)
            .setEmbedFooter(message.author?.id)
            .setEmbedAuthor(client);

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    }, false],
    privacy: ["隱私權", async function ({ client, message, mode }) {
        const user = message.author;
        if (!user) return;

        const [privacy, [emoji_backpack, emoji_pet, emoji_shield]] = await Promise.all([
            load_user_privacy(user.id),
            get_emojis(["bag", "pet", "shield"], client),
        ]);

        privacy.sort((a, b) => {
            /** @type {{[key: string]: number}} */
            const order = {
                [PrivacySettings.Money]: 0,
                [PrivacySettings.Inventory]: 1,
                [PrivacySettings.Partner]: 2
            };

            return order[a] - order[b];
        });

        let text;
        if (privacy.length > 0) {
            text = privacy
                .join("、")
                .replace(PrivacySettings.Money, "金錢")
                .replace(PrivacySettings.Inventory, "背包")
                .replace(PrivacySettings.Partner, "夥伴");
        } else text = "無";

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_shield} | 隱私權設定`)
            .setDescription(`
為保護每個人的隱私，可以透過下拉選單來設定 **允許被公開的** 資訊

目前的設定為：\`${text}\``)
            .setEmbedFooter(user.id);

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`rpg_privacy_menu|${user.id}`)
            .setPlaceholder("選擇要允許的項目")
            .setMinValues(0)
            .setMaxValues(3)
            .addOptions([
                {
                    label: "金錢",
                    description: "擁有的金錢數量、交易記錄",
                    value: PrivacySettings.Money,
                    emoji: "💰",
                    default: privacy.includes(PrivacySettings.Money),
                },
                {
                    label: "背包",
                    description: "背包內的物品",
                    value: PrivacySettings.Inventory,
                    emoji: emoji_backpack,
                    default: privacy.includes(PrivacySettings.Inventory),
                },
                {
                    label: "夥伴",
                    description: "夥伴的清單",
                    value: PrivacySettings.Partner,
                    emoji: emoji_pet,
                    default: privacy.includes(PrivacySettings.Partner),
                },
            ]);

        const row =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(selectMenu));

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    }, false],
    eat: ["吃東西", async function ({ client, message, rpg_data, args, mode }) {
        const user = message.author;
        if (!user) return;
        assertRPGData(rpg_data);

        const [inventory, [emoji_cross, emoji_drumstick, emoji_food, emoji_store]] = await Promise.all([
            load_inventory(user.id),
            get_emojis(["crosS", "drumstick", "food", "store"], client),
        ]);

        if (args.length > 0) {
            const extra_embeds = [];

            const given_food_id = args[0];
            const food_name = get_name_of_id(given_food_id);
            const food_id = get_id_of_name(food_name)

            if (!isFoodKey(food_id)) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 這東東不能吃ㄟ`)
                    .setEmbedFooter(user.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            const food_amount = inventory.get(food_id);
            if (!food_amount) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 你沒有這個食物`)
                    .setEmbedFooter(user.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            let eat_amount = await get_amount(food_id, user, args[1]);
            const force_eat = (args[2] ?? args[1])?.toLowerCase().trim() === "force";

            if (eat_amount < 1) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 錯誤的數量`)
                    .setEmbedFooter(user.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            if (eat_amount > food_amount) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 你沒有那麼多的食物`)
                    .setEmbedFooter(user.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            const add = food_data[food_id]
            if (!add) throw new Error(`No food data get of food ${food_id}`);

            if (rpg_data.hunger >= max_hunger) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 你已經吃太飽了`)
                    .setEmbedFooter(user.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            let newadd = add * eat_amount;
            if ((rpg_data.hunger + newadd) > max_hunger) {
                const old_amount = eat_amount;

                const new_amount = Math.floor((max_hunger - rpg_data.hunger) / add);
                const new_newadd = add * new_amount;

                if (!force_eat) {
                    eat_amount = new_amount;
                    newadd = new_newadd;
                };

                if (eat_amount < 1) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 你已經吃太飽了`)
                        .setEmbedFooter(user.id);

                    if (mode === 1) return { embeds: [embed] };
                    return await message.reply({ embeds: [embed] });
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 你會吃太飽撐死!`)
                    .setDescription(`你想吃掉\`${old_amount.toLocaleString()}\` 個 \`${food_name}\`\n但你最多只能吃掉 \`${eat_amount}\` 個 \`${food_name}\``)
                    .setEmbedFooter(user.id);

                if (force_eat) {
                    embed.setColor(embed_warn_color)
                        .setTitle(`${emoji_cross} | 爆體保護被停用！`)
                        .setDescription(`你停用了爆體保護，浪費了 \`${(rpg_data.hunger + newadd) - max_hunger}\` 飽食度`);
                };

                extra_embeds.push(embed);
            };

            await Promise.all([
                inventory.subtract_item(food_id, eat_amount),
                rpg_data.add_hunger(newadd),
            ]);

            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle(`${emoji_drumstick} | 成功進食`)
                .setDescription(`你吃下了 \`${eat_amount}\` 個 \`${food_name}\`，你的體力值增加到了 \`${rpg_data.hunger}\``)
                .setEmbedFooter(user.id);

            const embeds = [embed, ...extra_embeds];

            if (mode === 1) return { embeds };
            return await message.reply({ embeds });
        } else {
            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle(`${emoji_drumstick} | 可以吃的東西`)
                .setDescription(`體力值: ${rpg_data.hunger} / ${max_hunger} 點`)
                .setEmbedFooter(user.id);

            /**
             * @param {string} id
             * @param {number} amt
             * @returns {string}
             */
            const formatFood = (id, amt) => {
                const hunger = food_data[/** @type {keyof typeof food_data} */ (id)];
                return `${get_name_of_id(id)} \`${amt.toLocaleString()}\` 個 (\`${hunger}\` ${emoji_drumstick})`;
            };

            /** @type {import("../../utils/rpg/categorize.ts").CategoryDef[]} */
            const eatCategories = [
                {
                    key: "food_crops",
                    label: "農作物",
                    emojiKey: "farmer",
                    match: (i) => /** @type {readonly string[]} */(foods_crops).includes(i),
                    formatItem: formatFood,
                    chunk: true,
                },
                {
                    key: "food_meat",
                    label: "肉類",
                    emojiKey: "cow",
                    match: (i) =>
                        /** @type {readonly string[]} */(foods_meat).includes(i)
                        || /** @type {readonly string[]} */ (fish).includes(i),   // 肉類含魚
                    formatItem: formatFood,
                    chunk: true,
                },
            ];

            await addInventoryFields({
                embed,
                inventory,
                client,
                categories: eatCategories,
                inline: true,
            });

            if (!embed.data.fields?.length) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 你沒有任何食物`)
                    .setEmbedFooter(user.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            const howToEatButton = new ButtonBuilder()
                .setCustomId(`help|any|command|rpg|eat`)
                .setLabel("如何吃食物")
                .setEmoji(emoji_food)
                .setStyle(ButtonStyle.Primary);

            const buyFoodButton = new ButtonBuilder()
                .setCustomId(`help|any|command|rpg|buy`)
                .setLabel("購買食物")
                .setEmoji(emoji_store)
                .setStyle(ButtonStyle.Primary);

            const row =
                /** @type {ActionRowBuilder<ButtonBuilder>} */
                (new ActionRowBuilder()
                    .addComponents(howToEatButton, buyFoodButton));

            if (mode === 1) return { embeds: [embed], components: [row] };
            return await message.reply({ embeds: [embed], components: [row] });
        };
    }, false],
    sell: ["出售", async function ({ client, message, rpg_data, args, mode }) {
        const user = message.author;
        if (!user) return;
        assertRPGData(rpg_data);

        const item_name = get_name_of_id(args[0]);
        const item_id = get_id_of_name(args[0]);

        const isFarmer = rpg_data.job === "farmer";
        const isHoe = item_id?.endsWith("hoe") ?? false;

        const [inventory, [emoji_trade, emoji_cross]] = await Promise.all([
            load_inventory(user.id),
            get_emojis(["trade", "crosS"], client),
        ]);

        if (!item_exists(item_id)) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 未知的物品`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const item_amount = inventory.get(item_id);
        if (!item_amount) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你沒有這個物品`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        let sell_amount = await get_amount(item_id, user, args[1]) || 1;
        if (item_amount < sell_amount) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你沒有那麼多的物品`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (cannot_sell.includes(item_id)) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 這個物品不能販賣`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (isFarmer && isHoe) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 農夫不能販賣鋤頭`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const price = sell_data[item_id];
        if (!price) throw new Error(`No price of item ${item_id} got`);
        const total_price = Math.round(price * sell_amount);

        const confirm_button = new ButtonBuilder()
            .setCustomId(`sell|${user.id}|${item_id}|${sell_amount}|${total_price}`)
            .setLabel("確認")
            .setStyle(ButtonStyle.Success);

        const cancel_button = new ButtonBuilder()
            .setCustomId(`cancel|${user.id}`)
            .setLabel("取消")
            .setStyle(ButtonStyle.Danger);

        const row =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(cancel_button, confirm_button));

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_trade} | 出售確認`)
            .setDescription(`你將要出售 \`${sell_amount.toLocaleString()}\` 個 \`${item_name}\`，共獲得 \`${total_price.toLocaleString()}$\``)
            .setEmbedFooter(user.id);

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    }, true],
    top: ["金錢排行榜", async function ({ client, message, mode }) {
        if (!message.author) return;

        const users = client.users.cache.values();

        const [emoji_top, ...userDataList] = await Promise.all([
            get_emoji("top", client),
            ...Array.from(users).map(async (user) => {
                const userid = user.id;
                const user_rpg_data = await load_rpg_data(userid);
                return {
                    user,
                    money: user_rpg_data.money,
                };
            }),
        ]);

        userDataList.sort((a, b) => b.money - a.money);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_top} | 金錢排行榜 Top 10`)
            .setEmbedFooter(message.author.id);

        let description = "";
        const topUsers = userDataList.slice(0, 10);

        for (let i = 0; i < topUsers.length; i++) {
            const userData = topUsers[i];
            const rank = i + 1;

            description += `${rank}. ${userData.user.toString()} - \`${userData.money.toLocaleString()}$\`\n`;
        };

        if (description === "") {
            description = "奇怪餒，目前怎麼可能還沒有任何用戶擁有金錢？";
        };

        embed.setDescription(description);

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    last: ["「倒數」金錢排行榜", async function ({ client, message, mode }) {
        if (!message.author) return;

        const users = client.users.cache.values();

        const [emoji_decrease, ...userDataList] = await Promise.all([
            get_emoji("decrease", client),
            ...Array.from(users).map(async (user) => {
                const userid = user.id;
                const user_rpg_data = await load_rpg_data(userid);
                return {
                    user,
                    money: user_rpg_data.money,
                };
            }),
        ]);

        userDataList.sort((a, b) => a.money - b.money);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_decrease} | 「倒數」金錢排行榜 Top 10`)
            .setEmbedFooter(message.author.id);

        let description = "";
        const topUsers = userDataList.slice(0, 10);

        for (let i = 0; i < topUsers.length; i++) {
            const userData = topUsers[i];
            const rank = i + 1;

            description += `${rank}. ${userData.user.toString()} - \`${userData.money.toLocaleString()}$\`\n`;
        };

        if (description === "") {
            description = "奇怪餒，目前怎麼可能還沒有任何用戶擁有金錢？我壞掉了？";
        };

        embed.setDescription(description);

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, false],
    name: ["顯示物品名稱", async function ({ message, args, mode }) {
        if (!message.author) return;

        const item_id = args[0];

        if (!args[0]) {
            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle("❌ | 請輸入物品ID")
                .setDescription("請輸入物品ID以顯示物品名稱")
                .setEmbedFooter(message.author.id);

            return await message.reply({ embeds: [embed] });
        };

        const item_name = get_name_of_id(item_id, null);
        if (!item_name) {
            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle("❌ | 物品ID不存在")
                .setDescription("請輸入正確的物品ID以顯示物品名稱")
                .setEmbedFooter(message.author.id);

            return await message.reply({ embeds: [embed] });
        };

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle("📝 | 物品名稱")
            .setDescription(`物品ID: \`${item_id}\`\n物品名稱: \`${item_name}\``)
            .setEmbedFooter(message.author.id);


        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, true],
    id: ["顯示物品ID", async function ({ message, args, mode }) {
        if (!message.author) return;

        const item_name = args.join(" ");

        if (!args[0]) {
            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle("❌ | 請輸入物品名稱")
                .setDescription("請輸入物品名稱以顯示物品ID")
                .setEmbedFooter(message.author.id);

            return await message.reply({ embeds: [embed] });
        };

        const item_id = get_id_of_name(item_name, null);
        if (!item_id) {
            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle("❌ | 物品名稱不存在")
                .setDescription("請輸入正確的物品名稱以顯示物品ID")
                .setEmbedFooter(message.author.id);

            return await message.reply({ embeds: [embed] });
        };

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle("📝 | 物品ID")
            .setDescription(`物品名稱: \`${item_name}\`\n物品ID: \`${item_id}\``)
            .setEmbedFooter(message.author.id);

        if (mode === 1) return { embeds: [embed] };
        return await message.reply({ embeds: [embed] });
    }, true],
    marry: ["結婚", async function ({ client, message, rpg_data, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const marry_info = rpg_data.getMarryInfo();
        const { status: married = false, with: marry_with = null } = marry_info;

        const [emoji_cross, target_users] = await Promise.all([
            get_emoji("crosS", client),
            mentions_users(message),
        ]);

        const target_user = target_users.first();
        if (!target_user) {
            const embed = married
                ? await show_relationship_info({
                    source_user_id: message.author.id,
                    info: marry_info,
                    mode: "marry",
                    interaction: null,
                    client,
                })
                : (new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 錯誤的使用者`)
                    .setEmbedFooter(message.author.id));

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (target_user.id === message.author.id) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 欸不是 不要跟自己結婚好嘛>_<`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (married) {
            if (marry_with === target_user.id) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 你那麼健忘哦? 他都跟你結過婚了!`)
                    .setEmbedFooter(message.author.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            } else {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 還敢偷找小三!`)
                    .setEmbedFooter(message.author.id);

                const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
                    (new ActionRowBuilder()
                        .addComponents(
                            new ButtonBuilder()
                                .setCustomId(`third_party_wanna_1|${message.author.id}|${target_user.id}`)
                                .setLabel("可是我想捏")
                                .setStyle(ButtonStyle.Primary),
                        ));

                if (mode === 1) return { embeds: [embed], components: [row] };
                return await message.reply({ embeds: [embed], components: [row] });
            };
        };

        const t_rpg_data = await load_rpg_data(target_user.id);
        const t_marry_info = t_rpg_data.getMarryInfo();
        const t_TP_info = t_rpg_data.getThirdPartyInfo();
        const t_married = t_marry_info.status ?? false;
        if (t_married) {
            // 對方已經有小三了
            if (t_TP_info.status) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 對方已經有小三了`)
                    .setDescription(`<@${t_TP_info.with}> 是他的小三`)
                    .setEmbedFooter(message.author.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            // 對方已婚，但沒有小三，所以可以請求小三
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你的要結婚對象已經有其他人了!`)
                .setDescription("-# ||不過如果你真的想，也不是不行喔！||")
                .setEmbedFooter(message.author.id);

            const row = /** @type {ActionRowBuilder<ButtonBuilder>} */ (
                new ActionRowBuilder()
                    .addComponents(
                        new ButtonBuilder()
                            .setCustomId(`third_party_wanna_1|${message.author.id}|${target_user.id}`)
                            .setLabel("可是我想捏")
                            .setStyle(ButtonStyle.Primary),
                    ));

            if (mode === 1) return { embeds: [embed], components: [row] };
            return await message.reply({ embeds: [embed], components: [row] });
        };

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`❤️ | 求婚`)
            .setDescription(`${message.author.toString()} 向你求婚!`)
            .setThumbnail("https://upload.wikimedia.org/wikipedia/commons/thumb/e/ec/Drawn_love_hearts.svg/1200px-Drawn_love_hearts.svg.png")
            .setEmbedFooter(message.author.id);

        const deny_button = new ButtonBuilder()
            .setCustomId(`cancel|${target_user.id}|marry`)
            .setLabel("拒絕")
            .setStyle(ButtonStyle.Danger);

        const accept_button = new ButtonBuilder()
            .setCustomId(`marry_accept|${target_user.id}|${message.author.id}`)
            .setLabel("我願意!")
            .setEmoji("❤️")
            .setStyle(ButtonStyle.Success);

        const row =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(deny_button, accept_button));

        /** @type {import("discord.js").MessageReplyOptions} */
        const options = {
            content: `${target_user.toString()}`,
            embeds: [embed],
            components: [row],
            allowedMentions: {
                users: [target_user.id],
            },
        };

        if (mode === 1) return options;
        return await message.reply(options);
    }, async (_, userid) => {
        const rpg_data = await load_rpg_data(userid);
        const marry_info = rpg_data.getMarryInfo();
        const { status: married = false } = marry_info;

        return !married;
    }],
    betray: ["偷偷小三", async function ({ client, message, rpg_data, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const marry = rpg_data.getMarryInfo();
        const TP = rpg_data.getThirdPartyInfo();
        const { status = false, with: TP_with = null } = TP;

        const [emoji_cross, target_users] = await Promise.all([
            get_emoji("crosS", client),
            mentions_users(message),
        ]);

        const target_user = target_users.first();
        if (!target_user) {
            const embed = status
                ? await show_relationship_info({
                    source_user_id: message.author.id,
                    info: TP,
                    mode: "third_party",
                    interaction: null,
                    client,
                })
                : (new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 錯誤的使用者`)
                    .setEmbedFooter(message.author.id));

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (target_user.id === message.author.id) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 欸不是 不要跟自己結婚好嘛>_<`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (marry.status && marry.with === target_user.id) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你那麼健忘哦? 你們已經是夫妻了!`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (status) {
            if (TP_with === target_user.id) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 你那麼健忘哦? 他已經是你的小三了!`)
                    .setEmbedFooter(message.author.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            } else {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 還敢偷找小四!`)
                    .setDescription("-# 太多了辣 :(")
                    .setEmbedFooter(message.author.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };
        };

        const t_rpg_data = await load_rpg_data(target_user.id);
        const t_TP_info = t_rpg_data.getThirdPartyInfo();
        if (t_TP_info.status) { // 對方已經有小三了
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 對方已經有小三了`)
                .setDescription(`<@${t_TP_info.with}> 是他的小三`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const t_marry_info = t_rpg_data.getMarryInfo();
        if (!marry.status && !t_marry_info.status) { // 雙方皆未婚，不能成為其中一人的小三
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你和對方都還沒結婚，不能成為其中一人的小三`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const now = Date.now();
        await Promise.all([
            rpg_data.setThirdPartyInfo({
                status: true,
                with: target_user.id,
                time: now,
            }),
            t_rpg_data.setThirdPartyInfo({
                status: true,
                with: message.author.id,
                time: now,
            }),
        ]);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`❤️ | 偷認小三`)
            .setDescription(`
${message.author.toString()} 偷偷認你為小三了！
-# 如果你不接受，可以按「拒絕」
`)
            .setThumbnail("https://upload.wikimedia.org/wikipedia/commons/thumb/e/ec/Drawn_love_hearts.svg/1200px-Drawn_love_hearts.svg.png")
            .setEmbedFooter(message.author.id);

        const deny_button = new ButtonBuilder()
            .setCustomId(`deny_betray|${target_user.id}|${message.author.id}`)
            .setLabel("拒絕")
            .setStyle(ButtonStyle.Danger);

        const row =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(deny_button));

        /** @type {import("discord.js").MessageReplyOptions} */
        const options = {
            content: `${target_user.toString()}`,
            embeds: [embed],
            components: [row],
            allowedMentions: {
                users: [target_user.id],
            },
        };

        if (mode === 1) return options;
        return await message.reply(options);
    }, async (_, userid) => {
        const rpg_data = await load_rpg_data(userid);
        const TP = rpg_data.getThirdPartyInfo();
        const { status = false } = TP;

        return !status;
    }],
    divorce: ["離婚", async function ({ client, message, rpg_data, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const [
            mentioned_users,
            emoji_cross,
        ] = await Promise.all([
            mentions_users(message, true),
            get_emoji("crosS", client),
        ]);

        const marry = rpg_data.getMarryInfo();
        const TP = rpg_data.getThirdPartyInfo();

        const userid = message.author.id;
        const targetUserId = mentioned_users[0] ?? marry.with ?? TP.with;

        const allowedUserIds = [marry.with, TP.with].filter(e => e != null);

        if (!allowedUserIds.some(e => e == targetUserId)) {
            const embed = new EmbedBuilder()
                .setColor(embed_default_color)
                .setTitle(`${emoji_cross} | 你還沒跟他結婚ㄝ`)
                .setEmbedFooter(userid);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle("⚠ | 離婚確認")
            .setDescription(`你確定你不愛 <@${targetUserId}> 了嗎?!`)
            .setEmbedFooter(userid);

        const confirm_button = new ButtonBuilder()
            .setCustomId(`divorce|${userid}|${targetUserId}`)
            .setLabel("確定")
            .setStyle(ButtonStyle.Danger);

        const deny_button = new ButtonBuilder()
            .setCustomId(`cancel|${userid}`)
            .setLabel("取消")
            .setStyle(ButtonStyle.Success);

        const row =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(confirm_button, deny_button));

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    }, async (_, userid) => {
        const rpg_data = await load_rpg_data(userid);

        const marry = rpg_data.getMarryInfo();
        const TP = rpg_data.getThirdPartyInfo();
        const { status: m_status } = marry;
        const { status: TP_status } = TP;

        return !m_status && !TP_status;
    }],
    job: ["職業", async function ({ client, message, rpg_data, args, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const [emoji_job, emoji_nekoWave] = await get_emojis(["job", "nekoWave"], client);

        if (args?.[0] === "fightjob") {
            return await redirect({ client, message, command: "fj", mode });
        };

        const userid = message.author.id;
        const job = rpg_data.job;

        if (job) {
            const job_data = valid_job_id(job)
                ? jobs[job]
                : { name: job, desc: null };

            const job_name = job_data.name;

            const embed = new EmbedBuilder()
                .setColor(embed_job_color)
                .setTitle(`${emoji_job} | 你是一名 ${job_name}`)
                .setDescription(job_data.desc)
                .setEmbedFooter(userid);

            const change_job_button = new ButtonBuilder()
                .setCustomId(`job_transfer|${userid}`)
                .setLabel("轉職?")
                .setStyle(ButtonStyle.Primary);

            const row =
                /** @type {ActionRowBuilder<ButtonBuilder>} */
                (new ActionRowBuilder()
                    .addComponents(change_job_button));

            if (mode === 1) return { embeds: [embed], components: [row] };
            return await message.reply({ embeds: [embed], components: [row] });
        } else {
            const embed = new EmbedBuilder()
                .setColor(embed_job_color)
                .setTitle(`${emoji_job} | 請選擇你的職業`)
                .setDescription(`
轉職後一個禮拜不能更動職業!

${emoji_nekoWave} 如果出現紅字 \`Invalid Form Body\` 的錯誤訊息
，請確認 \`Discord\` 有更新到最新版本
                `)
                .setEmbedFooter(userid);

            const rows = await choose_job_row(userid);

            if (mode === 1) return { embeds: [embed], components: rows };
            return await message.reply({ embeds: [embed], components: rows });
        };
    }, false],
    daily: ["簽到", async function ({ client, message, rpg_data, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const [[signed, _], [emoji_cross, emoji_calendar]] = await Promise.all([
            hasSignedTodayOrBrokeSign(rpg_data.daily),
            get_emojis(["crosS", "calendar"], client),
        ]);

        const DM_enabled = rpg_data.daily_msg;

        const switch_config_button = new ButtonBuilder()
            .setCustomId(`daily|any|${DM_enabled ? "disable" : "enable"}-dm`)
            .setLabel(`${DM_enabled ? "不想" : "想"}收到機器犬的私訊ㄇ`)
            .setStyle(ButtonStyle.Secondary);

        let embed;
        const row =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder());

        if (signed) {
            embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你今天已經簽到過了ㄟ`)
                .setEmbedFooter(message.author.id);
        } else {
            if (message.guild && daily_sign_guildIDs.includes(message.guild.id)) return;

            embed = new EmbedBuilder()
                .setColor(embed_sign_color)
                .setTitle(`${emoji_calendar} | 到我們ㄉ伺服器聊天就會自動簽到!`)
                .setDescription("加入我們伺服器接收機器人最新訊息ㄅ")
                .setEmbedFooter(message.author.id);

            const invite_button = new ButtonBuilder()
                .setLabel(`${client.name}群組`)
                .setURL(INVITE_LINK)
                .setStyle(ButtonStyle.Link);

            row.addComponents(invite_button);
        };

        row.addComponents(switch_config_button);

        if (mode === 1) return { embeds: [embed], components: [row] };
        await message.reply({ embeds: [embed], components: [row] });
    }, false],
    fightjob: ["選擇冒險職業", async function ({ client, message, rpg_data, mode }) {
        if (!message.author) return;
        assertRPGData(rpg_data);

        const current_fightjob = rpg_data.fightjob;

        /** @type {{ emoji: string, HP: number, ATK: number, name: string } | null | undefined} */
        const current_fightjob_data = current_fightjob
            ? fightjobs[current_fightjob]
            : null;

        const current_fightjob_str = current_fightjob_data
            ? `${await get_emoji(current_fightjob_data.emoji)} \`${current_fightjob_data.name}\``
            : "`無`";

        const emoji_adventure = await get_emoji("adventure", client);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_adventure} | 選擇冒險職業`)
            .setDescription(`你現在的冒險職業是: ${current_fightjob_str}\n冒險職業選擇之後可以進行更改`)
            .setEmbedFooter(message.author.id);

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`fightjob|${message.author.id}`)
            .setPlaceholder("選擇冒險職業")
            .addOptions(
                ...await Promise.all(
                    Object.entries(fightjobs)
                        .map(async ([fj_id, data]) => {
                            const emoji = await get_emoji(data.emoji, client);

                            return new StringSelectMenuOptionBuilder()
                                .setEmoji(emoji)
                                .setLabel(data.name)
                                .setDescription(`血量: ${data.HP} | 攻擊力: ${data.ATK}`)
                                .setValue(fj_id);
                        }),
                ),
            );

        const cancelButton = new ButtonBuilder()
            .setCustomId(`cancel|${message.author.id}`)
            .setLabel("取消選擇")
            .setStyle(ButtonStyle.Danger);

        const row =
            /** @type {ActionRowBuilder<StringSelectMenuBuilder>} */
            (new ActionRowBuilder()
                .addComponents(selectMenu));

        const row2 =
            /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(cancelButton));

        if (mode === 1) return { embeds: [embed], components: [row, row2] };
        return await message.reply({ embeds: [embed], components: [row, row2] });
    }, false],
    autoeat: ["自動進食", async function ({ client, message, mode }) {
        const user_id = message.author?.id;
        if (!user_id) return;

        const components = await autoEatCommand({ client, user_id });
        /** @type {import("discord.js").MessageReplyOptions} */
        const replyOptions = { components, flags: MessageFlags.IsComponentsV2 };

        return mode === 1
            ? replyOptions
            : message.reply(replyOptions);
    }, false],
    time: ["時間戳記", async function ({ client, message, args, mode }) {
        const [time_text = null] = args;
        const cleaned_time_text = time_text?.trim();

        const emoji_timer = await get_emoji("timer", client);

        const timestamp = cleaned_time_text
            ? Date.parse(cleaned_time_text)
            : Date.now()

        const timestamp_second = convertToSecondTimestamp(timestamp)

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_timer} | 時間戳記`)
            .setDescription(`<t:${timestamp_second}:F> (<t:${timestamp_second}:R>): \`${timestamp_second}\``)
            .setEmbedFooter(message.author?.id);

        if (mode === 1) return { embeds: [embed] };
        await message.reply({ embeds: [embed] });
    }, false],
    feed: ["餵食對方", async function ({ client, message, args, mode }) {
        if (!message.author) return;
        const mentions = await mentions_users(message);

        const original_user = message.author;
        const target_user = mentions.first();
        if (!target_user) {
            const emoji_cross = await get_emoji("crosS", client);

            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 錯誤的使用者`)
                .setEmbedFooter(message.author.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const [
            inventory,
            rpg_data,
            t_rpg_data,
            partner,
            [emoji_cross, emoji_drumstick],
        ] = await Promise.all([
            load_inventory(original_user.id),
            load_rpg_data(original_user.id),
            load_rpg_data(target_user.id),
            load_partner(target_user.id),
            get_emojis(["crosS", "drumstick"], client),
        ]);

        const isPartner = partner.hasRelationship(original_user.id);
        const isMarried = t_rpg_data.married_with === original_user.id;
        const isTP = ( // 其中一方是對方的小三
            rpg_data.third_party_with === target_user.id
            || t_rpg_data.third_party_with === original_user.id
        );
        if (!isPartner && !isMarried && !isTP) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你沒有這隻寵物或是你沒有和她結婚`)
                .setEmbedFooter(original_user.id);

            return await message.reply({ embeds: [embed] });
        };

        args = removeMentionsInArgs(args, [target_user.id]);
        const given_food_id = args[0];
        const food_name = get_name_of_id(given_food_id);
        const food_id = get_id_of_name(food_name);

        if (!isFoodKey(food_id)) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 這東東不能吃ㄟ`)
                .setEmbedFooter(original_user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const inventory_food_amount = inventory.get(food_id);
        if (!inventory_food_amount) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你沒有這個食物`)
                .setEmbedFooter(original_user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const parsed_amount = safeCalculate(args[1]);
        let feed_amount = parsed_amount === null
            ? 1
            : Math.floor(parsed_amount);

        if (feed_amount < 1) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 錯誤的數量`)
                .setEmbedFooter(target_user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (feed_amount > inventory_food_amount) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你沒有那麼多的食物`)
                .setEmbedFooter(target_user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const force_eat = [1, 2].some((index) => typeof args[index] === "string" && args[index] === "force");
        const add = food_data[food_id]
        if (!add) throw new Error(`No food data get of food ${food_id}`);

        if (t_rpg_data.hunger >= max_hunger) {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 他已經吃太飽了`)
                .setEmbedFooter(original_user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const extra_embeds = [];
        let newadd = add * feed_amount;
        if ((t_rpg_data.hunger + newadd) > max_hunger) {
            const old_amount = feed_amount;

            const new_amount = Math.floor((max_hunger - t_rpg_data.hunger) / add);
            const new_newadd = add * new_amount;

            if (!force_eat) {
                feed_amount = new_amount;
                newadd = new_newadd;
            };

            if (feed_amount < 1) {
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 他已經吃太飽了`)
                    .setEmbedFooter(original_user.id);

                if (mode === 1) return { embeds: [embed] };
                return await message.reply({ embeds: [embed] });
            };

            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 他會吃太飽撐死!`)
                .setDescription(`你想餵 \`${old_amount.toLocaleString()}\` 個 \`${food_name}\`\n但他最多只能吃掉 \`${feed_amount}\` 個 \`${food_name}\``)
                .setEmbedFooter(original_user.id);

            if (force_eat) {
                embed.setColor(embed_warn_color)
                    .setTitle(`${emoji_cross} | 爆體保護被停用！`)
                    .setDescription(`你停用了爆體保護，浪費了 \`${(t_rpg_data.hunger + newadd) - max_hunger}\` 飽食度`);
            };

            extra_embeds.push(embed);
        };

        try {
            await inventory.subtract_item(food_id, feed_amount);
        } catch {
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你沒有那麼多的食物`)
                .setEmbedFooter(target_user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const [intimacy_added] = await Promise.all([
            add_random_intimacy(original_user.id, target_user.id, add),
            t_rpg_data.add_hunger(newadd),
            set_partner_feed_time(target_user.id),
        ]);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_drumstick} | 成功進食`)
            .setDescription(`
你餵給 ${target_user.toString()} \`${feed_amount}\` 個 \`${food_name}\`，他的體力值增加到了 \`${t_rpg_data.hunger}\`
-# 你與對方的親密度增加了 \`${intimacy_added}\` 點
`)
            .setEmbedFooter(original_user.id);

        const embeds = [embed, ...extra_embeds];

        if (mode === 1) return { embeds };
        return await message.reply({ embeds });
    }, true],
    give: ["贈送對方物品", async function ({ client, message, args, mode }) {
        const user = message.author;
        if (!user) return;

        const mentions = await mentions_users(message);
        const target_user = mentions.first();
        if (!target_user) {
            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 錯誤的使用者`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        args = removeMentionsInArgs(args, mentions.map(u => u.id));
        const [item_str, amount_str = "1"] = args;

        const amount = safeCalculate(amount_str) || 1;
        const item_id = get_id_of_name(item_str);
        const item_name = get_name_of_id(item_id);

        if (!item_exists(item_id)) {
            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 未知的物品`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (typeof amount !== "number" || amount < 1 || !Number.isSafeInteger(amount)) {
            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 錯誤的數量`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        if (user.id === target_user.id) {
            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 不能送自己東西`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const [
            emoji_trade,
            source_inventory,
            target_inventory,
        ] = await Promise.all([
            get_emoji("trade", client),
            load_inventory(user.id),
            load_inventory(target_user.id),
        ]);

        const source_item_amount = source_inventory.get(item_id) || 0;
        if (source_item_amount === 0) {
            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你沒有這個物品`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const missing_amount = amount - source_item_amount;
        if (missing_amount > 0) {
            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 歐不!`)
                .setDescription(`你缺少了 ${missing_amount} 個 ${item_name}`)
                .setEmbedFooter(user.id);

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_trade} | 贈送物品`)
            .setDescription(`你給了 ${target_user.toString()} ${amount} 個 ${item_name}`)
            .setEmbedFooter(user.id);

        await Promise.all([
            source_inventory.subtract_item(item_id, amount),
            target_inventory.add_item(item_id, amount),
            mode !== 1 ? message.reply({ embeds: [embed] }) : null,
        ])

        if (mode === 1) return { embeds: [embed] };
    }, true],
};

for (const [from, target] of Object.entries(redirect_data)) {
    rpg_commands[from] = rpg_commands[target];
};

/**
 * Find the redirect target(s) from a redirect source
 * @param {string} id
 * @returns {string[]}
 */
function find_redirect_targets_from_id(id) {
    return Object.entries(redirect_data).filter(([_, value]) => value === id).map(([key]) => key);
};

/**
 * @overload
 * @param {object} options
 * @param {DogClient} options.client - Discord Client
 * @param {Message | MockMessage} options.message - Discord Message
 * @param {boolean} [options.bypass_rpg_check]
 * @param {boolean} [options.bypass_botcheck]
 * @param {boolean} [options.dm] - 私訊模式
 * @param {1} options.mode - 請求模式 - 0: 預設模式 - 1: 取得訊息回傳參數
 * @returns {Promise<import("../../utils/types").RPGHandlerRespondArgs>}
 */
/**
 * @overload
 * @param {object} options
 * @param {DogClient} options.client - Discord Client
 * @param {Message | MockMessage} options.message - Discord Message
 * @param {boolean} [options.bypass_rpg_check]
 * @param {boolean} [options.bypass_botcheck]
 * @param {boolean} [options.dm] - 私訊模式
 * @param {0} options.mode - 請求模式 - 0: 預設模式 - 1: 取得訊息回傳參數
 * @returns {Promise<Exclude<import("../../utils/types").RPGHandlerReturn, import("../../utils/types").RPGHandlerRespondArgs>>}
 */
/**
 * @overload
 * @param {object} options
 * @param {DogClient} options.client - Discord Client
 * @param {Message | MockMessage} options.message - Discord Message
 * @param {boolean} [options.bypass_rpg_check]
 * @param {boolean} [options.bypass_botcheck]
 * @param {boolean} [options.dm] - 私訊模式
 * @param {0 | 1} [options.mode] - 請求模式 - 0: 預設模式 - 1: 取得訊息回傳參數
 * @returns {Promise<import("../../utils/types").RPGHandlerReturn>}
 */
/**
 * @param {object} options
 * @param {DogClient} options.client - Discord Client
 * @param {Message | MockMessage} options.message - Discord Message
 * @param {boolean} [options.bypass_rpg_check]
 * @param {boolean} [options.bypass_botcheck]
 * @param {boolean} [options.dm] - 私訊模式
 * @param {0 | 1} [options.mode] - 請求模式 - 0: 預設模式 - 1: 取得訊息回傳參數
 * @returns {Promise<import("../../utils/types").RPGHandlerReturn>}
 */
async function rpg_handler({ client, message, bypass_rpg_check = false, bypass_botcheck = false, dm = false, mode = 0 }) {
    if (![0, 1].includes(mode)) throw new TypeError("args 'mode' must be 0(default) or 1(get message response args)");

    if (!bypass_botcheck && message.author?.bot) return null;
    if (!message.author) return null;

    const guildID = message.guild?.id ?? null;

    if (!dm && !bypass_rpg_check) {
        if (!guildID) return null;

        const data = await loadData(guildID);
        if (!data["rpg"]) return null;
    };

    let content = message.content?.toLowerCase().trim();
    if (!content) return null;

    const allowedPrefix = (
        await startsWith_prefixes(guildID, content)
        || (
            dm
            && content.startsWith(default_prefix)
            && default_prefix
        )
    );
    if (!allowedPrefix) return null;

    content = content.replace(allowedPrefix, "").trim();
    let [command, ...args] = content.split(" ");

    // 指令名稱必須只有英文字母
    if (!/^[A-Za-z]+$/.test(command)) return null;

    args = args
        .map(arg => arg.trim())     // 移除所有元素的空白字元
        .filter(arg => arg !== ""); // 移除所有空白的元素 ""

    command = command.toLowerCase().trim();
    command = command in redirect_data
        ? redirect_data[command]
        : command;

    if (command.length === 0 || content === allowedPrefix) return null;

    const userid = message.author.id;
    let rpg_data = await load_rpg_data(userid);

    const [wrongJobEmbed, row] = await wrong_job_embed(rpg_data, command, userid, null, client);
    if (wrongJobEmbed) {
        if (mode === 1) return { embeds: [wrongJobEmbed], components: row ? [row] : [] };

        return await message.reply({ embeds: [wrongJobEmbed], components: row ? [row] : [] });
    };

    const cmd_data = rpg_commands[command];

    if (!cmd_data) {
        const commands = Object.keys(rpg_commands);
        const emoji_cross = await get_emoji("crosS", client);

        const firstChar = command.charAt(0);
        const similarCommands = [... new Set( // 完成下述操作後 去重
            commands
                .filter((cmd) => {
                    return (
                        cmd.startsWith(firstChar) // 以 firstChar 開頭的指令
                    );
                })
                .map((cmd) => {
                    const will_redirect = cmd in redirect_data;

                    if (will_redirect) { // 如果目前的指令會導向到新的指令
                        return redirect_data[cmd]; // 則改成新的指令
                        // 可能導致重複指令，則故此去重
                    };

                    return cmd;
                }),
        )];

        if (similarCommands.length === 0) return null;

        const embed = new EmbedBuilder()
            .setColor(embed_error_color)
            .setTitle(`${emoji_cross} | 是不是打錯指令了？我找到了你可能想要的指令`)
            .setEmbedFooter(userid);

        const baseCustomIDLength = `choose_command|${userid}|`.length;
        const customIDMaxLength = 100;

        const buttons = similarCommands
            .filter(cmd => {
                const argumentsLength = args.join("|").length;
                const commandLength = `${cmd}|`.length;
                return baseCustomIDLength + argumentsLength + commandLength <= customIDMaxLength;
            })
            .map(cmd => {
                const argsStr = args.length
                    ? `|${args.join("|")}`
                    : "";

                return new ButtonBuilder()
                    .setCustomId(`choose_command|${userid}|${cmd}${argsStr}`)
                    .setLabel(cmd)
                    .setStyle(ButtonStyle.Primary);
            });

        // 將按鈕分成每組最多5個
        /** @type {ActionRowBuilder<ButtonBuilder>[]} */
        const rows = [];
        for (let i = 0; i < buttons.length; i += 5) {
            const row =
                /** @type {ActionRowBuilder<ButtonBuilder>} */
                (new ActionRowBuilder()
                    .addComponents(buttons.slice(i, i + 5)));

            rows.push(row);
        };

        if (rows.length > 5) rows.length = 5;

        if (mode === 1) return { embeds: [embed], components: rows };
        return await message.reply({ embeds: [embed], components: rows });
    };

    const execute = cmd_data[1];
    const action = cmd_data[0];

    if (rpg_data.autoeat && rpg_work.includes(command) && rpg_data.hunger <= 0) {
        const [
            eatOrder,
            inventory,
        ] = await Promise.all([
            getAutoEatOrder(userid),
            load_inventory(userid),
        ]);

        /**
         * @param {import("../../utils/db/tables").RPGInventory} inventory
         * @returns {import("../../utils/rpg.ts").FoodKey | undefined}
         */
        const get_food = (inventory) => foods
            .filter(food => inventory.has(food) && food_data[food] < max_hunger && eatOrder.includes(food))
            .sort((a, b) => eatOrder.indexOf(a) - eatOrder.indexOf(b))[0];

        const found_food = get_food(inventory);

        if (found_food) {
            // 嘗試自動吃掉一個食物
            const eatPromise = /** @type {Promise<{ embeds: EmbedBuilder[] }>} */
                (rpg_commands.eat[1]({
                    client,
                    message,
                    rpg_data,
                    args: [found_food, "all"],
                    mode: 1,
                }));

            const res = await withTimeout(eatPromise, 3500, true);

            if (res.embeds && res.embeds.length > 1) {
                res.embeds.length = 1;
            };

            if (mode === 1) return res;
            await message.reply(res);
        };

        rpg_data = await load_rpg_data(userid);

        if (rpg_data.hunger <= 0) {
            const fedResult = await try_get_fed_by_partner({
                client,
                userid,
            });

            if (fedResult) {
                const res = await rpg_handler({ client, message, bypass_rpg_check: true, bypass_botcheck, dm, mode: 1 })
                const embeds = [...fedResult.embeds, ...(res.embeds || [])];
                const options = { embeds };
                if (mode === 1) return options;
                return await message.reply(options);
            };

            const emoji_cross = await get_emoji("crosS", client);

            const embed = new EmbedBuilder()
                .setTitle(`${emoji_cross} | 你的體力不足了！`)
                .setColor(embed_error_color)
                .setEmbedFooter(userid);

            if (!found_food) embed.setDescription("你已經餓到沒有食物可以吃了！請先補充食物！");

            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };
    };

    // 檢查上次執行時間是否為今天
    const cooldowns = await get_cooldowns(userid);
    for (const [cmd, lastRunDate] of Object.entries(cooldowns)) {
        const today = new Date();

        // 檢查是否為同一天 (比較年、月、日)
        if (
            lastRunDate.getFullYear() !== today.getFullYear() ||
            lastRunDate.getMonth() !== today.getMonth() ||
            lastRunDate.getDate() !== today.getDate()
        ) {
            // 如果不是同一天，重置計數
            await set_count(userid, cmd, 0);
        };
    };

    if (isRPGCooldownKey(command)) {
        const current_count = await get_count(command, userid) ?? 0;

        const cooldown_seconds_raw = safeCalculate(rpg_cooldown[command].replace("{c}", String(current_count)));
        const cooldown_seconds = typeof cooldown_seconds_raw === "number" && Number.isFinite(cooldown_seconds_raw) && cooldown_seconds_raw > 0
            ? cooldown_seconds_raw
            : 0;

        // 原子佔用冷卻：平行請求只有一個能成功，其餘視為冷卻中
        if (!(await try_claim_cooldown(userid, command, cooldown_seconds))) {
            const { remaining_time } = await is_cooldown_finished(command, userid);
            if (mode === 1) return { embeds: [await get_cooldown_embed(remaining_time, action, current_count, null, client)] };
            return await message.reply({ embeds: [await get_cooldown_embed(remaining_time, action, current_count, null, client)] });
        };

        await Promise.all([
            increment_count(userid, command), // 增加計數
            rpg_data.subtract_hunger(1),      // 扣除一點體力值
        ]);
    };

    const { failed, item, amount } = get_random_result(command);
    if (failed && rpg_work.includes(command)) {
        if (item) {
            if (mode === 1) return { embeds: [await get_failed_embed(item, rpg_data, null, client)] };
            await message.reply({ embeds: [await get_failed_embed(item, rpg_data, null, client)] });
        };

        return;
    };

    const need_arg_func = rpg_commands[command][2];
    const need_arg = need_arg_func
        ? (
            typeof need_arg_func === "function"
                ? await need_arg_func(client, userid)
                : need_arg_func
        )
        : false;

    if (need_arg && !args.length) {
        const { get_help_command } = await import(new URL("./interactions.js", import.meta.url).href);
        const embed = await get_help_command("rpg", command, guildID, null, client);

        if (embed) {
            if (mode === 1) return { embeds: [embed] };
            return await message.reply({ embeds: [embed] });
        };
        return;
    };

    /** @type {import("../../utils/types").RPGCmdArgument} */
    const execute_args = { client, message, rpg_data, args, mode };
    if (!failed) {
        execute_args["random_item"] = { item, amount };
    };

    const result = await execute(execute_args);
    if (mode === 1) return result;
};

/**
 * Get a random gain of a rpg work
 *
 * @param {keyof typeof probabilities} category - work command or ID
 * @returns {import("../../utils/types").RandomResult}
 */
function get_random_result(category) {
    const datas = probabilities[category];

    /** @type {import("../../utils/types").RandomResult} */
    const empty_template = {
        failed: true,
        item: "",
        amount: 0,
    };

    if (!datas) return empty_template;
    const items = /** @type {(keyof import("../../utils/types").ValueOf<typeof probabilities>)[]} */ (/** @type {unknown} */ (Object.keys(datas)));
    if (!items.length) throw new Error(`no probabilities data of category ${category} found`)

    let totalWeight = 0;
    const cumulativeWeights = [];

    /** @type {typeof items} */
    const validItems = [];
    for (const item of items) {
        const data = datas[item];
        if (!data) continue;
        const weight = data[0];

        totalWeight += weight;
        cumulativeWeights.push(totalWeight);
        validItems.push(item);
    };
    if (!validItems) return empty_template;

    // Choose item randomly
    const rand = Math.random() * totalWeight;

    /** @type {typeof items[number] | null} */
    let selectedItem = null;
    for (let i = 0; i < cumulativeWeights.length; i++) {
        if (rand < cumulativeWeights[i]) {
            selectedItem = validItems[i];
            break;
        };
    };

    if (!selectedItem) {
        selectedItem = validItems[Math.floor(Math.random() * validItems.length)];
    };

    if (!selectedItem) return empty_template;
    const selectedItemData = datas[selectedItem];
    if (!selectedItemData) return empty_template;

    const [_, minAmount, maxAmount] = selectedItemData;
    const amount = randint(minAmount, maxAmount);

    if (isFailedItem(selectedItem)) return { failed: true, item: selectedItem, amount };
    return { failed: false, item: selectedItem, amount };
};

const event_name = Events.MessageCreate;

export { event_name as name };

/**
 *
 * @param {DogClient} client
 * @param {Message} message
 * @returns {Promise<Message | void>}
 */
export async function execute(client, message) {
    if (message.author.bot) return;

    const userId = message.author.id;
    const guildID = message.guild?.id ?? null;

    /** @type {string[]} */
    let inpref = guildID ? [] : [default_prefix];

    if (guildID) {
        let data;

        [data, inpref] = await Promise.all([
            loadData(guildID),
            InPrefix(guildID, message.content.trim()),
        ]);

        if (!data["rpg"] || !inpref?.length) return;
    };

    const running_entry = [...client.lock.rpg_handler].find((entry) => entry.startsWith(`${userId}|`));

    if (running_entry) {
        const emoji_cross = await get_emoji("crosS", client);

        const running_cmd = running_entry
            ? running_entry.slice(userId.length + 1)
            : null;

        const embed = new EmbedBuilder()
            .setColor(embed_error_color)
            .setTitle(`${emoji_cross} | 你已經在執行 ${running_cmd ?? "其他"} 指令了`);

        return await message.reply({ embeds: [embed] });
    };

    let handler_key = null;

    try {
        const command = message.content.split(" ")[0].toLowerCase();

        let cmdName = command;

        for (const pref of inpref) {
            cmdName = cmdName.replace(pref, "");
        };

        if (rpg_commands[cmdName]) {
            handler_key = `${userId}|${cmdName}`;
            client.lock.rpg_handler.add(handler_key);
        };

        // 超時機制
        const TIMEOUT = 30000; // 30 秒超時
        const timeoutPromise = new Promise((_, reject) => {
            setTimeout(() => reject(new Error("指令執行超時")), TIMEOUT);
        });

        await Promise.race([
            rpg_handler({ client, message, dm: !guildID }),
            timeoutPromise,
        ]);
    } catch (error) {
        if (!(error instanceof Error)) return;
        const errorStack = inspect(error, { depth: null });

        const jump_url = get_message_jump_url(message);
        const error_message = error instanceof Error && error.message === "指令執行超時"
            ? `RPG 指令執行超時: ${handler_key ?? "unknown"}`
            : `處理rpg遊戲訊息時發生錯誤: ${errorStack}`;

        logger.error(error_message, jump_url ? { jump_url } : undefined);

        const loophole_embeds = await get_loophole_embed(error, null, client);
        await message.reply({ embeds: loophole_embeds });
    } finally {
        if (handler_key) {
            client.lock.rpg_handler.delete(handler_key);
        };
    };
};

export {
    rpg_cooldown,
    rpg_work,
    rpg_commands,
    redirect_data,
    redirect_data_reverse,
    rpg_actions,
    redirect,
    rpg_handler,
    get_number_of_items,
    find_redirect_targets_from_id,
    MockMessage,
};