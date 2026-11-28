import {afterEach, describe, expect, it, vi} from 'vitest';
import {birthInputSchema, BIRTH_INPUT_FIX_REASONS} from '@ziwei/contracts';
import type {ChartStarDto, ComputeChartResponse} from '@ziwei/contracts';
import {localDateAsOf} from '../src/api/as-of';
import {fetchSession} from '../src/api/account';
import {computeChart, GATE_EXPIRED_TEXT} from '../src/api/client';
import {opaqueRedirect} from './gate-redirect';
import {displayedBrightness} from '../src/chart/brightness';
import {lunarDayName, palaceFullName} from '../src/chart/labels';
import {layerView} from '../src/chart/time-layers';
import {buildBirthInput, errorSummary, fixErrors, formFieldOfPath, INITIAL_FORM, invalidErrors, YEAR_SYSTEM_ORDER, YEAR_SYSTEMS} from '../src/input/birth-form';
import type {BirthFormState, YearSystem} from '../src/input/birth-form';
import {TIME_LAYERS} from './fixture';
import raw from './fixtures/compute-1990-taiwan.json';

const filled: BirthFormState = {...INITIAL_FORM, year: 79, month: 1, day: 1, clock: '08:00', cityId: 'taipei', gender: 'male'};

describe('排盤表單 → 出生資料', () => {
  it('民國年＋國曆＋台灣鐘點，產出的形狀通過契約 schema', () => {
    const r = buildBirthInput(filled);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(birthInputSchema.parse(r.birth)).toEqual({
      year: {calendar: 'minguo', era: 'minguo', year: 79},
      date: {calendar: 'solar', month: 1, day: 1},
      time: {kind: 'taiwan-clock', hour: 8, minute: 0, cityId: 'taipei'},
      gender: 'male',
    });
  });

  it('民前、農曆閏月、直接選時辰、重疊鐘點的選擇', () => {
    const lunar = buildBirthInput({...filled, yearSystem: 'before-minguo', year: 1, dateCalendar: 'lunar', month: 2, day: 30, isLeapMonth: true, timeKind: 'branch', hourBranchIndex: 0});
    expect(lunar.ok && birthInputSchema.parse(lunar.birth)).toMatchObject({
      year: {calendar: 'minguo', era: 'before-minguo', year: 1},
      date: {calendar: 'lunar', month: 2, day: 30, isLeapMonth: true},
      time: {kind: 'branch', hourBranchIndex: 0},
    });
    const ov = buildBirthInput(filled, 'later');
    expect(ov.ok && ov.birth.time).toMatchObject({overlap: 'later'});
  });

  it('出生年三選一（P7-W9b）：民國、民前、西元各自組出契約的 birth.year 形狀，農曆輸入也一樣', () => {
    expect(YEAR_SYSTEM_ORDER).toEqual(['minguo', 'before-minguo', 'gregorian']);
    expect(Object.keys(YEAR_SYSTEMS).sort()).toEqual([...YEAR_SYSTEM_ORDER].sort()); // 每一種都在畫面上
    const cases: [YearSystem, number, unknown][] = [
      ['minguo', 79, {calendar: 'minguo', era: 'minguo', year: 79}],
      ['before-minguo', 3, {calendar: 'minguo', era: 'before-minguo', year: 3}],
      ['gregorian', 1990, {calendar: 'gregorian', year: 1990}],
    ];
    for (const [yearSystem, year, dto] of cases) {
      for (const dateCalendar of ['solar', 'lunar'] as const) {
        const r = buildBirthInput({...filled, yearSystem, year, dateCalendar});
        expect(r.ok, `${yearSystem}/${dateCalendar}`).toBe(true);
        if (r.ok) expect(birthInputSchema.parse(r.birth).year, `${yearSystem}/${dateCalendar}`).toEqual(dto);
      }
    }
    // 數字欄的名稱跟著三選一走
    expect(YEAR_SYSTEM_ORDER.map((id) => YEAR_SYSTEMS[id].inputLabel)).toEqual(['民國幾年', '民前幾年', '西元幾年']);
  });

  it('民國與民前都沒有 0 年；西元年交給後端判斷', () => {
    expect(buildBirthInput({...filled, yearSystem: 'before-minguo', year: 0}).ok).toBe(false);
    const bm = buildBirthInput({...filled, yearSystem: 'before-minguo', year: 0});
    expect(!bm.ok && bm.errors.year).toContain('民前從 1 年起算');
    expect(buildBirthInput({...filled, yearSystem: 'gregorian', year: 0}).ok).toBe(true);
  });

  it('表單頂端一行（O1）：只數欄位錯誤，general 不算；前端是「要補」，後端是「要修正」', () => {
    const empty = buildBirthInput(INITIAL_FORM);
    expect(!empty.ok && errorSummary(empty.errors, 'client')).toBe('有 5 欄要補');
    expect(errorSummary({date: 'x', general: 'y'}, 'server')).toBe('有 1 欄要修正');
    expect(errorSummary({general: 'y'}, 'client')).toBeNull();
    expect(errorSummary({}, 'client')).toBeNull();
  });

  it('沒填、民國 0 年、農曆三十一：每個欄位有自己的台灣用語錯誤', () => {
    const empty = buildBirthInput(INITIAL_FORM);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(Object.keys(empty.errors).sort()).toEqual(['city', 'date', 'gender', 'time', 'year']);
    const zero = buildBirthInput({...filled, year: 0});
    expect(!zero.ok && zero.errors.year).toContain('沒有民國 0 年');
    const lunar31 = buildBirthInput({...filled, dateCalendar: 'lunar', day: 31});
    expect(!lunar31.ok && lunar31.errors.date).toBe('農曆日期是初一到三十');
  });

  it('後端欄位路徑 → 表單欄位', () => {
    expect(formFieldOfPath('birth.time.cityId')).toBe('city');
    expect(formFieldOfPath('birth.time.overlap')).toBe('time');
    expect(formFieldOfPath('birth.year.calendar')).toBe('year');
    expect(formFieldOfPath('birth.date')).toBe('date');
    expect(formFieldOfPath('asOf')).toBe('general');
    expect(invalidErrors([{path: 'birth.gender', message: '無效的值'}])).toEqual({gender: '無效的值'});
  });

  it('每一種 needs-input-fix 都有說明；不存在的鐘點寫出被跳過的區間', () => {
    for (const reason of BIRTH_INPUT_FIX_REASONS) {
      const e = fixErrors({kind: 'needs-input-fix', reason, field: 'birth.date', gap: null});
      expect(e.date).toBeTruthy();
    }
    const gap = {from: {year: 1974, month: 4, day: 1, hour: 0, minute: 0}, to: {year: 1974, month: 4, day: 1, hour: 1, minute: 0}, before: 480, after: 540};
    expect(fixErrors({kind: 'needs-input-fix', reason: 'nonexistent-time', field: 'birth.time', gap}).time).toContain('00:00 到 01:00');
  });
});

