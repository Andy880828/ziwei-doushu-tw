// 版面規則（P2-3e2）：行的版面角色代碼、結構行的作用範圍（scopeOf）、〔词义〕的術語切法與預測（predictGloss）。
//
// 這幾條是單一決定點：pipelines 的 units（依附關係的掃描、結構規則的歸納與 units verify）與這裡的讀本查詢共用同一份，
// 方向只能是 pipelines → knowledge。改動任何一條，units verify 的摘要與 kg-check 的結果都會跟著變，要一起重跑。
import type { LineMeta } from "./format.ts";

/** 行的版面角色代碼（以行 id 或版面位置為索引的 Uint8Array 用）。absent＝不在單元表；blank＝空行；dep＝可被依附的行（內容、渲染） */
export const META = { absent: 0, blank: 1, dep: 2, h1: 3, h2: 4, h3: 5, hr: 6, glossary: 7, intro: 8, quote: 9 } as const;
export type MetaCode = (typeof META)[keyof typeof META];

/** 圖譜檔的 LineMeta → 代碼 */
export const META_OF_LINE: Readonly<Record<LineMeta, MetaCode>> = {
  dep: META.dep, h1: META.h1, h2: META.h2, h3: META.h3, hr: META.hr, glossary: META.glossary, intro: META.intro, quote: META.quote,
};

const isBoundary = (m: number, level: number): boolean => {
  // level：h1、h2 只被 h1/h2/hr 截斷；h3 另外被 h3 截斷；段落型（引言、小標、〔词义〕、> 引言）被 h1/h2/h3/hr 截斷
  if (m === META.h1 || m === META.h2 || m === META.hr) return true;
  if (m === META.h3) return level === META.h3 || level === META.intro || level === META.glossary || level === META.quote;
  return false;
};

/**
 * 結構行在讀本中的作用範圍：回傳範圍內可被依附的行（dep）的位置；第二個值表示是否用了 fallback。
 * ids 是行的序列，meta[ids[q]] 是第 q 行的代碼（查詢端用恆等的 ids 加上依位置排的 meta 也可以）。
 * - h1、h2：到下一個 h1、h2、--- 為止；h3：另外到下一個 h3 為止；---：到下一個 --- 或 h1 為止。
 * - 引言、小標：往後到段落結束（空行）；段落內沒有可依附的行時，改成到下一個標題為止。
 * - 〔词义〕：往前到段落開頭；段落內沒有可依附的行時，改成往前到上一個標題為止。
 * - > 引言／附註：所在標題段的前後全部（它可能在段首當引言，也可能在段尾當附註，例：健康段尾的「不是医学诊断」）。
 */
export function scopeOf(ids: ArrayLike<number>, meta: ArrayLike<number>, p: number): [number[], boolean] {
  const m = meta[ids[p]!]!;
  const out: number[] = [];
  const n = ids.length;
  if (m === META.h1 || m === META.h2 || m === META.h3) {
    for (let q = p + 1; q < n; q++) {
      const x = meta[ids[q]!]!;
      if (isBoundary(x, m)) break;
      if (x === META.dep) out.push(q);
    }
    return [out, false];
  }
  if (m === META.hr) {
    for (let q = p + 1; q < n; q++) {
      const x = meta[ids[q]!]!;
      if (x === META.hr || x === META.h1) break;
      if (x === META.dep) out.push(q);
    }
    return [out, false];
  }
  if (m === META.quote) {
    for (let q = p - 1; q >= 0; q--) {
      const x = meta[ids[q]!]!;
      if (isBoundary(x, m)) break;
      if (x === META.dep) out.push(q);
    }
    for (let q = p + 1; q < n; q++) {
      const x = meta[ids[q]!]!;
      if (isBoundary(x, m)) break;
      if (x === META.dep) out.push(q);
    }
    return [out, false];
  }
  const step = m === META.glossary ? -1 : 1;
  for (let q = p + step; q >= 0 && q < n; q += step) {
    const x = meta[ids[q]!]!;
    if (x === META.blank || isBoundary(x, m)) break;
    if (x === META.dep) out.push(q);
  }
  if (out.length > 0) return [out, false];
  for (let q = p + step; q >= 0 && q < n; q += step) {
    const x = meta[ids[q]!]!;
    if (isBoundary(x, m)) break;
    if (x === META.dep) out.push(q);
  }
  return [out, true];
}

/**
 * 一行〔词义〕最多解釋幾個術語。2026-11-24 全量實測：〔词义〕的術語數最多 5；
 * 段落觸發 6 個以上的新術語時只列前 5 個（例：1951-01-11-8-female 感情婚姻，「对冲」排第 6 被截掉）。
 * units build 會斷言觀察到的最大值正好是這個數；圖譜檔記下編譯時的值，載入時不同就拒絕。
 */
export const GLOSS_MAX_TERMS = 5;

/** 〔词义〕行的術語：去掉「〔词义〕」後以「；」切開，「術語：解釋」的術語部分（解釋裡的「；」接在上一個術語後面）。 */
export function glossTerms(text: string): string[] {
  const s = text.trim();
  if (!s.startsWith("〔词义〕")) throw new Error(`不是〔词义〕行：${s.slice(0, 30)}`);
  const out: string[] = [];
  for (const piece of s.slice("〔词义〕".length).split("；")) {
    const m = /^([^：，。（）「」]{1,8})：/u.exec(piece);
    if (m) out.push(m[1]!);
  }
  if (out.length === 0) throw new Error(`〔词义〕行抽不到術語：${s.slice(0, 40)}`);
  return out;
}

/**
 * 一個段落（連續、中間沒有空行的內文行）後面接的〔词义〕術語序列：依行序把各行的觸發術語（行內順序）串起來，
 * 扣掉同一讀本前面已解釋過的（before，術語位元遮罩），取前 GLOSS_MAX_TERMS 個。空陣列＝這個段落後面不接〔词义〕。
 */
export function predictGloss<T>(lines: readonly T[], before: number, order: (line: T) => ArrayLike<number>): number[] {
  const seq: number[] = [];
  let seen = before;
  for (const d of lines) {
    const o = order(d);
    for (let i = 0; i < o.length; i++) {
      const t = o[i]!;
      if ((seen >> t) & 1) continue;
      seen |= 1 << t;
      seq.push(t);
    }
  }
  return seq.slice(0, GLOSS_MAX_TERMS);
}
