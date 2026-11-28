// P4-4 對話：事件 → 畫面狀態、取消不算錯誤、反問與續跑、對話紀錄載回、共享狀態合併到命盤。
// run-turn 的測試用真的 @ag-ui/client HttpAgent，只把 fetch 換成假的 SSE 回應。
import {QUOTA_STATUS_TEXT} from '../src/api/account';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {BaseEvent} from '@ag-ui/core';
import {chatReducer, emptyChat, failureFromHttp, failureText, resumeEntries} from '../src/agent/chat-state';
import type {ChatAction, ChatState} from '../src/agent/chat-state';
import {GATE_EXPIRED_TEXT} from '../src/api/client';
import {opaqueRedirect} from './gate-redirect';
import {startTurn} from '../src/agent/run-turn';
import {chatFromConversation, itemsFromTranscript} from '../src/agent/transcript';
import {mergeWire, parseWire, toWire} from '../src/agent/ui-state';
import type {WireState} from '../src/agent/ui-state';
import {describeTool} from '../src/agent/tool-labels';
import {lightMarkdown} from '../src/agent/ChatPanel';
import type {BoardState} from '../src/chart/board-state';

const T = 'thread-1';
const ev = (e: Record<string, unknown>): ChatAction => ({type: 'event', event: e as unknown as BaseEvent});
const run = (actions: ChatAction[], from: ChatState = emptyChat()): ChatState => actions.reduce(chatReducer, from);
const started = (runId = 'r1') => ev({type: 'RUN_STARTED', threadId: T, runId});
const text = (delta: string, messageId = 'm1') => ev({type: 'TEXT_MESSAGE_CONTENT', messageId, delta});
const ASK = {id: 'int_toolu_1', reason: 'ask_user', message: '2015 年有換工作嗎？', responseSchema: {type: 'object', properties: {answer: {type: 'string', enum: ['有', '沒有']}}, required: ['answer']}};

describe('事件 → 對話狀態', () => {
  it('文字串流累加成同一則 AI 回答；思考摘要與指盤紀錄依序排在裡面', () => {
    const s = run([
      {type: 'user-sent', id: 'u1', text: '我的命宮怎麼樣'},
      started(),
      ev({type: 'REASONING_MESSAGE_CONTENT', messageId: 'm1:r0', delta: '先讀盤'}),
      ev({type: 'TOOL_CALL_START', toolCallId: 't1', toolCallName: 'focus_palace'}),
      ev({type: 'TOOL_CALL_ARGS', toolCallId: 't1', delta: '{"palace":'}),
      ev({type: 'TOOL_CALL_ARGS', toolCallId: 't1', delta: '"ming"}'}),
      ev({type: 'TOOL_CALL_RESULT', messageId: 'x', toolCallId: 't1', content: '畫面已聚焦在命宮'}),
      text('命宮'),
      text('坐紫微。'),
      ev({type: 'RUN_FINISHED', threadId: T, runId: 'r1', outcome: {type: 'success'}}),
    ]);
    expect(s.phase).toBe('idle');
    expect(s.failure).toBeNull();
    const a = s.items[1]!;
    expect(a.kind === 'assistant' && a.status).toBe('done');
    expect(a.kind === 'assistant' && a.segments).toEqual([
      {kind: 'thinking', messageId: 'm1:r0', text: '先讀盤'},
      {kind: 'tool', toolCallId: 't1', name: 'focus_palace', args: '{"palace":"ming"}', result: '畫面已聚焦在命宮'},
      {kind: 'text', messageId: 'm1', text: '命宮坐紫微。'},
    ]);
  });

  it('取消：client 合成的 RUN_ERROR code "abort" 不算錯誤；回答留著並標成已取消', () => {
    const s = run([{type: 'user-sent', id: 'u1', text: '講長一點'}, started(), text('這是一段'), {type: 'cancel-requested'}, ev({type: 'RUN_ERROR', message: 'Request aborted', code: 'abort'}), {type: 'run-settled', cancelled: true}]);
    expect(s.failure).toBeNull();
    expect(s.phase).toBe('idle');
    expect(s.items.map((x) => (x.kind === 'assistant' ? x.status : x.kind))).toEqual(['user', 'cancelled']);
  });

  it('還沒收到回應就取消（client 沒送 RUN_ERROR）：run-settled 收尾，同樣不算錯誤', () => {
    const s = run([{type: 'user-sent', id: 'u1', text: '你好'}, {type: 'cancel-requested'}, {type: 'run-settled', cancelled: true}]);
    expect(s.phase).toBe('idle');
    expect(s.failure).toBeNull();
  });

  it('後端的 RUN_ERROR：依 code 分類成固定文案，不顯示後端的 message', () => {
    const s = run([{type: 'user-sent', id: 'u1', text: '你好'}, started(), ev({type: 'RUN_ERROR', message: '閘道的原文 sk-xxx', code: 'llm_unavailable'})]);
    expect(s.failure).toEqual({kind: 'run-error', code: 'llm_unavailable'});
    expect(failureText(s.failure!)).toBe('AI 服務暫時忙碌或連不上，請稍後再試。');
    expect(failureText({kind: 'run-error', code: 'something_new'})).toBe('AI 解讀暫時無法使用，請稍後再試。');
    expect(JSON.stringify(s)).not.toContain('sk-xxx');
  });

  it('HTTP 層被擋下：403 ai_not_approved 是「等管理員開通」（與帳號頁同一句）、503 是稍後再試；那則訊息標成沒有送出', () => {
    expect(failureFromHttp(403, 'ai_not_approved')).toEqual({kind: 'needs-approval'});
    expect(failureFromHttp(403, 'ai_quota_exhausted')).toEqual({kind: 'quota-exhausted'});
    expect(failureFromHttp(403, 'account_disabled')).toEqual({kind: 'ask-admin', code: 'account_disabled'});
    expect(failureFromHttp(503, 'ai_unavailable')).toEqual({kind: 'retry-later', code: 'ai_unavailable'});
    expect(failureFromHttp(null, null)).toEqual({kind: 'retry-later', code: null});
    expect(failureText({kind: 'needs-approval'})).toBe(QUOTA_STATUS_TEXT['not-approved']);
    expect(failureText({kind: 'quota-exhausted'})).toBe(QUOTA_STATUS_TEXT.exhausted);
    const s = run([{type: 'user-sent', id: 'u1', text: '你好'}, {type: 'run-failed', failure: {kind: 'needs-approval'}}]);
    expect(s.items[0]).toMatchObject({kind: 'user', sent: false});
    expect(s.phase).toBe('idle');
  });
});

