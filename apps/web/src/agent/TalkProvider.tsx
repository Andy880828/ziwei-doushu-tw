// 解讀欄的狀態（P8 W1-1）：總覽、對話紀錄的載入、對話本身（useAgentChat）、輸入框草稿、目前分頁。
// 掛在 ChartView、桌機欄／手機 sheet 分支之上：視窗跨過兩欄/sheet 斷點、手機 sheet 關上再打開時，解讀欄的元件會卸載重掛，
// 但狀態與進行中的請求都在這裡，不跟著卸載——總覽的生成串流不被中止、對話紀錄與總覽不重抓、正在回答的那一輪不斷、草稿還在。
// （2026-11-28 實測：狀態放在欄裡時，保存後總覽生成中跨過兩欄/sheet 斷點 或關掉手機 sheet，生成請求就被中止。）
//
// 兩層：
//   TalkProvider  總覽、登入與保存狀態決定的對話載入、分頁；裡面一定包一層 ChatScope。
//   ChatScope     對話本身與草稿。threadId 是 null（匿名、沒保存、紀錄還在載入或載入失敗）時沒有對話可用：chat 與 ask 都是 null。
// 消費端用 useTalk()／useChat() 讀；畫面元件（OverviewPanel、TalkSection、ChatThread、ChatComposerBar）不自己發請求。
import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import type {Dispatch, ReactNode, SetStateAction} from 'react';
import type {ChartDto, OverviewSectionId} from '@ziwei/contracts';
import {getConversation, listConversations} from '../api/account';
import {useAuth} from '../account/auth';
import type {QuotaState} from '../account/auth';
import {setAnnotations} from '../chart/board-state';
import type {BoardState} from '../chart/board-state';
import type {ChartSession} from '../chart-session';
import {useOverview} from '../overview/use-overview';
import type {UseOverview} from '../overview/use-overview';
import {emptyChat, latestCardPalaces} from './chat-state';
import type {ChatState} from './chat-state';
import {chatFromConversation} from './transcript';
import {useAgentChat} from './use-agent-chat';
import type {AgentChat} from './use-agent-chat';

/** 解讀欄的兩個大分頁：看解讀（總覽與宮位）／問 AI（對話） */
export type TalkTab = 'read' | 'ask';
export const DEFAULT_TALK_TAB: TalkTab = 'read';

/** 「看解讀」裡的段落格（W1-2）：總覽段落 id 或「宮位」（PalaceDetail）。預設第一段 */
export type TalkSectionTab = OverviewSectionId | 'palace';
export const DEFAULT_TALK_SECTION: TalkSectionTab = 'overview';

/**
 * 解讀欄字級（W1-5）：只影響解讀欄（含手機 sheet），盤面、頁首、表單不變。
 * 偏好記在這台瀏覽器（localStorage 只是便利：讀寫失敗就退回標準，寫法同 color-mode.ts）。
 * 放在這裡而不另開檔：它是解讀欄的狀態，消費端只有解讀欄；另開檔只會多一個要跟 TalkProvider 同步的地方。
 */
export type TalkTextSize = 'md' | 'lg' | 'xl';
export const DEFAULT_TALK_TEXT_SIZE: TalkTextSize = 'md';
export const TALK_TEXT_SIZE_KEY = 'ziwei.talk-text-size';

function readTextSize(): TalkTextSize {
  try {
    const v = window.localStorage.getItem(TALK_TEXT_SIZE_KEY);
    return v === 'lg' || v === 'xl' || v === 'md' ? v : DEFAULT_TALK_TEXT_SIZE;
  } catch {
    return DEFAULT_TALK_TEXT_SIZE;
  }
}

function writeTextSize(v: TalkTextSize): void {
  try {
    window.localStorage.setItem(TALK_TEXT_SIZE_KEY, v);
  } catch {
    // 私密視窗或封鎖網站資料時寫不進去：本次瀏覽仍會換字級，只是不記住
  }
}

/** 總覽的固定追問送進對話用：回答進行中或有反問待答時 canAsk 是 false */
export interface Ask {
  send: (text: string) => void;
  canAsk: boolean;
}

/** 對話紀錄的載入狀態（以後端為準）。none＝這個人現在不能有對話（還在查登入、匿名、查不到登入、沒保存） */
export type TalkLoad = {kind: 'none'} | {kind: 'loading'} | {kind: 'failed'} | {kind: 'ready'; threadId: string; initial: ChatState};

