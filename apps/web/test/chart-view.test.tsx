// 命盤頁外殼（P7-W11c，收尾審查第 6 條）：手機（sheet 版面）點了宮位，解讀 sheet 要從收起升到半高並切到宮位那一格；
// 桌機點宮不動版面。sheet 蓋住多高由頁面上的 --sheet-space 表示（收起 76px、半高 max(50dvh, 380px)），用它判斷 sheet 在哪一格。
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {ChartSession} from '../src/chart-session';
import {ChartViewScreen} from '../src/screens/ChartViewScreen';
import {SHEET_QUERY} from '../src/chart/layout-query';
import {TID} from '../src/testids';
import {CHART, TIME_LAYERS} from './fixture';
import raw from './fixtures/compute-1990-taiwan.json';

const SESSION: ChartSession = {
  request: {birth: {year: {calendar: 'minguo', era: 'minguo', year: 79}, date: {calendar: 'solar', month: 1, day: 1}, time: {kind: 'taiwan-clock', hour: 8, minute: 0, cityId: 'taipei'}, gender: 'male'}, asOf: '2026-11-24'},
  chart: CHART,
  timeLayers: TIME_LAYERS,
  nickname: '測試',
  saved: null,
};

vi.mock('../src/account/auth', () => ({useAuth: () => ({auth: {kind: 'anonymous'}, refresh: () => {}, quota: {kind: 'unknown'}, refreshQuota: () => {}})}));
vi.mock('../src/router', () => ({useRouter: () => ({search: '', path: '/chart', push: () => {}, replace: () => {}})}));
vi.mock('../src/chart-session', () => ({
  useChartSession: () => ({session: SESSION, setSession: () => {}, hasSeenReveal: () => true, markRevealSeen: () => {}}),
}));

