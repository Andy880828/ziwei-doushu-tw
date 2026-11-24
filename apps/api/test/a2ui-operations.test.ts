// 小結卡的 A2UI v1.0 操作（P6-W6）：toA2uiOperations 的輸出與工具回傳的 activity。
// 兩道把關：contracts 的 summaryCardOperationsSchema（後端送出前、前端渲染前各驗一次），
// 以及官方 @a2ui/web_core 0.15.0 的 MessageProcessor（devDependency，只在這裡用，不進 apps/web）能不能收下 v1.0 訊息。
// 官方處理器對「不在 catalog 的元件名」完全靜默（P6-P1 實測），所以「元件名都在 catalog 裡」要由這裡自己斷言。
import { readFileSync } from "node:fs";
import { Catalog, MessageProcessor } from "@a2ui/web_core";
import {
  A2UI_SURFACE_ACTIVITY_TYPE,
  SUMMARY_CARD_CATALOG_ID,
  SUMMARY_CARD_COMPONENTS,
  SUMMARY_CARD_ROOT_ID,
  summaryCardActivityContentSchema,
  summaryCardOperationsSchema,
  toA2uiOperations,
  type SummaryCardInput,
} from "@ziwei/contracts";
import { loadGraph } from "@ziwei/knowledge";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { summaryCardTool } from "../src/agent/card-tool.ts";
import { buildChartContext } from "../src/agent/chart-view.ts";
import { defaultUiState } from "../src/agent/ui-state.ts";
import type { ReadyKnowledge } from "../src/knowledge/runtime.ts";
import { knowledgeFixture } from "./knowledge-fixture.ts";

const INPUT: SummaryCardInput = { topic: "career", palaces: ["guanlu", "caibo"], quotes: ["content:1", "render:1"], followUps: ["財帛宮怎麼看？"] };
const OPTS = { toolUseId: "toolu_x1", asOf: "2026-11-24" };
const CATALOG_NAMES: string[] = Object.values(SUMMARY_CARD_COMPONENTS);

/** catalog：元件名取自 contracts；屬性 schema 只做名稱登記（形狀由 summaryCardOperationsSchema 驗） */
const catalog = (): Catalog<any> => new Catalog(SUMMARY_CARD_CATALOG_ID, "1.0", CATALOG_NAMES.map((name) => ({ name, schema: z.object({}).passthrough() })) as never);

