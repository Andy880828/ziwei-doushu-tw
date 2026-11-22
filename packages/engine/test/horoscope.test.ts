import { describe, expect, it } from "vitest";
import { branchIndex } from "@ziwei/domain";
import { natalChart } from "../src/chart/index.ts";
import { horoscope, type HoroscopeTarget } from "../src/horoscope/index.ts";
import { lunarDayPillar, stemIndexOf } from "../src/calendar/index.ts";

// 1990-06-15 子時男：農曆 1990 年；用 natalChart 取得本命盤，其餘由盤自己決定。
const chart = natalChart({ year: 1990, month: 6, day: 15, hourBranchIndex: 0, gender: "male", leapMonthPolicy: "split" });
const first = chart.decadal.sequence[0]!;
const at = (year: number, extra: Partial<HoroscopeTarget> = {}): HoroscopeTarget => ({ year, month: 1, isLeapMonth: false, day: 1, hourBranchIndex: 0, ...extra });
const lunarYear = chart.basis.lunarYear;

describe("大限與童限", () => {
  it("虛歲未到第一限起始歲數是童限：偏移表第 1 歲＝命宮，大限索引 -1", () => {
    const h = horoscope(chart, at(lunarYear));
    expect(h.isChildhood).toBe(true);
    expect(h.decadalIndex).toBe(-1);
    expect(h.decadal).toBeNull();
    expect(h.childhood!.branchIndex).toBe(branchIndex(chart.frame.mingBranch.id));
  });
  it("童限第 2 歲大命宮在命宮地支 −4", () => {
    expect(first.startAge).toBeGreaterThanOrEqual(3); // 前提：這張盤的童限至少兩年
    const h2 = horoscope(chart, at(lunarYear + 1));
    const h1 = horoscope(chart, at(lunarYear));
    expect((h1.childhood!.branchIndex - h2.childhood!.branchIndex + 12) % 12).toBe(4);
  });
  it("大限邊界首尾均含：起始歲與終止歲屬於同一限，終止歲 +1 換下一限", () => {
    const start = lunarYear + first.startAge - 1;
    expect(horoscope(chart, at(start)).decadalIndex).toBe(0);
    expect(horoscope(chart, at(start + 9)).decadalIndex).toBe(0);
    expect(horoscope(chart, at(start + 10)).decadalIndex).toBe(1);
    expect(horoscope(chart, at(start - 1)).decadalIndex).toBe(-1);
    expect(horoscope(chart, at(start)).decadal?.startYear).toBe(start);
  });
  it("超過最後一限是 -1 且不是童限", () => {
    const h = horoscope(chart, at(lunarYear + 200));
    expect(h.decadalIndex).toBe(-1);
    expect(h.isChildhood).toBe(false);
    expect(h.childhood).toBeNull();
  });
});

describe("流年流月流日流時", () => {
  it("流年 2026＝丙午：天干 2、地支 6，四化為丙干（同天機、文昌、廉貞）", () => {
    const h = horoscope(chart, at(2026));
    expect(h.yearly.stemIndex).toBe(2);
    expect(h.yearly.branchIndex).toBe(6);
    expect(h.yearly.transforms).toEqual({ lu: "tiantong", quan: "tianji", ke: "wenchang", ji: "lianzhen" });
  });
  it("閏月上半月算本月、下半月進下一月（五虎遁）", () => {
    // 2025 閏六月：乙巳年，正月丙寅 → 六月辛未、七月壬申
    const up = horoscope(chart, at(2025, { month: 6, isLeapMonth: true, day: 15 }));
    const down = horoscope(chart, at(2025, { month: 6, isLeapMonth: true, day: 16 }));
    expect(up.monthly.month).toBe(6);
    expect(down.monthly.month).toBe(7);
    expect(down.monthly.stemIndex).toBe((up.monthly.stemIndex + 1) % 10);
  });
  it("流日天干由農曆日期換算：2024 正月初一是甲辰日", () => {
    expect(stemIndexOf(lunarDayPillar(2024, 1, false, 1)!)).toBe(0);
    expect(horoscope(chart, at(2024)).daily?.stemIndex).toBe(0);
  });
  it("流時以五鼠遁：甲日子時甲、丑時乙", () => {
    expect(horoscope(chart, at(2024, { hourBranchIndex: 0 })).hourly?.stemIndex).toBe(0);
    expect(horoscope(chart, at(2024, { hourBranchIndex: 1 })).hourly?.stemIndex).toBe(1);
  });
  it("不存在的農曆日期：流日、流時為 null；日期不存在不當成 0", () => {
    expect(lunarDayPillar(2024, 1, false, 31)).toBeUndefined();
    expect(lunarDayPillar(2024, 6, true, 1)).toBeUndefined();
    const h = horoscope(chart, at(2024, { day: 31 }));
    expect(h.daily).toBeNull();
    expect(h.hourly).toBeNull();
  });
  it("拒絕不合法的時辰與月", () => {
    expect(() => horoscope(chart, at(2024, { hourBranchIndex: 12 }))).toThrow(RangeError);
    expect(() => horoscope(chart, at(2024, { month: 13 }))).toThrow(RangeError);
  });
});
