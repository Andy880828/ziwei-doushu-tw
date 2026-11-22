// 具名設定組（上游口徑／台灣口徑）、民國年、出生資料 → 命盤的入口。
// 每個設定欄位至少一條「兩組行為不同」的測試；欄位若兩組行為相同，就是假旋鈕，應該拿掉（見 src/config/profiles.ts）。
import { describe, expect, it } from "vitest";
import { CHART_PROFILES, PALACES, PALACE_NAMES, type ChartProfileId } from "@ziwei/domain";
import { CALENDAR_RANGE, daysFromCivil, leapMonthOfLunarYear, lunarMonthDayCount, lunarToSolar } from "../src/calendar/index.ts";
import { natalChart } from "../src/chart/index.ts";
import { CHART_PROFILE_SETTINGS, chartFromBirth, minguoToGregorian, type BirthInput } from "../src/config/index.ts";

const branchBirth = (year: number, month: number, day: number, hourBranchIndex: number, extra: Partial<BirthInput> = {}): BirthInput => ({
  year: { calendar: "gregorian", year },
  date: { calendar: "solar", month, day },
  time: { kind: "branch", hourBranchIndex },
  gender: "male",
  ...extra,
});
const both = (f: (p: ChartProfileId) => unknown): [unknown, unknown] => [f("upstream"), f("taiwan")];

describe("設定組清單", () => {
  it("domain 的每個設定組都有內容，內容的 id 與鍵一致", () => {
    expect(Object.keys(CHART_PROFILE_SETTINGS).sort()).toEqual(CHART_PROFILES.map((p) => p.id).sort());
    for (const [k, v] of Object.entries(CHART_PROFILE_SETTINGS)) expect(v.id).toBe(k);
  });
});

describe("民國年", () => {
  // 依據：民國元年＝1912；1911 年是民前 1 年；沒有民國 0 年（src/config/minguo.ts 檔頭）
  it("邊界", () => {
    expect(minguoToGregorian({ era: "minguo", year: 1 })).toBe(1912);
    expect(minguoToGregorian({ era: "before-minguo", year: 1 })).toBe(1911);
    expect(minguoToGregorian({ era: "minguo", year: 189 })).toBe(2100);
    expect(minguoToGregorian({ era: "minguo", year: 115 })).toBe(2026);
    // 1900 年是民前 12 年（1912 − 12），不是民前 11 年
    expect(minguoToGregorian({ era: "before-minguo", year: 12 })).toBe(1900);
    expect(minguoToGregorian({ era: "before-minguo", year: 11 })).toBe(1901);
  });
  it("民國 0 年、負數、非整數、不認得的紀元都不合法", () => {
    expect(minguoToGregorian({ era: "minguo", year: 0 })).toBeNull();
    expect(minguoToGregorian({ era: "before-minguo", year: 0 })).toBeNull();
    expect(minguoToGregorian({ era: "minguo", year: -3 })).toBeNull();
    expect(minguoToGregorian({ era: "minguo", year: 1.5 })).toBeNull();
    expect(minguoToGregorian({ era: "minguo", year: Number.NaN })).toBeNull();
    expect(minguoToGregorian({ era: "x" as never, year: 5 })).toBeNull();
  });
  it("入口：民國 0 年回「輸入要改」；超出曆法範圍（民國 191 年＝2102、民前 13 年＝1899 年 1 月）回 out-of-range", () => {
    const mg = (era: "minguo" | "before-minguo", year: number, month = 6, day = 1): BirthInput => ({ ...branchBirth(0, month, day, 3), year: { calendar: "minguo", era, year } });
    expect(chartFromBirth(mg("minguo", 0), "taiwan")).toEqual({ kind: "needs-input-fix", reason: "invalid-year" });
    expect(chartFromBirth(mg("minguo", 191), "taiwan")).toEqual({ kind: "needs-input-fix", reason: "out-of-range" });
    expect(chartFromBirth(mg("before-minguo", 13, 1, 1), "taiwan")).toEqual({ kind: "needs-input-fix", reason: "out-of-range" });
    const r = chartFromBirth(mg("minguo", 189), "taiwan");
    expect(r.kind).toBe("chart");
    if (r.kind === "chart") expect(r.birthDate).toEqual({ year: 2100, month: 6, day: 1 });
  });
});

