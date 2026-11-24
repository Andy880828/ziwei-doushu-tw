// 排盤表單的狀態、前端驗證、請求組裝，以及後端「要修正」「要選擇」的回應怎麼對應回表單欄位。純函式，沒有 React。
//
// 前端驗證只擋「沒填」「明顯填錯」；日期是否存在、年份是否在曆法範圍內、鐘點是否因日光節約而不存在，
// 一律交給後端的引擎判斷（needs-input-fix），前端不重做曆法。
import {DEFAULT_COMPUTE_PROFILE, MINGUO_ERAS} from '@ziwei/contracts';
import type {BirthInputDto, BirthInputFixReasonId, ComputeChartRequest, ComputeChartResponse, OverlapChoiceId} from '@ziwei/contracts';
import type {ChartProfileId, GenderId} from '@ziwei/domain';
import {clockLabel, profileName} from '../chart/labels';

export type MinguoEra = (typeof MINGUO_ERAS)[number];
/** 出生年的寫法：民國、民前、西元三選一（A0 審計 O2／W13：原本「民國／西元」與「紀元：民國／民前」問了兩層） */
export type YearSystem = MinguoEra | 'gregorian';
export type DateCalendar = 'solar' | 'lunar';
export type TimeKind = 'taiwan-clock' | 'branch';

type BirthYearDto = BirthInputDto['year'];

interface YearSystemSpec {
  /** 三選一上的字 */
  label: string;
  /** 數字欄的名稱（也是報讀器讀到的名稱） */
  inputLabel: string;
  placeholder: string;
  /** 數字 → 送給 api 的 birth.year。契約的形狀不變：民國與民前都是 calendar minguo，靠 era 分 */
  toDto: (year: number) => BirthYearDto;
  /** 查農曆閏月時帶的紀元（GET /calendar/lunar-years 的 era）；西元不帶 */
  lunarEra: MinguoEra | null;
  /** 前端擋得掉的年份錯誤；null＝交給後端 */
  check: (year: number) => string | null;
}

/**
 * 三種寫法的唯一決定點：畫面上的字、數字欄名稱、送出的形狀、查閏月帶的紀元、前端驗證。
 * 用 Record 列出：YearSystem 多一種、這裡漏一種就是型別錯誤。順序是 YEAR_SYSTEM_ORDER。
 */
export const YEAR_SYSTEMS: Readonly<Record<YearSystem, YearSystemSpec>> = {
  minguo: {
    label: '民國',
    inputLabel: '民國幾年',
    placeholder: '例如 79',
    toDto: (year) => ({calendar: 'minguo', era: 'minguo', year}),
    lunarEra: 'minguo',
    check: (year) => (year < 1 ? '民國年從 1 年起算，沒有民國 0 年；民國元年以前請選「民前」' : null),
  },
  'before-minguo': {
    label: '民前',
    inputLabel: '民前幾年',
    placeholder: '例如 1',
    toDto: (year) => ({calendar: 'minguo', era: 'before-minguo', year}),
    lunarEra: 'before-minguo',
    check: (year) => (year < 1 ? '民前從 1 年起算（民前 1 年是西元 1911 年）' : null),
  },
  gregorian: {
    label: '西元',
    inputLabel: '西元幾年',
    placeholder: '例如 1990',
    toDto: (year) => ({calendar: 'gregorian', year}),
    lunarEra: null,
    check: () => null,
  },
};
export const YEAR_SYSTEM_ORDER: readonly YearSystem[] = ['minguo', 'before-minguo', 'gregorian'];

export interface BirthFormState {
  yearSystem: YearSystem;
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
  yearSystem: 'minguo',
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

/** 錯誤從哪裡來：前端驗證（多半是沒填）或後端判定（填了但不成立）。只影響表單頂端那一行的說法 */
export type ErrorSource = 'client' | 'server';

/**
 * 表單頂端那一行（A0 審計 O1）：有幾欄要處理。general 不算欄位（它自己有橫幅）。
 * 沒有欄位錯誤時回 null（不顯示，也不留一個空的報讀區塊）。
 */
export function errorSummary(errors: FieldErrors, source: ErrorSource): string | null {
  const n = FORM_FIELDS.filter((f) => f !== 'general' && errors[f] !== undefined).length;
  if (n === 0) return null;
  return source === 'client' ? `有 ${n} 欄要補` : `有 ${n} 欄要修正`;
}

export type BuildResult = {ok: true; birth: BirthInputDto} | {ok: false; errors: FieldErrors};

const CLOCK_PATTERN = /^(\d{2}):(\d{2})(?::\d{2})?$/;

/** 表單 → 出生資料。overlap 只在使用者回答過「重疊的鐘點選哪一次」之後才帶。 */
export function buildBirthInput(form: BirthFormState, overlap?: OverlapChoiceId): BuildResult {
  const errors: FieldErrors = {};

  if (form.year === null) errors.year = '請填出生年';
  else if (!Number.isInteger(form.year)) errors.year = '年份要是整數';
  else {
    const bad = YEAR_SYSTEMS[form.yearSystem].check(form.year);
    if (bad !== null) errors.year = bad;
  }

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
      year: YEAR_SYSTEMS[form.yearSystem].toDto(year),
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

