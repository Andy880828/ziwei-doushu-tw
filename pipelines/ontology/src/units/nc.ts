// 倪師內容（NC）偵測的唯一決定點。規則照 P2-3a 報告 §4（原型 linemeta.py）：
//   1. 先刪掉否定語「非倪师断法」（《全書》卷二十二宫断语那一行用它聲明「不是」倪師斷法，不刪會誤判）；
//   2. 再比對標記字詞：倪师、倪海厦、倪氏、《天纪》、天纪》；
//   3. 有標記時切句（。！？；），每一句都有標記＝pure，否則＝mixed。
// 區塊級歸屬（「基于倪师 168 主辅煞组合矩阵」整段）另由 NC_BLOCKS 決定，見下方。

import { pyStrip } from "../text.ts";

export const NC_CLASSES = ["none", "pure", "mixed"] as const;
export type NcClass = (typeof NC_CLASSES)[number];

/** 否定語：出現時先刪掉再比對標記。 */
export const NC_NEGATIONS: readonly string[] = ["非倪师断法"];

/** 標記字詞（簡體原文）。 */
export const NC_MARKER_RE = /倪师|倪海厦|倪氏|《天纪》|天纪》/u;

const SENTENCE_RE = /[^。！？；]*[。！？；]?/gu;

/** 去掉否定語之後的文字；偵測只看這個。 */
export function stripNegations(text: string): string {
  let t = text;
  for (const n of NC_NEGATIONS) t = t.replaceAll(n, "");
  return t;
}

/** 行級（文字本身）的 NC 類別。 */
export function detectNc(text: string): NcClass {
  const t = stripNegations(text);
  if (!NC_MARKER_RE.test(t)) return "none";
  const sents = [...t.matchAll(SENTENCE_RE)].map((m) => m[0]).filter((s) => pyStrip(s) !== "");
  return sents.every((s) => NC_MARKER_RE.test(s)) ? "pure" : "mixed";
}

/**
 * 區塊級歸屬的決定點。區塊內的行（組合標題與內文）本身沒有倪師字樣，因區塊開頭的出處聲明而歸為 NC。
 * - opener：區塊開頭那一行的辨識式（同坐樣板「…基于倪师 168 主辅煞组合矩阵…」）
 * - isNc：目前的判定。**使用者改判時只改這裡**，重跑 `units build` 即重算每個單元的 nc。
 * 區塊範圍：opener 所在的二級標題段（`## ` 起，到下一個 `## `、`**【…】**`、`---` 或讀本結尾），
 * 範圍內每一行都標 nc_block；文字本身已有標記的行保留自己的 nc_text。
 */
export const NC_BLOCKS = {
  matrix168: {
    opener: /基于倪师 ?\d+ ?主辅煞组合矩阵/u,
    isNc: true,
    why: "P2-3a §4：區塊開頭聲明「基于倪师 168 主辅煞组合矩阵」，其下 168 個組合標題與內文沒有倪師字樣；使用者尚未決定，先保守視為 NC（ARCHITECTURE「倪師內容」）。",
  },
} as const satisfies Record<string, { opener: RegExp; isNc: boolean; why: string }>;
export type NcBlockId = keyof typeof NC_BLOCKS;
export const NC_BLOCK_IDS = Object.keys(NC_BLOCKS) as NcBlockId[];

/** 區塊開頭行屬於哪個區塊（沒有就是 null）。 */
export function ncBlockOpener(text: string): NcBlockId | null {
  for (const id of NC_BLOCK_IDS) if (NC_BLOCKS[id].opener.test(text)) return id;
  return null;
}

/**
 * 最終的 nc：文字本身有標記就照文字；否則在 NC 區塊內且該區塊判為 NC 時算 pure（整行都因歸屬而是 NC）。
 */
export function finalNc(ncText: NcClass, block: NcBlockId | null): NcClass {
  if (ncText !== "none") return ncText;
  if (block !== null && NC_BLOCKS[block].isNc) return "pure";
  return "none";
}
