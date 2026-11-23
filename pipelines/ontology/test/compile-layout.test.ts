// kg-compile 的純函式（P2-3e）：版面次序、空行模型、樣板層去倪師版本的槽位對應。
import { describe, expect, it } from "vitest";
import { SEQ_END, SEQ_START } from "@ziwei/knowledge";
import { buildBlanks, buildOrder, layoutKeys } from "../src/compile/layout.ts";
import { mergeVariants, templateVariant } from "../src/compile/variants.ts";

const { pairKey, L_START, L_END } = layoutKeys;

/** 由讀本序列（成員鍵）累加出 buildOrder／buildBlanks 的輸入（同 layout.ts 的 worker，空行寫成 0） */
function stats(seqs: number[][]): { adj: Map<number, number>; posSum: Map<number, number>; posCnt: Map<number, number>; blanks: Map<number, number> } {
  const adj = new Map<number, number>(), posSum = new Map<number, number>(), posCnt = new Map<number, number>(), blanks = new Map<number, number>();
  const inc = (m: Map<number, number>, k: number, n = 1): void => void m.set(k, (m.get(k) ?? 0) + n);
  for (const s of seqs) {
    let prev = L_START, nb = 0;
    const first: number[] = [];
    for (const x of s) {
      if (x === 0) {
        nb++;
        continue;
      }
      inc(blanks, pairKey(prev, x) * 8 + nb);
      prev = x;
      nb = 0;
      if (!first.includes(x)) first.push(x);
    }
    inc(blanks, pairKey(prev, L_END) * 8 + nb);
    first.forEach((x, i) => {
      inc(posSum, x, i);
      inc(posCnt, x);
      if (i > 0) inc(adj, pairKey(first[i - 1]!, x));
    });
  }
  return { adj, posSum, posCnt, blanks };
}

describe("版面次序", () => {
  it("各讀本次序一致時，重現每一份讀本（只看過相鄰對也行）", () => {
    const seqs = [[1, 3, 5], [2, 3, 4], [1, 2, 4, 5], [-7, 1, 4]];
    const s = stats(seqs);
    const { order, conflicts } = buildOrder(s.adj, s.posSum, s.posCnt);
    expect(conflicts).toBe(0);
    const rank = new Map(order.map((m, i) => [m, i]));
    for (const q of seqs) expect([...q].sort((a, b) => rank.get(a)! - rank.get(b)!)).toEqual(q);
  });
  it("兩種先後都出現的相鄰對不採用並計數；結果與輸入次序無關", () => {
    const s = stats([[1, 2, 3], [2, 1, 3]]);
    const o = buildOrder(s.adj, s.posSum, s.posCnt);
    expect(o.conflicts).toBe(1);
    expect(o.conflictPairs).toEqual([[1, 2]]);
    expect(o.order[2]).toBe(3);
    const s2 = stats([[2, 1, 3], [1, 2, 3]]);
    expect(buildOrder(s2.adj, s2.posSum, s2.posCnt).order).toEqual(o.order);
  });
  it("有環時依平均位置挑，仍然排出全部成員", () => {
    const s = stats([[1, 2], [2, 3], [3, 1]]);
    const o = buildOrder(s.adj, s.posSum, s.posCnt);
    expect(o.order.sort()).toEqual([1, 2, 3]);
    expect(o.cycleBreaks).toBeGreaterThan(0);
  });
});

describe("空行模型", () => {
  it("前一行最常見的值當預設，（前, 後）不同才另記；哨兵換成 SEQ_START／SEQ_END", () => {
    // 1 後面通常空 1 行，但接 9 時空 2 行；開頭前面沒有空行、結尾前空 1 行
    const s = stats([[1, 0, 2, 0], [1, 0, 3, 0], [1, 0, 0, 9, 0]]);
    const b = buildBlanks(s.blanks);
    expect(b.after).toEqual([[1, 1], [2, 1], [3, 1], [9, 1]]);
    expect(b.pairs).toEqual([[1, 9, 2]]);
    expect(b.pairConflicts).toBe(0);
    const s2 = stats([[0, 1]]);
    expect(buildBlanks(s2.blanks).after).toEqual([[SEQ_START, 1]]);
    expect(SEQ_END).not.toBe(SEQ_START);
  });
});

describe("樣板層的去倪師版本 → 產生器的家族槽位", () => {
  const tpl = { templateS: "你的{P}有{S}、{S}。倪师说第{N}集", slotCount: 4, dropped: false };
  it("草稿刪掉的槽位跟著刪，其餘對到原家族槽位", () => {
    const v = templateVariant({ ...tpl, draftS: "你的{P}有{S}、{S}。", slotMap: [0, 1, 2] }, "", "", "CC-BY-4.0");
    expect(v).toEqual({ dropped: false, parts: ["你的", "有", "。"], slotIdx: [0, 1], license: "CC-BY-4.0" });
  });
  it("星曜串列只留一部分就對不上（不猜）；dropped 直接移除", () => {
    expect(typeof templateVariant({ ...tpl, draftS: "你的{P}有{S}。", slotMap: [0, 1] }, "", "", "CC-BY-4.0")).toBe("string");
    expect(templateVariant({ ...tpl, dropped: true, draftS: null, slotMap: null }, "", "", "x")).toEqual({ dropped: true });
  });
  it("同一產生器的各樣板要對出相同結果才採用", () => {
    const a = templateVariant({ ...tpl, draftS: "你的{P}有{S}、{S}。", slotMap: [0, 1, 2] }, "", "", "x");
    const b = templateVariant({ templateS: "你的{P}有{S}。倪师说第{N}集", slotCount: 3, dropped: false, draftS: "你的{P}有{S}。", slotMap: [0, 1] }, "", "", "x");
    expect(mergeVariants([a, b])).toEqual(a);
    expect(typeof mergeVariants([a, { dropped: true }])).toBe("string");
    expect(typeof mergeVariants([])).toBe("string");
  });
});
