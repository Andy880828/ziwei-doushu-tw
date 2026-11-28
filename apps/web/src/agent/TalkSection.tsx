// 命盤頁右側的 AI 解讀區：大分頁（看解讀／問 AI）、兩個分頁面板（欄內唯一的捲動容器），以及「問 AI」面板裡依登入、
// 保存與對話紀錄的載入狀態決定畫什麼的 TalkSection。
// 保存列（SaveBar，欄頂）管「登入、保存」；TalkSection 只管已保存的盤的對話紀錄載入中／載入失敗／對話（ChatThread）。
// 載入與對話本身都在 TalkProvider（解讀欄之上），這裡只畫，跨兩欄/sheet 斷點 重掛不重抓、不中斷。
import {useEffect, useRef, useState} from 'react';
import type {KeyboardEvent, ReactNode} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {NEW_ACCOUNT_AI_TEXT, saveChart} from '../api/account';
import {SESSION_EXPIRED_TEXT} from '../api/client';
import {outcomeText} from '../screens/form-helpers';
import {useAuth} from '../account/auth';
import type {AuthStatus} from '../account/auth';
import type {ChartSession} from '../chart-session';
import {useChartSession} from '../chart-session';
import {useRouter} from '../router';
import {ChatThread} from './ChatPanel';
import {useChat, useTalk} from './TalkProvider';
import type {TalkTab, TalkTextSize} from './TalkProvider';
import {TID} from '../testids';

/** 命盤名稱的上限（apps/api charts.controller.ts 的 nameSchema） */
const CHART_NAME_MAX = 60;
const DEFAULT_CHART_NAME = '未命名命盤';

/** 保存列的名稱欄與按鈕（已登入、命盤還沒保存）：存完 onSaved 先登記「焦點到輸入框」，再換掉 session，保存列隨即消失 */
function SaveForm({session, onSaved}: {session: ChartSession; onSaved: () => void}) {
  const {setSession} = useChartSession();
  const {replace} = useRouter();
  const {takeSaveFocus} = useTalk();
  const formRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 手機收起那一格按了「保存命盤，請 AI 解讀」：sheet 升高、名稱欄掛上後把焦點放進去（一次）
    if (takeSaveFocus()) formRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    // 只在掛上時問一次
  }, []);
  const [name, setName] = useState(session.nickname.trim() || DEFAULT_CHART_NAME);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    const out = await saveChart({name: name.trim(), profile: session.chart.profile, birth: session.request.birth});
    if (out.kind === 'response') {
      onSaved();
      setSession({...session, nickname: out.response.name, saved: {id: out.response.id, name: out.response.name}});
      replace(`/chart?id=${out.response.id}`);
      return;
    }
    if (out.kind === 'invalid') setError(out.fields.find((f) => f.path === 'name')?.message ?? '保存失敗：這張命盤的資料不符規定，請回排盤頁重新送出。');
    else if (out.kind === 'rejected' && out.status === 401) setError(SESSION_EXPIRED_TEXT);
    else setError(`保存失敗：${outcomeText(out)}`);
  };
  return (
    <div ref={formRef} className="save-form">
      <Text display="block">保存這張命盤，AI 就開始解讀。{NEW_ACCOUNT_AI_TEXT}</Text>
      <TextInput
        label="命盤名稱"
        value={name}
        onChange={(v) => setName(v.slice(0, CHART_NAME_MAX))}
        {...(error ? {status: {type: 'error' as const, message: error}} : {})}
        onEnter={() => void save()}
      />
      <Button label="保存命盤" variant="primary" isDisabled={name.trim().length === 0} clickAction={save} />
    </div>
  );
}

/** 已保存的盤：對話紀錄的載入狀態（TalkProvider 載入）→ 畫面 */
function SavedTalk() {
  const {load, retryLoad} = useTalk();
  if (load.kind === 'loading' || load.kind === 'none') {
    return (
      <Text type="supporting" color="secondary" display="block">
        正在載入對話紀錄…
      </Text>
    );
  }
  if (load.kind === 'failed') {
    return (
      <div className="talk-gate">
        <Text display="block">對話紀錄載入失敗，請按重試。</Text>
        <Button label="重試" onClick={retryLoad} />
      </div>
    );
  }
  return <ChatThread />;
}

