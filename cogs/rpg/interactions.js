import util from "util";
import {
    getVoiceConnection,
    joinVoiceChannel,
} from "@discordjs/voice";
import {
    Events,
    MessageFlags,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ActionRow,
    User,
    ButtonStyle,
    ButtonBuilder,
    ButtonInteraction,
    StringSelectMenuInteraction,
    SectionBuilder,
    TextDisplayBuilder,
    Message,
    StageChannel,
    TextChannel,
    ThreadChannel,
    BaseInteraction,
    NewsChannel,
    InteractionResponse,
    Locale,
    StringSelectMenuOptionBuilder,
    escapeMarkdown,
    AttachmentBuilder,
    VoiceChannel,
} from "discord.js";

import {
    MockMessage,
    rpg_handler,
    rpg_commands,
    redirect_data,
    find_redirect_targets_from_id,
    item_exists,
} from "./msg_handler.js";
import {
    get_logger,
} from "../../utils/logger.js";
import {
    get_message_jump_url,
} from "../../utils/discord.ts";
import {
    load_shop_data,
    save_shop_data,
    withShopLock,
    load_bake_data,
    save_bake_data,
    load_smelt_data,
    save_smelt_data,
    withLock,
} from "../../utils/file.js";
import {
    job_delay_embed,
    choose_job_row,
    get_name_of_id,
    get_emoji,
    userHaveNotEnoughItems,
    notEnoughItemEmbed,
    firstPrefix,
    ls_function,
    get_loophole_embed,
    bake,
    smeltable_recipe,
    smelter_slots,
    oven_slots,
    get_emojis,
    get_id_of_name,
    get_fightjob_name,
    get_job_name,
    valid_job_id,
    valid_fightjob_id,
    isFoodKey,
    isValidGuideCategory,
    autoEatCommand,
    selectAutoEatFoods,
    RPGPrivacy,
    autoEat_selectCanFeed,
    autoEat_selectWantFeedBy,
    run_rpg_command,
    sell_data,
    wrong_job_embed,
} from "../../utils/rpg.ts";
import {
    get_farm_info_embed,
} from "../../slashcmd/game/rpg/farm.js";
import {
    getNowPlayingEmbed,
} from "../../slashcmd/music/nowplaying.js";
import {
    getQueue,
    noMusicIsPlayingEmbed,
    youHaveToJoinVC_Embed,
    loopStatus,
} from "../../utils/music/music.js";
import {
    embed_default_color,
    embed_error_color,
    embed_job_color,
    cookBurntOverTime,
    cookBurntWeight,
    cookClickAmount,
    cookSessionInactivityTTL,
    embed_sign_color,
    embed_marry_color,
    embed_guide_color,
    cannot_sell,
} from "../../utils/config.ts";
import {
    getQueueListEmbedRow,
} from "../../slashcmd/music/queue.js";
import {
    get_channel,
    get_message_by_guild,
    get_message_by_channel,
    get_user,
    extendMsgCompInteraction,
} from "../../utils/discord.ts";
import {
    getRandomBooleanWithWeight,
} from "../../utils/random.js";
import {
    getCookingContainer,
    getCookingResultContainer,
} from "../../slashcmd/game/rpg/cook.js";
import {
    forgetCookSession,
    forgetOvenSession,
    forgetSmelterSession,
    forgetPlayBatchUrlSession,
    forgetPlayBatchFileSession,
} from "../../utils/session_persistence.ts";
import {
    attemptCookSessionRefund,
    stripRefundedCookSession,
} from "../../utils/session_cleanup.ts";
import {
    getBotInfoEmbed,
    getChannelInfoEmbedRows,
    getMsgInfoContainer
} from "../../slashcmd/info.js";
import {
    get_lang_data,
} from "../../utils/language.js";
import {
    wait_for_client,
} from "../../utils/wait_for_client.js";
import {
    load_transactions,
    load_rpg_data,
    load_inventory,
    set_cooldown,
    save_user_privacy,
    addAutoEat,
    removeAutoEat,
    getAutoEatOrder,
    reorderAutoEat,
    load_partner,
    set_feed_settings,
    transfer_money_between_users,
    execute_shop_purchase,
    execute_system_sale
} from "../../utils/db/rpg.ts";
import {
    getPartnerList,
} from "../../slashcmd/game/rpg/partner.ts";
import {
    RPGData,
    RPGPartner,
} from "../../utils/db/tables.ts";
import {
    getMusicPlayerLimitEmbed,
    getPlayBatchModal,
    getPlayBatchVoiceChannel,
    isMusicPlayerLimitReached,
    isPlayBatchCacheExpired,
    isValidPlayBatchMode,
} from "../../slashcmd/music/playbatch.ts";
import EmbedBuilder from "../../utils/customs/embedBuilder.js";
import DogClient from "../../utils/customs/client.js";

/** @import { HelpCommands, ValidGuideCategory } from "../../utils/types.d.ts" */

const logger = get_logger();

/**
 *
 * @param {string} userid
 * @returns {Promise<string>}
 */
async function show_transactions(userid) {
    const transactions = await load_transactions(userid);

    /* transactions 列表中的每個字典應該包含:
    timestamp: 時間戳記 (Unix timestamp) 單位: 秒
    detail: 交易詳情 (字串)
    amount: 金額 (數字)
    type: 交易類型 (字串，例如: "出售物品所得"、"購買物品付款" 等)
    */
    return transactions
        .slice(-10)
        .map(({ timestamp, original_user, target_user, amount, type }) =>
            `- <t:${timestamp}:R> ${original_user} \`>\` ${target_user} \`${amount?.toLocaleString()}$\` (${type})`
        ).join("\n");
};

/**
 *
 * @param {BaseInteraction} interaction
 * @returns {Promise<EmbedBuilder>}
 */
export async function get_transaction_embed(interaction) {
    const userid = interaction.user.id;
    const username = interaction.user.username;

    const transactions = await show_transactions(userid);
    const embed = new EmbedBuilder()
        .setColor(embed_default_color)
        .setAuthor({
            name: `${username} 的交易紀錄`,
            iconURL: interaction.user.displayAvatarURL(),
        })
        .setDescription(transactions || "- 沒有交易紀錄")
        .setTimestamp();

    return embed;
};

/**
 *
 * @param {BaseInteraction | null} [interaction]
 * @param {DogClient | null} [client]
 * @returns {Promise<EmbedBuilder>}
 */
async function get_failed_embed(interaction = null, client = global._client) {
    const emoji = await get_emoji("crosS", client);

    const embed = new EmbedBuilder()
        .setColor(embed_error_color)
        .setTitle(`${emoji} | 沒事戳這顆按鈕幹嘛?`)
        .setEmbedFooter(interaction);

    return embed;
};

/** @type {{ name: Record<ValidGuideCategory, string>, group: HelpCommands }} */
export const help_data = {
    name: {
        general: "一般",
        music: "音樂",
        rpg: "RPG遊戲",
        special: "特殊",
        dev: "開發者使用",
    },
    group: {
        general: {
        },
        music: {

        },
        rpg: {
            "betray": {
                emoji: "wedding",
                desc: "__偷偷__找小三",
                usage: [
                    {
                        name: "查看小三狀態",
                        value: "{cmd}"
                    },
                    {
                        name: "偷偷找 {author} 作為自己的小三",
                        value: "{cmd} @{author}"
                    },
                ],
                format: "{cmd} [@想偷找的小三]",
            },
            "brew": {
                emoji: "potion",
                desc: "藥劑師研發藥水使用",
                usage: [],
                format: `{cmd}`,
            },
            "buy": {
                emoji: "buy",
                desc: "購買商店裡的商品",
                usage: [
                    {
                        name: "向{author}購買 `2` 個麵包",
                        value: "{cmd} @{author} bread 2"
                    },
                    {
                        name: "列出{author}有販賣的物品",
                        value: "{cmd} @{author}"
                    }
                ],
                format: "{cmd} @使用者 商品ID 數量",
            },
            "cd": {
                emoji: "timer",
                desc: "查看各工作的冷卻時間",
                usage: [
                    {
                        name: "查看冷卻時間",
                        value: "{cmd}"
                    }
                ],
                format: "{cmd}",
            },
            "cdd": {
                emoji: "timer",
                desc: "查看各工作的冷卻時間 (更簡略)",
                usage: [
                    {
                        name: "查看冷卻時間",
                        value: "{cmd}"
                    }
                ],
                format: "{cmd}",
            },
            "daily": {
                emoji: "calendar",
                desc: "每日簽到",
                usage: [
                    {
                        name: "每日簽到獲得金錢",
                        value: "{cmd}"
                    }
                ],
                format: "{cmd}",
            },
            "divorce": {
                emoji: "broken",
                desc: "離婚指令",
                usage: [
                    {
                        name: "與已婚的{author}離婚",
                        value: "{cmd}",
                    },
                    {
                        name: "解除與 {author} 的小三關係",
                        value: "{cmd} @{author}",
                    },
                ],
                format: "{cmd}",
            },
            "eat": {
                emoji: "food",
                desc: "吃東西回復飽食度",
                usage: [
                    {
                        name: "顯示所有可以食用的食物",
                        value: "{cmd}"
                    },
                    {
                        name: "吃一個麵包",
                        value: "{cmd} bread"
                    },
                    {
                        name: "吃三個牛肉",
                        value: "{cmd} beef 3"
                    },
                    {
                        name: "[不建議] 在停用爆體保護的情況下吃掉所有麵包",
                        value: "{cmd} bread all force"
                    }
                ],
                format: "{cmd} [食物ID] [數量]",
            },
            "feed": {
                emoji: "food",
                desc: "餵食寵物或是結婚的對象增加他的飽食度",
                usage: [
                    {
                        name: "餵{author}吃 2 個牛肉",
                        value: "{cmd} @{author} beef 2"
                    },
                    {
                        name: "自己吃一個麵包",
                        value: "{prefix}eat bread"
                    },
                    {
                        name: "查看你還有多少食物",
                        value: "{cmd}"
                    }
                ],
                format: "{cmd} <寵物標記> <食物ID> [數量]",
            },
            "fell": {
                emoji: "wood",
                desc: "伐木工砍伐木頭使用",
                usage: [],
                format: "{cmd}",
            },
            "fightjob": {
                emoji: "job",
                desc: "選擇冒險職業",
                usage: [],
                format: "{cmd}",
            },
            "fish": {
                emoji: "fisher",
                desc: "漁夫捕魚使用",
                usage: [],
                format: "{cmd}",
            },
            "herd": {
                emoji: "cow",
                desc: "牧農放牧指令",
                usage: [],
                format: "{cmd}",
            },
            "id": {
                emoji: "idCard",
                desc: "獲取物品的ID(英文)",
                usage: [
                    {
                        name: "獲取小麥的ID(wheat)",
                        value: "{cmd} 小麥"
                    },
                ],
                format: "{cmd} <物品名稱>",
            },
            "items": {
                emoji: "bag",
                desc: "取得你的背包裡有多少東西",
                usage: [
                    {
                        name: "取得你的背包清單",
                        value: "{cmd}"
                    }
                ],
                format: "{cmd}",
            },
            "job": {
                "emoji": "job",
                "desc": "選擇職業",
                "usage": [
                    {
                        "name": "在跳出的下拉選單選擇職業",
                        "value": "{cmd}"
                    },
                    {
                        "name": "選擇冒險職業",
                        "value": "{cmd} fight"
                    }
                ],
                "format": "{cmd}"
            },
            "top": {
                emoji: "top",
                desc: "金錢排行榜",
                usage: [
                    {
                        name: "顯示金錢排行榜",
                        value: "{cmd}"
                    }
                ],
                format: "{cmd}",
            },
            "last": {
                emoji: "decrease",
                desc: "「倒數」金錢排行榜",
                usage: [
                    {
                        name: "顯示倒數金錢排行榜",
                        value: "{cmd}"
                    }
                ],
                format: "{cmd}",
            },
            "make": {
                emoji: "toolbox",
                desc: "合成或製作出物品",
                usage: [
                    {
                        "name": "合成製作出石劍",
                        "value": "{cmd} 石劍"
                    },
                    {
                        "name": "使用 2個木材 製作出木棒",
                        "value": "{cmd} stick"
                    }
                ],
                format: "{cmd} <目標物品ID> [數量]"
            },
            "marry": {
                emoji: "wedding",
                desc: "結婚指令",
                usage: [
                    {
                        name: "查詢感情狀態",
                        value: "{cmd}"
                    },
                    {
                        name: "和{author}結婚",
                        value: "{cmd} @{author}"
                    },
                    {
                        name: "在已婚的情況下讓 {author} 做你的小三",
                        value: "{cmd} @{author}"
                    },
                    {
                        name: "離婚 :((",
                        value: "{prefix}divorce"
                    }
                ],
                format: "{cmd} [使用者]",
            },
            "mine": {
                emoji: "ore",
                desc: "礦工挖礦使用指令",
                usage: [],
                format: "{cmd}",
            },
            "money": {
                emoji: "saving",
                desc: "查看金錢及使用方法",
                usage: [
                    {
                        name: "查看金錢",
                        value: "{cmd}"
                    },
                    {
                        name: "付給{author} 1000$",
                        value: "{prefix}pay @{author} 1000"
                    }
                ],
                format: "{cmd}",
            },
            "name": {
                emoji: "idCard",
                desc: "獲取物品的名稱(中文)",
                usage: [
                    {
                        name: "獲取wheat的中文(小麥)",
                        value: "{cmd} wheat"
                    },
                ],
                format: "{cmd} <物品ID>",
            },
            "partner": {
                emoji: "pet",
                desc: "夥伴系統",
                usage: [
                    {
                        name: "和{author}結為夥伴",
                        value: "{cmd} add @{author}"
                    },
                    {
                        name: "離開你的夥伴",
                        value: "{cmd} leave"
                    },
                    {
                        name: "顯示你的夥伴",
                        value: "{cmd} list"
                    },
                    {
                        name: "餵食夥伴",
                        value: "{prefix}feed @{author}"
                    }
                ],
                format: "{cmd} [成員]",
            },
            "pay": {
                emoji: "pay",
                desc: "付款給其他使用者",
                usage: [
                    {
                        name: "付1000塊給{author}",
                        value: "{cmd} @{author} 1000"
                    }
                ],
                format: "{cmd} <使用者> <數量>",
            },
            "privacy": {
                emoji: "shield",
                desc: "切換隱私權控制開關",
                usage: [],
                format: "{cmd}",
            },
            "sell": {
                emoji: "trade",
                desc: "出售東西並換取金錢",
                usage: [
                    {
                        name: "出售2個小麥",
                        value: "{cmd} 小麥 2"
                    },
                    {
                        name: "出售所有小麥",
                        value: "{cmd} 小麥 all"
                    },
                    {
                        name: "出售所有麵包(英文)",
                        value: "{cmd} bread all"
                    }
                ],
                format: "{cmd} <物品ID> [數量]",
            },
            "shop": {
                emoji: "store",
                desc: "商店系統 - 透過購買來活絡經濟",
                usage: [
                    {
                        name: "列出{author}有販賣的物品",
                        value: "{cmd} @{author}"
                    },
                    {
                        name: "上架麵包 10個，每個價格150$",
                        value: "{cmd} add 麵包 10 150"
                    },
                    {
                        name: "下架5個鐵礦",
                        value: "{cmd} remove 鐵礦 5"
                    },
                    {
                        name: "下架所有煤炭",
                        value: "{cmd} remove 煤炭"
                    },
                    {
                        name: "將你的店舖狀態設為營業中",
                        value: "{cmd} open"
                    },
                    {
                        name: "關閉店鋪，其他人將無法查看或是購買物品",
                        value: "{cmd} close"
                    }
                ],
                format: "{cmd} <list|add|remove|open|close|on|off>",
            },
            "autoeat": {
                emoji: "food",
                desc: "當你沒有體力的時候工作，會自動吃背包裡面的食物 (預設停用)",
                usage: [
                    {
                        "name": "檢視並調整目前的設定",
                        "value": "{cmd}",
                    },
                ],
                format: "{cmd}",
            },
            "time": {
                emoji: "timer",
                desc: "查詢時間轉換成時間戳記 (timestamp)",
                usage: [
                    {
                        "name": "查詢現在的時間戳記",
                        "value": "{cmd}",
                    },
                    {
                        "name": "查詢11月28號的時間戳記",
                        "value": "{cmd} 2025-11-28",
                    },
                ],
                format: "{cmd} [時間格式]",
            },
            "give": {
                emoji: "trade",
                desc: "贈送物品給其他玩家",
                usage: [
                    {
                        "name": "送一個哈狗堡給{author}",
                        "value": "{cmd} @{author} 哈狗堡 1"
                    },
                ],
                format: "{cmd} <成員> <物品名稱> [數量]",
            }
        },
        special: {

        },
        dev: {

        },
    },
};

