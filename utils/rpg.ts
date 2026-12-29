import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    Message,
    ApplicationEmoji,
    Locale,
    BaseInteraction,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    StringSelectMenuOptionBuilder,
    User,
    Guild,
    type SendableChannels,
} from "discord.js";

import type {
    JobNames,
    RPGHandlerRespondArgs,
    RPGHandlerReturn,
    ValidGuideCategory,
} from "./types.d.ts";
import {
    loadData,
    get_probability_of_id,
} from "./file.js";
import {
    wait_for_client,
} from "./wait_for_client.js";
import {
    get_logger,
} from "./logger.js";
import {
    convertToSecondTimestamp,
    DateNowSecond,
} from "./timestamp.js";
import {
    embed_default_color,
    embed_error_color,
    embed_fell_color,
    reserved_prefixes,
    setJobDelay,
    jobs,
    workCmdJobs,
    fightjobs,
    failed,
    type ProbKey,
    max_hunger,
    get_upgrade_xp_amount,
} from "./config.ts";
import {
    get_lang_data,
} from "./language.js";
import {
    importModules,
} from "./customs/custom_import.js";
import {
    get_cooldowns,
    get_count,
    getAutoEatOrder,
    load_cooldown,
    load_feed_settings,
    load_inventory,
    load_rpg_data,
    load_user_counts,
    load_user_privacy,
    type Intimacy,
} from "./db/rpg.ts";
import {
    item_exists,
    MockMessage,
    rpg_actions,
    rpg_cooldown,
    rpg_handler,
} from "../cogs/rpg/msg_handler.js";
import {
    getPartnerIds,
    help_data,
} from "../cogs/rpg/interactions.js";
import {
    safeCalculate,
} from "./math.ts";
import {
    categorize_backpack,
} from "./rpg/categorize.ts";
import {
    get_user,
} from "./discord.ts";
import {
    RPGData,
    RPGInventory,
} from "./db/tables.ts";
import {
    type DogClient,
    type CookSession,
} from "./customs/client.js";
import EmbedBuilder from "./customs/embedBuilder.js";

const logger = get_logger();

const mine_gets = [
    "coal",
    "diamond_ore",
    "emerald_ore",
    "gold_ore",
    "iron_ore",
    "ruby_ore",
    "sapphire_ore",
    "stone",
] as const;

const ingots = [
    "diamond",
    "emerald",
    "gold",
    "iron",
    "ruby",
    "sapphire",
    "steel",
] as const;

const logs = [
    "acacia_wood",
    "birch_wood",
    "crimson_wood",
    "dark_oak_wood",
    "god_wood",
    "ha_wood",
    "jungle_wood",
    "oak_wood",
    "spruce_wood",
    "warped_wood",
] as const;

const planks = [
    "acacia_planks",
    "birch_planks",
    "crimson_planks",
    "dark_oak_planks",
    "god_planks",
    "ha_planks",
    "jungle_planks",
    "oak_planks",
    "spruce_planks",
    "warped_planks",
] as const;

const wood_productions = [
    "stick"
] as const;

const staticRecipes = {
    iron_armor: {
        input: [
            { item: "iron", amount: 28 }
        ],
        output: "iron_armor",
        amount: 1
    },
    iron_axe: {
        input: [
            { item: "stick", amount: 2 },
            { item: "iron", amount: 3 }
        ],
        output: "iron_axe",
        amount: 1
    },
    iron_hoe: {
        input: [
            { item: "stick", amount: 2 },
            { item: "iron", amount: 1 }
        ],
        output: "iron_hoe",
        amount: 1
    },
    iron_short_knife: {
        input: [
            { item: "stick", amount: 1 },
            { item: "iron", amount: 1 }
        ],
        output: "iron_short_knife",
        amount: 1
    },
    iron_sword: {
        input: [
            { item: "stick", amount: 1 },
            { item: "iron", amount: 3 }
        ],
        output: "iron_sword",
        amount: 1
    },
    stick: {
        input: [
            { item: "#planks", amount: 2 }
        ],
        output: "stick",
        amount: 1
    },
    stone_axe: {
        input: [
            { item: "stick", amount: 2 },
            { item: "stone", amount: 3 }
        ],
        output: "stone_axe",
        amount: 1
    },
    stone_short_knife: {
        input: [
            { item: "stick", amount: 1 },
            { item: "stone", amount: 1 }
        ],
        output: "stone_short_knife",
        amount: 1
    },
    stone_sword: {
        input: [
            { item: "stick", amount: 1 },
            { item: "stone", amount: 3 }
        ],
        output: "stone_sword",
        amount: 1
    },
    wooden_hoe: {
        input: [
            { item: "stick", amount: 2 },
            { item: "#planks", amount: 1 }
        ],
        output: "wooden_hoe",
        amount: 1
    },
    god_stick: {
        input: [
            { item: "gold", amount: 1 },
            { item: "stick", amount: 1 }
        ],
        output: "god_stick",
        amount: 1
    },
    bread_dough: {
        input: [
            { item: "bread", amount: 1 }
        ],
        output: "bread_dough",
        amount: 2
    },
    hugo_burger: {
        input: [
            { item: "bread_dough", amount: 2 },
            { item: "hugo", amount: 1 }
        ],
        output: "hugo_burger",
        amount: 1
    },
} as const;

const foods_crops = [
    "apple",
    "bread",
    "bread_dough",
    "raw_potato",
    "tomato",
    "tomato_egg",
    "carrot_egg",
    "carrot",
    "corn",
    "cooked_corn",
    "potato",
    "wheat",
    "hugo_burger",
] as const;

const foods_meat = [
    "anglerfish",
    "beef",
    "catfish",
    "chicken",
    "clownfish",
    "cod",
    "crab",
    "duck",
    "eel",
    "goldfish",
    "jellyfish",
    "koi",
    "lobster",
    "mutton",
    "octopus",
    "pork",
    "pufferfish",
    "raw_beef",
    "raw_chicken",
    "raw_duck",
    "raw_mutton",
    "raw_pork",
    "raw_shrimp",
    "raw_anglerfish",
    "raw_catfish",
    "raw_clownfish",
    "raw_cod",
    "raw_crab",
    "raw_duck",
    "raw_eel",
    "raw_goldfish",
    "raw_jellyfish",
    "raw_koi",
    "raw_lobster",
    "raw_mutton",
    "raw_pufferfish",
    "raw_octopus",
    "raw_salmon",
    "raw_squid",
    "raw_swordfish",
    "raw_tropical_fish",
    "raw_tuna",
    "raw_whale",
    "salmon",
    "shrimp",
    "squid",
    "swordfish",
    "tropical_fish",
    "tuna",
    "whale",
    "raw_hugo",
    "hugo",
] as const;

const animals = [
    "a_chicken",
    "a_duck",
    "a_sheep",
    "a_hugo",
    "a_dog",
    "cow",
    "pig",
] as const;

const brew = [
    "cough_potion",
    "dizzy_potion",
    "eye_potion",
    "floating_potion",
    "gold_potion",
    "ha_potion",
    "hair_growth_potion",
    "invisibility_potion",
    "jump_potion",
    "lucky_potion",
    "mystery_potion",
    "nausea_potion",
    "poison_potion",
    "regen_potion",
    "revive_potion",
    "unlucky_potion",
] as const;

const fish = [
    "raw_anglerfish",
    "raw_catfish",
    "raw_clownfish",
    "raw_cod",
    "raw_crab",
    "raw_eel",
    "raw_goldfish",
    "raw_jellyfish",
    "raw_koi",
    "raw_lobster",
    "raw_octopus",
    "raw_pufferfish",
    "raw_salmon",
    "raw_shrimp",
    "raw_squid",
    "raw_swordfish",
    "raw_tropical_fish",
    "raw_tuna",
    "raw_whale",
] as const;

const weapons_armor = [
    "iron_armor",
    "iron_axe",
    "iron_hoe",
    "iron_short_knife",
    "iron_sword",
    "stone_axe",
    "stone_short_knife",
    "stone_sword",
    "wooden_hoe",
] as const;

// 動態生成木材到木板的合成配方，比例 1:4
const plankRecipes = {} as Record<PlankKey, Recipe>;

for (const logKey of logs) {
    const plankKey = logKey.replace("_wood", "_planks") as PlankKey;
    plankRecipes[plankKey] = {
        input: [{ item: logKey, amount: 1 }],
        output: plankKey,
        amount: 4,
    };
};

