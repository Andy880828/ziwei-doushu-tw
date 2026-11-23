// induce/learn.ts 的正反例：精確（誤判 0、漏判 0）、槽位引導優先、衝突與項數超限的回報。
import { describe, expect, it } from "vitest";
import { bitsetOf, countBits, firstBit, fullBits, popcount32, WorkSet } from "../src/induce/bitset.ts";
import { MAX_TERMS, evaluate, learn, type LearnInput } from "../src/induce/learn.ts";
import { factTokens, lineSlots, relationOf } from "../src/induce/space.ts";

/** n 盤、欄由述詞產生 */
function input(n: number, preds: ((i: number) => boolean)[], pos: (i: number) => boolean, rank?: number[]): LearnInput {
  const all = Array.from({ length: n }, (_, i) => i);
  return {
    n,
    cols: preds.map((p) => bitsetOf(n, all.filter(p))),
    topicCols: Int32Array.from(preds.map((_, i) => i)),
    rank: Uint8Array.from(rank ?? preds.map(() => 0)),
    positives: bitsetOf(n, all.filter(pos)),
  };
}

describe("bitset", () => {
  it("popcount、firstBit、全集最後一個 word 的遮罩", () => {
    expect(popcount32(-1)).toBe(32);
    expect(popcount32(0b1011)).toBe(3);
    expect(firstBit(bitsetOf(100, [70, 99]))).toBe(70);
    expect(countBits(fullBits(70))).toBe(70);
    const w = new WorkSet(bitsetOf(100, [1, 40, 99]));
    w.andWith(bitsetOf(100, [40, 99]));
    expect(w.count()).toBe(2);
    expect(w.first()).toBe(40);
  });
});

describe("learn", () => {
  const n = 200;
  const a = (i: number): boolean => i % 2 === 0;
  const b = (i: number): boolean => i % 3 === 0;
  const c = (i: number): boolean => i % 5 === 0;

  it("全集 → always", () => {
    const r = learn(input(n, [a, b], () => true));
    expect(r).toEqual({ status: "always", terms: [[]], tier: "slot" });
  });

  it("合取：a∧b，不多帶 c", () => {
    const inp = input(n, [a, b, c], (i) => a(i) && b(i));
    const r = learn(inp);
    expect(r.status).toBe("conj");
    if (r.status !== "conj") return;
    expect(r.terms.map((t) => [...t].sort())).toEqual([[0, 1]]);
    expect(evaluate(inp, r.terms)).toEqual({ fp: 0, fn: 0 });
  });

  it("析取：a∨c，誤判漏判都是 0", () => {
    const inp = input(n, [a, b, c], (i) => a(i) || c(i));
    const r = learn(inp);
    expect(r.status).toBe("dnf");
    if (r.status !== "dnf") return;
    expect(r.terms.length).toBe(2);
    expect(evaluate(inp, r.terms)).toEqual({ fp: 0, fn: 0 });
  });

  it("槽位引導：等價的兩欄，優先選 rank 0 的那欄（即使欄序在後）", () => {
    const inp = input(n, [a, a], a, [2, 0]);
    const r = learn(inp);
    expect(r.status).toBe("conj");
    if (r.status === "conj") expect(r.terms).toEqual([[1]]);
  });

  it("槽位層只拼得出析取、全部事實層有單一合取時，用合取（槽位層的析取不擋全部事實層）", () => {
    // 槽位層只有 a、b（要兩項才拼得出 a∨b 的形狀），全部事實層有一欄恰好等於正例
    const target = (i: number): boolean => a(i) || b(i);
    const inp = input(n, [a, b, target], target, [0, 0, 2]);
    const r = learn(inp);
    expect(r.status === "conj" && r.tier).toBe("all");
  });

  it("槽位層找不到才用全部事實，tier 記 all", () => {
    const inp = input(n, [a, b], b, [0, 2]);
    const r = learn(inp);
    expect(r.status === "conj" && r.tier).toBe("all");
  });

  it("衝突：正反例的事實完全相同 → none/conflict，帶出那兩盤", () => {
    // 盤 0 與盤 1 在每一欄都相同（a、b、c 對 0、1 只有 a 不同 → 用 i>>1 讓兩盤成對）
    const pair = (f: (i: number) => boolean) => (i: number): boolean => f(i >> 1);
    const inp = input(n, [pair(a), pair(b)], (i) => i === 0);
    const r = learn(inp);
    expect(r).toMatchObject({ status: "none", reason: "conflict", seed: 0, negative: 1 });
  });

  it("項數超限 → none/too_many_terms", () => {
    // 正例是 MAX_TERMS+1 個互不相干的單點，每盤只有自己的那一欄
    const k = MAX_TERMS + 1;
    const preds = Array.from({ length: k + 1 }, (_, j) => (i: number): boolean => i === j);
    const inp = input(k + 1, preds, (i) => i < k);
    const r = learn(inp);
    expect(r).toMatchObject({ status: "none", reason: "too_many_terms", termsSoFar: MAX_TERMS });
  });
});

