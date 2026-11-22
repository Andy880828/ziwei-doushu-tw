// 公曆（格里曆）日期與日數的換算。純整數運算，不經過 Date：不讀時鐘，也不讀本機時區。

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

/** 民用時刻（不帶時區）。曆法層的時刻一律是北京時間（UTC+8），與資料表的交節時刻同一個基準。 */
export interface CivilDateTime extends Ymd {
  hour: number;
  minute: number;
  second: number;
}

/** 公曆日期 → 日數（1970-01-01 = 0）。演算法：H. Hinnant, "chrono-Compatible Low-Level Date Algorithms"。 */
export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146_097 + doe - 719_468;
}

/** 日數 → 公曆日期 */
export function civilFromDays(days: number): Ymd {
  const z = days + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

/** 日期是否真實存在（2 月 30 日、非閏年 2 月 29 日這類一律不存在） */
export function isValidYmd(v: Ymd): boolean {
  if (!Number.isInteger(v.year) || !Number.isInteger(v.month) || !Number.isInteger(v.day)) return false;
  if (v.month < 1 || v.month > 12 || v.day < 1) return false;
  const back = civilFromDays(daysFromCivil(v.year, v.month, v.day));
  return back.year === v.year && back.month === v.month && back.day === v.day;
}

export function assertValidYmd(v: Ymd): void {
  if (!isValidYmd(v)) throw new RangeError(`公曆日期不存在：${v.year}-${v.month}-${v.day}`);
}

export function assertValidTime(t: CivilDateTime): void {
  assertValidYmd(t);
  const ok = (n: number, max: number): boolean => Number.isInteger(n) && n >= 0 && n <= max;
  if (!ok(t.hour, 23) || !ok(t.minute, 59) || !ok(t.second, 59)) throw new RangeError(`時刻不存在：${t.hour}:${t.minute}:${t.second}`);
}