const recipes = {
    ...staticRecipes,
    ...plankRecipes,
} as const satisfies Record<RecipeKey, Recipe>;

const smeltable_recipe: { input: { item: ItemKey, amount: number }, output: ItemKey, amount: number }[] = [
    {
        input: {
            item: "iron_ore",
            amount: 2
        },
        output: "iron",
        amount: 1
    },
    {
        input: {
            item: "iron",
            amount: 3
        },
        output: "steel",
        amount: 1
    },
    {
        input: {
            item: "diamond_ore",
            amount: 1
        },
        output: "diamond",
        amount: 1
    },
    {
        input: {
            item: "gold_ore",
            amount: 5
        },
        output: "gold",
        amount: 1
    },
];

const tags = {
    "planks": planks,
} as const;

const shop_lowest_price: Record<ItemKey, number> = {
    // ==============材料==============
    egg: 50,
    // ==============作物==============
    wheat: 65,
    raw_potato: 85,
    carrot: 85,
    apple: 100,
    tomato: 100,
    corn: 120,
    cooked_corn: 150,
    // ==============魚獲==============
    raw_anglerfish: 95,
    raw_catfish: 95,
    raw_clownfish: 95,
    raw_cod: 95,
    raw_crab: 95,
    raw_eel: 95,
    raw_goldfish: 95,
    raw_jellyfish: 95,
    raw_koi: 95,
    raw_lobster: 95,
    raw_octopus: 95,
    raw_pufferfish: 95,
    raw_squid: 95,
    raw_swordfish: 95,
    raw_tropical_fish: 95,
    raw_whale: 95,
    raw_shrimp: 85,
    raw_salmon: 105,
    raw_tuna: 105,
    raw_shark: 130,
    raw_hugo: 140,
    // ==============肉品==============
    raw_duck: 100,
    raw_chicken: 100,
    raw_pork: 100,
    raw_beef: 115,
    raw_mutton: 115,
    // ==============食物==============
    bread: 125,
    bread_dough: 62,
    potato: 130,
    shrimp: 150,
    salmon: 105,
    tuna: 105,
    pork: 135,
    beef: 175,
    tomato_egg: 175,
    carrot_egg: 175,
    duck: 150,
    chicken: 150,
    mutton: 150,
    anglerfish: 135,
    catfish: 135,
    clownfish: 135,
    cod: 135,
    crab: 135,
    eel: 135,
    goldfish: 135,
    jellyfish: 135,
    koi: 135,
    lobster: 135,
    octopus: 135,
    pufferfish: 135,
    squid: 135,
    swordfish: 135,
    tropical_fish: 135,
    whale: 135,
    shark: 140,
    hugo: 150,
    hugo_burger: 275,
    // ==============礦物==============
    coal: 50,
    iron_ore: 50,
    diamond_ore: 150,
    stone: 50,
    emerald_ore: 270,
    gold_ore: 200,
    ruby_ore: 230,
    sapphire_ore: 230,
    // ==============熔煉物==============
    diamond: 750,
    emerald: 50,
    gold: 500,
    iron: 250,
    ruby: 50,
    sapphire: 50,
    steel: 650,
    // ==============藥水==============
    cough_potion: 55,
    dizzy_potion: 55,
    eye_potion: 55,
    floating_potion: 55,
    gold_potion: 55,
    ha_potion: 55,
    hair_growth_potion: 55,
    invisibility_potion: 55,
    jump_potion: 55,
    lucky_potion: 55,
    mystery_potion: 55,
    nausea_potion: 55,
    poison_potion: 55,
    regen_potion: 100,
    revive_potion: 55,
    unlucky_potion: 55,
    // ==============木頭==============
    acacia_planks: 14,
    acacia_wood: 55,
    birch_planks: 14,
    birch_wood: 55,
    crimson_planks: 14,
    crimson_wood: 55,
    dark_oak_planks: 14,
    dark_oak_wood: 55,
    god_planks: 55,
    god_wood: 250,
    ha_planks: 55,
    ha_wood: 45,
    jungle_planks: 14,
    jungle_wood: 55,
    oak_planks: 14,
    oak_wood: 55,
    spruce_planks: 14,
    spruce_wood: 55,
    stick: 55,
    warped_planks: 14,
    warped_wood: 55,
    // ==============合成品==============
    god_stick: 500,
    stone_sword: 150,
    stone_axe: 300,
    stone_short_knife: 250,
    iron_sword: 600,
    iron_axe: 650,
    iron_short_knife: 350,
    iron_armor: 1200,
    wooden_hoe: 25,
    iron_hoe: 50,
    // =============其他===============
    dogdog: 1000,
    // ============================
};

const sell_data = (Object.keys(shop_lowest_price) as (keyof typeof shop_lowest_price)[]).reduce(function (result, key) {
    result[key] = parseFloat((shop_lowest_price[key] * 0.9).toFixed(1));
    return result;
},
    {} as Record<keyof typeof shop_lowest_price, number>,
);

const food_data = {
    hugo_burger: 4,
    anglerfish: 4,
    beef: 4,
    eel: 4,
    octopus: 4,
    pork: 4,
    whale: 4,
    tomato_egg: 3,
    carrot_egg: 3,
    catfish: 3,
    chicken: 3,
    clownfish: 3,
    duck: 3,
    goldfish: 3,
    jellyfish: 3,
    koi: 3,
    mutton: 3,
    salmon: 3,
    shrimp: 3,
    squid: 3,
    swordfish: 3,
    tuna: 3,
    cooked_corn: 2,
    potato: 2,
    cod: 2,
    crab: 2,
    lobster: 2,
    pufferfish: 2,
    tropical_fish: 2,
    bread: 2,
    hugo: 2,
    apple: 1,
    wheat: 1,
    raw_potato: 1,
    tomato: 1,
    carrot: 1,
    corn: 1,
    bread_dough: 1,
    raw_beef: 1,
    raw_chicken: 1,
    raw_duck: 1,
    raw_mutton: 1,
    raw_pork: 1,
    raw_shrimp: 1,
    raw_anglerfish: 1,
    raw_catfish: 1,
    raw_clownfish: 1,
    raw_cod: 1,
    raw_crab: 1,
    raw_eel: 1,
    raw_goldfish: 1,
    raw_jellyfish: 1,
    raw_koi: 1,
    raw_lobster: 1,
    raw_pufferfish: 1,
    raw_octopus: 1,
    raw_salmon: 1,
    raw_squid: 1,
    raw_swordfish: 1,
    raw_tropical_fish: 1,
    raw_tuna: 1,
    raw_whale: 1,
    raw_hugo: 1,
    egg: 1,
} as const;

const foods = [...foods_crops, ...foods_meat]
    .filter(e => e in food_data)
    .sort((a, b) => food_data[a as FoodKey] - food_data[b as FoodKey]); // 透過food_data排序foods, 從低到高

const bake: Partial<Record<FoodKey, FoodKey>> = {
    raw_beef: "beef",
    raw_chicken: "chicken",
    raw_duck: "duck",
    raw_mutton: "mutton",
    raw_pork: "pork",
    raw_potato: "potato",
    raw_salmon: "salmon",
    raw_shrimp: "shrimp",
    raw_tuna: "tuna",
    corn: "cooked_corn",
    wheat: "bread",
};

for (const raw_food of foods_meat.filter(e => e.startsWith("raw_"))) {
    if (raw_food in bake) continue;

    const food = raw_food.replace("raw_", "") as FoodKey;
    bake[raw_food as FoodKey] = food;
};

const cook: (CookSession["recipe"])[] = [
    { // tomato_egg
        input: [
            { name: "tomato", amount: 1 },
            { name: "egg", amount: 1 },
        ],
        output: "tomato_egg",
        amount: 1,
    },
    { // carrot_egg
        input: [
            { name: "carrot", amount: 1 },
            { name: "egg", amount: 1 },
        ],
        output: "carrot_egg",
        amount: 1,
    },
];

