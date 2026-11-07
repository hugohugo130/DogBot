import {
    AttachmentBuilder,
    GuildMember,
    SlashCommandBuilder,
} from "discord.js";

import type {
    Slash,
} from "../../utils/types.d.ts";
import {
    fromWingdings,
    toWingdings,
} from "../../utils/wingdings.ts";

type Mode =
    | "to_wingdings"
    | "from_wingdings";

function containsChinese(str: string): boolean {
    // The 'u' flag is mandatory to enable Unicode support
    const chineseRegex = /\p{Script=Han}/u;
    return chineseRegex.test(str);
};

export const WingdingsSlash: Slash = {
    builder: new SlashCommandBuilder()
        .setName("wingdings")
        .setNameLocalizations({
            "zh-CN": "wingdings",
            "zh-TW": "wingdings"
        })
        .setDescription("Translate your text to Wingdings Language or vice versa")
        .setDescriptionLocalizations({
            "zh-CN": "将文本转换为 Wingdings 语言，或相反（只有英语！）",
            "zh-TW": "將文字轉換為 Wingdings 語言，或相反（只有英文！）"
        })
        .addStringOption(option => // text
            option.setName("text")
                .setNameLocalizations({
                    "zh-CN": "文本",
                    "zh-TW": "文字",
                })
                .setDescription("The text to be translated")
                .setDescriptionLocalizations({
                    "zh-CN": "要转换的文本（仅支持英文）",
                    "zh-TW": "要轉換的文字（僅支援英文）",
                })
                .setMinLength(1)
                .setMaxLength(6000)
                .setRequired(true)
        )
        .addStringOption(option => // mode
            option.setName("mode")
                .setNameLocalizations({
                    "zh-CN": "模式",
                    "zh-TW": "模式",
                })
                .setDescription("Translation direction")
                .setDescriptionLocalizations({
                    "zh-CN": "翻译方向",
                    "zh-TW": "翻譯方向",
                })
                .setChoices(...[
                    {
                        name: "To Wingdings",
                        name_localizations: {
                            "zh-CN": "转换为 Wingdings",
                            "zh-TW": "轉換為 Wingdings",
                        },
                        value: "to_wingdings",
                    },
                    {
                        name: "From Wingdings",
                        name_localizations: {
                            "zh-CN": "从 Wingdings 转换",
                            "zh-TW": "從 Wingdings 轉換",
                        },
                        value: "from_wingdings",
                    },
                ])
                .setRequired(true),
        ),
    allowedContext: ["dm", "guild"],
    stage: "beta",

    async execute(interaction) {
        const { options, member } = interaction;

        const text = options.getString("text", true);
        const mode = options.getString("mode", true) as Mode;
        const func = mode === "from_wingdings"
            ? fromWingdings
            : toWingdings;

        const translated = func(text);
        const border = (
            member instanceof GuildMember
            && member.presence?.clientStatus?.mobile
        )
            ? "`"
            : "```";

        let content = `
原文字：
${border}${text}${border}
翻譯結果：
`.trim();
        const files: AttachmentBuilder[] = [];

        if (text.length > 500) {
            const attachment = new AttachmentBuilder(
                Buffer.from(text, "utf-8"),
                { name: "message.txt" },
            );

            files.push(attachment);
        } else {
            content += `\n${border}${translated}${border}`;
        };

        if (containsChinese(text)) {
            content += "\n-# Wingdings不支援中文，只有數字、英文字母 和符號";
        };

        await interaction.reply({
            content,
            files,
        });
    },
};