describe('反問與續跑', () => {
  const interrupted = (): ChatState =>
    run([{type: 'user-sent', id: 'u1', text: '看我的事業'}, started(), text('我先確認一下。'), ev({type: 'RUN_FINISHED', threadId: T, runId: 'r1', outcome: {type: 'interrupt', interrupts: [ASK]}})]);

  it('RUN_FINISHED interrupt：問題與選項變成對話項目，進入等回答；沒答完不能續跑', () => {
    const s = interrupted();
    expect(s.phase).toBe('awaiting-answer');
    expect(s.items.at(-1)).toEqual({kind: 'question', id: ASK.id, question: '2015 年有換工作嗎？', options: ['有', '沒有'], answer: null});
    expect(resumeEntries(s)).toBeNull();
  });

  it('同一個中斷原樣再送一次（沒被回答）：不重複加題目', () => {
    const s = run([{type: 'resume-sent'}, started('r2'), ev({type: 'RUN_FINISHED', threadId: T, runId: 'r2', outcome: {type: 'interrupt', interrupts: [ASK]}})], interrupted());
    expect(s.items.filter((x) => x.kind === 'question')).toHaveLength(1);
    expect(s.phase).toBe('awaiting-answer');
  });

  it('回答後組出 resume（interruptId＋{answer}）；「不回答」是 cancelled', () => {
    const answered = chatReducer(interrupted(), {type: 'answered', interruptId: ASK.id, answer: {status: 'resolved', text: '有'}});
    expect(resumeEntries(answered)).toEqual([{interruptId: ASK.id, status: 'resolved', payload: {answer: '有'}}]);
    const skipped = chatReducer(interrupted(), {type: 'answered', interruptId: ASK.id, answer: {status: 'cancelled'}});
    expect(resumeEntries(skipped)).toEqual([{interruptId: ASK.id, status: 'cancelled'}]);
  });

  it('續跑被擋下（開串流前）：答案退回、回到等回答', () => {
    const answered = chatReducer(interrupted(), {type: 'answered', interruptId: ASK.id, answer: {status: 'resolved', text: '有'}});
    const s = run([{type: 'resume-sent'}, {type: 'run-failed', failure: {kind: 'retry-later', code: 'quota_unavailable'}}], answered);
    expect(s.phase).toBe('awaiting-answer');
    expect(s.items.at(-1)).toMatchObject({kind: 'question', answer: null});
  });

  it('續跑成功：待答清空、回到閒置', () => {
    const answered = chatReducer(interrupted(), {type: 'answered', interruptId: ASK.id, answer: {status: 'resolved', text: '有'}});
    const s = run([{type: 'resume-sent'}, started('r2'), text('了解。', 'm2'), ev({type: 'RUN_FINISHED', threadId: T, runId: 'r2', outcome: {type: 'success'}})], answered);
    expect(s.phase).toBe('idle');
    expect(s.pending).toEqual([]);
  });
});