describe("每個設定欄位：兩組行為不同", () => {
  it("acceptsMinguoYear：上游口徑不收民國年，台灣口徑收，且與同年的公曆輸入排出同一張盤", () => {
    const input: BirthInput = { ...branchBirth(0, 5, 17, 4), year: { calendar: "minguo", era: "minguo", year: 79 } };
    expect(chartFromBirth(input, "upstream")).toEqual({ kind: "needs-input-fix", reason: "minguo-not-accepted" });
    const tw = chartFromBirth(input, "taiwan");
    const greg = chartFromBirth(branchBirth(1990, 5, 17, 4), "taiwan");
    expect(tw.kind).toBe("chart");
    if (tw.kind === "chart" && greg.kind === "chart") expect(tw.chart).toEqual(greg.chart);
  });

  it("originMonthDayOverflow：那 72 筆（origin-month、閏月三十而所閏之月 29 天）上游口徑照樣拒絕，台灣口徑正常排盤", () => {
    let n = 0;
    for (const [y, m, d, lunarMonth] of [[1952, 7, 21, 5], [1955, 5, 21, 3], [2017, 8, 21, 6]] as const) {
      for (let h = 0; h < 12; h++) {
        for (const gender of ["male", "female"] as const) {
          const input = branchBirth(y, m, d, h, { gender, leapMonthPolicy: "origin-month" });
          expect(chartFromBirth(input, "upstream")).toEqual({ kind: "needs-input-fix", reason: "upstream-origin-month-day" });
          const tw = chartFromBirth(input, "taiwan");
          expect(tw.kind).toBe("chart");
          // 日用閏月本身的第三十天（與其他 byLunar 情況一樣：依目標月——這個閏月——的天數夾日，三十不必夾）
          if (tw.kind === "chart") expect(tw.chart.basis).toMatchObject({ lunarYear: y, month: lunarMonth, day: 30, route: "byLunar" });
          n++;
        }
      }
    }
    expect(n).toBe(72);
  });

  it("originMonthDayOverflow：直接呼叫 natalChart 不給設定＝上游口徑（既有呼叫端行為不變）", () => {
    const input = { year: 1952, month: 7, day: 21, hourBranchIndex: 0, gender: "male" as const, leapMonthPolicy: "origin-month" as const };
    expect(() => natalChart(input)).toThrow(/上游口徑不支援/);
    expect(natalChart(input, { originMonthDayOverflow: "effective-day" }).basis.day).toBe(30);
  });

  it("lunarInputYears：2051–2100 的農曆生日台灣口徑可轉換、上游口徑不行；1900–2050 兩組相同", () => {
    const tw = CHART_PROFILE_SETTINGS.taiwan.lunarInputYears;
    const up = CHART_PROFILE_SETTINGS.upstream.lunarInputYears;
    for (let y = 2051; y <= 2100; y++) {
      expect(lunarToSolar(y, 1, 1, false, up)).toBeNull();
      expect(lunarToSolar(y, 1, 1, false, tw)).not.toBeNull();
      expect(lunarMonthDayCount(y, 12, false, tw)).not.toBeNull();
      const leap = leapMonthOfLunarYear(y, tw);
      expect(leapMonthOfLunarYear(y, up)).toBeNull();
      if (leap !== null) expect(lunarToSolar(y, leap, 1, true, tw)).not.toBeNull();
    }
    for (const y of [1900, 1999, 2050]) expect(lunarToSolar(y, 3, 1, false, tw)).toEqual(lunarToSolar(y, 3, 1, false, up));
    expect(lunarToSolar(2101, 1, 1, false, tw)).toBeNull();
    expect(lunarToSolar(1899, 12, 1, false, tw)).toBeNull();
  });

  it("lunarInputYears：台灣口徑上限 2100 的前提——農曆 2100 年最後一天仍在曆法支援範圍內", () => {
    const tw = CHART_PROFILE_SETTINGS.taiwan.lunarInputYears;
    const last = lunarToSolar(2100, 12, lunarMonthDayCount(2100, 12, false, tw)!, false, tw)!;
    expect(daysFromCivil(last.year, last.month, last.day)).toBeLessThanOrEqual(daysFromCivil(...CALENDAR_RANGE.last));
  });

  it("lunarInputYears：入口——農曆 2099 年閏二月出生，上游口徑回「年份不受理」，台灣口徑排盤", () => {
    const input: BirthInput = { year: { calendar: "gregorian", year: 2099 }, date: { calendar: "lunar", month: 2, day: 10, isLeapMonth: true }, time: { kind: "branch", hourBranchIndex: 6 }, gender: "female" };
    expect(chartFromBirth(input, "upstream")).toEqual({ kind: "needs-input-fix", reason: "lunar-year-not-accepted" });
    const r = chartFromBirth(input, "taiwan");
    expect(r.kind).toBe("chart");
    if (r.kind === "chart") expect(r.chart.calendar.lunar.raw).toEqual({ year: 2099, month: 2, day: 10, isLeap: true });
  });

  it("palaceNaming：台灣口徑只把僕役、官祿換成交友、事業，其餘十宮相同；安星不受影響", () => {
    const [up, tw] = both((p) => chartFromBirth(branchBirth(1990, 5, 17, 4), p)) as [ReturnType<typeof chartFromBirth>, ReturnType<typeof chartFromBirth>];
    if (up.kind !== "chart" || tw.kind !== "chart") throw new Error("應排出盤");
    expect(up.palaceNames).toBe(PALACE_NAMES.classic);
    expect(tw.palaceNames).toBe(PALACE_NAMES.taiwan);
    const differ = PALACES.filter((p) => up.palaceNames[p.id] !== tw.palaceNames[p.id]).map((p) => p.id);
    expect(differ).toEqual(["puyi", "guanlu"]);
    expect([tw.palaceNames.puyi, tw.palaceNames.guanlu]).toEqual(["交友", "事業"]);
    for (const p of PALACES) expect(up.palaceNames[p.id]).toBe(p.name);
    expect(tw.chart).toEqual(up.chart);
  });
});

