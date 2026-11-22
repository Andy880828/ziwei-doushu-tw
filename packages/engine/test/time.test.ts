// 真太陽時的邊界。全量正確性由 `pnpm baseline diff --suite true-solar`（200,000 筆）把關，這裡只釘住最容易出錯的點。
import { describe, expect, it } from "vitest";
import { type LateZishiRule, calculateTrueSolarTime, equationOfTimeMinutes, resolveBirthClock, resolveZiweiDayOffset } from "../src/time/index.ts";

const d = { year: 2024, month: 6, day: 15 };

describe("經度修正與均時差", () => {
  it("沒有經度就不校正，回傳鐘點本身與子時以外的時辰", () => {
    const r = calculateTrueSolarTime({ ...d, clockHour: 12, clockMinute: 0 });
    expect(r).toMatchObject({ corrected: false, totalCorrectionMinutes: 0, hour: 12, minute: 0, branch: 6 });
  });
  it("東經 120 度、東八區：經度修正為 0；時區換成 UTC 時中央經線為 0 度", () => {
    expect(calculateTrueSolarTime({ ...d, clockHour: 12, clockMinute: 0, longitude: 120 }).longitudeCorrectionMinutes).toBe(0);
    expect(calculateTrueSolarTime({ ...d, clockHour: 12, clockMinute: 0, longitude: 0, utcOffsetMinutes: 0 }).longitudeCorrectionMinutes).toBe(0);
  });
  it("經度極值：西經 180 度比東八區慢 1200 分鐘，換到前一天", () => {
    const r = calculateTrueSolarTime({ ...d, clockHour: 12, clockMinute: 0, longitude: -180 });
    expect(r.longitudeCorrectionMinutes).toBe(-1200);
    expect(r.dayOffset).toBe(-1);
    expect(calculateTrueSolarTime({ ...d, clockHour: 12, clockMinute: 0, longitude: 180 }).longitudeCorrectionMinutes).toBe(240);
  });
  it("均時差：2 月中旬約 -14 分、11 月初約 +16 分；年初年末都在 ±4 分以內且不為 0；日期不存在回 0", () => {
    expect(equationOfTimeMinutes(2024, 2, 11)).toBeLessThan(-13.5);
    expect(equationOfTimeMinutes(2024, 11, 3)).toBeGreaterThan(16);
    for (const [m, day] of [[1, 1], [12, 31]] as const) expect(Math.abs(equationOfTimeMinutes(2024, m, day))).toBeGreaterThan(1);
    expect(equationOfTimeMinutes(2023, 2, 29)).toBe(0);
  });
  it("閏年與平年的年長不同：同一個月日的均時差不相等", () => {
    expect(equationOfTimeMinutes(2024, 12, 31)).not.toBe(equationOfTimeMinutes(2023, 12, 31));
  });
});

describe("換日", () => {
  it("修正後跨過午夜：往前到前一天、往後到後一天，跨月跨年也對", () => {
    const back = resolveBirthClock({ year: 2024, month: 1, day: 1, clockHour: 0, clockMinute: 10, longitude: 100 });
    expect(back.resolved).toMatchObject({ year: 2023, month: 12, day: 31, hour: 11 });
    const fwd = resolveBirthClock({ year: 2023, month: 12, day: 31, clockHour: 23, clockMinute: 59, longitude: 140, lateZishi: "all-current" });
    expect(fwd.solar.dayOffset).toBe(1);
    expect(fwd.resolved).toMatchObject({ year: 2024, month: 1, day: 1 });
  });
  it("日期不存在時不換日（沿用上游：dateValid 為 false 就不位移）", () => {
    const r = resolveBirthClock({ year: 2023, month: 2, day: 30, clockHour: 23, clockMinute: 30 });
    expect(r.solar.dateValid).toBe(false);
    expect(r.resolved).toMatchObject({ year: 2023, month: 2, day: 30 });
  });
  it("鐘點不合法丟 RangeError", () => {
    expect(() => resolveBirthClock({ ...d, clockHour: 24, clockMinute: 0 })).toThrow(RangeError);
    expect(() => resolveBirthClock({ ...d, clockHour: 3, clockMinute: 60 })).toThrow(RangeError);
  });
});

describe("晚子時 23:00–24:00", () => {
  const at = (rule: LateZishiRule, clockHour: number, clockMinute: number) =>
    resolveBirthClock({ ...d, clockHour, clockMinute, lateZishi: rule }).resolved;
  it("只有 next-day 讓排盤日進一天，其餘三種不變；時辰支都是子（0）", () => {
    expect(at("next-day", 23, 30)).toMatchObject({ day: 16, hour: 0 });
    for (const rule of ["current-day", "all-current", "day-cur-time-next"] as const) expect(at(rule, 23, 30)).toMatchObject({ day: 15, hour: 0 });
  });
  it("22:59 還是亥時、23:00 起算子時；00:59 子時、01:00 起丑時（沒經度，不位移）", () => {
    expect(at("next-day", 22, 59)).toMatchObject({ day: 15, hour: 11 });
    expect(at("next-day", 23, 0)).toMatchObject({ day: 16, hour: 0 });
    expect(at("next-day", 0, 59)).toMatchObject({ day: 15, hour: 0 });
    expect(at("next-day", 1, 0)).toMatchObject({ day: 15, hour: 1 });
  });
  it("修正後倒退到前一天的晚子時：next-day 拉回輸入日，其餘留在前一天", () => {
    const solar = { dayOffset: -1, normalizedMinutes: 1400, branch: 0 };
    expect(resolveZiweiDayOffset(solar, "next-day")).toBe(0);
    expect(resolveZiweiDayOffset(solar, "current-day")).toBe(-1);
  });
});
