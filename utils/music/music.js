import util from "util";
import axios from "axios";
import {
    createAudioResource,
    createAudioPlayer,
    joinVoiceChannel,
    getVoiceConnection,
    AudioPlayerStatus,
    VoiceConnection,
    AudioPlayer,
    StreamType,
    AudioResource,
    PlayerSubscription,
    VoiceConnectionStatus,
    entersState,
} from "@discordjs/voice";
import {
    fileTypeFromBuffer,
} from "file-type";
import {
    PassThrough,
    Readable,
} from "node:stream";
import {
    spawn,
    exec as callbackExec,
} from "node:child_process";
import {
    IncomingMessage,
} from "node:http";
import {
    createHash,
} from "node:crypto";
import {
    join as pathJoin,
} from "node:path";
import {
    mkdir as fsMkdir,
    rename as fsRename,
    rm as fsRm,
    stat as fsStat,
    readdir as fsReaddir,
    writeFile as fsWriteFile,
    open as fsOpen,
} from "node:fs/promises";
import {
    Collection,
    VoiceChannel,
    Guild,
    BaseInteraction,
} from "discord.js";

import {
    musicSearchEngine,
    embed_error_color,
    embed_default_color,
    MUSIC_CACHE_DIR,
    MUSIC_CACHE_INDEX_PATH,
    MUSIC_DOWNLOAD_MAX_BYTES,
    MUSIC_CACHE_MAX_BYTES,
    MUSIC_CACHE_TTL_MS,
    MUSIC_CACHE_SWEEP_INTERVAL_MS,
} from "../config.ts";
import {
    get_emoji,
} from "../rpg.ts";
import {
    get_logger,
} from "../logger.js";
import {
    get_guild,
    get_channel,
    get_me,
    VCJoinConfig,
} from "../discord.ts";
import {
    formatMinutesSeconds,
} from "../timestamp.js";
import {
    generateSessionId,
    generateUUID,
} from "../random.js";
import {
    createWriteStream,
} from "../file.js";
import {
    asleep,
} from "../sleep.js";
import {
    isMusicQueueFull,
} from "./queue_cap.ts";
import {
    createPinnedLookup,
    resolveSafeURL,
} from "../ssrf.ts";
import {
    isOnline,
    waitForOnline,
} from "../online.ts";
import EmbedBuilder from "../customs/embedBuilder.js";
import DogClient from "../customs/client.js";

const logger = get_logger();

/** @type {Collection<string, MusicQueue>} */
const queues = new Collection();

const loopStatus = Object.freeze({
    DISABLED: 0,
    TRACK: 1,
    ALL: 2,
    AUTO: 3,
});

const queueListTrackPerPage = 7;

const DEBUG = false;
const fetchAudioStreamDEBUG = false;

// SoundCloudTrack Object Example
/*
{
    "artwork_url": "https://i1.sndcdn.com/artworks-GUtkdN7hrPHY-0-large.jpg",
    "caption": null,
    "commentable": true,
    "comment_count": 3438,
    "created_at": "2021-01-26T13:09:44Z",
    "description": null,
    "downloadable": false,
    "download_count": 0,
    "duration": 30000,
    "full_duration": 155376,
    "embeddable_by": "all",
    "genre": "Pop",
    "has_downloads_left": false,
    "id": 973047190,
    "kind": "track",
    "label_name": "Polydor Records",
    "last_modified": "2025-10-10T17:54:07Z",
    "license": "all-rights-reserved",
    "likes_count": 56862,
    "permalink": "wellerman-sea-shanty",
    "permalink_url": "https://soundcloud.com/nathanevans-music/wellerman-sea-shanty",
    "playback_count": 3334201,
    "public": true,
    "publisher_metadata": {
        "id": 973047190,
        "urn": "soundcloud:tracks:973047190",
        "artist": "Nathan Evans",
        "album_title": "Wellerman",
        "contains_music": true,
        "upc_or_ean": "00602435763651",
        "isrc": "GBUM72100297",
        "explicit": false,
        "p_line": "℗ 2021 Universal Music Operations Limited",
        "p_line_for_display": "℗ 2021 Universal Music Operations Limited",
        "c_line": "© 2021 Universal Music Operations Limited",
        "c_line_for_display": "© 2021 Universal Music Operations Limited",
        "release_title": "Wellerman (Sea Shanty)"
    },
    "purchase_title": null,
    "purchase_url": null,
    "release_date": "2021-01-21T00:00:00Z",
    "reposts_count": 1222,
    "secret_token": null,
    "sharing": "public",
    "state": "finished",
    "streamable": true,
    "tag_list": "",
    "title": "Wellerman (Sea Shanty)",
    "uri": "https://api.soundcloud.com/tracks/soundcloud%3Atracks%3A973047190",
    "urn": "soundcloud:tracks:973047190",
    "user_id": 939262504,
    "visuals": null,
    "waveform_url": "https://wave.sndcdn.com/vdNMyVyTvXzE_m.json",
    "display_date": "2021-01-21T00:00:00Z",
    "media": {
        "transcodings": [
            {
                "url": "https://api-v2.soundcloud.com/media/soundcloud:tracks:973047190/f4ac86ce-2209-48c6-8040-4aa91dc917cb/preview/hls",
                "preset": "mp3_0_1",
                "duration": 30000,
                "snipped": true,
                "format": {
                    "protocol": "hls",
                    "mime_type": "audio/mpeg"
                },
                "quality": "sq",
                "is_legacy_transcoding": true
            },
            {
                "url": "https://api-v2.soundcloud.com/media/soundcloud:tracks:973047190/f4ac86ce-2209-48c6-8040-4aa91dc917cb/preview/progressive",
                "preset": "mp3_0_1",
                "duration": 30000,
                "snipped": true,
                "format": {
                    "protocol": "progressive",
                    "mime_type": "audio/mpeg"
                },
                "quality": "sq",
                "is_legacy_transcoding": true
            }
        ]
    },
    "station_urn": "soundcloud:system-playlists:track-stations:973047190",
    "station_permalink": "track-stations:973047190",
    "monetization_model": "NOT_APPLICABLE",
    "policy": "SNIP",
    "user": {
        "avatar_url": "https://i1.sndcdn.com/avatars-mdN6Q8pM2qfpmWMI-LB9SiQ-large.jpg",
        "city": null,
        "comments_count": 0,
        "country_code": null,
        "created_at": "2021-01-26T10:37:31Z",
        "creator_subscriptions": [
            {
                "product": {
                    "id": "free"
                }
            }
        ],
        "creator_subscription": {
            "product": {
                "id": "free"
            }
        },
        "description": null,
        "followers_count": 12700,
        "followings_count": 0,
        "first_name": "",
        "full_name": "",
        "groups_count": 0,
        "id": 939262504,
        "kind": "user",
        "last_modified": "2021-06-24T13:46:35Z",
        "last_name": "",
        "likes_count": 0,
        "playlist_likes_count": 0,
        "permalink": "nathanevans-music",
        "permalink_url": "https://soundcloud.com/nathanevans-music",
        "playlist_count": 3,
        "reposts_count": null,
        "track_count": 55,
        "uri": "https://api.soundcloud.com/users/soundcloud%3Ausers%3A939262504",
        "urn": "soundcloud:users:939262504",
        "username": "Nathan Evans",
        "verified": false,
        "visuals": null,
        "badges": {
            "pro": false,
            "creator_mid_tier": false,
            "pro_unlimited": false,
            "verified": false
        },
        "station_urn": "soundcloud:system-playlists:artist-stations:939262504",
        "station_permalink": "artist-stations:939262504",
        "date_of_birth": null
    }
}
*/

/**
 * key: [MediaType](https://en.wikipedia.org/wiki/Media_type)
 * value: [StreamType](https://discord.js.org/docs/packages/voice/0.19.0/StreamType:Enum)
 * @type {Record<string, StreamType>}
 */
const fileStreamType = {
    "audio/ogg": StreamType.OggOpus,
    "audio/opus": StreamType.Opus,
};

class AudioDownloadError extends Error {
    constructor(message = "下載音訊檔案失敗") {
        super(message);
        this.name = "AudioDownloadError";
        this.code = "DOWNLOAD_FAILED";
    };
};

/**
 * 以 URL 的 SHA-256 雜湊作為快取鍵。
 * @param {string} url
 * @returns {string}
 */
function cacheHashFor(url) {
    return createHash("sha256").update(String(url)).digest("hex");
};

/** @typedef {{ hash: string, finalUrl: string, originalUrl: string, path: string, size: number, createdAt: number, lastUsedAt: number, expiresAt: number }} AudioDownloadCacheEntry */

class AudioDownloadCache {
    constructor() {
        /** @type {Map<string, AudioDownloadCacheEntry>} */
        this.entries = new Map();

        /** @type {Map<string, Promise<AudioDownloadCacheEntry>>} */
        this.inflight = new Map();

        this.loaded = false;
        this.sweepTimer = null;
    };

    async load() {
        if (this.loaded) return;
        this.loaded = true;

        try {
            await fsMkdir(MUSIC_CACHE_DIR, { recursive: true });
        } catch { /* noop */ };

        let parsed = null;
        try {
            const raw = await fsReadIndex();
            if (raw) parsed = JSON.parse(raw);
        } catch {
            parsed = null;
        };

        if (!parsed || !Array.isArray(parsed.entries)) {
            // 索引不存在或損毀：清除整個快取目錄並重建
            if (parsed === null && await fsStatSafe(MUSIC_CACHE_INDEX_PATH)) {
                await this.#wipeAll();
            } else if (parsed && !Array.isArray(parsed.entries)) {
                await this.#wipeAll();
            };

            this.entries.clear();
            await this.#persistIndex();
            this.#startSweepTimer();

            return;
        };

        for (const entry of parsed.entries) {
            if (
                !entry
                || typeof entry.hash !== "string"
                || typeof entry.finalUrl !== "string"
                || typeof entry.path !== "string"
            ) continue;
            if (!entry.path.startsWith(MUSIC_CACHE_DIR)) continue;
            if (entry.hash !== cacheHashFor(entry.finalUrl)) continue;
            if (!(await fsStatSafe(entry.path))) continue;

            this.entries.set(entry.hash, {
                hash: entry.hash,
                finalUrl: entry.finalUrl,
                originalUrl: typeof entry.originalUrl === "string" ? entry.originalUrl : entry.finalUrl,
                path: entry.path,
                size: Number.isFinite(entry.size) ? entry.size : 0,
                createdAt: Number.isFinite(entry.createdAt) ? entry.createdAt : Date.now(),
                lastUsedAt: Number.isFinite(entry.lastUsedAt) ? entry.lastUsedAt : Date.now(),
                expiresAt: Number.isFinite(entry.expiresAt) ? entry.expiresAt : Date.now(),
            });
        };

        await this.#sweep(true);
        this.#startSweepTimer();
    };

