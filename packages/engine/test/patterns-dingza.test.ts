// 〈定雜局〉偵測器：正例取自基準掃描的各格第一筆命中（pattern-hit-counts.tsv），反例取同批裡不命中的盤。
// 全量正確性由 `pnpm baseline diff --suite patterns@dingza` 把關；這裡守的是形狀與邊界。
import { DEFAULT_LEAP_MONTH_POLICY, type GenderId } from "@ziwei/domain";
import { describe, expect, it } from "vitest";
import { natalChart } from "../src/chart/index.ts";
import { detectDingZa } from "../src/patterns/dingza.ts";

const chartOf = (year: number, month: number, day: number, hour: number, gender: GenderId) =>
  natalChart({ year, month, day, hourBranchIndex: hour, gender, leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY });
const nosOf = (hits: { no: number }[]): number[] => [...new Set(hits.map((h) => h.no))];

describe("定雜局", () => {
  it.each([
    [1, 1950, 1, 5, 4],
    [2, 1950, 1, 1, 0],
    [3, 1963, 1, 25, 0],
    [4, 1950, 1, 1, 0],
    [5, 1950, 1, 1, 1],
    [6, 1950, 1, 1, 0],
    [7, 1950, 1, 1, 0],
    [8, 1950, 1, 1, 5],
  ] as const)("第 %i 格：範例盤有命中", (no, y, m, d, h) => {
    expect(nosOf(detectDingZa(chartOf(y, m, d, h, "male")))).toContain(no);
  });

  it("反例：1950-1-1 子時男命沒有第 1、3 格", () => {
    const nos = nosOf(detectDingZa(chartOf(1950, 1, 1, 0, "male")));
    expect(nos).not.toContain(1);
    expect(nos).not.toContain(3);
  });

  it("結果依格序號、起歲排序；大限格的區間是十年、流年格是連續兩歲", () => {
    const hits = detectDingZa(chartOf(1950, 1, 1, 0, "male"));
    for (let i = 1; i < hits.length; i++) {
      const a = hits[i - 1]!, b = hits[i]!;
      expect(a.no < b.no || (a.no === b.no && a.startAge <= b.startAge)).toBe(true);
    }
    for (const h of hits) expect(h.endAge - h.startAge).toBe(h.unit === "decadal" ? 9 : 1);
  });

  it("age 篩選：大限格取覆蓋該歲的大限；流年格取起或迄等於該歲；age 篩出的是全量的子集", () => {
    const c = chartOf(1950, 1, 1, 0, "male");
    const all = detectDingZa(c);
    const at = detectDingZa(c, { age: 30 });
    expect(at.length).toBeGreaterThan(0);
    for (const h of at) {
      expect(all).toContainEqual(h);
      if (h.unit === "decadal") expect(h.startAge <= 30 && 30 <= h.endAge).toBe(true);
      else expect([h.startAge, h.endAge]).toContain(30);
    }
    expect(detectDingZa(c, { age: 500 })).toEqual([]);
  });

  it("第 6 格的流年地支用公曆年序近似 (出生年 + 虛歲 - 5) mod 12", () => {
    const c = chartOf(1950, 1, 1, 0, "male");
    for (const h of detectDingZa(c).filter((x) => x.no === 6)) expect(h.branchIndex).toBe((1950 + h.endAge - 5) % 12);
  });
});
