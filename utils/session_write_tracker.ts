/**
 * 追蹤各類 session 快照最近一次成功寫入的內容（序列化後的 sessions，或 null 表示已清空）。
 * 內容未變時跳過重複寫入，減少 2 分鐘排程與互動處理器的高頻檔案寫入。
 */
export class SessionWriteTracker {
    #lastWritten = new Map<string, string | null>();

    /**
     * @param kind 快照種類
     * @param serialized 欲寫入的 sessions 序列化內容，或 null 表示清空
     * @returns 是否可跳過本次寫入（內容與上次成功寫入相同）
     */
    shouldSkip(kind: string, serialized: string | null): boolean {
        return this.#lastWritten.has(kind) && this.#lastWritten.get(kind) === serialized;
    }

    /**
     * @param kind 快照種類
     * @param serialized 實際寫入的 sessions 序列化內容，或 null 表示已清空
     */
    record(kind: string, serialized: string | null): void {
        this.#lastWritten.set(kind, serialized);
    }
}
