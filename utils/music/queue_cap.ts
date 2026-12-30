export const MUSIC_QUEUE_MAX_TRACKS = 100;

/**
 * 音樂佇列是否已達上限（拒收新曲目，防止佇列無界增長與持久化膨脹）。
 * @param trackCount 目前佇列中的曲目數
 * @returns 是否已達上限
 */
export function isMusicQueueFull(trackCount: number): boolean {
    return trackCount >= MUSIC_QUEUE_MAX_TRACKS;
}