    #startSweepTimer() {
        if (this.sweepTimer) return;

        this.sweepTimer = setInterval(() => {
            this.#sweep().catch(() => { /* noop */ });
        }, MUSIC_CACHE_SWEEP_INTERVAL_MS);

        this.sweepTimer.unref();
    };

    async #wipeAll() {
        try {
            const names = await fsReaddir(MUSIC_CACHE_DIR);
            for (const name of names) {
                await fsRm(pathJoin(MUSIC_CACHE_DIR, name), { recursive: true, force: true }).catch(() => { /* noop */ });
            };
        } catch { /* noop */ };

        this.entries.clear();
    };

    async #persistIndex() {
        const payload = JSON.stringify({
            entries: [...this.entries.values()].map(e => ({
                hash: e.hash,
                finalUrl: e.finalUrl,
                originalUrl: e.originalUrl,
                path: e.path,
                size: e.size,
                createdAt: e.createdAt,
                lastUsedAt: e.lastUsedAt,
                expiresAt: e.expiresAt,
            })),
        });

        const tmp = `${MUSIC_CACHE_INDEX_PATH}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        try {
            await fsWriteFile(tmp, payload, "utf8");
            await fsRename(tmp, MUSIC_CACHE_INDEX_PATH);
        } catch {
            await fsRm(tmp, { force: true }).catch(() => { /* noop */ });
        };
    };

    /** @param {AudioDownloadCacheEntry} entry */
    #isInUse(entry) {
        if (this.inflight.has(entry.hash) || this.inflight.has(cacheHashFor(entry.finalUrl)) || this.inflight.has(cacheHashFor(entry.originalUrl))) return true;

        for (const queue of queues.values()) {
            const candidates = [];
            if (queue.currentTrack) candidates.push(queue.currentTrack);
            candidates.push(...queue.tracks);

            for (const track of candidates) {
                if (track?.cachedHash === entry.hash) return true;
                if (track?.url && (track.url === entry.finalUrl || track.url === entry.originalUrl)) return true;
            };
        };

        return false;
    };

    async #sweep(skipPersist = false) {
        await this.load();
        let changed = false;
        const now = Date.now();

        for (const entry of [...this.entries.values()]) {
            if (entry.expiresAt <= now && !this.#isInUse(entry)) {
                await fsRm(entry.path, { force: true }).catch(() => { /* noop */ });
                this.entries.delete(entry.hash);

                changed = true;
            } else if (!(await fsStatSafe(entry.path))) {
                this.entries.delete(entry.hash);
                changed = true;
            };
        };

        await this.#evictOverCap(null, true);

        if (changed && !skipPersist) await this.#persistIndex();
        else if (changed) await this.#persistIndex();
    };

    /**
     * @param {string | null} exceptHash
     * @param {boolean} [fromSweep]
     */
    async #evictOverCap(exceptHash, fromSweep = false) {
        let total = 0;
        for (const entry of this.entries.values()) total += entry.size;

        if (total <= MUSIC_CACHE_MAX_BYTES) return;

        const candidates = [...this.entries.values()]
            .filter(e => e.hash !== exceptHash && !this.#isInUse(e))
            .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

        for (const entry of candidates) {
            if (total <= MUSIC_CACHE_MAX_BYTES) break;
            await fsRm(entry.path, { force: true }).catch(() => { /* noop */ });
            this.entries.delete(entry.hash);
            total -= entry.size;
        };

        if (!fromSweep) await this.#persistIndex();
    };

    /**
     * @param {string} url
     * @returns {Promise<AudioDownloadCacheEntry | null>}
     */
    async #getCachedEntry(url) {
        await this.load();
        const hash = cacheHashFor(url);
        const entry = this.entries.get(hash);

        if (!entry) return null;

        if (!(await fsStatSafe(entry.path))) {
            this.entries.delete(hash);
            await this.#persistIndex();
            return null;
        };

        const now = Date.now();
        if (entry.expiresAt <= now && !this.#isInUse(entry)) {
            await fsRm(entry.path, { force: true }).catch(() => { /* noop */ });
            this.entries.delete(hash);
            await this.#persistIndex();
            return null;
        };

        entry.lastUsedAt = now;
        entry.expiresAt = now + MUSIC_CACHE_TTL_MS;
        await this.#persistIndex();

        return entry;
    };

    /**
     * @param {string} originalUrl
     * @returns {Promise<AudioDownloadCacheEntry>}
     */
    async download(originalUrl) {
        if (typeof originalUrl !== "string" || !originalUrl) throw new AudioDownloadError();

        const inflightKey = cacheHashFor(originalUrl);
        const existing = this.inflight.get(inflightKey);
        if (existing) return existing;

        const promise = this.#doDownload(originalUrl);
        this.inflight.set(inflightKey, promise);

        try {
            return await promise;
        } finally {
            this.inflight.delete(inflightKey);
        };
    };

    /** @param {string} hash */
    async touch(hash) {
        const entry = this.entries.get(hash);
        if (!entry || !(await fsStatSafe(entry.path))) return;

        entry.lastUsedAt = Date.now();
        entry.expiresAt = Date.now() + MUSIC_CACHE_TTL_MS;

        await this.#persistIndex();
    };

    /** @param {string} originalUrl */
    async prefetch(originalUrl) {
        try {
            await this.download(originalUrl);
        } catch (err) {
            if (DEBUG) logger.debug(`[audio-cache] 預下載失敗: ${err instanceof Error ? err.message : String(err)}`);
        };
    };

    /**
     * @param {string} originalUrl
     * @returns {Promise<AudioDownloadCacheEntry>}
     */
    async #doDownload(originalUrl) {
        let currentUrl = originalUrl;
        let response = null;

        for (let redirectCount = 0; redirectCount <= 5; redirectCount++) {
            const target = await resolveSafeURL(currentUrl);
            if (!target) throw new AudioDownloadError("Unsafe URL blocked");

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 30_000);

            try {
                response = await axios.get(currentUrl, {
                    headers: { "User-Agent": USER_AGENT, "Accept": "audio/*,*/*;q=0.8" },
                    responseType: "stream",
                    maxRedirects: 0,
                    validateStatus: () => true,
                    signal: controller.signal,
                    lookup: createPinnedLookup(target),
                });
            } catch {
                clearTimeout(timer);
                throw new AudioDownloadError();
            } finally {
                clearTimeout(timer);
            };

            if ([301, 302, 303, 307, 308].includes(response.status)) {
                response.data?.destroy?.();
                const location = response.headers["location"];
                if (!location) throw new AudioDownloadError();
                try {
                    currentUrl = new URL(location, currentUrl).href;
                } catch {
                    throw new AudioDownloadError();
                };
                if (redirectCount >= 5) throw new AudioDownloadError();
                continue;
            };

            if (response.status !== 200) {
                response.data?.destroy?.();
                throw new AudioDownloadError();
            };

            break;
        };

        if (!response || response.status !== 200) throw new AudioDownloadError();

        const finalUrl = currentUrl;
        const cached = await this.#getCachedEntry(finalUrl);
        if (cached) {
            response.data?.destroy?.();
            return cached;
        };

        const declaredLength = Number(response.headers["content-length"]);
        if (Number.isFinite(declaredLength) && declaredLength > MUSIC_DOWNLOAD_MAX_BYTES) {
            response.data?.destroy?.();
            throw new AudioDownloadError();
        };

        const hash = cacheHashFor(finalUrl);
        if (DEBUG) logger.debug(`url: ${finalUrl} | hash: ${hash}`);
        const partialPath = pathJoin(MUSIC_CACHE_DIR, `.tmp-${hash}-${Math.random().toString(36).slice(2)}`);
        const finalPath = pathJoin(MUSIC_CACHE_DIR, hash);

        let received = 0;
        let exceeded = false;
        const fileStream = createWriteStream(partialPath);
        const source = response.data;
        /** @type {NodeJS.Timeout | null} */
        let bodyTimer = null;

        const clearBodyTimer = () => {
            if (bodyTimer) {
                clearTimeout(bodyTimer);
                bodyTimer = null;
            };
        };

        await (/** @type {Promise<void>} */ (new Promise((resolve, reject) => {
            const onTimeout = () => {
                try { source.destroy(); } catch { /* noop */ };
                try { fileStream.destroy(); } catch { /* noop */ };
                reject(new AudioDownloadError("Download body timeout"));
            };

            const armBodyTimer = () => {
                clearBodyTimer();
                bodyTimer = setTimeout(onTimeout, 30_000);
            };

            const onData = (/** @type {Buffer} */ chunk) => {
                armBodyTimer();
                received += chunk.length;
                if (received > MUSIC_DOWNLOAD_MAX_BYTES) {
                    exceeded = true;
                    clearBodyTimer();
                    try { source.destroy(); } catch { /* noop */ };
                    try { fileStream.destroy(); } catch { /* noop */ };
                    reject(new AudioDownloadError());
                };
            };

            const onError = () => {
                clearBodyTimer();
                source.off("data", onData);
                reject(new AudioDownloadError());
            };

            armBodyTimer();
            source.on("data", onData);
            source.on("error", onError);

            fileStream.on("error", onError);
            fileStream.on("finish", () => {
                clearBodyTimer();
                source.off("data", onData);
                source.off("error", onError);
                resolve();
            });

            source.pipe(fileStream);
        })).catch(async (err) => {
            clearBodyTimer();
            try { source.destroy(); } catch { /* noop */ };
            try { fileStream.destroy(); } catch { /* noop */ };

            await fsRm(partialPath, { force: true }).catch(() => { /* noop */ });

            throw err;
        }));
        if (exceeded) {
            await fsRm(partialPath, { force: true }).catch(() => { /* noop */ });

            throw new AudioDownloadError();
        };

        // 落盤後驗證確實為音訊
        try {
            const probe = await readFileHead(partialPath, 32 * 1024);
            const detected = probe ? await fileTypeFromBuffer(probe) : undefined;

            if (detected && detected.mime && !detected.mime.startsWith("audio/") && !detected.mime.startsWith("video/")) {
                await fsRm(partialPath, { force: true }).catch(() => { /* noop */ });
                throw new AudioDownloadError();
            };
        } catch (err) {
            if (err instanceof AudioDownloadError) throw err;
            // 讀取驗證失敗時視為無法確認，刪除並拒絕
            await fsRm(partialPath, { force: true }).catch(() => { /* noop */ });
            throw new AudioDownloadError();
        };

        if (await fsStatSafe(finalPath)) {
            await fsRm(partialPath, { force: true }).catch(() => { /* noop */ });

            const cachedExisting = await this.#getCachedEntry(finalUrl);
            if (cachedExisting) return cachedExisting;

            throw new AudioDownloadError();
        };

        await fsRename(partialPath, finalPath);
        const entry = {
            hash,
            finalUrl,
            originalUrl,
            path: finalPath,
            size: received,
            createdAt: Date.now(),
            lastUsedAt: Date.now(),
            expiresAt: Date.now() + MUSIC_CACHE_TTL_MS,
        };

        this.entries.set(hash, entry);
        await this.#evictOverCap(hash);
        await this.#persistIndex();

        return entry;
    };
};

const audioDownloadCache = new AudioDownloadCache();

/**
 * 讀取快取索引原始內容；失敗回傳 null。
 * @returns {Promise<string | null>}
 */
async function fsReadIndex() {
    try {
        const data = await fsOpen(MUSIC_CACHE_INDEX_PATH, "r").then(async (handle) => {
            try {
                const buf = Buffer.alloc(1024 * 1024);
                const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
                return buf.subarray(0, bytesRead).toString("utf8");
            } finally {
                await handle.close();
            };
        });

        return data;
    } catch {
        return null;
    };
};

/**
 * 安全 stat：僅回傳檔案資訊，否則回傳 null。
 * @param {string} path
 * @returns {Promise<import("node:fs").Stats | null>}
 */
async function fsStatSafe(path) {
    try {
        const st = await fsStat(path);
        return st.isFile() ? st : null;
    } catch {
        return null;
    };
};

/**
 * 讀取檔案開頭片段供型別判定；失敗回傳 null。
 * @param {string} path
 * @param {number} maxBytes
 * @returns {Promise<Buffer | null>}
 */
async function readFileHead(path, maxBytes) {
    try {
        const handle = await fsOpen(path, "r");
        try {
            const buf = Buffer.alloc(Math.min(maxBytes, 32 * 1024));
            const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
            return bytesRead > 0 ? buf.subarray(0, bytesRead) : null;
        } finally {
            await handle.close();
        };
    } catch {
        return null;
    };
};

/**
 * 只保留串流解析實際需要的 transcodings，丟棄 user / publisher_metadata 等大物件。
 * @param {unknown} value
 * @returns {{ media: { transcodings: unknown[] } } | null}
 */
function projectSoundCloudTrack(value) {
    if (!value || typeof value !== "object") return null;

    const transcodings = (/** @type {{ media?: { transcodings?: unknown } }} */ (value)).media?.transcodings;
    if (!Array.isArray(transcodings) || !transcodings.length) return null;

    return { media: { transcodings: [...transcodings] } };
};

class MusicTrack {
    /**
     * @param {import("../config.ts").MusicTrackData & { stream?: Readable | null }} datas
     */
    constructor({ id, title, url = null, duration = 0, thumbnail = null, author = "unknown", source = "", stream = null, original_track = null }) {
        /** @type {string} */
        this.id = String(id);

        /** @type {string} */
        this.title = title;

        /** @type {string | null} */
        this.url = url;

        /** @type {number} */
        this.duration = duration;

        /** @type {string | null} */
        this.thumbnail = thumbnail;

        /** @type {string} */
        this.author = author;

        /** @type {string} */
        this.uuid = generateUUID();

        /** @type {string} */
        this.source = source?.toLowerCase?.().trim?.() || "soundcloud";

        /** @type {Readable | null} */
        this.stream = stream;

        /** @type {string | null} */
        this.streamType = null;

        /** @type {string | null} */
        this.cachedPath = null;

        /** @type {string | null} */
        this.cachedHash = null;

        // 只保留 transcodings 投影；其餘原始回應（user / publisher_metadata 等）不入記憶體
        this.original_track = projectSoundCloudTrack(original_track);

        /** @type {boolean} */
        this._streamPreparing = false;

        // this.prepareStream().catch(() => { });
    };

    toJSON() {
        return {
            id: this.id,
            title: this.title,
            url: this.url,
            duration: this.duration,
            thumbnail: this.thumbnail,
            author: this.author,
            source: this.source,
        };
    };

    /**
     * 清除 transcodings 投影與已取得的串流。僅在曲目不再是 currentTrack 時呼叫
     * （轉換為 lastTrack、停止播放、銷毀佇列）；仍在播放的 currentTrack 不可清除，
     * 以免單曲循環重播時必須重新解析
     */
    clearOriginalTrack() {
        this.original_track = null;

        if (this.stream && !this.stream.destroyed) {
            try {
                this.stream.destroy();
            } catch { /* noop */ };
        };

        this.stream = null;
        this.streamType = null;
    };

    /**
     * Prepare a stream for playing
     *
     * @overload
     * @param {true} [force] - Must prepare?
     * @returns {Promise<[Readable, string]>}
     *
     * @overload
     * @param {false} [force] - Must prepare?
     * @returns {Promise<[Readable, string | null]>}
     *
     * @param {boolean} [force] - Must prepare?
     */
    async prepareStream(force = false) {
        if (this._streamPreparing) {
            const start = Date.now();
            const wait = 20000; // ms
            const end = start + wait;

            while (Date.now() < end) {
                if (this.stream) {
                    return [this.stream, this.streamType];
                };

                await asleep(500);
            };
        };

        try {
            this._streamPreparing = true;

            if (force || !this.stream || this.stream.closed) {
                if (this.stream && !this.stream.destroyed) {
                    if (DEBUG) logger.debug(`[track ${this.id}] replacing old stream (destroy old)`);
                    this.stream.destroy();
                };

                [this.stream, this.streamType] = await getStream({
                    track: this,
                    source: this.source,
                });
            };

            return [this.stream, this.streamType];
        } finally {
            this._streamPreparing = false;
        };
    };

    /**
     * 取得可直接餵給 createAudioResource 的輸入：
     * 引擎串流（SoundCloud 等）回傳 stream；其餘以 URL 下載的曲目回傳已落盤檔案路徑。
     * @returns {Promise<{ kind: "stream", stream: Readable, fileType: string | null } | { kind: "file", path: string }>}
     */
    async getPlaybackInput() {
        const engine = await getMusicEngine(this.source);
        if (typeof engine?.getAudioStream === "function") {
            const [stream, fileType] = await this.prepareStream(true);
            return { kind: "stream", stream, fileType };
        };

        if (!this.url) throw new Error("無法取得串流：缺少 URL");
        if (this.cachedPath && this.cachedHash && await fsStatSafe(this.cachedPath)) {
            // 快取命中：刷新 TTL 並重用
            await audioDownloadCache.touch(this.cachedHash);
            return { kind: "file", path: this.cachedPath };
        };

        const entry = await audioDownloadCache.download(this.url);
        this.cachedPath = entry.path;
        this.cachedHash = entry.hash;

        if (!this.duration) {
            const probed = await probeLocalAudioFile(entry.path);
            if (probed?.durationMs) this.duration = probed.durationMs;
        };

        return {
            kind: "file",
            path: entry.path,
        };
    };

    /**
     * @param {string | null} [filename]
     * @returns {Promise<[string, string]>}
     */
    async saveFile(filename = null) {
        if (!filename) filename = `${this.uuid}.mp3`;

        const input = await this.getPlaybackInput();
        if (input.kind === "file") return [input.path, ""];

        const fileStream = createWriteStream(filename);
        input.stream.pipe(fileStream);

        return new Promise((resolve, reject) => {
            fileStream.on("finish", () => resolve([filename, input.fileType ?? ""]));
            fileStream.on("error", reject);
        });
    };
};

class MusicQueue {
    /** @type {WeakSet<object>} 連線物件已註冊過 handler 的集合，避免重複註冊 */
    #handledConnections = new WeakSet();

    /**
     * @param {string} guildID - 伺服器ID
     * @param {DogClient | null} [client] - Discord Client
     */
    constructor(guildID, client = global._client) {
        /** @type {string} */
        this.guildID = guildID;

        /** @type {DogClient | null} */
        this.client = client;

        /** @type {Guild | null} */
        this.guild = client?.guilds.cache.get(guildID) || null;

        /** @type {(MusicTrack)[]} */
        this.tracks = [];

        /** @type {AudioPlayer} */
        this.player = createAudioPlayer();

        /** @type {boolean} */
        this.playing = false;

        /** @type {boolean} */
        this.play_lock = false;

        /** @type {MusicTrack | null} */
        this.currentTrack = null;

        /** @type {MusicTrack | null} */
        this.lastTrack = null;

        /** @type {AudioResource | null} */
        this.currentResource = null;

        /** @type {number} */
        this.loopStatus = loopStatus.DISABLED;

        /** @type {boolean} */
        this.paused = false;

        /** @type {import("discord.js").SendableChannels | null} */
        this.textChannel = null;

        /** @type {VoiceChannel | null} */
        this.voiceChannel = null;

        /** @type {VoiceConnection | null} */
        this.connection = null;

        /** @type {PlayerSubscription | null} */
        this.subscription = null;

        /** @type {boolean} */
        this.destroying = false;

        /** @type {boolean} 24/7 掛語音模式：佇列耗盡時不銷毀佇列、不斷開語音連線 */
        this.is247 = false;

        this.player.on("error", async (/** @type {NodeJS.ErrnoException} */ error) => {
            const errorStack = util.inspect(error, { depth: 10 });
            logger.error(`[${this.guildID}] 播放音樂時發生錯誤: ${errorStack}`);

            const isNetworkError =
                error.message === "aborted"
                || error.message?.includes("Premature close")
                || error.code === "ECONNRESET"
                || error.code === "ETIMEDOUT"
                || error.code === "EPIPE";

            if (isNetworkError) {
                // 不銷毀隊列；player 出錯後會自動進入 Idle，
                // stateChange 裡的 nextTrack() 會自動播放下一首
                return;
            };

            if (this.textChannel?.send) {
                const emoji_cross = await get_emoji("crosS", client);
                const embed = new EmbedBuilder()
                    .setColor(embed_error_color)
                    .setTitle(`${emoji_cross} | 播放音樂時發生了錯誤`)
                    .setDescription(`請嘗試將機器人手動中斷連線，或是等待幾秒後再試一次`)
                    .setEmbedFooter();

                await this.textChannel.send({ embeds: [embed] });
            };

            this.destroy();
        });

        this.player.on("stateChange", async (oldState, newState) => {
            if (DEBUG) this.debug(`音樂播放器狀態改變: ${oldState.status} -> ${newState.status}: ${!!getVoiceConnection(this.guildID)}`);

            if (this.destroying) return;

            // Buffering 階段 player.pause() 不會生效，等到真正進入 Playing 時補上暫停
            if (
                newState.status === AudioPlayerStatus.Playing
                && oldState.status !== AudioPlayerStatus.Playing
                && this.paused
            ) {
                this.player.pause();
            };

            try {
                if (!getVoiceConnection(this.guildID)) {
                    if (this.voiceChannel) {
                        const voiceConnection = joinVoiceChannel({
                            channelId: this.voiceChannel.id,
                            guildId: this.guildID,
                            selfDeaf: true,
                            selfMute: false,
                            adapterCreator: this.voiceChannel.guild.voiceAdapterCreator
                        });

                        this.setConnection(voiceConnection);
                        this.subscribe();
                    } else {
                        if (this.textChannel?.send) {
                            const emoji_cross = await get_emoji("crosS", client);
                            const embed = new EmbedBuilder()
                                .setColor(embed_error_color)
                                .setTitle(`${emoji_cross} | 播放語音時發生錯誤`)
                                .setDescription(`找不到語音頻道，請重新執行播放指令`)
                                .setEmbedFooter();

                            await this.textChannel.send({ embeds: [embed] });

                            // wait 500ms
                            await new Promise(resolve => setTimeout(resolve, 500));
                        };

                        this.destroy();
                    };
                };

                if (
                    [AudioPlayerStatus.Buffering, AudioPlayerStatus.Idle].includes(oldState.status)
                    && newState.status === AudioPlayerStatus.Playing
                ) {
                    if (!this.currentTrack || (this.lastTrack && this.currentTrack && this.lastTrack.uuid === this.currentTrack.uuid) || this.loopStatus === loopStatus.ALL) return;
                    if (this.paused) return; // 已在緩衝階段要求暫停

                    const emoji_music = await get_emoji("music", client);

                    // 正在播放
                    const embed = new EmbedBuilder()
                        .setColor(embed_default_color)
                        .setTitle(`${emoji_music} | 正在播放`)
                        .setDescription(`[**${this.currentTrack.title}**](<${this.currentTrack.url}>)`)
                        .setThumbnail(this.currentTrack.thumbnail)
                        .setFooter({ text: `時長: ${formatMinutesSeconds(this.currentTrack.duration)}` })

                    if (this.textChannel?.send) await this.textChannel.send({ embeds: [embed] });
                }

                else if (
                    oldState.status === AudioPlayerStatus.Playing
                    && newState.status === AudioPlayerStatus.Idle
                ) {
                    // 閒置 (播完了)
                    this.playing = false;

                    switch (this.loopStatus) {
                        case loopStatus.TRACK: { // 單曲循環
                            if (!this.currentTrack) { // 如果 skip 了就會成立
                                if (!this.tracks.length && !this.is247) this.destroy();
                                return;
                            };

                            try {
                                const played = await this.play(this.currentTrack);
                                if (!played) await this.nextTrack();
                            } catch (err) {
                                logger.error(`[${this.guildID}] 播放曲目 \`${this.currentTrack.title}\` 失敗，已跳過: ${err instanceof Error ? err.stack || err.message : String(err)}`);
                                await this.nextTrack();
                            };
                            break;
                        }

                        case loopStatus.ALL: { // 全部歌曲
                            if (!this.tracks.length && !this.currentTrack) {
                                if (!this.is247) this.destroy();
                                break;
                            };

                            // currentTrack不會出現在this.tracks裡面
                            if (this.currentTrack) this.addTrack(this.currentTrack);

                            const played = await this.playNextFromQueue();
                            if (!played && !this.destroying && this.tracks.length === 0) {
                                if (this.is247) this.stopPlaying(true);
                                else this.destroy();
                            };
                            break;
                        }

                        case loopStatus.AUTO: { // 自動推薦
                            if (this.tracks.length > 0) {
                                await this.nextTrack();
                                break;
                            };

                            const related = await this.#getAutoRecommendation();
                            if (related) {
                                try {
                                    const played = await this.play(related);
                                    if (played) break;
                                } catch (err) {
                                    logger.error(`[${this.guildID}] 播放自動推薦曲目失敗: ${err instanceof Error ? err.stack || err.message : String(err)}`);
                                };
                            };

                            // 無推薦可播：24/7 模式只停播並保留語音連線，否則銷毀佇列
                            if (this.is247) this.stopPlaying(true);
                            else this.destroy();
                            break;
                        }

                        case loopStatus.DISABLED: { // 循環已關閉
                            await this.nextTrack();
                            break;
                        }
                    };
                };
            } catch (err) {
                if (err instanceof Error && err.stack) {
                    if (err.stack.includes("Missing Access")) return;
                    if (err.stack.includes("Missing Permissions")) return;
                };

                throw err;
            };
        });
    };

    /**
     * @param {string} msg
     * @returns {import("winston").Logger | boolean}
     */
    debug = (msg) => DEBUG && logger.debug(`[${this.guildID}] ${msg}`);

    async #fetchGuild() {
        if (!this.guild) {
            const guild = await this.client?.guilds.fetch(this.guildID);
            if (!guild) throw new Error("Can't find guild?!");
            this.guild = guild;
        };

        return this.guild;
    };

    /**
     * Fetch a related track for AUTO (自動推薦) mode.
     * Only SoundCloud tracks have a related-tracks source; anything else returns null.
     * @returns {Promise<MusicTrack | null>}
     */
    async #getAutoRecommendation() {
        const current = this.currentTrack;
        if (!current || current.source !== "soundcloud") return null;

        try {
            const engine = await getMusicEngine("soundcloud");
            if (!engine || typeof engine.get_related_tracks !== "function") return null;

            /** @type {import("soundcloud.ts").SoundcloudTrackSearch} */
            const result = await engine.get_related_tracks(current.id);
            const raw = Array.isArray(result)
                ? result
                : Array.isArray(result?.collection)
                    ? result.collection
                    : null;

            if (!raw?.length) return null;

            const tracks = await fixStructure(raw);
            const blocked = new Set([current.id, current.url]);
            for (const queued of this.tracks) {
                blocked.add(queued.id);
                blocked.add(queued.url);
            };

            return tracks.find((t) => !blocked.has(t.id) && !blocked.has(t.url)) ?? null;
        } catch {
            return null;
        };
    };

    /**
     * @param {VoiceConnection | null | undefined} conn
     * @returns {void}
     */
    #safeDestroyConnection(conn) {
        if (!conn || conn.state.status === VoiceConnectionStatus.Destroyed) return;
        conn.destroy();
        conn.removeAllListeners();
    };

    /**
     * 將音樂加入佇列
     * @param {MusicTrack} track
     * @param {number | null} [insert_at] - 要插入的位置(索引)，預設在結尾
     * @returns {boolean} 是否成功加入佇列（佇列已達上限時為 false）
     */
    addTrack(track, insert_at = null) {
        if (isMusicQueueFull(this.tracks.length)) return false;
        if (insert_at !== null && insert_at !== undefined) {
            this.tracks.splice(Math.max(0, insert_at), 0, track);

            if (Math.max(0, insert_at) === 0 && track.source === "audio" && track.url) {
                audioDownloadCache.prefetch(track.url).catch(() => { /* noop */ });
            };
        } else {
            this.tracks.push(track);
        };
        return true;
    };

    /**
     * 如果正在播放音樂，將音樂加入佇列 否則播放音樂
     * @param {MusicTrack} track
     * @param {number | null} [insert_at] - [如果正在播放音樂] 要插入的位置，預設在結尾
     * @returns {Promise<boolean>} 是否成功播放或加入佇列
     */
    async addOrPlay(track, insert_at = null) {
        if (!this.playing && !this.play_lock) {
            const played = await this.play(track);
            return !!played;
        } else {
            return this.addTrack(track, insert_at);
        };
    };

    /**
     * 依序嘗試播放佇列中的曲目，失敗的曲目會被跳過。
     * @returns {Promise<MusicTrack | null>} 成功開始播放的曲目
     */
    async playNextFromQueue() {
        while (this.tracks.length > 0) {
            if (this.destroying) return null;

            const nextTrack = this.tracks.shift();
            if (!nextTrack) continue;

            try {
                const played = await this.play(nextTrack);
                if (played) return played;

                // play() 把曲目退回佇列開頭（play_lock）時，先讓目前播放結束後再處理
                if (this.tracks[0] === nextTrack) return null;
                if (this.destroying) return null;
            } catch (err) {
                logger.error(`[${this.guildID}] 播放曲目 \`${nextTrack.title}\` 失敗，已跳過: ${err instanceof Error ? err.stack || err.message : String(err)}`);
                try { nextTrack.clearOriginalTrack(); } catch { /* noop */ };
                continue;
            };
        };

        return null;
    };

    /**
     * @param {MusicTrack[]} tracks
     * @param {boolean} [playifPossible]
     * @returns {Promise<number>} number of tracks added
     */
    async addTracks(tracks, playifPossible = false) {
        let added = 0;
        for (const track of tracks) {
            if (playifPossible && !this.playing && !this.play_lock) {
                try {
                    const result = await this.play(track);
                    if (result) {
                        added++;
                        continue;
                    };
                } catch (err) {
                    logger.error(`[${this.guildID}] 播放曲目 \`${track.title}\` 失敗，已跳過: ${err instanceof Error ? err.stack || err.message : String(err)}`);
                    try { track.clearOriginalTrack(); } catch { /* noop */ };
                    continue;
                };

                if (this.addTrack(track)) added++;
            } else if (this.addTrack(track)) {
                added++;
            };
        };

        return added;
    };

    /**
     * 檢查播放器是否正在播放
     * @returns {boolean}
     */
    isPlaying = () => this.playing;

    /**
     * 檢查播放器是否暫停
     * @returns {boolean}
     */
    isPaused = () => this.paused;

    async isConnectionValid() {
        let guild = this.guild;

        if (!guild) guild = await get_guild(this.guildID, this.client);
        if (!guild) return this.destroy();

        const guildVoiceConnection = getVoiceConnection(this.guildID);
        const me = await get_me(guild);

        const clientJoinedVC_Channel = me.voice.channel

        const connection = this.connection;

        return (
            this.isSubscriptionValid()
            && (
                !clientJoinedVC_Channel
                || connection?.joinConfig.channelId === clientJoinedVC_Channel.id
            )
            && guildVoiceConnection === connection
        );
    };

    /**
     * Check whether this queue is valid
     * @returns {Promise<boolean>}
     */
    async isValid() {
        const guild = await get_guild(this.guildID, this.client);

        return !!(
            guild
            && await get_channel(this.voiceChannel?.id)
            && await get_channel(this.textChannel?.id, guild)
            && await this.isConnectionValid()
        );
    };

    /**
     * 播放音樂
     * @param {MusicTrack} track
     * @returns {Promise<MusicTrack | null>}
     */
    async play(track) {
        try {
            if (DEBUG) this.debug(`- triggered play() | going to play ${track.title}`);

            if (this.destroying) return null;

            if (!this.connection && this.voiceChannel) {
                if (!this.guild) this.guild = await get_guild(this.guildID);
                if (!this.guild) {
                    this.destroy();

                    return null;
                };

                if (this.destroying) return null;

                const connection = getVoiceConnection(this.guildID)
                    || joinVoiceChannel({
                        channelId: this.voiceChannel.id,
                        guildId: this.guildID,
                        selfDeaf: true,
                        selfMute: false,
                        adapterCreator: this.guild.voiceAdapterCreator,
                    });

                this.setConnection(connection);
            };

            if (this.play_lock) {
                /*
                TODO: 研究並解決問題
                LOG: https://pastebin.com/rHR0J3Px

                治標不治本 >:(
                但現在有BUG就這先這樣做吧 >:)
                */
                this.addTrack(track, 0); // 把 意外地再次播放了可能不同的曲目 放進佇列的開頭
                return null;
            };

            this.play_lock = true;

            if (DEBUG) this.debug(`has connection: ${!!this.connection}`);
            if (DEBUG) this.debug(`has voiceChannel: ${!!this.voiceChannel}`);

            this.subscribe();

            if (DEBUG) this.debug(`has subscription: ${!!this.subscription}`);

            let resource;

            if (DEBUG) this.debug("fetching stream");

            const input = await track.getPlaybackInput();
            if (this.destroying) {
                if (input.kind === "stream") input.stream.destroy?.();
                return null;
            };

            if (input.kind === "file") {
                if (DEBUG) this.debug("got cached file, type: file path");

                resource = createAudioResource(input.path);
            } else {
                if (DEBUG) this.debug(`got stream, type: ${input.fileType}`);

                resource = createAudioResource(
                    input.stream,
                    {
                        inputType: (input.fileType && fileStreamType[input.fileType]) || StreamType.Arbitrary,
                    },
                );
            };

            if (DEBUG) this.debug("gonna play the audio resource");
            this.player.play(resource);
            this.player.unpause();

            if (this.tracks.length > 0 && this.tracks[0].source === "audio" && this.tracks[0].url) {
                audioDownloadCache.prefetch(this.tracks[0].url).catch(() => { /* noop */ });
            };

            if (this.currentTrack && this.currentTrack !== track) {
                // 前一首已不再播放，清除其 transcodings 投影與串流
                this.lastTrack = this.currentTrack;
                this.currentTrack.clearOriginalTrack();
            };

            this.playing = true;
            this.paused = false;
            this.currentTrack = track;
            this.currentResource = resource;

            return track;
        } finally { // 就算 return 了 這裡也會執行
            this.play_lock = false;
        };
    };

    /**
     * 停止播放
     * @param {boolean} force - 是否強制停止播放器
     */
    stopPlaying(force = false) {
        const outgoing = this.currentTrack;

        this.player.stop(force);

        this.playing = false;
        this.currentResource = null;
        this.currentTrack = null;

        if (outgoing) {
            this.lastTrack = outgoing;
            outgoing.clearOriginalTrack();
        };
    };

    /**
     * 播放下一首歌
     * @returns {Promise<[MusicTrack | null, MusicTrack | null]>} [old_track, new_track]
     */
    async nextTrack() {
        const old_track = this.currentTrack;

        if (this.tracks.length > 0) {
            const new_track = await this.playNextFromQueue();

            if (new_track) return [old_track, new_track];
            if (this.destroying) return [old_track, null];
            // play_lock 把曲目退回佇列，等目前播放結束後會再次進入 nextTrack
            if (this.tracks.length > 0) return [old_track, this.currentTrack];
        };

        if (this.is247) {
            // 24/7 模式：只停止播放，保留佇列與語音連線以便掛語音
            this.stopPlaying(true);
            return [old_track, null];
        };

        // 佇列已耗盡或全部播放失敗：銷毀佇列並斷開語音連線
        this.destroy();
        return [old_track, null];
    };

    isSubscriptionValid = () => {
        const state = this.subscription?.connection.state;
        return !!state
            && "subscription" in state
            && state.subscription
            && state.subscription === this.subscription;
    };

    /**
     * Subscribe to the player.
     * @returns {PlayerSubscription | null}
     */
    subscribe() {
        if (this.isSubscriptionValid()) return this.subscription;

        if (this.connection && this.player) {
            this.subscription = this.connection.subscribe(this.player) || null;
            return this.subscription;
        };

        return null;
    };

    /**
     * Unsubscribe from the player.
     * @returns {boolean}
     */
    unsubscribe() {
        try {
            if (this.subscription) {
                this.subscription.unsubscribe();
                return true;
            };
        } catch {
            return false;
        };

        return false;
    };

    /**
     * Pause the player.
     * @param {boolean} force - 是否強制暫停播放器
     * @returns {void}
     */
    pause(force = false) {
        if (!this.paused || force) {
            this.player.pause();
            this.paused = true;
        };
    };

    /**
     * Unpause the player.
     * @param {boolean} force - 是否強制取消暫停播放器
     * @returns {void}
     */
    unpause(force = false) {
        if (this.paused || force) {
            this.player.unpause();
            this.paused = false;
        };
    };

    /**
     * Swap two tracks in the queue.
     * @param {number} firstTrackIndex - The index of the first track to swap.
     * @param {number} secondTrackIndex - The index of the second track to swap.
     * @returns {void}
     */
    swapTracks(firstTrackIndex, secondTrackIndex) {
        [this.tracks[firstTrackIndex], this.tracks[secondTrackIndex]] = [this.tracks[secondTrackIndex], this.tracks[firstTrackIndex]];
    };

    /**
     * Remove a track by its index.
     * @param {number} trackIndex - The index of the track to remove
     */
    removeTrack(trackIndex) {
        this.tracks.splice(trackIndex, 1);
    };

    /**
     * Shuffle the queue.
     * @returns {MusicTrack[]} - The shuffled queue.
     */
    shuffle() {
        for (let i = this.tracks.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));

            [this.tracks[i], this.tracks[j]] = [this.tracks[j], this.tracks[i]];
        };

        return this.tracks;
    };

    /**
     * Set the loop status of the queue.
     * @param {number} status
     * @returns {void}
     */
    setLoopStatus(status) {
        this.loopStatus = status;
    };

    /**
     * Set 24/7 掛語音模式。啟用後佇列耗盡時不銷毀佇列、不斷開語音連線；
     * 明確的 disconnect 仍會銷毀佇列。
     * @param {boolean} enabled
     * @returns {void}
     */
    set247(enabled) {
        this.is247 = !!enabled;
    };

    /**
     * Set the connection of the queue.
     * @param {VoiceConnection} connection
     * @returns {void}
     */
    setConnection(connection) {
        if (!connection || connection.state.status === VoiceConnectionStatus.Destroyed) return;
        if (connection === this.connection) return;

        const oldConnection = this.connection;

        this.#safeDestroyConnection(oldConnection);
        this.connection = connection;

        if (this.#handledConnections.has(connection)) return;

        if (DEBUG) {
            connection.on('stateChange', (o, n) => {
                logger.debug(`[${this.guildID}] Connection stage change: ${o.status} -> ${n.status}`);
            });
        };

        connection.on(VoiceConnectionStatus.Disconnected, async () => {
            // 僅處理仍為目前連線、且未被銷毀的連線事件
            if (this.connection !== connection || !this.voiceChannel) return;
            if (connection.state.status === VoiceConnectionStatus.Destroyed) return;

            try {
                // 網絡波動？10秒逾時
                const timeout = 10_000;
                await Promise.race([
                    entersState(connection, VoiceConnectionStatus.Signalling, timeout),
                    entersState(connection, VoiceConnectionStatus.Connecting, timeout),
                ]);

                // 重新連線，不介入
                return;
            } catch {
                if (await isOnline()) {
                    // 網絡正常，所以是正常退出語音
                    this.#safeDestroyConnection(connection);
                    if (this.connection === connection) this.connection = null;
                    return;
                };

                this.debug("偵測到網絡連線斷開，等待網絡恢復");
                // 是真的網絡連線問題
                // 等待上線
                await waitForOnline();

                // 等待期間連線或語音頻道可能已變更
                if (this.connection !== connection || !this.voiceChannel) return;

                let guild;
                try {
                    guild = this.guild ?? await this.#fetchGuild();
                } catch {
                    this.#safeDestroyConnection(connection);
                    // 如果destroy的是 this.connection, 就把 this.connection 也設為 null
                    if (this.connection === connection) this.connection = null;
                    return;
                };

                this.debug("網絡連線已恢復，重新連線");
                // 重新創建一個新的Connection
                this.setConnection(joinVoiceChannel(VCJoinConfig(this.voiceChannel, guild)));
                // 新連線不會自動訂閱 player，須主動重新訂閱，否則當前歌曲將靜默
                this.subscribe();
                this.debug("重新連線成功");
            };
        });

        this.#handledConnections.add(connection);
    };

    /**
     * Set the voice channel of the queue.
     * @param {VoiceChannel | null} voiceChannel
     * @returns {void}
     */
    setVoiceChannel(voiceChannel) {
        this.voiceChannel = voiceChannel;
    };

    /**
     * Set the text channel of the queue.
     * @param {import("discord.js").SendableChannels | null} [textChannel]
     * @returns {void}
     */
    setTextChannel(textChannel = null) {
        this.textChannel = textChannel;
    };

    /**
     * Destroy the queue and stop the player.
     * @returns {void}
     */
    destroy() {
        if (this.destroying) return;
        this.destroying = true;

        this.player.removeAllListeners();
        this.unsubscribe();
        this.stopPlaying(true);

        // 清除 lastTrack 與待播佇列的 transcodings 投影與串流
        for (const track of [this.lastTrack, ...this.tracks]) {
            track?.clearOriginalTrack();
        };
        this.tracks.length = 0;
        this.lastTrack = null;
        this.currentTrack = null;
        this.currentResource = null;

        this.#safeDestroyConnection(this.connection);
        this.connection = null;
        this.subscription = null;

        queues.delete(this.guildID);
    };
};

