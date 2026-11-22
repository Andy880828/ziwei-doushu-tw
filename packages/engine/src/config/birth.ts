// 出生資料 → 命盤的入口。依設定組依序：民國年換算 → 農曆轉公曆 → 台灣鐘點換時辰 → natalChart → 套宮名慣用語。
//
// 為什麼住在 config/ 而不是 chart/：這一層的工作是「把設定組套到使用者輸入上」，它屬於設定組；
// chart/ 是不認識設定組的純安星層（只收具名參數），相依方向是 config → chart，不反過來。
//
// 不合法的輸入不丟例外，一律以結構化結果回報；分類軸是「使用者現在該做什麼」：
//   chart                 排好了
//   needs-overlap-choice  鐘點在撥慢的那一小時內出現兩次，要使用者選（原樣轉交台灣鐘點層的結果，不猜）
//   needs-input-fix       輸入要改（reason 說明哪裡要改）
// 例外只會來自程式錯誤（例如資料表不一致），不會來自使用者輸入。
import {
  DEFAULT_LATE_ZISHI_RULE,
  DEFAULT_LEAP_MONTH_POLICY,
  GENDERS,
  LATE_ZISHI_RULES,
  LEAP_MONTH_POLICIES,
  PALACE_NAMES,
  type ChartProfileId,
  type GenderId,
  type LateZishiRule,
  type LeapMonthPolicy,
  type PalaceId,
} from "@ziwei/domain";
import { CALENDAR_RANGE, daysFromCivil, isValidYmd, lunarToSolar, type Ymd } from "../calendar/index.ts";
import { natalChart, UpstreamOriginMonthDayError, type NatalChart } from "../chart/index.ts";
import { resolveTaiwanBirthClock, type OverlapChoice, type TaiwanBirthClockResult } from "../time/index.ts";
import { minguoToGregorian, type MinguoYear } from "./minguo.ts";
import { CHART_PROFILE_SETTINGS, type ChartProfileSettings } from "./profiles.ts";

export type BirthYearInput = { calendar: "gregorian"; year: number } | ({ calendar: "minguo" } & MinguoYear);

export type BirthDateInput = { calendar: "solar"; month: number; day: number } | { calendar: "lunar"; month: number; day: number; isLeapMonth: boolean };

export type BirthTimeInput =
  /** 台灣當地鐘點＋縣市（經度取自縣市表，先套台灣歷史偏移再算真太陽時） */
  | { kind: "taiwan-clock"; hour: number; minute: number; cityId: string; overlap?: OverlapChoice }
  /** 直接給時辰支 0–11（子=0）；不做真太陽時，日期就是排盤日 */
  | { kind: "branch"; hourBranchIndex: number };

export interface BirthInput {
  year: BirthYearInput;
  date: BirthDateInput;
  time: BirthTimeInput;
  gender: GenderId;
  /** 不給＝@ziwei/domain 的 DEFAULT_LEAP_MONTH_POLICY */
  leapMonthPolicy?: LeapMonthPolicy;
  /** 只用在台灣鐘點；不給＝DEFAULT_LATE_ZISHI_RULE */
  lateZishi?: LateZishiRule;
}

export type BirthInputFixReason =
  /** 這個設定組不接受民國年（上游口徑） */
  | "minguo-not-accepted"
  /** 年份不是整數，或民國／民前年數不是正整數（沒有民國 0 年） */
  | "invalid-year"
  /** 公曆日期不存在 */
  | "invalid-date"
  /** 農曆年份不在這個設定組受理的範圍 */
  | "lunar-year-not-accepted"
  /** 農曆日期不存在（沒有這個閏月、或這個月沒有三十） */
  | "invalid-lunar-date"
  /** 日期超出曆法資料表或台灣鐘點表的範圍 */
  | "out-of-range"
  /** 鐘點或時辰支不合法 */
  | "invalid-time"
  /** 鐘點落在撥快那一小時的空隙裡，不存在 */
  | "nonexistent-time"
  | "unknown-city"
  | "invalid-gender"
  /** 閏月口徑或晚子時規則不認得 */
  | "invalid-option"
  /** 上游口徑重現的上游錯誤：origin-month 下閏月三十而所閏的月只有 29 天；改用其他閏月口徑或台灣口徑即可排盤 */
  | "upstream-origin-month-day";

