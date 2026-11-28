// 解讀欄頂端的命盤總覽：骨架（盤面事實）立即出現、匿名也有；已登入且額度可用者第一次打開已保存的盤會自動生成白話。
// 放在 TalkSection 之外：對話面板不在（匿名、沒保存、載入中）時總覽照樣能看，固定追問則停用（useChat().ask 是 null）。
// 狀態（useOverview）在 TalkProvider：這個元件跨 60rem 或手機 sheet 關掉時會卸載，生成中的串流不能跟著被中止。
import {useRef} from 'react';
import type {Dispatch, KeyboardEvent, ReactNode, SetStateAction} from 'react';
import {Link} from '@astryxdesign/core/Link';
import {OVERVIEW_GENERATED_SECTIONS, OVERVIEW_SECTIONS} from '@ziwei/contracts';
import {OverviewView} from '../a2ui/OverviewView';
import {PALACE_TAB_NAME, SECTION_SHORT_NAME, sectionPanelId, sectionTabId} from '../a2ui/overview';
import {useAuth} from '../account/auth';
import {ASK_ADMIN_TEXT, aiBlockedText} from '../api/account';
import {focusPalace} from '../chart/board-state';
import {GATE_EXPIRED_TEXT} from '../api/client';
import type {BoardState} from '../chart/board-state';
import type {ChartSession} from '../chart-session';
import {TID} from '../testids';
import {useChat, useTalk} from '../agent/TalkProvider';
import type {TalkSectionTab} from '../agent/TalkProvider';
import type {RunProblem} from './use-overview';

/** ask-admin 不寫在這裡：那一句依帳號的額度狀態從 QUOTA_STATUS_TEXT 取（A0 審計 W18，全站同一個說法） */
const PROBLEM_TEXT: Record<Exclude<RunProblem['kind'], 'ask-admin'>, string> = {
  'retry-later': '白話暫時生成不了，請稍後再試。已經寫好的段落都保留著。',
  'sign-in': '登入已經失效，請重新登入。',
  'gate-expired': GATE_EXPIRED_TEXT,
};

/** 段落格的一格。state 是那一段現在的狀態（寫作中 pending／失敗 failed／過期 stale／其餘），拿不到那一段（總覽還在載）是 null */
interface Cell {
  id: TalkSectionTab;
  name: string;
  state: string | null;
  /** 面板有掛上才能 aria-controls */
  hasPanel: boolean;
}

/** 狀態只給報讀器的後綴；畫面上的標記由 overview.css 依 data-state 畫（形狀不同，不靠顏色） */
const STATE_SR_TEXT: Record<string, string> = {pending: '（寫作中）', failed: '（寫失敗）', stale: '（已過期）'};
const TAB_COLUMNS = 4;

