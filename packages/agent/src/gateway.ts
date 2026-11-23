// LiteLLM 閘道客戶端：官方 @anthropic-ai/sdk，baseURL 指向閘道根網址。
// 對應 AGENTS.md「LLM」一節的實測（P0 探針 data/derived/probes/llm-smoke）：
//   - maxRetries 固定 0：重試會讓同一次呼叫計費多次，而額度帳本只記一筆。是否重試由 LiteLLM 與上層決定。
//   - 模型名稱是 LiteLLM 的別名，從設定取（LLM_MODEL_MAIN），程式碼不寫模型字面值。
//   - 請求追蹤用回應標頭 x-litellm-call-id（經 LiteLLM 時 SDK 的 request id 是空的）。
//   - 錯誤只取 HTTP 狀態、error.type、error.code 來分類；閘道的原始訊息（401 會帶出金鑰片段與金鑰雜湊）
//     不進 log、不進回傳值。
import Anthropic from "@anthropic-ai/sdk";
import { parsePriceTable, type PriceTable } from "./cost.ts";

export const CALL_ID_HEADER = "x-litellm-call-id";


export interface GatewayConfig {
  /** 閘道根網址，不帶 /v1（SDK 會自己接 /v1/messages）。 */
  baseURL: string;
  apiKey: string;
  /** 單次 HTTP 請求的逾時（毫秒）。 */
  timeoutMs: number;
}

export interface AgentConfig {
  gateway: GatewayConfig;
  /** 主要對話模型的 LiteLLM 別名。 */
  model: string;
  /** 各模型別名的單價；沒列到的模型算出來的花費是「未知」，不是 0。 */
  prices: PriceTable;
}

/**
 * 從環境變數讀設定。必填：LLM_GATEWAY_URL、LLM_GATEWAY_KEY、LLM_MODEL_MAIN。
 * 選填：LLM_PRICE_TABLE（JSON，格式見 cost.ts 的 parsePriceTable）、LLM_TIMEOUT_MS（預設 120000）。
 * 不讀 .env：載入 .env 是應用程式進入點的事（apps/api 的 config.ts）。
 */
export function readAgentConfig(env: NodeJS.ProcessEnv): AgentConfig {
  const baseURL = env.LLM_GATEWAY_URL?.trim().replace(/\/+$/u, "");
  const apiKey = env.LLM_GATEWAY_KEY?.trim();
  const model = env.LLM_MODEL_MAIN?.trim();
  if (!baseURL) throw new Error("環境變數 LLM_GATEWAY_URL 未設定（LiteLLM 閘道根網址）");
  if (!apiKey) throw new Error("環境變數 LLM_GATEWAY_KEY 未設定（LiteLLM virtual key）");
  if (!model) throw new Error("環境變數 LLM_MODEL_MAIN 未設定（主要對話模型的 LiteLLM 別名）");
  if (/\/v1$/u.test(baseURL)) throw new Error("LLM_GATEWAY_URL 不要帶 /v1：SDK 會自己接 /v1/messages");
  const timeoutRaw = env.LLM_TIMEOUT_MS?.trim();
  const timeoutMs = timeoutRaw ? Number(timeoutRaw) : 120_000;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) throw new Error(`LLM_TIMEOUT_MS 必須是正整數（毫秒），目前是「${timeoutRaw ?? ""}」`);
  const priceRaw = env.LLM_PRICE_TABLE?.trim();
  const prices = priceRaw ? parsePriceTable(priceRaw) : {};
  return { gateway: { baseURL, apiKey, timeoutMs }, model, prices };
}

/** 建立閘道客戶端。fetch 只給測試替換（錄好的串流夾具）；正式路徑用 Node 內建 fetch。 */
export function createGatewayClient(cfg: GatewayConfig, opts: { fetch?: typeof fetch } = {}): Anthropic {
  return new Anthropic({
    baseURL: cfg.baseURL,
    apiKey: cfg.apiKey,
    authToken: null,
    maxRetries: 0,
    timeout: cfg.timeoutMs,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
  });
}

/**
 * 閘道錯誤的分類，軸是「誰該做什麼」：
 *   configuration    金鑰無效（401）或模型不在這把 key 的允許清單（403）→ 管理員要修設定；使用者重試沒用
 *   bad-request      請求不合法（400）→ 程式錯誤，要修程式；使用者重試沒用
 *   rate-limited     429 → 稍後再試
 *   unavailable      5xx、連線失敗、逾時 → 稍後再試
 *   unknown          其他 → 看 log 的 status／type／code
 * 內部原因（status、type、code、callId）另外帶著，只給 log 用；不含閘道的原始訊息。
 */
export type GatewayErrorCategory = "configuration" | "bad-request" | "rate-limited" | "unavailable" | "unknown";

export interface GatewayErrorInfo {
  category: GatewayErrorCategory;
  status: number | null;
  /** 閘道回的 error.type（例：token_not_found_in_db、key_model_access_denied、invalid_request_error）。 */
  type: string | null;
  /** 閘道回的 error.code（LiteLLM 常放 HTTP 狀態的字串）。 */
  code: string | null;
  /** SDK 的錯誤類別名稱（例：AuthenticationError、APIConnectionTimeoutError）。 */
  errorClass: string;
  callId: string | null;
}

const asString = (v: unknown): string | null => (typeof v === "string" ? v : typeof v === "number" ? String(v) : null);

/** 只取狀態、error.type、error.code。err.message 與 err.error.error.message 一律不讀。 */
export function classifyGatewayError(err: unknown): GatewayErrorInfo {
  const errorClass = err instanceof Error ? err.constructor.name : typeof err;
  if (err instanceof Anthropic.APIConnectionError) {
    // 含 APIConnectionTimeoutError；它們沒有 HTTP 回應
    return { category: "unavailable", status: null, type: null, code: null, errorClass, callId: null };
  }
  if (!(err instanceof Anthropic.APIError)) {
    return { category: "unknown", status: null, type: null, code: null, errorClass, callId: null };
  }
  // 閘道的錯誤本體有兩種外形：{error:{type,code,message}}（LiteLLM 自己擋的）與
  // {type:"error",error:{type,message}}（轉送上游的）。兩者的 error.type 都在 body.error 底下。
  const body = err.error as { error?: { type?: unknown; code?: unknown } } | undefined;
  const type = asString(body?.error?.type);
  const code = asString(body?.error?.code);
  const status = typeof err.status === "number" ? err.status : null;
  const callId = err.headers?.get(CALL_ID_HEADER) ?? null;
  let category: GatewayErrorCategory = "unknown";
  if (status === 401 || status === 403) category = "configuration";
  else if (status === 400 || status === 404 || status === 413 || status === 422) category = "bad-request";
  else if (status === 429) category = "rate-limited";
  else if (status !== null && status >= 500) category = "unavailable";
  return { category, status, type, code, errorClass, callId };
}