interface TalkValue {
  overview: UseOverview;
  load: TalkLoad;
  retryLoad: () => void;
  tab: TalkTab;
  setTab: (t: TalkTab) => void;
  section: TalkSectionTab;
  setSection: (s: TalkSectionTab) => void;
  /** 使用者在盤上點了宮：切到「看解讀＞宮位」。AI 指盤與段標題聚焦不走這裡（不搶使用者正在看的分頁） */
  showPalace: () => void;
  /** showPalace 被呼叫的次數：手機 sheet 用它在每次點宮時把唯一的捲動容器捲回頂端（詳情從頭看） */
  palaceSeq: number;
  /** 在「看解讀」送出問題的次數：「問 AI」面板用它在切過去時把紀錄捲到底 */
  askSeq: number;
  /** 解讀欄字級（只影響解讀欄） */
  textSize: TalkTextSize;
  setTextSize: (s: TalkTextSize) => void;
  /** 剛按下「保存命盤」：保存按鈕消失後焦點會掉到 body，改放到對話輸入框（只給下一個掛上的輸入框一次） */
  markJustSaved: () => void;
  /** 手機收起那一格按了「保存命盤，請 AI 解讀」：sheet 升高、保存列的名稱欄掛上時要拿到焦點（只給下一個掛上的名稱欄一次） */
  requestSaveFocus: () => void;
  takeSaveFocus: () => boolean;
}

interface ChatValue {
  /** 沒有可用的 thread 時是 null */
  chat: AgentChat | null;
  chartId: string | null;
  chart: ChartDto;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  quota: QuotaState;
  draft: string;
  setDraft: (v: string) => void;
  ask: Ask | null;
  /** 「問 AI」有沒看過的新回答（回答在使用者離開「問 AI」時結束）；切回「問 AI」就清掉 */
  unread: boolean;
  /** 輸入框掛上時問一次：要不要搶焦點。回 true 之後就清掉（跨兩欄/sheet 斷點 重掛不再搶） */
  takeComposerFocus: () => boolean;
}

const TalkCtx = createContext<TalkValue | null>(null);
const ChatCtx = createContext<ChatValue | null>(null);

export function useTalk(): TalkValue {
  const v = useContext(TalkCtx);
  if (!v) throw new Error('useTalk 必須在 TalkProvider 內使用');
  return v;
}

export function useChat(): ChatValue {
  const v = useContext(ChatCtx);
  if (!v) throw new Error('useChat 必須在 ChatScope（TalkProvider 會包一層）內使用');
  return v;
}

