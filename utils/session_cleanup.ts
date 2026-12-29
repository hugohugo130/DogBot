import {
    cookSessionInactivityTTL,
} from "./config.ts";
import {
    isPlayBatchCacheExpired,
} from "../slashcmd/music/playbatch.ts";
import {
    forgetCookSession,
    forgetOvenSession,
    forgetSmelterSession,
    forgetPlayBatchUrlSession,
    forgetPlayBatchFileSession,
} from "./session_persistence.ts";
import {
    load_inventory,
} from "./db/rpg.ts";
import {
    get_id_of_name,
    type ItemKey,
} from "./rpg.ts";
import {
    get_logger,
} from "./logger.js";
import type DogClient from "./customs/client.js";

const logger = get_logger();

function isExpiredSession(
    entry:
        | { expiresAt?: number }
        | null
        | undefined
): boolean {
    return (
        !(
            typeof entry?.expiresAt === "number"
            && Number.isFinite(entry.expiresAt)
        )
        || (
            entry?.expiresAt !== undefined
            && entry.expiresAt <= Date.now()
        )
    );
};

function purgeByExpiry<T>(collection: Map<string, T>, predicate: (value: T) => boolean): string[] {
    if (!collection) return [];
    const purged: string[] = [];
    for (const [key, value] of collection.entries()) {
        if (predicate(value)) {
            collection.delete(key);
            purged.push(key);
        };
    };

    return purged;
};

async function executeForget(forget: (id: string) => Promise<void>, ids: string[]): Promise<void> {
    await Promise.all(ids.map((id) => forget(id).catch(() => { })));
};

type CookRefundEntry = {
    item: ItemKey;
    amount: number;
};

type CookSessionRefundResult = {
    success: boolean;
    noRefundNeeded: boolean;
    invalid: boolean;
    refunded: CookRefundEntry[];
    failed: CookRefundEntry[];
};

function isValidCookRefundEntry(entry: unknown): entry is CookRefundEntry {
    return (
        !!entry
        && typeof entry === "object"
        && typeof (entry as { item?: unknown }).item === "string"
        && (entry as { item: string }).item.length > 0
        && typeof (entry as { amount?: unknown }).amount === "number"
        && Number.isSafeInteger((entry as { amount: number }).amount)
        && (entry as { amount: number }).amount > 0
    );
};

function isCookSessionRefundInvalid(session: unknown): boolean {
    return (
        !session
        || typeof session !== "object"
        || typeof (session as { userId?: unknown }).userId !== "string"
        || !(session as { userId: string }).userId
    );
};

// 嘗試退回 cook session 已扣取的物品（含煤炭）逐項執行；
// 成功者記入 refunded，失敗者記入 failed，呼叫端據此決定是否刪除 session
export async function attemptCookSessionRefund(session: unknown): Promise<CookSessionRefundResult> {
    if (isCookSessionRefundInvalid(session)) {
        return {
            success: false,
            noRefundNeeded: false,
            invalid: true,
            refunded: [],
            failed: [],
        };
    };

    const item_needed = (session as { item_needed?: unknown }).item_needed;
    if (!Array.isArray(item_needed) || item_needed.length === 0) {
        return {
            success: true,
            noRefundNeeded: true,
            invalid: false,
            refunded: [],
            failed: [],
        };
    };

    const validEntries = item_needed.filter(isValidCookRefundEntry);
    const invalidEntries = item_needed.filter((entry) => !isValidCookRefundEntry(entry));

    if (invalidEntries.length > 0 && validEntries.length === 0) {
        return {
            success: false,
            noRefundNeeded: false,
            invalid: true,
            refunded: [],
            failed: invalidEntries as CookRefundEntry[],
        };
    };

    let inventory;
    try {
        inventory = await load_inventory((session as { userId: string }).userId);
    } catch (err) {
        logger.error(`烹飪退款載入背包失敗: ${err instanceof Error ? err.message : String(err)}`);
        return {
            success: false,
            noRefundNeeded: false,
            invalid: false,
            refunded: [],
            failed: validEntries,
        };
    };

    const refunded: CookRefundEntry[] = [];
    const failed: CookRefundEntry[] = [...(invalidEntries as CookRefundEntry[])];

    for (const entry of validEntries) {
        try {
            await inventory.add_item(get_id_of_name(entry.item), entry.amount);
            refunded.push(entry);
        } catch (err) {
            logger.error(`烹飪退款失敗（${entry.item} x${entry.amount}）: ${err instanceof Error ? err.message : String(err)}`);
            failed.push(entry);
        };
    };

    return {
        success: failed.length === 0,
        noRefundNeeded: false,
        invalid: false,
        refunded,
        failed,
    };
};

