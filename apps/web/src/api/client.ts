// 前端呼叫後端 API 的唯一入口：base URL、錯誤分類、回應驗證都在這裡決定。
//
// base URL：
//   - 預設 `/api`（同源）。開發時 Vite 把 `/api/*` 代理到 127.0.0.1:3100 並去掉 `/api` 前綴（見 vite.config.ts）；
//     正式部署時由反向代理做同樣的事。
//   - 建置時設 VITE_API_BASE_URL 可以改成別的位置（例如 https://api.example.com）。跨網域時後端要另外開 CORS，目前沒有。
import {computeChartResponseSchema} from '@ziwei/contracts';
import type {ComputeChartRequest, ComputeChartResponse} from '@ziwei/contracts';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '');

export interface ApiFieldError {
  path: string;
  code: string;
  message: string;
}

/**
 * 呼叫的結果。分類軸是「使用者現在該做什麼」：
 *   response      拿到排盤結果（本身還要依 kind 分流：命盤／選重疊鐘點／修正輸入）
 *   invalid       400：輸入形狀不對，fields 指出欄位（前端驗證漏掉的才會走到這裡）
 *   rate-limited  429：等一下再試
 *   server-error  5xx：伺服器出錯，使用者能做的只有稍後再試
 *   bad-response  伺服器回了不認得的東西（前後端版本不一致），同樣只能稍後再試
 *   network-error 連不上：檢查網路後重試
 */
export type ApiOutcome<T> =
  | {kind: 'response'; response: T}
  | {kind: 'invalid'; fields: ApiFieldError[]}
  | {kind: 'rate-limited'; retryAfterSeconds: number | null}
  | {kind: 'server-error'; status: number}
  | {kind: 'bad-response'; status: number}
  | {kind: 'network-error'};

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

function parseRetryAfter(raw: string | null): number | null {
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.ceil(n) : null;
}

function fieldsOf(body: unknown): ApiFieldError[] {
  if (typeof body !== 'object' || body === null) return [];
  const error = (body as {error?: unknown}).error;
  if (typeof error !== 'object' || error === null) return [];
  const fields = (error as {fields?: unknown}).fields;
  if (!Array.isArray(fields)) return [];
  return fields.filter(
    (f): f is ApiFieldError =>
      typeof f === 'object' && f !== null && typeof f.path === 'string' && typeof f.code === 'string' && typeof f.message === 'string',
  );
}

/** POST /charts/compute。signal 用來在使用者重送時取消上一筆。 */
export async function computeChart(
  request: ComputeChartRequest,
  options: {signal?: AbortSignal; fetchImpl?: FetchLike} = {},
): Promise<ApiOutcome<ComputeChartResponse>> {
  const doFetch: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  let res: Response;
  try {
    res = await doFetch(`${API_BASE}/charts/compute`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(request),
      ...(options.signal ? {signal: options.signal} : {}),
    });
  } catch (err) {
    // 使用者自己取消的不算斷線，交給呼叫端忽略
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return {kind: 'network-error'};
  }

  if (res.status === 429) return {kind: 'rate-limited', retryAfterSeconds: parseRetryAfter(res.headers.get('Retry-After'))};
  if (res.status >= 500) return {kind: 'server-error', status: res.status};

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return {kind: 'bad-response', status: res.status};
  }
  if (res.status === 400) return {kind: 'invalid', fields: fieldsOf(body)};
  if (res.status !== 200) return {kind: 'bad-response', status: res.status};

  // 跨信任邊界：用契約的 schema 驗形狀，驗不過就當成版本不一致，不把半懂的資料畫上盤
  const parsed = computeChartResponseSchema.safeParse(body);
  if (!parsed.success) {
    console.error('排盤 API 回應不符合 @ziwei/contracts 的 schema', parsed.error.issues);
    return {kind: 'bad-response', status: res.status};
  }
  return {kind: 'response', response: parsed.data};
}
