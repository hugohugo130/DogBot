import {
    isLoggerDebug,
} from "./logger.js";

// 單一進度 session：同一時間只允許一個類別顯示進度。
// 進度只寫入 process.stdout（與 winston Console 相同的流），
// 僅在 TTY 且非 DEBUG 時顯示；完成態由呼叫者用 logger 寫聚合摘要。
let activeCategory: string | null = null;
let displayed: boolean = false;

function isEnabled(): boolean {
    return !isLoggerDebug() && process.stdout.isTTY === true;
};

export function startProgress(category: string) {
    if (activeCategory !== null) return;
    activeCategory = category;
};

export function updateProgress(detail: string) {
    if (activeCategory === null || !isEnabled()) return;
    process.stdout.write(`\r\x1b[2K[${activeCategory}] ${detail}`);
    displayed = true;
};

export function clearProgress() {
    if (activeCategory === null) return;
    if (displayed) {
        process.stdout.write("\r\x1b[2K");
        displayed = false;
    };
};

export function finishProgress() {
    if (activeCategory === null) return;
    if (displayed) {
        process.stdout.write("\r\x1b[2K");
        displayed = false;
    };

    activeCategory = null;
};