const name = {
    // ==============礦物==============
    coal: "煤炭",
    diamond_ore: "鑽石礦",
    emerald_ore: "綠寶石礦",
    gold_ore: "金礦",
    iron_ore: "鐵礦",
    ruby_ore: "紅寶石礦",
    sapphire_ore: "藍寶石礦",
    stone: "石頭",
    // ==============熔煉物==============
    diamond: "鑽石",
    emerald: "綠寶石",
    gold: "黃金",
    iron: "鐵",
    ruby: "紅寶石",
    sapphire: "藍寶石",
    steel: "鋼鐵",
    // ==============木材==============
    acacia_planks: "金合歡木板",
    acacia_wood: "金合歡木",
    birch_planks: "白樺木板",
    birch_wood: "白樺木",
    crimson_planks: "緋紅木板",
    crimson_wood: "緋紅木",
    dark_oak_planks: "深色橡木板",
    dark_oak_wood: "深色橡木",
    god_planks: "神木板",
    god_wood: "神木",
    ha_planks: "哈木板",
    ha_wood: "哈木",
    jungle_planks: "叢林木板",
    jungle_wood: "叢林木",
    oak_planks: "橡木板",
    oak_wood: "橡木",
    spruce_planks: "雲杉木板",
    spruce_wood: "雲杉木",
    warped_planks: "凋零木板",
    warped_wood: "凋零木",

    stick: "木棒",
    god_stick: "神木棒",
    // ==============材料==============
    egg: "雞蛋",
    // ==============食物==============
    apple: "蘋果",
    beef: "烤牛肉",
    bread: "麵包",
    bread_dough: "麵包胚",
    chicken: "烤雞肉",
    duck: "烤鴨肉",
    mutton: "烤羊肉",
    pork: "烤豬肉",
    potato: "烤馬鈴薯",
    tomato: "番茄",
    tomato_egg: "番茄炒蛋",
    carrot_egg: "胡蘿蔔炒蛋",
    carrot: "紅蘿蔔",
    corn: "玉米",
    cooked_corn: "烤玉米",
    raw_beef: "生牛肉",
    raw_chicken: "生雞肉",
    raw_duck: "生鴨肉",
    raw_mutton: "生羊肉",
    raw_pork: "生豬肉",
    raw_potato: "馬鈴薯",
    raw_hugo: "生哈狗",
    hugo: "烤哈狗",
    hugo_burger: "哈狗堡",
    wheat: "小麥",
    // ==============動物==============
    a_chicken: "雞",
    a_duck: "鴨",
    a_sheep: "羊",
    a_hugo: "哈狗",
    a_dog: "狗狗機器犬",
    cow: "牛",
    pig: "豬",
    // ==============藥水==============
    cough_potion: "咳嗽藥水",
    dizzy_potion: "眩暈藥水",
    eye_potion: "眼藥水",
    floating_potion: "漂浮藥水",
    gold_potion: "黃金藥水",
    ha_potion: "哈藥水",
    hair_growth_potion: "增髮藥水",
    invisibility_potion: "隱形藥水",
    jump_potion: "跳躍藥水",
    lucky_potion: "幸運藥水",
    mystery_potion: "神秘藥水",
    nausea_potion: "噁心藥水",
    poison_potion: "中毒藥水",
    regen_potion: "回復藥水",
    revive_potion: "復活藥水",
    unlucky_potion: "倒楣藥水",
    // ==============魚類==============
    anglerfish: "烤燈籠魚",
    catfish: "烤鯰魚",
    clownfish: "烤小丑魚",
    cod: "烤鱈魚",
    crab: "烤螃蟹",
    eel: "烤鰻魚",
    goldfish: "烤金魚",
    jellyfish: "烤水母",
    koi: "烤錦鯉",
    lobster: "烤龍蝦",
    octopus: "烤章魚",
    pufferfish: "烤河豚",
    salmon: "烤鮭魚",
    shrimp: "烤蝦",
    squid: "烤魷魚",
    swordfish: "烤劍魚",
    tropical_fish: "烤熱帶魚",
    tuna: "烤鮪魚",
    whale: "烤鯨魚",
    shark: "烤鯊魚",
    raw_anglerfish: "生燈籠魚",
    raw_catfish: "生鯰魚",
    raw_clownfish: "生小丑魚",
    raw_cod: "生鱈魚",
    raw_crab: "生螃蟹",
    raw_eel: "生鰻魚",
    raw_goldfish: "生金魚",
    raw_jellyfish: "生水母",
    raw_koi: "生錦鯉",
    raw_lobster: "生龍蝦",
    raw_octopus: "生章魚",
    raw_pufferfish: "生河豚",
    raw_salmon: "生鮭魚",
    raw_shrimp: "生蝦",
    raw_squid: "生魷魚",
    raw_swordfish: "生劍魚",
    raw_tropical_fish: "生熱帶魚",
    raw_tuna: "生鮪魚",
    raw_whale: "生鯨魚",
    raw_shark: "生鯊魚",
    // ==============武器 & 防具==============
    iron_armor: "鐵製盔甲",
    iron_axe: "鐵斧",
    iron_hoe: "鐵鋤",
    iron_short_knife: "鐵短刀",
    iron_sword: "鐵劍",
    stone_axe: "石斧",
    stone_short_knife: "石短刀",
    stone_sword: "石劍",
    wooden_hoe: "木鋤",
    // ==============tags==============
    "#planks": "任意木板",
    // ==============職業==============
    fisher: "漁夫",
    pharmacist: "藥劑師",
    farmer: "農夫",
    cook: "廚師",
    miner: "礦工",
    herder: "牧農",
    blacksmith: "鐵匠",
    lumberjack: "伐木工",
    // ==============其他==============
    dogdog: "正在孵化的幼犬",
    // ==============....==============
} as const;

const name_reverse = (Object.keys(name) as NameKey[]).reduce(
    (acc, key) => {
        const value = name[key];
        acc[value] = key;
        return acc;
    },
    {} as Record<typeof name[NameKey], NameKey>
);

function check_item_data() {
    const all_items = [...new Set([
        ...mine_gets,
        ...ingots,
        ...logs,
        ...planks,
        ...foods,
        ...wood_productions,
        ...Object.keys(recipes),
        ...Object.keys(name),
    ]
        .flat()
        .filter(item => !item.startsWith("#"))
        .filter(item => !(item in jobs))
        .filter(item => !(animals as readonly string[]).includes(item))
        .filter(item_exists)
    )];

    const work_productions = [...new Set([
        ...mine_gets,
        // ...ingots,
        ...logs,
        ...foods_crops,
        ...foods_meat.filter(e => e.startsWith("raw_")),
    ]
        .flat()
        .filter(item => !(Object.values(bake) as string[]).includes(item))
        .filter(item => !(cook.map(data => data.output) as string[]).includes(item))
        .filter(item => !(item in recipes))
        .filter(item_exists)
    )];


    for (const item_id of all_items) {
        if (!(item_id in name)) {
            logger.warn(`[警告] 物品ID "${item_id}" 沒有對應的名稱`);
        };

        if (!(item_id in shop_lowest_price)) {
            logger.warn(`[警告] 物品ID "${item_id}" 沒有對應的最低上架價格 和 出售價格`);
        };

        // if (!sell_data[item_id]) {
        //     logger.warn(`[警告] 物品ID "${item_id}" 沒有對應的出售價格`);
        // };
    };

    for (const item_id of work_productions.filter(item_id => !get_probability_of_id(item_id))) {
        logger.warn(`[警告] 物品ID "${item_id}" 沒有對應的掉落機率，會導致無法獲取此物品、或是工作指令報錯`);
    };
};

/**
 * Get the item name from the item ID
 */
function get_name_of_id<T extends NameKey>(id: T): typeof name[T];
function get_name_of_id<T extends string>(id: T): T;
function get_name_of_id<T extends string, D>(
    id: T,
    default_value: D
): T extends NameKey
    ? typeof name[T] | D
    : D | (typeof name)[NameKey];
function get_name_of_id(id: string, default_value: unknown = id): unknown {
    return (name as Record<string, string>)[id] ?? default_value;
};

/**
 * Get the item ID from the item name
 */
function get_id_of_name<T extends keyof typeof name_reverse>(name: T): typeof name_reverse[T];
function get_id_of_name<T extends string>(name: T): T;
function get_id_of_name<T extends string, D>(
    name: T,
    default_value: D
): T extends keyof typeof name_reverse
    ? typeof name_reverse[T] | D
    : D | (typeof name_reverse)[keyof typeof name_reverse];
function get_id_of_name(name: string, default_value: unknown = name): unknown {
    return (name_reverse as Record<string, string>)[name] ?? default_value;
};

/**
 * Get the amount of item in the inventory of a user
 */
async function get_number_of_items(item_name: string, userid: string): Promise<number> {
    const inventory = await load_inventory(userid);

    // 如果輸入的是中文名稱，找到對應的英文key
    const item_key = get_id_of_name(item_name);

    if (!item_exists(item_key)) return 0;

    return inventory.get(item_key) ?? 0;
};