describe('對話紀錄載回（重新整理後）', () => {
  const messages = [
    {role: 'user', content: [{type: 'text', text: '看我的事業'}, {type: 'text', text: '<ui_state>{"chartId":"c"}</ui_state>'}]},
    {
      role: 'assistant',
      content: [
        {type: 'thinking', thinking: '先讀盤', signature: 'sig'},
        {type: 'text', text: '我先讀盤。'},
        {type: 'tool_use', id: 'toolu_a', name: 'focus_palace', input: {palace: 'guanlu'}},
      ],
    },
    {role: 'user', content: [{type: 'tool_result', tool_use_id: 'toolu_a', content: '畫面已聚焦在官祿宮'}]},
    {role: 'assistant', content: [{type: 'redacted_thinking', data: 'xx'}, {type: 'text', text: '官祿宮有太陽。'}, {type: 'tool_use', id: 'toolu_q', name: 'ask_user', input: {question: '換過工作嗎？', options: ['有', '沒有']}}]},
    {role: 'user', content: [{type: 'tool_result', tool_use_id: 'toolu_q', content: '{"answer":"有"}'}]},
    {role: 'assistant', content: [{type: 'text', text: '了解。'}]},
  ];

  it('略過 ui_state 與只有工具結果的 user 訊息；同一輪的多則 assistant 併成一則；反問畫成題目與答案', () => {
    const items = itemsFromTranscript(messages);
    expect(items.map((x) => x.kind)).toEqual(['user', 'assistant', 'question', 'assistant']);
    expect(items[0]).toMatchObject({kind: 'user', text: '看我的事業'});
    expect(JSON.stringify(items)).not.toContain('ui_state');
    const a = items[1]!;
    expect(a.kind === 'assistant' && a.segments.map((s) => s.kind)).toEqual(['thinking', 'text', 'tool', 'text']);
    expect(a.kind === 'assistant' && a.segments[2]).toMatchObject({kind: 'tool', name: 'focus_palace', result: '畫面已聚焦在官祿宮'});
    expect(items[2]).toMatchObject({kind: 'question', question: '換過工作嗎？', answer: {status: 'resolved', text: '有'}});
  });

  it('還沒回答的反問：不從紀錄畫（沒有 tool_result），改由 pendingInterrupts 畫成可回答的題目', () => {
    const pendingTranscript = [messages[0], {role: 'assistant', content: [{type: 'text', text: '我先確認一下。'}, {type: 'tool_use', id: 'toolu_1', name: 'ask_user', input: {question: '2015 年有換工作嗎？', options: ['有', '沒有']}}]}];
    const s = chatFromConversation(pendingTranscript, [ASK as never]);
    expect(s.phase).toBe('awaiting-answer');
    expect(s.items.filter((x) => x.kind === 'question')).toEqual([{kind: 'question', id: ASK.id, question: '2015 年有換工作嗎？', options: ['有', '沒有'], answer: null}]);
  });
});

