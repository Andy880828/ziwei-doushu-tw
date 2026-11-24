// 單次 LLM 呼叫（沒有工具、沒有多輪）：命盤總覽每段一次獨立呼叫（P7-W7a）用這支，agent 迴圈（loop.ts）不用。
//
// 與迴圈共用同一套規則（AGENTS.md「LLM」）：
//   - 串流呼叫（messages.stream），signal 傳給 SDK；斷線時 SDK 中止對閘道的請求。
//   - 串流沒有 x-litellm-response-cost 標頭：花費由 usage 依單價表算（resolveCallCost，同一個決定點），算不出來就是「未知」，不是 0。
//   - 只要拿到回應（不論成功、取消或失敗）就記一筆用量；recordUsage 丟出例外原樣往上丟（呼叫端決定要不要繼續花錢）。
//   - 閘道錯誤只取狀態、error.type、error.code（classifyGatewayError），不讀原始訊息（會帶金鑰片段）。
//   - 不開 thinking：結構化輸出用 output_config.format（json_schema），P1 實測經閘道可用、不開 thinking 也穩定。
import Anthropic from "@anthropic-ai/sdk";
import { resolveCallCost, type LlmCallRecord, type PriceTable } from "./cost.ts";
import { CALL_ID_HEADER, classifyGatewayError, type GatewayErrorInfo } from "./gateway.ts";
import { toTokenUsage } from "./translate.ts";

export interface SingleCallRequest {
  /** LiteLLM 模型別名（從設定取） */
  model: string;
  prices: PriceTable;
  system: string;
  /** 唯一一則使用者訊息 */
  user: string;
  maxTokens: number;
  /** output_config.format 的 json_schema；模型交出的文字是合乎它的 JSON（仍要由呼叫端以 zod 驗證：它管不到長度與數量） */
  jsonSchema: Record<string, unknown>;
}

export interface SingleCallDeps {
  client: Anthropic;
  signal: AbortSignal;
  /** 拿到回應就記一筆（見 cost.ts 的 toLedgerUsage）。丟出例外會原樣往上丟。 */
  recordUsage: (record: LlmCallRecord) => Promise<void>;
}

/**
 * complete  呼叫跑完：text 是全部文字區塊接起來（stopReason 不是 end_turn 時可能不完整，由呼叫端判斷）
 * failed    閘道或 SDK 的錯誤（已分類）；record 是 null＝沒有拿到回應（連線失敗、逾時）
 * aborted   signal 觸發（前端斷線）
 * 非 SDK 的例外（程式錯誤）原樣丟出。
 */
export type SingleCallOutcome =
  | { kind: "complete"; text: string; stopReason: string | null; record: LlmCallRecord; durationMs: number }
  | { kind: "failed"; error: GatewayErrorInfo; record: LlmCallRecord | null; durationMs: number }
  | { kind: "aborted"; record: LlmCallRecord | null; durationMs: number };

export async function callSingle(req: SingleCallRequest, deps: SingleCallDeps): Promise<SingleCallOutcome> {
  const { client, signal } = deps;
  const started = performance.now();
  const elapsed = (): number => Math.round(performance.now() - started);
  const stream = client.messages.stream(
    {
      model: req.model,
      max_tokens: req.maxTokens,
      system: req.system,
      output_config: { format: { type: "json_schema", schema: req.jsonSchema } },
      messages: [{ role: "user", content: req.user }],
    },
    { signal },
  );
  let msg: Anthropic.Message;
  try {
    // 不逐段轉送：結構化輸出要整段收齊才能驗證
    msg = await stream.finalMessage();
  } catch (err) {
    const response = stream.response ?? null;
    const aborted = signal.aborted;
    let record: LlmCallRecord | null = null;
    if (response) {
      // 已經連上閘道：這次呼叫可能已被計費，記一筆「未知花費」讓帳本看得見
      record = {
        litellmCallId: response.headers.get(CALL_ID_HEADER),
        requestedModel: req.model,
        responseModel: null,
        outcome: aborted ? "aborted" : "failed",
        stopReason: null,
        usage: null,
        cost: resolveCallCost({ headers: response.headers, usage: null, model: req.model, prices: req.prices }),
      };
      await deps.recordUsage(record);
    }
    if (aborted) return { kind: "aborted", record, durationMs: elapsed() };
    if (err instanceof Anthropic.AnthropicError) return { kind: "failed", error: classifyGatewayError(err), record, durationMs: elapsed() };
    throw err;
  }
  const response = stream.response ?? null;
  const record: LlmCallRecord = {
    litellmCallId: response?.headers.get(CALL_ID_HEADER) ?? null,
    requestedModel: req.model,
    responseModel: msg.model,
    outcome: "complete",
    stopReason: msg.stop_reason,
    usage: toTokenUsage(msg.model, msg.usage),
    cost: resolveCallCost({ headers: response?.headers ?? null, usage: msg.usage, model: req.model, prices: req.prices }),
  };
  await deps.recordUsage(record);
  if (signal.aborted) return { kind: "aborted", record, durationMs: elapsed() };
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return { kind: "complete", text, stopReason: msg.stop_reason, record, durationMs: elapsed() };
}