/** 兩排四格的段落格：role=tablist，方向鍵（左右、上下、Home、End）移動並啟用，roving tabindex。八格都在欄內，不橫向捲動 */
function SectionTabs({cells, active, onSelect}: {cells: readonly Cell[]; active: TalkSectionTab; onSelect: (id: TalkSectionTab) => void}) {
  const refs = useRef(new Map<TalkSectionTab, HTMLButtonElement>());
  const go = (index: number) => {
    const to = cells[(index + cells.length) % cells.length]!;
    onSelect(to.id);
    refs.current.get(to.id)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const target =
      e.key === 'ArrowRight' ? index + 1
      : e.key === 'ArrowLeft' ? index - 1
      : e.key === 'ArrowDown' ? index + TAB_COLUMNS
      : e.key === 'ArrowUp' ? index - TAB_COLUMNS
      : e.key === 'Home' ? 0
      : e.key === 'End' ? cells.length - 1
      : null;
    if (target === null) return;
    e.preventDefault();
    go(target);
  };
  return (
    <div className="ov-tabs" role="tablist" aria-label="逐項看盤的段落">
      {cells.map((c, i) => (
        <button
          key={c.id}
          ref={(el) => {
            if (el) refs.current.set(c.id, el);
            else refs.current.delete(c.id);
          }}
          type="button"
          role="tab"
          id={sectionTabId(c.id)}
          className="ov-tab"
          aria-selected={c.id === active}
          aria-controls={c.hasPanel ? sectionPanelId(c.id) : undefined}
          tabIndex={c.id === active ? 0 : -1}
          data-section={c.id}
          data-state={c.state ?? undefined}
          onClick={() => onSelect(c.id)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          {c.name}
          {c.state !== null && STATE_SR_TEXT[c.state] !== undefined && <span className="visually-hidden">{STATE_SR_TEXT[c.state]}</span>}
        </button>
      ))}
    </div>
  );
}

interface Props {
  session: ChartSession;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  /** 「宮位」格的內容（PalaceDetail） */
  palace: ReactNode;
}

export function OverviewPanel({session, board, setBoard, palace}: Props) {
  const {auth, quota} = useAuth();
  const blocked = aiBlockedText(quota) ?? ASK_ADMIN_TEXT;
  const signedIn = auth.kind === 'loading' ? null : auth.kind === 'signed-in';
  const {overview: ov, section, setSection} = useTalk();
  const {ask} = useChat();
  const saved = session.saved?.id ?? null;
  const allSkeleton = ov.model !== null && ov.model.sections.every((s) => s.id === 'year' || s.state === 'skeleton');
  const canRegenerate = signedIn === true && saved !== null && ov.source === 'account' && !ov.running;

  const cells: Cell[] = [
    ...OVERVIEW_SECTIONS.map((def): Cell => {
      const m = ov.model?.sections.find((x) => x.id === def.id);
      return {id: def.id, name: SECTION_SHORT_NAME[def.id], state: m === undefined ? null : ov.pending.has(def.id) ? 'pending' : m.state, hasPanel: m !== undefined};
    }),
    {id: 'palace', name: PALACE_TAB_NAME, state: null, hasPanel: true},
  ];
  const activeMissing = ov.model !== null && !cells.some((c) => c.id === section && c.hasPanel);

  let note: {kind: string; text: string} | null = null;
  if (signedIn === false) note = {kind: 'guest', text: '登入後，AI 會把每一段寫成白話。'};
  else if (signedIn === true && saved === null) note = {kind: 'unsaved', text: '保存這張命盤後，AI 會把每一段寫成白話。'};
  else if (signedIn === true && ov.status === 'ready' && ov.source === 'local') note = {kind: 'local-fallback', text: '白話暫時載不下來，先顯示盤面事實。'};
  else if (signedIn === true && ov.status === 'ready' && allSkeleton && !ov.running && !ov.autoGenerate && ov.problem === null)
    note = {kind: 'no-ai', text: `白話還沒寫：${blocked}`};

  return (
    <section
      className="overview"
      data-testid={TID.overview}
      data-source={ov.source}
      data-status={ov.status}
      data-running={ov.running || undefined}
      aria-labelledby="overview-heading"
      aria-busy={ov.running || undefined}
    >
      {/* 面板標題不可叫「命盤總覽」（P7-W11c）：第一段的段名是「命格總覽」（@ziwei/contracts 決定），兩個名字緊挨著幾乎一樣 */}
      <h3 className="ov-heading" id="overview-heading">
        逐項看盤
      </h3>
      {ov.status === 'loading' && <p className="ov-status">正在準備總覽…</p>}
      {ov.status === 'failed' && (
        <p className="ov-status" data-testid={TID.overviewStatus} data-kind="failed">
          總覽暫時載不下來。
          <button type="button" className="card-retry ov-action" onClick={ov.retryLoad}>
            重試
          </button>
        </p>
      )}
      {note && (
        <p className="ov-status" data-testid={TID.overviewStatus} data-kind={note.kind}>
          {note.text}
          {note.kind === 'guest' && (
            <Link href="/account" data-testid={TID.overviewLogin} className="ov-login">
              登入或註冊
            </Link>
          )}
        </p>
      )}
      {ov.problem && (
        <p className="ov-status" data-testid={TID.overviewStatus} data-kind="problem" data-problem={ov.problem.kind} role="status">
          {ov.problem.kind === 'ask-admin' ? `白話寫不了：${blocked}` : PROBLEM_TEXT[ov.problem.kind]}
          {ov.problem.kind === 'retry-later' && canRegenerate && (
            <button
              type="button"
              className="card-retry ov-action"
              data-testid={TID.overviewRetry}
              onClick={() => ov.regenerate(OVERVIEW_GENERATED_SECTIONS.filter((s) => ov.metas.get(s)?.state !== 'ready'))}
            >
              再試一次
            </button>
          )}
        </p>
      )}
      <SectionTabs cells={cells} active={section} onSelect={setSection} />
      {ov.model && (
        <OverviewView
          model={ov.model}
          chart={session.chart}
          chartId={saved}
          metas={ov.metas}
          pending={ov.pending}
          focusPalace={board.focusPalace}
          active={section}
          ask={ask}
          canRegenerate={canRegenerate}
          onFocusSection={(p) => setBoard((s) => ({...focusPalace(s, p), sanfang: p}))}
          onRegenerate={(sec) => ov.regenerate([sec])}
        />
      )}
      {activeMissing && (
        <p className="ov-status" role="tabpanel" aria-labelledby={sectionTabId(section)}>
          這一段目前沒有內容。
        </p>
      )}
      <div id={sectionPanelId('palace')} role="tabpanel" aria-labelledby={sectionTabId('palace')} hidden={section !== 'palace'}>
        {palace}
      </div>
    </section>
  );
}
