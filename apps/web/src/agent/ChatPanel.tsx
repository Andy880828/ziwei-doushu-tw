// 對話面板：AI 解讀的文字串流、思考摘要（預設收合）、小結卡、反問、取消、錯誤與額度提示。
// 工具步驟不列在畫面上（方向契約：不要 AI 自述的後台味）：進行中只有一顆呼吸的墨點，
// 結果由小結卡與盤上的花青落墨表現；步驟說明只留給報讀器（role=status 的 live region，只報最新一步）。
// 盤上的變化不在這裡畫：後端的 STATE_SNAPSHOT／STATE_DELTA 由 use-agent-chat 合併進命盤的 BoardState；
// 最新一張小結卡指到的宮位由 ChatScope（TalkProvider.tsx）寫進 BoardState.annotations（盤上的編號與卡上的編號是同一份資料）。
// 對話狀態、草稿都在 TalkProvider（useChat）；這個檔只有畫面：ChatThread（紀錄）與 ChatComposerBar（輸入框）。
import {useEffect, useRef, useState} from 'react';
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
import {focusPalace} from '../chart/board-state';
import {SHEET_QUERY} from '../chart/layout-query';
import {aiBlockedText} from '../api/account';
import {failureText} from './chat-state';
import type {Answer, ChatFailure, ChatItem, Segment} from './chat-state';
import {STARTER_CATEGORIES} from './starters';
import type {StarterCategoryId} from './starters';
import {describeTool} from './tool-labels';
import {useChat, useTalk} from './TalkProvider';
import type {AgentChat} from './use-agent-chat';
import type {TalkLoad} from './TalkProvider';
import {useAuth} from '../account/auth';
import type {AuthStatus} from '../account/auth';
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

/** 要使用者去找管理員、等開通或改變什麼的提示（warning 類）：沒有色塊與框，次要字色加一條淡墨線（W3-2a；整頁沒有卡片框） */
function TalkNotice({children}: {children: string}) {
  return (
    <p className="talk-notice" data-testid={TID.chatBanner} role="status">
      {children}
    </p>
  );
}

/**
 * 對話紀錄（P8 W1-1 由 ChatPanel 拆出）：童限提示、紀錄（起手問題、回答、反問、小結卡）、進行中的墨點、報讀器進度、橫幅。
 * 它自己不捲動：捲動容器是「問 AI」面板（TalkSection 的 AskPanel，欄內唯一的捲動容器）；這裡只讀 useChat() 的狀態。
 * 沒有可用的對話時不畫。
 */
export function ChatThread() {
  const {chat, chartId, chart, board, setBoard, quota} = useChat();
  if (chat === null || chartId === null) return null;
  const {phase, failure} = chat.state;
  const list = chat.state.items;
  const env: CardEnv = {chart, chartId, focus: board.focusPalace, canAsk: phase === 'idle', onFocusPalace: (p) => setBoard((b) => focusPalace(b, p)), onAsk: chat.send};
  const running = phase === 'running' || phase === 'cancelling';
  const quotaHint = aiBlockedText(quota);
  return (
    <div className="talk-chat" data-testid={TID.talkChat}>
      {board.timeLayer.layer === 'childhood' && (
        <Text type="supporting" color="secondary" display="block">
          目前看的是童限；AI 讀不到童限，會用本命盤回答。
        </Text>
      )}
      <div className="talk-log">
        <ChatMessageList align="top" isStreaming={running} emptyState={<Starters disabled={phase !== 'idle'} onAsk={chat.send} />}>
          {list.map((item) => (
            <ItemView key={item.id} item={item} env={env} canAnswer={phase === 'awaiting-answer'} onAnswer={chat.answer} />
          ))}
        </ChatMessageList>
        {running && <span className="talk-pending" data-testid={TID.talkPending} aria-hidden="true" />}
      </div>
      <p className="visually-hidden" role="status" data-testid={TID.talkProgress}>
        {progressText(list, running, chart.palaceNaming)}
      </p>
      {failure &&
        (FAILURE_TONE[failure.kind] === 'warning' ? (
          <TalkNotice>{failureText(failure)}</TalkNotice>
        ) : (
          <Banner data-testid={TID.chatBanner} status="error" title={failureText(failure)} description={failure.kind === 'run-error' ? `錯誤代碼（回報問題時請附上）：${failure.code}` : undefined} />
        ))}
      {!failure && quotaHint && <TalkNotice>{quotaHint}</TalkNotice>}
    </div>
  );
}