describe('時間層', () => {
  it('fixture 落在第 4 個大限；流年是 2026 丙年', () => {
    const d = layerView('decadal', TIME_LAYERS);
    expect(d.kind === 'active' && d.summary).toContain('第 4 個大限');
    const y = layerView('yearly', TIME_LAYERS);
    expect(y.kind === 'active' && [y.stem, y.prefix]).toEqual(['bing', '年']);
  });
  it('沒帶 asOf 的回應：大限、流年明白說算不出來', () => {
    expect(layerView('yearly', {kind: 'needs-as-of', field: 'asOf'}).kind).toBe('none');
  });
});

describe('亮度來源與顯示文字', () => {
  const star: ChartStarDto = {id: 'ziwei', brightnessUpstream: 'miao', brightnessV4: {tone: 'dim', level: 'xianIdle'}, natalSihua: null};
  it('預設顯示 v4 表（使用者 2026-11-24 決定）；上游分支也能用（切換只改 contracts 的常數）', () => {
    expect(displayedBrightness(star)).toBe('閒');
    expect(displayedBrightness(star, 'upstream')).toBe('廟');
    expect(displayedBrightness({...star, brightnessV4: {tone: 'unobserved', level: 'unobserved'}})).toBeNull();
    expect(displayedBrightness({...star, brightnessV4: {tone: 'dim', level: 'unmarked'}})).toBeNull();
    expect(displayedBrightness({...star, brightnessV4: null})).toBeNull();
    expect(displayedBrightness({...star, brightnessUpstream: null}, 'upstream')).toBeNull();
  });
  it('農曆日名與宮名全稱', () => {
    expect([1, 10, 11, 20, 21, 30].map(lunarDayName)).toEqual(['初一', '初十', '十一', '二十', '廿一', '三十']);
    expect(palaceFullName('taiwan', 'guanlu')).toBe('事業宮');
    expect(palaceFullName('classic', 'ming')).toBe('命宮');
  });
  it('asOf 取裝置本地日期，不做時區換算', () => {
    expect(localDateAsOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDateAsOf(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });
});

describe('API client 的錯誤分類', () => {
  afterEach(() => vi.restoreAllMocks());
  const req = {birth: {year: {calendar: 'gregorian' as const, year: 1990}, date: {calendar: 'solar' as const, month: 1, day: 1}, time: {kind: 'branch' as const, hourBranchIndex: 0}, gender: 'male' as const}};
  const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => async () => new Response(JSON.stringify(body), {status, headers});

  it('200 經契約驗證後回傳', async () => {
    const out = await computeChart(req, {fetchImpl: reply(200, raw)});
    expect(out.kind === 'response' && (out.response as ComputeChartResponse).kind).toBe('chart');
  });
  it('429 帶 Retry-After 秒數', async () => {
    expect(await computeChart(req, {fetchImpl: reply(429, {error: {code: 'too_many_attempts'}}, {'Retry-After': '42'})})).toEqual({kind: 'rate-limited', retryAfterSeconds: 42});
  });
  it('500 是伺服器錯誤，不讀 body', async () => {
    expect(await computeChart(req, {fetchImpl: reply(500, {error: {message: '不該顯示'}})})).toEqual({kind: 'server-error', status: 500});
  });
  it('斷線是 network-error（可重試）', async () => {
    expect(await computeChart(req, {fetchImpl: async () => Promise.reject(new TypeError('Failed to fetch'))})).toEqual({kind: 'network-error'});
  });
  it('閘門轉址（opaqueredirect）是 gate-redirect，不是 network-error；請求一律帶 redirect: manual', async () => {
    let seen: RequestInit | undefined;
    const out = await computeChart(req, {fetchImpl: async (_u, init) => ((seen = init), opaqueRedirect())});
    expect(out).toEqual({kind: 'gate-redirect'});
    expect(seen?.redirect).toBe('manual');
    expect(GATE_EXPIRED_TEXT).toContain('重新整理');
  });
  it('400 取出 fields', async () => {
    const out = await computeChart(req, {fetchImpl: reply(400, {error: {code: 'validation_failed', fields: [{path: 'asOf', code: 'out_of_range', message: '超出'}]}})});
    expect(out).toEqual({kind: 'invalid', fields: [{path: 'asOf', code: 'out_of_range', message: '超出'}]});
  });
  it('200 但形狀不符契約：當成 bad-response，不畫上盤', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await computeChart(req, {fetchImpl: reply(200, {kind: 'chart', chart: {}})})).kind).toBe('bad-response');
    expect(spy).toHaveBeenCalledOnce();
  });
});

