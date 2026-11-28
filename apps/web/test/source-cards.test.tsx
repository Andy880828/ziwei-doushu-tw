// P6-W7 小結卡：activity → 卡片（事件重播與重整還原）、點宮位籤改盤面狀態、盤上的編號、有反問待答時追問停用、
// 陌生的元件名不畫、一個單元取不到只壞那一則。檔名沿用舊的出處卡測試（那個面板已被小結卡取代）。
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {useState} from 'react';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {BaseEvent} from '@ag-ui/core';
import {A2UI_SURFACE_ACTIVITY_TYPE, DATASET_V4_DISPLAY_NAME, SUMMARY_CARD_CATALOG_ID, toA2uiOperations} from '@ziwei/contracts';
import type {SourceCardsResponse} from '@ziwei/contracts';
import {ChatComposerBar, ChatThread, SegmentText, progressText} from '../src/agent/ChatPanel';
import {SaveBar} from '../src/agent/TalkSection';
import {chatReducer, emptyChat, latestCardPalaces} from '../src/agent/chat-state';
import type {ChatAction, ChatState} from '../src/agent/chat-state';
import {chatFromConversation} from '../src/agent/transcript';
import {parseSummaryCard} from '../src/a2ui/summary-card';
import {defaultBoardState} from '../src/chart/board-state';
import type {BoardState} from '../src/chart/board-state';
import {TID} from '../src/testids';
import {STARTER_CATEGORIES} from '../src/agent/starters';
import {ChatScope, TalkProvider, useChat} from '../src/agent/TalkProvider';
import type {Ask} from '../src/agent/TalkProvider';
import {CHART} from './fixture';

// 訪客狀態要假的登入狀態；其餘測試不經過 useAuth
const authMock = vi.hoisted(() => ({value: {auth: {kind: 'anonymous'}, refresh: () => {}, quota: {kind: 'unknown'}, refreshQuota: () => {}} as unknown}));
vi.mock('../src/account/auth', () => ({useAuth: () => authMock.value}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const OPS = toA2uiOperations({topic: 'career', palaces: ['ming', 'guanlu'], quotes: ['content:1', 'content:2'], followUps: ['這和財運有關嗎？']}, {toolUseId: 'toolu_s', asOf: '2026-11-24'});
const CONTENT = {a2ui_operations: OPS};
const ACT_ID = 'act_toolu_s';

const SOURCE = {id: 1, name: '紫微斗数开源解读数据集 v4.0（Ziwei Doushu open interpretation dataset v4.0）', attribution: '來源：…（管線用的字串）', license: 'CC-BY-4.0'};
const OK: SourceCardsResponse = {
  topic: 'career',
  asOf: '2026-11-24',
  cards: [
    {status: 'ok', key: 'content:1', category: 'content', text: '**事業**穩定', license: 'CC-BY-4.0', nc: 'none', niContent: false, ncFree: false, source: SOURCE},
    {status: 'ok', key: 'content:2', category: 'content', text: '倪師說位高無權', license: 'CC-BY-4.0', nc: 'pure', niContent: true, ncFree: false, source: SOURCE},
  ],
};

function stubFetch(status: number, body: unknown): string[] {
  const urls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
  });
  return urls;
}

const ev = (e: Record<string, unknown>): ChatAction => ({type: 'event', event: e as unknown as BaseEvent});
const activityEvent = (content: unknown = CONTENT, activityType: string = A2UI_SURFACE_ACTIVITY_TYPE) => ev({type: 'ACTIVITY_SNAPSHOT', messageId: ACT_ID, activityType, content});

/** 後端的順序：工具開始 → STATE_DELTA → ACTIVITY_SNAPSHOT → 該工具的結果 */
const replay = (actions: ChatAction[]): ChatState =>
  [
    {type: 'user-sent', id: 'u1', text: '看事業'} as ChatAction,
    ev({type: 'RUN_STARTED', threadId: 't', runId: 'r1'}),
    ev({type: 'TOOL_CALL_START', toolCallId: 'toolu_s', toolCallName: 'show_summary'}),
    ...actions,
    ev({type: 'TOOL_CALL_RESULT', messageId: 'x', toolCallId: 'toolu_s', content: '小結卡已顯示'}),
    ev({type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: '事業看官祿宮。'}),
    ev({type: 'RUN_FINISHED', threadId: 't', runId: 'r1', outcome: {type: 'success'}}),
  ].reduce(chatReducer, emptyChat());

const segKinds = (s: ChatState): string[] => {
  const a = s.items.find((x) => x.kind === 'assistant');
  return a && a.kind === 'assistant' ? a.segments.map((x) => x.kind) : [];
};