/**
 * 保存列（P8 W1-3）：欄頂、大分頁之下、捲動容器之外，不論在哪個分頁都看得到、按得到。「讓 AI 解讀」要做的第一件事只在這裡說一次。
 *   訪客          → 登入或註冊（帶 talkGuest）
 *   登入、沒保存  → 名稱欄＋保存命盤
 *   登入狀態還在查／查不到 → 一句狀態（查不到可重試）；命盤照常可看
 *   已保存的登入使用者 → 不渲染（對話紀錄載入中／失敗在「問 AI」面板裡，TalkSection）
 */
export function SaveBar({session}: {session: ChartSession}) {
  const {auth, refresh} = useAuth();
  const {markJustSaved} = useTalk();
  if (auth.kind === 'loading') {
    return (
      <div className="save-bar" data-testid={TID.saveBar} data-kind="loading">
        <Text type="supporting" color="secondary" display="block">
          正在確認登入狀態…
        </Text>
      </div>
    );
  }
  if (auth.kind === 'unavailable') {
    return (
      <div className="save-bar" data-testid={TID.saveBar} data-kind="unavailable">
        <Text display="block">登入狀態載入失敗，AI 解讀先不能用；命盤照常可看。請按重試。</Text>
        <Button label="重試" onClick={refresh} />
      </div>
    );
  }
  if (auth.kind === 'anonymous') {
    return (
      <div className="save-bar" data-testid={TID.saveBar} data-kind="guest">
        <div data-testid={TID.talkGuest} className="save-bar-guest">
          <Text display="block">登入後保存命盤，AI 才能解讀。{NEW_ACCOUNT_AI_TEXT}</Text>
          <Link href="/account" className="talk-guest-link">
            登入或註冊
          </Link>
        </div>
        <Text type="supporting" color="secondary" display="block">
          看盤不用登入。
        </Text>
      </div>
    );
  }
  if (session.saved !== null) return null;
  return (
    <div className="save-bar" data-testid={TID.saveBar} data-kind="unsaved">
      <SaveForm session={session} onSaved={markJustSaved} />
    </div>
  );
}

/** 「問 AI」面板的內容：已保存且已登入的盤才有對話；其餘不能對話的原因與下一步在欄頂的保存列與輸入框的說明，這裡只留一句空狀態 */
export function TalkSection({session}: {session: ChartSession}) {
  const {auth} = useAuth();
  if (auth.kind !== 'signed-in' || session.saved === null) {
    return (
      <Text type="supporting" color="secondary" display="block">
        對話會出現在這裡。
      </Text>
    );
  }
  return <SavedTalk />;
}

/** 兩個分頁面板的 id：分頁的 aria-controls 指向它 */
const PANEL_ID: Record<TalkTab, string> = {read: 'talk-panel-read', ask: 'talk-panel-ask'};

const TALK_TABS: readonly {id: TalkTab; label: string}[] = [
  {id: 'read', label: '看解讀'},
  {id: 'ask', label: '問 AI'},
];

/**
 * 大分頁「看解讀｜問 AI」：自己寫的 role=tablist（左右鍵、Home、End 移動並啟用，roving tabindex，aria-controls 指向面板）。
 * 不用 Astryx 的 TabList：實測 0.7.17：同一份程式用它的 TabList 命盤頁 chunk 是 64.75 KB gzip，自己寫是 60.01（差 4.7），兩個分頁不值這個價錢；
 * 段落格（OverviewPanel 的 SectionTabs）也是自己寫的同一套行為。
 * 「問 AI」上的墨點：回答進行中是 running，使用者不在「問 AI」時回答結束是 unread（回到「問 AI」就清掉）。
 * 墨點是 aria-hidden：報讀器的進度已由對話區的 role=status 報，不在分頁名稱裡多加字。
 */
