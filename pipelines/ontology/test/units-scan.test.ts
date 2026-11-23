// 結構單元作用範圍與 COPY 陣列解析。
import { describe, expect, it } from "vitest";
import { META, parseIntArray, scopeOf } from "../src/units/scan.ts";

// 行 id → 版面代碼
const meta = new Uint8Array(20);
const B = 1, H1 = 2, H2 = 3, H3 = 4, I = 5, G = 6, HR = 7, Q = 8;
meta[B] = META.blank; meta[H1] = META.h1; meta[H2] = META.h2; meta[H3] = META.h3; meta[I] = META.intro; meta[G] = META.glossary; meta[HR] = META.hr; meta[Q] = META.quote;
for (let i = 10; i < 20; i++) meta[i] = META.dep;

const ids = (pos: number[], arr: number[]): number[] => pos.map((p) => arr[p]!);

describe("scopeOf", () => {
  it("h1 到下一個 h1 為止，跨過 h3 與空行", () => {
    const r = [H1, B, 10, H3, 11, B, H1, 12];
    expect(ids(scopeOf(r, meta, 0)[0], r)).toEqual([10, 11]);
  });
  it("h3 到下一個 h3 為止", () => {
    const r = [H3, 10, B, 11, H3, 12];
    expect(ids(scopeOf(r, meta, 0)[0], r)).toEqual([10, 11]);
  });
  it("--- 到下一個 --- 或 h1 為止，跨過 h2", () => {
    const r = [HR, B, H2, 10, B, 11, H1, 12];
    expect(ids(scopeOf(r, meta, 0)[0], r)).toEqual([10, 11]);
  });
  it("引言只取段落；段落是空的才退到標題範圍", () => {
    const r1 = [I, 10, 11, B, 12];
    expect(scopeOf(r1, meta, 0)).toEqual([[1, 2], false]);
    const r2 = [H1, I, B, 10, B, 11, H1, 12];
    const [s2, fb2] = scopeOf(r2, meta, 1);
    expect([ids(s2, r2), fb2]).toEqual([[10, 11], true]);
  });
  it("〔词义〕往前取同段落", () => {
    const r = [10, B, 11, 12, G, 13];
    expect(ids(scopeOf(r, meta, 4)[0], r).sort()).toEqual([11, 12]);
  });
});

describe("scopeOf：> 引言／附註", () => {
  it("取所在標題段的前後（段尾附註依附前面的內容）", () => {
    const r = [H1, B, 10, 11, B, Q, B, H1, 12];
    expect(ids(scopeOf(r, meta, 5)[0], r).sort()).toEqual([10, 11]);
  });
});

describe("parseIntArray", () => {
  it("解析 COPY 輸出", () => {
    expect(parseIntArray("{1,22,333}", [])).toEqual([1, 22, 333]);
    expect(parseIntArray("{}", [])).toEqual([]);
    expect(() => parseIntArray("{1,NULL}", [])).toThrow();
  });
});