/**
 * Get redirected URL
 * @param {string} original_url
 * @returns {Promise<string>}
 */
const get_redirected_url = async (original_url) => {
    let currentUrl = original_url;

    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
        const target = await resolveSafeURL(currentUrl);
        if (!target) {
            throw new Error("Unsafe URL blocked");
        };

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30_000);

        let response;
        try {
            response = await axios.get(currentUrl, {
                responseType: "stream",
                maxRedirects: 0,
                validateStatus: () => true,
                signal: controller.signal,
                lookup: createPinnedLookup(target),
            });
        } finally {
            clearTimeout(timer);
        };

        const status = response.status;

        if ([301, 302, 303, 307, 308].includes(status)) {
            response.data?.destroy?.();

            const location = response.headers["location"];
            if (!location) throw new Error("Redirect without location");

            let redirectUrl;
            try {
                redirectUrl = new URL(location, currentUrl).href;
            } catch {
                throw new Error("Invalid redirect location");
            };

            if (redirectCount >= MAX_REDIRECTS) throw new Error("Too many redirects");
            currentUrl = redirectUrl;
            continue;
        };

        response.data?.destroy?.();

        if (status < 200 || status >= 300) {
            throw new Error(`HTTP ${status}`);
        };

        return currentUrl;
    };

    throw new Error("Too many redirects");
};

