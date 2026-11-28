// 打一輪 POST /agent/run（AG-UI，SSE）。用官方 @ag-ui/client 的 HttpAgent；不碰 React，單元測試直接餵假的 fetch。
//
// 每一輪開一個新的 HttpAgent：
//   - messages 只放這一輪新的 user 訊息（或續跑時是空的）。對話紀錄以後端為準，後端只取新的 user 訊息、以 id 去重；
//     不送整段歷史，也就不會撞到後端的 body 上限。
//   - state 是畫面現在的狀態（使用者在兩輪之間自己點的宮位，下一輪帶給後端）。
//   - pendingInterrupts 先填好：官方 client 會擋下「有待答反問卻沒帶 resume」的請求（重新整理後的新 agent 也一樣擋得住）。
//
// HTTP 層被擋下（403 未核可、503…）時 client 會呼叫 onRunFailed；回傳 stopPropagation 讓它不往外丟、也不寫 console.error，
// 由這裡依狀態碼與 error.code 分類（chat-state.ts 的 failureFromHttp）。
//
// @ag-ui/client（連同 rxjs、protobuf 編碼器）約占 gzip 70 KB，只有真的要問 AI 時才載入（動態 import，另成一個 chunk）。
import type {AgentSubscriber, HttpAgent, HttpAgentFetchFn} from '@ag-ui/client';
import type {Interrupt, Message} from '@ag-ui/core';
import {API_BASE, errorCodeOf, gateAwareFetch} from '../api/client';
import {failureFromHttp} from './chat-state';
import type {ChatAction} from './chat-state';
import {parseWire} from './ui-state';
import type {WireState} from './ui-state';

export const AGENT_RUN_PATH = '/agent/run';

export interface TurnInput {
  threadId: string;
  /** 這一輪開始時畫面的狀態 */
  state: WireState;
  pending: readonly Interrupt[];
  /** 新的 user 訊息；續跑時不給 */
  message?: {id: string; text: string};
  resume?: {interruptId: string; status: 'resolved' | 'cancelled'; payload?: unknown}[];
}

export interface TurnDeps {
  dispatch: (a: ChatAction) => void;
  /** 後端改了共享狀態：prev 是上一份後端狀態（一開始是送出去的那份），next 是新的。合併規則在 ui-state.ts 的 mergeWire */
  onWireState: (prev: WireState, next: WireState) => void;
  fetchImpl?: HttpAgentFetchFn;
}

export interface Turn {
  done: Promise<void>;
  cancel: () => void;
}

export function startTurn(input: TurnInput, deps: TurnDeps): Turn {
  let cancelled = false;
  let agent: HttpAgent | null = null;
  let prev = input.state;
  const subscriber: AgentSubscriber = {
    onEvent: ({event}) => {
      deps.dispatch({type: 'event', event});
    },
    onStateChanged: ({state}) => {
      const next = parseWire(state);
      if (!next) {
        // 後端送了認不得的狀態：不套到命盤上。這是前後端版本不一致，要讓開發者看得到
        console.error('AG-UI 共享狀態的形狀不符合 apps/api 的 UiState，沒有套用到命盤');
        return;
      }
      deps.onWireState(prev, next);
      prev = next;
    },
    onRunFailed: ({error}) => {
      if (!cancelled) {
        const e = error as Error & {status?: unknown; payload?: unknown};
        deps.dispatch({type: 'run-failed', failure: failureFromHttp(typeof e.status === 'number' ? e.status : null, errorCodeOf(e.payload))});
      }
      // 型別上 onRunFailed 不收 stopPropagation，但 client 1.0.5 的 onError 會讀它（不往外丟、不寫 console.error）
      return {stopPropagation: true} as unknown as void;
    },
  };

  const go = async (): Promise<void> => {
    let mod: typeof import('@ag-ui/client');
    try {
      mod = await import('@ag-ui/client');
    } catch {
      // chunk 載不下來（部署換版或斷線）：跟連不上伺服器一樣，稍後再試
      if (!cancelled) deps.dispatch({type: 'run-failed', failure: {kind: 'retry-later', code: 'client_load_failed'}});
      return;
    }
    if (cancelled) return;
    agent = new mod.HttpAgent({
      url: `${API_BASE}${AGENT_RUN_PATH}`,
      threadId: input.threadId,
      initialState: input.state as unknown as Record<string, unknown>,
      fetch: gateAwareFetch(deps.fetchImpl),
    });
    agent.pendingInterrupts = [...input.pending];
    const messages: Message[] = input.message ? [{id: input.message.id, role: 'user', content: input.message.text}] : [];
    agent.messages = messages;
    try {
      await agent.runAgent(input.resume ? {resume: input.resume} : {}, subscriber);
    } catch (err) {
      // 正常情況不會走到這裡（onRunFailed 已經攔下）；走到了就是 client 的檢查擋下請求（例如待答反問沒帶 resume）
      if (!cancelled) {
        console.error('AG-UI client 拒絕送出這一輪', err);
        deps.dispatch({type: 'run-failed', failure: {kind: 'retry-later', code: 'client_rejected'}});
      }
    }
  };

  const done = go().finally(() => deps.dispatch({type: 'run-settled', cancelled}));

  return {
    done,
    cancel: () => {
      cancelled = true;
      deps.dispatch({type: 'cancel-requested'});
      agent?.abortRun();
    },
  };
}
