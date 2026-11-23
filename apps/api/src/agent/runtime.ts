// AI 端點的執行期設定：閘道客戶端、模型別名、單價表，以及閘道傳輸層的觀測。
//
// 閘道設定（LLM_GATEWAY_URL／LLM_GATEWAY_KEY／LLM_MODEL_MAIN）缺少時 API 照樣啟動（帳號、命盤不需要 AI），
// 只有 AI 端點回 503 ai_unavailable，並在啟動時寫一行 warn 說缺什麼。
import diagnostics_channel from "node:diagnostics_channel";
import type Anthropic from "@anthropic-ai/sdk";
import { createGatewayClient, readAgentConfig, type AgentOptions, type PriceTable } from "@ziwei/agent";
import type { Logger } from "../logging/logger.ts";

/** 一輪的上限。數值的理由寫在旁邊；改了要重估單輪最高花費（maxLlmCalls × maxTokens 的輸出價）。 */
export const RUN_LIMITS = {
  /** 單次呼叫的輸出上限（含 thinking）。解讀要求精簡，8k 足夠；撞到上限會以 RUN_ERROR stop_max_tokens 結束 */
  maxTokens: 8_000,
  /** 一輪之內最多幾次 LLM 呼叫：讀盤＋幾次指盤＋回答，實測一般 2–4 次，留一倍餘裕 */
  maxLlmCalls: 8,
  effort: "medium",
} as const satisfies Pick<AgentOptions, "maxTokens" | "maxLlmCalls" | "effort">;

export interface AgentRuntime {
  client: Anthropic;
  model: string;
  prices: PriceTable;
}

export type AgentRuntimeResult = { kind: "ready"; runtime: AgentRuntime } | { kind: "unconfigured"; reason: string };

/** 讀閘道設定。缺必填值回 unconfigured（reason 是給 log 的中文說明，不含金鑰）。 */
export function loadAgentRuntime(env: NodeJS.ProcessEnv, log: Logger): AgentRuntimeResult {
  let cfg;
  try {
    cfg = readAgentConfig(env);
  } catch (err) {
    return { kind: "unconfigured", reason: err instanceof Error ? err.message : String(err) };
  }
  observeGatewayTransport(new URL(cfg.gateway.baseURL).origin, log.child("gateway-transport"));
  if (!(cfg.model in cfg.prices)) {
    log.warn("單價表沒有主要模型的單價：串流呼叫的花費會記成「未知」，額度帳本不會扣款", { model: cfg.model });
  }
  return { kind: "ready", runtime: { client: createGatewayClient(cfg.gateway), model: cfg.model, prices: cfg.prices } };
}

let observing = false;

/**
 * 閘道請求在 undici 層怎麼結束。取消的證據是「該請求以 AbortError 結束」，不是 socket 有沒有關：
 * 閘道是 HTTP/2，取消只重置那一條串流，socket 留在連線池（AGENTS.md「AG-UI」，P0 實測關閉次數是 0）。
 * 只記錯誤名稱，不記錯誤訊息與網址。
 */
function observeGatewayTransport(origin: string, log: Logger): void {
  if (observing) return;
  observing = true;
  diagnostics_channel.subscribe("undici:request:error", (m) => {
    const { request, error } = m as { request: { origin?: string | URL }; error: Error };
    if (String(request.origin) !== origin) return;
    if (error.name === "AbortError") log.info("閘道請求已取消", { errorName: error.name });
    else log.warn("閘道請求在傳輸層失敗", { errorName: error.name });
  });
}
