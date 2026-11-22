// 公曆 → 農曆，以及閏月的歸屬口徑。全部查 tables.ts，不做天文計算。
import { JIE_LAST_YEAR, LUNAR_END_DAY, LUNAR_FIRST_YEAR, LUNAR_YEARS, type LunarMonthEntry, type LunarYearEntry } from "./tables.ts";
import { assertValidYmd, civilFromDays, daysFromCivil, type Ymd } from "./solar.ts";

/** 曆法層支援的公曆日期範圍（含頭尾）：資料表第一個農曆年的正月初一，到交節時刻表的最後一個公曆年年底 */
export const CALENDAR_RANGE: { readonly first: readonly [number, number, number]; readonly last: readonly [number, number, number] } = (() => {
  const f = civilFromDays(LUNAR_YEARS[0]!.firstDay);
  const lastDay = Math.min(LUNAR_END_DAY - 1, daysFromCivil(JIE_LAST_YEAR, 12, 31));
  const l = civilFromDays(lastDay);
  return { first: [f.year, f.month, f.day], last: [l.year, l.month, l.day] };
})();
const FIRST_DAY = daysFromCivil(...CALENDAR_RANGE.first);
const LAST_DAY = daysFromCivil(...CALENDAR_RANGE.last);

/** 檢查日期存在且在支援範圍內，回傳日數 */
export function dayNumberOf(v: Ymd): number {
  assertValidYmd(v);
  const n = daysFromCivil(v.year, v.month, v.day);
  if (n < FIRST_DAY || n > LAST_DAY) throw new RangeError(`公曆日期超出曆法資料表的範圍（${CALENDAR_RANGE.first.join("-")} – ${CALENDAR_RANGE.last.join("-")}）：${v.year}-${v.month}-${v.day}`);
  return n;
}

export interface LunarDate {
  year: number;
  /** 1–12，閏月也是它所閏的那個月的月數 */
  month: number;
  day: number;
  isLeap: boolean;
}

function yearEntryOf(lunarYear: number): LunarYearEntry | undefined {
  return LUNAR_YEARS[lunarYear - LUNAR_FIRST_YEAR];
}

/** 公曆日期 → 農曆日期（年以正月初一為界） */
export function solarToLunar(v: Ymd): LunarDate {
  const n = dayNumberOf(v);
  // 各年正月初一遞增：二分找出最後一個 firstDay <= n 的年
  let lo = 0;
  let hi = LUNAR_YEARS.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (LUNAR_YEARS[mid]!.firstDay <= n) lo = mid;
    else hi = mid - 1;
  }
  const y = LUNAR_YEARS[lo]!;
  for (const m of y.months) {
    if (n < m.firstDay + m.dayCount) return { year: y.year, month: m.month, day: n - m.firstDay + 1, isLeap: m.isLeap };
  }
  throw new RangeError(`公曆日期超出農曆月表：${v.year}-${v.month}-${v.day}`);
}

/** 農曆某月的資料；這年沒有這個（閏）月時回傳 undefined */
export function lunarMonthOf(lunarYear: number, month: number, isLeap: boolean): LunarMonthEntry | undefined {
  return yearEntryOf(lunarYear)?.months.find((m) => m.month === month && m.isLeap === isLeap);
}

/** 該農曆年的閏月（0 表示沒有閏月）；超出資料表時回傳 undefined */
export function leapMonthOf(lunarYear: number): number | undefined {
  return yearEntryOf(lunarYear)?.leapMonth;
}

// 閏月口徑的列舉住在 @ziwei/domain（單一決定點）。
import { LEAP_MONTH_POLICIES, type LeapMonthPolicy } from "@ziwei/domain";
export type { LeapMonthPolicy };

export interface EffectiveLunarDate {
  /** 排盤用的農曆年月日（已套用閏月口徑） */
  year: number;
  month: number;
  day: number;
  /** 只有 origin-month 口徑會保留閏月 */
  isLeap: boolean;
  /** 未套用口徑的真實農曆日期 */
  raw: LunarDate;
}

/**
 * 套用閏月口徑後的農曆日期。行為照抄上游 resolveEffectiveLunarDate（lib/ziwei/algorithm.ts）：
 * - 非閏月一律原樣回傳；
 * - 月份進到 13 時換成下一年正月；
 * - 改算到別的月份時，日數超過那個月的天數就夾到月底（例：閏月三十出生、split 改算到只有 29 天的下個月 → 二十九）。
 *   這是上游的行為，不是曆法事實；為了逐盤相同照抄。
 */
export function resolveEffectiveLunarDate(v: Ymd, policy: LeapMonthPolicy): EffectiveLunarDate {
  if (!LEAP_MONTH_POLICIES.some((p) => p.id === policy)) throw new RangeError(`不認得的閏月口徑：${String(policy)}`);
  const raw = solarToLunar(v);
  if (!raw.isLeap) return { year: raw.year, month: raw.month, day: raw.day, isLeap: false, raw };
  let year = raw.year;
  let month = raw.month;
  let isLeap = false;
  if (policy === "split") {
    if (raw.day > 15) month += 1;
  } else if (policy === "next-month") {
    month += 1;
  } else if (policy === "origin-month") {
    isLeap = true;
  }
  if (month > 12) {
    month = 1;
    year += 1;
  }
  const target = lunarMonthOf(year, month, isLeap);
  if (!target) throw new RangeError(`閏月口徑 ${policy} 換算到的農曆月超出資料表：${year} 年 ${month} 月`);
  return { year, month, day: Math.min(raw.day, target.dayCount), isLeap, raw };
}
