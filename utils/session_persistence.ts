import {
    readFile,
    writeFile,
    rename,
    unlink,
} from "node:fs/promises";
import {
    randomUUID,
} from "node:crypto";

import {
    get_logger,
} from "./logger.js";
import {
    cookClickAmount,
    cookSessionInactivityTTL,
    type MusicTrackData,
} from "./config.ts";
import {
    join_temp_folder,
} from "./file.js";
import {
    isFoodKey,
    bake,
    cook,
    smeltable_recipe,
    type ItemKey,
} from "./rpg.ts";
import {
    MusicTrack,
} from "./music/music.js";
import {
    isPlayBatchCacheExpired,
    type PlayBatchCache,
} from "../slashcmd/music/playbatch.ts";
import type {
    DogClient,
    CookSession,
    OvenBakeSession,
    SmelterSession,
} from "./customs/client.js";
import {
    SessionWriteTracker,
} from "./session_write_tracker.ts";

const sessionWriteTracker = new SessionWriteTracker();

const logger = get_logger();

type PlayBatchKind =
    | "playbatch_url"
    | "playbatch_file";

type SessionKind =
    | "cook"
    | "oven"
    | "smelter"
    | PlayBatchKind;

const FILE_NAMES: Record<SessionKind, string> = {
    cook: "cook_sessions.json",
    oven: "oven_sessions.json",
    smelter: "smelter_sessions.json",
    playbatch_url: "playbatch_url.json",
    playbatch_file: "playbatch_file.json",
};

type SessionFileData = {
    snapshotAt: unknown;
    sessions: Record<string, object>;
};

type PersistedPlayBatchCache = {
    owner: string;
    tracks: MusicTrackData[];
    updatedAt: number;
};

const errorDetail = (err: unknown): string =>
    err instanceof Error
        ? err.stack ?? err.message
        : String(err);

const isPositiveInt = (value: unknown): boolean =>
    typeof value === "number"
    && Number.isSafeInteger(value)
    && value > 0;

const isSessionFileData = (obj: unknown): obj is SessionFileData =>
    !!obj
    && typeof obj === "object"
    && (Object.hasOwn(obj, "sessions"));


// 所有檔案寫入（保存 / 刪除 / 恢復後回寫）共用同一條寫入鏈，避免併發覆寫。
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueueWrite(task: () => Promise<unknown>): Promise<unknown> {
    const run = writeQueue.then(task, task);
    writeQueue = run.catch(() => { });
    return run;
};

async function sessionFilePath(kind: SessionKind): Promise<string> {
    return await join_temp_folder(FILE_NAMES[kind]);
};

async function atomicWriteJson(path: string, data: unknown): Promise<void> {
    const serialized = JSON.stringify(data);
    if (typeof serialized !== "string") throw new Error("無法序列化 session 快照");
    const tmpPath = `${path}.tmp-${randomUUID()}`;

    try {
        await writeFile(tmpPath, serialized);
        await rename(tmpPath, path);
    } catch (err) {
        await unlink(tmpPath).catch(() => { });
        throw err;
    };
};

async function destroyFile(path: string): Promise<void> {
    try {
        await unlink(path);
    } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
    };
};

async function readSessionFile(kind: SessionKind): Promise<SessionFileData | null> {
    const path = await sessionFilePath(kind);
    try {
        const parsed: unknown = JSON.parse(await readFile(path, "utf8"));
        if (!isSessionFileData(parsed)) return null;

        const data = parsed;
        if (!data.sessions || typeof data.sessions !== "object") return null;

        return data;
    } catch {
        return null;
    };
};

function isValidItemNeed(value?: {
    item: ItemKey;
    amount: number;
}[]): boolean {
    if (!Array.isArray(value)) return false;

    return value.every((candidate) => {
        if (!candidate || typeof candidate !== "object") return false;

        return (
            typeof candidate.item === "string"
            && typeof candidate.amount === "number"
            && Number.isSafeInteger(candidate.amount)
            && candidate.amount > 0
        );
    });
};

// ===================== 保存 =====================