function userHaveNotEnoughItems(
    inventory: import("./db/tables").RPGInventory,
    item: ItemKey,
    amount_needed: number
): null | { item: ItemKey; amount: number; } {
    const item_amount = inventory.get(item) ?? 0;

    if (item_amount && item_amount >= amount_needed) {
        return null;
    } else {
        return {
            item: item,
            amount: amount_needed - item_amount,
        };
    };
};

async function notEnoughItemEmbed(
    item_datas: ({ item: string; amount: number; } | string)[] | ({ item: string; amount: number; } | string),
    interaction: BaseInteraction | null = null,
    client: DogClient | null = global._client
): Promise<EmbedBuilder> {
    if (!Array.isArray(item_datas)) item_datas = [item_datas];
    if (!item_datas.length) throw new Error("item_datas is empty");

    const items_str = Array.isArray(item_datas) ?
        item_datas.map(item_data => {
            if (typeof item_data === "string") return item_data;
            if (typeof item_data !== "object") {
                logger.warn(`item_data應該是物件或字串，但：\n${JSON.stringify(item_data, null, 4)}`);
                return item_data;
            };

            const length = Object.keys(item_data).length;
            if (!Object.hasOwn(item_data, "item") || !Object.hasOwn(item_data, "amount") || length !== 2) {
                logger.warn(`item_data應該只有item和amount屬性，但：\n${JSON.stringify(item_data, null, 4)}`)
            };

            return `${get_name_of_id(item_data.item)} \`x${item_data.amount}\`個`;
        }).join("、")
        : item_datas;

    const emoji_cross = await get_emoji("crosS", client);
    const embed = new EmbedBuilder()
        .setTitle(`${emoji_cross} | 你沒有那麼多的物品`)
        .setColor(embed_error_color)
        .setDescription(`你缺少了 ${items_str}`)
        .setEmbedFooter(interaction);

    return embed;
};

/*
██████╗ ██████╗  ██████╗     ███████╗██╗   ██╗███╗   ██╗ ██████╗████████╗██╗ ██████╗ ███╗   ██╗███████╗
██╔══██╗██╔══██╗██╔════╝     ██╔════╝██║   ██║████╗  ██║██╔════╝╚══██╔══╝██║██╔═══██╗████╗  ██║██╔════╝
██████╔╝██████╔╝██║  ███╗    █████╗  ██║   ██║██╔██╗ ██║██║        ██║   ██║██║   ██║██╔██╗ ██║███████╗
██╔══██╗██╔═══╝ ██║   ██║    ██╔══╝  ██║   ██║██║╚██╗██║██║        ██║   ██║██║   ██║██║╚██╗██║╚════██║
██║  ██║██║     ╚██████╔╝    ██║     ╚██████╔╝██║ ╚████║╚██████╗   ██║   ██║╚██████╔╝██║ ╚████║███████║
╚═╝  ╚═╝╚═╝      ╚═════╝     ╚═╝      ╚═════╝ ╚═╝  ╚═══╝ ╚═════╝   ╚═╝   ╚═╝ ╚═════╝ ╚═╝  ╚═══╝╚══════╝
*/

function chunkArray<T>(array: T[], chunkSize: number): T[][] {
    const chunks = [];
    for (let i = 0; i < array.length; i += chunkSize) {
        chunks.push(array.slice(i, i + chunkSize));
    };

    return chunks;
};