export type ChartFromBirthResult =
  | {
      kind: "chart";
      profile: ChartProfileId;
      /** 換算後的公曆出生日（農曆輸入已轉成公曆；尚未做真太陽時換日） */
      birthDate: Ymd;
      /** 台灣鐘點換算的完整結果（只有 taiwan-clock 輸入才有） */
      clock?: Extract<TaiwanBirthClockResult, { kind: "resolved" }>;
      chart: NatalChart;
      /** 套用這個設定組宮名慣用語後的十二宮名 */
      palaceNames: Readonly<Record<PalaceId, string>>;
    }
  | Extract<TaiwanBirthClockResult, { kind: "needs-overlap-choice" }>
  | { kind: "needs-input-fix"; reason: BirthInputFixReason; gap?: Extract<TaiwanBirthClockResult, { kind: "needs-input-fix" }>["gap"] };

const fix = (reason: BirthInputFixReason): ChartFromBirthResult => ({ kind: "needs-input-fix", reason });
const FIRST_DAY = daysFromCivil(...CALENDAR_RANGE.first);
const LAST_DAY = daysFromCivil(...CALENDAR_RANGE.last);

function gregorianYearOf(input: BirthYearInput, profile: ChartProfileSettings): number | BirthInputFixReason {
  if (input.calendar === "minguo") {
    if (!profile.acceptsMinguoYear) return "minguo-not-accepted";
    return minguoToGregorian(input) ?? "invalid-year";
  }
  if (input.calendar === "gregorian") return Number.isInteger(input.year) ? input.year : "invalid-year";
  return "invalid-year";
}

function birthDateOf(year: number, input: BirthDateInput, profile: ChartProfileSettings): Ymd | BirthInputFixReason {
  if (input.calendar === "lunar") {
    const { min, max } = profile.lunarInputYears;
    if (year < min || year > max) return "lunar-year-not-accepted";
    return lunarToSolar(year, input.month, input.day, input.isLeapMonth === true, profile.lunarInputYears) ?? "invalid-lunar-date";
  }
  const ymd = { year, month: input.month, day: input.day };
  return isValidYmd(ymd) ? ymd : "invalid-date";
}

/** 出生資料＋設定組 → 命盤。不丟例外（見檔頭）。 */
export function chartFromBirth(input: BirthInput, profileId: ChartProfileId): ChartFromBirthResult {
  const profile = CHART_PROFILE_SETTINGS[profileId];
  if (profile === undefined) throw new RangeError(`不認得的設定組：${String(profileId)}`);
  const leapMonthPolicy = input.leapMonthPolicy ?? DEFAULT_LEAP_MONTH_POLICY;
  const lateZishi = input.lateZishi ?? DEFAULT_LATE_ZISHI_RULE;
  if (!LEAP_MONTH_POLICIES.some((p) => p.id === leapMonthPolicy) || !LATE_ZISHI_RULES.some((r) => r.id === lateZishi)) return fix("invalid-option");
  if (!GENDERS.some((g) => g.id === input.gender)) return fix("invalid-gender");

  const year = gregorianYearOf(input.year, profile);
  if (typeof year === "string") return fix(year);
  const birthDate = birthDateOf(year, input.date, profile);
  if (typeof birthDate === "string") return fix(birthDate);

  let chartDate: Ymd;
  let hourBranchIndex: number;
  let clock: Extract<TaiwanBirthClockResult, { kind: "resolved" }> | undefined;
  const t = input.time;
  if (t.kind === "taiwan-clock") {
    const r = resolveTaiwanBirthClock({ ...birthDate, hour: t.hour, minute: t.minute, cityId: t.cityId, lateZishi, ...(t.overlap !== undefined ? { overlap: t.overlap } : {}) });
    if (r.kind !== "resolved") return r;
    clock = r;
    chartDate = { year: r.resolved.year, month: r.resolved.month, day: r.resolved.day };
    hourBranchIndex = r.resolved.hour;
  } else if (t.kind === "branch") {
    if (!Number.isInteger(t.hourBranchIndex) || t.hourBranchIndex < 0 || t.hourBranchIndex > 11) return fix("invalid-time");
    chartDate = birthDate;
    hourBranchIndex = t.hourBranchIndex;
  } else {
    return fix("invalid-time");
  }

  const n = daysFromCivil(chartDate.year, chartDate.month, chartDate.day);
  if (n < FIRST_DAY || n > LAST_DAY) return fix("out-of-range");

  let chart: NatalChart;
  try {
    chart = natalChart({ ...chartDate, hourBranchIndex, gender: input.gender, leapMonthPolicy }, { originMonthDayOverflow: profile.originMonthDayOverflow });
  } catch (e) {
    // 只接住上游口徑刻意重現的那一種錯誤；其餘例外是程式錯誤，照樣往上丟
    if (e instanceof UpstreamOriginMonthDayError) return fix("upstream-origin-month-day");
    throw e;
  }
  return { kind: "chart", profile: profile.id, birthDate, ...(clock !== undefined ? { clock } : {}), chart, palaceNames: PALACE_NAMES[profile.palaceNaming] };
}