/**
 * Get a music queue by a guildID
 * @overload
 * @param {string} guildID
 * @param {boolean} [create]
 * @returns {MusicQueue | null}
 */
/**
 * @overload
 * @param {string} guildID
 * @param {true} [create]
 * @returns {MusicQueue}
 */
/**
 * @param {string} guildID
 * @param {boolean} [create]
 */
function getQueue(guildID, create = true) {
    if (typeof guildID !== "string") throw new Error("guildID is not a string");

    const queueExists = queues.get(guildID);
    if (queueExists) {
        return queueExists;
    };

    if (create) {
        const queue = new MusicQueue(guildID);
        queues.set(guildID, queue);

        return queue;
    };

    return null;
};

/**
 *
 * @returns {Collection<string, MusicQueue>}
 */
const getQueues = () => queues;

/**
 * Get a Collection of audio players which are playing music.
 * @returns {Collection<string, AudioPlayer>}
 */
function getPlayingPlayers() {
    return new Collection(
        [...queues.entries()]
            .filter(([_, queue]) => queue.isPlaying())
            .map(([guildID, queue]) => [guildID, queue.player])
    );
};

/**
 * @param {object} object
 * @returns {object is import("soundcloud.ts").SoundcloudTrack}
 */
function isSoundCloudTrack(object) {
    return (
        object &&
        typeof object === "object" &&
        "comment_count" in object &&
        "full_duration" in object &&
        "downloadable" in object &&
        "created_at" in object &&
        "description" in object &&
        "media" in object &&
        "title" in object &&
        "publisher_metadata" in object &&
        "duration" in object &&
        "has_downloads_left" in object &&
        "artwork_url" in object &&
        "public" in object &&
        "streamable" in object &&
        "tag_list" in object &&
        "genre" in object &&
        "id" in object &&
        "reposts_count" in object &&
        "state" in object &&
        "label_name" in object &&
        "last_modified" in object &&
        "commentable" in object &&
        "policy" in object &&
        "visuals" in object &&
        "kind" in object &&
        "purchase_url" in object &&
        "sharing" in object &&
        "uri" in object &&
        "secret_token" in object &&
        "download_count" in object &&
        "likes_count" in object &&
        "urn" in object &&
        "license" in object &&
        "purchase_title" in object &&
        "display_date" in object &&
        "embeddable_by" in object &&
        "release_date" in object &&
        "user_id" in object &&
        "monetization_model" in object &&
        "waveform_url" in object &&
        "permalink" in object &&
        "permalink_url" in object &&
        "user" in object &&
        "playback_count" in object
    );
};