async function wrong_job_embed(
    rpg_data: import("./db/tables").RPGData,
    command: string,
    userId: string,
    interaction: BaseInteraction | null = null,
    client: DogClient | null = global._client
): Promise<[EmbedBuilder | null, ActionRowBuilder<ButtonBuilder> | null]> {
    const workJobShouldBe = workCmdJobs[command];

    if (workJobShouldBe?.length > 0) {
        if (rpg_data.job !== workJobShouldBe?.[0]) {
            const shouldBeJobName = workJobShouldBe?.[1]?.name;

            const emoji_cross = await get_emoji("crosS", client);
            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | 你的職業不是${shouldBeJobName}`)
                .setDescription(rpg_data.job ? `目前職業: ${get_job_name(rpg_data.job)}` : null)
                .setEmbedFooter(interaction);

            let row = null;

            if (!rpg_data.job) {
                embed.setTitle(`${emoji_cross} | 你沒有選擇職業`);

                row = new ActionRowBuilder<ButtonBuilder>()
                    .addComponents(
                        new ButtonBuilder()
                            .setCustomId(`job_menu|${userId}`)
                            .setLabel("選擇職業")
                            .setStyle(ButtonStyle.Primary),

                        new ButtonBuilder()
                            .setURL("https://discord.com/vanityurl/dotcom/steakpants/flour/flower/index11.html") // TODO: do it
                            .setLabel("了解更多")
                            .setStyle(ButtonStyle.Link),
                    );
            };

            return [embed, row];
        };
    };

    return [null, null];
};

async function get_emoji_object(name: string, client: DogClient | null = global._client): Promise<ApplicationEmoji | null> {
    if (!client) client = await wait_for_client();

    let emojis = client.application?.emojis.cache;
    let emoji = emojis?.find(e => e.name === name);

    if (!emoji) {
        emojis = await client.application?.emojis.fetch();
        emoji = emojis?.find(e => e.name === name);
    };

    return emoji || null;
};

async function get_emoji_objects(names: string[], client: DogClient | null = global._client): Promise<(ApplicationEmoji | null)[]> {
    if (!client) client = await wait_for_client();

    const emojis = await Promise.all(
        names.map(name => get_emoji_object(name, client)),
    );

    return emojis;
};

async function get_emoji(name: string, client: DogClient | null = global._client): Promise<string> {
    if (!client) client = await wait_for_client();

    const emojiObject = await get_emoji_object(name, client);

    // if (!emoji) throw new Error(`找不到名為${name}的emoji`);
    if (!emojiObject) return "";
    const emoji = `<${emojiObject.animated ? "a" : ""}:${emojiObject.name}:${emojiObject.id}>`;
    return emoji;
};

async function get_emojis<const T extends readonly string[]>(
    names: T,
    client: DogClient | null = global._client,
): Promise<{ [K in keyof T]: string }> {
    if (!client) client = await wait_for_client();

    const emojis = await Promise.all(
        names.map(name => get_emoji(name, client)),
    );

    return emojis as { [K in keyof T]: string };
};

async function get_cooldown_embed(
    remaining_time: number,
    action: string,
    count: number | string,
    interaction: BaseInteraction | null = null,
    client: DogClient | null = global._client
): Promise<EmbedBuilder> {
    const emoji_cross = await get_emoji("crosS", client);

    const timestamp = Math.floor(Date.now() / 1000) + Math.floor(remaining_time / 1000);
    const time = `<t:${timestamp}:T> (<t:${timestamp}:R>)`;

    const [verb, noun] = rpg_actions[action];

    const embed = new EmbedBuilder()
        .setColor(embed_error_color)
        .setTitle(`${emoji_cross} | 你過勞了！`)
        .setDescription(`你今天${verb}了 \`${count}\` 次${noun}，等待到 ${time} 可以繼續${verb}${noun}`)
        .setEmbedFooter(interaction);

    return embed;
};

/**
 * Get work cooldown time
 */
async function get_cooldown_time(
    command_name: RPGCooldownKeys,
    user_id: string
): Promise<number> {
    const count = await get_count(command_name, user_id) ?? 0;

    const result = safeCalculate(rpg_cooldown[command_name].replace("{c}", String(count)));
    return typeof result === "number"
        ? result
        : 0;
};

/**
 * 檢查指令是否已經冷卻完畢
 */
async function is_cooldown_finished(
    command_name: RPGCooldownKeys,
    user_id: string
): Promise<{
    is_finished: boolean;
    remaining_time: number;
    endsAtms: number;
    endsAts: number;
}> {
    if (!rpg_cooldown[command_name]) return {
        is_finished: true,
        remaining_time: 0,
        endsAtms: 0,
        endsAts: 0,
    };

    const cooldown = (await load_cooldown(user_id, command_name))?.getTime() ?? 0;
    const now = Date.now();
    const time_diff = now - cooldown;
    const cooldown_time = await get_cooldown_time(command_name, user_id) * 1000; // 轉換為毫秒

    return {
        is_finished: time_diff >= cooldown_time,
        remaining_time: cooldown_time - time_diff,
        endsAtms: cooldown + cooldown_time,
        endsAts: Math.floor((cooldown + cooldown_time) / 1000),
    };
};

async function get_failed_embed(
    failed_reason: string,
    rpg_data: import("./db/tables").RPGData,
    interaction: BaseInteraction | null = null,
    client: DogClient | null = global._client
): Promise<EmbedBuilder> {
    let color = embed_error_color;

    let title = "失敗";
    let description = failed_reason;

    if (failed_reason === "boom") {
        const emoji_bomb = await get_emoji("bomb", client);

        title = `${emoji_bomb} | 蹦!`;
        description = `你以為挖到了鑽石，但其實是一顆從二戰就埋藏在那的炸彈！`;
    } else if (failed_reason === "mouse") {
        const emoji_wood = await get_emoji("wood", client);

        color = embed_fell_color;
        title = `${emoji_wood} | 山老鼠別跑`;
        description = `你來到了森林發現有山老鼠把木材都偷走了！`;
    } else if (failed_reason === "collapse") {
        const emoji_bomb = await get_emoji("bomb", client);

        title = `${emoji_bomb} | 快逃!!`;
        description = `你努力地在暗黑的礦洞中尋找鑽石，但是別的同伴亂挖導致礦洞坍塌了！`;
    } else if (failed_reason === "storm") {
        const emoji_fisher = await get_emoji("fisher", client);

        title = `${emoji_fisher} | 搖到快吐了`;
        description = `氣象明明說今天天氣很好怎麼會有暴風雨！`;
    } else if (failed_reason === "shark") {
        const emoji_fisher = await get_emoji("fisher", client);

        title = `${emoji_fisher} | a`;
        description = `欸不是鯊魚 快跑`;
    } else if (failed_reason === "acid_rain") {
        //
    } else if (failed_reason === "escape") {
        const emoji_cow = await get_emoji("cow", client);

        title = `${emoji_cow} | 給我回來!`;
        description = `你放牧了一頭牛，結果一轉身他就不見了？！`;
    } else if (failed_reason === "epidemic") {
        const emoji_cow = await get_emoji("cow", client);

        title = `${emoji_cow} | 瘟疫在搞欸`;
        description = `很不幸的最近禽類都染上瘟疫，導致動物都死光了`;
    };

    const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(description)
        .setEmbedFooter(interaction, { text: "", rpg_data });

    return embed;
};

/**
 * Generate analyze template
 */
function generate_analyze_data(title: string, description: string): { title: string; description: string; } {
    return {
        title,
        description,
    };
};

/**
 * Analyze an error stack
 */
function error_analyze(errorStack: string): { title: string; description: string; }[] {
    const analyzes = [];

    if (errorStack.includes("is not a function")) {
        const title = "無效的函數";
        const description = "不好! 哈狗的代碼出錯了! (使用了錯誤的函數)";

        const data = generate_analyze_data(title, description);

        analyzes.push(data);
    };

    const match_read_prop = errorStack.match(/^TypeError: Cannot read properties of (\w+) \(reading ['"](\w+)['"]\)$/m);
    if (match_read_prop) {
        const object = match_read_prop[1];
        const property = match_read_prop[2];

        const title = "無效的屬性";
        const description = `${object} 沒有 ${property} 這個屬性餒 :(`;

        const data = generate_analyze_data(title, description);

        analyzes.push(data);
    };

    // Expected: expected.length <= 100
    const error_length_match = errorStack.match(/Expected: expected.length <= (\d+)/m);
    if (
        error_length_match
        && errorStack.includes("ExpectedConstraintError > s.string().lengthLessThanOrEqual()")
        && errorStack.includes("Invalid string length")
    ) {
        const length = error_length_match[1];

        const title = "糟糕! 你的輸入太長了!";
        const description = `discord限制代碼中的一些字元長度，不能超過 ${length} 字元`;

        const data = generate_analyze_data(title, description);

        analyzes.push(data);
    };

    // at async Object.execute (path/to/file.usuallyJs:Line:Column)
    // async may be missing
    for (const errorStackLine of errorStack.split("\n")) {
        const match_execute = errorStackLine.trim().match(/^at (?:async )?Object\.execute \((.+):(\d+):(\d+)\)$/);
        if (match_execute) {
            const file = match_execute[1].replace("/app/", ""); // 檔案路徑，並且移除 docker 路徑 /app/
            const line = match_execute[2]; // 行
            const column = match_execute[3]; // 列

            const title = "代碼錯誤";
            const description = `
從錯誤中看出，這是斜線指令的錯誤:
檔案: ${file}
行: ${line}
列: ${column}
`.trim();

            const data = generate_analyze_data(title, description);

            analyzes.push(data);
        };
    };

    // 如果沒有分析出來
    if (!analyzes.length) {
        const title = "未知的錯誤";
        const description = "未知的錯誤";

        const data = generate_analyze_data(title, description);

        analyzes.push(data);
    };

    return analyzes;
};

async function get_loophole_embed(text: string | Error, interaction: BaseInteraction | null = null, client: DogClient | null = global._client): Promise<EmbedBuilder[]> {
    const emoji_cross = await get_emoji("crosS", client);

    if (text instanceof Error) {
        text = text.message;
    };

    if (typeof text !== "string") {
        text = String(text);
    };

    text = text.replaceAll("```", "'''");

    // embed 描述最長：4096 字元
    if (text.length > 4000) {
        text = text.slice(0, 4000) + "...";
    };

    text = `\`\`\`\n${text}\n\`\`\``;

    const embed = new EmbedBuilder()
        .setColor(embed_error_color)
        .setTitle(`${emoji_cross} | 你戳到了一個漏洞！`)
        .setDescription(text)
        .setEmbedFooter(interaction);

    const error_analyze_embed = new EmbedBuilder()
        .setColor(embed_error_color)
        .setTitle("錯誤分析")
        .setEmbedFooter(interaction);

    const error_analyzes = error_analyze(text);
    for (const analyze of error_analyzes) {
        error_analyze_embed.addFields({
            name: analyze.title,
            value: analyze.description,
        });
    };

    return [embed, error_analyze_embed];
};

async function job_delay_embed(userId: string, interaction: BaseInteraction | null = null, client: DogClient | null = global._client): Promise<EmbedBuilder | null> {
    const { load_cooldown } = await importModules("./db/rpg.ts") as typeof import("./db/rpg");

    const job_cooldown = await load_cooldown(userId, "job");
    const setJobTime = convertToSecondTimestamp(job_cooldown?.getTime() ?? 0);
    const waitUntil = setJobTime + setJobDelay;
    const now = DateNowSecond();

    if (waitUntil > now) {
        const emoji_cross = await get_emoji("crosS", client);
        const embed = new EmbedBuilder()
            .setColor(embed_error_color)
            .setTitle(`${emoji_cross} | 轉職後一個禮拜不能更動職業!`)
            .setDescription(`還需要等待到 <t:${waitUntil}:F>`)
            .setEmbedFooter(interaction);

        return embed;
    } else {
        return null;
    };
};

/**
 * Get the row of the "choose job"
 */
async function choose_job_row(userid: string): Promise<[ActionRowBuilder<StringSelectMenuBuilder>, ActionRowBuilder<ButtonBuilder>]> {
    const selectMenu = new StringSelectMenuBuilder()
        .setCustomId(`job_choose|${userid}`)
        .setPlaceholder("選擇職業")
        .addOptions(
            ...await Promise.all(
                Object.entries(jobs).map(async ([id, data]) => {
                    const emojiObject = await get_emoji_object(data.emoji || id);

                    return {
                        label: get_name_of_id(id),
                        description: data.desc,
                        value: id,
                        emoji: emojiObject ? {
                            id: emojiObject.id,
                            name: emojiObject.name,
                            animated: emojiObject.animated || false
                        } : "❓"
                    };
                }),
            ),
        );

    const cancel_button = new ButtonBuilder()
        .setCustomId(`cancel|${userid}`)
        .setLabel("取消")
        .setStyle(ButtonStyle.Danger);

    const row1 = new ActionRowBuilder<StringSelectMenuBuilder>()
        .addComponents(selectMenu);

    const row2 = new ActionRowBuilder<ButtonBuilder>()
        .addComponents(cancel_button);

    return [row1, row2];
};

/**
 * Checks if the given amount exceeds the maximum or minimum safe integer limit.
 */
function amount_limit(amount: number): boolean {
    return amount > Number.MAX_SAFE_INTEGER || amount < Number.MIN_SAFE_INTEGER;
};

interface LsOptions {
    client: DogClient;
    message: Message | import("../cogs/rpg/msg_handler.js").MockMessage;
    userid: string;
    mode?: 0 | 1;
    PASS?: boolean;
    interaction?: BaseInteraction | null;
};

interface LsReturnObject {
    embeds?: EmbedBuilder[];          // 自定義 EmbedBuilder Array
    components?: ActionRowBuilder<ButtonBuilder>[]; // 按鈕 Array
};

interface AutoEatOptions {
    user_id: string,
    interaction?: BaseInteraction,
    client?: DogClient,
};

async function ls_function(
    options: LsOptions & { mode: 1 }
): Promise<LsReturnObject>;

async function ls_function(
    options: LsOptions & { mode?: 0 }
): Promise<import("../cogs/rpg/msg_handler.js").MockMessage | Message | null>;

async function ls_function(
    options: LsOptions & { mode: 0 | 1 }
): Promise<LsReturnObject | import("../cogs/rpg/msg_handler.js").MockMessage | Message | null>;

async function ls_function(
    options: LsOptions & { mode?: 0 | 1 }
): Promise<LsReturnObject | import("../cogs/rpg/msg_handler.js").MockMessage | Message | null> {
    const { client, message, userid, mode = 0, PASS = false, interaction = null } = options;

    if (!message.author) return mode === 0 ? null : {};

    const privacy = await load_user_privacy(userid);

    if (!privacy.includes(RPGPrivacy.Inventory) && !PASS) {
        const [guildData, emoji_bag] = await Promise.all([
            message.guild?.id ? loadData(message.guild.id) : null,
            get_emoji("bag", client),
        ]);

        const prefix = guildData?.prefix?.[0] ?? reserved_prefixes[0];

        const embed = new EmbedBuilder()
            .setTitle(`${emoji_bag} | 查看包包`)
            .setColor(embed_default_color)
            .setDescription(`為保護包包內容隱私權，戳這顆按鈕來看你的包包，隱私權設定可以透過 \`${prefix}privacy\` 指令更改`)
            .setEmbedFooter(interaction || message.author.id);

        const confirm_button = new ButtonBuilder()
            .setCustomId(`ls|${message.author.id}`)
            .setEmoji(emoji_bag)
            .setLabel("查看包包")
            .setStyle(ButtonStyle.Success);

        const row = new ActionRowBuilder<ButtonBuilder>()
            .addComponents(confirm_button);

        if (mode === 1) return { embeds: [embed], components: [row] };
        return await message.reply({ embeds: [embed], components: [row] });
    };

    const [inventory, emoji_bag] = await Promise.all([
        load_inventory(userid),
        get_emoji("bag", client),
    ]);

    const embed = new EmbedBuilder()
        .setColor(embed_default_color)
        .setTitle(`${emoji_bag} | 你的背包`)
        .setEmbedFooter(message.author.id);

    // 如果背包是空的
    if (inventory.isEmpty()) {
        embed.setTitle(`${emoji_bag} | 你的背包裡沒有東西`);
    } else {
        const fields = await categorize_backpack({
            inventory,
            client,
        });
        embed.addFields(...fields);
    };

    if (mode === 1) return { embeds: [embed] };
    return await message.reply({ embeds: [embed] });
};

export async function autoEatCommand(
    options: AutoEatOptions,
): Promise<[
    ContainerBuilder,
    ActionRowBuilder<ButtonBuilder>,
    ActionRowBuilder<ButtonBuilder>,
]> {
    const { interaction = null, client = await wait_for_client(), user_id } = options;

    const locale = interaction?.locale ?? client.get_user_locale(user_id);

    const [
        rpg_data,
        autoeat_order,
        canFeed,
        wantFeedBy,
        [emoji_food, emoji_refresh],
    ] = await Promise.all([
        load_rpg_data(user_id),
        getAutoEatOrder(user_id),
        load_feed_settings(user_id, "can_feed"),
        load_feed_settings(user_id, "want_feed_by"),
        get_emojis(["food", "refresh"], client),
    ]);

    const enabled = rpg_data.autoeat;

    const lang_order = get_lang_data(locale, "autoeat", "order");
    const lang_title = get_lang_data(locale, "autoeat", "title");
    const lang_status = get_lang_data(locale, "autoeat", "status");
    const lang_can_feed = get_lang_data(locale, "autoeat", "can_feed.label");
    const lang_want_feed_by = get_lang_data(locale, "autoeat", "want_feed_by.label");
    const lang_can_feed_choose_partner = get_lang_data(locale, "autoeat", "can_feed.choose_partner");
    const lang_want_feed_by_choose_partner = get_lang_data(locale, "autoeat", "want_feed_by.choose_partner");
    const lang_none = get_lang_data(locale, "general", "none");
    const lang_current_status = enabled
        ? get_lang_data(locale, "autoeat", "enabled")
        : get_lang_data(locale, "autoeat", "disabled");

    const lang_toggle_label = get_lang_data(locale, "autoeat", "toggle.label");
    const lang_select_foods_add = get_lang_data(locale, "autoeat", "select_foods.add");
    const lang_select_foods_remove = get_lang_data(locale, "autoeat", "select_foods.remove");
    const lang_order_label = get_lang_data(locale, "autoeat", "order.label");

    const lang_update_label = get_lang_data(locale, "autoeat", "update.label");

    const eat_order_str = autoeat_order
        .map(id => get_name_of_id(id))
        .join(", ");

    const formatUsers = (ids: string[]) =>
        ids.length ? ids.map(id => `<@${id}>`).join(", ") : lang_none;

    const container = new ContainerBuilder()
        .addTextDisplayComponents(
            new TextDisplayBuilder()
                .setContent(`## **${lang_title}**`)
        )
        .addSeparatorComponents( // small
            new SeparatorBuilder()
                .setSpacing(SeparatorSpacingSize.Small)
        )
        .addTextDisplayComponents(
            new TextDisplayBuilder()
                .setContent(`
${lang_status}: ${lang_current_status}

${lang_order}: ${eat_order_str || lang_none}

${lang_can_feed}: ${formatUsers(canFeed)}
${lang_want_feed_by}: ${formatUsers(wantFeedBy)}
`)
        );

    const row1 = new ActionRowBuilder<ButtonBuilder>()
        .addComponents( // toggle, add_select_foods, remove_select_foods, show_change_order_button
            new ButtonBuilder() // toggle
                .setCustomId(`autoeat|${user_id}|toggle`)
                .setLabel(lang_toggle_label)
                .setStyle(enabled ? ButtonStyle.Success : ButtonStyle.Secondary),

            new ButtonBuilder() // add_select_foods
                .setCustomId(`autoeat|${user_id}|add_foods`)
                .setLabel(lang_select_foods_add)
                .setEmoji(emoji_food)
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder() // remove_select_foods
                .setCustomId(`autoeat|${user_id}|remove_foods`)
                .setLabel(lang_select_foods_remove)
                .setEmoji(emoji_food)
                .setStyle(ButtonStyle.Danger),

            new ButtonBuilder() // show_change_order_button
                .setCustomId(`autoeat|${user_id}|show_change_order_button`)
                .setLabel(lang_order_label)
                .setEmoji(emoji_food)
                .setStyle(ButtonStyle.Secondary),
        );

    const row2 = new ActionRowBuilder<ButtonBuilder>()
        .addComponents( // select_can_feed
            new ButtonBuilder()
                .setCustomId(`autoeat|${user_id}|select_can_feed`)
                .setLabel(lang_can_feed_choose_partner)
                .setStyle(ButtonStyle.Secondary),

            new ButtonBuilder() // select_want_feed_by
                .setCustomId(`autoeat|${user_id}|select_want_feed_by`)
                .setLabel(lang_want_feed_by_choose_partner)
                .setStyle(ButtonStyle.Secondary),

            new ButtonBuilder() // refresh
                .setCustomId(`autoeat|${user_id}|refresh`)
                .setLabel(lang_update_label)
                .setEmoji(emoji_refresh)
                .setStyle(ButtonStyle.Secondary),
        );

    return [container, row1, row2];
};

export async function selectAutoEatFoods(
    userID: string,
    mode: "add" | "remove",
    locale: Locale | null | undefined = null,
    page: number = 0, // starts by 0
) {
    const offsetPerPage = 25;
    const lang_select_foods_title = get_lang_data(locale, "autoeat", `select_foods.${mode === "remove" ? "r_" : ""}title`);
    const lang_refresh = get_lang_data(locale, "general", "refresh");

    const [
        inventory,
        emoji_loop,
    ] = await Promise.all([
        load_inventory(userID),
        get_emoji("loop"),
    ] as const);

    const foods = inventory
        .keys()
        .toArray()
        .filter((item) => isFoodKey(item));

    const max_pages = Math.max(1, Math.ceil(foods.length / offsetPerPage));
    const safePage = Math.min(Math.max(0, page), max_pages - 1);
    const offset = Math.max(0, safePage * offsetPerPage);

    const options = foods
        .slice(offset, offset + offsetPerPage)
        .map(
            (food) =>
                new StringSelectMenuOptionBuilder()
                    .setLabel(get_name_of_id(food))
                    .setValue(food)
        );

    const prev_page = safePage - 1;
    const next_page = safePage + 1;

    const row1 = options.length
        ? new ActionRowBuilder<StringSelectMenuBuilder>()
            .addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(`autoeat|${userID}|${mode}_selected_food`)
                    .addOptions(...options)
            )
        : null;

    const row2 = new ActionRowBuilder<ButtonBuilder>()
        .addComponents(
            new ButtonBuilder()
                .setCustomId(`autoeat|${userID}|${mode}_foods|${prev_page}`)
                .setEmoji("◀")
                .setDisabled(prev_page === -1)
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId(`_`)
                .setLabel(`${safePage + 1} / ${max_pages} 頁`)
                .setDisabled(true)
                .setStyle(ButtonStyle.Secondary),

            new ButtonBuilder()
                .setCustomId(`autoeat|${userID}|${mode}_foods|${next_page}`)
                .setEmoji("▶")
                .setDisabled(next_page >= max_pages)
                .setStyle(ButtonStyle.Primary),

            new ButtonBuilder()
                .setCustomId(`autoeat|${userID}|${mode}_foods|${safePage}`)
                .setEmoji(emoji_loop)
                .setLabel(lang_refresh)
                .setStyle(ButtonStyle.Success),
        );

    return {
        content: lang_select_foods_title,
        components: [row1, row2].filter(e => e !== null),
    };
};

export async function autoEat_selectCanFeed(
    user: User,
    originalMessageId: string,
    locale: Locale | null,
    client: DogClient | null = global._client
): Promise<{
    content: string
    components?: [ActionRowBuilder<StringSelectMenuBuilder>],
}> {
    const partnerIds = await getPartnerIds(user.id);

    if (!partnerIds.length) {
        const emoji_cross = await get_emoji("crosS", client);
        return {
            content: `${emoji_cross} | 你還沒有新增任何夥伴`,
        };
    };

    const lang_choose_partner = get_lang_data(locale, "autoeat", "can_feed.choose_partner");
    const currentSettings = await load_feed_settings(user.id, "can_feed");

    const options = await Promise.all(
        partnerIds
            .slice(0, 25)
            .map(async (id) => {
                const targetUser = await get_user(id, client);

                return new StringSelectMenuOptionBuilder()
                    .setLabel(targetUser?.globalName ?? targetUser?.username ?? id)
                    .setValue(id)
                    .setDefault(currentSettings.includes(id));
            }),
    );

    const row = new ActionRowBuilder<StringSelectMenuBuilder>()
        .addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`autoeat|${user.id}|can_feed_selected|${originalMessageId}`)
                .setPlaceholder(lang_choose_partner)
                .setMinValues(0)
                .setMaxValues(options.length)
                .addOptions(...options)
        );

    return {
        content: lang_choose_partner,
        components: [row],
    };
};

export async function autoEat_selectWantFeedBy(
    user: User,
    originalMessageId: string,
    locale: Locale | null,
    client: DogClient | null = global._client
): Promise<{
    content: string
    components?: [ActionRowBuilder<StringSelectMenuBuilder>],
}> {
    const partnerIds = await getPartnerIds(user.id);

    if (!partnerIds.length) {
        const emoji_cross = await get_emoji("crosS", client);
        return {
            content: `${emoji_cross} | 你還沒有新增任何夥伴`,
        };
    };

    const lang_choose_partner = get_lang_data(locale, "autoeat", "want_feed_by.choose_partner");
    const currentSettings = await load_feed_settings(user.id, "want_feed_by");
    const options = await Promise.all(
        partnerIds
            .slice(0, 25)
            .map(async (id) => {
                const targetUser = await get_user(id, client);
                return new StringSelectMenuOptionBuilder()
                    .setLabel(targetUser?.globalName ?? targetUser?.username ?? id)
                    .setValue(id)
                    .setDefault(currentSettings.includes(id));
            }),
    );

    const row = new ActionRowBuilder<StringSelectMenuBuilder>()
        .addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`autoeat|${user.id}|want_feed_by_selected|${originalMessageId}`)
                .setPlaceholder(lang_choose_partner)
                .setMinValues(0)
                .setMaxValues(1)
                .addOptions(...options)
        );

    return {
        content: lang_choose_partner,
        components: [row],
    };
};

