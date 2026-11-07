/**
 * Wingdings 翻譯器
 * 基於 LingoJam: https://lingojam.com/WingdingsTranslator
 *
 * 原理：
 *   - Wingdings 是一種"dingbat"字體，鍵盤字符 A-Z/0-9 映射到各種符號
 *   - Unicode 聯盟收錄了這些符號，所以我們可以輸出真正的 Unicode 符號
 *   - 在每個符號後追加 U+F10E（私有區字符），用於"防止 emoji 渲染"
 */

// ── 防止 emoji 渲染的隱藏字符 ──
const ANTI_EMOJI = '\uF10E';

// ── Wingdings 符號 → 英文字符（反向映射） ──
const WINGDINGS_TO_TEXT: Record<string, string> = {
    // 數字 0-9
    '\u{1F4C1}': '0', // 📁
    '\u{1F4C2}': '1', // 📂
    '\u{1F4C4}': '2', // 📄
    '\u{1F5CF}': '3', // 🗏
    '\u{1F5D0}': '4', // 🗐
    '\u{1F5C4}': '5', // 🗄
    '\u{231B}': '6', // ⌛
    '\u{1F587}': '7', // 🖇
    '\u{1F5B0}': '8', // 🖰
    '\u{1F5B2}': '9', // 🖲

    // 標點符號
    '\u{270F}': '!',  // ✏
    '\u{2702}': '"',  // ✂
    '\u{2701}': '#',  // ✁
    '\u{1F453}': '$', // 👓
    '\u{1F56D}': '%', // 🕭
    '\u{1F56E}': '&', // 🕮
    '\u{1F56F}': "'", // 🕯
    '\u{1F57F}': '(', // 🕿
    '\u{2706}': ')',  // ✆
    '\u{1F582}': '*', // 🖂
    '\u{1F583}': '+', // 🖃
    '\u{1F4EA}': ',', // 📪
    '\u{1F4EB}': '-', // 📫
    '\u{1F4EC}': '.', // 📬
    '\u{1F4ED}': '/', // 📭
    '\u{1F5B3}': ':', // 🖳
    '\u{1F5B4}': ';', // 🖴
    '\u{1F5B5}': '<', // 🖵
    '\u{1F5B6}': '=', // 🖶
    '\u{2707}': '>',  // ✇
    '\u{270D}': '?',  // ✍

    // 大寫字母 A-Z
    '\u{270C}': 'A',  // ✌
    '\u{1F44C}': 'B', // 👌
    '\u{1F44D}': 'C', // 👍
    '\u{1F44E}': 'D', // 👎
    '\u{263C}': 'E',  // ☼
    '\u{263E}': 'F',  // ☾
    '\u{263D}': 'G',  // ☽
    '\u{263F}': 'H',  // ☿
    '\u{270B}': 'I',  // ✋
    '\u{263A}': 'J',  // ☺
    '\u{1F600}': 'K', // 😀
    '\u{2639}': 'L',  // ☹
    '\u{1F4A3}': 'M', // 💣
    '\u{2620}': 'N',  // ☠
    '\u{2690}': 'O',  // ⚐
    '\u{1F3F1}': 'P', // 🏱
    '\u{2708}': 'Q',  // ✈
    '\u{261C}': 'R',  // ☜
    '\u{1F4A7}': 'S', // 💧
    '\u{2744}': 'T',  // ❄
    '\u{1F546}': 'U', // 🕆
    '\u{271E}': 'V',  // ✞
    '\u{1F548}': 'W', // 🕈
    '\u{2720}': 'X',  // ✠
    '\u{2721}': 'Y',  // ✡
    '\u{262A}': 'Z',  // ☪

    // 小寫字母 a-z 及符號
    '\u{262F}': '[',  // ☯
    '\u{1F506}': '\\',// 🔆
    '\u{2628}': ']',  // ☨
    '\u{2648}': '^',  // ♈
    '\u{2649}': '_',  // ♉
    '\u{264A}': '`',  // ♊
    '\u{264B}': 'a',  // ♋
    '\u{264C}': 'b',  // ♌
    '\u{264D}': 'c',  // ♍
    '\u{264E}': 'd',  // ♎
    '\u{264F}': 'e',  // ♏
    '\u{2650}': 'f',  // ♐
    '\u{2651}': 'g',  // ♑
    '\u{2652}': 'h',  // ♒
    '\u{2653}': 'i',  // ♓
    '\u{1F670}': 'j', // 🙰
    '\u{1F675}': 'k', // 🙵
    '\u{25EF}': 'l',  // ◯
    '\u{274D}': 'm',  // ❍
    '\u{25A0}': 'n',  // ■
    '\u{25A1}': 'o',  // □
    '\u{25FB}': 'p',  // ◻
    '\u{2751}': 'q',  // ❑
    '\u{2752}': 'r',  // ❒
    '\u{2B27}': 's',  // ⬧
    '\u{25EB}': 't',  // ⧫
    '\u{25C6}': 'u',  // ◆
    '\u{2756}': 'v',  // ❖
    '\u{2B25}': 'w',  // ⬥
    '\u{2327}': 'x',  // ⌧
    '\u{2353}': 'y',  // ⍓
    '\u{2318}': 'z',  // ⌘
    '\u{2740}': '{',  // ❀
    '\u{273F}': '|',  // ✿
    '\u{275D}': '}',  // ❝
    '\u{275E}': '~',  // ❞
};

// ── 由反向映射生成正向映射：英文字符 → Wingdings 符號 ──
const TEXT_TO_WINGDINGS = Object.fromEntries(
    Object
        .entries(WINGDINGS_TO_TEXT)
        .map(([wingdings, text]) => [text, wingdings]),
);

/**
 * 英文字符 → Wingdings 符號
 * @param {string} text - 要轉換的文字
 * @param {boolean} [addAntiEmoji] - 是否在符號後追加 U+F10E (anti emoji)
 * @returns {string}
 */
export function toWingdings(text: string, addAntiEmoji: boolean = false): string {
    let out = '';
    for (const ch of text) {
        const sym = TEXT_TO_WINGDINGS[ch];
        if (sym) out += addAntiEmoji ? sym + ANTI_EMOJI : sym;
        else out += ch; // 未映射的字符原樣保留
    };

    return out;
};

/**
 * Wingdings 符號 → 英文字符
 */
export function fromWingdings(text: string): string {
    // 先移除 anti-emoji 隱藏字符
    const cleaned = text.split(ANTI_EMOJI).join('');
    let out = '';
    for (const ch of cleaned) {
        out += WINGDINGS_TO_TEXT[ch] ?? ch; // 未映射的字符原樣保留
    };

    return out;
};