async function writeSessionFile(kind: SessionKind, sessions: Record<string, unknown>): Promise<void> {
    if (Object.keys(sessions).length === 0) {
        if (sessionWriteTracker.shouldSkip(kind, null)) return;
        await destroyFile(await sessionFilePath(kind));
        sessionWriteTracker.record(kind, null);
        return;
    };

    const serialized = JSON.stringify(sessions);
    if (sessionWriteTracker.shouldSkip(kind, serialized)) return;

    await atomicWriteJson(await sessionFilePath(kind), {
        snapshotAt: Date.now(),
        sessions,
    });
    sessionWriteTracker.record(kind, serialized);
};

function filterCookSessions(collection: Map<string, CookSession>): Record<string, CookSession> {
    const out: Record<string, CookSession> = {};
    for (const [id, entry] of collection.entries()) {
        if (
            !entry
            || typeof entry.last_cook_time !== "number"
            || !Number.isFinite(entry.last_cook_time)
        ) continue;

        // 不以 TTL 過濾：過期但尚未成功退款的 session 必須保留，交由 purge 退款後移除
        out[id] = entry;
    };

    return out;
};

function filterByExpiry<T extends { expiresAt?: number }>(collection: Map<string, T>): Record<string, T> {
    const now = Date.now();
    const out: Record<string, T> = {};
    for (const [id, entry] of collection.entries()) {
        if (
            !entry
            || typeof entry.expiresAt !== "number"
            || !Number.isFinite(entry.expiresAt)
            || entry.expiresAt <= now
        ) continue;

        out[id] = entry;
    };

    return out;
};

function filterPlayBatch(collection: Map<string, PlayBatchCache>): Record<string, PersistedPlayBatchCache> {
    const out: Record<string, PersistedPlayBatchCache> = {};
    for (const [id, entry] of collection.entries()) {
        if (isPlayBatchCacheExpired(entry)) continue;
        out[id] = {
            owner: entry.owner,
            tracks: (entry.tracks ?? []).map((track) => track.toJSON()),
            updatedAt: entry.updatedAt,
        };
    };

    return out;
};

async function saveCookSessions(client: DogClient): Promise<void> {
    if (!client?.cook_sessions) return;
    try {
        await enqueueWrite(async () => {
            await writeSessionFile("cook", filterCookSessions(client.cook_sessions));
        });
    } catch (err) {
        logger.error(`保存 cook session 失敗: ${errorDetail(err)}`);
    };
};

async function saveOvenSessions(client: DogClient): Promise<void> {
    if (!client?.oven_sessions) return;
    try {
        await enqueueWrite(async () => {
            await writeSessionFile("oven", filterByExpiry(client.oven_sessions));
        });
    } catch (err) {
        logger.error(`保存 oven session 失敗: ${errorDetail(err)}`);
    };
};

async function saveSmelterSessions(client: DogClient): Promise<void> {
    if (!client?.smelter_sessions) return;
    try {
        await enqueueWrite(async () => {
            await writeSessionFile("smelter", filterByExpiry(client.smelter_sessions));
        });
    } catch (err) {
        logger.error(`保存 smelter session 失敗: ${errorDetail(err)}`);
    };
};

async function savePlayBatchUrlSessions(client: DogClient): Promise<void> {
    if (!client?.music_playbatch_cache_url) return;
    try {
        await enqueueWrite(async () => {
            await writeSessionFile("playbatch_url", filterPlayBatch(client.music_playbatch_cache_url));
        });
    } catch (err) {
        logger.error(`保存 playbatch(url) session 失敗: ${errorDetail(err)}`);
    };
};

async function savePlayBatchFileSessions(client: DogClient): Promise<void> {
    if (!client?.music_playbatch_cache_file) return;
    try {
        await enqueueWrite(async () => {
            await writeSessionFile("playbatch_file", filterPlayBatch(client.music_playbatch_cache_file));
        });
    } catch (err) {
        logger.error(`保存 playbatch(file) session 失敗: ${errorDetail(err)}`);
    };
};

