// 對話畫面的狀態：AG-UI 事件 → 畫面上的對話項目。純函式（reducer），單元測試在 test/chat-state.test.ts。
//
// 規則（AGENTS.md「AG-UI」）：
//   - 取消在 client 端長得像錯誤：abortRun() 之後 client 送出 RUN_ERROR、code 是 "abort"。這裡把它當成「已取消」，
//     不設 failure，畫面不顯示錯誤。取消的回答留在原處並標「已取消」（後端不保存半截的回答，重新整理後就不在了）。
//   - 反問：RUN_FINISHED 的 outcome 是 interrupt 時，問題與選項變成對話項目，等使用者回答後由呼叫端以 resume 續跑。
//   - RUN_ERROR 的 message 是後端的固定文案，這裡不顯示它；依 code 分類成固定文案（FAILURE_TEXT）。
import {EventType} from '@ag-ui/core';
import type {BaseEvent, Interrupt} from '@ag-ui/core';
import type {PalaceId} from '@ziwei/domain';
import {parseSummaryCard} from '../a2ui/summary-card';
import {ASK_ADMIN_TEXT, QUOTA_STATUS_TEXT} from '../api/account';
import {GATE_EXPIRED_TEXT, GATE_REDIRECT_CODE, SESSION_EXPIRED_TEXT} from '../api/client';

export type Segment =
  | {kind: 'text'; messageId: string; text: string}
  | {kind: 'thinking'; messageId: string; text: string}
  | {kind: 'tool'; toolCallId: string; name: string; args: string; result: string | null}
  /**
   * ACTIVITY_SNAPSHOT（A2UI 小結卡）。content 是跨邊界輸入，原樣保存、渲染前才驗（a2ui/summary-card.ts）；
   * messageId 同一個就是同一張卡（重送取代，不重複）。
   */
  | {kind: 'activity'; messageId: string; activityType: string; content: unknown};

export type AssistantStatus = 'streaming' | 'done' | 'cancelled' | 'failed';

export type ChatItem =
  /** sent=false：請求被擋下（沒登入、沒核可…），後端沒有收到這則 */
  | {kind: 'user'; id: string; text: string; sent: boolean}
  | {kind: 'assistant'; id: string; segments: Segment[]; status: AssistantStatus}
  | {kind: 'question'; id: string; question: string; options: string[]; answer: Answer | null};

export type Answer = {status: 'resolved'; text: string} | {status: 'cancelled'};

/**
 * 失敗的分類軸是「使用者現在該做什麼」：
 *   needs-approval   去找管理員核可（排盤照常可用）
 *   quota-exhausted  額度用完，去找管理員加發
 *   ask-admin        其他要找管理員的情況（沒發額度、帳號停用）
 *   sign-in          重新登入
 *   gate-expired     閘門（Cloudflare Access）驗證過期，重新整理頁面
 *   retry-later      稍後再試（503、網路、閘道忙碌、上一輪還沒結束）
 *   run-error        這一輪做到一半失敗（RUN_ERROR），依 code 給固定文案
 *   chart-missing    命盤不在了（被刪除）
 */
export type ChatFailure =
  | {kind: 'needs-approval'}
  | {kind: 'quota-exhausted'}
  | {kind: 'ask-admin'; code: string | null}
  | {kind: 'sign-in'}
  | {kind: 'gate-expired'}
  | {kind: 'retry-later'; code: string | null}
  | {kind: 'run-error'; code: string}
  | {kind: 'chart-missing'};

export type ChatPhase = 'idle' | 'running' | 'cancelling' | 'awaiting-answer';

export interface ChatState {
  items: ChatItem[];
  phase: ChatPhase;
  /** 還沒被回答的反問（續跑時每一個都要在 resume 裡回答） */
  pending: Interrupt[];
  failure: ChatFailure | null;
}

export type ChatAction =
  | {type: 'user-sent'; id: string; text: string}
  | {type: 'answered'; interruptId: string; answer: Answer}
  | {type: 'resume-sent'}
  | {type: 'event'; event: BaseEvent}
  | {type: 'run-failed'; failure: ChatFailure}
  | {type: 'cancel-requested'}
  /** runAgent 結束（不論怎麼結束）。cancelled：使用者按了取消 */
  | {type: 'run-settled'; cancelled: boolean}
  | {type: 'reset'; state: ChatState};

