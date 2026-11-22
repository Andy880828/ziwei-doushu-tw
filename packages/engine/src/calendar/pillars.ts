// 干支與四柱。兩種口徑：
//   節氣四柱：年柱以立春交節時刻換年、月柱以十二節的交節時刻換月（精確到秒，交節當秒起算新的一柱）。
//   農曆四柱：年柱以正月初一換年、月柱以農曆月換月（五虎遁）。
// 日柱、時柱兩種口徑相同。
import { branchAt, sexagenaryAt, sexagenaryIndex, stemAt, type Sexagenary } from "@ziwei/domain";
import { JIE_EPOCH_DAY, JIE_FIRST_YEAR, JIE_PER_YEAR, JIE_SECONDS } from "./tables.ts";
import { dayNumberOf, lunarMonthOf } from "./lunar.ts";
import { assertValidTime, civilFromDays, type CivilDateTime, type Ymd } from "./solar.ts";

/** 干支的天干序號（甲=0） */
export const stemIndexOf = (s: Sexagenary): number => s.index % 10;
/** 干支的地支序號（子=0） */
export const branchIndexOf = (s: Sexagenary): number => s.index % 12;

/** 六十甲子序號：西元 4 年是甲子年，所以 (年 − 4) 對 60 取模 */
const yearIndex60 = (year: number): number => year - 4;
/** 1970-01-01 是辛巳日（六十甲子序號 17） */
const DAY_INDEX60_AT_EPOCH = 17;
/**
 * 月柱的六十甲子序號＝「已交過的節」的個數＋這個常數。
 * 表的第一個節是 1899 年小寒（交過它就進入戊戌年的乙丑月，序號 1），所以常數是 0。
 * 月柱每交一個節前進一位、跨年不重置：五年 60 個月剛好一輪，與五虎遁（年干定寅月天干）一致。
 */
const MONTH_INDEX60_BEFORE_FIRST_JIE = 0;

/** 時刻 → 相對交節表基準的秒數 */
function secondsOf(t: CivilDateTime): number {
  assertValidTime(t);
  return (dayNumberOf(t) - JIE_EPOCH_DAY) * 86_400 + t.hour * 3600 + t.minute * 60 + t.second;
}

/** 到這個時刻為止已交過的節的個數（交節當秒算已交） */
function jiePassed(seconds: number): number {
  let lo = 0;
  let hi = JIE_SECONDS.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (JIE_SECONDS[mid]! <= seconds) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** 某公曆年立春的交節時刻（秒） */
function lichunSeconds(solarYear: number): number {
  const s = JIE_SECONDS[(solarYear - JIE_FIRST_YEAR) * JIE_PER_YEAR + 1];
  if (s === undefined) throw new RangeError(`交節時刻表沒有 ${solarYear} 年`);
  return s;
}

/** 農曆年干支（正月初一換年） */
export function lunarYearPillar(lunarYear: number): Sexagenary {
  return sexagenaryAt(yearIndex60(lunarYear));
}

/** 節氣口徑的年柱：立春交節時刻（北京時間）起換年 */
export function yearPillarByLichun(t: CivilDateTime): Sexagenary {
  const year = secondsOf(t) < lichunSeconds(t.year) ? t.year - 1 : t.year;
  return sexagenaryAt(yearIndex60(year));
}

/** 節氣口徑的月柱：十二節的交節時刻（北京時間）起換月 */
export function monthPillarByJie(t: CivilDateTime): Sexagenary {
  return sexagenaryAt(MONTH_INDEX60_BEFORE_FIRST_JIE + jiePassed(secondsOf(t)));
}

/** 農曆口徑的月柱：月支正月＝寅；月干由農曆年干以五虎遁推（甲己年丙寅起） */
export function monthPillarByLunarMonth(lunarYearStemIndex: number, lunarMonth: number): Sexagenary {
  return pillarOf((lunarYearStemIndex % 5) * 2 + 2 + (lunarMonth - 1), lunarMonth + 1);
}

/** 日柱（以公曆日換日，不處理晚子時） */
export function dayPillar(v: Ymd): Sexagenary {
  return sexagenaryAt(dayNumberOf(v) + DAY_INDEX60_AT_EPOCH);
}

/**
 * 農曆日期 → 日柱（不經公曆日期、不依賴 manifest 的月表）。月（閏月）不存在或日超過該月天數時回傳 undefined。
 * 上游 getLiuRiSiHua 用 lunar-javascript 的 Lunar.fromYmd；超過天數的日期它如何處理未驗（關卡只含存在的日期）。
 */
export function lunarDayPillar(lunarYear: number, month: number, isLeap: boolean, day: number): Sexagenary | undefined {
  const m = lunarMonthOf(lunarYear, month, isLeap);
  if (!m || !Number.isInteger(day) || day < 1 || day > m.dayCount) return undefined;
  return sexagenaryAt(m.firstDay + day - 1 + DAY_INDEX60_AT_EPOCH);
}

/** 時柱：日干以五鼠遁定子時天干（甲己日甲子起），再加上時辰支序號 */
export function hourPillar(dayStemIndex: number, hourBranchIndex: number): Sexagenary {
  if (!Number.isInteger(hourBranchIndex) || hourBranchIndex < 0 || hourBranchIndex > 11) throw new RangeError(`時辰支序號必須是 0–11：${hourBranchIndex}`);
  return pillarOf((dayStemIndex % 5) * 2 + hourBranchIndex, hourBranchIndex);
}

/** 由天干序號與地支序號組出干支（兩者陰陽不同時 domain 會丟錯） */
function pillarOf(stemIndex: number, branchIndex: number): Sexagenary {
  return sexagenaryAt(sexagenaryIndex(stemAt(stemIndex).id, branchAt(branchIndex).id));
}

/** 交節時刻表裡每一個節（北京時間），依時間遞增。給測試與產生器的檢查用。 */
export function* jieMoments(): Generator<CivilDateTime> {
  for (const s of JIE_SECONDS) {
    const day = Math.floor(s / 86_400);
    const rest = s - day * 86_400;
    yield { ...civilFromDays(JIE_EPOCH_DAY + day), hour: Math.floor(rest / 3600), minute: Math.floor(rest / 60) % 60, second: rest % 60 };
  }
}
