// 閏月勾選框與農曆日的「查過這一年之後」規則。純函式，沒有 React。
//
// 資料來自後端 GET /calendar/lunar-years/:year（引擎月表）；這裡只決定「拿到答案之後畫面怎麼反應」，
// 不存任何曆法資料，也不自己換算年份（民國年原樣送去，後端換算）。
//
// 查詢狀態的分類軸是「使用者現在該做什麼」：
//   idle         還沒有可以查的年份：先填年份
//   loading      查詢中：什麼都不用做
//   known        查到了：依答案停用或限制
//   not-accepted 年份不在受理範圍：改年份（或設定組）
//   unavailable  查不到（斷線、429、5xx、版本不一致）：照 P4-2 的做法，可以勾，送出後由後端確認，畫面明說「無法預先確認」
import type {LunarYearInfo, LunarYearNotAcceptedReason} from '@ziwei/contracts';
import {lunarDayName, lunarMonthName, profileName} from '../chart/labels';
import type {BirthFormState} from './birth-form';

export type LunarYearState =
  | {kind: 'idle'}
  | {kind: 'loading'}
  | {kind: 'known'; info: LunarYearInfo}
  | {kind: 'not-accepted'; reason: LunarYearNotAcceptedReason; accepted: {min: number; max: number}}
  | {kind: 'unavailable'};

export interface LeapCheckbox {
  isDisabled: boolean;
  /** 勾選框下方的說明（停用時也是停用的原因） */
  description: string;
  /** 目前的勾選在這個答案下不成立，要取消勾選 */
  mustClear: boolean;
}

const NOT_ACCEPTED_TEXT: Record<LunarYearNotAcceptedReason, (accepted: {min: number; max: number}) => string> = {
  'out-of-range': (a) => `這個年份不在農曆受理範圍（西元 ${a.min}–${a.max} 年），無法勾選閏月。請改用國曆輸入，或檢查年份。`,
  'minguo-not-accepted': () => `這個排法不收民國年，無法確認這一年的閏月。請改填西元年，或到「進階」改回「${profileName('taiwan')}」。`,
  'invalid-year': () => '年份不正確，無法查這一年的閏月。',
};

export function leapCheckbox(state: LunarYearState, form: Pick<BirthFormState, 'month' | 'isLeapMonth'>): LeapCheckbox {
  const checked = form.isLeapMonth;
  switch (state.kind) {
    case 'idle':
      return {isDisabled: true, description: '先填出生年，才能查閏月。', mustClear: checked};
    case 'loading':
      return {isDisabled: false, description: '正在查閏月…', mustClear: false};
    case 'unavailable':
      return {
        isDisabled: false,
        description: '無法預先確認有沒有這個閏月，先不限制；排盤時會再確認。',
        mustClear: false,
      };
    case 'not-accepted':
      return {isDisabled: true, description: NOT_ACCEPTED_TEXT[state.reason](state.accepted), mustClear: checked};
    case 'known': {
      const leap = state.info.leapMonth;
      if (leap === null) return {isDisabled: true, description: `西元 ${state.info.year} 年沒有閏月，所以不能勾選。`, mustClear: checked};
      const name = lunarMonthName(leap);
      if (form.month !== leap) {
        return {isDisabled: true, description: `西元 ${state.info.year} 年閏${name}，只有出生月選「${name}」時才能勾選。`, mustClear: checked};
      }
      return {isDisabled: false, description: `西元 ${state.info.year} 年閏${name}。出生在閏月才勾選。`, mustClear: false};
    }
  }
}

/** 農曆日超過該月天數時的提示；查不到、還沒選月、天數沒超過都回 null。 */
export function lunarDayHint(state: LunarYearState, form: Pick<BirthFormState, 'month' | 'day' | 'isLeapMonth'>): string | null {
  if (state.kind !== 'known' || form.month === null || form.day === null) return null;
  const entry = state.info.months.find((m) => m.month === form.month && m.isLeap === form.isLeapMonth);
  if (!entry) return null; // 勾了這一年沒有的閏月：閏月勾選框已經處理，這裡不重複
  if (form.day <= entry.dayCount) return null;
  return `西元 ${state.info.year} 年${entry.isLeap ? '閏' : ''}${lunarMonthName(entry.month)}只有 ${entry.dayCount} 天，沒有${lunarDayName(form.day)}。`;
}