/** @type {{ [key: string]: {title?: string, description?: string}}} */
const special_cancel = {
    marry: {
        title: "{crosS} 求婚被拒絕了",
    },
};

/**
 * @typedef GuideCommandData
 * @property {string | null} emoji
 * @property {string} desc
 * @property {{ name: string, value: string }[]} usage
 * @property {string} format
 */

/**
 * @returns {void}
 */
export function check_help_rpg_info() {
    const commandsWithHelpInfo = Object.keys(help_data.group.rpg);
    const commands = Object.keys(rpg_commands)
        .filter(e => !["help", ...Object.keys(redirect_data), ...commandsWithHelpInfo].includes(e))
        .filter(e => !["test"].includes(e))

    for (const cmd of commands) {
        logger.warn(`&${cmd} 缺少使用說明 (&help) 的數據`);
    };
};

/**
 * Get the embed of guile information of a category
 * @param {string} category
 * @param {User} user
 * @param {DogClient} client
 * @param {number} [page]
 * @param {BaseInteraction | null} [interaction]
 * @returns {[ EmbedBuilder, [ActionRowBuilder<StringSelectMenuBuilder>, ActionRowBuilder<ButtonBuilder>] | null ]}
 */
export function get_help_embed(category, user, client, page = 0, interaction = null) {
    if (!isValidGuideCategory(category)) throw new Error(`${category} is not a valid category`);
    page = Math.max(0, Number(page) || 0)
    const optionsPerPage = 25;
    const offset = page * optionsPerPage;

    const commandGuides = Object.entries(help_data.group[category]);
    const options = commandGuides
        .slice(offset, offset + optionsPerPage)
        .flatMap(([name, data]) => {
            return [{
                label: name,
                description: data.desc,
                value: name,
            }];
        });

    const embed = new EmbedBuilder()
        .setColor(embed_default_color)
        .setTitle(help_data.name[category])
        .setEmbedFooter(interaction)
        .setEmbedAuthor(client);

    if (options.length > 0) {
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`help|${user.id}|command|${category}|${offset}`)
            .setPlaceholder(`指令教學`)
            .addOptions(...options);

        const row =
            /** @type {ActionRowBuilder<StringSelectMenuBuilder>} */
            (new ActionRowBuilder()
                .addComponents(selectMenu));


        const prevPage = page > 0
            ? page - 1
            : 0;
        const nextPage = page + 1;
        const totalPage = Math.ceil(commandGuides.length / optionsPerPage);

        const pages_btn_row = /** @type {ActionRowBuilder<ButtonBuilder>} */
            (new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setCustomId(`help|${user.id}|category|${category}|${prevPage}`)
                        .setDisabled(prevPage === page)
                        .setEmoji("◀️")
                        .setStyle(ButtonStyle.Primary),
                    new ButtonBuilder()
                        .setCustomId("_")
                        .setDisabled(true)
                        .setLabel(`${page + 1} / ${totalPage} 頁`)
                        .setStyle(ButtonStyle.Primary),
                    new ButtonBuilder()
                        .setCustomId(`help|${user.id}|category|${category}|${nextPage}`)
                        .setDisabled(page + 1 >= totalPage)
                        .setEmoji("▶️")
                        .setStyle(ButtonStyle.Primary),
                ));

        return [embed, [row, pages_btn_row]];
    };

    return [embed, null];
};

/**
 * Get the embed of guile information of command
 * @param {ValidGuideCategory} category
 * @param {string} command_name
 * @param {string | null} [guildID]
 * @param {BaseInteraction | null} [interaction]
 * @param {DogClient | null} [client]
 * @returns {Promise<EmbedBuilder | null>}
 */
export async function get_help_command(category, command_name, guildID = null, interaction = null, client = global._client) {
    if (!(category in help_data.group)) throw new Error(`${category} is not a valid category`);

    /** @type {GuideCommandData | null} */
    const command_data = command_name in help_data.group[category]
        ? help_data.group[category][command_name]
        : null;

    if (!command_data) return null;

    if (!client) client = await wait_for_client();
    const prefix = await firstPrefix(guildID);

    /*
    Field name: 使用方法
    Field value:
    如果 data.usage?.length > 0
        for (const info of data.usage) {
            value += `${i+1}. ${info.name}\n\`\`\`${info.value}\`\`\`\n`;
        };
    否則
        value = `${client.author}很懶 他沒有留下任何使用方法owo`;
    value.trim()
    */
    const usage = command_data.usage?.length
        ? command_data.usage.map((info, i) => {
            const value = info.value
                .replace(/{author}/g, client.author)
                .replace(/{prefix}/g, prefix)
                .replace(/{cmd}/g, `${prefix}${command_name}`)

            const name = info.name
                .replace(/{author}/g, client.author)
                .replace(/{prefix}/g, prefix)
                .replace(/{cmd}/g, `${prefix}${command_name}`)

            return `${i + 1}. ${name}\n\`\`\`${value}\`\`\``;
        }).join("\n")
        : `\`${client.author}很懶 他沒有留下任何使用方法owo\``;

    /*
    Field name: 格式
    Field value:
    `<>`是一定要填的參數 `[]`是選填的參數
    ```
    ${format}
    ```
    */
    const format = command_data.format ? command_data.format.replace("{cmd}", `${prefix}${command_name}`) : `${client.author}很懶 他沒有留下任何格式owo`;

    const alias = find_redirect_targets_from_id(command_name).map(name => `\`${name}\``).join("、");

    let emoji = "";
    if (command_data.emoji) {
        emoji = await get_emoji(command_data.emoji, client) || command_data.emoji;
    };

    const embed = new EmbedBuilder()
        .setColor(embed_default_color)
        .setTitle(`${emoji} | ${command_name} 指令`)
        .setDescription(command_data.desc || null)
        .setEmbedFooter(interaction)
        .addFields(
            { name: "使用方式", value: usage },
            { name: "格式", value: `\`<>\`是一定要填的參數 \`[]\`是選填的參數\n\`\`\`${format}\`\`\`` },
        );

    if (alias?.length) embed.addFields({ name: "別名", value: alias });

    return embed;
};

/**
 * @param {import("../../utils/discord.ts").ExtendedMsgCompInteraction} interaction
 * @param {"add" | "remove" | null} [mode]
 * @param {Locale} locale
 * @param {User} user
 * @param {DogClient} client
 * @returns {Promise<void>}
 */
async function refreshAutoEatInteraction(interaction, locale, user, client, mode = null) {
    const components = await autoEatCommand({
        user_id: user.id,
        interaction,
        client,
    });

    const editOptions = { components };

    const referMessage = interaction.message.reference && await interaction.message.fetchReference();
    if (referMessage) {
        const [
            _,
            __,
            replyOptions,
        ] = await Promise.all([
            referMessage.edit(editOptions),
            mode ? interaction.deferUpdate() : null,
            mode ? selectAutoEatFoods(user.id, mode, locale) : {},
        ]);

        if (mode !== null) await interaction.editReply(replyOptions);
    } else {
        await interaction.safeUpdate(editOptions);
    };
};

/**
 * 取得與該使用者有關的夥伴 ID（包含自己的 boss 與自己的 partners）
 * @param {string} userId
 * @returns {Promise<string[]>}
 */
export async function getPartnerIds(userId) {
    const partner = await load_partner(userId);
    if (!partner) return [];

    // 你的 member
    const ids = partner.getMembers();

    // 你的 boss
    const boss = partner.getBoss?.();
    if (boss) ids.push(boss);

    // 去重、去掉空值
    return [...new Set(ids.filter(Boolean))];
};

/**
 * @param {RPGData} a - 當前按下按鈕的人（錯誤訊息中的「你」）
 * @param {RPGData} b - 互動的另一方（錯誤訊息中的「對方」）
 * @param {import("discord.js").Interaction | null} [interaction]
 * @param {DogClient | null} [client]
 * @returns {Promise<import("discord.js").InteractionReplyOptions | null>}
 */
