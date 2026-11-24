// 小結卡工具 show_summary（P6-P3）：不起 API、不打閘道，直接對工具的 run 下斷言。
// 守的是「模型交出什麼都不能讓卡片出現沒有依據的東西」：單元鍵要查得到、倪師層關閉時倪師單元進不來、沒有自由文字欄位。
import { readFileSync } from "node:fs";
import { SUMMARY_CARD_FOLLOW_UP_MAX_CHARS, SUMMARY_CARD_MAX_QUOTES, summaryCardInputSchema } from "@ziwei/contracts";
import { PALACES, TOPICS } from "@ziwei/domain";
import { loadGraph } from "@ziwei/knowledge";
import { describe, expect, it } from "vitest";
import { summaryCardTool } from "../src/agent/card-tool.ts";
import { buildChartContext } from "../src/agent/chart-view.ts";
import { defaultUiState } from "../src/agent/ui-state.ts";
import type { ReadyKnowledge } from "../src/knowledge/runtime.ts";
import { knowledgeFixture } from "./knowledge-fixture.ts";

const built = buildChartContext("c1", { year: { calendar: "gregorian", year: 1990 }, date: { calendar: "solar", month: 5, day: 17 }, time: { kind: "taiwan-clock", hour: 8, minute: 20, cityId: "taipei" }, gender: "male" }, "taiwan");
if (built.kind !== "ok") throw new Error("測試用的命盤排不出來");
const ctx = built.ctx;
const graph = loadGraph(readFileSync(knowledgeFixture().good));
const knowledge = (niLayer: boolean): ReadyKnowledge => ({ kind: "ready", graph, niLayer });
const AS_OF = { year: 2026, month: 11, day: 24 };

const run = async (input: unknown, niLayer = true): Promise<{ content: string; isError: boolean }> => {
  const r = await summaryCardTool(ctx, knowledge(niLayer), AS_OF).run(input, { state: defaultUiState("c1"), signal: new AbortController().signal, toolUseId: "toolu_t1" });
  return { content: r.content, isError: r.isError ?? false };
};
// 夾具：career 主題有 content:1（一般）、content:2（純倪師）、content:3／4（混合）；health 主題有 content:5
const good = { topic: "career", palaces: ["guanlu", "caibo"], quotes: ["content:1"], followUps: ["財帛宮怎麼看？"] };

describe("show_summary：合法的卡", () => {
  it("回報標了哪幾宮、幾則引文、幾個追問；不改共享狀態", async () => {
    const r = await summaryCardTool(ctx, knowledge(true), AS_OF).run(good, { state: defaultUiState("c1"), signal: new AbortController().signal, toolUseId: "toolu_t1" });
    expect(r.isError ?? false).toBe(false);
    expect(r.content).toContain(ctx.palaceNames.guanlu);
    expect(r.content).toContain(ctx.palaceNames.caibo);
    expect(r.content).toMatch(/引文 1 則/u);
    expect(r.stateChange).toBeUndefined();
  });
  it("追問可以是空陣列", async () => {
    expect((await run({ ...good, followUps: [] })).isError).toBe(false);
  });
});

describe("show_summary：引文必須是這張盤、這個主題查得到的單元", () => {
  it("不存在的單元鍵 → is_error，訊息指出是哪一個", async () => {
    const r = await run({ ...good, quotes: ["content:1", "content:999"] });
    expect(r.isError).toBe(true);
    expect(r.content).toContain("content:999");
    expect(r.content).not.toContain("content:1、");
  });
  it("別的主題的單元 → is_error", async () => {
    expect((await run({ ...good, quotes: ["content:5"] })).isError).toBe(true);
    expect((await run({ ...good, topic: "health", quotes: ["content:5"] })).isError).toBe(false);
  });
  it("倪師層關閉時，純倪師單元進不了卡片；開啟時可以", async () => {
    expect((await run({ ...good, quotes: ["content:2"] }, true)).isError).toBe(false);
    const off = await run({ ...good, quotes: ["content:2"] }, false);
    expect(off.isError).toBe(true);
    expect(off.content).toContain("content:2");
  });
});

describe("show_summary：形狀與上限（strict 定義管不到的，由 contracts 的 schema 把關）", () => {
  const cases: [string, unknown][] = [
    ["宮位超過上限", { ...good, palaces: ["ming", "guanlu", "caibo", "qianyi", "fude"] }],
    ["宮位重複", { ...good, palaces: ["ming", "ming"] }],
    ["沒有宮位", { ...good, palaces: [] }],
    ["不存在的宮位 id", { ...good, palaces: ["shiye"] }],
    ["沒有引文", { ...good, quotes: [] }],
    ["引文超過上限", { ...good, quotes: Array.from({ length: SUMMARY_CARD_MAX_QUOTES + 1 }, (_, i) => `content:${i + 1}`) }],
    ["引文重複", { ...good, quotes: ["content:1", "content:1"] }],
    ["引文不是單元鍵的格式", { ...good, quotes: ["事業穩定，宜守成"] }],
    ["追問不是問句", { ...good, followUps: ["天機化科坐命，擅長規劃。"] }],
    ["追問太長", { ...good, followUps: [`${"命".repeat(SUMMARY_CARD_FOLLOW_UP_MAX_CHARS)}？`] }],
    ["追問超過上限", { ...good, followUps: ["一？", "二呢？", "三呢？", "四呢？"].map((s) => `那${s}`) }],
    ["多了自由文字欄位", { ...good, note: "事業運勢極佳" }],
    ["缺欄位", { topic: "career", palaces: ["ming"], quotes: ["content:1"] }],
  ];
  it.each(cases)("%s → is_error", async (_name, input) => {
    expect((await run(input)).isError).toBe(true);
  });
});

describe("給模型的工具定義與 contracts 的 schema 沒有漂移", () => {
  const def = summaryCardTool(ctx, knowledge(true), AS_OF).definition;
  const props = (def.input_schema as { properties: Record<string, { enum?: string[]; items?: { enum?: string[] } }>; required: string[] }).properties;
  it("欄位名稱一致、全部必填、不允許多餘欄位", () => {
    const keys = Object.keys(summaryCardInputSchema.shape).sort();
    expect(Object.keys(props).sort()).toEqual(keys);
    expect([...(def.input_schema as { required: string[] }).required].sort()).toEqual(keys);
    expect((def.input_schema as { additionalProperties?: boolean }).additionalProperties).toBe(false);
    expect(def.strict).toBe(true);
  });
  it("列舉取自 domain", () => {
    expect(props.topic!.enum).toEqual(TOPICS.map((t) => t.id));
    expect(props.palaces!.items!.enum).toEqual(PALACES.map((p) => p.id));
  });
});
