// 解讀欄頂端的命盤總覽：骨架（盤面事實）立即出現、匿名也有；已登入且額度可用者第一次打開已保存的盤會自動生成白話。
// 放在 TalkSection 之外：對話面板不在（匿名、沒保存、載入中）時總覽照樣能看，固定追問則停用（useChat().ask 是 null）。
// 狀態（useOverview）在 TalkProvider：這個元件跨 60rem 或手機 sheet 關掉時會卸載，生成中的串流不能跟著被中止。
import type {Dispatch, SetStateAction} from 'react';
import {Link} from '@astryxdesign/core/Link';
import {OVERVIEW_GENERATED_SECTIONS} from '@ziwei/contracts';
import {OverviewView} from '../a2ui/OverviewView';
import {useAuth} from '../account/auth';
import {ASK_ADMIN_TEXT, aiBlockedText} from '../api/account';
import {focusPalace} from '../chart/board-state';
import {GATE_EXPIRED_TEXT} from '../api/client';
import type {BoardState} from '../chart/board-state';
import type {ChartSession} from '../chart-session';
import {TID} from '../testids';
import {useChat, useTalk} from '../agent/TalkProvider';
import type {RunProblem} from './use-overview';

/** ask-admin 不寫在這裡：那一句依帳號的額度狀態從 QUOTA_STATUS_TEXT 取（A0 審計 W18，全站同一個說法） */
const PROBLEM_TEXT: Record<Exclude<RunProblem['kind'], 'ask-admin'>, string> = {
  'retry-later': '白話暫時生成不了，請稍後再試。已經寫好的段落都保留著。',
  'sign-in': '登入已經失效，請重新登入。',
  'gate-expired': GATE_EXPIRED_TEXT,
};

interface Props {
  session: ChartSession;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
}

export function OverviewPanel({session, board, setBoard}: Props) {
  const {auth, quota} = useAuth();
  const blocked = aiBlockedText(quota) ?? ASK_ADMIN_TEXT;
  const signedIn = auth.kind === 'loading' ? null : auth.kind === 'signed-in';
  const ov = useTalk().overview;
  const {ask} = useChat();
  const saved = session.saved?.id ?? null;
  const allSkeleton = ov.model !== null && ov.model.sections.every((s) => s.id === 'year' || s.state === 'skeleton');
  const canRegenerate = signedIn === true && saved !== null && ov.source === 'account' && !ov.running;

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
      {ov.model && (
        <OverviewView
          model={ov.model}
          chart={session.chart}
          chartId={saved}
          metas={ov.metas}
          pending={ov.pending}
          focusPalace={board.focusPalace}
          ask={ask}
          canRegenerate={canRegenerate}
          onFocusSection={(p) => setBoard((s) => ({...focusPalace(s, p), sanfang: p}))}
          onRegenerate={(sec) => ov.regenerate([sec])}
        />
      )}
    </section>
  );
}
