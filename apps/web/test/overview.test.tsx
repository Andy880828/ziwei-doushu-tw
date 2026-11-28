// P7-W7b 命盤總覽：渲染器（逐段驗證、陌生元件不畫）、事件重播得到七段、單段 failed 只壞那段、
// 匿名不發 run、已有段落不自動跑、自動生成與重生、year 段沒有生成操作、沒有對話面板時追問停用。
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {computeChartResponseSchema, OVERVIEW_SECTIONS, toOverviewOperations} from '@ziwei/contracts';
import type {OverviewOperations, OverviewResponse, OverviewSectionMeta, OverviewSectionSpec} from '@ziwei/contracts';
import {parseOverview, sectionTitle} from '../src/a2ui/overview';
import {ChatScope, TalkProvider, useChat} from '../src/agent/TalkProvider';
import {emptyChat} from '../src/agent/chat-state';
import type {ChatItem} from '../src/agent/chat-state';
import {OverviewPanel} from '../src/overview/OverviewPanel';
import {runOverview} from '../src/overview/run-overview';
import {problemOf, resetAutoRanForTests} from '../src/overview/use-overview';
import {opaqueRedirect} from './gate-redirect';
import {defaultBoardState} from '../src/chart/board-state';
import type {ChartSession} from '../src/chart-session';
import {TID} from '../src/testids';
import {QUOTA_STATUS_TEXT} from '../src/api/account';
import {DATASET_V4_DISPLAY_NAME} from '@ziwei/contracts';
import {CHART, TIME_LAYERS} from './fixture';
import raw from './fixtures/compute-1990-taiwan.json';

const authMock = vi.hoisted(() => ({value: {auth: {kind: 'anonymous'}, refresh: () => {}, quota: {kind: 'unknown'}, refreshQuota: () => {}} as unknown}));
vi.mock('../src/account/auth', () => ({useAuth: () => authMock.value}));

const COMPUTED = computeChartResponseSchema.parse(raw);
if (COMPUTED.kind !== 'chart') throw new Error('fixture 應該是排好的命盤');
const SKELETON = COMPUTED.overview;
const SKELETON_MODEL = parseOverview(SKELETON)!;
const signedIn = {kind: 'signed-in', user: {id: 'u', username: 'tester', role: 'user', aiApproved: true}};

/** 依各段狀態組出總覽操作（facts 取排盤回應的骨架；ready／stale 帶固定白話與一則引文） */
function opsWith(states: Partial<Record<(typeof OVERVIEW_SECTIONS)[number]['id'], 'skeleton' | 'ready' | 'stale' | 'failed'>>): {ops: OverviewOperations; metas: OverviewSectionMeta[]} {
  const specs: OverviewSectionSpec[] = SKELETON_MODEL.sections.map((s) => {
    const state = s.id === 'year' ? 'skeleton' : (states[s.id] ?? 'skeleton');
    const base = {section: s.id, state, facts: s.facts};
    return state === 'ready' || state === 'stale' ? {...base, content: {prose: `${s.id}的白話內容，這是測試用的一段完整文字。`, keywords: ['穩定'], points: ['重點一'], quotes: ['content:1']}} : base;
  });
  const ops = toOverviewOperations({asOf: '2026-11-24', sections: specs});
  const metas = specs.map((s): OverviewSectionMeta => ({section: s.section, state: s.state, ...(s.state === 'stale' ? {staleReasons: ['decadal_changed' as const]} : {}), ...(s.state !== 'skeleton' ? {generatedAt: '2026-11-24T00:00:00.000Z'} : {})}));
  return {ops, metas};
}

const SESSION_BASE = {request: {birth: {} as never, profile: 'taiwan' as never, asOf: '2026-11-24'}, chart: CHART, timeLayers: TIME_LAYERS, nickname: '測試'} as const;
const anonSession: ChartSession = {...SESSION_BASE, saved: null};
const savedSession: ChartSession = {...SESSION_BASE, saved: {id: '11111111-1111-4111-8111-111111111111', name: '測試'}};

