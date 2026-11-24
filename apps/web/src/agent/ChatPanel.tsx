// 對話面板：AI 解讀的文字串流、思考摘要（預設收合）、指盤紀錄、反問、取消、錯誤與額度提示。
// 盤上的變化不在這裡畫：後端的 STATE_SNAPSHOT／STATE_DELTA 由 use-agent-chat 合併進命盤的 BoardState。
// 出處卡（SourceCards）在這裡畫：共享狀態只有單元 id，內容由 GET /charts/:id/sources 取。
import {useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import type {Dispatch, SetStateAction} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {ChatComposer, ChatMessage, ChatMessageBubble, ChatMessageList} from '@astryxdesign/core/Chat';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Badge} from '@astryxdesign/core/Badge';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {LICENSES, NI_CONTENT_NOTICE, licenseLabel, sourceDisplay, stripUnitKeys} from '@ziwei/contracts';
import type {LicenseLabelPart} from '@ziwei/contracts';
import type {SourceCardDto, SourceCardState} from '@ziwei/contracts';
import {TOPICS} from '@ziwei/domain';
import type {PalaceNamingId} from '@ziwei/domain';
import type {BoardState} from '../chart/board-state';
import {QUOTA_STATUS_TEXT, fetchSourceCards} from '../api/account';
import type {QuotaState} from '../account/auth';
import {failureText} from './chat-state';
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

/** AI 的文字區段：內部單元鍵不顯示（contracts 的 stripUnitKeys 是格式與做法的唯一決定點） */
export function SegmentText({text}: {text: string}) {
  return <p className="talk-text" data-testid={TID.talkText}>{lightMarkdown(stripUnitKeys(text))}</p>;
}