export function TalkTabs({peek}: {peek?: {onPick: () => void}} = {}) {
  const {tab, setTab} = useTalk();
  const {chat, unread} = useChat();
  const refs = useRef(new Map<TalkTab, HTMLButtonElement>());
  const phase = chat?.state.phase;
  const dot = phase === 'running' || phase === 'cancelling' ? 'running' : unread ? 'unread' : null;
  const go = (index: number) => {
    const to = TALK_TABS[(index + TALK_TABS.length) % TALK_TABS.length]!;
    setTab(to.id);
    refs.current.get(to.id)?.focus();
  };
  const pick = (id: TalkTab) => {
    setTab(id);
    peek?.onPick();
  };
  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const target = e.key === 'ArrowRight' ? index + 1 : e.key === 'ArrowLeft' ? index - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TALK_TABS.length - 1 : null;
    if (target === null) return;
    e.preventDefault();
    go(target);
  };
  const tabs = (
    <div className="talk-tabs" role="tablist" aria-label="解讀欄">
      {TALK_TABS.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            if (el) refs.current.set(t.id, el);
            else refs.current.delete(t.id);
          }}
          type="button"
          role="tab"
          className="talk-tab"
          // 收起那一格（peek）沒有面板：沒有選中的一格、不指向面板（面板此時沒掛上），點了升到半高並切到那一格
          aria-selected={peek ? false : t.id === tab}
          {...(peek ? {} : {'aria-controls': PANEL_ID[t.id]})}
          tabIndex={peek || t.id === tab ? 0 : -1}
          onClick={() => pick(t.id)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          <span className="talk-tab-label">
            {t.label}
            {t.id === 'ask' && dot && <span className="talk-ask-dot" data-testid={TID.talkAskDot} data-state={dot} aria-hidden="true" />}
          </span>
        </button>
      ))}
    </div>
  );
  return tabs;
}

/** 手機收起那一格要不要顯示「保存命盤」主要按鈕：訪客與已登入但沒保存的盤要；其餘（已保存、登入狀態查不到）顯示兩個分頁 */
export function peekKind(auth: AuthStatus, session: ChartSession): 'save' | 'guest' | 'tabs' {
  if (auth.kind === 'anonymous') return 'guest';
  if (auth.kind === 'signed-in' && session.saved === null) return 'save';
  return 'tabs';
}

interface PeekBarProps {
  session: ChartSession;
  /** 升到半高（分頁與保存鈕都用） */
  onOpen: () => void;
  /** 右側的「展開」：鍵盤與報讀器的人不靠點分頁也展得開 */
  expand: {label: string; onClick: () => void};
}

/**
 * 手機 sheet 收起那一格（P8 W2-1）：只有一件最該做的事。
 *   還沒保存 → 「保存命盤，請 AI 解讀」（已登入：升到半高、焦點到名稱欄；訪客：去登入）
 *   已保存   → 「看解讀｜問 AI」兩個分頁本身（點了升到半高並切到那一格）
 * 其餘內容不掛上（狀態都在 TalkProvider，不丟東西）：收起時被截掉的半截內容不該拿得到焦點。
 */
export function PeekBar({session, onOpen, expand}: PeekBarProps) {
  const {auth} = useAuth();
  const {requestSaveFocus} = useTalk();
  const kind = peekKind(auth, session);
  return (
    <div className="talk-peek" data-testid={TID.talkPeek} data-kind={kind}>
      {kind === 'tabs' ? (
        <TalkTabs peek={{onPick: onOpen}} />
      ) : kind === 'guest' ? (
        <Button label="保存命盤，請 AI 解讀" variant="primary" size="lg" href="/account" data-testid={TID.talkPeekSave} />
      ) : (
        <Button
          label="保存命盤，請 AI 解讀"
          variant="primary"
          size="lg"
          data-testid={TID.talkPeekSave}
          onClick={() => {
            requestSaveFocus();
            onOpen();
          }}
        />
      )}
      <Button label={expand.label} size="sm" variant="ghost" onClick={expand.onClick} />
    </div>
  );
}

