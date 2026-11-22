// 曆法層容易錯的邊界。逐日逐時辰的全量正確性由 `pnpm baseline diff --suite calendar,natal@lunar`
// 與 `pnpm --filter @ziwei/engine gen:calendar --check` 把關；這裡只釘住曾經出錯或最容易出錯的點。
import { describe, expect, it } from "vitest";
import {
  CALENDAR_RANGE, calendarInfo, dayPillar, jieMoments, monthPillarByJie, resolveEffectiveLunarDate, solarToLunar, yearPillarByLichun,
} from "../src/calendar/index.ts";

const at = (year: number, month: number, day: number, hour: number, minute = 0, second = 0) => ({ year, month, day, hour, minute, second });

describe("公曆轉農曆", () => {
  it("春節當天是正月初一，前一天是上一年臘月", () => {
    expect(solarToLunar({ year: 2023, month: 1, day: 22 })).toEqual({ year: 2023, month: 1, day: 1, isLeap: false });
    expect(solarToLunar({ year: 2023, month: 1, day: 21 })).toMatchObject({ year: 2022, month: 12, isLeap: false });
  });
  it("閏月：2023 年閏二月初一是 3 月 22 日，三月初一是 4 月 20 日", () => {
    expect(solarToLunar({ year: 2023, month: 3, day: 22 })).toEqual({ year: 2023, month: 2, day: 1, isLeap: true });
    expect(solarToLunar({ year: 2023, month: 4, day: 20 })).toEqual({ year: 2023, month: 3, day: 1, isLeap: false });
  });
  it("表的頭尾：1899 年正月初一到 2101 年底都查得到，範圍外丟 RangeError", () => {
    expect(CALENDAR_RANGE).toEqual({ first: [1899, 2, 10], last: [2101, 12, 31] });
    expect(solarToLunar({ year: 1899, month: 2, day: 10 })).toEqual({ year: 1899, month: 1, day: 1, isLeap: false });
    expect(solarToLunar({ year: 2101, month: 1, day: 29 })).toEqual({ year: 2101, month: 1, day: 1, isLeap: false });
    expect(() => solarToLunar({ year: 1899, month: 2, day: 9 })).toThrow(RangeError);
    expect(() => solarToLunar({ year: 2102, month: 1, day: 1 })).toThrow(RangeError);
  });
  it("不存在的公曆日期丟 RangeError，不順延", () => {
    expect(() => solarToLunar({ year: 2023, month: 2, day: 29 })).toThrow(RangeError);
    expect(() => solarToLunar({ year: 2023, month: 4, day: 31 })).toThrow(RangeError);
  });
});

describe("閏月口徑", () => {
  it("split：閏月十五以前算本月、十六以後算下個月", () => {
    expect(resolveEffectiveLunarDate({ year: 2023, month: 4, day: 5 }, "split")).toMatchObject({ month: 2, day: 15, isLeap: false });
    expect(resolveEffectiveLunarDate({ year: 2023, month: 4, day: 6 }, "split")).toMatchObject({ month: 3, day: 16, isLeap: false });
  });
  it("改算到較短的月份時，日數夾到月底（照抄上游：2017 閏六月三十 → 七月二十九）", () => {
    expect(resolveEffectiveLunarDate({ year: 2017, month: 8, day: 21 }, "split")).toMatchObject({
      year: 2017, month: 7, day: 29, isLeap: false, raw: { month: 6, day: 30, isLeap: true },
    });
  });
  it("origin-month 保留閏月，prev-month 一律算本月", () => {
    expect(resolveEffectiveLunarDate({ year: 2023, month: 4, day: 6 }, "origin-month")).toMatchObject({ month: 2, isLeap: true });
    expect(resolveEffectiveLunarDate({ year: 2023, month: 4, day: 6 }, "prev-month")).toMatchObject({ month: 2, isLeap: false });
  });
  it("不認得的口徑丟錯，不默默當成某一種", () => {
    expect(() => resolveEffectiveLunarDate({ year: 2023, month: 4, day: 6 }, "nope" as "split")).toThrow(RangeError);
  });
});

describe("干支與四柱", () => {
  it("日柱：1970-01-01 辛巳、2000-01-01 戊午", () => {
    expect(dayPillar({ year: 1970, month: 1, day: 1 }).name).toBe("辛巳");
    expect(dayPillar({ year: 2000, month: 1, day: 1 }).name).toBe("戊午");
  });
  it("立春前後：2004 年立春 2 月 4 日 19:56:13，前一秒仍是癸未年乙丑月，當秒起是甲申年丙寅月", () => {
    expect([yearPillarByLichun(at(2004, 2, 4, 19, 56, 12)).name, monthPillarByJie(at(2004, 2, 4, 19, 56, 12)).name]).toEqual(["癸未", "乙丑"]);
    expect([yearPillarByLichun(at(2004, 2, 4, 19, 56, 13)).name, monthPillarByJie(at(2004, 2, 4, 19, 56, 13)).name]).toEqual(["甲申", "丙寅"]);
  });
  it("只知道時辰時以時辰中點判斷交節：立春當天丑時（2 點）在交節前，戌時（20 點）在交節後", () => {
    const chou = calendarInfo({ year: 2004, month: 2, day: 4 }, 1, "split");
    const xu = calendarInfo({ year: 2004, month: 2, day: 4 }, 10, "split");
    expect([chou.solarTermPillars.year.name, chou.solarTermPillars.month.name]).toEqual(["癸未", "乙丑"]);
    expect([xu.solarTermPillars.year.name, xu.solarTermPillars.month.name]).toEqual(["甲申", "丙寅"]);
    // 農曆四柱以正月初一（2004-01-22）換年，立春當天兩個時辰都已是甲申年正月
    expect([chou.lunarPillars.year.name, chou.lunarPillars.month.name]).toEqual(["甲申", "丙寅"]);
  });
  it("每一個節都讓月柱前進一位，且交節前一秒還沒前進", () => {
    let checked = 0;
    let prev: number | null = null;
    for (const t of jieMoments()) {
      if (t.year < 1900 || t.year > 2100) continue;
      const now = monthPillarByJie(t).index;
      const sec = t.hour * 3600 + t.minute * 60 + t.second - 1;
      if (sec >= 0) {
        const before = monthPillarByJie({ ...t, hour: Math.floor(sec / 3600), minute: Math.floor(sec / 60) % 60, second: sec % 60 }).index;
        expect((now - before + 60) % 60).toBe(1);
      }
      if (prev !== null) expect((now - prev + 60) % 60).toBe(1);
      prev = now;
      checked++;
    }
    expect(checked).toBe(201 * 12); // 空跑防護：1900–2100 每年 12 個節
  });
  it("跨年：12 月大雪後是子月、隔年小寒後是丑月，年柱要到立春才換", () => {
    expect([yearPillarByLichun(at(2023, 12, 31, 12)).name, monthPillarByJie(at(2023, 12, 31, 12)).name]).toEqual(["癸卯", "甲子"]);
    expect([yearPillarByLichun(at(2024, 1, 10, 12)).name, monthPillarByJie(at(2024, 1, 10, 12)).name]).toEqual(["癸卯", "乙丑"]);
  });
});