/**
 * @param {(import("soundcloud.ts").SoundcloudTrack | MusicTrack | import("../types").AudioFileData | import("../types").FixedAudioFileData)[]} objects
 * @returns {Promise<MusicTrack[]>}
 */
async function fixStructure(objects) {
    let fixedObjects = []

    for (const object of objects) {
        if (object instanceof MusicTrack) {
            fixedObjects.push(object);
            continue;
        };

        let id, title, url, duration, thumbnail, author, source, stream = null;
        // 只保留 transcodings 投影；非 SoundCloud 物件（自訂 URL / 音檔）不保留原始資料
        const original_track = isSoundCloudTrack(object)
            ? projectSoundCloudTrack(object)
            : null;

        if (isSoundCloudTrack(object)) {
            // https://www.npmjs.com/package/soundcloud.ts
            // https://moestash.github.io/soundcloud.ts/

            id = String(object.id);
            title = object.title;
            url = object.permalink_url;
            duration = object.duration;
            thumbnail = object.artwork_url;
            author = object.publisher_metadata?.artist || object.user?.full_name || object.user?.username || "Unknown";
            source = "soundcloud";
        } else {
            id = object.id;
            title = object.title;
            url = object.url;
            duration = object.duration || 0;
            thumbnail = object.thumbnail || null;
            author = object.author || "Unknown";
            source = object.source || "unknown";
        };

        id = String(id);

        const track = new MusicTrack({ id, title, url, duration, thumbnail, author, source, stream, original_track });

        fixedObjects.push(track);
    };

    return fixedObjects;
};