const TEXT_SIZES: readonly {id: TalkTextSize; label: string}[] = [
  {id: 'md', label: '標準'},
  {id: 'lg', label: '大'},
  {id: 'xl', label: '特大'},
];

/**
 * 解讀字級：標題列上一顆小小的「Aa」，點了才彈出「標準／大／特大」三個單選（role=menu＋menuitemradio，目前值 aria-checked）。
 * 不用 Astryx 的 DropdownMenu：實測它約 24 KB gzip（AccountMenu 為此特地延遲載入），三個選項不值這個價錢；
 * 這裡用瀏覽器原生 popover（light dismiss、Esc 關閉都是原生），位置由 JS 依觸發鈕算（top layer 不吃祖先的定位）。
 * 鍵盤：開啟後焦點落在目前值，上下／Home／End 移動焦點，Enter／Space 選取並關閉；Esc 或選取後焦點回觸發鈕（Esc 不再往上傳，sheet 不收）。
 * 選項字級固定標準字（popover 在 top layer，CSS 寫死 1rem，不跟著欄內字級放大）。
 */
export function TalkTextSizeMenu() {
  const {textSize, setTextSize} = useTalk();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = useRef(new Map<TalkTextSize, HTMLButtonElement>());
  const current = TEXT_SIZES.find((t) => t.id === textSize)!;
  // Astryx Button 沒有 title 屬性（它的 tooltip 是另一個元件）：直接寫在 DOM 上，滑過就看得到目前值
  useEffect(() => {
    trigger.current?.setAttribute('title', `解讀字級：${current.label}`);
  }, [current.label]);
  const place = () => {
    const t = trigger.current;
    const m = menu.current;
    if (!t || !m) return;
    const r = t.getBoundingClientRect();
    m.style.insetBlockStart = `${r.bottom + 4}px`;
    m.style.insetInlineEnd = `${Math.max(8, document.documentElement.clientWidth - r.right)}px`;
  };
  // Esc 只關選單、焦點回「Aa」（W3-2a）：手機 sheet 的 Esc 由 Astryx 的 layerStack 在 document 冒泡階段收，
  // 它看到 defaultPrevented 就讓步。所以在 document 捕獲階段先處理：preventDefault 同時擋掉瀏覽器原生的 popover 關閉請求，選單自己關。
  // 不掛在選單的 onKeyDown：選單剛開、焦點還沒移進去的那一瞬間（toggle 事件之前）按 Esc 不會經過選單。
  // openRef 在 showPopover 之前同步設起來（open state 要等 toggle 事件）。
  const openRef = useRef(false);
  useEffect(() => {
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || !openRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      menu.current?.hidePopover();
      // 瀏覽器關閉 popover 時會把焦點還給「開啟前的焦點」（sheet 或別的元素），不一定是「Aa」：明確放回
      trigger.current?.focus();
    };
    document.addEventListener('keydown', onEsc, true);
    return () => document.removeEventListener('keydown', onEsc, true);
  }, []);
  const toggle = () => {
    const m = menu.current;
    if (!m) return;
    if (open) m.hidePopover();
    else {
      place();
      openRef.current = true;
      m.showPopover();
    }
  };
  const onKeyDown = (e: KeyboardEvent, index: number) => {
    if (e.key === 'Tab') {
      menu.current?.hidePopover();
      return;
    }
    const target = e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TEXT_SIZES.length - 1 : null;
    if (target === null) return;
    e.preventDefault();
    items.current.get(TEXT_SIZES[(target + TEXT_SIZES.length) % TEXT_SIZES.length]!.id)?.focus();
  };
  return (
    <>
      <Button
        ref={trigger}
        label="Aa"
        aria-label="解讀字級"
        size="sm"
        variant="ghost"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      />
      <div
        ref={menu}
        popover="auto"
        role="menu"
        aria-label="解讀字級"
        className="talk-textsize-menu"

        onToggle={(e) => {
          const isOpen = (e as unknown as {newState: string}).newState === 'open';
          openRef.current = isOpen;
          setOpen(isOpen);
          if (isOpen) items.current.get(textSize)?.focus();
          // 關閉（Esc、點外面、選取）後焦點回觸發鈕；Safari 點按鈕不會給它焦點，所以不靠瀏覽器還原
          else if (!document.activeElement || document.activeElement === document.body || menu.current?.contains(document.activeElement)) trigger.current?.focus();
        }}
      >
        {TEXT_SIZES.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              if (el) items.current.set(t.id, el);
              else items.current.delete(t.id);
            }}
            type="button"
            role="menuitemradio"
            className="talk-textsize-item"
            aria-checked={t.id === textSize}
            tabIndex={t.id === textSize ? 0 : -1}
            onClick={() => {
              setTextSize(t.id);
              menu.current?.hidePopover();
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
    </>
  );
}