export const emptyChat = (): ChatState => ({items: [], phase: 'idle', pending: [], failure: null});

/** RUN_ERROR 的 code → 固定文案。code 是後端 @ziwei/agent 的分類（loop.ts 的 fail(...)），沒列到的用預設文案。 */
const RUN_ERROR_TEXT: readonly {match: (code: string) => boolean; text: string}[] = [
  {match: (c) => c === 'llm_rate-limited' || c === 'llm_unavailable', text: 'AI 服務暫時忙碌或連不上，請稍後再試。'},
  {match: (c) => c === 'stop_max_tokens', text: '回答太長被截斷了，換個更具體的問法試試。'},
  {match: (c) => c === 'llm_call_limit', text: '這題一次處理不完，可以拆成幾個小問題再問。'},
  {match: (c) => c === 'persist_failed', text: '這段回答沒有存下來，重新整理後會不見，請再問一次。'},
];
const RUN_ERROR_DEFAULT = 'AI 解讀暫時無法使用，請稍後再試。';

export function failureText(f: ChatFailure): string {
  switch (f.kind) {
    case 'needs-approval':
      return QUOTA_STATUS_TEXT['not-approved'];
    case 'quota-exhausted':
      return QUOTA_STATUS_TEXT.exhausted;
    case 'ask-admin':
      return ASK_ADMIN_TEXT;
    case 'sign-in':
      return SESSION_EXPIRED_TEXT;
    case 'gate-expired':
      return GATE_EXPIRED_TEXT;
    case 'retry-later':
      if (f.code === 'run_in_progress') return '上一輪回答還沒結束，請等它結束或先取消。';
      if (f.code === 'knowledge_unavailable') return 'AI 解讀暫停中，請稍後再試；命盤照常可看。';
      return 'AI 解讀暫時無法使用，請稍後再試。';
    case 'run-error':
      return RUN_ERROR_TEXT.find((r) => r.match(f.code))?.text ?? RUN_ERROR_DEFAULT;
    case 'chart-missing':
      return '找不到這張命盤，可能已經被刪除。';
  }
}

/** HTTP 層被擋下（開串流之前）：狀態碼與後端的 error.code → 分類。見 apps/api agent.controller.ts 的擋法順序。 */
export function failureFromHttp(status: number | null, code: string | null): ChatFailure {
  // 閘門轉址由 gateAwareFetch 包成 401＋這個 code；要先於 401 判斷
  if (code === GATE_REDIRECT_CODE) return {kind: 'gate-expired'};
  if (status === 401) return {kind: 'sign-in'};
  if (status === 403) {
    if (code === 'ai_not_approved') return {kind: 'needs-approval'};
    if (code === 'ai_quota_exhausted') return {kind: 'quota-exhausted'};
    return {kind: 'ask-admin', code};
  }
  if (status === 404) return {kind: 'chart-missing'};
  // 503（ai_unavailable、knowledge_unavailable、quota_unavailable）、409 run_in_progress、網路斷線（status null）、其他：稍後再試
  return {kind: 'retry-later', code};
}

/** RUN_ERROR 的 code 是 "abort" 就是使用者取消（client 自己合成的事件），不是錯誤 */
export const isAbortCode = (code: string | undefined): boolean => code === 'abort';

// ---- reducer ----

const lastAssistantIndex = (items: readonly ChatItem[]): number => {
  for (let i = items.length - 1; i >= 0; i--) if (items[i]!.kind === 'assistant') return i;
  return -1;
};

/** 改這一輪正在寫的 assistant 項目（沒有就不動） */
function updateStreaming(state: ChatState, f: (a: Extract<ChatItem, {kind: 'assistant'}>) => Extract<ChatItem, {kind: 'assistant'}>): ChatState {
  const i = lastAssistantIndex(state.items);
  const a = state.items[i];
  if (!a || a.kind !== 'assistant' || a.status !== 'streaming') return state;
  const items = [...state.items];
  items[i] = f(a);
  return {...state, items};
}

const appendTo = (segments: readonly Segment[], kind: 'text' | 'thinking', messageId: string, delta: string): Segment[] => {
  const out = [...segments];
  for (let i = out.length - 1; i >= 0; i--) {
    const s = out[i]!;
    if (s.kind === kind && s.messageId === messageId) {
      out[i] = {...s, text: s.text + delta};
      return out;
    }
  }
  out.push({kind, messageId, text: delta});
  return out;
};