/**
 * 輸入框不能用時的原因；null＝能用。
 * 原因寫在 placeholder 上：停用的輸入框若不說為什麼，使用者只看到一條點不進去的線。
 */
export function composerBlockedText(auth: AuthStatus, chartId: string | null, load: TalkLoad): string | null {
  if (auth.kind === 'loading') return '正在確認登入狀態…';
  if (auth.kind === 'unavailable') return '暫時查不到登入狀態，AI 先不能用';
  if (auth.kind === 'anonymous') return '登入並保存命盤後就能問 AI';
  if (chartId === null) return '保存命盤後就能問 AI';
  if (load.kind === 'failed') return '對話紀錄載入失敗，到「問 AI」按重試';
  if (load.kind !== 'ready') return '正在載入對話紀錄…';
  return null;
}

/** 沒有可用的對話：輸入框畫出來但停用，placeholder 寫明原因（登入與載入狀態只在這條路徑上讀） */
function BlockedComposer() {
  const {chartId} = useChat();
  const {auth} = useAuth();
  const {load} = useTalk();
  return (
    <div className="talk-composer-bar" data-testid={TID.talkComposer}>
      <ChatComposer
        className="talk-composer"
        value=""
        onChange={noop}
        onSubmit={noop}
        isDisabled
        placeholder={composerBlockedText(auth, chartId, load) ?? '暫時不能問 AI'}
        elevation="none"
        sendButton={
          <button type="button" className="talk-send" disabled>
            送出
          </button>
        }
      />
    </div>
  );
}

const noop = () => {};

/**
 * 剛保存命盤、保存列消失後焦點要去哪（W3-2a）：
 *   兩欄（桌機）→ 輸入框，接著就能問；
 *   sheet（手機）→ 目前選中的大分頁。聚焦輸入框會讓 sheet 升到全高並彈出螢幕鍵盤（ChartViewScreen 的 onFocusCapture），
 *   使用者才剛按完保存，不該被鍵盤蓋掉剛出現的總覽。
 * from＝輸入框列裡的任一元素（送出鈕）。
 */
export function focusAfterSave(from: Element | null): void {
  if (!from) return;
  if (window.matchMedia(SHEET_QUERY).matches) {
    from.closest('.talk-column')?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    return;
  }
  from.closest('.talk-composer')?.querySelector<HTMLElement>('[contenteditable]')?.focus();
}

/**
 * 欄底固定的輸入框（P8 W1-1 由 ChatPanel 拆出、W1-2 搬到欄底）：不在任何捲動容器裡，兩個分頁下都看得到。
 * 在「看解讀」送出 → 經 ask 切到「問 AI」並捲到底。草稿在 ChatScope，跨兩欄/sheet 斷點 重掛也還在。
 * 掛上時問 ChatScope 一次要不要搶焦點（剛保存命盤時；重新整理、一般載入、跨兩欄/sheet 斷點 重掛都不搶）。
 */
function ActiveComposer({chat}: {chat: AgentChat}) {
  const {draft, setDraft, ask, takeComposerFocus} = useChat();
  // ChatComposer 不收 ref：從自己畫的送出鈕往上找到輸入框（不多包一層 DOM，畫面不變）
  const sendRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeComposerFocus()) focusAfterSave(sendRef.current);
    // 只在掛上（有對話可用）時問一次
  }, []);
  const {phase} = chat.state;
  const running = phase === 'running' || phase === 'cancelling';
  const composerDisabled = phase === 'awaiting-answer' || phase === 'cancelling';
  const submit = (v: string) => {
    if (v.trim().length === 0 || composerDisabled) return;
    (ask?.send ?? chat.send)(v.trim());
    setDraft('');
  };
  return (
    <div className="talk-composer-bar" data-testid={TID.talkComposer}>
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
            <button type="button" ref={sendRef} className="talk-send" data-stop="" disabled={phase === 'cancelling'} onClick={chat.cancel}>
              停止
            </button>
          ) : (
            <button type="button" ref={sendRef} className="talk-send" disabled={composerDisabled || draft.trim().length === 0} onClick={() => submit(draft)}>
              送出
            </button>
          )
        }
      />
    </div>
  );
}

/** 欄底的輸入框：有對話就是可用的輸入框，沒有（訪客、未保存、紀錄還在載）就是停用並說明原因 */
export function ChatComposerBar() {
  const {chat} = useChat();
  return chat === null ? <BlockedComposer /> : <ActiveComposer chat={chat} />;
}