const sse = (events: unknown[]): Response =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), {status: 200, headers: {'content-type': 'text/event-stream'}});
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
const snapshot = (ops: OverviewOperations, metas: OverviewSectionMeta[]) => ({type: 'ACTIVITY_SNAPSHOT', messageId: 'overview_x', activityType: 'a2ui-surface', content: {a2ui_operations: ops, sections: metas}, replace: true});

interface Routes {
  get?: () => Response;
  run?: (body: unknown) => Response;
}
function stubApi(r: Routes): {calls: {method: string; url: string; body: unknown}[]} {
  const calls: {method: string; url: string; body: unknown}[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({method, url, body});
    if (url.includes('/overview/run')) return r.run ? r.run(body) : json(500, {});
    if (url.endsWith('/overview')) return r.get ? r.get() : json(500, {});
    if (url.includes('/charts/compute')) return json(200, raw);
    if (url.includes('/sources')) {
      return json(200, {
        topic: 'career',
        asOf: '2026-11-24',
        cards: [{status: 'ok', key: 'content:1', category: 'content', text: '事業穩定', license: 'CC-BY-4.0', nc: 'none', niContent: false, ncFree: false, source: {id: 1, name: '紫微斗数开源解读数据集 v4.0（Ziwei Doushu open interpretation dataset v4.0）', attribution: '', license: 'CC-BY-4.0'}}],
      });
    }
    return json(404, {});
  });
  return {calls};
}

/** withAsk：在總覽外再包一層有 thread 的 ChatScope（等於對話面板可用），onItems 收到那個對話的紀錄 */
function Harness({session, withAsk}: {session: ChartSession; withAsk?: ((items: readonly ChatItem[]) => void) | undefined}) {
  const panel = <OverviewPanel session={session} board={defaultBoardState(CHART)} setBoard={() => {}} palace={null} />;
  return (
    <TalkProvider session={session} board={defaultBoardState(CHART)} setBoard={() => {}}>
      {withAsk ? (
        <ChatScope chartId="c1" threadId="t" initial={emptyChat()} chart={CHART} board={defaultBoardState(CHART)} setBoard={() => {}}>
          <Items onItems={withAsk} />
          {panel}
        </ChatScope>
      ) : (
        panel
      )}
    </TalkProvider>
  );
}
function Items({onItems}: {onItems: (items: readonly ChatItem[]) => void}) {
  onItems(useChat().chat?.state.items ?? []);
  return null;
}

beforeEach(() => {
  resetAutoRanForTests();
  authMock.value = {auth: {kind: 'anonymous'}, refresh: () => {}, quota: {kind: 'unknown'}, refreshQuota: () => {}};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseOverview（逐段驗證）', () => {
  it('骨架有七段，順序依 OVERVIEW_SECTIONS，每段狀態 skeleton', () => {
    expect(SKELETON_MODEL.sections.map((s) => s.id)).toEqual(OVERVIEW_SECTIONS.map((s) => s.id));
    expect(SKELETON_MODEL.rejected).toEqual([]);
  });

  it('陌生元件名只讓那一段不畫，其他段正常，並且有記錄', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const {ops} = opsWith({career: 'ready', wealth: 'ready'});
    const bad = JSON.parse(JSON.stringify(ops)) as OverviewOperations;
    const comp = bad[1].updateComponents.components.find((c) => c.id === 'career_prose')!;
    (comp as {component: string}).component = 'Carousel';
    const m = parseOverview(bad)!;
    expect(m.rejected).toEqual(['career']);
    expect(m.sections.map((s) => s.id)).not.toContain('career');
    expect(m.sections.find((s) => s.id === 'wealth')?.prose).toBe('wealth的白話內容，這是測試用的一段完整文字。');
    expect(m.sections).toHaveLength(6);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('career'), expect.anything());
  });

  it('不是總覽的 catalog、不是兩個操作 → 整份不畫（null）', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bad = JSON.parse(JSON.stringify(SKELETON)) as {createSurface: {catalogId: string}}[];
    bad[0]!.createSurface.catalogId = 'urn:other';
    expect(parseOverview(bad)).toBeNull();
    expect(parseOverview([SKELETON[0]])).toBeNull();
    expect(parseOverview('x')).toBeNull();
  });

  it('單段 failed 只壞那段（其他段的白話照在）', () => {
    const {ops} = opsWith({career: 'failed', wealth: 'ready'});
    const m = parseOverview(ops)!;
    expect(m.sections.find((s) => s.id === 'career')?.state).toBe('failed');
    expect(m.sections.find((s) => s.id === 'wealth')?.state).toBe('ready');
  });
});

