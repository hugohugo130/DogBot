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
}

async function purgeExpiredSessions(client: DogClient): Promise<number> {
    if (!client) return 0;

    let purged = 0;

    const ovenPurged = purgeByExpiry(client.oven_sessions, (entry) => isExpiredSession(entry));
    const smelterPurged = purgeByExpiry(client.smelter_sessions, (entry) => isExpiredSession(entry));
    const playbatchUrlPurged = purgeByExpiry(client.music_playbatch_cache_url, (entry) => isPlayBatchCacheExpired(entry));
    const playbatchFilePurged = purgeByExpiry(client.music_playbatch_cache_file, (entry) => isPlayBatchCacheExpired(entry));

    // 烹飪 session：無點擊逾時
    const cookPurged = purgeByExpiry(client.cook_sessions, (entry) => {
        return (
            !(
                typeof entry?.last_cook_time === "number"
                && Number.isFinite(entry.last_cook_time)
            )
            || Date.now() - entry.last_cook_time > cookSessionInactivityTTL
        );
    });

    // 選歌 session：無持久化，僅刪除
    purged += purgeByExpiry(client.musicTrackSession, (entry) => isExpiredSession(entry)).length;

    purged += ovenPurged.length;
    purged += smelterPurged.length;
    purged += playbatchUrlPurged.length;
    purged += playbatchFilePurged.length;
    purged += cookPurged.length;

    await Promise.all([
        executeForget(forgetOvenSession, ovenPurged),
        executeForget(forgetSmelterSession, smelterPurged),
        executeForget(forgetPlayBatchUrlSession, playbatchUrlPurged),
        executeForget(forgetPlayBatchFileSession, playbatchFilePurged),
        executeForget(forgetCookSession, cookPurged),
    ]);

    return purged;
};

export {
    purgeExpiredSessions,
};