describe('共享狀態 ↔ 命盤', () => {
  const board: BoardState = {timeLayer: {layer: 'natal'}, focusPalace: 'ming', sihuaPath: null, sanfang: null, annotations: []};

  it('toWire 補上 chartId；童限送本命（後端沒有童限）', () => {
    const {annotations: _local, ...wireFields} = board; // annotations 是純前端欄位，不進 wire
    expect(toWire(board, 'c1')).toEqual({chartId: 'c1', ...wireFields});
    expect(toWire({...board, timeLayer: {layer: 'childhood', year: 1990}}, 'c1').timeLayer).toEqual({layer: 'natal'});
  });

  it('parseWire 擋下認不得的值', () => {
    expect(parseWire({chartId: 'c', timeLayer: {layer: 'natal'}, focusPalace: 'ming', sihuaPath: null, sanfang: null})).not.toBeNull();
    expect(parseWire({chartId: 'c', timeLayer: {layer: 'natal'}, focusPalace: 'bogus', sihuaPath: null, sanfang: null})).toBeNull();
    expect(parseWire({chartId: 'c', timeLayer: {layer: 'monthly'}, focusPalace: null, sihuaPath: null, sanfang: null})).toBeNull();
    expect(parseWire({chartId: 'c', timeLayer: {layer: 'natal'}, focusPalace: null, sihuaPath: {fromPalace: 'ming', sihua: ['xx']}, sanfang: null})).toBeNull();
  });

  it('mergeWire 只套用後端改了的欄位：AI 聚焦財帛宮；使用者在這一輪自己開的三方四正保留；童限不被代理的本命蓋掉', () => {
    const sent = toWire({...board, timeLayer: {layer: 'childhood', year: 1990}}, 'c1');
    const next: WireState = {...sent, focusPalace: 'caibo'};
    const local: BoardState = {...board, timeLayer: {layer: 'childhood', year: 1990}, sanfang: 'ming'};
    expect(mergeWire(local, sent, next)).toEqual({timeLayer: {layer: 'childhood', year: 1990}, focusPalace: 'caibo', sihuaPath: null, sanfang: 'ming', annotations: []});
    const layered: WireState = {...next, timeLayer: {layer: 'decadal', decadalIndex: 2}};
    expect(mergeWire(local, next, layered).timeLayer).toEqual({layer: 'decadal', decadalIndex: 2});
  });

  it('回答的 Markdown 只處理粗體與標題井號，其餘當純文字（不當 HTML）', () => {
    const parts = lightMarkdown('## 命宮\n**太陽**在酉 <b>x</b>');
    expect(parts[0]).toBe('命宮\n');
    expect(parts[1]).toMatchObject({type: 'strong', props: {children: '太陽'}});
    expect(parts[2]).toBe('在酉 <b>x</b>');
  });

  it('工具說明用盤的宮名', () => {
    expect(describeTool('focus_palace', '{"palace":"caibo"}', 'taiwan')).toBe('聚焦財帛宮');
    expect(describeTool('focus_palace', '{"pal', 'taiwan')).toBe('聚焦某一宮');
    expect(describeTool('unknown_tool', '{}', 'taiwan')).toBe('unknown_tool');
    expect(describeTool('lookup_readings', '{"topic":"career"}', 'taiwan')).toBe('查詢「事業職業」的斷語');
    expect(describeTool('show_summary', '{"topic":"health"}', 'taiwan')).toBe('整理「健康狀況」的小結');
  });
});

// ---- 用真的 HttpAgent 跑一輪 ----

const enc = new TextEncoder();
/** 假的 /agent/run：送出 events；hang 為 true 時不結束，等請求被中止 */
function sseFetch(events: Record<string, unknown>[], opts: {hang?: boolean; bodies?: unknown[]} = {}) {
  return async (_url: string, init: RequestInit): Promise<Response> => {
    opts.bodies?.push(JSON.parse(String(init.body)));
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
        if (!opts.hang) c.close();
        else init.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
      },
    });
    return new Response(body, {status: 200, headers: {'content-type': 'text/event-stream'}});
  };
}

const WIRE: WireState = {chartId: 'c1', timeLayer: {layer: 'natal'}, focusPalace: 'ming', sihuaPath: null, sanfang: null};

function harness() {
  const actions: ChatAction[] = [];
  const states: [WireState, WireState][] = [];
  return {actions, states, deps: {dispatch: (a: ChatAction) => actions.push(a), onWireState: (p: WireState, n: WireState) => states.push([p, n])}};
}

