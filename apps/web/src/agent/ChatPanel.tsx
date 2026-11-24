// 對話面板：AI 解讀的文字串流、思考摘要（預設收合）、指盤紀錄、小結卡、反問、取消、錯誤與額度提示。
// 盤上的變化不在這裡畫：後端的 STATE_SNAPSHOT／STATE_DELTA 由 use-agent-chat 合併進命盤的 BoardState；
// 最新一張小結卡指到的宮位則在這裡寫進 BoardState.annotations（盤上的編號與卡上的編號是同一份資料）。
import {useEffect, useRef, useState} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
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
import {QUOTA_STATUS_TEXT} from '../api/account';
import type {QuotaState} from '../account/auth';
import {failureText, latestCardPalaces} from './chat-state';
import type {Answer, ChatFailure, ChatItem, ChatState, Segment} from './chat-state';
import {describeTool} from './tool-labels';
import {useAgentChat} from './use-agent-chat';
import {TID} from '../testids';

/** 這些失敗要使用者去找管理員或改變什麼，用 warning；其餘（這一輪壞了）用 error */
const FAILURE_TONE: Record<ChatFailure['kind'], 'warning' | 'error'> = {
  'needs-approval': 'warning',
  'quota-exhausted': 'warning',
  'ask-admin': 'warning',
  'sign-in': 'warning',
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

function SegmentView({segment, naming, env}: {segment: Segment; naming: PalaceNamingId; env: CardEnv}) {
  if (segment.kind === 'text') return <SegmentText text={segment.text} />;
  if (segment.kind === 'activity') {
    // 不認得的 activityType、catalog、元件名或形狀不符：整張不畫（parseSummaryCard 回 null）
    const card = parseSummaryCard(segment.activityType, segment.content);
    return card ? <SummaryCardView card={card} chart={env.chart} chartId={env.chartId} focusPalace={env.focus} canAsk={env.canAsk} onFocusPalace={env.onFocusPalace} onAsk={env.onAsk} /> : null;
  }
  if (segment.kind === 'thinking') {
    return (
      <Collapsible className="talk-thinking" defaultIsOpen={false} trigger={<Text type="supporting" color="secondary">AI 的思考摘要</Text>}>
        <p className="talk-thinking-text">{segment.text}</p>
      </Collapsible>
    );
  }
  return (
    <p className="talk-tool" data-testid={TID.talkTool} data-done={segment.result !== null || undefined}>
      <span className="talk-tool-key" aria-hidden="true" />
      {describeTool(segment.name, segment.args, naming)}
    </p>
  );
}

/** 空狀態的起手問題（點了就當成使用者的第一句話送出） */
const STARTERS = ['我的命宮怎麼樣？', '我適合什麼樣的事業？', '今年有什麼要注意的？'] as const;

const STATUS_NOTE: Partial<Record<Extract<ChatItem, {kind: 'assistant'}>['status'], string>> = {
  cancelled: '已取消，這段沒有保存。',
  failed: '這一輪沒有完成。',
};

function QuestionView({item, canAnswer, onAnswer}: {item: Extract<ChatItem, {kind: 'question'}>; canAnswer: boolean; onAnswer: (a: Answer) => void}) {
  const [free, setFree] = useState('');
  return (
    <div className="talk-question" role="group" aria-label="AI 的反問">
      <p className="talk-question-text">
        <span className="talk-question-tag">AI 反問</span>
        {item.question}
      </p>
      {item.answer ? (
        <Text type="supporting" color="secondary" display="block">
          {item.answer.status === 'resolved' ? `你的回答：${item.answer.text}` : '你選擇不回答這個問題。'}
        </Text>
      ) : (
        <div className="talk-question-actions">
          {item.options.map((o) => (
            <Button key={o} label={o} size="sm" variant="secondary" isDisabled={!canAnswer} onClick={() => onAnswer({status: 'resolved', text: o})} />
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
          {item.options.length === 0 && <Button label="回答" size="sm" variant="primary" isDisabled={!canAnswer || free.trim().length === 0} onClick={() => onAnswer({status: 'resolved', text: free.trim()})} />}
          <Button label="不回答" size="sm" variant="ghost" isDisabled={!canAnswer} onClick={() => onAnswer({status: 'cancelled'})} />
        </div>
      )}
    </div>
  );
}

function ItemView({item, naming, env, canAnswer, onAnswer}: {item: ChatItem; naming: PalaceNamingId; env: CardEnv; canAnswer: boolean; onAnswer: (id: string, a: Answer) => void}) {
  if (item.kind === 'user') {
    return (
      <ChatMessage sender="user" name="你">
        <ChatMessageBubble metadata={item.sent ? undefined : '沒有送出'}>{item.text}</ChatMessageBubble>
      </ChatMessage>
    );
  }
  if (item.kind === 'question') {
    return (
      <ChatMessage sender="assistant" name="AI">
        <ChatMessageBubble variant="ghost" width="100%">
          <QuestionView item={item} canAnswer={canAnswer} onAnswer={(a) => onAnswer(item.id, a)} />
        </ChatMessageBubble>
      </ChatMessage>
    );
  }
  const note = STATUS_NOTE[item.status];
  return (
    <ChatMessage sender="assistant" name="AI">
      <ChatMessageBubble variant="ghost" width="100%">
        <div className="talk-answer" data-testid={TID.talkAnswer} data-status={item.status}>
          {item.segments.map((s, i) => (
            <SegmentView key={i} segment={s} naming={naming} env={env} />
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
  const quotaHint = quota.kind === 'known' && !quota.quota.allowed && quota.quota.status !== 'unknown' ? QUOTA_STATUS_TEXT[quota.quota.status] : null;

  return (
    <div className="talk-chat" data-testid={TID.talkChat} ref={rootRef}>
      {board.timeLayer.layer === 'childhood' && (
        <Text type="supporting" color="secondary" display="block">
          畫面現在是童限；AI 還不支援童限，問問題時 AI 看到的是本命盤。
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
          emptyState={
            <ul className="talk-starters">
              {STARTERS.map((q) => (
                <li key={q}>
                  <button type="button" className="card-followup" data-testid={TID.starterQuestion} disabled={phase !== 'idle'} onClick={() => chat.send(q)}>
                    {q}
                  </button>
                </li>
              ))}
            </ul>
          }
        >
          {items.map((item) => (
            <ItemView key={item.id} item={item} naming={naming} env={env} canAnswer={phase === 'awaiting-answer'} onAnswer={chat.answer} />
          ))}
        </ChatMessageList>
      </div>
      {failure && <Banner data-testid={TID.chatBanner} status={FAILURE_TONE[failure.kind]} title={failureText(failure)} description={failure.kind === 'run-error' ? `代碼：${failure.code}` : undefined} />}
      {!failure && quotaHint && <Banner data-testid={TID.chatBanner} status="warning" title={quotaHint} />}
      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSubmit={(v) => {
          if (v.trim().length === 0) return;
          chat.send(v);
          setDraft('');
        }}
        isStopShown={running}
        onStop={chat.cancel}
        isDisabled={phase === 'awaiting-answer' || phase === 'cancelling'}
        placeholder={phase === 'awaiting-answer' ? '請先回答上面的問題' : '問這張盤'}
        elevation="none"
      />
    </div>
  );
}