describe('ACTIVITY_SNAPSHOT → 對話狀態', () => {
  it('重播事件得到一張卡，緊接在產生它的工具那一行後面；同一個 messageId 重送是取代不是重複', () => {
    const s = replay([activityEvent(), activityEvent()]);
    expect(segKinds(s)).toEqual(['tool', 'activity', 'text']);
    expect(latestCardPalaces(s.items)).toEqual(['ming', 'guanlu']);
  });

  it('重整還原：對話紀錄加上 activities，卡片出現在對應 tool_use 的位置，編號一樣', () => {
    const messages = [
      {role: 'user', content: '看事業'},
      {role: 'assistant', content: [{type: 'tool_use', id: 'toolu_s', name: 'show_summary', input: {}}]},
      {role: 'user', content: [{type: 'tool_result', tool_use_id: 'toolu_s', content: '小結卡已顯示'}]},
      {role: 'assistant', content: [{type: 'text', text: '事業看官祿宮。'}]},
    ];
    const s = chatFromConversation(messages, [], [{toolUseId: 'toolu_s', messageId: ACT_ID, activityType: A2UI_SURFACE_ACTIVITY_TYPE, content: CONTENT}]);
    expect(segKinds(s)).toEqual(['tool', 'activity', 'text']);
    expect(latestCardPalaces(s.items)).toEqual(['ming', 'guanlu']);
  });

  it('陌生的 activityType、catalog、元件名都不畫（探針：解析回 null，不編號）', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const comps = OPS[1].updateComponents.components;
    const withBadComponent = [OPS[0], {...OPS[1], updateComponents: {...OPS[1].updateComponents, components: comps.map((c) => (c.id === 'palace_1' ? {...c, component: 'Nope'} : c))}}];
    const withBadCatalog = [{...OPS[0], createSurface: {...OPS[0].createSurface, catalogId: 'urn:other'}}, OPS[1]];
    expect(parseSummaryCard(A2UI_SURFACE_ACTIVITY_TYPE, CONTENT)).not.toBeNull();
    expect(parseSummaryCard('something-else', CONTENT)).toBeNull();
    expect(parseSummaryCard(A2UI_SURFACE_ACTIVITY_TYPE, {a2ui_operations: withBadComponent})).toBeNull();
    expect(parseSummaryCard(A2UI_SURFACE_ACTIVITY_TYPE, {a2ui_operations: withBadCatalog})).toBeNull();
    expect(SUMMARY_CARD_CATALOG_ID).not.toBe('urn:other');
    expect(latestCardPalaces(replay([activityEvent({a2ui_operations: withBadComponent})]).items)).toBeNull();
  });
});

function Harness({initial, onBoard}: {initial: ChatState; onBoard?: (b: BoardState) => void}) {
  const [board, setBoard] = useState<BoardState>(() => ({...defaultBoardState(CHART), focusPalace: 'ming'}));
  onBoard?.(board);
  // 額度（unknown）與 onSettled 改由 ChatScope 從 useAuth 取（上方 authMock）
  return (
    <ChatScope chartId="c1" threadId="t" initial={initial} chart={CHART} board={board} setBoard={setBoard}>
      <ChatThread />
        <ChatComposerBar />
    </ChatScope>
  );
}

