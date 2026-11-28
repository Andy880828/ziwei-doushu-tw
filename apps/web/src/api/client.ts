// 前端呼叫後端 API 的唯一入口：base URL、錯誤分類、回應驗證都在這裡決定。
//
// base URL：
//   - 預設 `/api`（同源）。開發時 Vite 把 `/api/*` 代理到 127.0.0.1:3100 並去掉 `/api` 前綴（見 vite.config.ts）；
//     正式部署時由反向代理做同樣的事。
//   - 建置時設 VITE_API_BASE_URL 可以改成別的位置（例如 https://api.example.com）。跨網域時後端要另外開 CORS，目前沒有。
import {computeChartResponseSchema, lunarYearResponseSchema} from '@ziwei/contracts';
import type {ComputeChartRequest, ComputeChartResponse, LunarYearQuery, LunarYearResponse} from '@ziwei/contracts';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '');

export interface ApiFieldError {
  path: string;
  code: string;
  message: string;
}

/**
 * 呼叫的結果。分類軸是「使用者現在該做什麼」：
 *   response      拿到排盤結果（本身還要依 kind 分流：命盤／選重疊鐘點／修正輸入）
 *   invalid       400：輸入形狀不對，fields 指出欄位（前端驗證漏掉的才會走到這裡）
 *   rejected      401／403／404／409：伺服器看懂了請求但不做（沒登入、沒權限、不存在、衝突）；code 是後端的分類
 *   rate-limited  429：等一下再試
 *   server-error  5xx：伺服器出錯，使用者能做的只有稍後再試
 *   bad-response  伺服器回了不認得的東西（前後端版本不一致），同樣只能稍後再試
 *   network-error 連不上：檢查網路後重試
 *   gate-redirect 被前面的閘門（Cloudflare Access）轉址擋下：驗證過期，重新整理頁面
 */
export type ApiOutcome<T> =
  | {kind: 'response'; response: T}
  | {kind: 'invalid'; fields: ApiFieldError[]}
  | {kind: 'rejected'; status: number; code: string | null}
  | {kind: 'rate-limited'; retryAfterSeconds: number | null}
  | {kind: 'server-error'; status: number}
  | {kind: 'bad-response'; status: number}
  | {kind: 'network-error'}
  | {kind: 'gate-redirect'};

/**
 * 閘門（Cloudflare Access）session 過期的唯一說法。本專案的 api 從不回 3xx，所以收到轉址一定是前面的閘門擋下的；
 * 預設的 redirect: 'follow' 會因跨網域轉址讓 fetch 丟 TypeError，被誤分成「連不上」。各畫面一律取這句，不另寫字串。
 */
export const GATE_EXPIRED_TEXT = '登入驗證已過期，請重新整理頁面後再試。';

/**
 * 本站帳號 session 失效（api 回 401）的唯一說法。和閘門過期分開：使用者該做的事不同（這裡是重新登入，閘門是重新整理）。
 */
export const SESSION_EXPIRED_TEXT = '登入已經失效，請重新登入。';

/** redirect: 'manual' 時，被轉址的回應 type 是 opaqueredirect（status 0） */
export const isGateRedirect = (res: Response): boolean => res.type === 'opaqueredirect';

/** 後端錯誤格式的 code：給 AG-UI 這種「只能經 HttpAgent 回報 HTTP 錯誤」的路徑，把閘門轉址包成它看得懂的回應 */
export const GATE_REDIRECT_CODE = 'gate_redirect';

/**
 * 包一層 fetch：一律 redirect: 'manual'；遇到閘門轉址就換成 401＋GATE_REDIRECT_CODE 的合成回應（HttpAgent 無法表達 opaqueredirect）。
 * 分類看 code、不看狀態碼（chat-state.ts 的 failureFromHttp）。
 */