function SegmentView({segment, naming}: {segment: Segment; naming: PalaceNamingId}) {
  if (segment.kind === 'text') return <SegmentText text={segment.text} />;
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
        <div className="talk-answer" data-testid={TID.talkAnswer} data-status={item.status}>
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

const CATEGORY_LABEL: Record<SourceCardDto['category'], string> = {content: '斷語', structure: '標題與說明', render: '盤面推演'};

type CardsLoad = {kind: 'loading'} | {kind: 'ready'; cards: SourceCardDto[]} | {kind: 'failed'; message: string};

/** 授權標示（contracts 的 licenseLabel 決定文字，這裡只負責把有連結的部分畫成連結） */
function LicenseParts({parts}: {parts: readonly LicenseLabelPart[]}) {
  return (
    <>
      {parts.map((p, i) =>
        p.url ? (
          <Link key={i} href={p.url} isExternalLink type="inherit">
            {p.text}
          </Link>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

/** 來源的繁體顯示名稱；登記表裡沒有就明說「來源未登記」，不顯示圖譜檔的原字串 */
function SourceName({dataset}: {dataset: string}) {
  const d = sourceDisplay(dataset);
  return <span data-registered={d.registered}>{d.name}</span>;
}

/** 授權：表裡有就顯示名稱與條款連結，沒有就照 SPDX 原樣（不猜） */
function LicenseLabel({spdx}: {spdx: string}) {
  const l = LICENSES[spdx];
  if (!l) return <>授權 {spdx}</>;
  return (
    <>
      授權{' '}
      <Link href={l.url} isExternalLink type="inherit">
        {l.label}
      </Link>
    </>
  );
}

/** 出處卡：AI 用 show_source 指出的單元。沒有時寫明「還沒有」，不留空白 */
export function SourceCards({chartId, card, onClose}: {chartId: string; card: SourceCardState | null; onClose: () => void}) {
  const [load, setLoad] = useState<CardsLoad>({kind: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const cardKey = card ? JSON.stringify(card) : null;
  useEffect(() => {
    if (!card) return;
    const ac = new AbortController();
    setLoad({kind: 'loading'});
    void fetchSourceCards(chartId, card, {signal: ac.signal})
      .then((out) => {
        if (out.kind === 'response') return setLoad({kind: 'ready', cards: out.response.cards});
        if (out.kind === 'server-error' || out.kind === 'network-error' || out.kind === 'rate-limited') return setLoad({kind: 'failed', message: '出處暫時載不下來，請稍後再試。'});
        if (out.kind === 'rejected' && out.status === 404) return setLoad({kind: 'failed', message: '找不到這張命盤，出處無法顯示。'});
        // 400（單元不在讀本裡，例如倪師層設定改了）或回應形狀不符
        return setLoad({kind: 'failed', message: '這些出處已經對不上目前的斷語資料，請再問一次 AI。'});
      })
      .catch((err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) throw err;
      });
    return () => ac.abort();
    // card 以內容比較（cardKey）：同一組 id 不重抓
  }, [chartId, cardKey, attempt]);

  if (!card) {
    return (
      <section className="source-cards" aria-label="出處" data-state="empty">
        <Text type="supporting" color="secondary" display="block">
          出處：AI 引用斷語時，原文、來源與授權會列在這裡。目前還沒有引用。
        </Text>
      </section>
    );
  }
  const topic = TOPICS.find((t) => t.id === card.topic)?.name ?? card.topic;
  const sources = load.kind === 'ready' ? [...new Map(load.cards.map((c) => [c.source.id, c.source])).values()] : [];
  const hasNi = load.kind === 'ready' && load.cards.some((c) => c.niContent);
  return (
    <section className="source-cards" aria-label="出處" data-state={load.kind}>
      <div className="source-cards-head">
        <Text weight="medium">出處・{topic}</Text>
        <Button label="關閉出處" size="sm" variant="ghost" onClick={onClose} />
      </div>
      {load.kind === 'loading' && (
        <Text type="supporting" color="secondary" display="block">
          正在載入出處…
        </Text>
      )}
      {load.kind === 'failed' && (
        <div className="source-cards-failed">
          <Text type="supporting" display="block">
            {load.message}
          </Text>
          <Button label="重試" size="sm" variant="secondary" onClick={() => setAttempt((n) => n + 1)} />
        </div>
      )}
      {load.kind === 'ready' && (
        <ol className="source-card-list">
          {load.cards.map((c) => (
            <li key={c.key} className="source-card" data-testid={TID.sourceCard} data-ni={c.niContent || undefined}>
              <p className="source-card-text">{lightMarkdown(c.text)}</p>
              <p className="source-card-meta">
                <span>{CATEGORY_LABEL[c.category]}</span>
                <span data-testid={TID.cardLicense}>
                  <LicenseParts parts={licenseLabel(c.license, c.nc)} />
                </span>
                {c.niContent && <Badge label="倪海廈內容・禁止商用" variant="warning" />}
                {c.ncFree && <Badge label="已換成去倪師版本" variant="neutral" />}
              </p>
            </li>
          ))}
        </ol>
      )}
      {load.kind === 'ready' && (
        <div className="source-cards-foot" data-testid={TID.sourceCardsFoot}>
          {/* 圖譜檔的 attribution 字串是給管線看的（夾英文與內部說明），畫面只取資料集名稱與授權；作者與連結在頁尾「資料來源」 */}
          {sources.map((s) => (
            <Text key={s.id} type="supporting" color="secondary" display="block">
              來源：<SourceName dataset={s.name} />，<LicenseLabel spdx={s.license} />。作者與連結見頁尾「資料來源」。
            </Text>
          ))}
          {hasNi && (
            <Text type="supporting" color="secondary" display="block">
              標示「倪海廈內容」的單元{NI_CONTENT_NOTICE}
            </Text>
          )}
        </div>
      )}
    </section>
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
      {failure && <Banner data-testid={TID.chatBanner} status={FAILURE_TONE[failure.kind]} title={failureText(failure)} description={failure.kind === 'run-error' ? `代碼：${failure.code}` : undefined} />}
      {!failure && quotaHint && <Banner data-testid={TID.chatBanner} status="warning" title={quotaHint} />}
      <SourceCards chartId={chartId} card={chat.sourceCard} onClose={chat.closeSourceCard} />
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