describe('登入狀態查詢（GET /auth/session）', () => {
  afterEach(() => vi.restoreAllMocks());
  const user = {id: 'u1', username: 'alice', role: 'user', status: 'active', aiApproved: false, createdAt: '2026-11-24T00:00:00.000Z'};
  const reply = (status: number, body: unknown) => {
    const calls: string[] = [];
    const impl = async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify(body), {status});
    };
    return {impl, calls};
  };

  it('沒登入是 200 {user: null} → response null（不是 401、不是錯誤）；問的是 /auth/session，不是 /me', async () => {
    const r = reply(200, {user: null});
    expect(await fetchSession({fetchImpl: r.impl})).toEqual({kind: 'response', response: null});
    expect(r.calls).toEqual(['/api/auth/session']);
  });

  it('已登入 → 使用者；形狀不對 → bad-response（不當成沒登入）', async () => {
    expect(await fetchSession({fetchImpl: reply(200, {user}).impl})).toEqual({kind: 'response', response: {id: 'u1', username: 'alice', role: 'user', aiApproved: false}});
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await fetchSession({fetchImpl: reply(200, {user: {id: 1}}).impl})).toEqual({kind: 'bad-response', status: 200});
    expect(await fetchSession({fetchImpl: reply(200, {}).impl})).toEqual({kind: 'bad-response', status: 200});
  });
});
