import util from "node:util";
import {
    Events,
    Message,
    type MessageCreateOptions,
    type MessageReplyOptions,
} from "discord.js";

import {
    get_logger,
} from "../utils/logger.js";
import {
    get_message_jump_url,
} from "../utils/discord.ts";
import {
    get_loophole_embed,
} from "../utils/rpg.ts";
import {
    embed_default_color,
} from "../utils/config.ts";
import EmbedBuilder from "../utils/customs/embedBuilder.js";
import type DogClient from "../utils/customs/client.js";

type MessageOptions = MessageCreateOptions & MessageReplyOptions;

const logger = get_logger();

export const name = Events.MessageCreate;

export const execute = async function (
    client: DogClient,
    message: Message
): Promise<void> {
    try {
        if (
            !client.user
            || message.content !== `<@${client.user.id}>`
            || message.embeds.length
            || message.components.length
        ) return;

        const InfoEmbed = new EmbedBuilder()
            .setColor(embed_default_color)
            .setDescription(`
**${client.name}**
🐶 我是一隻狗狗，我會在伺服器裡為大家服務！

————————————

作者: happyhugoe
我又在 <t:${Math.floor((client.readyTimestamp || 0) / 1000)}:R> 的時候復活了！
哈狗使用discord.js做出這個機器人，但如果變熱門的話記憶體應該會炸掉吧
-# ~~別想了不會變熱門~~
`)
            .setFooter({ text: `在 ${(await client.getAllGuilds()).length} 個伺服器裡為大家服務 :D` })
            .setEmbedAuthor(client);

        const responseData: MessageOptions = {
            embeds: [InfoEmbed],
        };

        if (message.channel.isSendable())
            await message.channel.send(responseData);
        else
            await message.reply(responseData);
    } catch (err) {
        const errorStack = util.inspect(err, { depth: null });
        if (errorStack.includes("Missing Access")) return;

        const jump_url = get_message_jump_url(message);
        const msg = `處理tag訊息時發生錯誤: ${errorStack}`;

        logger.error(msg, jump_url ? { jump_url } : undefined);

        await message.reply({ embeds: await get_loophole_embed(err instanceof Error ? err : errorStack, null, client) });
    };
};
