import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonInteraction,
    ContextMenuCommandBuilder,
    ContextMenuCommandInteraction,
    ChatInputCommandInteraction as djsChatInputCommandInteraction,
    Interaction,
    Message,
    PermissionFlagsBits,
    SlashCommandBuilder,
    SlashCommandOptionsOnlyBuilder,
    SlashCommandSubcommandBuilder,
    SlashCommandSubcommandsOnlyBuilder,
    StringSelectMenuBuilder,
} from "discord.js";

import {
    RPGData,
} from "./db/tables.ts";
import {
    MockMessage,
    rpg_commands,
} from "../cogs/rpg/msg_handler.js";
import {
    failed,
    type ProbKey,
} from "./config.ts";
import EmbedBuilder from "./customs/embedBuilder.js";
import type DogClient from "./customs/client.js";

// #region [Interactions]

export type PermissionTexts = Exclude<keyof typeof PermissionFlagsBits, "ManageEmojisAndStickers">

export type ChatInputCommandInteraction = ChatInputCommandInteractionFromContext<AllowedContextTuple>;

export type ValidInteraction =
    | Interaction
    | ChatInputCommandInteraction;

export enum CommandCategory {
    "General",
    "Music",
    "RPG",
    "Special",
    "Dev",
};

// #region [Slash]

// 允許的 context (組合使用元組聯合)
type AllowedContextTuple = ("dm" | "guild")[]

type WithNonNull<
    T,
    K extends keyof T,
> = T & { [P in K]-?: NonNullable<T[P]> };

type WithNull<
    T,
    K extends keyof T,
> = T & { [P in K]: null };

// 根據 context 推斷 interaction 的 guild 屬性
type ChatInputCommandInteractionFromContext<C extends AllowedContextTuple> =
    C extends readonly ["dm"]
    ? WithNull<djsChatInputCommandInteraction, "guild" | "guildId">
    : C extends readonly ["guild"]
    ? WithNonNull<djsChatInputCommandInteraction, "guild" | "guildId">
    : djsChatInputCommandInteraction;

export type ButtonExecutor = (
    interaction: ButtonInteraction,
    args?: string[],
) => PromiseLike<unknown>;

export type SlashExecutor<C extends AllowedContextTuple = AllowedContextTuple> = (
    interaction: ChatInputCommandInteractionFromContext<C>,
    client: DogClient,
) => PromiseLike<unknown>;

interface BaseSlash<C extends AllowedContextTuple = AllowedContextTuple> {
    builder: SlashCommandBuilder | SlashCommandSubcommandBuilder | SlashCommandOptionsOnlyBuilder | SlashCommandSubcommandsOnlyBuilder;
    stage: "beta" | "stable" | "owner" | "admin";
    allowedContext: C;
    music?: boolean;
    alias?: string[];
    category?: CommandCategory;
    subCommands?: Record<string, SlashExecutor<C>>;
    permissions?: {
        bot?: PermissionTexts[];
        user?: PermissionTexts[];
    };
    execute: SlashExecutor<C>;
}

// Slash 聯合型別：至少要有 execute 或 subCommands 之一
export type Slash<C extends AllowedContextTuple = AllowedContextTuple> =
    | (BaseSlash<C> & Required<Pick<BaseSlash<C>, "execute">>)
    | (BaseSlash<C> & Required<Pick<BaseSlash<C>, "subCommands">>);

// #endregion [Slash]

// #region [Context Menus]
type ContextMenuExecutor = (
    interaction: ContextMenuCommandInteraction,
    client: DogClient,
) => PromiseLike<unknown>;

export type ContextMenu = {
    builder: ContextMenuCommandBuilder,
    execute: ContextMenuExecutor,
};

// #endregion [Context Menus]

// #endregion [Interactions]

// #region [RPG]

export type JobNames =
    | "fisher"
    | "pharmacist"
    | "farmer"
    | "cook"
    | "miner"
    | "herder"
    | "blacksmith"
    | "lumberjack";

export type FightJobNames =
    | "soldier"
    | "magician"
    | "ninja"
    | "tank";

type SuccessItem = Exclude<ProbKey, (typeof failed)[number]>;

type RPGCmdCheckNeedArgFunction =
    (client: DogClient, userId: string) => Promise<boolean> | boolean;

interface RPGCmdArgument {
    client: DogClient;
    message: Message | MockMessage;
    rpg_data?: RPGData;
    args: string[];
    mode: 0 | 1;
    random_item?: RandomItem
};

type CommandGuideUsage = {
    name: string,
    value: string,
};

type RPGCmdFunction =
    ({ client, message, rpg_data, args, mode, random_item }: RPGCmdArgument)
        => Promise<Message | object | null | void>;

export interface RandomItem {
    item: SuccessItem;
    amount: number;
};

export type RandomResult =
    | { failed: true; item: (typeof failed)[number]; amount: number }
    | { failed: false; item: SuccessItem; amount: number };

export type RPGCommand = [string, RPGCmdFunction, RPGCmdCheckNeedArgFunction | boolean];

export type ValidGuideCategory =
    | "general"
    | "music"
    | "rpg"
    | "special"
    | "dev";

export interface CommandGuide {
    emoji: string,
    desc: string,
    usage: CommandGuideUsage[],
    format: string,
};

export interface RPGHandlerRespondArgs {
    embeds?: EmbedBuilder[];
    components?: (ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>)[];
    content?: string;
};

export type RPGHandlerReturn =
    | RPGHandlerRespondArgs
    | Message
    | MockMessage
    | Record<string, never>
    | null
    | void;

type OmittableGuideRPGCommands =
    | "help";

type HelpKeys = ValidGuideCategory;
export type HelpCommands =
    Record<HelpKeys, Record<string, CommandGuide>>
    & {
        rpg: Record<Exclude<keyof typeof rpg_commands, OmittableGuideRPGCommands>, CommandGuide>
    };

// #endregion [RPG]

// #region [General]

export type ValueOf<T> = T[keyof T];

// #endregion [General]

// #region [Music]

export interface AudioFileData {
    id: string;
    title: string;
    url: string;
    duration: number;
    thumbnail: string | null;
    author: string;
    source: string;
    useStream: boolean;
};

export interface FixedAudioFileData {
    id: string;
    title: string;
    url: string;
    duration: number;
    thumbnail: string | null;
    author: string;
    source: string;
    useStream: boolean;
};

// #endregion [Music]

// #region [Logger]

export type loggerManagerId =
    | "default"
    | "log"
    | "nodc";

// #endregion [Logger]