/**
 * Get the data of an audio stream by its URL.
 * This function is used for creating a MusicTrack
 * @param {string} url
 * @param {boolean} [stream]
 * @param {string | null} [title]
 * @returns {Promise<import("../types").AudioFileData>}
 */
async function getAudioFileData(url, stream = false, title = null) {
    const uri = url.split("/").pop()?.split("?")[0];
    const filename = title || uri || "unknown";

    return {
        id: `a${generateSessionId(8)}${Date.now().toFixed(5)}`,
        title: filename,
        url,
        duration: 0,
        thumbnail: null,
        author: "來自音檔",
        source: "audio",
        useStream: stream,
    };
};

/**
 * @template T
 * @overload
 * @param {Promise<T> | (() => T | Promise<T>)} promiseOrFn
 * @param {number} ms
 * @param {true} error
 * @returns {Promise<T>}
 */
/**
 * @template T
 * @overload
 * @param {Promise<T> | (() => T | Promise<T>)} promiseOrFn
 * @param {number} ms
 * @param {false} [error]
 * @returns {Promise<T | null>}
 */
/**
 * @template T
 * @overload
 * @param {Promise<T> | (() => T | Promise<T>)} promiseOrFn
 * @param {number} ms
 * @param {boolean} [error]
 * @returns {Promise<T | null>}
 */
/**
 * @template T
 * @param {Promise<T> | (() => T | Promise<T>)} promiseOrFn
 * @param {number} ms
 * @param {boolean} [error]
 * @returns {Promise<T | null>}
 */
export async function withTimeout(promiseOrFn, ms, error = true) {
    let timeoutId;

    const actualPromise = typeof promiseOrFn === "function"
        ? promiseOrFn()
        : Promise.resolve(promiseOrFn);

    const timeoutPromise = new Promise((resolve, reject) => {
        timeoutId = setTimeout(() => {
            if (error) {
                reject(new Error(`Operation timed out: ${ms}ms`));
            } else {
                resolve(null);
            };
        }, ms);
    });

    try {
        return await Promise.race([actualPromise, timeoutPromise]);
    } finally {
        clearTimeout(timeoutId);
    };
};

/**
 * @param {Readable} stream
 * @param {number} maxBytes
 * @param {number} timeoutMs
 * @returns {Promise<{ head: Buffer<ArrayBuffer>, ended: boolean }>}
 */
function readHead(stream, maxBytes, timeoutMs) {
    return new Promise((resolve, reject) => {
        /** @type {Buffer[]} */
        const chunks = [];
        let total = 0;
        let settled = false;

        const cleanup = () => {
            clearTimeout(timer);
            stream.off("readable", onReadable);
            stream.off("end", onEnd);
            stream.off("error", onError);
        };

        /**
         * @param {unknown} err
         * @param {boolean} [ended]
         */
        const finish = (err, ended = false) => {
            if (settled) return;
            settled = true;
            cleanup();

            if (err) {
                reject(err);
                return;
            };

            resolve({
                head: Buffer.concat(chunks, total),
                ended: ended || stream.readableEnded,
            });
        };

        const onReadable = () => {
            try {
                let chunk;
                while ((chunk = stream.read()) !== null) {
                    chunks.push(chunk);
                    total += chunk.length;

                    if (total >= maxBytes) {
                        finish(null, false);
                        return;
                    };
                };
            } catch (err) {
                finish(err);
            };
        };

        const onEnd = () => finish(null, true);
        /** @param {Error} err */
        const onError = (err) => finish(err);

        // timeout 時保留已讀 head
        const timer = setTimeout(() => finish(null, false), timeoutMs);

        stream.on("readable", onReadable);
        stream.once("end", onEnd);
        stream.once("error", onError);
    });
};