describe("相關性", () => {
  it("行內星宮抽取：星名優先，「交友」是仆役", () => {
    expect(lineSlots("· **交友天梁会左辅右弼**——下属忠诚有担当。")).toEqual({ stars: ["tianliang", "youbi", "zuofu"], palaces: ["puyi"], branches: [] });
    expect(lineSlots("   化禄，因学识或服务他人而获得财禄")).toEqual({ stars: [], palaces: [], branches: [] });
    expect(lineSlots("杀星分散（寅、卯、午宫各 1 处）；子女宫").branches).toEqual(["mao", "wu", "yin"]);
  });
  it("天梁化科入官禄：贪狼在父母化权是 unrelated、官禄天梁是 slot", () => {
    const slots = lineSlots("天梁化科入官禄");
    expect(relationOf("p.fumu.hua.tanlang.quan", slots, "guanlu")).toBe("unrelated");
    expect(relationOf("p.guanlu.star.tianliang", slots, "guanlu")).toBe("slot");
    expect(relationOf("t.career.sf.n.sha6.ge2", lineSlots("化禄"), "guanlu")).toBe("context");
    expect(factTokens("p.ming.combo.ziwei+tianfu").has("tianfu")).toBe(true);
  });
});

describe("留出驗證與歸納不出的分類", () => {
  it("留出分組只看出生日期：同一天的 24 張盤在同一半，兩半大致各半", async () => {
    const { holdoutSide } = await import("../src/induce/run.ts");
    const day = "1990-01-08";
    const sides = new Set<number>();
    for (let h = 0; h < 12; h++) for (const g of ["male", "female"]) sides.add(holdoutSide(`${day}-${h}-${g}`));
    expect(sides.size).toBe(1);
    let a = 0;
    for (let d = 0; d < 3650; d++) a += holdoutSide(new Date(Date.UTC(1980, 0, 1 + d)).toISOString().slice(0, 10) + "-0-male");
    expect(a).toBeGreaterThan(1600);
    expect(a).toBeLessThan(2050);
  });
  it("分類規則：清單截斷是 selection、免責附註是 other、沒命中是 other", async () => {
    const { classifyFailure } = await import("../src/induce/failures.ts");
    expect(classifyFailure("· 《紫微斗数全书·卷二·命宫》化禄条：「化禄星土…」").cls).toBe("selection");
    expect(classifyFailure("· 〔倪师断法·格局〕【杀破狼】三星皆杀星").cls).toBe("selection");
    expect(classifyFailure("· 〔倪师断法·紫微解厄〕煞【火星(急躁·突发)】凶照发(无紫微可解)").cls).toBe("selection");
    expect(classifyFailure("**魁钺会夫妻** — 你的夫妻宫见天魁或天钺").cls).toBe("selection");
    expect(classifyFailure("（古籍格局属文学化表述，不构成收入或成就预测）").cls).toBe("other");
    expect(classifyFailure("天府（庙旺）：南斗令星").why).toBe("沒有命中任何分類規則");
  });
});
