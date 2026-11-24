// 對話的 React 綁定：reducer（chat-state.ts）＋ 一輪一輪的 HttpAgent（run-turn.ts）＋ 共享狀態合併到命盤（ui-state.ts）。
// 換 thread（換命盤或開新對話）時，呼叫端用 key 讓這個 hook 整個重來。
import {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import type {SourceCardState} from '@ziwei/contracts';
import type {Dispatch, SetStateAction} from 'react';
import type {BoardState} from '../chart/board-state';
import {chatReducer, resumeEntries} from './chat-state';
import type {Answer, ChatState} from './chat-state';
import {startTurn} from './run-turn';
import type {Turn, TurnInput} from './run-turn';
import {mergeWire, same, toWire} from './ui-state';

export interface AgentChatOptions {
  chartId: string;
  threadId: string;
  initial: ChatState;
  /** 畫面現在的命盤狀態（每一輪開始時帶給後端） */
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  /** 一輪結束（不論成敗）：例如重新查額度 */
  onSettled?: () => void;
}

export interface AgentChat {
  state: ChatState;
  send: (text: string) => void;
  answer: (interruptId: string, answer: Answer) => void;
  cancel: () => void;
  /** AI 用 show_source 打開的出處卡（只有 id）；null＝沒有 */
  sourceCard: SourceCardState | null;
  /** 使用者關掉出處卡（下一輪帶給後端） */
  closeSourceCard: () => void;
}

export function useAgentChat({chartId, threadId, initial, board, setBoard, onSettled}: AgentChatOptions): AgentChat {
  const [state, dispatch] = useReducer(chatReducer, initial);
  const stateRef = useRef(state);
  stateRef.current = state;
  const boardRef = useRef(board);
  boardRef.current = board;
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;
  const turnRef = useRef<Turn | null>(null);
  const [sourceCard, setSourceCard] = useState<SourceCardState | null>(null);
  const sourceCardRef = useRef(sourceCard);
  sourceCardRef.current = sourceCard;

  // 離開畫面就取消進行中的那一輪（後端偵測到斷線會中止閘道請求、不寫半截回答）
  useEffect(() => () => turnRef.current?.cancel(), []);

  const begin = useCallback(
    (input: Omit<TurnInput, 'threadId' | 'state'>) => {
      const turn = startTurn({...input, threadId, state: toWire(boardRef.current, chartId, sourceCardRef.current)}, {
        dispatch,
        onWireState: (prev, next) => {
          setBoard((b) => mergeWire(b, prev, next));
          // 出處卡同樣只在後端改了才套用
          if (!same(prev.sourceCard, next.sourceCard)) setSourceCard(next.sourceCard);
        },
      });
      turnRef.current = turn;
      void turn.done.then(() => {
        if (turnRef.current === turn) turnRef.current = null;
        settledRef.current?.();
      });
    },
    [chartId, threadId, setBoard],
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
  const closeSourceCard = useCallback(() => setSourceCard(null), []);

  return {state, send, answer, cancel, sourceCard, closeSourceCard};
}
