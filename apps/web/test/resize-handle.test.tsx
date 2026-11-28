// 解讀欄寬度把手（P8 W1-6）：Astryx 的 LayoutPanel 只管寬度、不畫把手，所以把手要自己放；
// 這裡守住：有 separator 與名稱與數值、鍵盤可調且到上限／下限停住、按兩下回預設（不是收合）、
// 寬度記得住（autoSaveId）、localStorage 丟例外時照常、上限公式（盤保有最小邊長）。
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {ChartSession} from '../src/chart-session';
import {ChartViewScreen, TALK_AUTOSAVE_ID, talkMaxWidth} from '../src/screens/ChartViewScreen';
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

// 視窗 1440 寬：預設寬 round(1440 × 0.27) = 389，上限 min(720, 左欄放得下完整時間軸 1440 − 752 = 688) = 688，下限 320
const DEFAULT_W = 389;
const MAX_W = 688;
const MIN_W = 320;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('innerWidth', 1440);
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('reduce'),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(() => f(0), 0) as unknown as number);
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.stubGlobal('fetch', async () => new Response('{}', {status: 404}));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const handle = () => screen.getByRole('separator', {name: '調整解讀欄寬度'});
const now = () => Number(handle().getAttribute('aria-valuenow'));
const key = (k: string) => fireEvent.keyDown(handle(), {key: k});

describe('解讀欄寬度把手', () => {
  it('是有名稱的 separator，帶 aria-valuenow／min／max 與說明', () => {
    render(<ChartViewScreen />);
    expect(now()).toBe(DEFAULT_W);
    expect(handle().getAttribute('aria-valuemin')).toBe(String(MIN_W));
    expect(handle().getAttribute('aria-valuemax')).toBe(String(MAX_W));
    expect(handle().getAttribute('title')).toBe('拖曳調整寬度，按兩下回到預設');
  });

  it('aria-valuetext 讀出寬度（W3-2a），跟著鍵盤調整；解讀欄外框是 complementary 並以標題命名', () => {
    render(<ChartViewScreen />);
    expect(handle().getAttribute('aria-valuetext')).toBe(`解讀欄寬 ${DEFAULT_W} px`);
    key('ArrowLeft');
    expect(handle().getAttribute('aria-valuetext')).toBe(`解讀欄寬 ${DEFAULT_W + 10} px`);
    key('End');
    expect(handle().getAttribute('aria-valuetext')).toBe(`解讀欄寬 ${MAX_W} px`);
    expect(screen.getAllByRole('complementary').map((e) => e.getAttribute('aria-labelledby') ?? e.getAttribute('aria-label'))).toContain('talk-heading');
  });

  it('方向鍵左變寬、右變窄；到上限與下限都停住', () => {
    render(<ChartViewScreen />);
    key('ArrowLeft');
    expect(now()).toBe(DEFAULT_W + 10);
    key('ArrowRight');
    key('ArrowRight');
    expect(now()).toBe(DEFAULT_W - 10);
    key('End');
    expect(now()).toBe(MAX_W);
    key('ArrowLeft');
    expect(now()).toBe(MAX_W);
    key('Home');
    expect(now()).toBe(MIN_W);
    key('ArrowRight');
    expect(now()).toBe(MIN_W);
  });

  it('按兩下回到預設寬，而且欄沒有被收合', () => {
    render(<ChartViewScreen />);
    key('End');
    fireEvent.doubleClick(handle());
    expect(now()).toBe(DEFAULT_W);
    expect(screen.queryByRole('button', {name: '展開 AI 解讀'})).toBeNull();
  });

  it('寬度記在 localStorage，重新掛載後還在', () => {
    const first = render(<ChartViewScreen />);
    key('ArrowLeft');
    key('ArrowLeft');
    expect(now()).toBe(DEFAULT_W + 20);
    expect(JSON.parse(localStorage.getItem(`astryx-resizable:${TALK_AUTOSAVE_ID}`) ?? 'null')).toMatchObject({size: DEFAULT_W + 20});
    first.unmount();
    render(<ChartViewScreen />);
    expect(now()).toBe(DEFAULT_W + 20);
  });

  it('localStorage 讀寫都丟例外時照常運作（只是記不住）', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    render(<ChartViewScreen />);
    expect(now()).toBe(DEFAULT_W);
    key('ArrowLeft');
    expect(now()).toBe(DEFAULT_W + 10);
  });
});

describe('talkMaxWidth：上限 max(640, 50vw)，盤保有最小邊長、左欄放得下完整時間軸', () => {
  it.each([
    // 時間軸要 704 ＋ 左欄內距 16 ＋ 欄外占用 32 ＝ 752：1280 − 752 = 528、1440 − 752 = 688（W1-7：640／720 時最後兩宮被擠出可視範圍）
    [1280, 528],
    [1440, 688],
    [1920, 960],
    // 超過頁面最大寬（1920）：多出來的是留白，上限被「時間軸放得下」那條壓住（1920 − 752），不再隨視窗長
    [3000, 1168],
    // 窄的桌機視窗：放不下完整時間軸也不能把可拖範圍吃光，保留 400（時間軸改靠橫向捲動）
    [961, 400],
    // 再窄也不低於下限 320
    [700, 320],
  ])('視窗 %i 寬 → %i', (vw, expected) => {
    expect(talkMaxWidth(vw)).toBe(expected);
  });
});