describe('runOverview（事件重播）', () => {
  it('每份 ACTIVITY_SNAPSHOT 都送到 onSnapshot，RUN_FINISHED 結束；最後一份有七段', async () => {
    const steps = [opsWith({career: 'ready'}), opsWith({career: 'ready', wealth: 'ready'}), opsWith({career: 'ready', wealth: 'ready', love: 'failed'})];
    stubApi({run: () => sse([{type: 'RUN_STARTED'}, ...steps.map((s) => snapshot(s.ops, s.metas)), {type: 'RUN_FINISHED', outcome: {type: 'success'}}])});
    const seen: unknown[] = [];
    const out = await runOverview('c1', {onSnapshot: (s) => seen.push(s.operations)});
    expect(out).toEqual({kind: 'finished'});
    expect(seen).toHaveLength(3);
    expect(parseOverview(seen[2])!.sections).toHaveLength(7);
  });

  it('閘門轉址是 gate-redirect，problemOf 對到 gate-expired；請求帶 redirect: manual', async () => {
    let seen: RequestInit | undefined;
    const out = await runOverview('c1', {onSnapshot: () => {}, fetchImpl: async (_u, init) => ((seen = init), opaqueRedirect())});
    expect(out).toEqual({kind: 'gate-redirect'});
    expect(seen?.redirect).toBe('manual');
    expect(problemOf(out)).toEqual({kind: 'gate-expired'});
  });

  it('串流在結束事件之前斷了不算成功；RUN_ERROR 帶 code', async () => {
    stubApi({run: () => sse([{type: 'RUN_STARTED'}])});
    expect((await runOverview('c1', {onSnapshot: () => {}})).kind).toBe('network-error');
    stubApi({run: () => sse([{type: 'RUN_ERROR', message: 'x', code: 'llm_rate_limited'}])});
    expect(await runOverview('c1', {onSnapshot: () => {}})).toEqual({kind: 'run-error', code: 'llm_rate_limited'});
  });

  it('開串流前被擋下（403）回 rejected 與 code；快照形狀不符不套用', async () => {
    stubApi({run: () => json(403, {error: {code: 'ai_not_approved'}})});
    expect(await runOverview('c1', {onSnapshot: () => {}})).toEqual({kind: 'rejected', status: 403, code: 'ai_not_approved'});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: unknown[] = [];
    stubApi({run: () => sse([{type: 'ACTIVITY_SNAPSHOT', activityType: 'a2ui-surface', content: {a2ui_operations: [], sections: 'bad'}}, {type: 'RUN_FINISHED'}])});
    const out = await runOverview('c1', {onSnapshot: (s) => seen.push(s)});
    expect(seen).toHaveLength(0);
    expect(out).toEqual({kind: 'run-error', code: 'bad_snapshot'}); // 後到的 RUN_FINISHED 蓋不掉形狀錯誤
  });
});