async function saveAllSessions(client: DogClient): Promise<void> {
    await Promise.all([
        saveCookSessions(client),
        saveOvenSessions(client),
        saveSmelterSessions(client),
        savePlayBatchUrlSessions(client),
        savePlayBatchFileSessions(client),
    ]);
};

// ===================== 刪除（終端狀態） =====================

async function forgetSession(kind: SessionKind, sessionId: string): Promise<void> {
    if (!sessionId || typeof sessionId !== "string") return;
    try {
        await enqueueWrite(async () => {
            const path = await sessionFilePath(kind);
            const data = await readSessionFile(kind);
            if (!data || !Object.hasOwn(data.sessions, sessionId)) return;
            delete data.sessions[sessionId];

            if (Object.keys(data.sessions).length) {
                await atomicWriteJson(path, data);
                sessionWriteTracker.record(kind, JSON.stringify(data.sessions));
            } else {
                await destroyFile(path);
                sessionWriteTracker.record(kind, null);
            };
        });
    } catch (err) {
        logger.error(`刪除 ${kind} session 快照失敗: ${errorDetail(err)}`);
    }
};

const forgetCookSession = (sessionId: string): Promise<void> => forgetSession("cook", sessionId);
const forgetOvenSession = (sessionId: string): Promise<void> => forgetSession("oven", sessionId);
const forgetSmelterSession = (sessionId: string): Promise<void> => forgetSession("smelter", sessionId);
const forgetPlayBatchUrlSession = (sessionId: string): Promise<void> => forgetSession("playbatch_url", sessionId);
const forgetPlayBatchFileSession = (sessionId: string): Promise<void> => forgetSession("playbatch_file", sessionId);

// ===================== 恢復 =====================

function isValidCookEntry(entry: unknown): entry is CookSession {
    if (!entry || typeof entry !== "object") return false;
    const candidate = entry as Partial<CookSession>;
    const recipe = candidate.recipe;
    return (
        typeof candidate.userId === "string"
        && candidate.userId.length > 0
        && typeof candidate.last_cook_time === "number"
        && Number.isFinite(candidate.last_cook_time)
        && isPositiveInt(candidate.amount)
        && typeof candidate.cooked === "number"
        && Number.isSafeInteger(candidate.cooked)
        && candidate.cooked >= 0
        && candidate.cooked <= cookClickAmount
        && isValidItemNeed(candidate.item_needed)
        && isValidItemNeed(candidate.inputed_foods)
        && recipe !== null
        && typeof recipe === "object"
        && isFoodKey(recipe.output)
        && cook.some((cookEntry) => cookEntry.output === recipe.output)
    );
};

async function restoreCookSessions(client: DogClient): Promise<void> {
    if (!client?.cook_sessions) return;
    const data = await readSessionFile("cook");
    if (!data) return;

    const snapshotAt = data.snapshotAt;
    if (typeof snapshotAt !== "number" || !Number.isFinite(snapshotAt)) {
        await enqueueWrite(async () => {
            await destroyFile(await sessionFilePath("cook"));
            sessionWriteTracker.record("cook", null);
        });

        logger.warn("cook 快照缺少有效 snapshotAt，已清除");
        return;
    };

    let restored = 0;
    let dropped = false;
    for (const [id, entry] of Object.entries(data.sessions)) {
        if (!isValidCookEntry(entry)) {
            dropped = true;
            continue;
        };

        // 快照時已過期的 session 保留原時間戳，讓 purge 立即退款；
        // 未過期的才重置時間戳，避免重啟後 session 立刻過期
        if (snapshotAt - entry.last_cook_time <= cookSessionInactivityTTL) {
            entry.last_cook_time = Date.now();
        };
        client.cook_sessions.set(id, entry);
        restored++;
    };

    if (dropped) {
        await enqueueWrite(async () => {
            if (restored) {
                await atomicWriteJson(await sessionFilePath("cook"), {
                    snapshotAt,
                    sessions: Object.fromEntries(client.cook_sessions.entries()),
                });
                sessionWriteTracker.record("cook", JSON.stringify(Object.fromEntries(client.cook_sessions.entries())));
            } else {
                await destroyFile(await sessionFilePath("cook"));
                sessionWriteTracker.record("cook", null);
            };
        });
    };

    if (restored) logger.warn(`已恢復 ${restored} 個 cook session`);
    if (dropped) logger.warn("已丟棄不合規 / 已逾期的 cook session");
};

