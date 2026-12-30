export const SEND_QUEUE_MAX = 100;

/**
 * 有上限的 sendQueue 入列：佇列已滿時拒收新項目，防止日誌外送佇列無界增長。
 * @param queue 待入列的佇列（global.sendQueue）
 * @param info 欲外送的日誌項目
 * @returns 是否成功入列
 */
export function enqueueSendQueue(queue: unknown, info: unknown): boolean {
    if (!Array.isArray(queue) || queue.length >= SEND_QUEUE_MAX) {
        return false;
    }
    queue.push(info);
    return true;
}
