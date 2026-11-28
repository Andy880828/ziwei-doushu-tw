// 命盤總覽的狀態：取骨架與已存的白話、第一次自動生成、單段重生。
//
// 資料從哪來：
//   - 已登入且命盤已保存 → GET /charts/:id/overview（骨架加已存的白話，讀取時才判斷 stale）；
//     回應的 autoGenerate 是「這張盤沒有任何一列、而且這個帳號現在可以呼叫 AI」，為真就自動送一次 POST run（每個畫面實例一次）。
//   - 其餘（匿名、已登入但還沒保存、GET 失敗）→ 用排盤請求再排一次，只取回應的 overview 骨架（零 LLM）。
//     session 沒有留 overview 欄位，而 chart-session.tsx 不在這張單的可改範圍，所以多一個排盤請求。
// 生成中：每段完成後端就送一份整份的 ACTIVITY_SNAPSHOT；一段在這一輪「還沒更新」（generatedAt 沒變）就是 pending。
// 一輪結束後再 GET 一次，讓畫面對齊後端存的版本（stale 與失敗分類以後端為準）。
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {OVERVIEW_GENERATED_SECTIONS} from '@ziwei/contracts';
import type {OverviewSectionId, OverviewSectionMeta} from '@ziwei/contracts';
import {fetchOverview} from '../api/account';
import {computeChart} from '../api/client';
import type {ChartSession} from '../chart-session';
import {parseOverview} from '../a2ui/overview';
import type {OverviewModel} from '../a2ui/overview';
import {runOverview} from './run-overview';
import type {RunResult} from './run-overview';

/** 資料來源：account＝後端存的（可能有白話）；local＝只有骨架 */
export type OverviewSource = 'account' | 'local';

/** 生成沒成功時使用者看到的分類（分類軸是「現在該做什麼」） */
export type RunProblem =
  | {kind: 'ask-admin'; code: string | null}
  | {kind: 'retry-later'; code: string | null}
  | {kind: 'sign-in'}
  | {kind: 'gate-expired'};

export interface OverviewState {
  status: 'loading' | 'ready' | 'failed';
  model: OverviewModel | null;
  metas: ReadonlyMap<OverviewSectionId, OverviewSectionMeta>;
  source: OverviewSource;
  running: boolean;
  pending: ReadonlySet<OverviewSectionId>;
  problem: RunProblem | null;
  /** 後端說這張盤現在可以自動生成（不論這個畫面有沒有送出） */
  autoGenerate: boolean;
}

export interface UseOverview extends OverviewState {
  /** 重生指定段落（只有 OVERVIEW_GENERATED_SECTIONS；year 段沒有白話，型別上就擋掉） */
  regenerate: (sections: readonly (typeof OVERVIEW_GENERATED_SECTIONS)[number][]) => void;
  retryLoad: () => void;
}

/** 開串流前被擋下或串流結束的結果 → 使用者看到的分類；成功回 null */
export function problemOf(r: RunResult): RunProblem | null {
  switch (r.kind) {
    case 'finished':
    case 'aborted':
      return null;
    case 'rejected':
      if (r.status === 401) return {kind: 'sign-in'};
      // 409 是「已經有一輪在跑／已經生成過」：不是使用者能處理的問題，重新讀一次就對齊
      if (r.status === 409) return null;
      if (r.status === 403) return {kind: 'ask-admin', code: r.code};
      return {kind: 'retry-later', code: r.code};
    case 'run-error':
      return {kind: 'retry-later', code: r.code};
    case 'server-error':
      return {kind: 'retry-later', code: String(r.status)};
    case 'network-error':
      return {kind: 'retry-later', code: null};
    case 'gate-redirect':
      return {kind: 'gate-expired'};
  }
}

const toMetaMap = (list: readonly OverviewSectionMeta[]): Map<OverviewSectionId, OverviewSectionMeta> => new Map(list.map((m) => [m.section, m]));

interface Props {
  session: ChartSession;
  /** 已登入（auth 還在查時不要呼叫：傳 null 代表先別動） */
  signedIn: boolean | null;
}

/**
 * 這個分頁裡已經自動生成過的盤（模組層級，不放在元件裡）。視窗寬度跨過窄版門檻時，桌機解讀欄與手機抽屜是兩棵不同的元件樹，
 * 總覽會卸載重掛；放在 useRef 會在重掛後忘記，又送一次 run（P7-W11a e2e 實測，被後端 409 overview_exists 擋下，但前端不該靠它）。
 */