async function transfer_food(
    from_inventory: RPGInventory,
    to_rpgData: RPGData,
    food: FoodKey,
): Promise<boolean> {
    const amount = 1;

    if (!from_inventory.has(food)) return false;
    const food_hunger = food_data[food] * amount;
    await from_inventory.subtract_item(food, amount);
    await to_rpgData.add_hunger(food_hunger);

    return true;
};

/**
 * @warning remember to refresh all partners' inventory and RPGData of userid after running this function
 */
export async function try_get_fed_by_partner({
    client,
    userid,
}: {
    client: DogClient;
    userid: string;
}): Promise<{ embeds: EmbedBuilder[] } | null> {
    // 1. 我希望被誰餵
    const wantFeedBy = await load_feed_settings(userid, "want_feed_by");
    if (!wantFeedBy.length) return null;

    // 2. 篩出「對方也願意餵我」的候選
    const candidates: string[] = [];
    for (const partnerId of wantFeedBy) {
        const partnerCanFeed = await load_feed_settings(partnerId, "can_feed");
        if (partnerCanFeed.includes(userid)) candidates.push(partnerId);
    };
    if (!candidates.length) return null;

    const toRpgData = await load_rpg_data(userid);

    // 3. 逐一嘗試
    for (const partnerId of candidates) {
        const partner = await get_user(partnerId, client);
        if (!partner) continue;

        const [partnerInventory, partnerOrder] = await Promise.all([
            load_inventory(partnerId),
            getAutoEatOrder(partnerId),
        ]);

        // 用夥伴的 autoeat_order 決定優先餵哪個
        const food = foods
            .filter(
                (f) =>
                    partnerInventory.has(f) &&
                    food_data[f] < max_hunger &&
                    partnerOrder.includes(f),
            )
            .sort((a, b) => partnerOrder.indexOf(a) - partnerOrder.indexOf(b))[0];
        if (!food) continue;

        // 4. 轉移 1 份食物
        const ok = await transfer_food(partnerInventory, toRpgData, food);
        if (!ok) continue;

        const emoji_food = await get_emoji("food", client);
        const partnerName = partner.globalName ?? partner.username;
        const food_name = get_name_of_id(food);

        const embed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setTitle(`${emoji_food} | ${partnerName} 餵你吃了 ${food_name}`)
            .setDescription(`${partnerName} 願意餵你，你吃掉了 1 個 ${food_name}`)
            .setEmbedFooter(userid);

        return { embeds: [embed] };
    };

    return null;
};