describe('OverviewPanel', () => {
  it('匿名：有骨架與登入入口，不發 run、也不打帳號的 GET；追問停用', async () => {
    const {calls} = stubApi({});
    render(<Harness session={anonSession} />);
    await waitFor(() => expect(screen.getAllByTestId(TID.overviewSection)).toHaveLength(7));
    expect(screen.queryByTestId(TID.overviewStatus)).toBeNull(); // 登入入口只在欄頂保存列（SaveBar），總覽不再重說
    expect(calls.some((c) => c.url.includes('/overview'))).toBe(false);
    for (const b of screen.getAllByTestId(TID.overviewFollowUp)) expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByTestId(TID.overviewFollowUp)).toHaveLength(14);
  });

  it('已登入、已有段落（autoGenerate false）：照存的顯示，不自動跑', async () => {
    authMock.value = {...(authMock.value as object), auth: signedIn};
    const {ops, metas} = opsWith({career: 'ready'});
    const {calls} = stubApi({get: () => json(200, {chartId: 'c', asOf: '2026-11-24', operations: ops, sections: metas, autoGenerate: false} satisfies OverviewResponse)});
    render(<Harness session={savedSession} />);
    await waitFor(() => expect(screen.getByText('career的白話內容，這是測試用的一段完整文字。')).toBeTruthy());
    await waitFor(() => expect(screen.getAllByTestId(TID.overviewKeyword).length).toBeGreaterThan(0));
    expect(calls.filter((c) => c.url.includes('/overview/run'))).toHaveLength(0);
    // 引文帶來源名稱與授權短標
    await waitFor(() => expect(screen.getAllByTestId(TID.cardLicense).length).toBeGreaterThan(0));
  });

  it('已登入第一次（autoGenerate true）：自動送一次 run、段落逐段變 ready，結束後再 GET 對齊', async () => {
    authMock.value = {...(authMock.value as object), auth: signedIn};
    const skeleton = opsWith({});
    const s1 = opsWith({career: 'ready'});
    const s2 = opsWith({career: 'ready', wealth: 'failed'});
    let getN = 0;
    const {calls} = stubApi({
      get: () => json(200, {chartId: 'c', asOf: '2026-11-24', ...(getN++ === 0 ? {operations: skeleton.ops, sections: skeleton.metas, autoGenerate: true} : {operations: s2.ops, sections: s2.metas, autoGenerate: false})}),
      run: () => sse([{type: 'RUN_STARTED'}, snapshot(s1.ops, s1.metas), snapshot(s2.ops, s2.metas), {type: 'RUN_FINISHED', outcome: {type: 'success'}}]),
    });
    render(<Harness session={savedSession} />);
    await waitFor(() => expect(getN).toBe(2));
    expect(calls.filter((c) => c.url.includes('/overview/run'))).toHaveLength(1);
    expect(calls.find((c) => c.url.includes('/overview/run'))!.body).toEqual({});
    const sections = screen.getAllByTestId(TID.overviewSection);
    expect(sections.find((s) => s.getAttribute('data-section') === 'career')!.getAttribute('data-state')).toBe('ready');
    const wealth = sections.find((s) => s.getAttribute('data-section') === 'wealth')!;
    expect(wealth.getAttribute('data-state')).toBe('failed');
    expect(within(wealth).getByTestId(TID.overviewRetry)).toBeTruthy();
  });

  it('stale 段：照樣顯示白話與原因，按「更新今年」只重生那一段', async () => {
    authMock.value = {...(authMock.value as object), auth: signedIn};
    const {ops, metas} = opsWith({career: 'stale', wealth: 'ready'});
    const fresh = opsWith({career: 'ready', wealth: 'ready'});
    const {calls} = stubApi({
      get: () => json(200, {chartId: 'c', asOf: '2026-11-24', operations: ops, sections: metas, autoGenerate: false}),
      run: () => sse([snapshot(fresh.ops, fresh.metas.map((m) => (m.section === 'career' ? {...m, generatedAt: '2026-11-25T00:00:00.000Z'} : m))), {type: 'RUN_FINISHED'}]),
    });
    render(<Harness session={savedSession} />);
    const btn = await screen.findByTestId(TID.overviewRefresh);
    expect(screen.getByText(/換了大限/)).toBeTruthy();
    fireEvent.click(btn);
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/overview/run'))).toHaveLength(1));
    expect(calls.find((c) => c.url.includes('/overview/run'))!.body).toEqual({sections: ['career']});
  });

  it('year 段只有盤面事實：沒有任何生成相關操作（重試、更新今年），也沒有白話', async () => {
    authMock.value = {...(authMock.value as object), auth: signedIn};
    const {ops, metas} = opsWith({career: 'failed', wealth: 'stale'});
    stubApi({get: () => json(200, {chartId: 'c', asOf: '2026-11-24', operations: ops, sections: metas, autoGenerate: false})});
    render(<Harness session={savedSession} />);
    await waitFor(() => expect(screen.getAllByTestId(TID.overviewSection)).toHaveLength(7));
    fireEvent.click(screen.getByRole('tab', {name: '流年'}));
    const year = screen.getAllByTestId(TID.overviewSection).find((s) => s.getAttribute('data-section') === 'year')!;
    expect(year.getAttribute('data-state')).toBe('skeleton');
    expect(within(year).queryByTestId(TID.overviewRetry)).toBeNull();
    expect(within(year).queryByTestId(TID.overviewRefresh)).toBeNull();
    expect(within(year).queryByTestId(TID.overviewKeyword)).toBeNull();
    expect(within(year).queryByText(/生成|重試|更新/)).toBeNull();
    expect(within(year).getAllByTestId(TID.overviewFact).length).toBeGreaterThan(0);
    expect(within(year).getByRole('heading', {name: sectionTitle('year')})).toBeTruthy();
  });

  it('追問：沒有對話面板時停用；有登記時按下去送出固定的那句話', async () => {
    stubApi({});
    let items: readonly ChatItem[] = [];
    const send = (seen: readonly ChatItem[]) => (items = seen);
    const {unmount} = render(<Harness session={anonSession} />);
    await waitFor(() => expect(screen.getAllByTestId(TID.overviewFollowUp)).toHaveLength(14));
    expect((screen.getAllByTestId(TID.overviewFollowUp)[0] as HTMLButtonElement).disabled).toBe(true);
    unmount();
    render(<Harness session={anonSession} withAsk={send} />);
    await waitFor(() => expect((screen.getAllByTestId(TID.overviewFollowUp)[0] as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getAllByTestId(TID.overviewFollowUp)[0]!);
    // 追問直接送進對話（ChatScope 的 ask → useAgentChat.send）：對話紀錄多出使用者說的那一句
    await waitFor(() => expect(items.filter((i) => i.kind === 'user').map((i) => (i.kind === 'user' ? i.text : ''))).toEqual(['這張盤整體的格局重點是什麼？']));
  });

  it('卸載重掛（視窗跨過窄版門檻時桌機欄與手機抽屜互換）：同一張盤在這個分頁只自動送一次 run', async () => {
    authMock.value = {...(authMock.value as object), auth: signedIn};
    const sk = opsWith({});
    const done = opsWith({career: 'ready'});
    const {calls} = stubApi({
      // 後端還沒寫入任何一列前，GET 都會說 autoGenerate true（重掛時第一輪可能還在跑）
      get: () => json(200, {chartId: 'c', asOf: '2026-11-24', operations: sk.ops, sections: sk.metas, autoGenerate: true}),
      run: () => sse([{type: 'RUN_STARTED'}, snapshot(done.ops, done.metas), {type: 'RUN_FINISHED', outcome: {type: 'success'}}]),
    });
    const first = render(<Harness session={savedSession} />);
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/overview/run'))).toHaveLength(1));
    first.unmount();
    render(<Harness session={savedSession} />);
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/overview') && !c.url.includes('/run')).length).toBeGreaterThanOrEqual(2));
    expect(calls.filter((c) => c.url.includes('/overview/run'))).toHaveLength(1);
  });

  it('額度不能用（run 403）：說明現在該做什麼（找管理員），不是通用錯誤', async () => {
    authMock.value = {...(authMock.value as object), auth: signedIn};
    const sk = opsWith({});
    stubApi({get: () => json(200, {chartId: 'c', asOf: '2026-11-24', operations: sk.ops, sections: sk.metas, autoGenerate: true}), run: () => json(403, {error: {code: 'ai_quota_exhausted'}})});
    render(<Harness session={savedSession} />);
    await waitFor(() => expect(document.querySelector('[data-problem="ask-admin"]')).toBeTruthy());
    expect(screen.getByText(/找管理員/)).toBeTruthy();
  });

  it('額度不能用且查得到額度狀態：用帳號頁同一句（QUOTA_STATUS_TEXT），不另寫一套', async () => {
    authMock.value = {...(authMock.value as object), auth: signedIn, quota: {kind: 'known', quota: {allowed: false, status: 'exhausted', balanceUsd: '0'}}};
    const sk = opsWith({});
    stubApi({get: () => json(200, {chartId: 'c', asOf: '2026-11-24', operations: sk.ops, sections: sk.metas, autoGenerate: true}), run: () => json(403, {error: {code: 'ai_quota_exhausted'}})});
    render(<Harness session={savedSession} />);
    await waitFor(() => expect(document.querySelector('[data-problem="ask-admin"]')).toBeTruthy());
    expect(document.querySelector('[data-problem="ask-admin"]')!.textContent).toContain(QUOTA_STATUS_TEXT.exhausted);
  });
});

describe('段落引文收合（W1-4）', () => {
  async function renderReady(): Promise<{calls: {method: string; url: string; body: unknown}[]; fold: HTMLElement}> {
    authMock.value = {...(authMock.value as object), auth: signedIn};
    const {ops, metas} = opsWith({career: 'ready'});
    const {calls} = stubApi({get: () => json(200, {chartId: 'c', asOf: '2026-11-24', operations: ops, sections: metas, autoGenerate: false} satisfies OverviewResponse)});
    render(<Harness session={savedSession} />);
    await waitFor(() => expect(screen.getAllByTestId(TID.overviewQuoteSources).length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('tab', {name: /事業/u})); // 只有選到的那一格看得到（其餘 hidden）
    return {calls, fold: screen.getByRole('button', {name: /依據 1 則原文/u})};
  }

  it('預設收合；收合那一行有「依據 N 則原文」、來源名稱與授權短標；展開鈕 aria-expanded=false', async () => {
    const {fold} = await renderReady();
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    const line = screen.getByTestId(TID.overviewQuoteSources).textContent ?? '';
    expect(line).toContain(DATASET_V4_DISPLAY_NAME);
    expect(line).toContain('授權 CC BY 4.0');
    expect(line).not.toMatch(/数|Ziwei/);
  });

  it('展開後每則引文仍有來源名稱與授權短標；再按一次收回', async () => {
    const {fold} = await renderReady();
    fireEvent.click(fold);
    await waitFor(() => expect(screen.getAllByTestId(TID.cardQuote)).toHaveLength(1));
    const quote = screen.getByTestId(TID.cardQuote);
    expect(quote.textContent).toContain(DATASET_V4_DISPLAY_NAME);
    expect(within(quote).getByTestId(TID.cardLicense).textContent).toContain('授權 CC BY 4.0');
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('false');
  });

  it('鍵盤：收合鈕是原生 button、不在 tab 順序之外（Enter／空白鍵對原生 button 觸發 click）', async () => {
    const {fold} = await renderReady();
    expect(fold.tagName).toBe('BUTTON');
    expect(fold.hasAttribute('disabled')).toBe(false);
    expect(fold.getAttribute('tabindex')).not.toBe('-1');
  });

  it('unitKey 只有「類別:id」、看不出來源，所以掛上就取、只取一次；展開不再多發請求', async () => {
    const {calls, fold} = await renderReady();
    const n = calls.filter((c) => c.url.includes('/sources')).length;
    expect(n).toBe(1);
    fireEvent.click(fold);
    await waitFor(() => expect(screen.getAllByTestId(TID.cardQuote)).toHaveLength(1));
    expect(calls.filter((c) => c.url.includes('/sources'))).toHaveLength(n);
  });
});
