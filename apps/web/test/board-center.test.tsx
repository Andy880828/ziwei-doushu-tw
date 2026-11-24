// 中宮（P6-W9b）：草圖的密度是四行加小字，但資訊種類一樣都不能少；術語 → 內容仍是 dt／dd（報讀器與 e2e 的 centerValue 讀它）。
import {cleanup, render} from '@testing-library/react';
import {afterEach, describe, expect, it} from 'vitest';
import type {ComputeChartRequest} from '@ziwei/contracts';
import {BoardCenter} from '../src/chart/BoardCenter';
import {CHART, TIME_LAYERS} from './fixture';

afterEach(cleanup);

// 與 fixture 同一組輸入：民國 79 年 1 月 1 日 臺北 08:00 男
const CLOCK_REQ: ComputeChartRequest = {
  birth: {year: {calendar: 'minguo', era: 'minguo', year: 79}, date: {calendar: 'solar', month: 1, day: 1}, time: {kind: 'taiwan-clock', hour: 8, minute: 0, cityId: 'taipei'}, gender: 'male'},
};
const BRANCH_REQ: ComputeChartRequest = {...CLOCK_REQ, birth: {...CLOCK_REQ.birth, time: {kind: 'branch', hourBranchIndex: 4}}};
const LUNAR_REQ: ComputeChartRequest = {...CLOCK_REQ, birth: {...CLOCK_REQ.birth, date: {calendar: 'lunar', month: 12, day: 5, isLeapMonth: false}}};

/** dt 的文字 → 同組 dd 的文字 */
function facts(container: HTMLElement): Map<string, string> {
  return new Map([...container.querySelectorAll('dt')].map((dt) => [dt.textContent!, dt.nextElementSibling!.textContent!]));
}

describe('中宮', () => {
  it('沒有稱呼時不顯示「命盤」佔位字；有稱呼才顯示稱呼', () => {
    const {container, rerender} = render(<BoardCenter chart={CHART} timeLayers={TIME_LAYERS} request={CLOCK_REQ} nickname="  " />);
    expect(container.textContent).not.toContain('命盤');
    rerender(<BoardCenter chart={CHART} timeLayers={TIME_LAYERS} request={CLOCK_REQ} nickname="小明" />);
    expect(container.querySelector('p')!.textContent).toBe('小明');
  });

  it('鐘點輸入：資訊種類都在（輸入、時辰、另一種曆法、命主身主、鐘點、真太陽時、時制、宮名與排法、今天與虛歲）', () => {
    const {container} = render(<BoardCenter chart={CHART} timeLayers={TIME_LAYERS} request={CLOCK_REQ} nickname="" />);
    const f = facts(container);
    expect([...f.keys()]).toEqual(['輸入', '時辰', '農曆', '命主', '身主', '出生鐘點', '真太陽時', '當時時制', '宮名與排法', '今天']);
    expect(f.get('輸入')).toBe('民國 79 年 1 月 1 日');
    expect(f.get('時辰')).toBe('辰時');
    // 農曆跨年（1989 年臘月）時寫出年份，不讓人讀成 1990 年
    expect(f.get('農曆')).toBe('1989 年十二月初五');
    expect(f.get('出生鐘點')).toBe('臺北市 08:00');
    expect(f.get('真太陽時')).toBe('08:03');
    expect(f.get('當時時制')).toBe('台灣標準時間');
    expect(f.get('宮名與排法')).toBe('台灣慣用');
    expect(f.get('今天')).toBe('2026 年 11 月 24 日，虛歲 38');
    // 內部用語不出現在畫面上
    expect(container.textContent).not.toMatch(/設定組|直接指定|口徑|UTC/);
  });

  it('直接選時辰：沒有鐘點那一行；農曆輸入：回顯農曆、另一種曆法是國曆', () => {
    const branch = facts(render(<BoardCenter chart={CHART} timeLayers={TIME_LAYERS} request={BRANCH_REQ} nickname="" />).container);
    expect(branch.has('真太陽時')).toBe(false);
    expect(branch.has('出生鐘點')).toBe(false);
    cleanup();
    const lunar = facts(render(<BoardCenter chart={CHART} timeLayers={TIME_LAYERS} request={LUNAR_REQ} nickname="" />).container);
    expect(lunar.get('輸入')).toBe('民國 79 年農曆十二月初五');
    expect(lunar.get('國曆')).toBe('1990 年 1 月 1 日');
    expect(lunar.has('農曆')).toBe(false);
  });
});