describe('一輪 AG-UI（@ag-ui/client HttpAgent）', () => {
  afterEach(() => vi.restoreAllMocks());

  it('abortRun 之後 client 呼叫 onRunErrorEvent、code 是 abort；畫面狀態沒有錯誤，console 沒有錯誤', async () => {
    const err = vi.spyOn(console, 'error');
    const h = harness();
    const turn = startTurn(
      {threadId: T, state: WIRE, pending: [], message: {id: 'u1', text: '講長一點'}},
      {...h.deps, fetchImpl: sseFetch([{type: 'RUN_STARTED', threadId: T, runId: 'r1'}, {type: 'TEXT_MESSAGE_START', messageId: 'm', role: 'assistant'}, {type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: '這是'}], {hang: true})},
    );
    await vi.waitFor(() => expect(h.actions.some((a) => a.type === 'event' && a.event.type === 'TEXT_MESSAGE_CONTENT')).toBe(true));
    turn.cancel();
    await turn.done;
    const abortEvent = h.actions.find((a) => a.type === 'event' && a.event.type === 'RUN_ERROR');
    expect(abortEvent && abortEvent.type === 'event' && (abortEvent.event as {code?: string}).code).toBe('abort');
    const final = run([{type: 'user-sent', id: 'u1', text: '講長一點'}, ...h.actions]);
    expect(final.failure).toBeNull();
    expect(final.phase).toBe('idle');
    expect(final.items.at(-1)).toMatchObject({kind: 'assistant', status: 'cancelled'});
    expect(err).not.toHaveBeenCalled();
  });

  it('403 ai_not_approved：分類成需要核可；client 不往外丟、不寫 console.error', async () => {
    const err = vi.spyOn(console, 'error');
    const h = harness();
    const fetchImpl = async () => new Response(JSON.stringify({error: {code: 'ai_not_approved', message: '需要核可'}}), {status: 403, headers: {'content-type': 'application/json; charset=utf-8'}});
    await startTurn({threadId: T, state: WIRE, pending: [], message: {id: 'u1', text: '你好'}}, {...h.deps, fetchImpl}).done;
    expect(h.actions).toContainEqual({type: 'run-failed', failure: {kind: 'needs-approval'}});
    expect(err).not.toHaveBeenCalled();
  });

  it('閘門轉址：分類成 gate-expired、文案是 GATE_EXPIRED_TEXT；請求帶 redirect: manual；不寫 console.error', async () => {
    const err = vi.spyOn(console, 'error');
    const h = harness();
    let seen: RequestInit | undefined;
    const fetchImpl = async (_u: string, init: RequestInit) => ((seen = init), opaqueRedirect());
    await startTurn({threadId: T, state: WIRE, pending: [], message: {id: 'u1', text: '你好'}}, {...h.deps, fetchImpl}).done;
    expect(h.actions).toContainEqual({type: 'run-failed', failure: {kind: 'gate-expired'}});
    expect(seen?.redirect).toBe('manual');
    expect(failureText({kind: 'gate-expired'})).toBe(GATE_EXPIRED_TEXT);
    expect(err).not.toHaveBeenCalled();
  });

  it('STATE_SNAPSHOT／STATE_DELTA：每一次都交出（上一份, 新的）讓命盤合併；送出的 state 與 messages 只有這一輪的', async () => {
    const h = harness();
    const bodies: unknown[] = [];
    await startTurn(
      {threadId: T, state: WIRE, pending: [], message: {id: 'u1', text: '我的命宮怎麼樣'}},
      {
        ...h.deps,
        fetchImpl: sseFetch(
          [
            {type: 'RUN_STARTED', threadId: T, runId: 'r1'},
            {type: 'STATE_DELTA', delta: [{op: 'replace', path: '/focusPalace', value: 'caibo'}]},
            {type: 'STATE_DELTA', delta: [{op: 'replace', path: '/sanfang', value: 'caibo'}]},
            {type: 'RUN_FINISHED', threadId: T, runId: 'r1', outcome: {type: 'success'}},
          ],
          {bodies},
        ),
      },
    ).done;
    expect(h.states.map(([p, n]) => [p.focusPalace, n.focusPalace, n.sanfang])).toEqual([
      ['ming', 'caibo', null],
      ['caibo', 'caibo', 'caibo'],
    ]);
    const body = bodies[0] as {state: unknown; messages: unknown[]; threadId: string};
    expect(body.threadId).toBe(T);
    expect(body.state).toEqual(WIRE);
    expect(body.messages).toEqual([{id: 'u1', role: 'user', content: '我的命宮怎麼樣'}]);
  });

  it('續跑：resume 帶在請求裡、messages 是空的；重新整理後的新 agent 也能送（pendingInterrupts 先填好）', async () => {
    const h = harness();
    const bodies: unknown[] = [];
    await startTurn(
      {threadId: T, state: WIRE, pending: [ASK as never], resume: [{interruptId: ASK.id, status: 'resolved', payload: {answer: '有'}}]},
      {...h.deps, fetchImpl: sseFetch([{type: 'RUN_STARTED', threadId: T, runId: 'r2'}, {type: 'RUN_FINISHED', threadId: T, runId: 'r2', outcome: {type: 'success'}}], {bodies})},
    ).done;
    const body = bodies[0] as {resume: unknown; messages: unknown[]};
    expect(body.resume).toEqual([{interruptId: ASK.id, status: 'resolved', payload: {answer: '有'}}]);
    expect(body.messages).toEqual([]);
    expect(h.actions.some((a) => a.type === 'run-failed')).toBe(false);
  });
});
