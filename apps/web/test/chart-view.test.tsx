// 命盤頁外殼（P7-W11c，收尾審查第 6 條）：手機（≤ 60rem）點了宮位，解讀 sheet 要從收起升到半高並捲到宮位詳情；
// 桌機點宮不動版面。sheet 蓋住多高由頁面上的 --sheet-space 表示（收起 64px、半高 50dvh），用它判斷 sheet 在哪一格。
import {act, cleanup, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {ChartSession} from '../src/chart-session';
import {ChartViewScreen} from '../src/screens/ChartViewScreen';
import {CHART, TIME_LAYERS} from './fixture';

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
    matches: q.includes('max-width: 60rem') ? narrow : q.includes('reduce'),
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
  it('sheet 收起時點宮 → 升到半高，並把 sheet 捲到宮位詳情', async () => {
    narrow = true;
    const scroll = vi.fn();
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      render(<ChartViewScreen />);
      expect(sheetSpace()).toBe('64px');
      fireEvent.click(careerCell());
      expect(sheetSpace()).toBe('50dvh');
      await act(() => new Promise((ok) => setTimeout(ok, 10)));
      const detail = document.getElementById('palace-detail-title')!;
      expect(detail.textContent).toContain('事業宮');
      expect(scroll.mock.contexts).toContain(detail.closest('section'));
    } finally {
      Element.prototype.scrollIntoView = orig;
    }
  });

  it('桌機點宮不動 sheet 的留白', () => {
    narrow = false;
    render(<ChartViewScreen />);
    const before = sheetSpace();
    fireEvent.click(careerCell());
    expect(sheetSpace()).toBe(before);
  });
});
