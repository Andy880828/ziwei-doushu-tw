// 曆法查詢 API：某個農曆年的閏月與每月天數（契約在 @ziwei/contracts 的 calendar.ts）。
//
//   GET /calendar/lunar-years/:year?profile=taiwan&era=minguo   匿名可用，與匿名排盤共用同一個速率限制（computeByIp）
//
// 資料只來自引擎的月表（leapMonthOfLunarYear、lunarMonthDayCount）；受理的年份區間與是否接受民國年取自引擎的設定組
// （CHART_PROFILE_SETTINGS），這裡不放任何資料，也不自己換算年份。
// 回應：
//   200 lunar-year    閏月（沒有＝null）與依曆序的每月天數
//   200 not-accepted  年份不在這個設定組的受理範圍（帶受理區間）。這是查詢的正常答案，不是請求格式錯誤，所以不用 4xx
//   400 validation_failed  路徑年份不是整數、query 不認得
//   429 too_many_attempts
import { Controller, Get, Inject, Param, Query, Req } from "@nestjs/common";
import { LUNAR_YEAR_PARAM_PATTERN, lunarYearQuerySchema, type LunarYearResponse } from "@ziwei/contracts";
import { CHART_PROFILE_SETTINGS, leapMonthOfLunarYear, lunarMonthDayCount, minguoToGregorian } from "@ziwei/engine";
import type { Request } from "express";
import { z } from "zod";
import type { RateLimits } from "../auth/auth.controller.ts";
import { Public } from "../http/auth.guard.ts";
import { parseInput } from "../http/errors.ts";
import { clientIp, tooMany } from "../http/rate-limit.ts";
import { RATE_LIMITS } from "../http/tokens.ts";

const yearParam = z.string().regex(LUNAR_YEAR_PARAM_PATTERN, { message: "年份要是整數" });

/** 純函式：給定公曆（農曆）年與受理區間，查引擎月表。年份在區間內一定查得到（區間是月表涵蓋範圍的子集）。 */
export function lunarYearInfo(year: number, years: { min: number; max: number }): LunarYearResponse {
  const leapMonth = leapMonthOfLunarYear(year, years);
  const dayCountOf = (month: number, isLeap: boolean): 29 | 30 => {
    const n = lunarMonthDayCount(year, month, isLeap, years);
    // 月表只有 29／30；其他值或 null 是資料表壞了，不能悄悄回一個猜的值
    if (n !== 29 && n !== 30) throw new Error(`農曆月表異常：${year} 年${isLeap ? "閏" : ""}${month} 月天數為 ${String(n)}`);
    return n;
  };
  const months: { month: number; isLeap: boolean; dayCount: 29 | 30 }[] = [];
  for (let month = 1; month <= 12; month++) {
    months.push({ month, isLeap: false, dayCount: dayCountOf(month, false) });
    if (leapMonth === month) months.push({ month, isLeap: true, dayCount: dayCountOf(month, true) });
  }
  return { kind: "lunar-year", year, leapMonth, months };
}

@Controller("calendar")
export class CalendarController {
  constructor(@Inject(RATE_LIMITS) private readonly limits: RateLimits) {}

  @Public()
  @Get("lunar-years/:year")
  lunarYear(@Param("year") rawYear: string, @Query() rawQuery: unknown, @Req() req: Request): LunarYearResponse {
    const ip = clientIp(req);
    const wait = this.limits.computeByIp.blockedFor(ip);
    if (wait !== null) throw tooMany(wait);
    this.limits.computeByIp.hit(ip);
    const yearText = parseInput(yearParam, rawYear, "year");
    const query = parseInput(lunarYearQuerySchema, rawQuery);
    const settings = CHART_PROFILE_SETTINGS[query.profile];
    const accepted = { min: settings.lunarInputYears.min, max: settings.lunarInputYears.max };
    const n = Number(yearText);

    let year = n;
    if (query.era !== undefined) {
      if (!settings.acceptsMinguoYear) return { kind: "not-accepted", reason: "minguo-not-accepted", year: null, accepted };
      const converted = minguoToGregorian({ era: query.era, year: n });
      if (converted === null) return { kind: "not-accepted", reason: "invalid-year", year: null, accepted };
      year = converted;
    }
    if (year < accepted.min || year > accepted.max) return { kind: "not-accepted", reason: "out-of-range", year, accepted };
    return lunarYearInfo(year, settings.lunarInputYears);
  }
}