const updateTool = (segments: readonly Segment[], id: string, f: (s: Extract<Segment, {kind: 'tool'}>) => Segment): Segment[] =>
  segments.map((s) => (s.kind === 'tool' && s.toolCallId === id ? f(s) : s));

/** 同一個 messageId 取代，沒有就接在最後（它前面一定是產生它的那個工具呼叫：後端先送 ACTIVITY_SNAPSHOT 才送該工具的 TOOL_CALL_RESULT） */
export const upsertActivity = (segments: readonly Segment[], seg: Extract<Segment, {kind: 'activity'}>): Segment[] =>
  segments.some((s) => s.kind === 'activity' && s.messageId === seg.messageId) ? segments.map((s) => (s.kind === 'activity' && s.messageId === seg.messageId ? seg : s)) : [...segments, seg];

/** 最新一張（驗得過的）小結卡指到的宮位，順序就是盤上的編號；整段對話都沒有卡回 null */
export function latestCardPalaces(items: readonly ChatItem[]): PalaceId[] | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    if (it.kind !== 'assistant') continue;
    for (let j = it.segments.length - 1; j >= 0; j--) {
      const seg = it.segments[j]!;
      if (seg.kind !== 'activity') continue;
      const card = parseSummaryCard(seg.activityType, seg.content);
      if (card) return card.palaces.map((p) => p.palace);
    }
  }
  return null;
}

/** 結束這一輪的 assistant 項目；沒有任何內容又是正常結束的就拿掉（例如一開始就反問） */
function finishStreaming(state: ChatState, status: AssistantStatus): ChatState {
  const i = lastAssistantIndex(state.items);
  const a = state.items[i];
  if (!a || a.kind !== 'assistant' || a.status !== 'streaming') return state;
  const items = [...state.items];
  if (a.segments.length === 0 && status === 'done') items.splice(i, 1);
  else items[i] = {...a, status};
  return {...state, items};
}

/** 從 Interrupt 取出問題與選項（responseSchema.properties.answer.enum；沒有 enum 就是自由回答） */
export function questionOf(i: Interrupt): Extract<ChatItem, {kind: 'question'}> {
  const schema = i.responseSchema as {properties?: {answer?: {enum?: unknown}}} | undefined;
  const e = schema?.properties?.answer?.enum;
  const options = Array.isArray(e) ? e.filter((o): o is string => typeof o === 'string') : [];
  return {kind: 'question', id: i.id, question: i.message ?? '', options, answer: null};
}

function addQuestions(state: ChatState, interrupts: readonly Interrupt[]): ChatState {
  // 沒被回答的中斷，後端會原樣再送一次：同一個 id 不重複加
  const known = new Set(state.items.filter((x) => x.kind === 'question').map((x) => x.id));
  const fresh = interrupts.filter((i) => !known.has(i.id)).map(questionOf);
  return {...state, items: [...state.items, ...fresh], pending: [...interrupts], phase: 'awaiting-answer'};
}