async function restoreOvenSessions(client: DogClient): Promise<void> {
    if (!client?.oven_sessions) return;
    const data = await readSessionFile("oven");
    if (!data) return;

    let restored = 0;
    let dropped = false;
    for (const [id, entry] of Object.entries(data.sessions)) {
        const candidate = entry as Partial<OvenBakeSession> | null;
        const invalid = !candidate || typeof candidate.userId !== "string" || !candidate.userId
            || typeof candidate.expiresAt !== "number" || !Number.isFinite(candidate.expiresAt) || candidate.expiresAt <= Date.now()
            || !isFoodKey(candidate.item_id as string) || !bake[candidate.item_id as never]
            || !isPositiveInt(candidate.amount) || !isPositiveInt(candidate.coal_amount)
            || !isValidItemNeed(candidate.item_need);

        if (invalid) {
            dropped = true;
            continue;
        };

        client.oven_sessions.set(id, candidate as OvenBakeSession);
        restored++;
    };

    if (dropped) {
        await enqueueWrite(async () => {
            if (restored) {
                await atomicWriteJson(await sessionFilePath("oven"), {
                    snapshotAt: data.snapshotAt,
                    sessions: Object.fromEntries(client.oven_sessions.entries()),
                });
                sessionWriteTracker.record("oven", JSON.stringify(Object.fromEntries(client.oven_sessions.entries())));
            } else {
                await destroyFile(await sessionFilePath("oven"));
                sessionWriteTracker.record("oven", null);
            };
        });
    };

    if (restored) logger.warn(`已恢復 ${restored} 個 oven session`);
    if (dropped) logger.warn("已丟棄不合規 / 已逾期的 oven session");
};

async function restoreSmelterSessions(client: DogClient): Promise<void> {
    if (!client?.smelter_sessions) return;
    const data = await readSessionFile("smelter");
    if (!data) return;

    let restored = 0;
    let dropped = false;
    for (const [id, entry] of Object.entries(data.sessions)) {
        const candidate = entry as Partial<SmelterSession> | null;
        const recipe = candidate && typeof candidate.item_id === "string"
            ? smeltable_recipe.find((recipe) => recipe.input.item === candidate.item_id)
            : undefined;

        const amount = candidate?.amount;
        const expected = recipe && candidate && typeof amount === "number" && Number.isSafeInteger(amount) && amount > 0
            ? [
                { item: candidate.item_id, amount: recipe.input.amount * amount },
                { item: "coal", amount: Math.ceil(amount / 2) },
            ]
            : null;

        const itemNeed = candidate?.item_need;
        const itemNeedMatches = (
            expected !== null
            && Array.isArray(itemNeed)
            && itemNeed.length === expected.length
            && expected.every((need) => itemNeed.some((candidateNeed) => candidateNeed.item === need.item && candidateNeed.amount === need.amount))
        );

        if (!candidate || typeof candidate.userId !== "string" || !candidate.userId
            || typeof candidate.expiresAt !== "number" || !Number.isFinite(candidate.expiresAt) || candidate.expiresAt <= Date.now()
            || !recipe || !itemNeedMatches) {
            dropped = true;
            continue;
        };

        client.smelter_sessions.set(id, candidate as SmelterSession);
        restored++;
    };

    if (dropped) {
        await enqueueWrite(async () => {
            if (restored) {
                await atomicWriteJson(await sessionFilePath("smelter"), {
                    snapshotAt: data.snapshotAt,
                    sessions: Object.fromEntries(client.smelter_sessions.entries()),
                });
                sessionWriteTracker.record("smelter", JSON.stringify(Object.fromEntries(client.smelter_sessions.entries())));
            } else {
                await destroyFile(await sessionFilePath("smelter"));
                sessionWriteTracker.record("smelter", null);
            };
        });
    };

    if (restored) logger.warn(`已恢復 ${restored} 個 smelter session`);
    if (dropped) logger.warn("已丟棄不合規 / 已逾期的 smelter session");
};

