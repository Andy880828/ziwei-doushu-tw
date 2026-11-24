// 排盤表單的狀態、前端驗證、請求組裝，以及後端「要修正」「要選擇」的回應怎麼對應回表單欄位。純函式，沒有 React。
//
// 前端驗證只擋「沒填」「明顯填錯」；日期是否存在、年份是否在曆法範圍內、鐘點是否因日光節約而不存在，
// 一律交給後端的引擎判斷（needs-input-fix），前端不重做曆法。
import {DEFAULT_COMPUTE_PROFILE, MINGUO_ERAS} from '@ziwei/contracts';
import type {BirthInputDto, BirthInputFixReasonId, ComputeChartRequest, ComputeChartResponse, OverlapChoiceId} from '@ziwei/contracts';
import type {ChartProfileId, GenderId} from '@ziwei/domain';
import {clockLabel, profileName} from '../chart/labels';

export type YearCalendar = 'minguo' | 'gregorian';
export type MinguoEra = (typeof MINGUO_ERAS)[number];
export type DateCalendar = 'solar' | 'lunar';
export type TimeKind = 'taiwan-clock' | 'branch';

export interface BirthFormState {
  yearCalendar: YearCalendar;
  era: MinguoEra;
  year: number | null;
  dateCalendar: DateCalendar;
  month: number | null;
  day: number | null;
  isLeapMonth: boolean;
  timeKind: TimeKind;
  /** "HH:MM"（TimeInput 的 ISO 時間）；也接受 "HH:MM:SS" */
  clock: string | null;
  cityId: string | null;
  hourBranchIndex: number | null;
  gender: GenderId | null;
  profile: ChartProfileId;
}

export const INITIAL_FORM: BirthFormState = {
  yearCalendar: 'minguo',
  era: 'minguo',
  year: null,
  dateCalendar: 'solar',
  month: null,
  day: null,
  isLeapMonth: false,
  timeKind: 'taiwan-clock',
  clock: null,
  cityId: null,
  hourBranchIndex: null,
  gender: null,
  profile: DEFAULT_COMPUTE_PROFILE,
};

/** 表單上可以標錯誤的欄位。general＝表單上沒有對應欄位，顯示在表單上方。 */
export const FORM_FIELDS = ['year', 'date', 'time', 'city', 'gender', 'profile', 'general'] as const;
export type FormField = (typeof FORM_FIELDS)[number];
export type FieldErrors = Partial<Record<FormField, string>>;

export type BuildResult = {ok: true; birth: BirthInputDto} | {ok: false; errors: FieldErrors};

const CLOCK_PATTERN = /^(\d{2}):(\d{2})(?::\d{2})?$/;

/** 表單 → 出生資料。overlap 只在使用者回答過「重疊的鐘點選哪一次」之後才帶。 */
export function buildBirthInput(form: BirthFormState, overlap?: OverlapChoiceId): BuildResult {
  const errors: FieldErrors = {};

  if (form.year === null) errors.year = '請填出生年';
  else if (!Number.isInteger(form.year)) errors.year = '年份要是整數';
  else if (form.yearCalendar === 'minguo' && form.year < 1) errors.year = '民國年從 1 年起算，沒有民國 0 年；民國元年以前請選「民前」';

  if (form.month === null) errors.date = '請選出生月份';
  else if (form.day === null) errors.date = '請填出生日';
  else if (!Number.isInteger(form.day) || form.day < 1 || form.day > (form.dateCalendar === 'lunar' ? 30 : 31)) {
    errors.date = form.dateCalendar === 'lunar' ? '農曆日期是初一到三十' : '日期要在 1 到 31 之間';
  }

  let clock: {hour: number; minute: number} | null = null;
  if (form.timeKind === 'taiwan-clock') {
    const m = form.clock === null ? null : CLOCK_PATTERN.exec(form.clock);
    if (m === null) errors.time = '請填出生時間（幾點幾分）';
    else clock = {hour: Number(m[1]), minute: Number(m[2])};
    if (form.cityId === null) errors.city = '請選出生地的縣市';
  } else if (form.hourBranchIndex === null) {
    errors.time = '請選出生時辰';
  }

  if (form.gender === null) errors.gender = '請選性別';

  if (Object.keys(errors).length > 0) return {ok: false, errors};

  // 上面已經擋掉所有 null；這裡的斷言只是讓型別跟上
  const year = form.year as number;
  const month = form.month as number;
  const day = form.day as number;
  return {
    ok: true,
    birth: {
      year: form.yearCalendar === 'minguo' ? {calendar: 'minguo', era: form.era, year} : {calendar: 'gregorian', year},
      date: form.dateCalendar === 'lunar' ? {calendar: 'lunar', month, day, isLeapMonth: form.isLeapMonth} : {calendar: 'solar', month, day},
      time:
        form.timeKind === 'taiwan-clock'
          ? {kind: 'taiwan-clock', hour: clock!.hour, minute: clock!.minute, cityId: form.cityId as string, ...(overlap ? {overlap} : {})}
          : {kind: 'branch', hourBranchIndex: form.hourBranchIndex as number},
      gender: form.gender as GenderId,
    },
  };
}

