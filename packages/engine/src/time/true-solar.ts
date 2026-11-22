// 真太陽時：鐘點 → 地方真太陽時 → 排盤日與時辰支。純函式，不用 Date、不讀時鐘與本機時區。
// 規則出處：上游 lib/ziwei/true-solar-time.ts 與 chart-entry.ts 的 resolveTrueSolarBirthInfo（MIT）。
// 口徑：真太陽時 = 鐘點 + 經度修正 + 均時差；經度修正 = (經度 − 時區中央經線) × 4 分鐘；
// 不處理日光節約時間與歷史時區（那是 P1-14 台灣設定組的事）。
import { DEFAULT_LATE_ZISHI_RULE, type LateZishiRule } from "@ziwei/domain";
import { civilFromDays, daysFromCivil, isValidYmd, type Ymd } from "../calendar/solar.ts";

// 晚子時規則的列舉住在 @ziwei/domain。上游行為：只有 "next-day" 會讓排盤日進一天；其餘三種排盤日不變
// （"day-cur-time-next" 影響的是時柱天干，不是排盤日，由曆法層處理）。
export type { LateZishiRule };

export interface TrueSolarTimeInput extends Ymd {
  clockHour: number;
  clockMinute: number;
  /** 沒有經度就不校正 */
  longitude?: number;
  /** 鐘點所在時區的標準偏移（分鐘，東正西負）；不傳＝北京時間 480 */
  utcOffsetMinutes?: number;
}

export interface TrueSolarTimeResult {
  dateValid: boolean;
  corrected: boolean;
  longitudeCorrectionMinutes: number;
  equationOfTimeMinutes: number;
  totalCorrectionMinutes: number;
  rawMinutes: number;
  normalizedMinutes: number;
  dayOffset: number;
  hour: number;
  minute: number;
  second: number;
  /** 時辰支序號：0 子 … 11 亥 */
  branch: number;
}

const SECONDS_PER_DAY = 86_400;
const mod = (value: number, base: number): number => ((value % base) + base) % base;
const isLeapYear = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
/** 當年第幾天（1 月 1 日 = 1） */
const dayOfYear = (year: number, month: number, day: number): number => daysFromCivil(year, month, day) - daysFromCivil(year, 1, 1) + 1;

/** NOAA 均時差近似式（fractional-year），單位分鐘；正值表示真太陽時快於平太陽時。日期不存在回 0。 */
export function equationOfTimeMinutes(year: number, month: number, day: number, clockHour = 12, clockMinute = 0): number {
  if (!isValidYmd({ year, month, day })) return 0;
  const daysInYear = isLeapYear(year) ? 366 : 365;
  const fractionalHour = clockHour + clockMinute / 60;
  const gamma = ((2 * Math.PI) / daysInYear) * (dayOfYear(year, month, day) - 1 + (fractionalHour - 12) / 24);
  return 229.18 * (0.000075 + 0.001868 * Math.cos(gamma) - 0.032077 * Math.sin(gamma) - 0.014615 * Math.cos(2 * gamma) - 0.040849 * Math.sin(2 * gamma));
}

/** 一日內的分鐘數（0–1440）→ 時辰支序號。23:00 起算子時，所以 23:00–24:00 與 0:00–1:00 都是 0。 */
export function branchFromSolarMinutes(normalizedMinutes: number): number {
  if (normalizedMinutes >= 1380 || normalizedMinutes < 60) return 0;
  return Math.floor((normalizedMinutes - 60) / 120) + 1;
}

export function calculateTrueSolarTime(input: TrueSolarTimeInput): TrueSolarTimeResult {
  const dateValid = isValidYmd(input);
  const corrected = input.longitude !== undefined && Number.isFinite(input.longitude);
  const meridian = input.utcOffsetMinutes !== undefined && Number.isFinite(input.utcOffsetMinutes) ? input.utcOffsetMinutes / 4 : 120;
  const longitudeCorrectionMinutes = corrected ? (input.longitude! - meridian) * 4 : 0;
  const eot = corrected && dateValid ? equationOfTimeMinutes(input.year, input.month, input.day, input.clockHour, input.clockMinute) : 0;
  const totalCorrectionMinutes = longitudeCorrectionMinutes + eot;
  const rawMinutes = input.clockHour * 60 + input.clockMinute + totalCorrectionMinutes;

  // 精度取到最近一秒：時辰邊界與顯示都用它，避免浮點毛刺
  const roundedTotalSeconds = Math.round(rawMinutes * 60);
  const dayOffset = Math.floor(roundedTotalSeconds / SECONDS_PER_DAY);
  const secondOfDay = mod(roundedTotalSeconds, SECONDS_PER_DAY);
  const normalizedMinutes = secondOfDay / 60;
  return {
    dateValid,
    corrected,
    longitudeCorrectionMinutes,
    equationOfTimeMinutes: eot,
    totalCorrectionMinutes,
    rawMinutes,
    normalizedMinutes,
    dayOffset,
    hour: Math.floor(secondOfDay / 3600),
    minute: Math.floor((secondOfDay % 3600) / 60),
    second: secondOfDay % 60,
    branch: branchFromSolarMinutes(normalizedMinutes),
  };
}

/** 真太陽日與晚子時規則合併成「排盤日相對輸入日的偏移」。 */
export function resolveZiweiDayOffset(solar: Pick<TrueSolarTimeResult, "dayOffset" | "normalizedMinutes" | "branch">, lateZishi: LateZishiRule = DEFAULT_LATE_ZISHI_RULE): number {
  const nextDayRule = lateZishi === "next-day";
  const isLateZishi = solar.branch === 0 && solar.normalizedMinutes >= 1380;
  // 真太陽時已跨到前一天、又落在晚子時：next-day 把它拉回輸入日，其餘規則留在前一天
  if (solar.dayOffset < 0 && isLateZishi) return nextDayRule ? solar.dayOffset + 1 : solar.dayOffset;
  if (solar.dayOffset !== 0) return solar.dayOffset;
  if (isLateZishi) return nextDayRule ? 1 : 0;
  return 0;
}

export interface ResolvedBirthClock {
  /** 排盤日（已換日）與時辰支序號 */
  year: number;
  month: number;
  day: number;
  hour: number;
}

/** 鐘點＋經度 → 排盤日與時辰支（上游 resolveTrueSolarBirthInfo 的純函式版）。鐘點不合法丟 RangeError。 */
export function resolveBirthClock(input: TrueSolarTimeInput & { lateZishi?: LateZishiRule }): { resolved: ResolvedBirthClock; solar: TrueSolarTimeResult } {
  const { clockHour, clockMinute } = input;
  if (!Number.isInteger(clockHour) || clockHour < 0 || clockHour > 23 || !Number.isInteger(clockMinute) || clockMinute < 0 || clockMinute > 59) {
    throw new RangeError(`鐘點不合法：${clockHour}:${clockMinute}`);
  }
  const solar = calculateTrueSolarTime(input);
  const dayOffset = resolveZiweiDayOffset(solar, input.lateZishi ?? DEFAULT_LATE_ZISHI_RULE);
  const date: Ymd = dayOffset !== 0 && solar.dateValid ? civilFromDays(daysFromCivil(input.year, input.month, input.day) + dayOffset) : { year: input.year, month: input.month, day: input.day };
  return { resolved: { year: date.year, month: date.month, day: date.day, hour: solar.branch }, solar };
}
