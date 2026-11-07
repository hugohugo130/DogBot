import {
    FileUploadBuilder,
    LabelBuilder,
    ModalBuilder,
    SlashCommandBuilder,
    TextInputBuilder,
    TextInputStyle,
    type Snowflake,
} from "discord.js";

import type {
    Slash,
} from "../../utils/types.d.ts";
import {
    MusicTrack,
} from "../../utils/music/music.js";

export interface PlayBatchCache {
    owner: Snowflake,
    tracks: MusicTrack[]
};

// 每個 Modal 最多 5 個 Components
export const componentsPerModal = 5;

function getDataAmountPerBlank(mode: "file"): 10;
function getDataAmountPerBlank(mode: "url"): 1;
function getDataAmountPerBlank(mode: Mode): 10 | 1;
function getDataAmountPerBlank(mode: Mode) {
    return mode === "file"
        ? 10 // File - 一個 FileUploadBuilder 最多 10 個檔案
        : 1  // URL  - 一個 TextInputBuilder 當然只填 1 個 URL
};

const supported_mode = [
    "url",
    "file"
] as const;

export function isValidMode(str: string): str is Mode {
    return supported_mode.some(e => e === str);
};

export function getComponentCount(mode: Mode, total: number, current: number) {
    const remain = Math.max(0, total - current);
    if (remain <= 0) return 0;
    return Math.min(
        componentsPerModal,
        Math.ceil(remain / getDataAmountPerBlank(mode)),
    );
};

type Mode = typeof supported_mode[number];

export function getPlayBatchModal(
    mode: Mode,
    total_amount: number,
    current: number = 0,
    sessionID: string = "",
) {
    const remain = Math.max(0, total_amount - current);
    if (remain <= 0) throw new Error("No remaining items");

    const amount = getComponentCount(mode, total_amount, current);

    const title = mode === "url"
        ? "URL"
        : "File";

    const modal = new ModalBuilder()
        .setCustomId(`music_playbatch|${mode}|${total_amount}|${current}|${sessionID}`)
        .setTitle(title)

    switch (mode) {
        case "url": {
            for (let i = 0; i < amount; i++) {
                const input = new TextInputBuilder()
                    .setCustomId(`url_${i}`)
                    .setMinLength(8)
                    .setStyle(TextInputStyle.Short)
                    .setPlaceholder(`https://example.com/...`)
                    .setRequired(true);

                const label = new LabelBuilder()
                    .setLabel(`URL ${i + 1}`)
                    .setTextInputComponent(input);

                modal.addLabelComponents(label);
            };
            break;
        }

        case "file": {
            const maxFilesPerBlank = getDataAmountPerBlank("file");

            for (let i = 0; i < amount; i++) {
                const file_count = Math.min(
                    maxFilesPerBlank,
                    remain - i * maxFilesPerBlank,
                );

                const fileUpload = new FileUploadBuilder()
                    .setCustomId(`file_${i}`)
                    .setMinValues(1)
                    .setMaxValues(file_count)
                    .setRequired(true);

                const label = new LabelBuilder()
                    .setLabel(`Drop ${file_count} files - batch ${i + 1}`)
                    .setFileUploadComponent(fileUpload)

                modal.addLabelComponents(label);
            };
            break;
        }
    };

    return modal;
};

export const PlayBatchSlash: Slash<["guild"]> = {
    builder: new SlashCommandBuilder()
        .setName("playbatch")
        .setNameLocalizations({
            "zh-CN": "批量播放",
            "zh-TW": "批次播放"
        })
        .setDescription("Bulk queue music from multiple URLs or audio files")
        .setDescriptionLocalizations({
            "zh-CN": "批量将多个音乐链接或音频文件加入队列",
            "zh-TW": "批次將多個音樂連結或音訊檔案加入佇列"
        })
        .addStringOption(option => // mode
            option.setName("mode")
                .setNameLocalizations({
                    "zh-CN": "模式",
                    "zh-TW": "模式",
                })
                .setDescription("Source type: URL or File")
                .setDescriptionLocalizations({
                    "zh-CN": "来源类型： 链接或档案",
                    "zh-TW": "來源類型：連結或檔案",
                })
                .setChoices(
                    { // URL (url)
                        name: "URL",
                        name_localizations: {
                            "zh-CN": "链接",
                            "zh-TW": "連結"
                        },
                        value: "url",
                    },
                    { // File (file)
                        name: "File",
                        name_localizations: {
                            "zh-CN": "文件",
                            "zh-TW": "檔案"
                        },
                        value: "file",
                    },
                )
                .setRequired(true)
        )
        .addIntegerOption(option => // amount
            option.setName("amount")
                .setNameLocalizations({
                    "zh-CN": "数量",
                    "zh-TW": "數量",
                })
                .setDescription("Number of URLs or audio files (Defaults to 2)")
                .setDescriptionLocalizations({
                    "zh-CN": "链接或音频文件的数量 (默认为 2)",
                    "zh-TW": "連結或音訊檔案的數量 (預設為 2)",
                })
                .setMinValue(1)
                .setMaxValue(50)
                .setRequired(false),
        ),
    allowedContext: ["guild"],
    stage: "beta",

    async execute(interaction) {
        const { options } = interaction;

        const mode = options.getString("mode", true) as Mode;
        const amount = options.getInteger("amount", false) ?? 2;

        const modal = getPlayBatchModal(mode, amount);

        await interaction.showModal(modal);
    },
};
