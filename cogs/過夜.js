import {
    Events,
    VoiceChannel,
} from "discord.js";
import {
    joinVoiceChannel,
    getVoiceConnection,
} from "@discordjs/voice";

import {
    get_logger,
} from "../utils/logger.js";
import {
    getQueue,
} from "../utils/music/music.js";
import {
    VCJoinConfig,
} from "../utils/discord.ts";

const logger = get_logger();

const channels = !global.isBeta ? [
    // release
    ["1422545977226690683", "1456132424042807427"], // 過夜
    ["1479354643476779131", "1479354647259910148"],
    ["953638043846320158", "1365629151188484176"],
] : [
    // beta
    ["1422545977226690683", "1456132424042807427"], // 過夜
];

const name = Events.ClientReady;
const once = true;

/**
 * @param {import("../utils/customs/client.js").DogClient} client
 */
const execute = async function (client) {
    for (const [guildID, channelID] of channels) {
        try {
            const guild = await client.guilds.fetch(guildID);
            if (!guild) continue;

            const voiceChannel = await guild.channels.fetch(channelID);
            if (!(voiceChannel instanceof VoiceChannel)) continue;

            const queue = getQueue(guildID, true);

            const connection = getVoiceConnection(guildID)
                ?? joinVoiceChannel(VCJoinConfig(voiceChannel, guild));

            queue.setVoiceChannel(voiceChannel);
            queue.setConnection(connection);
            queue.set247(true);

            logger.info(`✅ Joined voice channel ${voiceChannel.name}`);
        } catch {
            // lazy...
        };
    };
};

export { name, once, execute };