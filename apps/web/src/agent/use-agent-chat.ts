// 對話的 React 綁定：reducer（chat-state.ts）＋ 一輪一輪的 HttpAgent（run-turn.ts）＋ 共享狀態合併到命盤（ui-state.ts）。
// 換 thread（例如對話紀錄載入完成）時，hook 自己把狀態換成新的 initial、取消舊 thread 進行中的那一輪（見下方 owner）。
//
// 指盤的節奏（P7-W8）：後端在一次模型回應裡呼叫的幾個指盤工具是一起執行的，它們的 STATE_DELTA 在同一毫秒到達
// （真閘道實測：聚焦與三方四正兩個 delta 相差 0 ms，解讀文字在約 6 秒後才整段送到）。照到達的時間套上去，
// 盤面一次跳到最後的樣子，盤邊那一行也只看得到最後一步。所以 AI 的狀態變化排隊、每一步至少停留 POINTER_DWELL_MS
// 才換下一步。這只調前端的節奏：事件與內容不動、不做假的分段；文字照到達的時間顯示。
import {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {markMove} from '../chart/board-state';
import type {BoardState} from '../chart/board-state';
import {chatReducer, resumeEntries} from './chat-state';
import type {Answer, ChatState} from './chat-state';
import {startTurn} from './run-turn';
import type {Turn, TurnInput} from './run-turn';
import {mergeWire, toWire} from './ui-state';
import type {WireState} from './ui-state';

/**
 * AI 指盤每一步在盤上停留的最短時間（ms）。約等於花青暈開（--duration-slow × 1.4）再多看一眼：
 * 一步裡的線與暈染畫完、盤邊文字讀得完（十幾個字）。實測解讀文字比指盤晚約 6 秒，三、四步排完也不會壓到文字。
 */
export const POINTER_DWELL_MS = 1200;

/** AI 送來的一次共享狀態變化套到命盤上：合併（mergeWire）並標成 AI 動的 */
export function applyAiWire(board: BoardState, prev: WireState, next: WireState): BoardState {
  return markMove(board, mergeWire(board, prev, next), 'ai');
}

export interface WirePacer {
  /** 一次狀態變化進來：盤面閒著就立刻套用，否則排隊 */
  push: (prev: WireState, next: WireState) => void;
  /** 還在排隊的變化（照順序） */
  pending: () => readonly [WireState, WireState][];
  /** 排隊的立刻全部套用（下一輪送出前用：送給後端的狀態要含 AI 已經做的事） */
  flush: () => void;
  dispose: () => void;
}

/** 依序、每步至少間隔 dwellMs 套用 AI 的狀態變化（見檔頭） */
export function createWirePacer(apply: (prev: WireState, next: WireState) => void, dwellMs: number): WirePacer {
  const queue: [WireState, WireState][] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = () => {
    const step = queue.shift();
    if (!step) {
      timer = null;
      return;
    }
    apply(step[0], step[1]);
    timer = setTimeout(tick, dwellMs);
  };
  return {
    push: (prev, next) => {
      queue.push([prev, next]);
      if (timer === null) tick();
    },
    pending: () => queue,
    flush: () => {
      while (queue.length > 0) {
        const [p, n] = queue.shift()!;
        apply(p, n);
      }
    },
    dispose: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      queue.length = 0;
    },
  };
}

export interface AgentChatOptions {
  chartId: string;
  threadId: string;
  initial: ChatState;
  /** 畫面現在的命盤狀態（每一輪開始時帶給後端） */
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  /** 一輪結束（不論成敗）：例如重新查額度 */
  onSettled?: () => void;
  /** 指盤每一步的停留時間；不給用 POINTER_DWELL_MS（測試傳 0） */
  dwellMs?: number;
}

export interface AgentChat {
  state: ChatState;
  send: (text: string) => void;
  answer: (interruptId: string, answer: Answer) => void;
  cancel: () => void;
}

export function useAgentChat({chartId, threadId, initial, board, setBoard, onSettled, dwellMs = POINTER_DWELL_MS}: AgentChatOptions): AgentChat {
  const [reduced, dispatch] = useReducer(chatReducer, initial);
  // 換 thread：在 render 中把狀態換成新 thread 的 initial（React「依 props 調整 state」的作法），不靠 key 重掛。
  // 對話狀態住在 TalkProvider（解讀欄之上），重掛 provider 會連帶重掛整個命盤頁；實際上只會從「還沒有 thread」換到載入好的那一個。
  const [owner, setOwner] = useState(threadId);
  let state = reduced;
  if (owner !== threadId) {
    setOwner(threadId);
    dispatch({type: 'reset', state: initial});
    state = initial;
  }
  const stateRef = useRef(state);
  stateRef.current = state;
  const boardRef = useRef(board);
  boardRef.current = board;
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;
  const turnRef = useRef<Turn | null>(null);
  const pacerRef = useRef<WirePacer | null>(null);
  if (pacerRef.current === null) {
    // 只有這裡套用的變化標成 AI 動的（applyAiWire）；畫面上其他入口都是使用者（ChartViewScreen 的 applyUserUpdate）
    pacerRef.current = createWirePacer((prev, next) => setBoard((b) => applyAiWire(b, prev, next)), dwellMs);
  }
  const pacer = pacerRef.current;

  // 離開畫面或換 thread 就取消進行中的那一輪（後端偵測到斷線會中止閘道請求、不寫半截回答），還沒播完的指盤也丟掉
  useEffect(
    () => () => {
      turnRef.current?.cancel();
      turnRef.current = null;
      pacerRef.current?.dispose();
    },
    [threadId],
  );

  const begin = useCallback(
    (input: Omit<TurnInput, 'threadId' | 'state'>) => {
      // 上一輪還沒播完的指盤先補上：送給後端的狀態要是 AI 已經做完的樣子（boardRef 要等下一次 render 才會更新，這裡自己算）
      const current = pacer.pending().reduce((b, [p, n]) => applyAiWire(b, p, n), boardRef.current);
      pacer.flush();
      const turn = startTurn({...input, threadId, state: toWire(current, chartId)}, {
        dispatch,
        onWireState: (prev, next) => pacer.push(prev, next),
      });
      turnRef.current = turn;
      void turn.done.then(() => {
        if (turnRef.current === turn) turnRef.current = null;
        settledRef.current?.();
      });
    },
    [chartId, threadId, pacer],
  );

  const send = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (trimmed.length === 0 || stateRef.current.phase !== 'idle') return;
      const id = crypto.randomUUID();
      const action = {type: 'user-sent', id, text: trimmed} as const;
      stateRef.current = chatReducer(stateRef.current, action); // 連按兩次送出時，第二次看得到已經在跑
      dispatch(action);
      begin({pending: [], message: {id, text: trimmed}});
    },
    [begin],
  );

  const answer = useCallback(
    (interruptId: string, a: Answer) => {
      const action = {type: 'answered', interruptId, answer: a} as const;
      const next = chatReducer(stateRef.current, action);
      stateRef.current = next;
      dispatch(action);
      const resume = resumeEntries(next);
      if (resume === null || next.phase !== 'awaiting-answer') return;
      stateRef.current = chatReducer(next, {type: 'resume-sent'});
      dispatch({type: 'resume-sent'});
      begin({pending: next.pending, resume});
    },
    [begin],
  );

  const cancel = useCallback(() => turnRef.current?.cancel(), []);

  return {state, send, answer, cancel};
}