export function buildRequest(birth: BirthInputDto, profile: ChartProfileId, asOf: string): ComputeChartRequest {
  return {birth, profile, asOf};
}

/** 後端回報的欄位路徑（相對於請求 body，例如 birth.time.cityId）→ 表單欄位 */
export function formFieldOfPath(path: string): FormField {
  if (path.startsWith('birth.year')) return 'year';
  if (path.startsWith('birth.date')) return 'date';
  if (path.startsWith('birth.time.cityId')) return 'city';
  if (path.startsWith('birth.time')) return 'time';
  if (path.startsWith('birth.gender')) return 'gender';
  if (path.startsWith('profile')) return 'profile';
  return 'general';
}

type FixResponse = Extract<ComputeChartResponse, {kind: 'needs-input-fix'}>;

/**
 * 「要修正」的說明文字。用 Record 列出全部 reason：後端多一種 reason，這裡沒跟上就是型別錯誤。
 * 文字寫「要改什麼」，不寫內部分類名稱。
 */
const FIX_MESSAGES: Record<BirthInputFixReasonId, (r: FixResponse) => string> = {
  'minguo-not-accepted': () => `這個排法不收民國年。請改填西元年，或到「進階」改回「${profileName('taiwan')}」。`,
  'invalid-year': () => '年份不正確。民國年從 1 年起算，沒有民國 0 年。',
  'invalid-date': () => '這一天不存在，請檢查月份與日期（例如 2 月沒有 30 日）。',
  'lunar-year-not-accepted': () => `這個排法不收這一年的農曆日期。請改用國曆輸入，或到「進階」改回「${profileName('taiwan')}」。`,
  'invalid-lunar-date': () => '農曆這一年沒有這個日期：可能這一年沒有這個閏月，或這個月只有 29 天。',
  'out-of-range': () => '這個日期超出排盤資料支援的年份範圍，請確認年份有沒有填錯。',
  'invalid-time': () => '出生時間不正確，請重新填寫。',
  'nonexistent-time': (r) =>
    r.gap === null
      ? '這個時間在那天不存在（當時時鐘撥快了一小時），請確認出生時間。'
      : `當天 ${clockLabel(r.gap.from.hour, r.gap.from.minute)} 到 ${clockLabel(r.gap.to.hour, r.gap.to.minute)} 之間的時間不存在：當時實施日光節約時間，時鐘從 ${clockLabel(r.gap.from.hour, r.gap.from.minute)} 直接撥到 ${clockLabel(r.gap.to.hour, r.gap.to.minute)}。請確認出生時間，或改用時辰輸入。`,
  'unknown-city': () => '找不到這個縣市，請重新選擇出生地。',
  'invalid-gender': () => '請重新選擇性別。',
  'invalid-option': () => '排盤選項不正確，請重新整理頁面後再試。',
  'upstream-origin-month-day': () => `這個閏月日期用這個排法排不出盤，請到「進階」改回「${profileName('taiwan')}」。`,
};

/** needs-input-fix → 要標在哪個欄位、寫什麼 */
export function fixErrors(r: FixResponse): FieldErrors {
  return {[formFieldOfPath(r.field)]: FIX_MESSAGES[r.reason](r)};
}

/** 400 的 fields → 表單錯誤（同一欄位只留第一筆） */
export function invalidErrors(fields: readonly {path: string; message: string}[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const f of fields) {
    const key = formFieldOfPath(f.path);
    errors[key] ??= key === 'general' ? `輸入有誤（${f.path}）：${f.message}` : f.message;
  }
  if (Object.keys(errors).length === 0) errors.general = '輸入有誤，請檢查各欄位後再送出。';
  return errors;
}

