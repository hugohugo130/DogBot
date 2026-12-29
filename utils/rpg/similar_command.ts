/**
 * 計算兩個字串之間的 Damerau-Levenshtein 距離
 *
 * 取代、刪除、插入、相鄰轉置的成本皆為 1只保留最後三列距離矩陣，
 * 參考 Git 的 `levenshtein.c` 實作 (https://github.com/git/git/blob/15db4e7f4ac20cc41902a2479c7784fff8edf2e9/levenshtein.c)
 */
export function damerauLevenshtein(string1: string, string2: string): number {
    const len1 = string1.length;
    const len2 = string2.length;

    if (len1 === 0) return len2;
    if (len2 === 0) return len1;

    let row0 = new Array<number>(len2 + 1).fill(0);
    let row1 = new Array<number>(len2 + 1).fill(0);
    let row2 = new Array<number>(len2 + 1).fill(0);

    for (let j = 0; j <= len2; j++) {
        row1[j] = j;
    };

    for (let i = 0; i < len1; i++) {
        row2[0] = i + 1;

        for (let j = 0; j < len2; j++) {
            // substitution
            row2[j + 1] = row1[j] + (string1[i] !== string2[j] ? 1 : 0);

            // swap (adjacent transposition)
            if (
                i > 0 &&
                j > 0 &&
                string1[i - 1] === string2[j] &&
                string1[i] === string2[j - 1] &&
                row2[j + 1] > row0[j - 1] + 1
            ) {
                row2[j + 1] = row0[j - 1] + 1;
            };

            // deletion
            if (row2[j + 1] > row1[j + 1] + 1) {
                row2[j + 1] = row1[j + 1] + 1;
            };

            // insertion
            if (row2[j + 1] > row2[j] + 1) {
                row2[j + 1] = row2[j] + 1;
            };
        };

        const dummy = row0;
        row0 = row1;
        row1 = row2;
        row2 = dummy;
    };

    return row1[len2];
};

export interface SimilarCommandCandidate {
    /** 候選指令字面（正規指令或 redirect 別名） */
    command: string;
    /** 執行時實際會導向的指令（正規指令為自身，別名為 redirect 目標） */
    resolvesTo: string;
};

const MAX_SIMILAR_COMMANDS = 10;
const MIN_CANDIDATE_LENGTH = 3;

/**
 * 依 Damerau-Levenshtein 距離找出輸入可能誤打的指令
 *
 * - 候選長度 ≤ 2 一律排除 (MIN_CANDIDATE_LENGTH)
 * - 門檻依候選長度：`distance <= max(1, floor(len / 3))`
 * - 排序：距離升序 → 同距離正規指令優先 → 字母序
 * - 依 `resolvesTo` 去重，只保留排序最前者；展示維持命中的原字
 */
export function findSimilarCommands(
    input: string,
    candidates: SimilarCommandCandidate[],
    maxResults: number = MAX_SIMILAR_COMMANDS,
): string[] {
    if (!input) return [];
    if (maxResults <= 0) return [];

    const scored: {
        command: string;
        resolvesTo: string;
        distance: number;
    }[] = [];

    for (const candidate of candidates) {
        if (candidate.command.length < MIN_CANDIDATE_LENGTH) continue;

        const threshold = Math.max(1, Math.floor(candidate.command.length / 3));
        const distance = damerauLevenshtein(input, candidate.command);
        if (distance > threshold) continue;

        scored.push({ command: candidate.command, resolvesTo: candidate.resolvesTo, distance });
    };

    scored.sort((a, b) => {
        if (a.distance !== b.distance) return a.distance - b.distance;

        const aIsCanonical = a.command === a.resolvesTo;
        const bIsCanonical = b.command === b.resolvesTo;
        if (aIsCanonical !== bIsCanonical) return aIsCanonical ? -1 : 1;

        return a.command < b.command ? -1 : a.command > b.command ? 1 : 0;
    });

    const seenTargets = new Set<string>();
    const results: string[] = [];

    for (const entry of scored) {
        if (seenTargets.has(entry.resolvesTo)) continue;
        seenTargets.add(entry.resolvesTo);
        results.push(entry.command);

        if (results.length >= maxResults) break;
    };

    return results;
};