const MAX_REDIRECTS = 5;
const HEAD_BYTES = 16 * 1024;   // 16 KB
const HEAD_TIMEOUT_MS = 3_000; // 3s
const USER_AGENT =
    "Mozilla/5.0 (Linux; Android 15; SM-S931B Build/AP3A.240905.015.A2; wv) " +
    "AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 " +
    "Chrome/127.0.6533.103 Mobile Safari/537.36";
let __streamSeq = 0;

/**
 * @param {string} original_url - 音檔網址
 * @param {number} [_redirectCount]
 * @returns {Promise<[Readable, { ext: string | null, mime: string | null }]>}
 */
async function fetchAudioStream(original_url, _redirectCount = 0) {
    if (_redirectCount > MAX_REDIRECTS) {
        throw new Error("Too many redirects");
    };

    // 1. 驗證 URL 安全並固定解析後的 IP
    const target = await resolveSafeURL(original_url);
    if (!target) {
        throw new Error("Unsafe URL blocked");
    };

    const controller = new AbortController();
    const headersTimeout = setTimeout(() => controller.abort(), 30_000)

    // 2. 發送請求
    let response;
    try {
        response = await axios.get(original_url, {
            headers: {
                "User-Agent": USER_AGENT,
                "Accept": "audio/*,*/*;q=0.8",
            },
            responseType: "stream",
            maxRedirects: 0,             // 禁止 axios 自動跟隨重定向
            validateStatus: () => true,  // 不因非 2xx 拋錯，自己處理狀態碼
            signal: controller.signal,
            lookup: createPinnedLookup(target),
        });
    } catch (err) {
        clearTimeout(headersTimeout);
        if (err instanceof Error && err.message.includes("canceled")) {
            throw new Error(`等待響應頭超時 (30s): ${original_url}`, { cause: err });
        };

        throw err;
    } finally {
        clearTimeout(headersTimeout);
    };

    const statusCode = response.status;

    // 3. 處理重定向
    if ([301, 302, 303, 307, 308].includes(statusCode)) {
        // 釋放目前串流避免洩漏
        response.data?.destroy?.();

        const location = response.headers["location"];
        if (!location) throw new Error("Redirect without location");

        let redirectUrl;
        try {
            redirectUrl = new URL(location, original_url).href;
        } catch {
            throw new Error("Invalid redirect location");
        };

        return fetchAudioStream(redirectUrl, _redirectCount + 1);
    };

    if (statusCode !== 200) {
        response.data?.destroy?.();
        throw new Error(response.statusText || `HTTP ${statusCode}`);
    };

    /** @type {IncomingMessage} */
    const source = response.data;
    if (!source) throw new Error("Received no stream");

    // 4. 用 buffer 檢測，避免 fileTypeFromStream 吃掉原始流
    const { head, ended } = await readHead(source, HEAD_BYTES, HEAD_TIMEOUT_MS);

    /** @type {import("file-type").FileTypeResult | undefined} */
    let fileType;
    if (head.length > 0) {
        try {
            fileType = await fileTypeFromBuffer(head);
        } catch {
            fileType = undefined;
        };
    };

    const ext = fileType?.ext || null;
    const mime = fileType?.mime?.replace(/^video\//, "audio/") || null;

    if (mime && !mime.startsWith("audio/")) {
        source.destroy();
        throw new Error("Not an audio stream");
    };

    const out = new PassThrough();
    const seq = ++__streamSeq;
    if (fetchAudioStreamDEBUG) logger.debug(`[stream #${seq}] created`);

    // 5. 把已讀的 head 寫回給呼叫者
    if (head.length > 0) {
        out.write(head);
    };

    if (ended) {
        out.end();
    } else {
        source.on("error", (/** @type {NodeJS.ErrnoException} */ err) => {
            if (out.destroyed) return;
            if (fetchAudioStreamDEBUG) logger.debug(`[stream #${seq}] 中斷: ${err.message}`);
            const isNetworkError = (
                err.message === "aborted"
                || err.message?.includes("Premature close")
                || err.code === "ECONNRESET"
                || err.code === "ETIMEDOUT"
                || err.code === "EPIPE"
            );

            if (isNetworkError) {
                if (!out.writableEnded) {
                    try { out.end(); } catch { /* noop */ };
                };

                return;
            };

            out.destroy(err);
        });

        // 呼叫者主動 destroy / close 時，釋放來源流
        out.on("close", () => {
            if (fetchAudioStreamDEBUG) logger.debug(`[stream #${seq}] out close, source.complete=${source.complete}, out.destroyed=${out.destroyed}`);
            if (!source.destroyed) source.destroy();
        });

        source.pipe(out);
    };

    return [out, { ext, mime }];
};

/**
 *
 * @param {object} options
 * @param {MusicTrack} options.track
 * @param {string | null} [options.url]
 * @param {string | null} [options.source]
 * @param {object} [options.engine] - 測試注入的音樂引擎；未提供時依 source 載入
 * @returns {Promise<[Readable, string]>} [Audio Stream - It must be an audio stream, fileType ([MediaType](https://en.wikipedia.org/wiki/Media_type))]
 */
async function getStream({ track, url, source, engine: injectedEngine }) {
    const engine = injectedEngine ?? await getMusicEngine(source ?? track?.source ?? "soundcloud");

    if (!url && track?.url) url = track.url;
    if (!url && !track) throw new Error(`無效的參數`);

    let stream, fileType;

    if (typeof engine?.getAudioStream === "function") {
        // original_track 已清除時（重啟恢復 / 已過期的投影），改以 URL / ID 字串重新解析曲目
        const payload = track?.original_track ?? url ?? track?.id;
        if (!payload) throw new Error(`無效的參數`);

        [stream, fileType] = await engine.getAudioStream(payload);
    } else if (url) { // 找不到模塊或導入失敗 就直接向url發送請求
        const [fetched_stream, fileTypes] = await fetchAudioStream(url);

        stream = fetched_stream;
        fileType = fileTypes.mime;
    } else {
        throw new Error(`無法取得串流：缺少 URL`);
    };

    return [stream, fileType];
};

/**
 *
 * @param {string} query
 * @param {number} amount
 * @param {object} [customURLData]
 * @param {boolean} [customURLData.enable]
 * @param {boolean} [customURLData.isSupportMusic]
 * @param {boolean} [customURLData.URLOnly]
 * @param {number | null} [customURLData.duration]
 * @param {string | null} [customURLData.track_name]
 * @param {boolean} [customURLData.downloadNow]
 * @param {string | null} [customURLData.fallback_title]
 * @returns {Promise<(MusicTrack)[]>}
 */
async function search_until(query, amount = 25, { enable: customURL = false, isSupportMusic = false, URLOnly = false, duration: file_duration = null, track_name = null, downloadNow = false, fallback_title = null } = {}) {
    let results = [];

    if (customURL && !isSupportMusic) {
        if (downloadNow) {
            const entry = await audioDownloadCache.download(query);
            const [
                probed,
                audioData,
            ] = await Promise.all([
                probeLocalAudioFile(entry.path),
                getAudioFileData(query, true, null),
            ]);

            audioData.title = track_name || probed?.title || fallback_title || audioData.title;
            audioData.duration = probed?.durationMs || file_duration || 0;

            const fixed = (await fixStructure([audioData]))[0];
            fixed.cachedPath = entry.path;
            fixed.cachedHash = entry.hash;

            return [fixed];
        };

        const audioData = await getAudioFileData(query, true, null);
        audioData.title = track_name || fallback_title || audioData.title;
        if (file_duration) audioData.duration = file_duration;

        const fixed_audioData = (await fixStructure([audioData]))[0];

        if (URLOnly) {
            return [fixed_audioData];
        } else {
            results.push(fixed_audioData);
        };
    };

    for (const engine of musicSearchEngine) {
        const file = await getMusicEngine(engine);

        if (!file) {
            logger.error(`找不到 搜索引擎 ${engine} 的 API模塊: ${engine}.js`);
            continue;
        };

        if (!file.search_tracks || typeof file.search_tracks !== "function") {
            logger.warn(`API模塊 ${engine}.js 沒有搜索歌曲的 search_tracks 函數 / 並非函數`);
            continue;
        };

        let tracks;
        let output = [];

        try {
            if (file.get_track_info
                && typeof file.get_track_info === "function"
                && file.validateURL
                && typeof file.validateURL === "function"
                && file.validateURL(query)
            ) {
                try {
                    output.push(await file.get_track_info(query));
                } catch {
                    output = await file.search_tracks(query);
                };
            } else {
                output = await file.search_tracks(query);
            };
        } catch (err) {
            const errorStack = util.inspect(err, { depth: null });

            logger.warn(`使用音樂搜索引擎 ${engine}.js 搜索時出錯，忽略。\n${errorStack}`);
            continue;
        };

        if (!Array.isArray(output)) {
            logger.warn(`API模塊 ${engine}.js 的 search_tracks 函數沒有返回陣列`);
            continue;
        };

        tracks = [...new Set(output)];
        tracks = tracks.slice(0, amount);
        tracks = await fixStructure(tracks);

        results.push(...tracks);

        if (results.length >= amount) {
            break;
        };
    };

    return results.slice(0, amount);
};

/**
 * Check whether a string is a valid URL
 * @param {string} str
 * @returns {boolean}
 */
function IsValidURL(str) {
    const pattern = new RegExp(
        "^(?:" + // 開頭，非捕獲組開始
        // 方案 URI
        "[a-zA-Z][a-zA-Z0-9+.-]*:(?:\\/\\/[^\\n\\r]+|[^\\n\\r]+)" + // 通訊協定 scheme:，後可接 // 或直接內容
        "|" + // 或
        // 協議相對 URL
        "\\/\\/[^\\n\\r]+" + // 以 // 開頭（省略通訊協定）
        "|" + // 或
        // 絕對路徑
        "\\/[^\\n\\r]*" + // 以 / 開頭的絕對路徑
        "|" + // 或
        // 相對路徑
        "\\.{1,2}\\/[^\\n\\r]*" + // 以 ./ 或 ../ 開頭的相對路徑
        "|" + // 或
        // 僅查詢字串
        "\\?[^\\n\\r]*" + // 僅查詢字串（? 開頭）
        "|" + // 或
        // 僅片段識別碼
        "\\#[^\\n\\r]*" + // 僅片段識別碼（# 開頭）
        "|" + // 或
        // IPv6、IPv4 或 localhost
        "(?:" + // 非捕獲組
        "(?:\\[[0-9a-fA-F:]+\\]|\\d{1,3}(?:\\.\\d{1,3}){3}|localhost)" + // IPv6 位址、IPv4 位址、localhost
        "(?::\\d+)?" + // 可選連接埠
        "(?:(?:\\/|\\?|\\#)[^\\n\\r]*)?" + // 可選路徑 / 查詢 / 片段
        ")" +
        "|" + // 或
        // 完整網域名稱
        "(?:" +
        "(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\\.)+" + // 子域名（至少一層）
        "[a-zA-Z]{2,}\\.?" + // 頂級域名（至少兩個字母），可選結尾點
        "(?::\\d+)?" + // 可選連接埠
        "(?:(?:\\/|\\?|\\#)[^\\n\\r]*)?" + // 可選路徑 / 查詢 / 片段
        ")" +
        ")$", // 結尾
        "i", // 不區分大小寫
    );

    return !!str && !!pattern.test(str);
};

/**
 * @param {typeof musicSearchEngine[number]} engine_id
 */
export async function getMusicEngine(engine_id) {
    return (await Promise.all(
        ["js", "ts"]
            .map(async (ext) => {
                try {
                    return await import(new URL(`./${engine_id}.${ext}`, import.meta.url).href)
                } catch {
                    return null;
                };
            }))
    )
        .filter(e => e !== null)[0] || null;
};

/**
 * Check whether a string is a valid URL and we support it
 * @param {string} url
 * @returns {Promise<boolean>}
 */
async function IsSupportMusicURL(url) {
    if (!IsValidURL(url)) return false;

    const checks = musicSearchEngine.map(async (engine_id) => {
        try {
            const engine = await getMusicEngine(engine_id);

            const validateURL = engine?.validateURL;
            return typeof validateURL === "function" && await validateURL(url);
        } catch {
            return false;
        };
    });

    const results = await Promise.all(checks);
    return results.some(Boolean);
};

/**
 * Convert Google Drive sharing URL to direct download URL
 * @param {string} sharingURL
 * @returns {string | null} null if URL is invalid
 */
function GDriveDirectLink(sharingURL) {
    let url;
    try {
        url = new URL(sharingURL);
    } catch {
        return null;
    };

    if (!["drive.google.com", "docs.google.com"].includes(url.hostname.toLowerCase())) {
        return null;
    };

    const idExtractor = /\/d\/([A-Za-z0-9_-]{10,})(?:\/|$)/;
    const result = idExtractor.exec(url.pathname);

    if (!result) {
        return null;
    };

    return `https://drive.google.com/uc?export=download&id=${result[1]}`;
};

/**
 *
 * @param {string} url
 * @param {number | null} [statusCodeMatch]
 * @returns {Promise<boolean>}
 */
async function URLAvaliable(url, statusCodeMatch = null) {
    try {
        let currentUrl = url;

        for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
            const target = await resolveSafeURL(currentUrl);
            if (!target) return false;

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10_000);

            let response;
            try {
                response = await axios.head(currentUrl, {
                    maxRedirects: 0,
                    validateStatus: () => true,
                    signal: controller.signal,
                    lookup: createPinnedLookup(target),
                });
            } finally {
                clearTimeout(timer);
            };

            if ([301, 302, 303, 307, 308].includes(response.status)) {
                const location = response.headers["location"];
                if (!location) return false;

                let redirectUrl;
                try {
                    redirectUrl = new URL(location, currentUrl).href;
                } catch {
                    return false;
                };

                if (redirectCount >= MAX_REDIRECTS) return false;
                currentUrl = redirectUrl;
                continue;
            };

            return (
                response.status >= 200 && response.status < 300
                && (
                    (statusCodeMatch === null)
                    || (
                        statusCodeMatch === response.status
                    )
                )
            );
        };

        return false;
    } catch {
        return false;
    };
};