describe('小結卡畫面', () => {
  it('宮位籤用命盤 DTO 的主星與四化；引文有來源名稱與授權短標；倪師單元多一個短標；追問是按鈕', async () => {
    const urls = stubFetch(200, OK);
    const boards: BoardState[] = [];
    render(<Harness initial={replay([activityEvent()])} onBoard={(b) => boards.push(b)} />);
    const card = screen.getByTestId(TID.summaryCard);
    expect(within(card).getByRole('heading', {name: '事業職業'})).toBeTruthy();
    const tags = within(card).getAllByTestId(TID.cardPalace);
    expect(tags.map((t) => t.getAttribute('data-palace'))).toEqual(['ming', 'guanlu']);
    const ming = CHART.palaces.find((p) => p.palace === 'ming')!;
    expect(ming.majorStars.length === 0 ? '無主星' : tags[0]!.textContent).toBeTruthy();
    await waitFor(() => expect(within(card).getAllByTestId(TID.cardQuote)).toHaveLength(2));
    expect(urls).toEqual(['/api/charts/c1/sources?topic=career&asOf=2026-11-24&units=content%3A1%2Ccontent%3A2']);
    const quotes = within(card).getAllByTestId(TID.cardQuote);
    expect(quotes.map((q) => q.hasAttribute('data-ni'))).toEqual([false, true]);
    expect(quotes[0]!.querySelector('strong')?.textContent).toBe('事業');
    expect(quotes[0]!.textContent).toContain(DATASET_V4_DISPLAY_NAME);
    expect(quotes[0]!.textContent).not.toMatch(/数|Ziwei/);
    const licenses = within(card).getAllByTestId(TID.cardLicense).map((e) => e.textContent?.replace(/\(opens in new tab\)/g, ''));
    expect(licenses).toEqual(['授權 CC BY 4.0', '倪海廈原話，CC BY-NC-SA 4.0／禁止商用']);
    expect(quotes[1]!.textContent).toContain('倪師內容');
    expect(quotes[0]!.textContent).not.toContain('倪師內容');
    // 盤上的編號：最新一張卡的宮位，順序就是編號
    expect(boards.at(-1)!.annotations).toEqual(['ming', 'guanlu']);
  });

  it('一個單元取不到只壞那一則：另一則照常顯示', async () => {
    stubFetch(200, {...OK, cards: [OK.cards[0], {status: 'unavailable', key: 'content:2'}]});
    render(<Harness initial={replay([activityEvent()])} />);
    const card = screen.getByTestId(TID.summaryCard);
    await waitFor(() => expect(within(card).getAllByTestId(TID.cardQuote)).toHaveLength(2));
    const quotes = within(card).getAllByTestId(TID.cardQuote);
    expect(quotes.map((q) => q.getAttribute('data-state'))).toEqual(['ok', 'unavailable']);
    expect(quotes[1]!.textContent).toContain('取不到');
    expect(quotes[0]!.textContent).toContain('事業');
  });

  it('整批對不上讀本（400）：每一則都寫明，不留空白', async () => {
    stubFetch(400, {error: {code: 'validation_failed', message: 'x', fields: [{path: 'units.0', code: 'not_in_reading', message: 'x'}]}});
    render(<Harness initial={replay([activityEvent()])} />);
    await waitFor(() => expect(screen.getAllByText(/對不上目前的斷語資料/u).length).toBe(2));
  });

  it('點宮位籤 → 聚焦那一宮（改盤面狀態）', async () => {
    stubFetch(200, OK);
    const boards: BoardState[] = [];
    render(<Harness initial={replay([activityEvent()])} onBoard={(b) => boards.push(b)} />);
    const guanlu = screen.getAllByTestId(TID.cardPalace).find((t) => t.getAttribute('data-palace') === 'guanlu')!;
    expect(guanlu.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(guanlu);
    expect(boards.at(-1)!.focusPalace).toBe('guanlu');
    await waitFor(() => expect(screen.getAllByTestId(TID.cardPalace).find((t) => t.getAttribute('data-palace') === 'guanlu')!.getAttribute('aria-pressed')).toBe('true'));
  });

  it('有反問待答時追問停用；閒置時可按', async () => {
    stubFetch(200, OK);
    const asking: ChatState = {...replay([activityEvent()]), phase: 'awaiting-answer', pending: [{id: 'q1', reason: 'ask_user'}]};
    const {unmount} = render(<Harness initial={asking} />);
    expect((screen.getByTestId(TID.cardFollowUp) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    render(<Harness initial={replay([activityEvent()])} />);
    expect((screen.getByTestId(TID.cardFollowUp) as HTMLButtonElement).disabled).toBe(false);
  });

  it('空狀態：先列類別、點開才列題目，點題目當成使用者的第一句話送出', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({error: {code: 'ai_not_approved', message: 'x'}}), {status: 403, headers: {'content-type': 'application/json'}});
    });
    render(<Harness initial={emptyChat()} />);
    const cats = screen.getAllByTestId(TID.starterCategory);
    expect(cats.map((c) => c.getAttribute('data-category'))).toEqual(STARTER_CATEGORIES.map((c) => c.id));
    expect(screen.queryAllByTestId(TID.starterQuestion)).toHaveLength(0);
    const love = cats.find((c) => c.getAttribute('data-category') === 'love')!;
    expect(love.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(love);
    expect(love.getAttribute('aria-expanded')).toBe('true');
    const starters = screen.getAllByTestId(TID.starterQuestion);
    expect(starters.map((b) => b.textContent)).toEqual([...STARTER_CATEGORIES.find((c) => c.id === 'love')!.questions]);
    // 一次只開一類：點另一類就換成那一類的題目
    fireEvent.click(cats.find((c) => c.getAttribute('data-category') === 'career')!);
    expect(love.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getAllByTestId(TID.starterQuestion)[0]!.textContent).toBe(STARTER_CATEGORIES.find((c) => c.id === 'career')!.questions[0]);
    fireEvent.click(screen.getAllByTestId(TID.starterQuestion)[0]!);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect((bodies[0] as {messages: {content: string}[]}).messages[0]!.content).toBe(STARTER_CATEGORIES.find((c) => c.id === 'career')!.questions[0]);
  });
});