describe("toA2uiOperations", () => {
  const ops = toA2uiOperations(INPUT, OPTS);

  it("輸出符合 contracts 的 schema；surfaceId 由 tool_use id 決定；根元件是 root", () => {
    expect(summaryCardOperationsSchema.safeParse(ops).success).toBe(true);
    expect(ops[0]).toEqual({ version: "1.0", createSurface: { surfaceId: "summary_toolu_x1", catalogId: SUMMARY_CARD_CATALOG_ID } });
    const comps = ops[1].updateComponents.components;
    expect(comps[0]!.id).toBe(SUMMARY_CARD_ROOT_ID);
    expect(comps.map((c) => c.component)).toEqual(["SummaryCard", "PalaceTag", "PalaceTag", "Quote", "Quote", "FollowUp"]);
  });

  it("宮位編號依模型給的先後從 1 起算；引文只帶單元鍵、主題與 asOf（沒有任何原文）", () => {
    const comps = ops[1].updateComponents.components;
    expect(comps.flatMap((c) => (c.component === "PalaceTag" ? [[c.palace, c.order]] : []))).toEqual([["guanlu", 1], ["caibo", 2]]);
    const quotes = comps.filter((c) => c.component === "Quote");
    expect(quotes.map((q) => Object.keys(q).sort())).toEqual([["asOf", "component", "id", "topic", "unitKey"], ["asOf", "component", "id", "topic", "unitKey"]]);
  });

  it("官方 MessageProcessor 收得下：surface 建立、元件齊全、參照完整、元件名都在 catalog 裡", () => {
    const proc = new MessageProcessor([catalog()]);
    proc.processMessages(ops as never);
    const surface = proc.model.getSurface("summary_toolu_x1");
    expect(surface).toBeDefined();
    expect(surface!.defaultCatalog?.id).toBe(SUMMARY_CARD_CATALOG_ID);
    const ids = [...surface!.componentsModel.entries].map(([id]) => id);
    expect(ids).toEqual(ops[1].updateComponents.components.map((c) => c.id));
    // 官方處理器不會擋不在 catalog 的元件名（靜默收下），所以自己斷言每個元件型別都登記過
    for (const [, c] of surface!.componentsModel.entries) expect(CATALOG_NAMES, `${c.id} 的型別 ${c.type}`).toContain(c.type);
  });

  it("不在 catalog 的元件名：schema 擋下；官方處理器會靜默收下，所以這條斷言才是守門", () => {
    const bad = structuredClone(ops) as unknown as { 1: { updateComponents: { components: { component: string }[] } } };
    bad[1].updateComponents.components[1]!.component = "Nope";
    expect(summaryCardOperationsSchema.safeParse(bad).success).toBe(false);
  });

  it("其他形狀問題都被擋：多出的屬性、孤兒元件、指向不存在的子元件、surfaceId 不一致、catalogId 不對", () => {
    const mutate = (f: (o: any) => void): boolean => {
      const o = structuredClone(ops) as any;
      f(o);
      return summaryCardOperationsSchema.safeParse(o).success;
    };
    expect(mutate(() => {})).toBe(true);
    expect(mutate((o) => (o[1].updateComponents.components[3].text = "自由文字"))).toBe(false);
    expect(mutate((o) => o[1].updateComponents.components[0].children.pop())).toBe(false);
    expect(mutate((o) => o[1].updateComponents.components[0].children.push("ghost"))).toBe(false);
    expect(mutate((o) => (o[0].createSurface.surfaceId = "other"))).toBe(false);
    expect(mutate((o) => (o[0].createSurface.catalogId = "urn:other"))).toBe(false);
    expect(mutate((o) => (o[0].version = "0.9"))).toBe(false);
  });
});

describe("show_summary 的 activity", () => {
  const built = buildChartContext("c1", { year: { calendar: "gregorian", year: 1990 }, date: { calendar: "solar", month: 5, day: 17 }, time: { kind: "taiwan-clock", hour: 8, minute: 20, cityId: "taipei" }, gender: "male" }, "taiwan");
  if (built.kind !== "ok") throw new Error("測試用的命盤排不出來");
  const graph = loadGraph(readFileSync(knowledgeFixture().good));
  const knowledge: ReadyKnowledge = { kind: "ready", graph, niLayer: false };
  const run = async (input: unknown) =>
    summaryCardTool(built.ctx, knowledge, { year: 2026, month: 11, day: 24 }).run(input, { state: defaultUiState("c1"), signal: new AbortController().signal, toolUseId: "toolu_a1" });

  it("合格：帶 a2ui-surface activity，內容過 schema，asOf 是這一輪的日期", async () => {
    const r = await run({ topic: "career", palaces: ["guanlu"], quotes: ["content:1"], followUps: [] });
    expect(r.isError ?? false).toBe(false);
    expect(r.activity?.activityType).toBe(A2UI_SURFACE_ACTIVITY_TYPE);
    const content = summaryCardActivityContentSchema.parse(r.activity!.content);
    expect(content.a2ui_operations[0].createSurface.surfaceId).toBe("summary_toolu_a1");
    expect(JSON.stringify(content)).toContain("2026-11-24");
  });

  it("單元不在這張盤的讀本裡（別的主題、不存在、倪師層關閉時的純倪師單元）：is_error、沒有 activity", async () => {
    for (const q of ["content:5", "content:999", "content:2"]) {
      const r = await run({ topic: "career", palaces: ["guanlu"], quotes: [q], followUps: [] });
      expect(r.isError, q).toBe(true);
      expect(r.activity, q).toBeUndefined();
    }
  });
});
