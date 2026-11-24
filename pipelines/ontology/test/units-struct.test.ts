// 結構單元規則（units/struct-rules.ts）與下游表契約（units/downstream.ts）的純函式正反例。
// 〔词义〕的術語切法與預測（glossTerms、predictGloss）的決定點在 @ziwei/knowledge，正反例在 packages/knowledge/test/layout.test.ts。
import { describe, expect, it } from "vitest";
import { DOWNSTREAM, identitySql, planDownstream, unregistered, type DownstreamFk } from "../src/units/downstream.ts";
import { OWN_TABLES } from "../src/units/schema.ts";
import { mergeOrder } from "../src/units/struct-rules.ts";

describe("〔词义〕的術語順序", () => {
  it("合併各行觀察到的術語子序列；矛盾就丟錯", () => {
    expect(mergeOrder([0, 1, 2], [[2, 0], [0, 1]])).toEqual([2, 0, 1]);
    expect(mergeOrder([0, 1], [])).toEqual([0, 1]);
    expect(() => mergeOrder([0, 1], [[0, 1], [1, 0]])).toThrow(/矛盾/);
  });
});

describe("units build 與下游表", () => {
  const fk = (table: string, refTable = "units"): DownstreamFk => ({ table, name: `${table}_fk`, def: "FOREIGN KEY (unit_id) REFERENCES kg.units(id)", column: "unit_id", refTable });
  it("自有表不含別的指令建的表（rules、P2-4 的四張表）", () => {
    for (const t of ["rules", "induce_stats", "ext_sources", "source_units", "classics_checks", "nc_free_variants"]) expect(OWN_TABLES).not.toContain(t);
  });
  it("沒登記的下游表要擋下；登記過的不擋", () => {
    expect(unregistered([fk("rules"), fk("nc_free_variants", "templates")])).toEqual([]);
    expect(unregistered([fk("some_new_table")])[0]).toMatch(/沒有登記/);
    expect(unregistered([fk("rules", "unit_deps")])[0]).toMatch(/沒有定義身分比對/);
  });
  it("身分不同的下游表整張失效，其他的保留外鍵", () => {
    const p = planDownstream([
      { fk: fk("rules"), rows: 10, mismatched: 0, examples: [] },
      { fk: fk("nc_free_variants"), rows: 5, mismatched: 1, examples: ["123"] },
      { fk: fk("nc_free_variants", "templates"), rows: 5, mismatched: 0, examples: [] },
    ]);
    expect(p.restore.map((f) => f.table)).toEqual(["rules"]);
    expect([...p.invalidate.keys()]).toEqual(["nc_free_variants"]);
  });
  it("草稿表對單元多比倪師類別；規則表不比（倪師改判不必重跑 induce）", () => {
    expect(identitySql("nc_free_variants", "units")).toContain("x.nc");
    expect(identitySql("rules", "units")).not.toContain("x.nc");
    expect(DOWNSTREAM.rules!.companions).toContain("induce_stats");
  });
});