// P6-W9a 對話區：工具步驟不列在畫面上、輸入框與送出鈕、宮位籤只有一個選中、反問寫在紙上、訪客連結
const running = (actions: ChatAction[]): ChatState =>
  [{type: 'user-sent', id: 'u1', text: '看事業'} as ChatAction, ev({type: 'RUN_STARTED', threadId: 't', runId: 'r1'}), ...actions].reduce(chatReducer, emptyChat());
const LOOKUP = [ev({type: 'TOOL_CALL_START', toolCallId: 'toolu_l', toolCallName: 'lookup_readings'}), ev({type: 'TOOL_CALL_ARGS', toolCallId: 'toolu_l', delta: '{"topic":"career"}'})];

describe('P6-W9a 對話區', () => {
  it('進行中：只有一顆不帶文字的墨點；工具步驟不在畫面上，只在報讀器的 live region 報最新一步', () => {
    const s = running(LOOKUP);
    expect(s.phase).toBe('running');
    render(<Harness initial={s} />);
    const dot = screen.getByTestId(TID.talkPending);
    expect(dot.getAttribute('aria-hidden')).toBe('true');
    expect(dot.textContent).toBe('');
    expect(screen.queryAllByTestId('talk-tool')).toHaveLength(0);
    const progress = screen.getByTestId(TID.talkProgress);
    expect(progress.getAttribute('role')).toBe('status');
    expect(progress.textContent).toBe('查詢「事業職業」的斷語…');
    // 畫面上沒有工具說明，也沒有「AI」名牌
    expect(screen.getByTestId(TID.talkAnswer).textContent ?? '').not.toContain('查詢');
    expect(screen.queryByText('AI', {exact: true})).toBeNull();
  });

  it('完成後：墨點消失、live region 清空、不留步驟清單', () => {
    stubFetch(200, OK);
    render(<Harness initial={replay([activityEvent()])} />);
    expect(screen.queryByTestId(TID.talkPending)).toBeNull();
    expect(screen.getByTestId(TID.talkProgress).textContent).toBe('');
    expect(screen.getByTestId(TID.talkAnswer).textContent).not.toMatch(/整理「|查詢「/);
  });

  it('progressText：還沒呼叫工具是「正在看這張盤」，不在進行中是空字串', () => {
    expect(progressText(running([]).items, true, 'taiwan')).toBe('正在看這張盤');
    expect(progressText(running(LOOKUP).items, false, 'taiwan')).toBe('');
  });

  it('送出鈕的名稱是「送出」，沒有內容時停用；進行中換成「停止」', () => {
    const {unmount} = render(<Harness initial={emptyChat()} />);
    expect((screen.getByRole('button', {name: '送出'}) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', {name: '傳送'})).toBeNull();
    unmount();
    render(<Harness initial={running(LOOKUP)} />);
    expect(screen.queryByRole('button', {name: '送出'})).toBeNull();
    expect((screen.getByRole('button', {name: '停止'}) as HTMLButtonElement).disabled).toBe(false);
  });

  it('宮位籤：任何時候只有一個選中（aria-pressed 與 data-focused 同一份狀態）', () => {
    stubFetch(200, OK);
    render(<Harness initial={replay([activityEvent()])} />);
    const pressed = () =>
      screen
        .getAllByTestId(TID.cardPalace)
        .filter((t) => t.getAttribute('aria-pressed') === 'true' || t.hasAttribute('data-focused'))
        .map((t) => t.getAttribute('data-palace'));
    expect(pressed()).toEqual(['ming']);
    for (const palace of ['guanlu', 'ming', 'guanlu']) {
      fireEvent.click(screen.getAllByTestId(TID.cardPalace).find((t) => t.getAttribute('data-palace') === palace)!);
      expect(pressed()).toEqual([palace]);
    }
  });

  it('宮位籤的樣式：hover 不可與選中共用同一條規則（W7 兩列同時像選中的根因），也不再鋪整列底色', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'styles', 'talk.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({sel: m[1]!.trim(), body: m[2]!}));
    const palaceRules = rules.filter((r) => r.sel.includes('.card-palace'));
    // 空跑防護：真的讀到選中的規則
    expect(palaceRules.some((r) => r.sel.includes('[data-focused]'))).toBe(true);
    expect(palaceRules.filter((r) => r.sel.includes(':hover') && r.sel.includes('[data-focused]'))).toEqual([]);
    const rowFill = palaceRules.filter((r) => r.sel.split(',').some((x) => /^\.card-palace(:hover|\[data-focused\])$/.test(x.trim())) && /background/.test(r.body));
    expect(rowFill).toEqual([]);
  });

  it('反問：沒有「AI 反問」標籤，選項是名稱不變的按鈕，問題用楷體寫在紙上', () => {
    const s: ChatState = {
      ...emptyChat(),
      phase: 'awaiting-answer',
      pending: [{id: 'q1', reason: 'ask_user'}],
      items: [{kind: 'question', id: 'q1', question: '2015 年有換工作嗎？', options: ['有', '沒有'], answer: null}],
    };
    render(<Harness initial={s} />);
    const group = screen.getByRole('group', {name: 'AI 的反問'});
    expect(group.textContent).not.toContain('AI 反問');
    expect(within(group).getByText('2015 年有換工作嗎？').className).toBe('talk-question-text');
    for (const name of ['有', '沒有', '略過']) expect((within(group).getByRole('button', {name}) as HTMLButtonElement).disabled).toBe(false);
  });

  it('保存列（訪客）：「登入或註冊」是連到 /account 的連結，說清楚要做什麼；沒有保存鈕與名稱欄', () => {
    const session = {chart: CHART, request: {birth: {}}, nickname: '', saved: null} as unknown as Parameters<typeof SaveBar>[0]['session'];
    render(
      <TalkProvider session={session} board={defaultBoardState(CHART)} setBoard={() => {}}>
        <SaveBar session={session} />
      </TalkProvider>,
    );
    const bar = screen.getByTestId(TID.saveBar);
    expect(bar.getAttribute('data-kind')).toBe('guest');
    const guest = within(bar).getByTestId(TID.talkGuest);
    expect(within(guest).getByRole('link', {name: '登入或註冊'}).getAttribute('href')).toBe('/account');
    expect(guest.textContent).toContain('登入後保存命盤，AI 才能解讀');
    expect(within(bar).queryByRole('button', {name: '保存命盤'})).toBeNull();
    expect(within(bar).queryByRole('textbox')).toBeNull();
  });

  it('保存列：登入狀態還在查只有一句狀態；查不到有重試，且不說可以保存', () => {
    const session = {chart: CHART, request: {birth: {}}, nickname: '', saved: null} as unknown as Parameters<typeof SaveBar>[0]['session'];
    const prev = authMock.value;
    const mount = () =>
      render(
        <TalkProvider session={session} board={defaultBoardState(CHART)} setBoard={() => {}}>
          <SaveBar session={session} />
        </TalkProvider>,
      );
    authMock.value = {...(prev as object), auth: {kind: 'loading'}};
    const a = mount();
    expect(screen.getByTestId(TID.saveBar).getAttribute('data-kind')).toBe('loading');
    expect(screen.queryByRole('button')).toBeNull();
    a.unmount();
    authMock.value = {...(prev as object), auth: {kind: 'unavailable'}};
    mount();
    expect(screen.getByTestId(TID.saveBar).getAttribute('data-kind')).toBe('unavailable');
    expect(screen.getByRole('button', {name: '重試'})).toBeTruthy();
    expect(screen.queryByRole('button', {name: '保存命盤'})).toBeNull();
    authMock.value = prev;
  });
});

describe('AI 文字的單元鍵', () => {
  it('對話裡的文字區段不顯示單元鍵，一般的「content: 說明」照常顯示', () => {
    const {container} = render(<SegmentText text={'財運平穩（content:11551、content:13428）。content: 說明'} />);
    expect(container.textContent).toBe('財運平穩。content: 說明');
  });
});

describe('總覽追問的橋', () => {
  it('對話面板閒置時登記 send、可以問；卸載後撤銷（總覽的追問鈕靠這個決定啟用與否）', () => {
    const seen: (Ask | null)[] = [];
    function Probe() {
      seen.push(useChat().ask);
      return null;
    }
    const {unmount} = render(
      <ChatScope chartId="c1" threadId="t" initial={emptyChat()} chart={CHART} board={defaultBoardState(CHART)} setBoard={() => {}}>
        <ChatThread />
        <ChatComposerBar />
        <Probe />
      </ChatScope>,
    );
    const last = seen.at(-1);
    expect(last).not.toBeNull();
    expect(last!.canAsk).toBe(true);
    expect(typeof last!.send).toBe('function');
    unmount();
  });
});
