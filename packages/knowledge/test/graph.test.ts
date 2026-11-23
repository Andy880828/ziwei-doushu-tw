// 圖譜檔（P2-3e）：編碼決定性、載入時的防呆（字典摘要、本體摘要）、查詢的組法與倪師層開關。
// 用一份手寫的小圖譜（真實命盤＋真實事實字典）測語意；全量正確性由 pipelines 的 `kg-check`（抽樣年份）與 P2-3f 把關。
import { describe, expect, it } from "vitest";
import { DEFAULT_LEAP_MONTH_POLICY, TOPICS, type TopicId } from "@ziwei/domain";
import { natalChart, type Ymd } from "@ziwei/engine";
import {
  domainNames, encodeGraph, extractFacts, factDictionaryDigest, factId, loadGraph, queryChart, queryTopic,
  type GraphBody, type GraphTopic, type GraphUnit, type RenderValues,
} from "../src/index.ts";

const AS_OF: Ymd = { year: 2026, month: 6, day: 1 };
const values: RenderValues = { ...domainNames(), hua: { lu: "化禄", quan: "化权", ke: "化科", ji: "化忌" }, tone: { bright: "庙旺", dim: "落陷" }, level: {} };
const T: TopicId = "career";

const unit = (id: number, klass: GraphUnit["klass"], meta: GraphUnit["meta"], nc: GraphUnit["nc"], text: string, extra: Partial<GraphUnit> = {}): GraphUnit =>
  ({ id, klass, meta, nc, license: "CC-BY-4.0", source: 1, textS: text, textT: `繁${text}`, ...extra });

const emptyTopic: GraphTopic = { rules: [], select: [], anchors: [], glossLines: [], order: [], blankAfter: [], blankPairs: [], starSorted: [] };
const female = factId("c.gender.female");

/**
 * 小圖譜（career）：
 *   h1 10「标题甲」錨點 1、3；內容 1（none，觸發術語 0）、3（mixed，無去倪師版本）、4（mixed，有審過的版本）；
 *   〔词义〕20 解釋術語 0；渲染產生器 1（none，文字「渲染」）；h1 11 只有錨點 2（pure）；內容 2（pure）；
 *   清單 5、6、7（自然條件恆真、上限 2）；內容 8 只在女命出現。
 */
function body(): GraphBody {
  const units: GraphUnit[] = [
    unit(1, "content", "dep", "none", "甲", { triggers: [0] }),
    unit(2, "content", "dep", "pure", "乙倪师"),
    unit(3, "content", "dep", "mixed", "丙倪师"),
    unit(4, "content", "dep", "mixed", "丁倪师", { variant: { dropped: false, textS: "丁", textT: "繁丁", license: "CC-BY-4.0" } }),
    unit(5, "content", "dep", "none", "清单一"),
    unit(6, "content", "dep", "none", "清单二"),
    unit(7, "content", "dep", "none", "清单三"),
    unit(8, "content", "dep", "none", "女命"),
    unit(10, "structure", "h1", "none", "标题甲"),
    unit(11, "structure", "h1", "none", "标题乙"),
    unit(12, "structure", "intro", "none", "清单："),
    unit(20, "structure", "glossary", "none", "〔词义〕术语：解释", { glossTerms: [0] }),
  ];
  const topics = Object.fromEntries(TOPICS.map((t) => [t.id, emptyTopic])) as Record<TopicId, GraphTopic>;
  topics[T] = {
    rules: [[1, [[]]], [2, [[]]], [3, [[]]], [4, [[]]], [8, [[female]]]],
    select: [{ key: "12:career", members: [5, 6, 7], rules: [5, 6, 7].map((item, rank) => ({ item, rank, cap: 2, kind: "natural" as const, natural: [[]] })) }],
    anchors: [[10, [1, 3]], [11, [2]], [12, [5, 6, 7]]],
    glossLines: [[[0], 20]],
    order: [10, 1, 3, 4, 8, -1, 12, 5, 6, 7, 11, 2],
    blankAfter: [[1, 1], [8, 1]],
    blankPairs: [],
    starSorted: [],
  };
  return {
    sources: [{ id: 1, dataset: "test", releaseTag: "t", license: "CC-BY-4.0", attribution: "測試" }],
    terms: ["术语"],
    glossMaxTerms: 5,
    units,
    render: { values, generators: [{ id: 1, family: "渲染", topic: T, parts: ["渲染"], slots: [], presence: [[]], nc: "none", license: "CC-BY-4.0", source: 1 }] },
    traditional: [...new Set([...Object.values(values.star), ...Object.values(values.palace), ...Object.values(values.hua), ...Object.values(values.tone), "渲染"])].sort().map((s) => [s, `繁${s}`]),
    topics,
  };
}

const chart = (gender: "male" | "female") => natalChart({ year: 1990, month: 5, day: 15, hourBranchIndex: 6, gender, leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY });
const bytes = (): Uint8Array => encodeGraph(factDictionaryDigest(), body());