async function restorePlayBatchSessions(client: DogClient, kind: PlayBatchKind): Promise<void> {
    const collection = kind === "playbatch_url"
        ? client?.music_playbatch_cache_url
        : client?.music_playbatch_cache_file;
    if (!collection) return;

    const data = await readSessionFile(kind);
    if (!data) return;

    let restored = 0;
    let dropped = false;
    for (const [id, entry] of Object.entries(data.sessions)) {
        const candidate = entry as Partial<PlayBatchCache> | null;
        if (!candidate || typeof candidate.owner !== "string" || !candidate.owner || isPlayBatchCacheExpired(candidate as PlayBatchCache)) {
            dropped = true;
            continue;
        };

        const tracks = Array.isArray(candidate.tracks) ? candidate.tracks : [];
        const reconstructed: MusicTrack[] = [];
        for (const track of tracks) {
            if (!track || typeof track !== "object" || !("id" in track) || !("title" in track) || typeof (track as { id?: unknown }).id !== "string" || typeof (track as { title?: unknown }).title !== "string") {
                dropped = true;
                continue;
            };

            try {
                reconstructed.push(new MusicTrack(track as MusicTrackData));
            } catch {
                dropped = true;
            };
        };

        if (!reconstructed.length && tracks.length) {
            dropped = true;
            continue;
        };

        collection.set(id, {
            owner: candidate.owner,
            tracks: reconstructed,
            updatedAt: candidate.updatedAt as number,
        });
        restored++;
    };

    if (dropped) {
        await enqueueWrite(async () => {
            if (restored) {
                await atomicWriteJson(await sessionFilePath(kind), {
                    snapshotAt: data.snapshotAt,
                    sessions: Object.fromEntries([...collection.entries()].map(([entryId, entry]) => [entryId, {
                        owner: entry.owner,
                        tracks: entry.tracks.map((track) => track.toJSON()),
                        updatedAt: entry.updatedAt,
                    }])),
                });
                sessionWriteTracker.record(kind, JSON.stringify(Object.fromEntries([...collection.entries()].map(([entryId, entry]) => [entryId, {
                    owner: entry.owner,
                    tracks: entry.tracks.map((track) => track.toJSON()),
                    updatedAt: entry.updatedAt,
                }]))));
            } else {
                await destroyFile(await sessionFilePath(kind));
                sessionWriteTracker.record(kind, null);
            };
        });
    };

    if (restored) logger.warn(`已恢復 ${restored} 個 playbatch(${kind === "playbatch_url" ? "url" : "file"}) session`);
    if (dropped) logger.warn(`已丟棄不合規 / 已逾期的 playbatch(${kind === "playbatch_url" ? "url" : "file"}) session`);
};

const restorePlayBatchUrlSessions = (client: DogClient): Promise<void> => restorePlayBatchSessions(client, "playbatch_url");
const restorePlayBatchFileSessions = (client: DogClient): Promise<void> => restorePlayBatchSessions(client, "playbatch_file");

async function restoreAllSessions(client: DogClient): Promise<void> {
    await Promise.all([
        restoreCookSessions(client),
        restoreOvenSessions(client),
        restoreSmelterSessions(client),
        restorePlayBatchUrlSessions(client),
        restorePlayBatchFileSessions(client),
    ]);
};

export {
    saveCookSessions,
    saveOvenSessions,
    saveSmelterSessions,
    savePlayBatchUrlSessions,
    savePlayBatchFileSessions,
    saveAllSessions,
    forgetCookSession,
    forgetOvenSession,
    forgetSmelterSession,
    forgetPlayBatchUrlSession,
    forgetPlayBatchFileSession,
    restoreCookSessions,
    restoreOvenSessions,
    restoreSmelterSessions,
    restorePlayBatchUrlSessions,
    restorePlayBatchFileSessions,
    restoreAllSessions,
};
