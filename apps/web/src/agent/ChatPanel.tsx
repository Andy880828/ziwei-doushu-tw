// 對話面板：AI 解讀的文字串流、思考摘要（預設收合）、小結卡、反問、取消、錯誤與額度提示。
// 工具步驟不列在畫面上（方向契約：不要 AI 自述的後台味）：進行中只有一顆呼吸的墨點，
// 結果由小結卡與盤上的花青落墨表現；步驟說明只留給報讀器（role=status 的 live region，只報最新一步）。
// 盤上的變化不在這裡畫：後端的 STATE_SNAPSHOT／STATE_DELTA 由 use-agent-chat 合併進命盤的 BoardState；
// 最新一張小結卡指到的宮位則在這裡寫進 BoardState.annotations（盤上的編號與卡上的編號是同一份資料）。
import {useEffect, useRef, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {ChatComposer, ChatMessage, ChatMessageBubble, ChatMessageList} from '@astryxdesign/core/Chat';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {stripUnitKeys} from '@ziwei/contracts';
import type {ChartDto} from '@ziwei/contracts';
import type {PalaceId, PalaceNamingId} from '@ziwei/domain';
import {SummaryCardView, lightMarkdown} from '../a2ui/SummaryCardView';
import {parseSummaryCard} from '../a2ui/summary-card';
import {focusPalace, setAnnotations} from '../chart/board-state';
import type {BoardState} from '../chart/board-state';
import {aiBlockedText} from '../api/account';
import type {QuotaState} from '../account/auth';
import {failureText, latestCardPalaces} from './chat-state';
import type {Answer, ChatFailure, ChatItem, ChatState, Segment} from './chat-state';
import {STARTER_CATEGORIES} from './starters';
import type {StarterCategoryId} from './starters';
import {describeTool} from './tool-labels';
import {useAgentChat} from './use-agent-chat';
import {useRegisterAsk} from '../overview/ask-bridge';
import {TID} from '../testids';

/** 這些失敗要使用者去找管理員或改變什麼，用 warning；其餘（這一輪壞了）用 error */
const FAILURE_TONE: Record<ChatFailure['kind'], 'warning' | 'error'> = {
  'needs-approval': 'warning',
  'quota-exhausted': 'warning',
  'ask-admin': 'warning',
  'sign-in': 'warning',
  'gate-expired': 'warning',
  'retry-later': 'error',
  'run-error': 'error',
  'chart-missing': 'error',
};

export {lightMarkdown};

/** AI 的文字區段：內部單元鍵不顯示（contracts 的 stripUnitKeys 是格式與做法的唯一決定點） */
export function SegmentText({text}: {text: string}) {
  return <p className="talk-text" data-testid={TID.talkText}>{lightMarkdown(stripUnitKeys(text))}</p>;
}

/** 卡片渲染需要的環境：命盤、焦點、能不能追問，以及兩個動作 */
interface CardEnv {
  chart: ChartDto;
  chartId: string;
  focus: PalaceId | null;
  canAsk: boolean;
  onFocusPalace: (p: PalaceId) => void;
  onAsk: (text: string) => void;
}

function SegmentView({segment, env}: {segment: Segment; env: CardEnv}) {
  if (segment.kind === 'text') return <SegmentText text={segment.text} />;
  if (segment.kind === 'activity') {
    // 不認得的 activityType、catalog、元件名或形狀不符：整張不畫（parseSummaryCard 回 null）
    const card = parseSummaryCard(segment.activityType, segment.content);
    return card ? <SummaryCardView card={card} chart={env.chart} chartId={env.chartId} focusPalace={env.focus} canAsk={env.canAsk} onFocusPalace={env.onFocusPalace} onAsk={env.onAsk} /> : null;
  }
  if (segment.kind === 'thinking') {
    return (
      <Collapsible className="talk-thinking" defaultIsOpen={false} trigger={<Text type="supporting" color="secondary">AI 怎麼想的</Text>}>
        <p className="talk-thinking-text">{segment.text}</p>
      </Collapsible>
    );
  }
  // 工具步驟：畫面上不畫（見檔頭）
  return null;
}

/** 報讀器用的進度：這一輪最新的一個工具步驟；還沒呼叫工具時是「正在看這張盤」，不在進行中就是空字串 */
export function progressText(items: readonly ChatItem[], running: boolean, naming: PalaceNamingId): string {
  if (!running) return '';
  const last = items.at(-1);
  if (last?.kind !== 'assistant' || last.status !== 'streaming') return PROGRESS_IDLE;
  const tool = last.segments.findLast((s) => s.kind === 'tool');
  return tool?.kind === 'tool' ? `${describeTool(tool.name, tool.args, naming)}…` : PROGRESS_IDLE;
}

const PROGRESS_IDLE = '正在看這張盤';

/**
 * 空狀態的起手問題：先列類別，點開一類才列那一類的題目（一次只開一類）；點題目就當成使用者的第一句話送出。
 * 類別與題目的唯一決定點是 starters.ts。類別是 aria-expanded 的按鈕，題目清單用 aria-controls 指回去。
 */
function Starters({disabled, onAsk}: {disabled: boolean; onAsk: (q: string) => void}) {
  const [open, setOpen] = useState<StarterCategoryId | null>(null);
  const current = STARTER_CATEGORIES.find((c) => c.id === open) ?? null;
  return (
    <div className="talk-starters-wrap">
      <p className="talk-starters-lead">可以從這些方向問起：</p>
      <ul className="talk-starter-cats">
        {STARTER_CATEGORIES.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="talk-starter-cat"
              data-testid={TID.starterCategory}
              data-category={c.id}
              aria-expanded={open === c.id}
              aria-controls={open === c.id ? 'talk-starter-questions' : undefined}
              onClick={() => setOpen((o) => (o === c.id ? null : c.id))}
            >
              {c.label}
            </button>
          </li>
        ))}
      </ul>
      {current && (
        <ul className="talk-starters" id="talk-starter-questions" aria-label={`${current.label}的問題`}>
          {current.questions.map((q) => (
            <li key={q}>
              <button type="button" className="card-followup" data-testid={TID.starterQuestion} disabled={disabled} onClick={() => onAsk(q)}>
                {q}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const STATUS_NOTE: Partial<Record<Extract<ChatItem, {kind: 'assistant'}>['status'], string>> = {
  cancelled: '已取消，這段沒有保存。',
  failed: '這一輪沒有完成。',
};

function QuestionView({item, canAnswer, onAnswer}: {item: Extract<ChatItem, {kind: 'question'}>; canAnswer: boolean; onAnswer: (a: Answer) => void}) {
  const [free, setFree] = useState('');
  return (
    <div className="talk-question" role="group" aria-label="AI 的反問">
      <p className="talk-question-text">{item.question}</p>
      {item.answer ? (
        <Text type="supporting" color="secondary" display="block">
          {item.answer.status === 'resolved' ? `你的回答：${item.answer.text}` : '這題你略過了。'}
        </Text>
      ) : (
        <div className="talk-question-actions">
          {item.options.map((o) => (
            <button key={o} type="button" className="talk-ink-btn" disabled={!canAnswer} onClick={() => onAnswer({status: 'resolved', text: o})}>
              {o}
            </button>
          ))}
          {item.options.length === 0 && (
            <TextInput
              label="你的回答"
              size="sm"
              value={free}
              onChange={setFree}
              isDisabled={!canAnswer}
              onEnter={() => free.trim() && onAnswer({status: 'resolved', text: free.trim()})}
            />
          )}
          {item.options.length === 0 && (
            <button type="button" className="talk-ink-btn" disabled={!canAnswer || free.trim().length === 0} onClick={() => onAnswer({status: 'resolved', text: free.trim()})}>
              送出
            </button>
          )}
          <button type="button" className="card-followup talk-decline" disabled={!canAnswer} onClick={() => onAnswer({status: 'cancelled'})}>
            略過
          </button>
        </div>
      )}
    </div>
  );
}

function ItemView({item, env, canAnswer, onAnswer}: {item: ChatItem; env: CardEnv; canAnswer: boolean; onAnswer: (id: string, a: Answer) => void}) {
  if (item.kind === 'user') {
    return (
      <ChatMessage sender="user" name={null}>
        {/* 使用者的話也寫在紙上（P7-W11c）：不用 Astryx 預設的灰底圓角泡泡（THESIS 拒絕「卡片加聊天視窗」），
            ghost 去掉底色，前面一段短濃墨線加「你問」（取代 ChatMessage 的名字，不重複寫兩次），與 AI 段落之間一條清墨線（talk.css .talk-user） */}
        <ChatMessageBubble variant="ghost" width="100%" metadata={item.sent ? undefined : '沒送出去'}>
          <p className="talk-user">
            <span className="talk-user-who">你問</span>
            {item.text}
          </p>
        </ChatMessageBubble>
      </ChatMessage>
    );
  }
  if (item.kind === 'question') {
    return (
      <ChatMessage sender="assistant" name={null}>
        <ChatMessageBubble variant="ghost" width="100%">
          <QuestionView item={item} canAnswer={canAnswer} onAnswer={(a) => onAnswer(item.id, a)} />
        </ChatMessageBubble>
      </ChatMessage>
    );
  }
  const note = STATUS_NOTE[item.status];
  // AI 的回覆不掛「AI」名牌（方向契約：AI 自述的味道）；字體已經區分有出處與沒出處的字
  return (
    <ChatMessage sender="assistant" name={null}>
      <ChatMessageBubble variant="ghost" width="100%">
        <div className="talk-answer" data-testid={TID.talkAnswer} data-status={item.status}>
          {item.segments.map((s, i) => (
            <SegmentView key={i} segment={s} env={env} />
          ))}
          {note && (
            <Text type="supporting" color="secondary" display="block">
              {note}
            </Text>
          )}
        </div>
      </ChatMessageBubble>
    </ChatMessage>
  );
}

interface ChatPanelProps {
  chartId: string;
  threadId: string;
  initial: ChatState;
  chart: ChartDto;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  quota: QuotaState;
  onSettled: () => void;
  /** 掛上時把焦點放到輸入框（剛保存命盤時；重新整理或一般載入不搶焦點） */
  focusComposer?: boolean;
}

export function ChatPanel({chartId, threadId, initial, chart, board, setBoard, quota, onSettled, focusComposer = false}: ChatPanelProps) {
  const chat = useAgentChat({chartId, threadId, initial, board, setBoard, onSettled});
  const [draft, setDraft] = useState('');
  const {phase, items, failure} = chat.state;
  // 總覽的固定追問經這座橋送進這個對話（只有閒置時能問，回答中或有反問待答時總覽的追問鈕停用）
  useRegisterAsk(chat.send, phase === 'idle');
  const naming = chart.palaceNaming;
  // 最新一張小結卡的宮位 → 盤上的註記編號（重整後 items 從對話紀錄還原，編號也跟著還原）
  const cardPalaces = latestCardPalaces(items);
  const cardKey = cardPalaces?.join(',') ?? null;
  useEffect(() => {
    if (cardPalaces !== null) setBoard((b) => setAnnotations(b, cardPalaces));
    // 以內容比較（cardKey）
  }, [cardKey, setBoard]);
  const env: CardEnv = {chart, chartId, focus: board.focusPalace, canAsk: phase === 'idle', onFocusPalace: (p) => setBoard((b) => focusPalace(b, p)), onAsk: chat.send};
  const running = phase === 'running' || phase === 'cancelling';
  // 新內容進來時捲到底；使用者往上捲在看舊內容時不搶捲動
  const logRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useEffect(() => {
    const el = logRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [items]);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusComposer) rootRef.current?.querySelector<HTMLElement>('[contenteditable]')?.focus();
    // 只在掛上時做一次：之後 focusComposer 變了也不再搶焦點
  }, []);
  const composerDisabled = phase === 'awaiting-answer' || phase === 'cancelling';
  const submit = (v: string) => {
    if (v.trim().length === 0 || composerDisabled) return;
    chat.send(v.trim());
    setDraft('');
  };
  const quotaHint = aiBlockedText(quota);

  return (
    <div className="talk-chat" data-testid={TID.talkChat} ref={rootRef}>
      {board.timeLayer.layer === 'childhood' && (
        <Text type="supporting" color="secondary" display="block">
          目前看的是童限；AI 讀不到童限，會用本命盤回答。
        </Text>
      )}
      <div
        className="talk-log"
        ref={logRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        <ChatMessageList
          align="top"
          isStreaming={running}
          emptyState={<Starters disabled={phase !== 'idle'} onAsk={chat.send} />}
        >
          {items.map((item) => (
            <ItemView key={item.id} item={item} env={env} canAnswer={phase === 'awaiting-answer'} onAnswer={chat.answer} />
          ))}
        </ChatMessageList>
        {running && <span className="talk-pending" data-testid={TID.talkPending} aria-hidden="true" />}
      </div>
      <p className="visually-hidden" role="status" data-testid={TID.talkProgress}>
        {progressText(items, running, naming)}
      </p>
      {failure && <Banner data-testid={TID.chatBanner} status={FAILURE_TONE[failure.kind]} title={failureText(failure)} description={failure.kind === 'run-error' ? `錯誤代碼（回報問題時請附上）：${failure.code}` : undefined} />}
      {!failure && quotaHint && <Banner data-testid={TID.chatBanner} status="warning" title={quotaHint} />}
      <ChatComposer
        className="talk-composer"
        value={draft}
        onChange={setDraft}
        onSubmit={submit}
        isStopShown={running}
        onStop={chat.cancel}
        isDisabled={composerDisabled}
        placeholder={phase === 'awaiting-answer' ? '請先回答上面的問題' : '問這張盤'}
        elevation="none"
        sendButton={
          running ? (
            <button type="button" className="talk-send" data-stop="" disabled={phase === 'cancelling'} onClick={chat.cancel}>
              停止
            </button>
          ) : (
            <button type="button" className="talk-send" disabled={composerDisabled || draft.trim().length === 0} onClick={() => submit(draft)}>
              送出
            </button>
          )
        }
      />
    </div>
  );
}