// 剝除已成功退回的項目，避免重試時重複退款回傳剝除後是否仍有待退回的合法項目
export function stripRefundedCookSession(session: unknown, refunded: CookRefundEntry[]): boolean {
    if (!session || typeof session !== "object") return false;

    const normalizedRefunded = new Set(refunded.map((entry) => `${get_id_of_name(entry.item)}\u0000${entry.amount}`));

    const filterEntries = (entries: unknown): unknown => {
        if (!Array.isArray(entries)) return entries;
        return entries.filter((entry) => {
            if (!isValidCookRefundEntry(entry)) return true;
            return !normalizedRefunded.has(`${get_id_of_name(entry.item)}\u0000${entry.amount}`);
        });
    };

    if (refunded.length > 0) {
        (session as { item_needed?: unknown }).item_needed = filterEntries((session as { item_needed?: unknown }).item_needed);
        (session as { inputed_foods?: unknown }).inputed_foods = filterEntries((session as { inputed_foods?: unknown }).inputed_foods);
    };

    const remaining = (session as { item_needed?: unknown }).item_needed;
    return Array.isArray(remaining) && remaining.some(isValidCookRefundEntry);
};

export async function purgeExpiredSessions(client: DogClient): Promise<number> {
    if (!client) return 0;

    let purged = 0;

    const ovenPurged = purgeByExpiry(client.oven_sessions, (entry) => isExpiredSession(entry));
    const smelterPurged = purgeByExpiry(client.smelter_sessions, (entry) => isExpiredSession(entry));
    const playbatchUrlPurged = purgeByExpiry(client.music_playbatch_cache_url, (entry) => isPlayBatchCacheExpired(entry));
    const playbatchFilePurged = purgeByExpiry(client.music_playbatch_cache_file, (entry) => isPlayBatchCacheExpired(entry));

    // 選歌 session：無持久化，僅刪除
    purged += purgeByExpiry(client.musicTrackSession, (entry) => isExpiredSession(entry)).length;

    purged += ovenPurged.length;
    purged += smelterPurged.length;
    purged += playbatchUrlPurged.length;
    purged += playbatchFilePurged.length;

    await Promise.all([
        executeForget(forgetOvenSession, ovenPurged),
        executeForget(forgetSmelterSession, smelterPurged),
        executeForget(forgetPlayBatchUrlSession, playbatchUrlPurged),
        executeForget(forgetPlayBatchFileSession, playbatchFilePurged),
    ]);

    // 烹飪 session：建立時已扣取食材與煤炭，清除前須先退回
    // 先同步刪除（claim）以防與按鈕互動競態重複退款；退款成功才 forget，
    // 失敗時剝除已退回項目後保留 session 供下次 purge 重試
    const cookEntries = [...(client.cook_sessions?.entries() ?? [])].filter(([_, entry]) => (
        !(
            typeof entry?.last_cook_time === "number"
            && Number.isFinite(entry.last_cook_time)
        )
        || Date.now() - (entry?.last_cook_time as number) > cookSessionInactivityTTL
    ));
    for (const [key] of cookEntries) {
        client.cook_sessions.delete(key);
    };

    for (const [key, session] of cookEntries) {
        const result = await attemptCookSessionRefund(session);
        if (result.success || result.noRefundNeeded || result.invalid) {
            await forgetCookSession(key).catch(() => { });
            purged += 1;
            continue;
        };

        if (result.refunded.length > 0) {
            if (stripRefundedCookSession(session, result.refunded)) {
                // 仍有待退回項目：保留剝除後的 session 供重試
                client.cook_sessions.set(key, session);
                logger.error(`烹飪 session 退款未完成，已保留待重試（${key}）`);
                continue;
            };
            // 剝除後無待退回項目：清除並記錄
            await forgetCookSession(key).catch(() => { });
            logger.error(`烹飪 session 退款失敗，已清除（${key}）`);
            continue;
        };

        if (result.failed.some(isValidCookRefundEntry)) {
            // 退款未成功且仍有合法待退回項目：保留 session 供重試
            client.cook_sessions.set(key, session);
            logger.error(`烹飪 session 退款失敗，已保留待重試（${key}）`);
            continue;
        };

        // 僅剩無法退款的項目：清除並記錄
        await forgetCookSession(key).catch(() => { });
        logger.error(`烹飪 session 退款失敗，已清除（${key}）`);
    };

    return purged;
};
