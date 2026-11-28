// 打一次 POST /charts/:id/overview/run（AG-UI 事件，SSE），不碰 React。
//
// 為什麼不用 @ag-ui/client 的 HttpAgent：端點的 body 只收 {} 或 {sections}（strictObject），HttpAgent 一定會附
// threadId、messages、state 等欄位而被 400 擋下；而且總覽只用三種事件（RUN_STARTED／ACTIVITY_SNAPSHOT／RUN_FINISHED｜RUN_ERROR），
// 自己讀串流可以不下載那個 70 KB gzip 的 chunk（命盤頁的大小是有門檻的）。
//
// 事件是跨信任邊界的輸入：type 不認得就略過、ACTIVITY_SNAPSHOT 的 content 形狀不符就當成版本不一致（回報 run-error，不套用）。
// 每個 ACTIVITY_SNAPSHOT 是整份（replace），不是增量。
import {A2UI_SURFACE_ACTIVITY_TYPE} from '@ziwei/contracts';
import type {OverviewSectionId, OverviewSectionMeta} from '@ziwei/contracts';
import {sectionMetasOf} from '../api/account';
import {API_BASE, errorCodeOf, isGateRedirect} from '../api/client';

export interface OverviewSnapshot {
  operations: unknown;
  sections: OverviewSectionMeta[];
}

export type RunResult =
  | {kind: 'finished'}
  /** 串流裡的 RUN_ERROR；code 是後端的分類（llm_*、usage_record_failed、persist_failed…） */
  | {kind: 'run-error'; code: string}
  /** 開串流之前就被擋下（401／403／404／409／503…）；code 是後端的 error.code */
  | {kind: 'rejected'; status: number; code: string | null}
  | {kind: 'server-error'; status: number}
  | {kind: 'network-error'}
  /** 被閘門（Cloudflare Access）轉址擋下：驗證過期 */
  | {kind: 'gate-redirect'}
  | {kind: 'aborted'};

export interface RunOptions {
  /** 只重生這幾段；不給＝自動生成（該盤已有任何一列會被後端 409 overview_exists 擋下） */
  sections?: readonly OverviewSectionId[];
  signal?: AbortSignal;
  onSnapshot: (s: OverviewSnapshot) => void;
  fetchImpl?: (input: string, init: RequestInit) => Promise<Response>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** SSE 的一個事件區塊（空行分隔）→ data 的 JSON；不是 data 或不是 JSON 回 undefined */
function parseBlock(block: string): unknown {
  const data = block
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trimStart())
    .join('\n');
  if (data === '') return undefined;
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

export async function runOverview(chartId: string, o: RunOptions): Promise<RunResult> {
  const doFetch = o.fetchImpl ?? ((input, init) => fetch(input, init));
  let res: Response;
  try {
    res = await doFetch(`${API_BASE}/charts/${encodeURIComponent(chartId)}/overview/run`, {
      method: 'POST',
      redirect: 'manual',
      headers: {'Content-Type': 'application/json', Accept: 'text/event-stream'},
      body: JSON.stringify(o.sections === undefined ? {} : {sections: o.sections}),
      ...(o.signal ? {signal: o.signal} : {}),
    });
  } catch (err) {
    return err instanceof DOMException && err.name === 'AbortError' ? {kind: 'aborted'} : {kind: 'network-error'};
  }
  if (isGateRedirect(res)) return {kind: 'gate-redirect'};
  if (res.status >= 500 && res.status !== 503) return {kind: 'server-error', status: res.status};
  if (res.status !== 200) {
    let code: string | null = null;
    try {
      code = errorCodeOf(await res.json());
    } catch {
      // 沒有 JSON body：只留狀態碼
    }
    return res.status === 503 && code === null ? {kind: 'server-error', status: 503} : {kind: 'rejected', status: res.status, code};
  }
  if (res.body === null) return {kind: 'network-error'};

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let outcome: RunResult | null = null;
  let badSnapshot = false;
  const handle = (raw: unknown): void => {
    if (!isRecord(raw) || typeof raw.type !== 'string') return;
    if (raw.type === 'ACTIVITY_SNAPSHOT') {
      const content = raw.content;
      const sections = isRecord(content) ? sectionMetasOf(content.sections) : null;
      if (raw.activityType !== A2UI_SURFACE_ACTIVITY_TYPE || !isRecord(content) || sections === null) {
        console.error('總覽的 ACTIVITY_SNAPSHOT 形狀不符合 apps/api 的定義，沒有套用');
        badSnapshot = true;
        return;
      }
      o.onSnapshot({operations: content.a2ui_operations, sections});
    } else if (raw.type === 'RUN_FINISHED') outcome = {kind: 'finished'};
    else if (raw.type === 'RUN_ERROR') outcome = {kind: 'run-error', code: typeof raw.code === 'string' ? raw.code : 'unknown'};
  };
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      buf += decoder.decode(value, {stream: true}).replace(/\r\n/g, '\n');
      let at: number;
      while ((at = buf.indexOf('\n\n')) >= 0) {
        handle(parseBlock(buf.slice(0, at)));
        buf = buf.slice(at + 2);
      }
    }
  } catch (err) {
    return err instanceof DOMException && err.name === 'AbortError' ? {kind: 'aborted'} : {kind: 'network-error'};
  }
  // 串流在 RUN_FINISHED／RUN_ERROR 之前就斷了：當成連線中斷，不當成成功
  // 收到形狀不符的快照就不算成功：後到的 RUN_FINISHED 蓋不掉
  if (badSnapshot) return {kind: 'run-error', code: 'bad_snapshot'};
  return (outcome as RunResult | null) ?? {kind: 'network-error'};
}
