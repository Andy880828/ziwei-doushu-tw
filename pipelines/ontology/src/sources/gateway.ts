// 經 LiteLLM 呼叫 Claude（Messages API 原生格式）。
//
// 為什麼不用官方 @anthropic-ai/sdk：它不在 pipelines 的相依裡，而這個工作包不可改 pnpm-lock.yaml。
// 改用 Node 內建 fetch 直接打 `${LLM_GATEWAY_URL}/v1/messages`，行為對齊 AGENTS.md「LLM」一節：
//   - 不自動重試（相當於 SDK 的 maxRetries: 0）：重試會讓同一次呼叫計費多次；是否重來由呼叫端決定。
//   - 模型名稱是 LiteLLM 的別名，從環境變數取，不寫進程式碼。
//   - 閘道的錯誤訊息不原樣寫進 log（401 會帶出金鑰片段）：只取 HTTP 狀態、error.type、error.code。
//   - 請求追蹤用回應標頭 x-litellm-call-id；花費取 x-litellm-response-cost（非串流才有），同時保留 usage。
// 之後 pipelines 加了 SDK 相依，就把 callMessages 換成 SDK（baseURL 指向閘道根網址、maxRetries: 0），其餘不變。
import { existsSync } from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../manifest.ts";

export interface GatewayConfig {
  baseUrl: string;
  key: string;
  model: string;
}

/** 草稿用的模型別名放這個環境變數（例：claude-sonnet-5-5）。 */
export const DRAFT_MODEL_ENV = "NC_FREE_DRAFT_MODEL";

export function gatewayConfig(): GatewayConfig {
  const envFile = path.join(REPO_ROOT, ".env");
  if ((!process.env.LLM_GATEWAY_URL || !process.env.LLM_GATEWAY_KEY) && existsSync(envFile)) process.loadEnvFile(envFile);
  const baseUrl = process.env.LLM_GATEWAY_URL?.replace(/\/+$/u, "");
  const key = process.env.LLM_GATEWAY_KEY;
  const model = process.env[DRAFT_MODEL_ENV];
  if (!baseUrl) throw new Error("環境變數 LLM_GATEWAY_URL 未設定（repo 根目錄 .env 也沒有）");
  if (!key) throw new Error("環境變數 LLM_GATEWAY_KEY 未設定（repo 根目錄 .env 也沒有）");
  if (!model) throw new Error(`環境變數 ${DRAFT_MODEL_ENV} 未設定：請指定 LiteLLM 的模型別名`);
  return { baseUrl, key, model };
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export interface ContentBlock {
  type: string;
  text?: string;
  name?: string;
  input?: unknown;
}

export interface MessagesResult {
  content: ContentBlock[];
  stopReason: string | null;
  usage: Usage;
  /** x-litellm-response-cost（美元）；標頭不存在時是 null，不是 0。 */
  costUsd: number | null;
  callId: string | null;
}

/** 分類後的閘道錯誤：只帶狀態與分類碼，不帶閘道原始訊息。 */
export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly errorType: string | null,
    readonly errorCode: string | null,
    readonly callId: string | null,
  ) {
    super(`閘道回應 HTTP ${status}（type=${errorType ?? "?"} code=${errorCode ?? "?"} call_id=${callId ?? "?"}）`);
    this.name = "GatewayError";
  }
}

export async function callMessages(cfg: GatewayConfig, body: Record<string, unknown>, signal?: AbortSignal): Promise<MessagesResult> {
  const r = await fetch(`${cfg.baseUrl}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": cfg.key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: cfg.model, ...body }),
    signal: signal ?? null,
  });
  const callId = r.headers.get("x-litellm-call-id");
  const costHeader = r.headers.get("x-litellm-response-cost");
  const raw = await r.text();
  let j: unknown = null;
  try {
    j = JSON.parse(raw);
  } catch {
    j = null;
  }
  if (!r.ok) {
    const err = (j as { error?: { type?: unknown; code?: unknown } } | null)?.error;
    throw new GatewayError(r.status, typeof err?.type === "string" ? err.type : null, typeof err?.code === "string" || typeof err?.code === "number" ? String(err.code) : null, callId);
  }
  const o = j as { content?: ContentBlock[]; stop_reason?: string | null; usage?: Usage } | null;
  if (!o || !Array.isArray(o.content) || !o.usage) throw new GatewayError(r.status, "malformed_response", null, callId);
  const cost = costHeader === null ? null : Number(costHeader);
  return { content: o.content, stopReason: o.stop_reason ?? null, usage: o.usage, costUsd: cost !== null && Number.isFinite(cost) ? cost : null, callId };
}
