// COPY 陣列解析。結構單元的作用範圍（scopeOf）的決定點在 @ziwei/knowledge，正反例在 packages/knowledge/test/layout.test.ts。
import { describe, expect, it } from "vitest";
import { parseIntArray } from "../src/units/scan.ts";

describe("parseIntArray", () => {
  it("解析 COPY 輸出", () => {
    expect(parseIntArray("{1,22,333}", [])).toEqual([1, 22, 333]);
    expect(parseIntArray("{}", [])).toEqual([]);
    expect(() => parseIntArray("{1,NULL}", [])).toThrow();
  });
});