export async function getCooldownCommandEmbed(userID: string, detail: boolean = true): Promise<EmbedBuilder> {
    const [cooldowns, counts] = await Promise.all([
        get_cooldowns(userID),
        load_user_counts(userID)
    ]);

    const filtered_lastRunTimestamp =
        Object.
            entries(cooldowns)
            .filter(([command]) => isRPGCooldownKey(command)) as [RPGCooldownKeys, Date][];

    const embed = new EmbedBuilder()
        .setColor(embed_default_color)
        .setTitle("⏲️ | 冷卻剩餘時間")
        .setEmbedFooter(userID);

    if (filtered_lastRunTimestamp.length === 0) {
        embed.setDescription(`你沒有工作過(挖礦、伐木、放牧等)，所以快快開始工作吧！`);
    } else {
        for (const [command, time] of filtered_lastRunTimestamp) {
            if (!rpg_cooldown[command]) continue;
            const time_second = Math.floor(time.getTime() / 1000);

            const { is_finished, remaining_time } = await is_cooldown_finished(command, userID);
            const field_name = command;

            const target_time = Math.floor(Date.now() / 1000 + remaining_time / 1000);
            const countdown_str = `<t:${target_time}:R>`;
            const target_time_str = `<t:${target_time}:D><t:${target_time}:T>`;

            let value = is_finished ? `冷卻完畢 (${countdown_str})` : `${countdown_str} (${target_time_str})`;
            if (detail) {
                value += `\n上次執行時間: <t:${time_second}:D><t:${Math.floor(time_second)}:T>`;
                value += `\n今天執行了 \`${counts[command]?.toLocaleString() || 0}\` 次`;
            };

            embed.addFields({ name: field_name, value: value, inline: true });
        };
    };

    return embed;
};

