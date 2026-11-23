// 對話面板：AI 解讀的文字串流、思考摘要（預設收合）、指盤紀錄、反問、取消、錯誤與額度提示。
// 盤上的變化不在這裡畫：後端的 STATE_SNAPSHOT／STATE_DELTA 由 use-agent-chat 合併進命盤的 BoardState。
import {useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {ChatComposer, ChatMessage, ChatMessageBubble, ChatMessageList} from '@astryxdesign/core/Chat';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import type {PalaceNamingId} from '@ziwei/domain';
import type {BoardState} from '../chart/board-state';
import {Pending} from '../components/Pending';
import {QUOTA_STATUS_TEXT} from '../api/account';
import type {QuotaState} from '../account/auth';
import {failureText} from './chat-state';
import type {Answer, ChatFailure, ChatItem, ChatState, Segment} from './chat-state';
import {describeTool} from './tool-labels';
import {useAgentChat} from './use-agent-chat';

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

/**
 * 模型的回答常帶 Markdown 的粗體（**命宮**）與標題井號。只處理這兩種：粗體轉成 <strong>、行首的井號拿掉；
 * 其餘原樣當純文字（不用 innerHTML，模型的輸出不當成 HTML）。
 */
export function lightMarkdown(text: string): ReactNode[] {
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .split(/(\*\*[^*\n]+\*\*)/g)
    .map((part, i) => (/^\*\*[^*\n]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : part));
}

function SegmentView({segment, naming}: {segment: Segment; naming: PalaceNamingId}) {
  if (segment.kind === 'text') return <p className="talk-text">{lightMarkdown(segment.text)}</p>;
  if (segment.kind === 'thinking') {
    return (
      <Collapsible className="talk-thinking" defaultIsOpen={false} trigger={<Text type="supporting" color="secondary">AI 的思考摘要</Text>}>
        <p className="talk-thinking-text">{segment.text}</p>
      </Collapsible>
    );
  }
  return (
    <p className="talk-tool" data-done={segment.result !== null || undefined}>
      <span className="talk-tool-key" aria-hidden="true" />
      {describeTool(segment.name, segment.args, naming)}
    </p>
  );
}

const STATUS_NOTE: Partial<Record<Extract<ChatItem, {kind: 'assistant'}>['status'], string>> = {
  cancelled: '已取消。這段回答沒有保存，重新整理後就不會出現。',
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

function ItemView({item, naming, canAnswer, onAnswer}: {item: ChatItem; naming: PalaceNamingId; canAnswer: boolean; onAnswer: (id: string, a: Answer) => void}) {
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
        <div className="talk-answer" data-status={item.status}>
          {item.segments.map((s, i) => (
            <SegmentView key={i} segment={s} naming={naming} />
          ))}
          {item.status === 'streaming' && item.segments.length === 0 && (
            <Text type="supporting" color="secondary">
              AI 正在讀盤…
            </Text>
          )}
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
  naming: PalaceNamingId;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  quota: QuotaState;
  onSettled: () => void;
  /** 掛上時把焦點放到輸入框（剛保存命盤時；重新整理或一般載入不搶焦點） */
  focusComposer?: boolean;
}

export function ChatPanel({chartId, threadId, initial, naming, board, setBoard, quota, onSettled, focusComposer = false}: ChatPanelProps) {
  const chat = useAgentChat({chartId, threadId, initial, board, setBoard, onSettled});
  const [draft, setDraft] = useState('');
  const {phase, items, failure} = chat.state;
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
    if (focusComposer) rootRef.current?.querySelector<HTMLElement>('.astryx-chat-composer-input [contenteditable]')?.focus();
    // 只在掛上時做一次：之後 focusComposer 變了也不再搶焦點
  }, []);
  const quotaHint = quota.kind === 'known' && !quota.quota.allowed && quota.quota.status !== 'unknown' ? QUOTA_STATUS_TEXT[quota.quota.status] : null;

  return (
    <div className="talk-chat" ref={rootRef}>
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
            <Text type="supporting" color="secondary" display="block">
              問一個關於這張盤的問題，例如「我的命宮怎麼樣」。AI 講到哪一宮，盤上就標出哪一宮。
            </Text>
          }
        >
          {items.map((item) => (
            <ItemView key={item.id} item={item} naming={naming} canAnswer={phase === 'awaiting-answer'} onAnswer={chat.answer} />
          ))}
        </ChatMessageList>
      </div>
      {failure && <Banner status={FAILURE_TONE[failure.kind]} title={failureText(failure)} description={failure.kind === 'run-error' ? `代碼：${failure.code}` : undefined} />}
      {!failure && quotaHint && <Banner status="warning" title={quotaHint} />}
      <Pending what="出處卡（每一句斷語的來源）" until="P3-4b 圖譜查詢與出處卡工具" />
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
        placeholder={phase === 'awaiting-answer' ? '請先回答上面的問題' : '問 AI 這張盤…'}
        elevation="none"
      />
    </div>
  );
}