let narrow = true;
beforeEach(() => {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q === SHEET_QUERY ? narrow : q.includes('reduce'),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(() => f(0), 0) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('fetch', async () => new Response('{}', {status: 404}));
  vi.stubGlobal('scrollBy', () => {});
  // jsdom 沒有實作 <dialog> 的 show／close（BottomSheet 用非 modal 的 dialog）
  const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.show ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sheetSpace = () => (screen.getByRole('heading', {name: '命盤與解讀', level: 1}).parentElement as HTMLElement).style.getPropertyValue('--sheet-space');
const careerCell = () => within(screen.getByRole('figure', {name: /十二宮命盤/})).getByRole('region', {name: /^事業宮/});

describe('命盤頁：手機點宮位', () => {
  // P8 W2-1：不再用 scrollIntoView 捲到詳情（useRevealPalaceDetail 已刪）；宮位本身就是「看解讀」的一格，切過去即是詳情
  it('sheet 收起時點宮 → 升到半高，解讀欄切到「看解讀＞宮位」並露出那一宮的詳情', async () => {
    narrow = true;
    render(<ChartViewScreen />);
    expect(sheetSpace()).toBe('76px');
    // 訪客：收起那一格是「保存命盤，請 AI 解讀」，導向登入
    expect(screen.getByTestId(TID.talkPeek).getAttribute('data-kind')).toBe('guest');
    expect(screen.getByTestId(TID.talkPeekSave).getAttribute('href')).toBe('/account');
    fireEvent.click(careerCell());
    expect(sheetSpace()).toBe('max(50dvh, 380px)');
    expect(screen.queryByTestId(TID.talkPeek)).toBeNull();
    await act(() => new Promise((ok) => setTimeout(ok, 10)));
    expect(screen.getByRole('tab', {name: '宮位'}).getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('palace-detail-title')!.textContent).toContain('事業宮');
  });

  // P8 W1-2：桌機點宮原本只守「不動版面」；現在新增行為是「解讀欄切到 看解讀＞宮位」，不動 sheet 留白的斷言照留
  it('桌機點宮不動 sheet 的留白，解讀欄切到「看解讀＞宮位」並露出那一宮的詳情', () => {
    narrow = false;
    render(<ChartViewScreen />);
    const before = sheetSpace();
    expect(screen.getByRole('tab', {name: '命格'}).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('heading', {name: /^事業宮/})).toBeNull();
    fireEvent.click(careerCell());
    expect(sheetSpace()).toBe(before);
    expect(screen.getByRole('tab', {name: '宮位'}).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', {name: '看解讀'}).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', {name: /^事業宮/, level: 2})).toBeTruthy();
  });
});

describe('命盤頁：解讀欄版面（P8 W1-2）', () => {
  // 匿名的總覽骨架靠排盤請求取得（use-overview.ts）：這一組要看總覽的格子，排盤請求回固定的回應
  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string) =>
      url.includes('/charts/compute') ? new Response(JSON.stringify(raw), {status: 200, headers: {'content-type': 'application/json'}}) : new Response('{}', {status: 404}),
    );
  });

  it('大分頁與段落格：八格、tablist、aria-controls 指到面板；兩個分頁面板都掛著，只有目前的看得到', async () => {
    narrow = false;
    render(<ChartViewScreen />);
    await screen.findAllByTestId(TID.overviewSection);
    const big = screen.getByRole('tablist', {name: '解讀欄'});
    expect(within(big).getAllByRole('tab').map((t) => t.textContent)).toEqual(['看解讀', '問 AI']);
    const grid = screen.getByRole('tablist', {name: '逐項看盤的段落'});
    const cells = within(grid).getAllByRole('tab');
    expect(cells.map((t) => t.textContent)).toEqual(['命格', '性格', '事業', '財運', '感情', '健康', '流年', '宮位']);
    for (const c of cells) expect(document.getElementById(c.getAttribute('aria-controls')!)?.getAttribute('role')).toBe('tabpanel');
    // 面板：data-panel 兩個都在，ask 是 hidden
    const panels = screen.getAllByTestId(TID.talkPanel);
    expect(panels.map((p) => [p.getAttribute('data-panel'), p.hidden])).toEqual([['read', false], ['ask', true]]);
  });

  it('段落格只露出選中的那一段；方向鍵與 Home／End 走格子並選中、焦點跟著', async () => {
    narrow = false;
    render(<ChartViewScreen />);
    await screen.findAllByTestId(TID.overviewSection);
    const cell = (name: string) => screen.getByRole('tab', {name});
    const visibleSections = () => screen.getAllByTestId(TID.overviewSection).filter((s) => !s.closest('[hidden]')).map((s) => s.getAttribute('data-section'));
    expect(visibleSections()).toEqual(['overview']);
    fireEvent.keyDown(cell('命格'), {key: 'ArrowRight'});
    expect(cell('性格').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(cell('性格'));
    expect(visibleSections()).toEqual(['personality']);
    fireEvent.keyDown(cell('性格'), {key: 'ArrowDown'});
    expect(document.activeElement).toBe(cell('健康'));
    fireEvent.keyDown(cell('健康'), {key: 'ArrowUp'});
    expect(document.activeElement).toBe(cell('性格'));
    fireEvent.keyDown(cell('性格'), {key: 'End'});
    expect(document.activeElement).toBe(cell('宮位'));
    fireEvent.keyDown(cell('宮位'), {key: 'ArrowRight'});
    expect(document.activeElement).toBe(cell('命格'));
    // roving tabindex：只有選中的一格在 Tab 順序裡
    expect(screen.getAllByRole('tab', {name: /^(命格|性格|事業|財運|感情|健康|流年|宮位)$/}).map((t) => t.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1, -1]);
  });

  it('段標題聚焦（盤面聚焦那一宮）不切分頁、不切段落格：只有使用者在盤上點宮才切到「宮位」', async () => {
    narrow = false;
    render(<ChartViewScreen />);
    await screen.findAllByTestId(TID.overviewSection);
    fireEvent.click(screen.getByRole('tab', {name: '事業'}));
    fireEvent.click(within(screen.getByRole('tabpanel', {name: '事業'})).getByRole('button', {name: '事業職業'}));
    expect(screen.getByRole('tab', {name: '事業'}).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', {name: '宮位'}).getAttribute('aria-selected')).toBe('false');
  });

  it('不能對話時（訪客）輸入框畫出來但停用，placeholder 寫明原因', () => {
    narrow = false;
    render(<ChartViewScreen />);
    const bar = screen.getByTestId(TID.talkComposer);
    expect(bar.querySelector('[contenteditable]')?.getAttribute('contenteditable')).not.toBe('true');
    expect(bar.textContent).toContain('登入並保存命盤後就能問 AI');
    expect((within(bar).getByRole('button', {name: '送出'}) as HTMLButtonElement).disabled).toBe(true);
  });
});