describe("圖譜檔的編碼與載入", () => {
  it("同樣的輸入編出逐位元組相同的檔案", () => {
    expect(Buffer.from(bytes()).equals(Buffer.from(bytes()))).toBe(true);
  });
  it("事實字典摘要不符就丟錯（不可以用錯的 id 查）", () => {
    const d = factDictionaryDigest();
    expect(() => loadGraph(encodeGraph({ count: d.count, digest: "0".repeat(64) }, body()))).toThrow(/事實字典/u);
    expect(() => loadGraph(encodeGraph({ count: d.count + 1, digest: d.digest }, body()))).toThrow(/事實字典/u);
  });
  it("本體被改動一個位元組就丟錯；不是圖譜檔也丟錯", () => {
    const b = bytes();
    b[b.length - 5] = b[b.length - 5]! ^ 1;
    expect(() => loadGraph(b)).toThrow(/摘要不符/u);
    expect(() => loadGraph(new TextEncoder().encode("hello world"))).toThrow(/ZWKG/u);
  });
  it("引用不存在的單元、缺繁體字串都拒絕載入", () => {
    const b0 = body();
    const b1: GraphBody = { ...b0, topics: { ...b0.topics, [T]: { ...b0.topics[T], rules: [[999, [[]]]] } } };
    expect(() => loadGraph(encodeGraph(factDictionaryDigest(), b1))).toThrow(/不存在的成員/u);
    const b2 = body();
    expect(() => loadGraph(encodeGraph(factDictionaryDigest(), { ...b2, traditional: b2.traditional.filter(([s]) => s !== "渲染") }))).toThrow(/繁體對照表/u);
  });
});

describe("查詢：倪師層開啟", () => {
  const g = loadGraph(bytes());
  const r = queryChart(g, chart("male"), AS_OF, T, { niLayer: true, simplified: true });
  it("依版面次序；〔词义〕接在觸發的段落後；清單上限 2；條件不成立的不出現", () => {
    expect(r.items.map((x) => `${x.category[0]}${x.id}`)).toEqual(["s10", "c1", "s20", "c3", "c4", "r1", "s12", "c5", "c6", "s11", "c2"]);
    expect(r.items.find((x) => x.id === 1 && x.category === "content")!.text).toBe("繁甲");
    expect(r.items.find((x) => x.category === "render")!.text).toBe("繁渲染");
    expect(r.items.find((x) => x.category === "render")!.textS).toBe("渲染");
    expect(r.items.find((x) => x.id === 3)!.blankBefore).toBe(1);
    expect(r.issues).toEqual([]);
    const f = queryChart(g, chart("female"), AS_OF, T, { niLayer: true });
    expect(f.items.some((x) => x.id === 8 && x.category === "content")).toBe(true);
    expect(f.items[0]!.textS).toBeUndefined();
  });
  it("每項帶 license、source、nc", () => {
    for (const x of r.items) expect([x.license, x.source, typeof x.nc]).toEqual(["CC-BY-4.0", 1, "string"]);
  });
  it("沒有錨點出現的主題是空讀本；不認得的主題丟錯", () => {
    expect(queryChart(g, chart("male"), AS_OF, "health", { niLayer: true }).items).toEqual([]);
    expect(() => queryTopic(g, extractFacts(chart("male"), AS_OF), "nope" as TopicId, { niLayer: true })).toThrow(RangeError);
  });
});

describe("查詢：倪師層關閉", () => {
  const g = loadGraph(bytes());
  const ncOf = new Map(body().units.map((u) => [u.id, u.nc]));
  const charts = [chart("male"), chart("female")];
  it("pure 移除、mixed 沒有審過的版本就移除、有就換上；只剩被移除者的標題跟著消失", () => {
    const off = queryChart(g, charts[0]!, AS_OF, T, { niLayer: false, simplified: true });
    expect(off.items.map((x) => `${x.category[0]}${x.id}`)).toEqual(["s10", "c1", "s20", "c4", "r1", "s12", "c5", "c6"]);
    const v = off.items.find((x) => x.id === 4)!;
    expect([v.text, v.textS, v.ncFree, v.nc]).toEqual(["繁丁", "丁", true, "none"]);
  });
  it("開與關的輸出確實不同；關閉時 NC 單元是 0（以單元表的 nc 獨立判斷），而且是開啟時的子集", () => {
    for (const c of charts) {
      const on = queryChart(g, c, AS_OF, T, { niLayer: true });
      const off = queryChart(g, c, AS_OF, T, { niLayer: false });
      expect(off.items.length).toBeLessThan(on.items.length);
      const onKeys = new Set(on.items.map((x) => `${x.category}:${x.id}`));
      for (const x of off.items) {
        expect(onKeys.has(`${x.category}:${x.id}`)).toBe(true);
        if (x.category !== "render" && !x.ncFree) expect(ncOf.get(x.id), `${x.category}:${x.id}`).toBe("none");
      }
      expect(on.items.filter((x) => x.category !== "render" && ncOf.get(x.id) !== "none").length).toBeGreaterThan(0);
    }
  });
  it("清單上限在過濾之前算：被濾掉的成員不會讓排在後面的成員補進來", () => {
    const b0 = body();
    const b: GraphBody = { ...b0, units: b0.units.map((u) => (u.id === 5 ? { ...u, nc: "pure" as const } : u)) };
    const g2 = loadGraph(encodeGraph(factDictionaryDigest(), b));
    const off = queryChart(g2, charts[0]!, AS_OF, T, { niLayer: false });
    expect(off.items.filter((x) => [5, 6, 7].includes(x.id) && x.category === "content").map((x) => x.id)).toEqual([6]);
  });
});