const AUTO_RAN = new Set<string>();
/** 只給測試用：每個測試前清掉，避免同一個 chartId 在測試之間互相影響 */
export function resetAutoRanForTests(): void {
  AUTO_RAN.clear();
}

export function useOverview({session, signedIn}: Props): UseOverview {
  const chartId = session.saved?.id ?? null;
  const [operations, setOperations] = useState<unknown>(null);
  const [metas, setMetas] = useState<ReadonlyMap<OverviewSectionId, OverviewSectionMeta>>(new Map());
  const [status, setStatus] = useState<OverviewState['status']>('loading');
  const [source, setSource] = useState<OverviewSource>('local');
  const [autoGenerate, setAutoGenerate] = useState(false);
  const [running, setRunning] = useState(false);
  const [pending, setPending] = useState<ReadonlySet<OverviewSectionId>>(new Set());
  const [problem, setProblem] = useState<RunProblem | null>(null);
  const [attempt, setAttempt] = useState(0);
  const runAc = useRef<AbortController | null>(null);
  const metasRef = useRef(metas);
  metasRef.current = metas;

  useEffect(() => () => runAc.current?.abort(), []);

  const apply = useCallback((ops: unknown, list: readonly OverviewSectionMeta[]) => {
    setOperations(ops);
    setMetas(toMetaMap(list));
  }, []);

  /** 一輪：pending 在每份快照裡扣掉「generatedAt 已經變了」的段落 */
  const run = useCallback(
    async (id: string, sections: readonly OverviewSectionId[] | undefined): Promise<void> => {
      const targets = sections ?? OVERVIEW_GENERATED_SECTIONS;
      const before = new Map([...metasRef.current].map(([k, m]) => [k, m.generatedAt]));
      runAc.current?.abort();
      const ac = new AbortController();
      runAc.current = ac;
      setRunning(true);
      setProblem(null);
      setPending(new Set(targets));
      const result = await runOverview(id, {
        ...(sections ? {sections} : {}),
        signal: ac.signal,
        onSnapshot: (s) => {
          apply(s.operations, s.sections);
          setPending((p) => new Set([...p].filter((t) => s.sections.find((m) => m.section === t)?.generatedAt === before.get(t))));
        },
      });
      if (ac.signal.aborted) return;
      setRunning(false);
      setPending(new Set());
      setProblem(problemOf(result));
      // 對齊後端存的版本（stale、失敗分類以後端為準）；失敗就保留畫面上已有的
      const fresh = await fetchOverview(id, {signal: ac.signal}).catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return null;
        throw e;
      });
      if (fresh?.kind === 'response') {
        apply(fresh.response.operations, fresh.response.sections);
        setAutoGenerate(fresh.response.autoGenerate);
      }
    },
    [apply],
  );

  useEffect(() => {
    if (signedIn === null) return;
    const ac = new AbortController();
    setStatus('loading');
    const loadLocal = async (): Promise<void> => {
      const out = await computeChart(session.request, {signal: ac.signal});
      if (out.kind === 'response' && out.response.kind === 'chart') {
        setSource('local');
        setAutoGenerate(false);
        apply(out.response.overview, []);
        setStatus('ready');
      } else setStatus('failed');
    };
    void (async () => {
      if (signedIn && chartId !== null) {
        const out = await fetchOverview(chartId, {signal: ac.signal});
        if (out.kind === 'response') {
          setSource('account');
          apply(out.response.operations, out.response.sections);
          setAutoGenerate(out.response.autoGenerate);
          setStatus('ready');
          if (out.response.autoGenerate && !AUTO_RAN.has(chartId)) {
            AUTO_RAN.add(chartId);
            void run(chartId, undefined);
          }
          return;
        }
        // 取不到帳號版（例如圖譜沒載入的 503）：退回只有骨架，不讓整個總覽消失
      }
      await loadLocal();
    })().catch((err: unknown) => {
      if (!(err instanceof DOMException && err.name === 'AbortError')) throw err;
    });
    return () => ac.abort();
  }, [chartId, signedIn, session.request, attempt, apply, run]);

  const model = useMemo(() => (operations === null ? null : parseOverview(operations)), [operations]);
  const regenerate = useCallback(
    (sections: readonly (typeof OVERVIEW_GENERATED_SECTIONS)[number][]) => {
      if (chartId !== null) void run(chartId, sections);
    },
    [chartId, run],
  );
  const retryLoad = useCallback(() => setAttempt((n) => n + 1), []);
  return {status, model, metas, source, running, pending, problem, autoGenerate, regenerate, retryLoad};
}