/**
 * Get the first prefix of a guild
 */
async function firstPrefix(guildID: string | null = null): Promise<string> {
    const guildData = guildID ? await loadData(guildID) : null;

    const prefix = guildData?.prefix?.[0] ?? reserved_prefixes[0];

    return prefix;
};

/**
 * Check whether a prefix is included in the prefixes of the guild
 */
async function InPrefix(guildID: string, prefix: string): Promise<string[]> {
    const guildData = await loadData(guildID);

    const prefixes = (guildData.prefix ?? [])
        .concat(reserved_prefixes);

    return prefixes
        .filter((p) => prefix.includes(p));
};

/**
 * Check whether a string is starts with one of the prefixes of the guild
 */
async function startsWith_prefixes(guildID: string | null, str: string): Promise<false | string> {
    const guildData = guildID ? await loadData(guildID) : null;

    const prefixes = (guildData?.prefix ?? [])
        .concat(reserved_prefixes);

    for (const p of prefixes) {
        if (str.startsWith(p)) {
            return p;
        };
    };

    return false;
};

// #region [run_rpg_command]
// mode 省略或傳 0 → 跟 rpg_handler 的 mode 0 一樣（B）
export function run_rpg_command(
    command: string,
    args?: {
        author?: User | null;
        channel?: SendableChannels | null;
        guild?: Guild | null;
        mentioned_user?: User;
    },
    options?: {
        bypass_rpg_check?: boolean;
        bypass_botcheck?: boolean;
        dm?: boolean;
        mode?: 0;
    },
    client?: DogClient | null,
): Promise<Exclude<RPGHandlerReturn, RPGHandlerRespondArgs>>;

// mode 傳 1 → 跟 rpg_handler 的 mode 1 一樣（A）
export function run_rpg_command(
    command: string,
    args?: {
        author?: User | null;
        channel?: SendableChannels | null;
        guild?: Guild | null;
        mentioned_user?: User;
    },
    options?: {
        bypass_rpg_check?: boolean;
        bypass_botcheck?: boolean;
        dm?: boolean;
        mode: 1;
    },
    client?: DogClient | null,
): Promise<RPGHandlerRespondArgs>;

// mode 是 0 | 1（變數）→ 聯合
export function run_rpg_command(
    command: string,
    args?: {
        author?: User | null;
        channel?: SendableChannels | null;
        guild?: Guild | null;
        mentioned_user?: User;
    },
    options?: {
        bypass_rpg_check?: boolean;
        bypass_botcheck?: boolean;
        dm?: boolean;
        mode?: 0 | 1;
    },
    client?: DogClient | null,
): Promise<RPGHandlerReturn>;

// 實作簽名
export async function run_rpg_command(
    command: string,
    { author, channel, guild, mentioned_user }: {
        author?: User | null,
        channel?: SendableChannels | null,
        guild?: Guild | null,
        mentioned_user?: User,
    } = {},
    { bypass_rpg_check, bypass_botcheck, dm, mode }: {
        bypass_rpg_check?: boolean,
        bypass_botcheck?: boolean,
        dm?: boolean,
        mode?: 0 | 1,
    } = {},
    client: DogClient | null = global._client,
) {
    if (!client) client = await wait_for_client();
    const prefix = await firstPrefix(guild?.id);

    command = command.replace(prefix, "");
    command = prefix + command;

    const message = new MockMessage(command, channel, author, guild, mentioned_user);
    const res = await rpg_handler({
        client,
        message,
        bypass_rpg_check,
        bypass_botcheck,
        dm,
        mode,
    });

    return res;
};

// #endregion [run_rpg_command]

/**
 * Get the translation of adventure job by its ID
 */
export const get_fightjob_name = (fj_id: string, locale: Locale | null = null): string => get_lang_data(locale, "fightjob_name", fj_id);

/**
 * Get the translation of a job by its ID
 */
export const get_job_name = (job_id: import("./types").JobNames, locale: Locale | null = null): string => get_lang_data(locale, "job_name", job_id);

export const get_intimacy_str = (intimacy: Intimacy): string => {
    const { lvl, xp } = intimacy;
    const need = get_upgrade_xp_amount(lvl);

    return `親密度: Lv.${lvl} (${xp}/${need} XP)`;
};

export const get_hunger_str = (hunger: RPGData["hunger"]) => {
    return `對方飽食度: \`${hunger}\` / \`${max_hunger}\``;
};

export const valid_job_id = (job_id: string): job_id is import("./types").JobNames => job_id in jobs;

export const valid_fightjob_id = (fightjob_id: string): fightjob_id is import("./types").FightJobNames => fightjob_id in fightjobs;

export const isFoodKey = (key: string): key is FoodKey => {
    return key in food_data;
};

export const isFailedItem = (item: ProbKey): item is (typeof failed)[number] =>
    (failed as readonly string[]).includes(item);

export const isRecipe = (input_item: ItemKey): input_item is keyof typeof recipes =>
    input_item in recipes

export function getTagKey(tag: TagKeys): TagKey
export function getTagKey(tag: string): string
export function getTagKey(tag: string | TagKeys): string | TagKey {
    return tag.replaceAll("#", "");
};

export const isTagKey = (tag: string): tag is TagKeys => {
    return getTagKey(tag) in tags;
};

export const isValidGuideCategory = (value: string): value is ValidGuideCategory =>
    value in help_data.group && value in help_data.name;

export const isRPGCooldownKey = (key: string): key is RPGCooldownKeys =>
    Object.hasOwn(rpg_cooldown, key);

type TagKeys = TagKey | `#${TagKey}`;
type PlankKey = typeof planks[number];
type RecipeKey = StaticRecipeKey | PlankKey;
type StaticRecipeKey = keyof typeof staticRecipes;
type Recipe = {
    input: readonly { item: RecipeInput; amount: number }[];
    output: ItemKey;
    amount: number;
};

export type RecipeInput = ItemKey | `#${TagKey}`;
export type FoodKey = keyof typeof food_data;
export type NameKey = keyof typeof name;
export type NameReverseKey = keyof typeof name_reverse;
export type TagKey = keyof typeof tags;
export type ItemKey = Exclude<
    NameKey,
    | `#${TagKey}`              // 排除 "#planks" 等以 # 開頭的標籤鍵
    | typeof animals[number]    // 排除動物鍵
    | JobNames                  // 排除職業鍵
>;

export const RPGPrivacy = {
    Inventory: "backpack",
    Money: "money",
    Partner: "partner",
} as const;

export type RPGPrivacy = typeof RPGPrivacy[keyof typeof RPGPrivacy];
export type RPGCooldownKeys = keyof typeof import("../cogs/rpg/msg_handler.js").rpg_cooldown;

const oven_slots = 6;
const smelter_slots = 6;

export {
    mine_gets,
    ingots,
    logs,
    planks,
    foods,
    foods_crops,
    foods_meat,
    food_data,
    name,
    name_reverse,
    recipes,
    smeltable_recipe,
    animals,
    shop_lowest_price,
    brew,
    fish,
    wood_productions,
    weapons_armor,
    tags,
    bake,
    cook,
    sell_data,
    oven_slots,
    smelter_slots,
    check_item_data,
    get_name_of_id,
    get_id_of_name,
    get_number_of_items,
    userHaveNotEnoughItems,
    notEnoughItemEmbed,
    job_delay_embed,
    choose_job_row,
    get_emoji,
    get_emojis,
    get_emoji_object,
    get_emoji_objects,
    wrong_job_embed,
    chunkArray,
    get_cooldown_embed,
    is_cooldown_finished,
    get_failed_embed,
    get_loophole_embed,
    amount_limit,
    ls_function,
    firstPrefix,
    InPrefix,
    startsWith_prefixes,
};
