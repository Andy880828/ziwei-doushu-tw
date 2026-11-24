import {describe, expect, it} from 'vitest';
import {lunarYearResponseSchema} from '@ziwei/contracts';
import type {LunarYearInfo} from '@ziwei/contracts';
import {fetchLunarYear} from '../src/api/client';
import {INITIAL_FORM} from '../src/input/birth-form';
import {leapCheckbox, lunarDayHint} from '../src/input/lunar-year';
import type {LunarYearState} from '../src/input/lunar-year';
import {lunarYearKeyOf} from '../src/input/use-lunar-year';

const months = (leap: number | null, shortMonths: number[] = []): LunarYearInfo['months'] => {
  const out: LunarYearInfo['months'] = [];
  for (let m = 1; m <= 12; m++) {
    out.push({month: m, isLeap: false, dayCount: shortMonths.includes(m) ? 29 : 30});
    if (leap === m) out.push({month: m, isLeap: true, dayCount: 29});
  }
  return out;
};
const known = (leapMonth: number | null, short: number[] = []): LunarYearState => ({
  kind: 'known',
  info: {kind: 'lunar-year', year: 2023, leapMonth, months: months(leapMonth, short)},
});
const f = (patch: Partial<typeof INITIAL_FORM>) => ({...INITIAL_FORM, ...patch});

describe('閏月勾選框', () => {
  it('這一年沒有閏月：停用、寫出原因、已勾的要取消', () => {
    const r = leapCheckbox(known(null), f({month: 2, isLeapMonth: true}));
    expect(r.isDisabled).toBe(true);
    expect(r.description).toContain('沒有閏月');
    expect(r.mustClear).toBe(true);
  });
  it('這一年閏二月：只有選二月才能勾', () => {
    expect(leapCheckbox(known(2), f({month: 2})).isDisabled).toBe(false);
    const other = leapCheckbox(known(2), f({month: 3, isLeapMonth: true}));
    expect(other).toMatchObject({isDisabled: true, mustClear: true});
    expect(other.description).toContain('二月');
    expect(leapCheckbox(known(2), f({month: null})).isDisabled).toBe(true);
  });
  it('查不到：可以勾，並明說無法預先確認（不當成沒有閏月）', () => {
    const r = leapCheckbox({kind: 'unavailable'}, f({month: 2, isLeapMonth: true}));
    expect(r).toMatchObject({isDisabled: false, mustClear: false});
    expect(r.description).toContain('無法預先確認');
  });
  it('不在受理範圍、還沒填年份：停用', () => {
    expect(leapCheckbox({kind: 'not-accepted', reason: 'out-of-range', accepted: {min: 1900, max: 2100}}, f({})).description).toContain('1900–2100');
    expect(leapCheckbox({kind: 'idle'}, f({})).isDisabled).toBe(true);
  });
});

describe('農曆日超過該月天數', () => {
  it('小月三十日被提示；大月三十日、國曆、查不到都不提示', () => {
    expect(lunarDayHint(known(null, [3]), f({month: 3, day: 30}))).toContain('只有 29 天');
    expect(lunarDayHint(known(null, [3]), f({month: 3, day: 29}))).toBeNull();
    expect(lunarDayHint(known(null, [3]), f({month: 4, day: 30}))).toBeNull();
    expect(lunarDayHint({kind: 'unavailable'}, f({month: 3, day: 30}))).toBeNull();
  });
  it('閏月看閏月自己的天數', () => {
    expect(lunarDayHint(known(2), f({month: 2, day: 30, isLeapMonth: true}))).toContain('閏二月只有 29 天');
  });
});

describe('什麼時候查', () => {
  it('只有農曆且年份是整數才查；民國年原樣帶紀元，不換算', () => {
    expect(lunarYearKeyOf(f({year: 112}))).toBeNull(); // 國曆
    expect(lunarYearKeyOf(f({dateCalendar: 'lunar', year: null}))).toBeNull();
    expect(lunarYearKeyOf(f({dateCalendar: 'lunar', year: 112}))).toEqual({year: 112, query: {profile: 'taiwan', era: 'minguo'}});
    expect(lunarYearKeyOf(f({dateCalendar: 'lunar', yearSystem: 'gregorian', year: 2023}))).toEqual({year: 2023, query: {profile: 'taiwan'}});
    expect(lunarYearKeyOf(f({dateCalendar: 'lunar', yearSystem: 'before-minguo', year: 1}))).toEqual({year: 1, query: {profile: 'taiwan', era: 'before-minguo'}});
  });
});

describe('fetchLunarYear', () => {
  const res = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), {status});
  const okBody = {kind: 'lunar-year', year: 2023, leapMonth: 2, months: months(2)};
  it('200 且符合契約：回 response；url 帶紀元與設定組', async () => {
    let url = '';
    const out = await fetchLunarYear(112, {profile: 'taiwan', era: 'minguo'}, {fetchImpl: async (u) => ((url = u), new Response(JSON.stringify(okBody)))});
    expect(url).toMatch(/\/calendar\/lunar-years\/112\?profile=taiwan&era=minguo$/);
    expect(out.kind).toBe('response');
    expect(lunarYearResponseSchema.safeParse(okBody).success).toBe(true);
  });
  it('429、500、斷線、形狀不符：都不是 response（畫面會退回「無法預先確認」）', async () => {
    expect((await fetchLunarYear(2023, {}, {fetchImpl: res(429, {})})).kind).toBe('rate-limited');
    expect((await fetchLunarYear(2023, {}, {fetchImpl: res(500, {})})).kind).toBe('server-error');
    expect((await fetchLunarYear(2023, {}, {fetchImpl: async () => Promise.reject(new TypeError('x'))})).kind).toBe('network-error');
    expect((await fetchLunarYear(2023, {}, {fetchImpl: res(200, {kind: 'lunar-year', year: 2023})})).kind).toBe('bad-response');
  });
});
