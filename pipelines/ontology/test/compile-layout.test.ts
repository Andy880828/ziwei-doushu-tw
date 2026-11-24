// kg-compile 的純函式（P2-3e、P2-3e2）：候選節點的標記與合併、佔位條件的挑法、版面次序、空行模型、樣板層去倪師版本的槽位對應。
import { describe, expect, it } from "vitest";
import { STAR_IDS, TOPICS } from "@ziwei/domain";
import { FACT_COUNT, SEQ_END, SEQ_START, factId } from "@ziwei/knowledge";
import { LINE, applySplit, buildBlanks, buildOrder, labelReading, layoutKeys, memberLit, mergeNodes, nodeParts, pickLiteral, splitLiteral, type TopicLayout } from "../src/compile/layout.ts";
import { META } from "../src/units/scan.ts";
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

describe("候選節點的標記（labelReading）", () => {
  // 行：h1 100、h2 101、--- 400、空行 1、〈词义〉 2、內容 300–302、渲染行 200（產生器 5：只取 triA 的區塊標題）、201（產生器 6：取化祿的星，triA／opp）
  const size = 500;
  const lineKind = new Uint8Array(size), lineMeta = new Uint8Array(size), secIdx = new Int32Array(size), renderIdx = new Int32Array(size).fill(-1);
  for (const id of [100, 101, 400, 300, 301, 302]) lineKind[id] = LINE.member;
  lineMeta[100] = META.h1;
  lineMeta[101] = META.h2;
  lineMeta[400] = META.hr;
  for (const id of [300, 301, 302]) lineMeta[id] = META.dep;
  secIdx[100] = 1;
  secIdx[101] = 2;
  lineKind[1] = LINE.blank;
  lineKind[2] = LINE.gloss;
  lineKind[200] = LINE.render;
  lineKind[201] = LINE.render;
  renderIdx[200] = 0;
  renderIdx[201] = 1;
  const ti = TOPICS.findIndex((t) => t.id === "career");
  const genOf = new Int32Array(TOPICS.length * 2);
  genOf[ti * 2] = 5;
  genOf[ti * 2 + 1] = 6;
  const headRoles = new Int32Array(10), headHua = new Int8Array(10).fill(-1);
  headRoles[5] = 1 << 2; // triA
  headRoles[6] = (1 << 2) | (1 << 1); // triA、opp
  headHua[6] = 0; // 祿
  const init = { lineKind, lineMeta, secIdx, renderIdx, nRender: 2, genOf, headRoles, headHua };
  const facts = new Set([factId("c.hua.wuqu.lu"), factId("t.career.opp.star.wuqu")]);
  const lab = labelReading(init, ti, [100, 1, 200, 300, 2, 201, 301, 1, 1, 400, 101, 302, 302], { has: (id) => facts.has(id) });
  const parts = lab.nodes.map(nodeParts);
  it("段＝最近的 h1／h2；區塊＝段內最近的頭行；四化頭行的角色宮＝化星所在的那一個，另外記化星", () => {
    expect(parts.map((p) => [p.m, p.sec, p.role, p.star])).toEqual([
      [100, 2, 0, 0],
      [-5, 2, 3, 0],
      [300, 2, 3, 0],
      [-6, 2, 2, STAR_IDS.indexOf("wuqu") + 1],
      [301, 2, 2, 0],
      [400, 5, 0, 0], // ---：後面那一段（h2 序號 2）×2＋1，不帶區塊
      [101, 4, 0, 0],
      [302, 4, 0, 0],
      [302, 4, 0, 0],
    ]);
    expect(parts.map((p) => p.k)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(lab.unresolved).toBe(0);
  });
  it("空行記在後一個節點前；〔词义〕透明", () => {
    expect(lab.blanks).toEqual([0, 1, 0, 0, 0, 2, 0, 0, 0, 0]);
  });
  it("四化頭行找不到化星所在的角色宮時記成未知並計數", () => {
    const l2 = labelReading(init, ti, [100, 201], { has: (id) => id === factId("c.hua.wuqu.lu") });
    expect([nodeParts(l2.nodes[1]!).role, l2.unresolved]).toEqual([7, 1]);
  });
});

describe("候選節點的合併（mergeNodes）", () => {
  // 成員 7 的兩個候選 x1、x2（不同角色區塊）；成員 a、b 是一般成員
  const enc = (m: number, role: number, k = 0): number => ((((m + 2 ** 22) * 2048 + 2) * 8 + role) * 256) * 8 + k;
  const x1 = enc(7, 1), x2 = enc(7, 3), a = enc(1, 0), b = enc(2, 0);
  const adjOf = (seqs: number[][]): Map<number, Map<number, number>> => {
    const m = new Map<number, Map<number, number>>();
    for (const s of seqs) for (let i = 1; i < s.length; i++) {
      if (!m.has(s[i - 1]!)) m.set(s[i - 1]!, new Map());
      m.get(s[i - 1]!)!.set(s[i]!, 1);
    }
    return m;
  };
  it("從不同時出現、合併後仍無環就併成一個（例：段尾的行不管前面是哪個區塊）", () => {
    const raw = [a, b, x1, x2].sort((p, q) => p - q);
    const r = mergeNodes(raw, adjOf([[a, x1], [b, x2]]), new Set(), new Set());
    expect(r.mergedMember).toBe(1);
    expect(r.final.get(x1)).toBe(r.final.get(x2));
    expect(nodeParts(r.final.get(x1)!).m).toBe(7);
  });
  it("合併會造成環（區塊位置真的不同）就不併", () => {
    const raw = [a, x1, x2].sort((p, q) => p - q);
    const r = mergeNodes(raw, adjOf([[x1, a], [a, x2]]), new Set(), new Set());
    expect(r.mergedMember + r.mergedSec).toBe(0);
    expect(r.final.get(x1)).not.toBe(r.final.get(x2));
  });
  it("同時出現過的群組不併（同一份讀本裡兩次）", () => {
    const raw = [a, b, x1, x2].sort((p, q) => p - q);
    const r = mergeNodes(raw, adjOf([[a, x1], [b, x2]]), new Set([7]), new Set([(7 + 2 ** 22) * 2048 + 2]));
    expect(r.mergedMember + r.mergedSec).toBe(0);
  });
});

describe("佔位條件的挑法", () => {
  it("有角色區塊時優先 t.<主題>.<角色>.*，其次成員出現，再其次其他事實；同類取編號小的", () => {
    const own = factId("t.career.triA.star.tianyue"), other = factId("c.gender.male");
    expect(pickLiteral([other, memberLit(5), own], "career", 3)).toBe(own);
    expect(pickLiteral([other, memberLit(5)], "career", 3)).toBe(memberLit(5));
    expect(pickLiteral([other, own], "career", 0)).toBe(Math.min(other, own));
    expect(memberLit(-3)).toBeGreaterThan(FACT_COUNT);
  });
});

describe("次序分裂（衝突對依命盤決定先後）", () => {
  const I = (...xs: number[]): Int32Array => Int32Array.from(xs);
  it("字面成立 ⇔ 靜態次序時，原節點掛字面；只有相反那邊能區分時，新節點掛字面；兩邊都分不出或缺一種先後回 null", () => {
    // 辛年（事實 7）全部是靜態次序，其他讀本全部相反
    expect(splitLiteral({ staticN: 3, reversedN: 9, staticInter: I(1, 7), reversedInter: I(1, 2), staticUnion: I(1, 7), reversedUnion: I(1, 2, 3) })).toEqual({ literal: 7, when: "static" });
    expect(splitLiteral({ staticN: 3, reversedN: 9, staticInter: I(1), reversedInter: I(1, 5), staticUnion: I(1, 2), reversedUnion: I(1, 5) })).toEqual({ literal: 5, when: "reversed" });
    expect(splitLiteral({ staticN: 3, reversedN: 9, staticInter: I(1), reversedInter: I(1), staticUnion: I(1), reversedUnion: I(1) })).toBeNull();
    expect(splitLiteral({ staticN: 0, reversedN: 9, staticInter: null, reversedInter: I(5), staticUnion: I(), reversedUnion: I(5) })).toBeNull();
    // 事實優先於成員出現
    const m = memberLit(42);
    expect(splitLiteral({ staticN: 1, reversedN: 1, staticInter: I(9, m), reversedInter: I(), staticUnion: I(9, m), reversedUnion: I() })?.literal).toBe(9);
  });
  it("applySplit：新節點插在 b 之後，之後的節點序號、空行、段落切點、既有佔位全部位移", () => {
    const tl: TopicLayout = {
      order: [100, 200, 300, 400],
      placements: [[400, [[3, null]]]],
      blankAfter: [[0, 1], [3, 2], [SEQ_START, 1]],
      blankPairs: [[2, 3, 0], [0, 2, 3]],
      paraBreaks: [[0, 1], [2, 3]],
    };
    applySplit(tl, 0, 2, 7, "static");
    expect(tl.order).toEqual([100, 200, 300, 100, 400]);
    expect(tl.placements).toEqual([[100, [[0, 7], [3, "fallback"]]], [400, [[4, null]]]]);
    expect(tl.blankAfter).toEqual([[0, 1], [3, 1], [4, 2], [SEQ_START, 1]]);
    expect(tl.blankPairs).toEqual([[0, 2, 3], [2, 4, 0], [3, 2, 3]]);
    expect(tl.paraBreaks).toEqual([[0, 1], [2, 4], [3, 1]]);
    const t2: TopicLayout = { order: [1, 2], placements: [], blankAfter: [], blankPairs: [], paraBreaks: [] };
    applySplit(t2, 0, 1, 5, "reversed");
    expect(t2.placements).toEqual([[1, [[0, "fallback"], [2, 5]]]]);
    expect(() => applySplit(t2, 0, 1, 5, "static")).toThrow(/已經有佔位條件/);
  });
});
