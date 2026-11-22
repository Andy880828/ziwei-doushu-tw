// 曆法層：公曆 → 農曆、閏月口徑、干支、兩種四柱。純函式，只查資料表。
import type { Sexagenary } from "@ziwei/domain";
import { resolveEffectiveLunarDate, type EffectiveLunarDate, type LeapMonthPolicy } from "./lunar.ts";
import { dayPillar, stemIndexOf, hourPillar, lunarYearPillar, monthPillarByJie, monthPillarByLunarMonth, yearPillarByLichun } from "./pillars.ts";
import type { Ymd } from "./solar.ts";

export * from "./solar.ts";
export * from "./lunar.ts";
export * from "./pillars.ts";

/** 年、月、日、時四柱 */
export interface FourPillars {
  year: Sexagenary;
  month: Sexagenary;
  day: Sexagenary;
  hour: Sexagenary;
}

export interface CalendarInfo {
  /** 算這份資訊時套用的閏月口徑（排盤依據 chartBasis 要靠它判斷上游走 bySolar 還是 byLunar） */
  policy: LeapMonthPolicy;
  /** 套用閏月口徑後的農曆日期（含未套用口徑的真實日期） */
  lunar: EffectiveLunarDate;
  /** 紫微斗數排盤用的年干支：真實農曆年（正月初一換年），不受閏月口徑影響 */
  lunarYearPillar: Sexagenary;
  /** 節氣四柱：立春與十二節的交節時刻換年換月 */
  solarTermPillars: FourPillars;
  /** 農曆四柱：正月初一換年、農曆月換月（月份用套用口徑後的月） */
  lunarPillars: FourPillars;
}

/**
 * 時辰支 → 判斷交節用的鐘點：取時辰中點（子 0 點、丑 2 點 … 亥 22 點，整點 0 分 0 秒）。
 * 這是上游的近似口徑（lib/ziwei/algorithm.ts getLunarInfo）：只知道時辰、不知道分鐘時，
 * 交節時刻落在同一個時辰內的人，會依時辰中點判斷在交節前或後。
 */
export const branchMidpointHour = (hourBranchIndex: number): number => hourBranchIndex * 2;

/** 公曆日期＋時辰支 → 曆法資訊。日期是排盤日（真太陽時與晚子時的換日已在上一層處理）。 */
export function calendarInfo(date: Ymd, hourBranchIndex: number, policy: LeapMonthPolicy): CalendarInfo {
  const lunar = resolveEffectiveLunarDate(date, policy);
  const day = dayPillar(date);
  const hour = hourPillar(stemIndexOf(day), hourBranchIndex);
  const at = { ...date, hour: branchMidpointHour(hourBranchIndex), minute: 0, second: 0 };
  const lunarYear = lunarYearPillar(lunar.raw.year);
  return {
    policy,
    lunar,
    lunarYearPillar: lunarYear,
    solarTermPillars: { year: yearPillarByLichun(at), month: monthPillarByJie(at), day, hour },
    // 上游的怪癖：年干取真實農曆年，月份卻取套用口徑後的月（閏十二月下半月改算到次年正月時，年干仍是舊年）
    lunarPillars: { year: lunarYear, month: monthPillarByLunarMonth(stemIndexOf(lunarYear), lunar.month), day, hour },
  };
}
