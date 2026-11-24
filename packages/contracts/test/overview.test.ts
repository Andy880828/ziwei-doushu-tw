// 總覽契約：段落、上限、元件 catalog、year 段只有事實。正反例各自成對（反例要紅在正確位置）。
import { describe, expect, it } from "vitest";
import {
  OVERVIEW_GENERATED_SECTIONS,
  OVERVIEW_LIMITS,
  OVERVIEW_SECTIONS,
  overviewOperationsSchema,
  overviewSectionInputSchema,
  toOverviewOperations,
  type OverviewFact,
  type OverviewSectionInput,
} from "../src/index.ts";

const GOOD: OverviewSectionInput = { prose: "這是一段用自己的話寫的白話，說明盤面上看得到的傾向與取捨。", keywords: ["穩健", "謹慎"], points: ["先求穩再求快"], quotes: ["content:1", "render:1"] };
const FACT: OverviewFact = { fact: "star", palace: "ming", star: "ziwei", brightness: "miao" };
const base = () =>
  toOverviewOperations({
    asOf: "2026-11-25",
    sections: [
      { section: "overview", state: "ready", facts: [FACT], content: GOOD },
      { section: "career", state: "skeleton", facts: [FACT] },
      { section: "year", state: "skeleton", facts: [{ fact: "yearMing", palace: "caibo" }] },
    ],
  });
const ok = (mutate: (o: any) => void): boolean => {
  const o = structuredClone(base()) as any;
  mutate(o);
  return overviewOperationsSchema.safeParse(o).success;
};
const comps = (o: any): any[] => o[1].updateComponents.components;

describe("總覽契約", () => {
  it("year 段不在可生成清單（不會被送去 LLM），其餘六段都在", () => {
    expect(OVERVIEW_GENERATED_SECTIONS).toEqual(OVERVIEW_SECTIONS.filter((s) => s.id !== "year").map((s) => s.id));
    expect(OVERVIEW_GENERATED_SECTIONS).not.toContain("year");
  });
  it("year 段只有事實、狀態 skeleton 是完整合法的終態；給它白話或非 skeleton 狀態會被擋", () => {
    expect(overviewOperationsSchema.safeParse(base()).success).toBe(true);
    expect(() => toOverviewOperations({ asOf: "2026-11-25", sections: [{ section: "year", state: "ready", facts: [], content: GOOD }] })).toThrow();
    expect(ok((o) => (comps(o).find((c) => c.id === "section_year").state = "stale"))).toBe(false);
    expect(
      ok((o) => {
        const y = comps(o).find((c) => c.id === "section_year");
        comps(o).push({ id: "year_prose", component: "Prose", text: GOOD.prose });
        y.children.push("year_prose");
      }),
    ).toBe(false);
  });
  it("不在 catalog 的元件名、多出的屬性、別的 catalog：擋下", () => {
    expect(ok((o) => (comps(o)[1].component = "Nope"))).toBe(false);
    expect(ok((o) => (comps(o)[1].extra = 1))).toBe(false);
    expect(ok((o) => (o[0].createSurface.catalogId = "urn:ziwei:a2ui:catalog:summary-card:v1"))).toBe(false);
  });
  it("模型參數超出 P1 上限：擋下（prose 241 字、4 個關鍵詞、關鍵詞 7 字、4 個重點、點長 31 字、引文 0 或 3 則、白話夾單元鍵）", () => {
    const bad = (p: Partial<OverviewSectionInput>) => overviewSectionInputSchema.safeParse({ ...GOOD, ...p }).success;
    expect(bad({})).toBe(true);
    expect(bad({ prose: "字".repeat(OVERVIEW_LIMITS.prose.maxChars) })).toBe(true);
    expect(bad({ prose: "字".repeat(OVERVIEW_LIMITS.prose.maxChars + 1) })).toBe(false);
    expect(bad({ keywords: ["甲乙", "丙丁", "戊己", "庚辛"] })).toBe(false);
    expect(bad({ keywords: ["一二三四五六七"] })).toBe(false);
    expect(bad({ points: ["一點", "二點", "三點", "四點"] })).toBe(false);
    expect(bad({ points: ["字".repeat(31)] })).toBe(false);
    expect(bad({ quotes: [] })).toBe(false);
    expect(bad({ quotes: ["content:1", "content:2", "content:3"] })).toBe(false);
    expect(bad({ quotes: ["content:1", "content:1"] })).toBe(false);
    expect(bad({ prose: "這段白話裡夾帶了單元鍵 content:123 不可以。這段白話裡夾帶了單元鍵。" })).toBe(false);
    expect(overviewSectionInputSchema.safeParse({ ...GOOD, topic: "x" }).success).toBe(false);
  });
  it("超出上限的元件參數在操作層也擋下；引文主題要與段落主題相同", () => {
    expect(ok((o) => (comps(o).find((c) => c.component === "Prose").text = "字".repeat(241)))).toBe(false);
    expect(ok((o) => (comps(o).find((c) => c.component === "Quote").topic = "love"))).toBe(false);
  });
  it("結構：孤兒、不存在的子元件、段落順序、surfaceId 不一致", () => {
    expect(ok(() => {})).toBe(true);
    expect(ok((o) => comps(o)[0].children.pop())).toBe(false);
    expect(ok((o) => comps(o)[0].children.push("ghost"))).toBe(false);
    expect(ok((o) => comps(o)[0].children.reverse())).toBe(false);
    expect(ok((o) => (o[0].createSurface.surfaceId = "other"))).toBe(false);
  });
  it("白話與狀態不符、帶引文卻沒有 asOf：組版時丟錯，不悄悄丟掉", () => {
    expect(() => toOverviewOperations({ asOf: null, sections: [{ section: "overview", state: "ready", facts: [], content: GOOD }] })).toThrow(/asOf/);
    expect(() => toOverviewOperations({ asOf: "2026-11-25", sections: [{ section: "overview", state: "skeleton", facts: [], content: GOOD }] })).toThrow();
    expect(() => toOverviewOperations({ asOf: "2026-11-25", sections: [{ section: "overview", state: "ready", facts: [] }] })).toThrow();
  });
});