async function checkThirdPartyWanna(a, b, interaction = null, client = global._client) {
    const aMarry = a.getMarryInfo();
    const bMarry = b.getMarryInfo();
    const aTP = a.getThirdPartyInfo();
    const bTP = b.getThirdPartyInfo();

    /**
     * @param {string} title
     * @param {string | null} [desc]
     * @returns {Promise<import("discord.js").InteractionReplyOptions>}
     */
    const err = async (title, desc = null) => {
        const emoji = await get_emoji("crosS", client);
        return {
            embeds: [new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji} | ${title}`)
                .setDescription(desc ?? null)
                .setEmbedFooter(interaction)],
            flags: MessageFlags.Ephemeral,
        };
    };

    // 即使雙方都還沒結婚，也可以偷偷小三
    // 但只適用於&betray，所以&betray故意不判斷
    if (!aMarry.status && !bMarry.status) { // 你和對方都還沒結婚，不能成為其中一人的小三
        return err("你和對方都還沒結婚，不能成為其中一人的小三");
    };

    if (
        (aMarry.status && aMarry.with === b.getUserID())
        || (bMarry.status && bMarry.with === a.getUserID())
    ) { // 對方是你的配偶
        return err("對方是你的配偶");
    };

    if (aTP.status) { // "你已經有小三了，不能再找小四了", "太多了！"
        return err("你已經有小三了，不能再找小四了", "太多了！");
    };

    if (bTP.status) { // "對方已經有小三了，你不能是他的小四", "太多了！"
        return err("對方已經有小三了，你不能是他的小四", "太多了！");
    };

    return null;
};



export const name = Events.InteractionCreate;

/**
 *
 * @param {DogClient} client
 * @param {ButtonInteraction | StringSelectMenuInteraction} int
 * @returns {Promise<InteractionResponse | Message | void>}
 */
export async function execute(client, int) {
    const { user, guild, channel, locale } = int;

    if (client.get_user_locale(user.id) !== locale) {
        client.save_user_locale(user.id, locale);
    };

    if (!int.isButton() && !int.isStringSelectMenu()) return;
    const [interactionCategory, originalUserId, ...otherCustomIDs] = int.customId.split("|");

    let locked = false;
    try {
        const interaction = extendMsgCompInteraction(int);

        // 驗證使用者身份
        if (originalUserId !== "any" && user.id !== originalUserId) {
            try {
                if (interaction.deferred) {
                    await interaction.followUp({ embeds: [await get_failed_embed(interaction, client)], flags: MessageFlags.Ephemeral });
                } else {
                    await interaction.reply({ embeds: [await get_failed_embed(interaction, client)], flags: MessageFlags.Ephemeral });
                };
            } catch (error) {
                const errorStack = util.inspect(error, { depth: null });

                const jump_url = get_message_jump_url(int);
                const msg = `對 ${user.globalName || user.username} 顯示拒絕嵌入時發生錯誤：\n${errorStack}`;

                logger.error(msg, jump_url ? { jump_url } : undefined);
            };
            return;
        };

        if (client.lock.rpg_button.has(user.id)) {
            const emoji_cross = await get_emoji("crosS", client);
            const lang_button_too_fast = get_lang_data(locale, "general", "button.too_fast");

            const embed = new EmbedBuilder()
                .setColor(embed_error_color)
                .setTitle(`${emoji_cross} | ${lang_button_too_fast}`)
                .setEmbedFooter(interaction);

            await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
            return;
        };

        client.lock.rpg_button.add(user.id);
        locked = true;

        setImmediate(() => {
            logger.info(`${user.username}${user.globalName ? `(${user.globalName})` : ""} 正在觸發互動(rpg_interactions): ${interaction.customId}，訊息ID: ${interaction.message?.id}`);
        });

        switch (interactionCategory) {
            case "rpg_transaction": {
                const [_, embed] = await Promise.all([
                    interaction.deferUpdate(),
                    get_transaction_embed(interaction),
                ]);

                await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
                break;
            }
            case "help": {
                const [subcommand, ...args] = otherCustomIDs;
                let embed = null, row = null;

                await interaction.deferUpdate();
                const { flags } = await interaction.fetchReply();

                switch (subcommand) {
                    case "category": {
                        const [given_category = null, offset_str = "0"] = args;
                        const choseValue = interaction.isStringSelectMenu()
                            ? interaction.values[0]
                            : null;

                        const category = choseValue || given_category;
                        const offset = parseInt(offset_str) || 0;

                        if (typeof category !== "string" || !isValidGuideCategory(category)) throw new Error(`Invalid category`);

                        [embed, row] = get_help_embed(category, user, client, offset, interaction);
                        break;
                    }
                    case "command": {
                        const [category, given_cmd = "buy"] = args;
                        const cmd = interaction.isStringSelectMenu()
                            ? interaction.values[0]
                            : given_cmd;

                        if (typeof category !== "string" || !isValidGuideCategory(category)) throw new Error(`Invalid category`);

                        embed = await get_help_command(category, cmd, guild?.id);
                        break;
                    }
                };

                const isEphemeral = flags.has(MessageFlags.Ephemeral);
                const replyOptions = {
                    embeds: embed ? [embed] : [],
                    components: row ? row : [],
                };

                if (
                    isEphemeral                  // 先前有以 Ephemeral 的 flags 回應過了
                    && subcommand === "category" // 只在 category 翻頁，沒有點進command detail
                ) { // 翻頁直接更新訊息
                    await interaction.editReply(replyOptions);
                } else {
                    await interaction.followUp({
                        ...replyOptions,
                        flags: MessageFlags.Ephemeral,
                    });
                };
                break;
            }
            case "guide": {
                const [guide_id] = otherCustomIDs;

                switch (guide_id) {
                    case "emoji_id": {
                        const filename = "how-to-get-emoji-id.gif";
                        const emoji_search = await get_emoji("search", client);

                        const attachment = new AttachmentBuilder(`./assets/${filename}`, { name: filename });
                        const embed = new EmbedBuilder()
                            .setColor(embed_guide_color)
                            .setTitle(`${emoji_search} | 如何獲得表情符號ID?`)
                            .setDescription("你可以先打出表情符號，在開頭輸入一個反斜線，最後發送訊息就可以看到那串數字了")
                            .setImage(`attachment://${filename}`)
                            .setEmbedFooter(interaction);

                        await interaction.reply({
                            embeds: [embed],
                            files: [attachment],
                            flags: MessageFlags.Ephemeral,
                        });
                        break;
                    }
                };

                break;
            }
            case "pay_confirm": {
                const [targetUserId, amount_str] = otherCustomIDs;
                const amount = parseInt(amount_str);

                const [_, rpg_data, [emoji_cross, emoji_top]] = await Promise.all([
                    interaction.deferUpdate(),
                    load_rpg_data(user.id),
                    get_emojis(["crosS", "top"], client),
                ]);

                if (!Number.isSafeInteger(amount) || amount <= 0 || targetUserId === user.id) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 錯誤的付款金額`)
                        .setEmbedFooter(interaction);
                    return await interaction.editReply({ embeds: [embed], components: [] });
                };

                try {
                    await transfer_money_between_users({
                        from_user_id: user.id,
                        to_user_id: targetUserId,
                        amount,
                        type: "付款給",
                    });
                } catch (err) {
                    if (err instanceof Error && err.message === "Insufficient balance") {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 歐不!`)
                            .setDescription(`你還差 \`${(amount - rpg_data.money).toLocaleString()}$\``)
                            .setEmbedFooter(interaction);
                        return await interaction.editReply({ embeds: [embed], components: [] });
                    };
                    throw err;
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_top} | 付款成功`)
                    .setDescription(`你已成功付款 \`${amount.toLocaleString()}$\` 給 <@${targetUserId}>`)
                    .setEmbedFooter(interaction);

                await interaction.editReply({ embeds: [embed], components: [] });
                break;
            }
            case "rpg_privacy_menu": {
                if (!(interaction instanceof StringSelectMenuInteraction)) return;

                const [_, [emoji_shield, emoji_backpack, emoji_pet]] = await Promise.all([
                    interaction.deferUpdate(),
                    get_emojis(["shield", "bag", "pet"], client),
                ]);

                const privacy = /** @type {RPGPrivacy[]} */
                    (interaction.values
                        .filter(e => /** @type {string[]} */(/** @type {RPGPrivacy[]} */(["money", "backpack", "partner"])).includes(e)));

                await save_user_privacy(user.id, privacy);

                let text = "無";
                if (privacy.length) {
                    text = privacy
                        .join("、")
                        .replace("money", "金錢")
                        .replace("backpack", "背包")
                        .replace("partner", "夥伴");
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_shield} | 隱私權設定`)
                    .setDescription(`
為保護每個人的隱私，可以透過下拉選單來設定 **允許被公開的** 資訊

目前的設定為：\`${text}\``)
                    .setEmbedFooter(interaction);

                const selectMenu = new StringSelectMenuBuilder()
                    .setCustomId(`rpg_privacy_menu|${user.id}`)
                    .setPlaceholder("選擇要允許的項目")
                    .setMinValues(0)
                    .setMaxValues(3)
                    .addOptions([
                        {
                            label: "金錢",
                            description: "擁有的金錢數量、交易記錄",
                            value: "money",
                            emoji: "💰",
                            default: privacy.includes("money"),
                        },
                        {
                            label: "背包",
                            description: "背包內的物品",
                            value: "backpack",
                            emoji: emoji_backpack,
                            default: privacy.includes("backpack"),
                        },
                        {
                            label: "夥伴",
                            description: "夥伴的清單",
                            value: "partner",
                            emoji: emoji_pet,
                            default: privacy.includes("partner"),
                        }
                    ]);

                const row = /** @type {ActionRowBuilder<StringSelectMenuBuilder>} */
                    (new ActionRowBuilder()
                        .addComponents(selectMenu));

                return await interaction.editReply({ embeds: [embed], components: [row] });
            }
            case "choose_command": {
                const [command, ...args] = otherCustomIDs;

                if (!channel?.isSendable() || !command) return;

                const [_, prefix] = await Promise.all([
                    interaction.deferUpdate(),
                    firstPrefix(guild?.id),
                ]);

                const mockmessage = new MockMessage(`${prefix}${command} ${args.join(" ")}`, channel, user, guild);
                let response = await rpg_handler({ client, message: mockmessage, dm: channel.isDMBased(), mode: 1 });
                if (!response || response instanceof Message || response instanceof MockMessage) return;

                response.components ??= [];

                await interaction.editReply(response);
                break;
            }
            case "ls": {
                if (!channel?.isSendable()) return;

                const [_, prefix] = await Promise.all([
                    interaction.deferReply({ flags: MessageFlags.Ephemeral }),
                    firstPrefix(guild?.id),
                ]);

                const message = new MockMessage(`${prefix}ls`, channel, user, guild);
                const res = await ls_function({
                    client: client,
                    message,
                    userid: user.id,
                    mode: 1,
                    PASS: true,
                    interaction,
                });

                await interaction.followUp(res);
                break;
            }
            case "sell": {
                const [item_id, amount_str, total_price_str] = otherCustomIDs;
                const amount = parseInt(amount_str);
                const requested_total_price = Math.round(parseFloat(total_price_str));

                if (!item_exists(item_id)) throw new Error("Invalid item id");
                const [_, rpg_data, emoji_trade] = await Promise.all([
                    interaction.deferUpdate(),
                    load_rpg_data(user.id),
                    get_emoji("trade", client),
                ]);

                const sellPrice = sell_data[item_id];
                const expected_total_price = Number.isSafeInteger(amount) && amount > 0
                    ? Math.round((sellPrice ?? Number.NaN) * amount)
                    : Number.NaN;

                if (
                    !item_exists(item_id)
                    || !Number.isSafeInteger(amount) || amount < 1
                    || requested_total_price !== expected_total_price
                    || cannot_sell.includes(item_id)
                    || (rpg_data.job === "farmer" && item_id.endsWith("hoe"))
                ) {
                    return await interaction.editReply({ content: "", embeds: [], components: [] });
                };

                try {
                    await execute_system_sale({
                        user_id: user.id,
                        item_id,
                        amount,
                        total_price: expected_total_price,
                    });
                } catch {
                    return await interaction.editReply({ content: "", embeds: [], components: [] });
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_trade} | 成功售出了 ${amount} 個 ${get_name_of_id(item_id)}`)
                    .setEmbedFooter(interaction);

                await interaction.editReply({ content: "", embeds: [embed], components: [] });
                break;
            }
            case "cancel": {
                const [special = null, ...args] = otherCustomIDs;

                switch (special) {
                    case "smelt": {
                        const session_id = args[0];
                        if (client.smelter_sessions.get(session_id)?.userId === user.id) {
                            client.smelter_sessions.delete(session_id);
                            void forgetSmelterSession(session_id);
                        };
                        break;
                    };
                    case "bake": {
                        const session_id = args[0];
                        if (client.oven_sessions.get(session_id)?.userId === user.id) {
                            client.oven_sessions.delete(session_id);
                            void forgetOvenSession(session_id);
                        };
                        break;
                    };
                };

                const emoji_cross = await get_emoji("crosS", client);

                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 操作取消`)
                    .setEmbedFooter(interaction);

                const data = special
                    ? special_cancel[special]
                    : null;

                if (data) {
                    let title = data.title ?? null;
                    let description = data.description ?? null;

                    // 把title和description中的{xxx}改成await get_emoji(xxx, client)
                    const regex = /\{([^}]+)\}/g;

                    /**
                     *
                     * @param {string} str
                     * @param {RegExp | string} regex
                     * @param {(substring: string, ...args: string[]) => string | Promise<string>} replacer
                     * @returns {Promise<string>}
                     */
                    const replaceAsync = async (str, regex, replacer) => {
                        /** @type {(Promise<string> | string)[]} */
                        const promises = [];

                        str.replace(regex, (match, p1) => {
                            promises.push(replacer(match, p1));
                            return match;
                        });

                        const replacements = await Promise.all(promises);
                        return str.replace(regex, () => {
                            const replacement = replacements.shift();
                            return replacement !== undefined ? replacement : '';
                        });
                    };

                    if (title) title = await replaceAsync(title, regex, async (match, p1) => await get_emoji(p1, client));
                    if (description) description = await replaceAsync(description, regex, async (match, p1) => await get_emoji(p1, client));

                    embed.setTitle(title);
                    embed.setDescription(description);
                };

                await interaction.safeUpdate({ embeds: [embed], components: [] });
                break;
            }
            case "buy":
            case "buyc": {
                const [buyerUserId, targetUserId, amount_str, price_str, item] = otherCustomIDs;
                const isConfirm = interactionCategory === "buyc";
                const amount = parseInt(amount_str);
                const price = parseInt(price_str);

                const [_, buyerRPGData, [emoji_cross, emoji_store]] = await Promise.all([
                    interaction.deferUpdate(),
                    load_rpg_data(buyerUserId),
                    get_emojis(["crosS", "store"], client),
                ]);

                if (
                    !item_exists(item)
                    || buyerUserId === targetUserId
                    || !Number.isSafeInteger(amount) || amount < 1
                    || !Number.isSafeInteger(price) || price < 1
                ) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 無效的交易`)
                        .setEmbedFooter(interaction);
                    return await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
                };

                return await withShopLock(targetUserId, async () => {
                    const shop_data = await load_shop_data(targetUserId);
                    const item_data = shop_data.items[item];

                    if (!item_data || item_data.amount < amount || item_data.price !== price) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 沒有販賣這個物品`)
                            .setEmbedFooter(interaction);
                        return await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (!shop_data.status && !isConfirm) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 該交易還沒有被店主授權`)
                            .setEmbedFooter(interaction);
                        return await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    const item_name = get_name_of_id(item);
                    const total_price = price * amount;

                    try {
                        await execute_shop_purchase({
                            buyer_id: buyerUserId,
                            seller_id: targetUserId,
                            item_id: item,
                            amount,
                            price,
                        });
                    } catch (err) {
                        if (err instanceof Error && err.message === "Insufficient balance") {
                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 歐不！你沒錢了！`)
                                .setDescription(`你還差 \`${(total_price - buyerRPGData.money).toLocaleString()}$\``)
                                .setEmbedFooter(interaction);
                            return await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
                        };
                        throw err;
                    };

                    // DB 已提交；扣減商店庫存，失敗時盡力回滾 DB 效果
                    try {
                        item_data.amount -= amount;
                        if (item_data.amount <= 0) {
                            delete shop_data.items[item];
                        } else {
                            shop_data.items[item] = item_data;
                        };
                        await save_shop_data(targetUserId, shop_data);
                    } catch (err) {
                        logger.error(`商店購買扣庫存失敗，嘗試回滾: ${util.inspect(err, { depth: null })}`);

                        try {
                            await transfer_money_between_users({
                                from_user_id: targetUserId,
                                to_user_id: buyerUserId,
                                amount: total_price,
                                type: "購買物品退款",
                            });
                        } catch (rollbackErr) {
                            logger.error(`商店購買退款回滾失敗: ${util.inspect(rollbackErr, { depth: null })}`);
                        };

                        try {
                            await (await load_inventory(buyerUserId)).subtract_item(item, amount);
                        } catch (rollbackErr) {
                            logger.error(`商店購買扣物回滾失敗: ${util.inspect(rollbackErr, { depth: null })}`);
                        };

                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 交易失敗`)
                            .setDescription(`購買 ${item_name} \`x${amount.toLocaleString()}\` 時發生錯誤`)
                            .setEmbedFooter(interaction);

                        return await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (isConfirm) await interaction.followUp({
                        content: `${emoji_store} | 你同意了 <@${buyerUserId}> 以 \`${total_price}$\` 購買 ${item_name} \`x${amount}\` 的交易`,
                        flags: MessageFlags.Ephemeral,
                    });

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_store} | 購買成功`)
                        .setDescription(`你購買了 ${item_name} \`x${amount.toLocaleString()}\`，花費 \`${total_price.toLocaleString()}$\`${isConfirm ? "，\n經店家同意" : ""}`)
                        .setEmbedFooter(interaction);
                    await interaction.editReply({ embeds: [embed], components: [] });
                    return;
                });
            }
            case "oven_bake": {
                return await withLock("bake", user.id, async () => {
                    const [emoji_cross, ___] = await Promise.all([
                        get_emoji("crosS", client),
                        interaction.deferUpdate(),
                    ]);

                    const [session_id] = otherCustomIDs;;

                    // 從全域變數中取得 oven_bake 資料
                    const oven_bake = client.oven_sessions.get(session_id);
                    const ovenExpired = oven_bake?.expiresAt !== undefined && oven_bake.expiresAt <= Date.now();
                    if (ovenExpired) {
                        client.oven_sessions.delete(session_id);
                        void forgetOvenSession(session_id);
                    };
                    if (!oven_bake || ovenExpired) {
                        const error_embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 烘烤會話已過期`)
                            .setDescription(`請重新執行烘烤指令`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ content: "", embeds: [error_embed], components: [] });
                    };

                    const { item_id, amount, coal_amount, duration, item_need, userId: _userId } = oven_bake;

                    if (user.id !== _userId) {
                        const error_embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 這不是你的烘烤會話`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ content: "", embeds: [error_embed], components: [] });
                    };

                    if (!isFoodKey(item_id)) {
                        throw new Error("given item id is not an id of a food item");
                    };

                    const output_item_id = bake[item_id];
                    if (!output_item_id) {
                        throw new Error(`can't find baking output item of item id: ${item_id}`);
                    };

                    const [inventory, bake_data] = await Promise.all([
                        load_inventory(user.id),
                        load_bake_data(user.id),
                    ]);

                    if (bake_data?.length && bake_data.length >= oven_slots) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你的烤箱已經滿了`)
                            .setEmbedFooter(interaction);

                        return await interaction.followUp({ embeds: [embed] });
                    };

                    // ==================檢查物品==================
                    let item_missing = [];

                    for (const need_item of item_need) {
                        const current_item_id = need_item.item;
                        const need_amount = need_item.amount;
                        const have_amount = (inventory.get(current_item_id) || 0);

                        if (have_amount < need_amount) {
                            item_missing.push({
                                name: get_name_of_id(current_item_id),
                                amount: need_amount - have_amount,
                            });
                        };
                    };

                    if (item_missing.length > 0) {
                        const items = [];
                        for (const missing of item_missing) {
                            items.push(`${missing.name} \`x${missing.amount}\`個`);
                        };

                        const embed = await notEnoughItemEmbed(items, interaction, client);

                        const TopLevelComponent = interaction.message.components;
                        if (TopLevelComponent instanceof ActionRow) {
                            const components = TopLevelComponent.components;
                            if (components.length === 2) components[0].setLabel("重試");
                        };

                        return await interaction.editReply({ embeds: [embed], components: TopLevelComponent });
                    };
                    // ============================================
                    // 檢查通過後立即消費 session：後續扣物 / 存檔失敗時不得重試，
                    // 否則重試會重複扣取材料。失敗時以退款補償已扣項目。
                    client.oven_sessions.delete(session_id);
                    void forgetOvenSession(session_id);

                    const emoji_drumstick = await get_emoji("drumstick", client);
                    const end_time = Math.floor(Date.now() / 1000) + duration;

                    const deducted = [];
                    try {
                        for (const { item, amount } of item_need) {
                            await inventory.subtract_item(item, amount);
                            deducted.push({ item, amount });
                        };

                        bake_data.push({
                            userId: user.id,
                            item_id,
                            amount,
                            coal_amount,
                            end_time,
                            output_item_id,
                        });

                        await save_bake_data(user.id, bake_data);
                    } catch (err) {
                        logger.error(`烘烤扣物 / 存檔失敗，嘗試退款: ${util.inspect(err, { depth: null })}`);
                        for (const { item, amount } of deducted) {
                            try {
                                await inventory.add_item(get_id_of_name(item), amount);
                            } catch (rollbackErr) {
                                logger.error(`烘烤退款回滾失敗: ${util.inspect(rollbackErr, { depth: null })}`);
                            };
                        };

                        const error_embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 烘烤失敗`)
                            .setDescription(`請重新執行烘烤指令`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ content: "", embeds: [error_embed], components: [] });
                    };

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_drumstick} | 成功放進烤箱烘烤 ${amount} 個 ${get_name_of_id(item_id)}`)
                        .setDescription(`等待至 <t:${end_time}:R>`)
                        .setEmbedFooter(interaction);

                    await interaction.editReply({ embeds: [embed], components: [] });
                });
            }
            case "smelter_smelt": {
                return await withLock("smelt", user.id, async () => {
                    const [session_id] = otherCustomIDs;

                    const session = client.smelter_sessions.get(session_id);
                    const smelterExpired = session?.expiresAt !== undefined && session.expiresAt <= Date.now();
                    if (smelterExpired) {
                        client.smelter_sessions.delete(session_id);
                        void forgetSmelterSession(session_id);
                    };
                    if (!session || smelterExpired) {
                        const emoji_cross = await get_emoji("crosS", client);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 熔鍊會話已過期`)
                            .setDescription(`請重新執行熔鍊指令`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    if (session.userId !== user.id) {
                        const emoji_cross = await get_emoji("crosS", client);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 這不是你的熔鍊會話`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                    };

                    const [_, rpg_data, smelt_data, emoji_cross] = await Promise.all([
                        interaction.deferUpdate(),
                        load_rpg_data(user.id),
                        load_smelt_data(user.id),
                        get_emoji("crosS", client),
                    ]);

                    const [wrongJobEmbed, wrongJobRow] = await wrong_job_embed(rpg_data, "/smelt", user.id, interaction, client);
                    if (wrongJobEmbed) {
                        client.smelter_sessions.delete(session_id);
                        void forgetSmelterSession(session_id);
                        return await interaction.editReply({ embeds: [wrongJobEmbed], components: wrongJobRow ? [wrongJobRow] : [] });
                    };

                    if (smelt_data.length >= smelter_slots) {
                        client.smelter_sessions.delete(session_id);
                        void forgetSmelterSession(session_id);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你的煉金爐已經滿了`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ embeds: [embed], components: [] });
                    };

                    if (!item_exists(session.item_id)) {
                        client.smelter_sessions.delete(session_id);
                        void forgetSmelterSession(session_id);
                        throw new Error("Invalid Item");
                    };

                    const smelt_recipe = smeltable_recipe.find(a => a.input.item === session.item_id);
                    if (!smelt_recipe || !Number.isSafeInteger(session.amount) || session.amount <= 0) {
                        client.smelter_sessions.delete(session_id);
                        void forgetSmelterSession(session_id);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 找不到這個熔煉配方`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ embeds: [embed], components: [] });
                    };

                    /** @type {{ item: import("../../utils/rpg.ts").ItemKey, amount: number }[]} */
                    const expected_item_need = [
                        { item: session.item_id, amount: smelt_recipe.input.amount * session.amount },
                        { item: "coal", amount: Math.ceil(session.amount / 2) },
                    ];

                    const session_item_need = Array.isArray(session.item_need) ? session.item_need : [];
                    const item_need_matches = (
                        session_item_need.length === expected_item_need.length
                        && expected_item_need.every(need => session_item_need.some(entry => entry.item === need.item && entry.amount === need.amount))
                    );

                    if (!item_need_matches) {
                        client.smelter_sessions.delete(session_id);
                        void forgetSmelterSession(session_id);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 熔鍊會話無效`)
                            .setDescription(`請重新執行熔鍊指令`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ embeds: [embed], components: [] });
                    };

                    const inventory = await load_inventory(user.id);

                    let item_missing = [];
                    for (const need_item of expected_item_need) {
                        const not_enough_item = userHaveNotEnoughItems(inventory, need_item.item, need_item.amount);
                        if (not_enough_item) item_missing.push(not_enough_item);
                    };

                    if (item_missing.length > 0) {
                        client.smelter_sessions.delete(session_id);
                        void forgetSmelterSession(session_id);
                        const embed = await notEnoughItemEmbed(item_missing, interaction, client);

                        return await interaction.editReply({ embeds: [embed], components: [] });
                    };

                    // 檢查通過後立即消費 session：後續扣物 / 存檔失敗時不得重試，
                    // 否則重試會重複扣取材料。失敗時以退款補償已扣項目。
                    client.smelter_sessions.delete(session_id);
                    void forgetSmelterSession(session_id);

                    const emoji_furnace = await get_emoji("furnace", client);
                    const output_item_id = smelt_recipe.output;
                    const end_time = Math.floor(Date.now() / 1000) + 5 * 60 * session.amount;

                    const deducted = [];
                    try {
                        for (const { item, amount } of expected_item_need) {
                            await inventory.subtract_item(item, amount);
                            deducted.push({ item, amount });
                        };

                        smelt_data.push({
                            userId: user.id,
                            item_id: session.item_id,
                            amount: session.amount,
                            coal_amount: Math.ceil(session.amount / 2),
                            end_time,
                            output_item_id,
                            output_amount: smelt_recipe.amount * session.amount,
                        });

                        await save_smelt_data(user.id, smelt_data);
                    } catch (err) {
                        logger.error(`熔鍊扣物 / 存檔失敗，嘗試退款: ${util.inspect(err, { depth: null })}`);
                        for (const { item, amount } of deducted) {
                            try {
                                await inventory.add_item(get_id_of_name(item), amount);
                            } catch (rollbackErr) {
                                logger.error(`熔鍊退款回滾失敗: ${util.inspect(rollbackErr, { depth: null })}`);
                            };
                        };

                        const error_embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 熔鍊失敗`)
                            .setDescription(`請重新執行熔鍊指令`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ embeds: [error_embed], components: [] });
                    };

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_furnace} | 成功放進煉金爐內`)
                        .setDescription(`等待至 <t:${end_time}:R>`)
                        .setEmbedFooter(interaction);

                    await interaction.editReply({ embeds: [embed], components: [] });
                });
            }
            case "marry_accept": {
                const [userId] = otherCustomIDs;
                const targetUserId = user.id;

                const [
                    rpg_data,
                    t_rpg_data,
                    [emoji_cross, emoji_check],
                ] = await Promise.all([
                    load_rpg_data(userId),
                    load_rpg_data(targetUserId),
                    get_emojis(["crosS", "check"], client),
                ]);

                const marry_data = rpg_data.getMarryInfo();
                const marry_with = marry_data.with ?? null;
                const married = marry_data.status ?? false;

                if (t_rpg_data.getMarryInfo().status) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 你的要結婚對象已經有其他人了!`)
                        .setEmbedFooter(interaction);

                    return await interaction.safeUpdate({
                        embeds: [embed],
                        components: [],
                    });
                };

                await interaction.deferUpdate();

                if (married) {
                    if (marry_with === targetUserId) {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 你那麼健忘哦? 他都跟你結過婚了!`)
                            .setEmbedFooter(interaction);

                        return await interaction.editReply({ embeds: [embed] });
                    } else {
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 還敢偷找小三!`)
                            .setEmbedFooter(interaction);

                        const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
                            (new ActionRowBuilder()
                                .addComponents(
                                    new ButtonBuilder()
                                        .setCustomId(`third_party_wanna_1|${user.id}|${userId}`)
                                        .setLabel("可是我想捏")
                                        .setStyle(ButtonStyle.Primary),
                                ));

                        return await interaction.editReply({ embeds: [embed], components: [row] });
                    };
                };

                /** @type {import("../../utils/config.ts").MarryInfo} */
                const married_data = {
                    status: true,
                    with: targetUserId,
                    time: Date.now(),
                };

                /** @type {import("../../utils/config.ts").MarryInfo} */
                const t_married_data = {
                    status: true,
                    with: userId,
                    time: Date.now(),
                };

                await Promise.all([
                    rpg_data.setMarryInfo(married_data),
                    t_rpg_data.setMarryInfo(t_married_data),
                ]);

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_check} | 求婚成功`)
                    .setDescription(`<@${userId}> 和 <@${targetUserId}> 現在是夫妻拉`)
                    .setEmbedFooter(interaction);

                return await interaction.editReply({ content: "", embeds: [embed], components: [] });
            }
            case "marry_accept_tp": {
                const [ownerId] = otherCustomIDs;
                if (!ownerId) throw new Error("Invalid owner id");

                const [
                    /* discarded */,
                    next,       // 點按鈕的人
                    owner,      // 發起人
                    emoji_check,
                    emoji_cross,
                ] = await Promise.all([
                    interaction.deferUpdate(),
                    load_rpg_data(user.id),
                    load_rpg_data(ownerId),
                    get_emoji("check", client),
                    get_emoji("crosS", client),
                ]);

                const nextTP = next.getThirdPartyInfo();
                const ownerTP = owner.getThirdPartyInfo();

                // 檢查：邀請期間任何一方小三變動都失效
                if (
                    !nextTP.status || !ownerTP.status
                    || nextTP.with !== ownerId
                    || ownerTP.with !== user.id
                ) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 雙方不是彼此的小三，邀請失效`)
                        .setEmbedFooter(interaction);

                    return await interaction.editReply({ embeds: [embed], components: [] });
                };

                // 檢查：邀請期間任何一方結婚都失效
                if (next.getMarryInfo().status || owner.getMarryInfo().status) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 你的要結婚對象已經有其他人了!`)
                        .setEmbedFooter(interaction);

                    return await interaction.editReply({ embeds: [embed], components: [] });
                };

                const now = Date.now();
                await Promise.all([
                    next.setMarryInfo({ status: true, with: ownerId, time: now }),
                    owner.setMarryInfo({ status: true, with: user.id, time: now }),

                    next.resetThirdPartyInfo(),
                    owner.resetThirdPartyInfo(),
                ]);

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_check} | 求婚成功`)
                    .setDescription(`<@${user.id}> 和 <@${ownerId}> 現在是夫妻拉`)
                    .setEmbedFooter(interaction);

                await interaction.editReply({ embeds: [embed], components: [] });
                break;
            }
            case "divorce": {
                let [given_spouseId = null] = otherCustomIDs;
                const selfId = user.id;
                /** @type {string | null} */
                let spouseId = given_spouseId;

                const [
                    /* discarded */,
                    self,
                    emoji_cross,
                ] = await Promise.all([
                    interaction.deferUpdate(),
                    load_rpg_data(user.id),
                    get_emoji("crosS", client),
                ]);

                const selfMarry = self.getMarryInfo();
                const selfTP = self.getThirdPartyInfo();

                if (!selfMarry.status && !selfTP.status) { // 你還沒有結過婚
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 你還沒有結過婚ㄝ`)
                        .setEmbedFooter(interaction);

                    return await interaction.editReply({ embeds: [embed] });
                };

                if (![selfMarry, selfTP].some(e => e.with === spouseId)) {
                    spouseId = selfMarry.with ?? selfTP.with ?? null;
                };

                if (!spouseId) throw new Error("Invalid spouse ID");

                const spouse = await load_rpg_data(spouseId);

                // ===== 分流：配偶離婚 vs 小三解除 =====
                const isDivorceSpouse = selfMarry.status && selfMarry.with === spouseId;
                const isDivorceTP = !isDivorceSpouse && selfTP.status && selfTP.with === spouseId;

                if (!isDivorceSpouse && !isDivorceTP) {
                    throw new Error("spouseId is neither spouse nor third party");
                };

                if (isDivorceTP) {
                    const spouseTP = spouse.getThirdPartyInfo();

                    const promises = [self.resetThirdPartyInfo()];
                    if (spouseTP.status && spouseTP.with === selfId) {
                        promises.push(spouse.resetThirdPartyInfo());
                    };
                    await Promise.all(promises);

                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_cross} | 歐不`)
                        .setDescription(`<@${selfId}> 和 <@${spouseId}> 的小三關係已經結束了 :((`)
                        .setEmbedFooter(interaction);

                    return await interaction.editReply({ embeds: [embed], components: [] });
                };

                // ===== 以下為「對配偶離婚」的邏輯 =====
                const spouseTP = spouse.getThirdPartyInfo();

                // 1. 收集候選（先收集，再 reset，避免 reset 後讀不到）
                const candidates = [];
                if (selfTP.status && selfTP.with) candidates.push({ ownerId: selfId, nextId: selfTP.with });
                if (spouseTP.status && spouseTP.with) candidates.push({ ownerId: spouseId, nextId: spouseTP.with });

                // 2. 重設結婚資訊，小三資訊保留，除非同意遷移到夫妻
                //                 這樣才可以直接換夫妻
                await Promise.all([
                    self.resetMarryInfo(), spouse.resetMarryInfo(),
                    // self.resetThirdPartyInfo(), spouse.resetThirdPartyInfo(),
                ]);

                // 3. 兩個 owner 搶同一個 next -> 全部作廢（保留你原本的防禦）
                const nextIds = candidates.map(c => c.nextId);
                if (new Set(nextIds).size !== nextIds.length) candidates.length = 0;

                // 4. 分類：已婚的只記 note，單身的發邀請
                const notes = [];
                const invites = [];

                for (const { ownerId, nextId } of candidates) {
                    const next = await load_rpg_data(nextId);

                    if (next.getMarryInfo().status) {
                        notes.push(`<@${nextId}> 已婚，無法和 <@${ownerId}> 結婚`);
                        continue;
                    };
                    invites.push({ ownerId, nextId });
                };

                // 5. 原訊息顯示離婚結果
                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_cross} | 歐不`)
                    .setDescription(
                        `<@${selfId}> 和 <@${spouseId}> 的婚姻關係已經結束了 :((` +
                        (notes.length ? `\n${notes.map(n => `-# ${n}`).join("\n")}` : "")
                    )
                    .setEmbedFooter(interaction);

                // 同時移除按鈕 (確定 和 取消)
                await interaction.editReply({ embeds: [embed], components: [] });

                // 6. 逐一發邀請（不自動結婚）
                for (const { ownerId, nextId } of invites) {
                    const inviteEmbed = new EmbedBuilder()
                        .setColor(embed_marry_color)
                        .setTitle("❤️ | 結婚邀請")
                        .setDescription(`<@${ownerId}> 剛剛離婚了，想和你 <@${nextId}> 結婚\n\n你願意嗎？`)
                        .setEmbedFooter(interaction);

                    const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
                        (new ActionRowBuilder()
                            .addComponents(
                                new ButtonBuilder()
                                    .setCustomId(`marry_accept_tp|${nextId}|${ownerId}`)
                                    .setLabel("我願意")
                                    .setEmoji("❤️")
                                    .setStyle(ButtonStyle.Success),
                                new ButtonBuilder()
                                    .setCustomId(`cancel|${nextId}`)
                                    .setLabel("拒絕")
                                    .setStyle(ButtonStyle.Danger),
                            ));

                    await interaction.followUp({
                        content: `<@${nextId}>`,
                        embeds: [inviteEmbed],
                        components: [row],
                        allowedMentions: { users: [nextId] },
                    });
                };

                break;
            }
            case "deny_betray": {
                const [secretlyDidUserId] = otherCustomIDs;
                const targetUserId = user.id;

                const [
                    o_rpg_data,
                    t_rpg_data,
                    emoji_cross,
                ] = await Promise.all([
                    load_rpg_data(secretlyDidUserId),
                    load_rpg_data(targetUserId),
                    get_emoji("crosS", client),
                ]);

                const o_TP_info = o_rpg_data.getThirdPartyInfo();
                const t_TP_info = t_rpg_data.getThirdPartyInfo();

                if (
                    !t_TP_info.status || t_TP_info.with !== secretlyDidUserId
                    || !o_TP_info.status || o_TP_info.with !== targetUserId
                ) {
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 你和他不是小三的關係`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${emoji_cross} | 歐不`)
                    .setDescription(
                        `<@${secretlyDidUserId}> 和 <@${targetUserId}> 的小三關係已經結束了 :((\n-# 被<@${targetUserId}> 拒絕ㄌ`
                    )
                    .setEmbedFooter(interaction);

                await Promise.all([
                    o_rpg_data.resetThirdPartyInfo(),
                    t_rpg_data.resetThirdPartyInfo(),
                    interaction.safeUpdate({ embeds: [embed], components: [] }),
                ]);
                break;
            }
            case "third_party_wanna_1": {
                // third_party_wanna_1: A 自己確認
                // B 的 id
                const [targetUserId] = otherCustomIDs;
                if (!targetUserId) throw new Error("Invalid target user id");

                const [
                    rpg_data,
                    t_rpg_data,
                ] = await Promise.all([
                    load_rpg_data(user.id),
                    load_rpg_data(targetUserId),
                ]);

                const rejected = await checkThirdPartyWanna(rpg_data, t_rpg_data, interaction, client);
                if (rejected) {
                    return await interaction.reply(rejected);
                };

                const original_reply = interaction.message;

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle("❤️真的嗎？")
                    .setEmbedFooter(interaction);

                const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
                    (new ActionRowBuilder()
                        .addComponents(
                            new ButtonBuilder()
                                .setCustomId(`third_party_wanna_2|${user.id}|${targetUserId}`)
                                .setEmoji("❤️")
                                .setLabel("真的啦！")
                                .setStyle(ButtonStyle.Success),
                            new ButtonBuilder()
                                .setCustomId(`cancel|${user.id}`)
                                .setLabel("ㄟ還是算了")
                                .setStyle(ButtonStyle.Danger),
                        ));

                /** @type {import("discord.js").InteractionReplyOptions & import("discord.js").InteractionUpdateOptions} */
                const options = {
                    embeds: [embed],
                    components: [row],
                };

                if (!original_reply.flags.has(MessageFlags.Ephemeral)) { // 在按按鈕的時候才出發「找小三」，所以不是Ephemeral
                    await interaction.safeUpdate({ components: [] }); // 把公開訊息的按鈕拔掉
                    await interaction.followUp({ // 另外發送一條Ephemeral的訊息
                        ...options,
                        flags: MessageFlags.Ephemeral,
                    });
                } else {
                    // 如果是Ephemeral，那就直接更新
                    await interaction.safeUpdate(options);
                };

                break;
            }
            case "third_party_wanna_2": {
                // third_party_wanna_2: 發一條 B 看得到的訊息
                // user.id:      A 的 id
                // targetUserId: B 的 id
                const [targetUserId] = otherCustomIDs;
                if (!targetUserId) throw new Error("Invalid target user id");

                const [
                    rpg_data,
                    t_rpg_data,
                ] = await Promise.all([
                    load_rpg_data(user.id),
                    load_rpg_data(targetUserId),
                ]);

                const rejected = await checkThirdPartyWanna(rpg_data, t_rpg_data, interaction, client);
                if (rejected) {
                    return await interaction.safeUpdate({
                        embeds: rejected.embeds,
                        components: [], // 原始訊息的 ephemeral 的按鈕拔掉
                    });
                };

                const aMarried = rpg_data.married;
                const bMarried = t_rpg_data.married;

                let title, desc;
                if (aMarried && bMarried) {
                    title = "❤️ | 有人想找你出軌";
                    desc = `${user.toString()} 想和你互相成為對方的小三...`;
                } else if (aMarried) {
                    // A 已婚、B 未婚：A 想包養 B
                    title = "❤️ | 有人想找你當小三";
                    desc = `${user.toString()} 想找你當他的小三...`;
                } else {
                    // A 未婚、B 已婚：A 想當 B 的小三
                    title = "❤️ | 有人想當你的小三";
                    desc = `${user.toString()} 想當你的小三...`;
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(title)
                    .setDescription(desc)
                    .setEmbedFooter(interaction);

                const row = /** @type {ActionRowBuilder<ButtonBuilder>} */
                    (new ActionRowBuilder()
                        .addComponents(
                            new ButtonBuilder()
                                .setCustomId(`third_party_confirm|${targetUserId}|${user.id}`)
                                .setLabel("我願意")
                                .setStyle(ButtonStyle.Success),

                            new ButtonBuilder()
                                .setCustomId(`cancel|${targetUserId}`)
                                .setLabel("拒絕")
                                .setStyle(ButtonStyle.Danger),
                        ));

                const response = await interaction.safeUpdate({ components: [] }); // 拔掉 A 的按鈕
                await response.delete();     // 刪除 Ephemeral 訊息
                await interaction.followUp({ // 公開給 B
                    content: `<@${targetUserId}>`,
                    embeds: [embed],
                    components: [row],
                    allowedMentions: {
                        users: [targetUserId],
                    },
                });
                break;
            }
            case "third_party_confirm": {
                // user.id:      B 的 id (按下 我願意 的人)
                // targetUserId: A 的 id (發起求婚/找小三 的一方)
                const [targetUserId] = otherCustomIDs;

                const [
                    rpg_data,   // B (現在按按鈕的人)
                    t_rpg_data, // A
                    emoji_check,
                ] = await Promise.all([
                    load_rpg_data(user.id),
                    load_rpg_data(targetUserId),
                    get_emoji("check", client),
                ]);

                const rejected = await checkThirdPartyWanna(rpg_data, t_rpg_data, interaction, client);
                if (rejected) {
                    return await interaction.safeUpdate({
                        embeds: rejected.embeds,
                        components: [],
                    });
                };

                const now = Date.now();
                /** @type {import("../../utils/config.ts").ThirdPartyInfo} */
                const o_newInfo = {
                    status: true,
                    with: targetUserId,
                    time: now,
                };

                /** @type {import("../../utils/config.ts").ThirdPartyInfo} */
                const t_newInfo = {
                    status: true,
                    with: user.id,
                    time: now,
                };

                const bMarried = rpg_data.married;
                const aMarried = t_rpg_data.married;

                let desc;
                if (aMarried && bMarried) {
                    desc = `${user.toString()} 和 <@${targetUserId}> 現在互為對方的小三`;
                } else if (bMarried) {
                    // B 已婚、A 未婚：B 有小三 A
                    desc = `${user.toString()} 現在有小三 <@${targetUserId}>`;
                } else if (aMarried) {
                    // A 已婚、B 未婚：A 有小三 B
                    desc = `<@${targetUserId}> 現在有小三 ${user.toString()}`;
                } else {
                    // 兩人皆未婚：理論上不該發生（checkThirdPartyWanna 已擋）
                    throw new Error("third_party_confirm reached with both unmarried");
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_marry_color)
                    .setTitle(`${emoji_check} | 關係成立`)
                    .setDescription(desc)
                    .setEmbedFooter(interaction);

                await Promise.all([
                    // 即使未結婚也會寫入小三記錄
                    rpg_data.setThirdPartyInfo(o_newInfo),   // A 有小三 B
                    t_rpg_data.setThirdPartyInfo(t_newInfo), // B 也出軌
                ]);

                await interaction.safeUpdate({ embeds: [embed], components: [] });
                break;
            }
            case "job_menu": {
                if (!interaction.isButton()) return;
                if (channel && !channel.isSendable()) return;

                const res = await run_rpg_command("job",
                    {
                        author: user,
                        channel,
                        guild,
                    },
                    {
                        bypass_rpg_check: true,
                        dm: channel?.isDMBased(),
                        mode: 1,
                    },
                );

                await interaction.safeUpdate({
                    ...res,
                    content: null,
                });

                break;
            }
            case "job_transfer": {
                const [emoji_job, delay_embed] = await Promise.all([
                    get_emoji("job", client),
                    job_delay_embed(user.id, interaction, client),
                ]);

                if (delay_embed) {
                    if (!interaction.deferred) await interaction.deferReply({ flags: MessageFlags.Ephemeral });

                    return await interaction.followUp({ embeds: [delay_embed], flags: MessageFlags.Ephemeral });
                } else {
                    const embed = new EmbedBuilder()
                        .setColor(embed_job_color)
                        .setTitle(`${emoji_job} | 請選擇你要轉職的職業`)
                        .setDescription("轉職後一個禮拜不能更動職業!")
                        .setEmbedFooter(interaction);

                    const rows = await choose_job_row(user.id);

                    return await interaction.safeUpdate({ embeds: [embed], components: rows });
                };
            }
            case "job_choose": {
                if (!interaction.isStringSelectMenu()) return;

                const job_id = interaction.values[0];
                const job_name = valid_job_id(job_id)
                    ? get_job_name(job_id, locale)
                    : job_id;

                /*
                const [emoji_job, delay_embed] = await Promise.all([
                    get_emoji("job", client),
                    job_delay_embed(user.id, interaction, client),
                ]);
                */

                // if (delay_embed) return await interaction.followUp({ embeds: [delay_embed], flags: MessageFlags.Ephemeral });

                const emoji_job = await get_emoji("job", client);

                const embed = new EmbedBuilder()
                    .setColor(embed_job_color)
                    .setTitle(`${emoji_job} | 確認轉職通知`)
                    .setDescription(`請確認將轉職為 ${job_name}，轉職後七天內不可更動！`)
                    .setEmbedFooter(interaction);

                const confirm_button = new ButtonBuilder()
                    .setCustomId(`job_confirm|${user.id}|${job_id}`)
                    .setLabel("我確定")
                    .setStyle(ButtonStyle.Danger);

                const row =
                    /** @type {ActionRowBuilder<ButtonBuilder>} */
                    (new ActionRowBuilder()
                        .addComponents(confirm_button));

                return await interaction.safeUpdate({ embeds: [embed], components: [row] });
            }
            case "job_confirm": {
                const [_, __, _job_id] = interaction.customId.split("|");
                const job_id = valid_job_id(_job_id)
                    ? _job_id
                    : null;

                const [emoji_job, delay_embed, rpg_data, inventory] = await Promise.all([
                    get_emoji("job", client),
                    job_delay_embed(user.id, interaction, client),
                    load_rpg_data(user.id),
                    load_inventory(user.id),
                ]);

                if (delay_embed) return await interaction.followUp({ embeds: [delay_embed], flags: MessageFlags.Ephemeral });

                const job_name = (job_id && valid_job_id(job_id) ? get_job_name(job_id, locale) : null) || job_id;

                if (job_id === "farmer") {
                    await inventory.add_item("wooden_hoe", 4);
                };

                const embed = new EmbedBuilder()
                    .setColor(embed_job_color)
                    .setTitle(`${emoji_job} | 成功轉職為 ${job_name}!`)
                    .setEmbedFooter(interaction);

                await Promise.all([
                    interaction.safeUpdate({ embeds: [embed], components: [] }),
                    rpg_data.set_job(job_id),
                ]);

                await set_cooldown(user.id, "job", new Date());

                break;
            }
            case "play-s": {
                if (
                    !guild
                    || !(interaction instanceof StringSelectMenuInteraction)
                ) break;

                if (isMusicPlayerLimitReached()) {
                    return await interaction.reply({
                        embeds: [await getMusicPlayerLimitEmbed(client, interaction)],
                        flags: MessageFlags.Ephemeral,
                    });
                };

                // 下拉式選單
                await interaction.deferUpdate();

                const queue = getQueue(guild.id);

                const vconnection = getVoiceConnection(guild.id);

                // 連接到語音頻道
                if (!vconnection) {
                    let voiceChannel = null;

                    if (interaction.member && 'voice' in interaction.member) {
                        const channel = interaction.member.voice?.channel;
                        if (channel && 'speakable' in channel) {
                            voiceChannel = channel;
                        };
                    };

                    if (!voiceChannel) return await interaction.followUp({
                        embeds: [await youHaveToJoinVC_Embed(interaction, client)],
                        flags: MessageFlags.Ephemeral,
                    });

                    const voiceConnection = joinVoiceChannel({
                        channelId: voiceChannel.id,
                        guildId: guild.id,
                        selfDeaf: true,
                        selfMute: false,
                        adapterCreator: guild.voiceAdapterCreator,
                    });

                    queue.setConnection(voiceConnection);
                    if (!(voiceChannel instanceof StageChannel)) queue.setVoiceChannel(voiceChannel);
                    if (channel && (
                        channel instanceof TextChannel
                        || channel instanceof ThreadChannel
                    )) queue.setTextChannel(channel);
                } else if (!queue.connection) { // 強制把機器犬拉進來可能會這樣
                    queue.setConnection(vconnection);

                    if (!queue.voiceChannel && vconnection.joinConfig.channelId) {
                        const vchannel = await get_channel(vconnection.joinConfig.channelId, guild);
                        if (vchannel instanceof VoiceChannel) {
                            queue.setVoiceChannel(vchannel);
                        };
                    };
                };

                if (!queue.textChannel
                    && channel
                    && (
                        channel instanceof TextChannel
                        || channel instanceof ThreadChannel
                    )) queue.setTextChannel(channel);

                queue.subscribe();

                const [trackSessionID, trackID] = interaction.values[0].split("|");
                const trackSessionEntry = client.musicTrackSession.get(trackSessionID);
                const trackSessionExpired = trackSessionEntry?.expiresAt !== undefined && trackSessionEntry.expiresAt <= Date.now();
                if (trackSessionExpired) {
                    client.musicTrackSession.delete(trackSessionID);
                };
                const trackSession = trackSessionEntry?.[trackID]?.[0];

                if (!trackSession || trackSessionExpired) {
                    const emoji_cross = await get_emoji("crosS", client);
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 音樂會話已過期`)
                        .setDescription(`請重新執行播放指令`)
                        .setEmbedFooter(interaction);

                    return await interaction.followUp({ content: "", embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                client.musicTrackSession.delete(trackSessionID);

                const { track, next, custom_track_name } = trackSession;

                if (custom_track_name) track.title = custom_track_name;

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

                const [embed, rows] = await getNowPlayingEmbed(queue, track, interaction, client, true);
                await interaction.editReply({ content: "", embeds: [embed], components: rows });

                break;
            }
            case "refresh": {
                const [feature, ...args] = otherCustomIDs;

                switch (feature) {
                    case "/info bot": {
                        const embed = await getBotInfoEmbed(locale, client);

                        await interaction.safeUpdate({ embeds: [embed] });
                        break;
                    }

                    case "/info message": {
                        const message_id = args[0];
                        const message = guild
                            ? await get_message_by_guild(guild, message_id)
                            : channel && await get_message_by_channel(channel, message_id);

                        if (!message) {
                            await interaction.followUp({
                                content: "找不到訊息，請確認訊息是否被刪除了。",
                                flags: MessageFlags.Ephemeral,
                            });

                            return;
                        };

                        const container = getMsgInfoContainer(message, locale);

                        await interaction.safeUpdate({
                            content: null,
                            components: [container],
                            flags: MessageFlags.IsComponentsV2,
                        });

                        break;
                    }

                    case "/info channel": {
                        if (!channel || (
                            channel instanceof ThreadChannel
                            || channel instanceof NewsChannel
                            || channel instanceof StageChannel
                        )) return;

                        const [embed, row] = await getChannelInfoEmbedRows(channel, locale);

                        await interaction.safeUpdate({
                            embeds: [embed],
                            components: [row],
                        });

                        break;
                    }

                    case "/farm info": {
                        const [embed, row] = await get_farm_info_embed(user, interaction, client);

                        await interaction.safeUpdate({ embeds: [embed], components: [row] });
                        break;
                    }

                    case "nowplaying": {
                        if (!interaction.guildId) break;
                        const queue = getQueue(interaction.guildId, true);

                        const notPlayingEmbed = await noMusicIsPlayingEmbed(queue, interaction, client);
                        if (notPlayingEmbed) {
                            return await interaction.safeUpdate({ content: "", embeds: [notPlayingEmbed] });
                        };

                        const [emoji_music, [embed, rows]] = await Promise.all([
                            get_emoji("music", client),
                            getNowPlayingEmbed(queue, null, interaction, client),
                        ]);

                        await interaction.safeUpdate({ content: `${emoji_music} | 正在播放`, embeds: [embed], components: rows });
                        break;
                    }

                    case "ping": {
                        const start = Date.now();

                        await interaction.deferUpdate();

                        const globalPing = Date.now() - start;

                        const embed = new EmbedBuilder()
                            .setColor(embed_default_color)
                            .addFields(
                                { name: '🔗 API延遲', value: `${client.ws.ping}ms` },
                                { name: '🌐 Global 全域延遲', value: `${globalPing}ms` }
                            )
                            .setEmbedFooter(interaction);

                        await interaction.editReply({ embeds: [embed] });
                        break;
                    }
                };

                break;
            }
            case "music": {
                const [feature, ...args] = otherCustomIDs;
                const [options = null] = args;

                const guildId = guild?.id;
                if (!guildId) return;

                const queue = getQueue(guildId);

                const notPlayingEmbed = await noMusicIsPlayingEmbed(queue, interaction, client);
                if (notPlayingEmbed && !["loop", "trending", "disconnect", "playbatch_continue", "playbatch_cancel"].includes(feature)) {
                    return await interaction.safeUpdate({ content: "", embeds: [notPlayingEmbed] });
                };

                switch (feature) {
                    case "pause": {
                        if (queue.isPaused()) {
                            const emoji_play = await get_emoji("play", client);

                            // 繼續播放
                            await Promise.all([
                                queue.unpause(),
                                interaction.safeUpdate({ content: `${emoji_play} | \`${user.username}\` 繼續播放音樂`, embeds: [] }),
                            ]);
                        } else {
                            const emoji_pause = await get_emoji("pause", client);

                            // 暫停播放
                            await Promise.all([
                                queue.pause(),
                                interaction.safeUpdate({ content: `${emoji_pause} | \`${user.username}\` 暫停了音樂`, embeds: [] }),
                            ]);
                        };

                        break;
                    }

                    case "skip": {
                        if (!queue.currentTrack) return;
                        const currentTrack = queue.currentTrack;

                        const emoji_skip = await get_emoji("skip", client);

                        await Promise.all([
                            queue.nextTrack(),
                            interaction.safeUpdate({ content: `${emoji_skip} | \`${user.username}\` 跳過了 \`${escapeMarkdown(currentTrack.title)}\``, embeds: [] }),
                        ]);

                        break;
                    }

                    case "shuffle": {
                        const emoji_shuffle = await get_emoji("shuffle", client);

                        await Promise.all([
                            queue.shuffle(),
                            interaction.safeUpdate({ content: `${emoji_shuffle} | \`${user.username}\` 隨機排序了音樂佇列`, embeds: [] }),
                        ]);

                        break;
                    }

                    case "loop": {
                        const currentLoopStatus = queue.loopStatus;
                        const emoji_loop = await get_emoji("loop", client);

                        /** @type {{ [k: number]: string }} */
                        const translate = {
                            [loopStatus.DISABLED]: "關閉",
                            [loopStatus.TRACK]: "單曲",
                            [loopStatus.ALL]: "全部",
                            [loopStatus.AUTO]: "自動推薦",
                        };

                        const nextLoopStatus = (currentLoopStatus + 1) > (Object.keys(loopStatus).length - 1) ? 0 : (currentLoopStatus + 1);

                        await Promise.all([
                            queue.setLoopStatus(nextLoopStatus),
                            interaction.safeUpdate({ content: `${emoji_loop} | \`${user.username}\` 把重複的狀態更改為 \`${translate[nextLoopStatus]}\` `, embeds: [] }),
                        ]);

                        break;
                    }

                    case "trending": {
                        switch (options) {
                            case "on": {
                                const emoji_trending = await get_emoji("trending", client);

                                await Promise.all([
                                    queue.setLoopStatus(loopStatus.AUTO),
                                    interaction.safeUpdate({ content: `${emoji_trending} | \`${user.username}\` 啟用了自動推薦功能，將會在歌曲結束後推薦下一首音樂` }),
                                ]);

                                break;
                            }

                            case "off": {
                                const emoji_trending = await get_emoji("trending", client);

                                await Promise.all([
                                    queue.setLoopStatus(loopStatus.DISABLED),
                                    interaction.safeUpdate({ content: `${emoji_trending} | \`${user.username}\` 關閉了自動推薦功能` }),
                                ]);

                                break;
                            }
                        };

                        break;
                    }

                    case "disconnect": {
                        const emoji_wumpusWave = await get_emoji("wumpusWave", client);

                        await Promise.all([
                            queue.destroy(),
                            interaction.safeUpdate({ content: `${emoji_wumpusWave} | \`${user.username}\` 讓我離開語音頻道`, embeds: [] }),
                        ]);

                        break;
                    }

                    case "page": {
                        if (typeof options !== "string") break;

                        const [embed, rows] = await getQueueListEmbedRow(queue, parseInt(options) ?? 1, interaction, client);

                        await interaction.safeUpdate({ content: "", embeds: [embed], components: rows });
                        break;
                    }

                    case "clear_queue": {
                        if (queue.tracks.length < 1) {
                            const emoji_cross = await get_emoji("crosS", client);

                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 佇列是空的`)
                                .setEmbedFooter(interaction);

                            return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                        };

                        queue.tracks.length = 0; // 清空佇列的列表

                        const emoji_bin = await get_emoji("bin", client);

                        await interaction.safeUpdate({
                            content: `${emoji_bin} | ${user.username} 清空了佇列`,
                            embeds: [],
                        });
                        break;
                    }

                    case "playbatch_continue": {
                        const [mode, total_amount_str, current_str = "0", sessionID] = args;
                        if (!isValidPlayBatchMode(mode)) throw new Error(`Invalid Mode: ${mode}`);

                        if (!mode || !total_amount_str || !sessionID) throw new Error("Not enough args");
                        const current = parseInt(current_str) || 0;
                        const total_amount = parseInt(total_amount_str) || 0;

                        const playbatchCache = mode === "url"
                            ? client.music_playbatch_cache_url
                            : client.music_playbatch_cache_file;
                        const requestedCache = playbatchCache.get(sessionID);

                        // 合法情況下 user.id 和 requestedCache.owner 是一樣的
                        // 所以這種情況只能是非法狀態
                        if (requestedCache && requestedCache.owner !== user.id) throw new Error("Invalid user");

                        if (!requestedCache || isPlayBatchCacheExpired(requestedCache)) {
                            playbatchCache.delete(sessionID);
                            void (mode === "url" ? forgetPlayBatchUrlSession(sessionID) : forgetPlayBatchFileSession(sessionID));
                            const emoji_cross = await get_emoji("crosS", client);

                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 會話已過期`)
                                .setEmbedFooter(interaction);

                            await interaction.safeUpdate({ content: "", embeds: [embed], components: [] });

                            break;
                        };

                        if (!getPlayBatchVoiceChannel(interaction)) {
                            await interaction.safeUpdate({
                                content: "",
                                embeds: [await youHaveToJoinVC_Embed(interaction, client)],
                                components: [],
                            });
                            break;
                        };

                        const modal = getPlayBatchModal(mode, total_amount, current, sessionID);
                        await interaction.showModal(modal);
                        break;
                    }

                    case "playbatch_cancel": {
                        const [mode, sessionID] = args;
                        if (!mode || !sessionID) throw new Error("Not enough args");
                        if (!isValidPlayBatchMode(mode)) throw new Error(`Invalid Mode: ${mode}`);

                        const playbatchCache = mode === "url"
                            ? client.music_playbatch_cache_url
                            : client.music_playbatch_cache_file;
                        const requestedCache = playbatchCache.get(sessionID);

                        if (requestedCache && requestedCache.owner !== user.id) throw new Error("Invalid user");

                        playbatchCache.delete(sessionID);
                        void (mode === "url" ? forgetPlayBatchUrlSession(sessionID) : forgetPlayBatchFileSession(sessionID));
                        const emoji_cross = await get_emoji("crosS", client);

                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 操作取消`)
                            .setEmbedFooter(interaction);

                        await interaction.safeUpdate({ content: null, embeds: [embed], components: [] });
                        break;
                    }
                };

                break;
            }
            case "cook": {
                const [sessionId] = otherCustomIDs;

                const session = client.cook_sessions.get(sessionId);
                if (!session) {
                    const emoji_cross = await get_emoji("crosS", client);

                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 烹飪會話已過期`)
                        .setDescription(`請重新執行烹飪指令`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                const {
                    userId,
                    recipe,
                    item_needed,
                    inputed_foods,
                    amount,
                    last_cook_time,
                } = session;

                if (user.id !== userId) {
                    const emoji_cross = await get_emoji("crosS", client);

                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 這不是你的烹飪會話`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                if (Date.now() - last_cook_time > cookSessionInactivityTTL) {
                    // 逾時：建立時已扣取食材與煤炭，須先退回，成功才刪除 session
                    // 刪除在退款前同步執行以防與 purge 競態重複退款；失敗時剝除已退回項目後保留 session 供重試

                    client.cook_sessions.delete(sessionId);
                    const refundResult = await attemptCookSessionRefund(session);

                    if (!refundResult.success && !refundResult.noRefundNeeded && !refundResult.invalid) {
                        if (refundResult.refunded.length > 0 && stripRefundedCookSession(session, refundResult.refunded)) {
                            client.cook_sessions.set(sessionId, session);

                            const emoji_cross = await get_emoji("crosS", client);
                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 退回失敗`)
                                .setDescription(`退回烹飪食材失敗，請稍後再試`)
                                .setEmbedFooter(interaction);

                            return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                        };

                        if (refundResult.refunded.length === 0 && refundResult.failed.some((entry) => entry && typeof entry.item === "string" && entry.item.length > 0 && typeof entry.amount === "number" && Number.isSafeInteger(entry.amount) && entry.amount > 0)) {
                            client.cook_sessions.set(sessionId, session);

                            const emoji_cross = await get_emoji("crosS", client);
                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 退回失敗`)
                                .setDescription(`退回烹飪食材失敗，請稍後再試`)
                                .setEmbedFooter(interaction);

                            return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                        };
                    };

                    if (refundResult.invalid) {
                        void forgetCookSession(sessionId);
                        const emoji_cross = await get_emoji("crosS", client);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 烹飪會話已過期`)
                            .setDescription(`請重新執行烹飪指令`)
                            .setEmbedFooter(interaction);
                        return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                    };

                    void forgetCookSession(sessionId);
                    const emoji_cross = await get_emoji("crosS", client);
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 烹飪會話已過期`)
                        .setDescription(`已退回烹飪所需的物品，請重新執行烹飪指令`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                const food_name = get_name_of_id(recipe.output);

                let burnt = false;
                const now = Date.now();
                const time_diff = now - last_cook_time;
                if (time_diff > cookBurntOverTime) {
                    burnt = getRandomBooleanWithWeight(cookBurntWeight);
                };

                if (burnt) {
                    const emoji_cross = await get_emoji("crosS", client);

                    const textDisplay = new TextDisplayBuilder()
                        .setContent(`** ${emoji_cross} | 烹飪失敗 **\n你的${food_name}燒焦了，下次炒快點！`)

                    const section = new SectionBuilder()
                        .addTextDisplayComponents(textDisplay)

                    client.cook_sessions.delete(sessionId);
                    void forgetCookSession(sessionId);
                    await interaction.safeUpdate({ components: [section] });

                    return;
                };

                session.cooked++;
                session.last_cook_time = Date.now();

                let container;
                let inventory;

                if (session.cooked >= cookClickAmount) {
                    [container, inventory] = await Promise.all([
                        getCookingResultContainer(recipe.output, amount, client),
                        load_inventory(user.id),
                    ]);

                    const output_item = recipe.output;

                    await Promise.all([
                        inventory.add_item(output_item, amount),
                        client.cook_sessions.delete(sessionId),
                    ]);
                    void forgetCookSession(sessionId);
                } else {
                    container = await getCookingContainer(inputed_foods, item_needed, user.id, sessionId, session.cooked, client);
                };

                await interaction.safeUpdate({
                    content: null,
                    components: [container],
                });

                break;
            }
            case "gbmi": {
                const [session_id] = otherCustomIDs;

                const session = client.cook_sessions.get(session_id);
                if (!session) {
                    const [emoji_cross, emoji_panic] = await get_emojis(["crosS", "panic"], client);

                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 退回失敗`)
                        .setDescription(`${emoji_panic} 會話已過期`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                if (user.id !== session.userId) {
                    const emoji_cross = await get_emoji("crosS", client);

                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 這不是你的會話`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                // 取消烹飪：建立時已扣取食材與煤炭，須先退回，成功才刪除 session
                // 刪除在退款前同步執行以防與 purge 競態重複退款；失敗時剝除已退回項目後保留 session 供重試

                client.cook_sessions.delete(session_id);
                const refundResult = await attemptCookSessionRefund(session);

                if (!refundResult.success && !refundResult.noRefundNeeded && !refundResult.invalid) {
                    if (refundResult.refunded.length > 0 && stripRefundedCookSession(session, refundResult.refunded)) {
                        client.cook_sessions.set(session_id, session);

                        const [emoji_cross, emoji_panic] = await get_emojis(["crosS", "panic"], client);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 退回失敗`)
                            .setDescription(`${emoji_panic} 退回烹飪食材失敗，請稍後再試`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                    };

                    if (refundResult.refunded.length === 0 && refundResult.failed.some((entry) => entry && typeof entry.item === "string" && entry.item.length > 0 && typeof entry.amount === "number" && Number.isSafeInteger(entry.amount) && entry.amount > 0)) {
                        client.cook_sessions.set(session_id, session);

                        const [emoji_cross, emoji_panic] = await get_emojis(["crosS", "panic"], client);
                        const embed = new EmbedBuilder()
                            .setColor(embed_error_color)
                            .setTitle(`${emoji_cross} | 退回失敗`)
                            .setDescription(`${emoji_panic} 退回烹飪食材失敗，請稍後再試`)
                            .setEmbedFooter(interaction);

                        return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                    };

                    // 剝除後無待退回項目或僅剩無法退款的項目：清除並記錄
                    void forgetCookSession(session_id);
                    const [emoji_cross, emoji_panic] = await get_emojis(["crosS", "panic"], client);
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 退回失敗`)
                        .setDescription(`${emoji_panic} 退回烹飪食材失敗，請稍後再試`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                if (refundResult.invalid) {
                    void forgetCookSession(session_id);

                    const [emoji_cross, emoji_panic] = await get_emojis(["crosS", "panic"], client);
                    const embed = new EmbedBuilder()
                        .setColor(embed_error_color)
                        .setTitle(`${emoji_cross} | 退回失敗`)
                        .setDescription(`${emoji_panic} 會話已過期`)
                        .setEmbedFooter(interaction);

                    return await interaction.reply({ embeds: [embed], components: [], flags: MessageFlags.Ephemeral });
                };

                void forgetCookSession(session_id);

                const items = session.item_needed
                    .map(item => {
                        const name = get_id_of_name(item.item);
                        const amount = item.amount;

                        return { name, amount };
                    });

                const [
                    /* discarded */,
                    /* discarded */,
                    emoji_check,
                ] = await Promise.all([
                    interaction.message.delete(),
                    interaction.deferReply({ flags: MessageFlags.Ephemeral }),
                    get_emoji("check", client),
                ]);

                const itemsStr = items
                    .map(({ name, amount }) => `${amount} 個 ${get_name_of_id(name)}`)
                    .join(", ");

                const textDisplay = new TextDisplayBuilder()
                    .setContent(`** ${emoji_check} | 成功取回 ${itemsStr} ** `);

                await interaction.followUp({ components: [textDisplay], flags: MessageFlags.IsComponentsV2 });

                break;
            }
            case "daily": {
                if (!guild) break;

                return await withLock("daily_sign", user.id, async () => {
                    const [emoji_calendar, rpg_data, prefix] = await Promise.all([
                        get_emoji("calendar", client),
                        load_rpg_data(user.id),
                        firstPrefix(guild.id),
                    ]);

                    const before = rpg_data.daily_msg;

                    const nowStatus = !before;

                    const changeToStatusText = nowStatus ? "開啟" : "關閉"

                    const embed = new EmbedBuilder()
                        .setColor(embed_sign_color)
                        .setTitle(`${emoji_calendar} | 成功${changeToStatusText}簽到訊息`)
                        .setDescription(
                            nowStatus
                                ? `當你到我們伺服器聊天簽到ㄉ時候，就會收到這個簽到訊息，如果要關閉這個訊息，請使用 \`${prefix}daily\` 或是點擊下方按鈕`
                                : `很抱歉這個私訊造成你的困擾，如果要再次打開這個訊息，請使用 \`${prefix}daily\` 或是點擊下方按鈕`
                        )
                        .setEmbedFooter(interaction);

                    const row =
                        /** @type {ActionRowBuilder<ButtonBuilder>} */
                        (new ActionRowBuilder()
                            .addComponents(
                                new ButtonBuilder() // 目前啟用，按按鈕就是停用: true -> enable
                                    .setCustomId(`daily|any|${nowStatus ? "disable" : "enable"}-dm`)
                                    .setLabel(`${nowStatus ? "不想" : "想"}收到機器犬的私訊ㄇ`)
                                    .setStyle(ButtonStyle.Secondary),
                            ));

                    await Promise.all([
                        rpg_data.setDailyInfo({
                            ...rpg_data.getDailyInfo(),
                            daily_msg: nowStatus,
                        }),
                        interaction.reply({ embeds: [embed], components: [row], flags: MessageFlags.Ephemeral }),
                    ]);
                });
            }
            case "fightjob": {
                if (!(interaction instanceof StringSelectMenuInteraction)) return;

                /** @type {string | null} */
                const givenJobId = interaction.values[0];

                const lang_none = get_lang_data(locale, "rpg", "fightjob.none"); // None 無
                const lang_transfer_to = get_lang_data(locale, "rpg", "fightjob.transfer_to"); // Successfully changed adventure job to | 成功轉職為

                const jobId = valid_fightjob_id(givenJobId)
                    ? givenJobId
                    : null;

                const fight_job_name = jobId
                    ? get_fightjob_name(jobId, locale) ?? lang_none
                    : lang_none;

                const rpg_data = await load_rpg_data(user.id);

                const embed = new EmbedBuilder()
                    .setColor(embed_default_color)
                    .setTitle(`${lang_transfer_to} ${fight_job_name}`)
                    .setEmbedFooter(interaction);

                await Promise.all([
                    rpg_data.set_fightjob(jobId),
                    interaction.safeUpdate({ content: "", embeds: [embed], components: [] }),
                ]);
                break;
            }
            case "autoeat": {
                const [subCommand, ...args] = otherCustomIDs;

                switch (subCommand) {
                    case "refresh": {
                        const components = await autoEatCommand({
                            user_id: user.id,
                            interaction,
                            client,
                        });
                        await interaction.safeUpdate({ components });

                        break;
                    }

                    case "toggle": {
                        const rpg_data = await load_rpg_data(user.id);

                        const enabled = rpg_data.autoeat;
                        const set_to = !enabled;

                        await rpg_data.set_autoeat(set_to);
                        const components = await autoEatCommand({
                            user_id: user.id,
                            interaction,
                            client,
                        });

                        await interaction.safeUpdate({ components, flags: MessageFlags.IsComponentsV2 });
                        break;
                    }

                    case "add_foods": {
                        if (!interaction.isButton()) return;

                        const [page_str = null] = args;
                        const page = (page_str ? parseInt(page_str) : 0) || 0;

                        const options = await selectAutoEatFoods(user.id, "add", locale, page);


                        if (page_str === null) { // 從 auto eat 面板執行，沒有翻過頁
                            await interaction.reply({ ...options, flags: MessageFlags.Ephemeral });
                        } else {
                            await interaction.safeUpdate(options);
                        };

                        break;
                    }

                    case "remove_foods": {
                        if (!interaction.isButton()) return;

                        const [page_str = null] = args;
                        const page = (page_str ? parseInt(page_str) : 0) || 0;

                        const options = await selectAutoEatFoods(user.id, "remove", locale, page);
                        if (page_str === null) { // 從 auto eat 面板執行，沒有翻過頁
                            await interaction.reply({ ...options, flags: MessageFlags.Ephemeral });
                        } else {
                            await interaction.safeUpdate(options);
                        };

                        break;
                    }

                    case "add_selected_food": {
                        if (!interaction.isStringSelectMenu()) return;

                        const food = interaction.values
                            .filter((item) => isFoodKey(item))[0];

                        if (!food) throw new Error("No Food Selected");

                        await addAutoEat(user.id, food);
                        await refreshAutoEatInteraction(interaction, locale, user, client, "add");
                        break;
                    }

                    case "remove_selected_food": {
                        if (!interaction.isStringSelectMenu()) return;

                        const food = interaction.values
                            .filter((item) => isFoodKey(item))[0];

                        if (!food) throw new Error("No Food Selected");

                        const itemExistsBefore = await removeAutoEat(user.id, food);
                        if (!itemExistsBefore) {
                            const lang_select_foods_not_exists = get_lang_data(locale, "autoeat", "select_foods.not_exists");
                            await interaction.reply({ content: lang_select_foods_not_exists, flags: MessageFlags.Ephemeral });
                        } else {
                            await refreshAutoEatInteraction(interaction, locale, user, client, "remove");
                        };
                        break;
                    }

                    case "show_change_order_button": {
                        if (!interaction.isButton()) return;
                        const [offset_str = "0"] = args;
                        const offset = parseInt(offset_str);

                        const lang_select_food = get_lang_data(locale, "autoeat", "order.select_food");
                        const lang_prev = get_lang_data(locale, "autoeat", "order.prev");
                        const lang_next = get_lang_data(locale, "autoeat", "order.next");
                        const lang_no_food_selected = get_lang_data(locale, "autoeat", "order.no_food_selected")
                        const lang_no_food_selected_desc = get_lang_data(locale, "autoeat", "order.no_food_selected_desc")

                        const eatOrder = await getAutoEatOrder(user.id);
                        if (!eatOrder.length) {
                            const emoji_cross = await get_emoji("crosS", client);
                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | ${lang_no_food_selected}`)
                                .setDescription(lang_no_food_selected_desc)
                                .setEmbedFooter(interaction);

                            return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                        };

                        const row = /** @type {ActionRowBuilder<StringSelectMenuBuilder>} */
                            (new ActionRowBuilder()
                                .addComponents(
                                    new StringSelectMenuBuilder()
                                        .setCustomId(`autoeat|${user.id}|show_change_order`)
                                        .addOptions(...eatOrder.map(food =>
                                            new StringSelectMenuOptionBuilder()
                                                .setLabel(get_name_of_id(food))
                                                .setValue(food),
                                        )),
                                ));

                        const prev_offset = (offset - 25) >= 0
                            ? offset - 25
                            : 0;

                        const next_offset = offset + 25;

                        const row2 = /** @type {ActionRowBuilder<ButtonBuilder>} */
                            (new ActionRowBuilder()
                                .addComponents(
                                    new ButtonBuilder()
                                        .setCustomId(`autoeat|${user.id}|show_change_order_button|${prev_offset}`)
                                        .setLabel(lang_prev)
                                        .setDisabled(offset === 0)
                                        .setEmoji("⬅️")
                                        .setStyle(ButtonStyle.Secondary),
                                    new ButtonBuilder()
                                        .setCustomId(`autoeat|${user.id}|show_change_order_button|${next_offset}`)
                                        .setLabel(lang_next)
                                        .setDisabled(!(eatOrder.length >= next_offset))
                                        .setEmoji("➡️")
                                        .setStyle(ButtonStyle.Secondary),
                                ));

                        const options = { content: lang_select_food, components: [row, row2] };

                        if (offset) {
                            await interaction.safeUpdate(options);
                        } else {
                            await interaction.reply({ ...options, flags: MessageFlags.Ephemeral });
                        };
                        break;
                    }

                    case "show_change_order": {
                        if (!interaction.isStringSelectMenu()) return;
                        const [offset_str = "0"] = args;
                        const offset = parseInt(offset_str);

                        const food = interaction.values
                            .filter(isFoodKey)[0];

                        if (!food) throw new Error("Invalid Food");

                        const eatOrder = await getAutoEatOrder(user.id);
                        const lang_choose_position = get_lang_data(locale, "autoeat", "order.choose_position", food);

                        /** @type {ActionRowBuilder<ButtonBuilder>[]} */
                        const rows = [];
                        /** @type {ActionRowBuilder<ButtonBuilder>} */
                        let currentRow = new ActionRowBuilder();
                        const amount = eatOrder.length;
                        const maxRows = 5;
                        const perRow = 5;

                        for (let i = offset + 1; i <= amount; i++) {
                            const button = new ButtonBuilder()
                                .setCustomId(`autoeat|${user.id}|change_order|${food}|${i}`)
                                .setLabel(i.toString())
                                .setStyle(ButtonStyle.Primary);

                            currentRow.addComponents(button);

                            // 每滿 5 顆就換行，或這是最後一顆按鈕時收尾
                            if (currentRow.components.length === perRow || i === amount) {
                                rows.push(currentRow);
                                currentRow = new ActionRowBuilder();
                            };

                            // 已達最大列數，且還沒處理完（留給下一頁 offset）
                            if (rows.length === maxRows && i < amount) break;
                        };

                        if (rows.length) {
                            await interaction.safeUpdate({ content: lang_choose_position, components: rows });
                        };
                        break;
                    }

                    case "change_order": {
                        if (!interaction.isButton()) return;
                        const [food, position_str] = args;
                        const position = parseInt(position_str);

                        if (!isFoodKey(food)) throw new Error("Invalid Food");
                        if (isNaN(position)) throw new Error("Invalid position");

                        await reorderAutoEat(user.id, food, position);

                        const [_, msg] = await Promise.all([
                            refreshAutoEatInteraction(interaction, locale, user, client),
                            interaction.safeUpdate({ content: "✅", components: [], embeds: [] }),
                        ]);
                        await msg.delete();
                        break;
                    }

                    case "select_can_feed": {
                        if (!interaction.isButton()) return;

                        const originalMessageId = interaction.message.id;

                        const options = await autoEat_selectCanFeed(user, originalMessageId, locale, client);
                        await interaction.reply({
                            ...options,
                            flags: MessageFlags.Ephemeral,
                        });
                        break;
                    }

                    case "can_feed_selected": {
                        if (!interaction.isStringSelectMenu()) return;

                        const [originalMessageId] = args;
                        const selectedIds = interaction.values;

                        // 再次檢查是否仍為夥伴
                        const partnerIds = await getPartnerIds(user.id);
                        const validIds = selectedIds.filter(id => partnerIds.includes(id));

                        await set_feed_settings(user.id, "can_feed", validIds);

                        const update_options = await autoEat_selectCanFeed(user, originalMessageId, locale, client);
                        await interaction.safeUpdate(update_options);

                        // 更新原本的 Auto Eat 訊息
                        try {
                            const originalMessage = await interaction.channel?.messages.fetch(originalMessageId);
                            if (originalMessage) {
                                const components = await autoEatCommand({
                                    user_id: user.id,
                                    interaction,
                                    client,
                                });
                                await originalMessage.edit({ components });
                            };
                        } catch { /* 忽略 */ }
                        break;
                    }

                    case "select_want_feed_by": {
                        if (!interaction.isButton()) return;

                        const originalMessageId = interaction.message.id;
                        const options = await autoEat_selectWantFeedBy(user, originalMessageId, locale, client);
                        await interaction.reply({
                            ...options,
                            flags: MessageFlags.Ephemeral,
                        });

                        break;
                    }

                    case "want_feed_by_selected": {
                        if (!interaction.isStringSelectMenu()) return;

                        const [originalMessageId] = args;
                        const selectedIds = interaction.values;

                        const partnerIds = await getPartnerIds(user.id);
                        const validIds = selectedIds.filter(id => partnerIds.includes(id));

                        await set_feed_settings(user.id, "want_feed_by", validIds);

                        const update_options = await autoEat_selectWantFeedBy(user, originalMessageId, locale, client);
                        await interaction.safeUpdate(update_options);

                        try {
                            const originalMessage = await interaction.channel?.messages.fetch(originalMessageId);
                            if (originalMessage) {
                                const components = await autoEatCommand({
                                    user_id: user.id,
                                    interaction,
                                    client,
                                });
                                await originalMessage.edit({ components });
                            };
                        } catch { /* 忽略 */ }
                        break;
                    }
                };

                break;
            }
            case "partner": {
                const [subcommand, ...args] = otherCustomIDs;

                switch (subcommand) {
                    case "accept": {
                        const [originalUserId] = args;

                        const [emoji_cross, originalUserPartner, userPartner] = await Promise.all([
                            get_emoji("crosS", client),
                            load_partner(originalUserId),
                            load_partner(user.id),
                        ]);

                        if (originalUserId === user.id) {
                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 你想成為你自己的夥伴?`)
                                .setEmbedFooter(interaction);

                            return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                        };

                        const userCurrentBoss = userPartner.getBoss();
                        if (userCurrentBoss) {
                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 你已經有其他夥伴了!`)
                                .setDescription(`目前的夥伴是 <@${userCurrentBoss}>`)
                                .setEmbedFooter(interaction);

                            return await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
                        };

                        if (!(originalUserPartner instanceof RPGPartner)) throw originalUserPartner;

                        const { ok, code, ps } = await originalUserPartner.addPartner(user.id);

                        if (!ok) {
                            switch (code) {
                                case 1: {
                                    const escaped_username = escapeMarkdown(user.username);

                                    const embed = new EmbedBuilder()
                                        .setColor(embed_error_color)
                                        .setTitle(`${emoji_cross} | ${escaped_username} 已經有其他夥伴了!`)
                                        .setDescription(`<@${ps}> 為他目前的夥伴`)
                                        .setEmbedFooter(interaction);

                                    await interaction.safeUpdate({ embeds: [embed] });

                                    break;
                                }
                            };
                            return;
                        };

                        const embed = new EmbedBuilder()
                            .setColor(embed_marry_color)
                            .setTitle("🐶 | 成功成為夥伴")
                            .setDescription(`你現在是 <@${originalUserId}> 的夥伴了`)
                            .setEmbedFooter(interaction);

                        await interaction.safeUpdate({
                            embeds: [embed],
                            components: [],
                        });
                        break;
                    }

                    case "list": {
                        const [targetUserId, pageStr = "0"] = args;

                        const targetUser = await get_user(targetUserId, client);
                        const page = parseInt(pageStr);
                        if (!targetUser || Number.isNaN(page)) return;
                        const { embed, row } = await getPartnerList(user, targetUser, guild, interaction, client, page);

                        await interaction.safeUpdate({ embeds: [embed], components: row ? [row] : [] });

                        break;
                    }
                };

                break;
            }
        };
    } catch (err) {
        const errorStack = util.inspect(err, { depth: null });

        const jump_url = get_message_jump_url(int);
        const msg = `處理訊息互動 ${interactionCategory} 時發生錯誤:\n${errorStack}`;

        logger.error(msg, jump_url ? { jump_url } : undefined);

        const loophole_embeds = await get_loophole_embed(err instanceof Error ? err : errorStack, int, client);

        if (!int.deferred || !int.replied) try {
            await int.deferReply({ flags: MessageFlags.Ephemeral });
        } catch {
            // 忽略任何錯誤 :D
        };

        try {
            await int.followUp({ embeds: loophole_embeds, flags: MessageFlags.Ephemeral });
        } catch {
            // 忽略任何錯誤 :D
        };
    } finally {
        if (locked) {
            client.lock.rpg_button.delete(user.id);
        };
    };
};