function onEvent(state: ChatState, e: BaseEvent): ChatState {
  const ev = e as BaseEvent & Record<string, unknown>;
  switch (e.type) {
    case EventType.RUN_STARTED:
      // 串流開了＝後端已經收下這一輪（含 resume 的答案）。答案不完整時後端會在 RUN_FINISHED 原樣再送中斷，到時再補回 pending
      return {...state, phase: state.phase === 'cancelling' ? 'cancelling' : 'running', pending: [], failure: null, items: [...state.items, {kind: 'assistant', id: `run:${String(ev.runId)}`, segments: [], status: 'streaming'}]};
    case EventType.TEXT_MESSAGE_CONTENT:
      return updateStreaming(state, (a) => ({...a, segments: appendTo(a.segments, 'text', String(ev.messageId), String(ev.delta))}));
    case EventType.REASONING_MESSAGE_CONTENT:
      return updateStreaming(state, (a) => ({...a, segments: appendTo(a.segments, 'thinking', String(ev.messageId), String(ev.delta))}));
    case EventType.TOOL_CALL_START:
      return updateStreaming(state, (a) => ({...a, segments: [...a.segments, {kind: 'tool', toolCallId: String(ev.toolCallId), name: String(ev.toolCallName), args: '', result: null}]}));
    case EventType.TOOL_CALL_ARGS:
      return updateStreaming(state, (a) => ({...a, segments: updateTool(a.segments, String(ev.toolCallId), (s) => ({...s, args: s.args + String(ev.delta)}))}));
    case EventType.TOOL_CALL_RESULT:
      return updateStreaming(state, (a) => ({...a, segments: updateTool(a.segments, String(ev.toolCallId), (s) => ({...s, result: String(ev.content)}))}));
    case EventType.ACTIVITY_SNAPSHOT:
      return updateStreaming(state, (a) => ({...a, segments: upsertActivity(a.segments, {kind: 'activity', messageId: String(ev.messageId), activityType: String(ev.activityType), content: ev.content})}));
    case EventType.RUN_FINISHED: {
      const outcome = ev.outcome as {type?: string; interrupts?: Interrupt[]} | undefined;
      const done = finishStreaming(state, 'done');
      if (outcome?.type === 'interrupt' && Array.isArray(outcome.interrupts) && outcome.interrupts.length > 0) return addQuestions(done, outcome.interrupts);
      return {...done, phase: 'idle', pending: []};
    }
    case EventType.RUN_ERROR: {
      if (isAbortCode(ev.code as string | undefined)) return {...finishStreaming(state, 'cancelled'), phase: state.pending.length > 0 ? 'awaiting-answer' : 'idle'};
      const failed = finishStreaming(state, 'failed');
      return {...failed, phase: state.pending.length > 0 ? 'awaiting-answer' : 'idle', failure: {kind: 'run-error', code: typeof ev.code === 'string' ? ev.code : 'unknown'}};
    }
    default:
      return state; // STATE_* 由呼叫端套到命盤（agent/ui-state.ts），*_START／*_END 不影響畫面
  }
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'reset':
      return action.state;
    case 'user-sent':
      return {...state, phase: 'running', failure: null, items: [...state.items, {kind: 'user', id: action.id, text: action.text, sent: true}]};
    case 'answered':
      return {...state, items: state.items.map((x) => (x.kind === 'question' && x.id === action.interruptId ? {...x, answer: action.answer} : x))};
    case 'resume-sent':
      return {...state, phase: 'running', failure: null};
    case 'event':
      return onEvent(state, action.event);
    case 'cancel-requested':
      return state.phase === 'running' ? {...state, phase: 'cancelling'} : state;
    case 'run-failed': {
      // 開串流前就被擋下：這一輪送出的 user 訊息後端沒有收到；反問的答案也沒送到，退回待答
      const pendingIds = new Set(state.pending.map((p) => p.id));
      const items = state.items.map((x, i): ChatItem => {
        if (x.kind === 'question' && pendingIds.has(x.id)) return {...x, answer: null};
        if (x.kind === 'user' && i === state.items.length - 1) return {...x, sent: false};
        return x;
      });
      return {...finishStreaming({...state, items}, 'failed'), phase: state.pending.length > 0 ? 'awaiting-answer' : 'idle', failure: action.failure};
    }
    case 'run-settled': {
      // 取消得早（還沒收到回應就中止）時 client 不一定送 RUN_ERROR abort：在這裡收尾，同樣不算錯誤
      if (state.phase !== 'running' && state.phase !== 'cancelling') return state;
      const closed = finishStreaming(state, action.cancelled ? 'cancelled' : 'done');
      return {...closed, phase: state.pending.length > 0 ? 'awaiting-answer' : 'idle'};
    }
  }
}

/** 所有待答反問都有答案了：可以續跑。回傳 resume 內容；還有沒答的回 null。 */
export function resumeEntries(state: ChatState): {interruptId: string; status: 'resolved' | 'cancelled'; payload?: {answer: string}}[] | null {
  const answers = new Map(state.items.flatMap((x) => (x.kind === 'question' && x.answer ? [[x.id, x.answer] as const] : [])));
  if (state.pending.length === 0 || !state.pending.every((p) => answers.has(p.id))) return null;
  return state.pending.map((p) => {
    const a = answers.get(p.id)!;
    return a.status === 'resolved' ? {interruptId: p.id, status: 'resolved', payload: {answer: a.text}} : {interruptId: p.id, status: 'cancelled'};
  });
}