describe("chartFromBirth：依序換算與錯誤回報", () => {
  it("農曆輸入：先轉公曆再排盤，與直接給公曆的結果相同", () => {
    const lunar: BirthInput = { year: { calendar: "gregorian", year: 1990 }, date: { calendar: "lunar", month: 4, day: 23, isLeapMonth: false }, time: { kind: "branch", hourBranchIndex: 4 }, gender: "male" };
    const r = chartFromBirth(lunar, "upstream");
    const solar = lunarToSolar(1990, 4, 23)!;
    const s = chartFromBirth(branchBirth(solar.year, solar.month, solar.day, 4), "upstream");
    if (r.kind !== "chart" || s.kind !== "chart") throw new Error("應排出盤");
    expect(r.birthDate).toEqual(solar);
    expect(r.chart).toEqual(s.chart);
  });

  it("台灣鐘點：轉交換算結果；晚子時規則由輸入決定", () => {
    const at = (lateZishi: "next-day" | "current-day") =>
      chartFromBirth({ year: { calendar: "gregorian", year: 2000 }, date: { calendar: "solar", month: 1, day: 1 }, time: { kind: "taiwan-clock", hour: 23, minute: 30, cityId: "taipei" }, gender: "male", lateZishi }, "taiwan");
    const next = at("next-day");
    const cur = at("current-day");
    if (next.kind !== "chart" || cur.kind !== "chart") throw new Error("應排出盤");
    expect(next.clock?.resolved).toEqual({ year: 2000, month: 1, day: 2, hour: 0 });
    expect(cur.clock?.resolved).toEqual({ year: 2000, month: 1, day: 1, hour: 0 });
    expect(next.chart.input).toMatchObject({ year: 2000, month: 1, day: 2, hourBranchIndex: 0 });
  });

  it("鐘點重複：原樣回「要選」，不猜；選了之後才排盤", () => {
    const input = (overlap?: "earlier" | "later"): BirthInput => ({
      year: { calendar: "gregorian", year: 1946 }, date: { calendar: "solar", month: 9, day: 30 },
      time: { kind: "taiwan-clock", hour: 23, minute: 30, cityId: "taipei", ...(overlap ? { overlap } : {}) }, gender: "female",
    });
    expect(chartFromBirth(input(), "taiwan").kind).toBe("needs-overlap-choice");
    expect(chartFromBirth(input("earlier"), "taiwan").kind).toBe("chart");
  });

  it("鐘點不存在：回「輸入要改」並帶空隙", () => {
    const r = chartFromBirth({ year: { calendar: "gregorian", year: 1946 }, date: { calendar: "solar", month: 5, day: 15 }, time: { kind: "taiwan-clock", hour: 0, minute: 30, cityId: "taipei" }, gender: "male" }, "taiwan");
    expect(r).toMatchObject({ kind: "needs-input-fix", reason: "nonexistent-time" });
    if (r.kind === "needs-input-fix") expect(r.gap).toBeDefined();
  });

  it("不合法輸入一律回結構化結果、不丟例外", () => {
    const cases: [BirthInput, string][] = [
      [branchBirth(Number.NaN, 1, 1, 0), "invalid-year"],
      [branchBirth(2023, 2, 29, 0), "invalid-date"],
      [branchBirth(2023, 2, 1, 12), "invalid-time"],
      [branchBirth(2023, 2, 1, 1.5), "invalid-time"],
      [branchBirth(2023, 2, 1, 0, { gender: "x" as never }), "invalid-gender"],
      [branchBirth(2023, 2, 1, 0, { leapMonthPolicy: "x" as never }), "invalid-option"],
      [branchBirth(2023, 2, 1, 0, { lateZishi: "x" as never }), "invalid-option"],
      [branchBirth(1890, 2, 1, 0), "out-of-range"],
      [{ ...branchBirth(2023, 3, 1, 0), date: { calendar: "lunar", month: 3, day: 1, isLeapMonth: true } }, "invalid-lunar-date"],
      [{ ...branchBirth(2023, 3, 1, 0), date: { calendar: "lunar", month: 13, day: 1, isLeapMonth: false } }, "invalid-lunar-date"],
      [{ ...branchBirth(2023, 3, 1, 0), time: { kind: "taiwan-clock", hour: 25, minute: 0, cityId: "taipei" } }, "invalid-time"],
      [{ ...branchBirth(2023, 3, 1, 0), time: { kind: "taiwan-clock", hour: 10, minute: 0, cityId: "atlantis" } }, "unknown-city"],
      [{ ...branchBirth(2023, 3, 1, 0), time: { kind: "nope" } as never }, "invalid-time"],
    ];
    for (const [input, reason] of cases) {
      for (const p of ["upstream", "taiwan"] as const) expect(chartFromBirth(input, p)).toMatchObject({ kind: "needs-input-fix", reason });
    }
  });
});
