// 整張盤的組裝與閏月口徑的排盤依據。逐盤正確性由 `pnpm baseline diff --suite natal,natal-wide,natal-leap` 把關；
// 這裡只釘住曾經推錯或容易推錯的點：各口徑下取哪一天、上游例外的那 72 筆、宮內星序、單一年份的前提。
import { describe, expect, it } from "vitest";
import { calendarInfo } from "../src/calendar/index.ts";
import { LUNAR_YEARS } from "../src/calendar/tables.ts";
import { chartBasis, natalChart, UpstreamOriginMonthDayError, type NatalChartInput } from "../src/chart/index.ts";
import type { LeapMonthPolicy } from "@ziwei/domain";

const basisOf = (year: number, month: number, day: number, policy: LeapMonthPolicy, hour = 0) => chartBasis(calendarInfo({ year, month, day }, hour, policy), hour);
const birth = (year: number, month: number, day: number, hourBranchIndex: number, policy: LeapMonthPolicy = "split"): NatalChartInput => ({ year, month, day, hourBranchIndex, gender: "male", leapMonthPolicy: policy });

describe("排盤依據（閏月口徑的單一決定點）", () => {
  // 1952-07-21 是壬辰年閏五月三十；閏五月 30 天，五月與六月都只有 29 天
  it("split（bySolar）：月份往後挪，日用真實農曆日、不夾日", () => {
    expect(basisOf(1952, 7, 21, "split")).toMatchObject({ lunarYear: 1952, month: 6, day: 30, route: "bySolar" });
  });
  it("next-month、prev-month（byLunar）：日夾到換算後那個月的月底", () => {
    expect(basisOf(1952, 7, 21, "next-month")).toMatchObject({ month: 6, day: 29, route: "byLunar" });
    expect(basisOf(1952, 7, 21, "prev-month")).toMatchObject({ month: 5, day: 29, route: "byLunar" });
  });
  it("不在閏月的日子，四種口徑的依據完全相同", () => {
    const all = (["split", "next-month", "prev-month", "origin-month"] as const).map((p) => basisOf(1985, 3, 9, p, 5));
    for (const b of all) expect(b).toEqual(all[0]);
  });
  it("origin-month：閏月三十而所閏之月只有 29 天時，照上游丟出 name 為 Error 的例外（上游的錯誤，見 basis.ts）", () => {
    for (const [y, m, d] of [[1952, 7, 21], [1955, 5, 21], [2017, 8, 21]] as const) {
      let caught: unknown;
      try {
        basisOf(y, m, d, "origin-month");
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(UpstreamOriginMonthDayError);
      expect((caught as Error).name).toBe("Error");
    }
  });
  it("origin-month：所閏之月也有 30 天時正常排盤（1979-08-22 閏六月三十）", () => {
    expect(basisOf(1979, 8, 22, "origin-month")).toMatchObject({ month: 6, day: 30, route: "byLunar" });
  });
  it("前提：資料表 1899–2101 沒有閏十二月，所以排盤年永遠是真實農曆年（basis.ts 只留一個年份的理由）", () => {
    expect(LUNAR_YEARS.filter((y) => y.leapMonth === 12).map((y) => y.year)).toEqual([]);
    expect(basisOf(1952, 7, 21, "next-month").lunarYear).toBe(1952);
  });
});

describe("整張盤", () => {
  it("宮內星序：主星、輔煞、雜曜 early、被搬動的魁鉞、雜曜 late", () => {
    // 1991 辛未年：辛年魁鉞被上游搬動（魁到寅、鉞到午），陰干年截空副截對調排進 late
    const c = natalChart(birth(1991, 6, 15, 3));
    const kuiPalace = c.palaces.find((p) => p.stars.includes("tiankui"))!;
    expect(kuiPalace.branch.id).toBe("yin");
    const s = kuiPalace.stars;
    const at = (id: string) => s.indexOf(id as never);
    const lastEarly = Math.max(...c.misc.palaces[kuiPalace.order]!.early.map(at), -1);
    const firstLate = Math.min(...c.misc.palaces[kuiPalace.order]!.late.map(at), s.length);
    expect(at("tiankui")).toBeGreaterThan(lastEarly);
    expect(at("tiankui")).toBeLessThan(firstLate);
    for (const id of kuiPalace.majors) expect(at(id)).toBeLessThan(at("tiankui"));
  });
  it("本命盤不含任何與「現在」有關的欄位；輸入原樣回顯", () => {
    const input = birth(1990, 5, 17, 4);
    const c = natalChart(input);
    expect(c.input).toEqual(input);
    const text = JSON.stringify(c, (_k, v: unknown) => (v instanceof Set ? [...v] : v));
    for (const k of ["currentAge", "nominalAge", "isCurrent", "asOf"]) expect(text).not.toContain(k);
  });
  it("輸入不合法時丟 RangeError（不存在的日期、時辰支、性別）", () => {
    expect(() => natalChart(birth(2023, 2, 29, 0))).toThrow(RangeError);
    expect(() => natalChart(birth(2023, 2, 1, 12))).toThrow(RangeError);
    expect(() => natalChart({ ...birth(2023, 2, 1, 0), gender: "x" as never })).toThrow(RangeError);
  });
});