/** 往上找第一個真的會捲的祖先（含自己）：桌機是 .talk-panel 自己，手機是 BottomSheet 的捲動區 */
export function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let e: HTMLElement | null = el; e; e = e.parentElement) {
    const oy = getComputedStyle(e).overflowY;
    if (oy === 'auto' || oy === 'scroll') return e;
  }
  return null;
}

/**
 * 分頁面板。解讀欄內只有一個捲動容器：桌機是面板自己（talk.css 給高度與 overflow-y），手機是 BottomSheet 的捲動區（面板不捲）。
 * 兩個面板都一直掛著，非目前分頁只加 hidden：對話串流中切去「看解讀」不會斷。
 * 「問 AI」面板負責「新內容進來捲到底；使用者往上捲在看舊內容時不搶」，以及從「看解讀」送出問題後捲到底；
 * 捲動容器用 scrollerOf 在執行期找，桌機與手機同一套。手機兩個面板共用一個捲動區：切到「問 AI」捲到底、切到「看解讀」回頂端。
 */
export function TalkPanel({panel, children}: {panel: TalkTab; children: ReactNode}) {
  const {tab, askSeq} = useTalk();
  const {chat} = useChat();
  const ref = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement | null>(null);
  const pinned = useRef(true);
  const items = chat?.state.items;
  const follow = panel === 'ask' && tab === 'ask';
  const followRef = useRef(follow);
  followRef.current = follow;
  const toBottom = () => {
    const sc = scroller.current;
    if (sc) sc.scrollTop = sc.scrollHeight;
  };
  useEffect(() => {
    const el = ref.current;
    const sc = el ? scrollerOf(el) : null;
    scroller.current = sc;
    if (panel !== 'ask' || !sc) return;
    const on = () => {
      if (followRef.current) pinned.current = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 48;
    };
    sc.addEventListener('scroll', on, {passive: true});
    return () => sc.removeEventListener('scroll', on);
  }, [panel]);
  useEffect(() => {
    if (follow && pinned.current) toBottom();
  }, [follow, items]);
  useEffect(() => {
    if (panel !== 'ask' || askSeq === 0) return;
    pinned.current = true;
    toBottom();
  }, [panel, askSeq]);
  // 手機：兩個面板共用捲動區，換分頁時位置不能沿用上一個分頁的
  useEffect(() => {
    const el = ref.current;
    const sc = scroller.current;
    if (panel !== 'ask' || !el || !sc || sc === el) return;
    if (tab === 'ask') {
      pinned.current = true;
      toBottom();
    } else sc.scrollTop = 0;
  }, [panel, tab]);
  return (
    <div className="talk-panel" id={PANEL_ID[panel]} role="tabpanel" aria-label={panel === 'read' ? '看解讀' : '問 AI'} data-testid={TID.talkPanel} data-panel={panel} hidden={tab !== panel} ref={ref}>
      {children}
    </div>
  );
}