/** 這張已保存的盤最近的一段對話；沒有就開新的 thread。chartId 是 null 時不載入 */
function useSavedConversation(chartId: string | null): {load: TalkLoad; retry: () => void} {
  const [load, setLoad] = useState<TalkLoad>({kind: chartId === null ? 'none' : 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (chartId === null) {
      setLoad({kind: 'none'});
      return;
    }
    const ac = new AbortController();
    void (async () => {
      setLoad({kind: 'loading'});
      const list = await listConversations(chartId, {signal: ac.signal});
      if (list.kind !== 'response') return setLoad({kind: 'failed'});
      // 後端依最近更新排序；只接得上經由 AI 端點建立的對話（有 threadId 的）
      const latest = list.response.find((c) => c.threadId !== null);
      if (!latest) return setLoad({kind: 'ready', threadId: crypto.randomUUID(), initial: emptyChat()});
      const conv = await getConversation(latest.id, {signal: ac.signal});
      if (conv.kind !== 'response' || conv.response.threadId === null) return setLoad({kind: 'failed'});
      setLoad({kind: 'ready', threadId: conv.response.threadId, initial: chatFromConversation(conv.response.messages, conv.response.pendingInterrupts, conv.response.activities)});
    })().catch((err: unknown) => {
      if (!(err instanceof DOMException && err.name === 'AbortError')) throw err;
    });
    return () => ac.abort();
  }, [chartId, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return {load, retry};
}

interface TalkProviderProps {
  session: ChartSession;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  children: ReactNode;
}

export function TalkProvider({session, board, setBoard, children}: TalkProviderProps) {
  const {auth} = useAuth();
  const signedIn = auth.kind === 'loading' ? null : auth.kind === 'signed-in';
  const overview = useOverview({session, signedIn});
  const savedId = session.saved?.id ?? null;
  const {load, retry} = useSavedConversation(auth.kind === 'signed-in' ? savedId : null);
  const [tab, setTab] = useState<TalkTab>(DEFAULT_TALK_TAB);
  const [section, setSection] = useState<TalkSectionTab>(DEFAULT_TALK_SECTION);
  const [askSeq, setAskSeq] = useState(0);
  const [textSize, setTextSizeState] = useState<TalkTextSize>(readTextSize);
  const setTextSize = useCallback((s: TalkTextSize) => {
    writeTextSize(s);
    setTextSizeState(s);
  }, []);
  const [palaceSeq, setPalaceSeq] = useState(0);
  const showPalace = useCallback(() => {
    setTab('read');
    setSection('palace');
    setPalaceSeq((n) => n + 1);
  }, []);
  const saveFocus = useRef(false);
  const requestSaveFocus = useCallback(() => {
    saveFocus.current = true;
  }, []);
  const takeSaveFocus = useCallback(() => {
    const v = saveFocus.current;
    saveFocus.current = false;
    return v;
  }, []);
  const justSaved = useRef(false);
  const markJustSaved = useCallback(() => {
    justSaved.current = true;
  }, []);
  const takeComposerFocus = useCallback(() => {
    const v = justSaved.current;
    justSaved.current = false;
    return v;
  }, []);
  const onAsked = useCallback(() => {
    setTab('ask');
    setAskSeq((n) => n + 1);
  }, []);
  const value = useMemo<TalkValue>(
    () => ({overview, load, retryLoad: retry, tab, setTab, section, setSection, showPalace, palaceSeq, askSeq, textSize, setTextSize, markJustSaved, requestSaveFocus, takeSaveFocus}),
    [overview, load, retry, tab, section, showPalace, palaceSeq, askSeq, textSize, setTextSize, markJustSaved, requestSaveFocus, takeSaveFocus],
  );
  const ready = load.kind === 'ready' ? load : null;
  return (
    <TalkCtx.Provider value={value}>
      <ChatScope
        chartId={savedId}
        threadId={ready?.threadId ?? null}
        initial={ready?.initial ?? EMPTY}
        chart={session.chart}
        board={board}
        setBoard={setBoard}
        tab={tab}
        onAsked={onAsked}
        takeComposerFocus={takeComposerFocus}
      >
        {children}
      </ChatScope>
    </TalkCtx.Provider>
  );
}

const EMPTY = emptyChat();
/** 還沒有 thread 時給 useAgentChat 的佔位 id（hook 要無條件呼叫）；這時 chat 與 ask 都是 null，送不出任何一輪 */
const NO_THREAD = '';

interface ChatScopeProps {
  chartId: string | null;
  threadId: string | null;
  initial: ChatState;
  chart: ChartDto;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  /** 目前的大分頁：用來判斷回答結束時使用者在不在「問 AI」（不在就記成未讀）。沒給＝一直在「問 AI」 */
  tab?: TalkTab;
  /** 經 ask（總覽的追問、欄底輸入框）送出之後：TalkProvider 用它把分頁切到「問 AI」並捲到底 */
  onAsked?: () => void;
  takeComposerFocus?: () => boolean;
  children: ReactNode;
}

const never = () => false;

/** 對話本身：useAgentChat、草稿、追問入口，以及最新一張小結卡 → 盤上的註記編號 */
export function ChatScope({chartId, threadId, initial, chart, board, setBoard, tab = 'ask', onAsked, takeComposerFocus = never, children}: ChatScopeProps) {
  const {quota, refreshQuota} = useAuth();
  const live = chartId !== null && threadId !== null;
  const agent = useAgentChat({chartId: chartId ?? NO_THREAD, threadId: live ? threadId : NO_THREAD, initial: live ? initial : EMPTY, board, setBoard, onSettled: refreshQuota});
  const chat = live ? agent : null;
  const [draft, setDraft] = useState('');
  const items = chat?.state.items;
  // 最新一張小結卡的宮位 → 盤上的註記編號（重整後 items 從對話紀錄還原，編號也跟著還原）
  const cardPalaces = items ? latestCardPalaces(items) : null;
  const cardKey = cardPalaces?.join(',') ?? null;
  useEffect(() => {
    if (cardPalaces !== null) setBoard((b) => setAnnotations(b, cardPalaces));
    // 以內容比較（cardKey）
  }, [cardKey, setBoard]);
  const send = chat?.send;
  const canAsk = chat?.state.phase === 'idle';
  const ask = useMemo<Ask | null>(
    () =>
      send
        ? {
            send: (text: string) => {
              send(text);
              onAsked?.();
            },
            canAsk,
          }
        : null,
    [send, canAsk, onAsked],
  );
  // 未讀：一輪（或一次反問）在使用者不在「問 AI」時結束。回答進行中的提示由消費端直接看 phase
  const busy = chat?.state.phase === 'running' || chat?.state.phase === 'cancelling';
  const [unread, setUnread] = useState(false);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy && tab !== 'ask') setUnread(true);
    wasBusy.current = busy;
  }, [busy, tab]);
  useEffect(() => {
    if (tab === 'ask') setUnread(false);
  }, [tab]);
  const value: ChatValue = {chat, chartId, chart, board, setBoard, quota, draft, setDraft, ask, unread, takeComposerFocus};
  return <ChatCtx.Provider value={value}>{children}</ChatCtx.Provider>;
}