/**
 * @returns {Promise<boolean>}
 */
async function IsFFprobeInstalled() {
    const exec = util.promisify(callbackExec);

    try {
        await exec("ffprobe -version");
        return true;
    } catch {
        return false;
    };
};

/**
 * 以 ffprobe 探測本地音訊檔案的時長與標題；失敗回傳 null。
 * @param {string} path
 * @param {number} [timeoutMs]
 * @returns {Promise<{ durationMs: number | null, title: string | null } | null>}
 */
async function probeLocalAudioFile(path, timeoutMs = 15000) {
    if (!(await IsFFprobeInstalled())) return null;
    if (typeof path !== "string" || !path) return null;

    return new Promise((resolve) => {
        const args = [
            "-v", "quiet",
            "-print_format", "json",
            "-show_entries", "format=duration",
            "-show_entries", "format_tags=title",
            path,
        ];

        const proc = spawn("ffprobe", args);
        let stdout = "";
        const timer = setTimeout(() => {
            try { proc.kill("SIGKILL"); } catch { /* noop */ }
        }, timeoutMs);

        proc.stdout.on("data", (data) => { stdout += data; });
        proc.on("close", (code) => {
            clearTimeout(timer);
            if (code !== 0) {
                resolve(null);
                return;
            };

            try {
                const parsed = JSON.parse(stdout);
                const dur = parseFloat(parsed?.format?.duration);
                const title = typeof parsed?.format?.tags?.title === "string" ? parsed.format.tags.title : null;

                resolve({
                    durationMs: Number.isFinite(dur) ? dur * 1000 : null,
                    title,
                });
            } catch {
                resolve(null);
            };
        });

        proc.on("error", () => {
            clearTimeout(timer);
            resolve(null);
        });
    });
};

/**
 * @param {string} url
 * @param {number} [timeoutMs]
 * @returns {Promise<number | null>} returns 0 if FFprobe is not installed
 */
async function getAudioDuration(url, timeoutMs = 15000) {
    if (!(await IsFFprobeInstalled())) {
        return 0;
    };

    // 1. 確保 URL 以 http:// 或 https:// 開頭，防止選項注入
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
        return 0;
    };

    // 2. 透過安全下載快取取得本地檔案，再由 ffprobe 探測（避免 ffprobe 自行連線繞過 SSRF 檢查）
    try {
        const entry = await audioDownloadCache.download(url);
        const probed = await probeLocalAudioFile(entry.path, timeoutMs);
        return probed?.durationMs ?? null;
    } catch (err) {
        logger.error(`getAudioDuration 失敗: ${err instanceof Error ? err.message : String(err)}`);
        return null;
    };
};

/**
 * @param {string} url
 * @param {number} [timeoutMs]
 * @returns {Promise<string | null>}
 */
export async function getAudioTitle(url, timeoutMs = 15000) {
    if (!(await IsFFprobeInstalled())) {
        return null;
    };

    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
        return null;
    };

    // 透過安全下載快取取得本地檔案，再由 ffprobe 探測（避免 ffprobe 自行連線繞過 SSRF 檢查）
    try {
        const entry = await audioDownloadCache.download(url);
        const probed = await probeLocalAudioFile(entry.path, timeoutMs);
        return probed?.title ?? null;
    } catch (err) {
        logger.error(`getAudioTitle 失敗: ${err instanceof Error ? err.message : String(err)}`);
        return null;
    };
};

/**
 *
 * @overload
 * @param {null} queue
 * @param {BaseInteraction | null} [interaction]
 * @param {DogClient | null} [client]
 * @returns {Promise<EmbedBuilder>}
 *
 * @overload
 * @param {MusicQueue} queue
 * @param {BaseInteraction | null} [interaction]
 * @param {DogClient | null} [client]
 * @returns {Promise<EmbedBuilder | null>}
 *
 * @overload
 * @param {MusicQueue | null} queue
 * @param {BaseInteraction | null} [interaction]
 * @param {DogClient | null} [client]
 * @returns {Promise<EmbedBuilder | null>}
 *
 * @param {MusicQueue | null} queue
 * @param {BaseInteraction | null} [interaction]
 * @param {DogClient | null} [client]
 */
async function noMusicIsPlayingEmbed(queue, interaction = null, client = global._client) {
    const emoji_cross = await get_emoji("crosS", client);

    return !(queue?.isPlaying?.()) || !(queue?.currentTrack)
        ? new EmbedBuilder()
            .setColor(embed_error_color)
            .setTitle(`${emoji_cross} | 沒有音樂正在播放`)
            .setEmbedFooter(interaction)

        : null;
};

/**
 *
 * @param {BaseInteraction | null} [interaction]
 * @param {DogClient | null} [client] - Discord Client
 * @returns {Promise<EmbedBuilder>}
 */
async function youHaveToJoinVC_Embed(interaction = null, client = global._client) {
    const emoji_cross = await get_emoji("crosS", client);

    return new EmbedBuilder()
        .setColor(embed_error_color)
        .setTitle(`${emoji_cross} | 你需要先進到一個語音頻道`)
        .setDescription("若你已經在一個語音頻道，請確認我有權限看的到頻道，或是退出再重新加入一次語音頻道")
        .setEmbedFooter(interaction);
};

export {
    getQueue,
    getQueues,
    getPlayingPlayers,
    getStream,
    get_redirected_url,
    fixStructure,
    search_until,
    fetchAudioStream,
    IsValidURL,
    IsSupportMusicURL,
    GDriveDirectLink,
    URLAvaliable,
    IsFFprobeInstalled,
    getAudioDuration,
    probeLocalAudioFile,
    audioDownloadCache,
    noMusicIsPlayingEmbed,
    youHaveToJoinVC_Embed,
    MusicQueue,
    MusicTrack,
    loopStatus,
    queueListTrackPerPage,
};
