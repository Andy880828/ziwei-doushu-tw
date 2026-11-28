// P8 W1-1 解讀欄狀態上提（TalkProvider）：
//   1. 視窗跨過兩欄/sheet 斷點（窄→寬、寬→窄），桌機欄與手機 sheet 互換：對話紀錄與草稿還在；對話列表／對話內容／總覽的 GET 不重發；
//      進行中的總覽生成與對話的那一輪都不被中止、不重送。
//   2. 保存命盤後（未保存 → 保存 → 總覽自動生成），生成中再跨過兩欄/sheet 斷點、關掉手機 sheet：總覽的生成請求只發一次、沒有被中止。
//      2026-11-28 CUBI 實測的「保存後總覽被中止重跑」，實機重現得到的觸發點就是這兩個（狀態放在欄裡時，欄一卸載就中止串流）。
// 用真的 RouterProvider、ChartSessionProvider 與 ChartViewScreen；只假 fetch、登入狀態與 matchMedia（可以在測試中切換）。
import {act, cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {useEffect} from 'react';
import type {ReactNode} from 'react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {toOverviewOperations} from '@ziwei/contracts';
import type {OverviewSectionMeta, OverviewSectionSpec} from '@ziwei/contracts';
import {parseOverview} from '../src/a2ui/overview';
import {useTalk} from '../src/agent/TalkProvider';
import type {TalkTab} from '../src/agent/TalkProvider';
import {ChartSessionProvider, useChartSession} from '../src/chart-session';
import type {ChartSession} from '../src/chart-session';
import {RouterProvider} from '../src/router';
import {ChartViewScreen} from '../src/screens/ChartViewScreen';
import {SHEET_QUERY} from '../src/chart/layout-query';
import {resetAutoRanForTests} from '../src/overview/use-overview';
import {TalkProvider} from '../src/agent/TalkProvider';
import {OverviewPanel} from '../src/overview/OverviewPanel';
import {defaultBoardState} from '../src/chart/board-state';
import {TID} from '../src/testids';
import {CHART, TIME_LAYERS} from './fixture';
import raw from './fixtures/compute-1990-taiwan.json';

const signedIn = {kind: 'signed-in', user: {id: 'u', username: 'tester', role: 'user', aiApproved: true}};
vi.mock('../src/account/auth', () => ({
  useAuth: () => ({auth: signedIn, refresh: () => {}, quota: {kind: 'known', quota: {allowed: true, status: 'allowed', balanceUsd: '1'}}, refreshQuota: () => {}}),
}));

const BIRTH = {year: {calendar: 'minguo', era: 'minguo', year: 79}, date: {calendar: 'solar', month: 1, day: 1}, time: {kind: 'taiwan-clock', hour: 8, minute: 0, cityId: 'taipei'}, gender: 'male'};
const ID = '11111111-1111-4111-8111-111111111111';
const UNSAVED: ChartSession = {request: {birth: BIRTH, profile: CHART.profile, asOf: '2026-11-24'} as never, chart: CHART, timeLayers: TIME_LAYERS, nickname: '測試', saved: null};
const SAVED: ChartSession = {...UNSAVED, saved: {id: ID, name: '測試'}};

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
/** 開著不結束的 SSE（生成或回答還在進行中）；只送開頭一個事件 */
const hangingSse = (first: unknown): Response =>
  new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(first)}\n\n`));
      },
    }),
    {status: 200, headers: {'content-type': 'text/event-stream'}},
  );

const SKELETON = parseOverview((raw as {overview: unknown}).overview)!;
const SPECS: OverviewSectionSpec[] = SKELETON.sections.map((s) => ({section: s.id, state: 'skeleton', facts: s.facts}));
const SK_OPS = toOverviewOperations({asOf: '2026-11-24', sections: SPECS});
const SK_METAS: OverviewSectionMeta[] = SPECS.map((s) => ({section: s.section, state: 'skeleton'}));

interface Call {
  method: string;
  url: string;
  signal: AbortSignal | undefined;
}
let calls: Call[] = [];
/** 非 null 時 POST /charts 回這個狀態碼（保存失敗） */
let saveFails: number | null = null;
const count = (pred: (c: Call) => boolean): number => calls.filter(pred).length;
const isOverviewGet = (c: Call) => c.method === 'GET' && c.url.endsWith(`/charts/${ID}/overview`);
const isOverviewRun = (c: Call) => c.method === 'POST' && c.url.endsWith(`/charts/${ID}/overview/run`);
const isConvList = (c: Call) => c.method === 'GET' && c.url.includes('/conversations?chartId=');
const isConvGet = (c: Call) => c.method === 'GET' && c.url.endsWith('/conversations/conv-1');
const isAgentRun = (c: Call) => c.method === 'POST' && c.url.endsWith('/agent/run');

/** 可以在測試中切換的兩欄/sheet 斷點（ChartViewScreen 的 useIsNarrow 聽 change 事件） */
let narrow = true;
const narrowListeners = new Set<() => void>();
function setNarrow(v: boolean): void {
  narrow = v;
  act(() => {
    for (const l of narrowListeners) l();
  });
}

beforeEach(() => {
  resetAutoRanForTests();
  calls = [];
  saveFails = null;
  narrow = true;
  narrowListeners.clear();
  vi.stubGlobal('matchMedia', (q: string) => {
    const isNarrowQuery = q === SHEET_QUERY;
    return {
      get matches() {
        return isNarrowQuery ? narrow : q.includes('reduce');
      },
      media: q,
      addEventListener: (_: string, l: () => void) => isNarrowQuery && narrowListeners.add(l),
      removeEventListener: (_: string, l: () => void) => narrowListeners.delete(l),
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    };
  });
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
  vi.stubGlobal('scrollBy', () => {});
  // jsdom 沒有實作 <dialog> 的 show／close（BottomSheet 用非 modal 的 dialog）
  const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.show ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  vi.stubGlobal('fetch', async (input: string | Request, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = init.method ?? (typeof input === 'string' ? 'GET' : input.method);
    const signal = init.signal ?? (typeof input === 'string' ? undefined : input.signal);
    calls.push({method, url, signal: signal ?? undefined});
    if (method === 'POST' && url.endsWith('/charts') && saveFails !== null) return json(saveFails, {});
    if (method === 'POST' && url.endsWith('/charts')) return json(201, {chart: {id: ID, name: '測試', profile: CHART.profile, birth: BIRTH}});
    if (url.includes('/charts/compute')) return json(200, raw);
    if (url.endsWith(`/charts/${ID}/overview`)) return json(200, {chartId: ID, asOf: '2026-11-24', operations: SK_OPS, sections: SK_METAS, autoGenerate: true});
    if (url.endsWith(`/charts/${ID}/overview/run`)) return hangingSse({type: 'RUN_STARTED', threadId: `overview:${ID}`, runId: 'r1'});
    if (url.includes('/conversations?chartId=')) return json(200, {conversations: [{id: 'conv-1', chartId: ID, threadId: 'th-1', messageCount: 2}]});
    if (url.endsWith('/conversations/conv-1')) {
      return json(200, {
        conversation: {
          id: 'conv-1',
          chartId: ID,
          threadId: 'th-1',
          messageCount: 2,
          messages: [
            {role: 'user', content: '先前問過的問題'},
            {role: 'assistant', content: [{type: 'text', text: '先前的回答內容'}]},
          ],
          pendingInterrupts: [],
          activities: [],
        },
      });
    }
    if (url.endsWith('/agent/run')) return hangingSse({type: 'RUN_STARTED', threadId: 'th-1', runId: 'a1'});
    return json(404, {});
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** 把一個命盤 session 放進真的 ChartSessionProvider 再畫命盤頁 */
function Seed({session, children}: {session: ChartSession; children: ReactNode}) {
  const {session: current, setSession} = useChartSession();
  useEffect(() => setSession(session), [setSession, session]);
  return current ? children : null;
}
let tab: TalkTab | null = null;
function TabProbe() {
  tab = useTalk().tab;
  return null;
}

/**
 * 手機 sheet 從收起那一格開始（W2-1：收起時只掛 PeekBar）；這個檔的案例看的是解讀欄本身，所以預設先按「展開」到半高。
 * 要看收起那一格的案例傳 {peek: true}。
 */
function renderPage(session: ChartSession, opts: {peek?: boolean} = {}): void {
  window.history.replaceState(null, '', session.saved ? `/chart?id=${session.saved.id}` : '/chart');
  render(
    <RouterProvider>
      <ChartSessionProvider>
        <Seed session={session}>
          <ChartViewScreen />
        </Seed>
      </ChartSessionProvider>
    </RouterProvider>,
  );
  if (narrow && !opts.peek) fireEvent.click(screen.getByRole('button', {name: '展開'}));
}

const composerBar = (): HTMLElement => screen.getByTestId(TID.talkComposer);
const composer = (): HTMLElement => composerBar().querySelector<HTMLElement>('[contenteditable]')!;
function typeDraft(text: string): void {
  const el = composer();
  el.textContent = text;
  fireEvent.input(el);
}
const notAborted = (pred: (c: Call) => boolean): boolean[] => calls.filter(pred).map((c) => c.signal?.aborted ?? false);

describe('解讀欄狀態上提：跨過兩欄/sheet 斷點', () => {
  it('窄→寬→窄：紀錄與草稿都在；GET 不重發；進行中的總覽生成與對話都不中止、不重送', async () => {
    renderPage(SAVED);
    // 載入完成：舊紀錄畫出來、總覽自動生成開始
    await screen.findByText('先前的回答內容');
    await waitFor(() => expect(count(isOverviewRun)).toBe(1));
    // 用輸入框開始一輪對話（回答一直沒結束），再留一段草稿
    typeDraft('第一個問題');
    fireEvent.click(within(composerBar()).getByRole('button', {name: '送出'}));
    await waitFor(() => expect(count(isAgentRun)).toBe(1));
    typeDraft('還沒送出的草稿');
    const before = {ovGet: count(isOverviewGet), list: count(isConvList), conv: count(isConvGet)};
    expect(before).toEqual({ovGet: 1, list: 1, conv: 1});

    for (const next of [false, true]) {
      setNarrow(next);
      await act(() => new Promise((ok) => setTimeout(ok, 30)));
      // 換了一棵元件樹：桌機有收起鈕＋分隔欄，手機是 sheet
      expect(document.querySelector('[data-narrow]') !== null).toBe(next);
      const t = screen.getByTestId(TID.talkChat);
      expect(within(t).getByText('先前的回答內容')).toBeTruthy();
      expect(within(t).getByText('第一個問題')).toBeTruthy();
      expect(composer().textContent).toBe('還沒送出的草稿');
      // 回答還在進行中（停止鈕），不是被中止後的「已取消」
      expect(within(composerBar()).getByRole('button', {name: '停止'})).toBeTruthy();
      expect({ovGet: count(isOverviewGet), list: count(isConvList), conv: count(isConvGet)}).toEqual(before);
      expect(count(isOverviewRun)).toBe(1);
      expect(count(isAgentRun)).toBe(1);
      expect(notAborted(isOverviewRun)).toEqual([false]);
      expect(notAborted(isAgentRun)).toEqual([false]);
    }
  });
});

describe('解讀欄狀態上提：保存後的總覽', () => {
  it('保存 → 總覽自動生成；生成中跨過兩欄/sheet 斷點、關掉手機 sheet 再打開：生成請求只發一次、沒有被中止', async () => {
    renderPage(UNSAVED);
    fireEvent.click(await screen.findByRole('button', {name: '保存命盤'}));
    await waitFor(() => expect(count(isOverviewRun)).toBe(1));
    expect(window.location.search).toBe(`?id=${ID}`);
    // 手機：關掉 sheet（BottomSheet 的關閉＝Escape），解讀欄整個卸載，換成「AI 解讀」按鈕
    fireEvent.keyDown(screen.getByRole('dialog', {name: 'AI 解讀'}), {key: 'Escape'});
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    expect(screen.queryByRole('dialog', {name: 'AI 解讀'})).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'AI 解讀'}));
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    // 跨過兩欄/sheet 斷點 兩次
    setNarrow(false);
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    setNarrow(true);
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    expect(count(isOverviewRun)).toBe(1);
    expect(notAborted(isOverviewRun)).toEqual([false]);
    expect(count(isOverviewGet)).toBe(1);
    // 生成中的總覽仍標著進行中（不是重掛後的靜止骨架）
    expect(screen.getByTestId(TID.overview).getAttribute('data-running')).toBe('true');
  });
});

describe('總覽的追問', () => {
  it('直接呼叫 provider 的 ask：送進對話、分頁切到「問 AI」', async () => {
    tab = null;
    render(
      <TalkProvider session={SAVED} board={defaultBoardState(CHART)} setBoard={() => {}}>
        <OverviewPanel session={SAVED} board={defaultBoardState(CHART)} setBoard={() => {}} palace={null} />
        <TabProbe />
      </TalkProvider>,
    );
    expect(tab).toBe('read');
    // 對話紀錄載入完、總覽的生成開著（生成中也能追問：追問看的是對話，不是總覽）
    await waitFor(() => expect((screen.getAllByTestId(TID.overviewFollowUp)[0] as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getAllByTestId(TID.overviewFollowUp)[0]!);
    await waitFor(() => expect(count(isAgentRun)).toBe(1));
    expect(tab).toBe('ask');
  });
});

describe('解讀欄版面：分頁與輸入框（P8 W1-2）', () => {
  const tabOf = (name: string) => screen.getByRole('tab', {name});

  it('在「看解讀」從輸入框送出問題 → 分頁自動切到「問 AI」，面板露出；回答進行中，離開「問 AI」後分頁上有進行中的墨點', async () => {
    setNarrow(false);
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    expect(tabOf('看解讀').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId(TID.talkChat).closest('[hidden]')).not.toBeNull();
    expect(screen.queryByTestId(TID.talkAskDot)).toBeNull();
    typeDraft('從看解讀送出的問題');
    fireEvent.click(within(composerBar()).getByRole('button', {name: '送出'}));
    await waitFor(() => expect(count(isAgentRun)).toBe(1));
    expect(tabOf('問 AI').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId(TID.talkChat).closest('[hidden]')).toBeNull();
    expect(within(screen.getByTestId(TID.talkChat)).getByText('從看解讀送出的問題')).toBeTruthy();
    // 回答還在跑：切去「看解讀」，對話面板不卸載、不中斷，「問 AI」上有進行中的墨點
    fireEvent.click(tabOf('看解讀'));
    expect(screen.getByTestId(TID.talkAskDot).getAttribute('data-state')).toBe('running');
    expect(notAborted(isAgentRun)).toEqual([false]);
    expect(within(composerBar()).getByRole('button', {name: '停止'})).toBeTruthy();
  });
});

describe('保存列（W1-3）：已登入、命盤還沒保存', () => {
  const bar = () => screen.queryByTestId(TID.saveBar);

  it('欄頂有一句說明、名稱欄與「保存命盤」；問 AI 面板不再重說，輸入框停用', async () => {
    renderPage(UNSAVED);
    const b = await screen.findByTestId(TID.saveBar);
    expect(b.getAttribute('data-kind')).toBe('unsaved');
    expect(within(b).getByText(/保存這張命盤，AI 就開始解讀/)).toBeTruthy();
    expect((within(b).getByRole('textbox', {name: '命盤名稱'}) as HTMLInputElement).value).toBe('測試');
    expect(within(b).getByRole('button', {name: '保存命盤'})).toBeTruthy();
    // 只說一次：捲動容器（面板）裡沒有保存鈕、也沒有登入入口；總覽沒有「保存這張命盤後…」那則
    for (const p of screen.getAllByTestId(TID.talkPanel)) expect(within(p).queryByRole('button', {name: '保存命盤'})).toBeNull();
    expect(screen.queryByTestId(TID.talkGuest)).toBeNull();
    expect(screen.queryByTestId(TID.overviewStatus)).toBeNull();
    expect(composer().getAttribute('contenteditable')).not.toBe('true');
  });

  it('保存失敗：錯誤顯示在名稱欄，保存列還在、名稱不丟', async () => {
    saveFails = 500;
    renderPage(UNSAVED);
    fireEvent.click(await screen.findByRole('button', {name: '保存命盤'}));
    await screen.findByText('保存失敗：伺服器出了問題，請稍後再試。');
    expect(bar()).toBeTruthy();
    expect((screen.getByRole('textbox', {name: '命盤名稱'}) as HTMLInputElement).value).toBe('測試');
    expect(window.location.search).toBe('');
  });

  it('保存成功（兩欄）：保存列消失、焦點到輸入框、總覽開始寫（段落格出現寫作中的墨點）', async () => {
    setNarrow(false);
    renderPage(UNSAVED);
    fireEvent.click(await screen.findByRole('button', {name: '保存命盤'}));
    await waitFor(() => expect(bar()).toBeNull());
    await waitFor(() => expect(composer().contains(document.activeElement) || composer() === document.activeElement).toBe(true));
    await waitFor(() => expect(count(isOverviewRun)).toBe(1));
    await waitFor(() => expect(screen.getAllByRole('tab').some((t) => t.getAttribute('data-state') === 'pending')).toBe(true));
  });

  it('保存成功（手機 sheet，W3-2a）：焦點不進輸入框（否則 sheet 升全高、鍵盤彈出），改放在目前選中的大分頁；sheet 高度不變', async () => {
    renderPage(UNSAVED);
    const heightBefore = (screen.getByRole('heading', {name: '命盤與解讀', level: 1}).parentElement as HTMLElement).style.getPropertyValue('--sheet-space');
    fireEvent.click(await screen.findByRole('button', {name: '保存命盤'}));
    await waitFor(() => expect(bar()).toBeNull());
    await waitFor(() => expect(composer().getAttribute('contenteditable')).toBe('true'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('tab', {name: '看解讀'})));
    expect(composer().contains(document.activeElement)).toBe(false);
    expect((screen.getByRole('heading', {name: '命盤與解讀', level: 1}).parentElement as HTMLElement).style.getPropertyValue('--sheet-space')).toBe(heightBefore);
  });

  it('已保存：沒有保存列', async () => {
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    expect(bar()).toBeNull();
  });
});

describe('手機收起那一格（W2-1）：只放一件最該做的事', () => {
  const sheetSpace = () => (screen.getByRole('heading', {name: '命盤與解讀', level: 1}).parentElement as HTMLElement).style.getPropertyValue('--sheet-space');
  const peek = () => screen.getByTestId(TID.talkPeek);

  it('已登入、沒保存：主要按鈕「保存命盤，請 AI 解讀」；其餘（保存列、輸入框）不掛上；點了升半高、名稱欄拿到焦點', async () => {
    renderPage(UNSAVED, {peek: true});
    expect(peek().getAttribute('data-kind')).toBe('save');
    expect(sheetSpace()).toBe('76px');
    expect(screen.queryByTestId(TID.saveBar)).toBeNull();
    expect(screen.queryByTestId(TID.talkComposer)).toBeNull();
    fireEvent.click(screen.getByTestId(TID.talkPeekSave));
    expect(sheetSpace()).toBe('max(50dvh, 380px)');
    expect(screen.queryByTestId(TID.talkPeek)).toBeNull();
    const name = await screen.findByRole('textbox', {name: '命盤名稱'});
    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it('已保存：兩個分頁本身（沒有選中、不指向未掛上的面板）；點「問 AI」→ 升半高並切到問 AI', async () => {
    renderPage(SAVED, {peek: true});
    expect(peek().getAttribute('data-kind')).toBe('tabs');
    const tabs = within(peek()).getAllByRole('tab');
    expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-selected'), t.hasAttribute('aria-controls')])).toEqual([
      ['看解讀', 'false', false],
      ['問 AI', 'false', false],
    ]);
    expect(screen.queryByTestId(TID.talkPanel)).toBeNull();
    fireEvent.click(tabs[1]!);
    expect(sheetSpace()).toBe('max(50dvh, 380px)');
    expect(screen.queryByTestId(TID.talkPeek)).toBeNull();
    expect(screen.getByRole('tab', {name: '問 AI'}).getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByTestId(TID.talkPanel).map((p) => [p.getAttribute('data-panel'), p.hidden])).toEqual([['read', true], ['ask', false]]);
  });
});

describe('解讀欄字級（W1-5）', () => {
  const KEY = 'ziwei.talk-text-size';
  const scale = (): HTMLElement => screen.getByTestId(TID.talkScale);
  const trigger = (): HTMLElement => screen.getByRole('button', {name: '解讀字級'});
  // 字級選單是原生 popover；jsdom 沒有 showPopover／hidePopover，這裡補最小行為（開／關並送 toggle 事件）。
  // Esc、點外面關閉是瀏覽器原生行為，jsdom 驗不到，由 e2e a8 在真瀏覽器守。
  const popoverPolyfill = () => {
    const fire = (el: HTMLElement, newState: 'open' | 'closed') => {
      const ev = new Event('toggle');
      Object.assign(ev, {newState});
      el.dispatchEvent(ev);
    };
    HTMLElement.prototype.showPopover = function (this: HTMLElement) {
      this.style.display = 'flex'; // jsdom 的預設樣式把沒開的 [popover] 設成 display: none，focus() 會被它擋掉
      fire(this, 'open');
    };
    HTMLElement.prototype.hidePopover = function (this: HTMLElement) {
      this.style.display = '';
      fire(this, 'closed');
    };
  };
  // 補在畫面掛好之後才裝：Astryx 的 BottomSheet 會偵測 showPopover，提早裝會改變它的行為
  const open = () => {
    popoverPolyfill();
    fireEvent.click(trigger());
  };
  const radio = (name: string): HTMLElement => within(screen.getByRole('menu', {hidden: true})).getByRole('menuitemradio', {name, hidden: true});
  const pick = (name: string) => {
    open();
    fireEvent.click(radio(name));
  };

  beforeEach(() => {
    window.localStorage.removeItem(KEY);
  });
  const removePolyfill = () => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover;
    delete (HTMLElement.prototype as Partial<HTMLElement>).hidePopover;
  };
  afterEach(() => {
    window.localStorage.removeItem(KEY);
    removePolyfill();
  });

  it('沒存過＝標準；切換後 data-text-size 與 localStorage 都變；重新掛載（等同重整）後還在', async () => {
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    expect(scale().getAttribute('data-text-size')).toBe('md');
    expect(radio('標準').getAttribute('aria-checked')).toBe('true');
    expect(trigger().getAttribute('title')).toBe('解讀字級：標準');
    expect(screen.getByRole('menu', {hidden: true}).getAttribute('aria-label')).toBe('解讀字級');
    pick('特大');
    expect(scale().getAttribute('data-text-size')).toBe('xl');
    expect(radio('特大').getAttribute('aria-checked')).toBe('true');
    expect(trigger().getAttribute('title')).toBe('解讀字級：特大');
    expect(document.activeElement).toBe(trigger());
    expect(window.localStorage.getItem(KEY)).toBe('xl');
    cleanup();
    removePolyfill();
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    expect(scale().getAttribute('data-text-size')).toBe('xl');
    expect(radio('特大').getAttribute('aria-checked')).toBe('true');
  });

  it('存了不認得的值＝標準', async () => {
    window.localStorage.setItem(KEY, 'huge');
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    expect(scale().getAttribute('data-text-size')).toBe('md');
  });

  it('localStorage 讀寫都丟例外：畫面照常、預設標準、仍可切換（只是不記住）', async () => {
    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    try {
      renderPage(SAVED);
      await screen.findByText('先前的回答內容');
      expect(scale().getAttribute('data-text-size')).toBe('md');
      pick('大');
      expect(scale().getAttribute('data-text-size')).toBe('lg');
      expect(setSpy).toHaveBeenCalled();
      expect(getSpy).toHaveBeenCalled();
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });

  it('選單鍵盤：開啟後焦點在目前值；上下與 Home／End 移動焦點但不選取；Enter 選取並關閉、焦點回觸發鈕；只有目前值在 tab 順序裡', async () => {
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    open();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(radio('標準'));
    expect(radio('標準').getAttribute('tabindex')).toBe('0');
    expect(radio('大').getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(radio('標準'), {key: 'ArrowDown'});
    expect(document.activeElement).toBe(radio('大'));
    fireEvent.keyDown(radio('大'), {key: 'End'});
    expect(document.activeElement).toBe(radio('特大'));
    fireEvent.keyDown(radio('特大'), {key: 'ArrowDown'});
    expect(document.activeElement).toBe(radio('標準'));
    fireEvent.keyDown(radio('標準'), {key: 'ArrowUp'});
    expect(document.activeElement).toBe(radio('特大'));
    expect(scale().getAttribute('data-text-size')).toBe('md'); // 只移動焦點，還沒選
    // Enter／Space 在原生 button 上就是 click
    fireEvent.click(radio('特大'));
    expect(scale().getAttribute('data-text-size')).toBe('xl');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger());
  });

  it('手機 sheet 裡字級選單按 Esc（W3-2a）：只關選單、焦點回「Aa」，sheet 不收', async () => {
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    open();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(radio('標準'), {key: 'Escape'});
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger());
    expect(screen.getByRole('dialog', {name: 'AI 解讀'})).toBeTruthy();
    // 選單沒開時的 Esc 照舊由 sheet 收（上面「關掉手機 sheet」那條）
  });

  it('跨過兩欄/sheet 斷點 欄重掛：字級偏好不丟（狀態在 TalkProvider）', async () => {
    renderPage(SAVED);
    await screen.findByText('先前的回答內容');
    pick('大');
    setNarrow(false);
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    expect(scale().getAttribute('data-text-size')).toBe('lg');
  });
});
