import { describe, expect, it } from "vitest";
import { isValidLunarDate, leapMonthOfLunarYear, lunarMonthDayCount, lunarToSolar, solarToLunar } from "../src/calendar/index.ts";

describe("農曆生日輸入", () => {
  it("閏月存在與不存在", () => {
    expect(leapMonthOfLunarYear(2023)).toBe(2);
    expect(leapMonthOfLunarYear(2022)).toBeNull();
    expect(lunarMonthDayCount(2023, 2, true)).toBeGreaterThan(0);
    expect(lunarMonthDayCount(2023, 3, true)).toBeNull();
    expect(isValidLunarDate(2023, 3, 1, true)).toBe(false);
    expect(lunarToSolar(2023, 3, 1, true)).toBeNull();
  });

  it("29／30 天邊界：30 日存在與否由月表決定", () => {
    let has29 = 0;
    let has30 = 0;
    for (let m = 1; m <= 12; m++) {
      const n = lunarMonthDayCount(2024, m);
      if (n === null) throw new Error(`2024 年 ${m} 月應存在`);
      expect([29, 30]).toContain(n);
      expect(isValidLunarDate(2024, m, n)).toBe(true);
      expect(isValidLunarDate(2024, m, n + 1)).toBe(false);
      expect(isValidLunarDate(2024, m, 0)).toBe(false);
      if (n === 29) has29++;
      else has30++;
    }
    expect(has29).toBeGreaterThan(0);
    expect(has30).toBeGreaterThan(0);
  });

  it("農曆轉公曆：已知日期，且與公曆轉農曆互逆", () => {
    expect(lunarToSolar(2024, 1, 1)).toEqual({ year: 2024, month: 2, day: 10 });
    expect(lunarToSolar(2023, 2, 1, true)).not.toBeNull();
    const s = lunarToSolar(2023, 2, 15, true)!;
    expect(solarToLunar(s)).toEqual({ year: 2023, month: 2, day: 15, isLeap: true });
  });

  it("範圍外年份（上游口徑 1900–2050）一律不存在，即使資料表有", () => {
    for (const y of [1899, 2051, 2100, 1000, 9999]) {
      expect(lunarMonthDayCount(y, 1)).toBeNull();
      expect(leapMonthOfLunarYear(y)).toBeNull();
      expect(isValidLunarDate(y, 1, 1)).toBe(false);
      expect(lunarToSolar(y, 1, 1)).toBeNull();
    }
    expect(isValidLunarDate(1900, 1, 1)).toBe(true);
    expect(isValidLunarDate(2050, 1, 1)).toBe(true);
  });

  it("NaN、非整數、負月份不丟例外，回 0／false／null", () => {
    expect(lunarMonthDayCount(Number.NaN, 1)).toBeNull();
    expect(lunarMonthDayCount(2024, Number.NaN)).toBeNull();
    expect(lunarMonthDayCount(2024, -4, true)).toBeNull();
    expect(lunarMonthDayCount(2024.5, 1)).toBeNull();
    expect(lunarMonthDayCount(2024, 1.5)).toBeNull();
    expect(leapMonthOfLunarYear(Number.NaN)).toBeNull();
    expect(isValidLunarDate(2024, 1, Number.NaN)).toBe(false);
    expect(isValidLunarDate(2024, 1, 15.5)).toBe(false);
    expect(lunarToSolar(2024, 13, 1)).toBeNull();
    expect(lunarToSolar(Number.POSITIVE_INFINITY, 1, 1)).toBeNull();
  });
});
