import {
    cookSessionInactivityTTL,
} from "./config.ts";
import {
    isPlayBatchCacheExpired,
} from "../slashcmd/music/playbatch.ts";
import type DogClient from "./customs/client.js";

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

function purgeByExpiry<T>(collection: Map<string, T>, predicate: (value: T) => boolean): number {
    if (!collection) return 0;
    let count = 0;
    for (const [key, value] of collection.entries()) {
        if (predicate(value)) {
            collection.delete(key);
            count++;
        };
    };

    return count;
};

export function purgeExpiredSessions(client: DogClient): number {
    if (!client) return 0;

    let purged = 0;

    purged += purgeByExpiry(client.oven_sessions, (entry) => isExpiredSession(entry));
    purged += purgeByExpiry(client.smelter_sessions, (entry) => isExpiredSession(entry));
    purged += purgeByExpiry(client.musicTrackSession, (entry) => isExpiredSession(entry));
    purged += purgeByExpiry(client.music_playbatch_cache_url, (entry) => isPlayBatchCacheExpired(entry));
    purged += purgeByExpiry(client.music_playbatch_cache_file, (entry) => isPlayBatchCacheExpired(entry));

    // 烹飪 session：無點擊逾時
    purged += purgeByExpiry(client.cook_sessions, (entry) => {
        return (
            !(
                typeof entry?.last_cook_time === "number"
                && Number.isFinite(entry.last_cook_time)
            )
            || Date.now() - entry.last_cook_time > cookSessionInactivityTTL
        );
    });

    // gbmi：關聯的 cook session 已不存在（已過期或已刪除）時一併刪除
    purged += purgeByExpiry(client.gbmi_sessions, (entry) => {
        return !!entry?.cookSessionId && !client.cook_sessions?.has(entry.cookSessionId);
    });

    return purged;
};