export function gateAwareFetch(base: FetchLike = (input, init) => fetch(input, init)): FetchLike {
  return async (input, init) => {
    const res = await base(input, {...init, redirect: 'manual'});
    if (!isGateRedirect(res)) return res;
    return new Response(JSON.stringify({error: {code: GATE_REDIRECT_CODE}}), {status: 401, headers: {'Content-Type': 'application/json'}});
  };
}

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

/** 後端錯誤格式 {error: {code}} 的 code；沒有就是 null */
export function errorCodeOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const error = (body as {error?: unknown}).error;
  if (typeof error !== 'object' || error === null) return null;
  const code = (error as {code?: unknown}).code;
  return typeof code === 'string' ? code : null;
}

const REJECTED_STATUSES = new Set([401, 403, 404, 409]);

export interface CallOptions {
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}

/** 只要有 safeParse 就行：web 不直接依賴 zod，schema 都來自 @ziwei/contracts（帳號類回應的 parser 在 api/account.ts） */
export interface Parser<T> {
  safeParse(input: unknown): {success: true; data: T} | {success: false; error: {issues: unknown}};
}

/**
 * 共用的呼叫與分類：網路、429、5xx、400、401／403／404／409、回應形狀（用 schema 驗）。
 * schema 為 null 表示成功時沒有 body（204）；okStatus 預設 200。
 */
export async function callApi<T>(
  path: string,
  init: RequestInit,
  schema: Parser<T> | null,
  label: string,
  options: CallOptions,
  okStatus: number = 200,
): Promise<ApiOutcome<T>> {
  const doFetch: FetchLike = options.fetchImpl ?? ((input, i) => fetch(input, i));
  let res: Response;
  try {
    res = await doFetch(`${API_BASE}${path}`, {...init, redirect: 'manual', ...(options.signal ? {signal: options.signal} : {})});
  } catch (err) {
    // 使用者自己取消的不算斷線，交給呼叫端忽略
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return {kind: 'network-error'};
  }

  if (isGateRedirect(res)) return {kind: 'gate-redirect'};
  if (res.status === 429) return {kind: 'rate-limited', retryAfterSeconds: parseRetryAfter(res.headers.get('Retry-After'))};
  if (res.status >= 500) return {kind: 'server-error', status: res.status};
  if (res.status === okStatus && schema === null) return {kind: 'response', response: undefined as T};

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return {kind: 'bad-response', status: res.status};
  }
  if (res.status === 400) return {kind: 'invalid', fields: fieldsOf(body)};
  if (REJECTED_STATUSES.has(res.status)) return {kind: 'rejected', status: res.status, code: errorCodeOf(body)};
  if (res.status !== okStatus || schema === null) return {kind: 'bad-response', status: res.status};

  // 跨信任邊界：用契約的 schema 驗形狀，驗不過就當成版本不一致，不把半懂的資料畫上畫面
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    console.error(`${label} 回應不符合 @ziwei/contracts 的 schema`, parsed.error.issues);
    return {kind: 'bad-response', status: res.status};
  }
  return {kind: 'response', response: parsed.data};
}

/** POST /charts/compute。signal 用來在使用者重送時取消上一筆。 */
export function computeChart(request: ComputeChartRequest, options: CallOptions = {}): Promise<ApiOutcome<ComputeChartResponse>> {
  return callApi(
    '/charts/compute',
    {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(request)},
    computeChartResponseSchema,
    '排盤 API',
    options,
  );
}

/** GET /calendar/lunar-years/:year。民國年的換算在後端做（query 的 era）；前端把使用者填的年份原樣送去。 */
export function fetchLunarYear(year: number, query: LunarYearQuery, options: CallOptions = {}): Promise<ApiOutcome<LunarYearResponse>> {
  const params = new URLSearchParams();
  if (query.profile !== undefined) params.set('profile', query.profile);
  if (query.era !== undefined) params.set('era', query.era);
  const qs = params.toString();
  return callApi(`/calendar/lunar-years/${year}${qs ? `?${qs}` : ''}`, {method: 'GET'}, lunarYearResponseSchema, '曆法 API', options);
}
