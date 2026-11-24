// agent 迴圈：一輪（run）＝一次 HTTP 請求，其中可以有多次 LLM 呼叫。由 P0 探針 server.ts 的 runAgent 移植。
//
// 對話紀錄以後端為準（AGENTS.md「AG-UI」）：
//   - 輸入是後端保存的 Claude 原生訊息（thinking 區塊原樣）；前端送來的 messages 只取新的 user 訊息（以 id 去重），
//     assistant 與 tool 訊息一律不採信。
//   - 輸出不改輸入，只回「要依序附加的新訊息」與新的待答狀態，由呼叫端寫回資料庫。
//   - 多輪工具呼叫時，上一次回應的 content 整個原樣放回（含 thinking 與簽章），不可只取文字。
//
// 取消：signal 傳給 messages.stream()。signal 一觸發就不再送任何事件；半截的 assistant 訊息不附加。
import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { EventType, aggregateTokenUsage, contentToText, type Event, type Interrupt, type RunAgentInput, type TokenUsage } from "@ag-ui/core";
import { resolveCallCost, type LlmCallRecord, type PriceTable } from "./cost.ts";
import { CALL_ID_HEADER, classifyGatewayError } from "./gateway.ts";
import { ASK_USER_TOOL, activityMessageId, askUserDefinition, interruptFromAskUser, type BackendTool, type StateAdapter, type ToolActivity } from "./tools.ts";
import { ClaudeToAgui, toTokenUsage } from "./translate.ts";

/** 還沒被回答的反問；呼叫端要跟對話紀錄一起保存，下一輪原樣帶回。 */
export interface PendingInterrupt {
  toolUseId: string;
  interrupt: Interrupt;
}

/** 這一輪送出的一塊 activity，以及它屬於哪一次工具呼叫。 */
export interface EmittedActivity extends ToolActivity {
  toolUseId: string;
  messageId: string;
}

/** 後端保存的 thread。 */
export interface ThreadSnapshot {
  transcript: readonly Anthropic.MessageParam[];
  seenUserMessageIds: ReadonlySet<string>;
  pendingInterrupts: readonly PendingInterrupt[];
  /** 與待答反問同一則 assistant 訊息裡、已由後端答完的工具結果；要等反問答完才能一起送回 Claude。 */
  heldResults: readonly Anthropic.ToolResultBlockParam[];
}

/** 與 apps/api 的 Logger 相容的最小介面。閘道錯誤永遠只給 fields，不給錯誤物件（它的 message 帶金鑰片段）。 */
export interface AgentLogger {
  warn(msg: string, fields?: Record<string, string | number | boolean | null | undefined>): void;
  error(msg: string, err: unknown, fields?: Record<string, string | number | boolean | null | undefined>): void;
}

export interface AgentOptions {
  /** LiteLLM 模型別名（從設定取）。 */
  model: string;
  prices: PriceTable;
  system: string;
  maxTokens: number;
  effort: "low" | "medium" | "high";
  /** 一輪之內最多呼叫幾次 LLM；用完還在呼叫工具就以 RUN_ERROR（llm_call_limit）結束。 */
  maxLlmCalls: number;
}

export interface AgentDeps<S> {
  client: Anthropic;
  options: AgentOptions;
  tools: readonly BackendTool<S>[];
  state: StateAdapter<S>;
  /** 送出一個 AG-UI 事件（呼叫端負責編碼成 SSE）。 */
  emit: (event: Event) => void;
  /** 每次 LLM 呼叫拿到回應後記一筆用量（P3-3 接到額度帳本，見 cost.ts 的 toLedgerUsage）。丟出例外會讓這一輪以 RUN_ERROR 結束。 */
  recordUsage: (record: LlmCallRecord) => Promise<void>;
  logger: AgentLogger;
  signal: AbortSignal;
  /** 事件的 timestamp 來源；不給就不帶 timestamp（schema 允許省略）。 */
  now?: () => number;
  /** 閘道沒給 message id 時的替代 id。 */
  newId?: () => string;
}

/**
 * success     正常結束
 * interrupt   以反問中斷結束（含「上次的反問沒被回答，原樣再問一次」）
 * error       已送 RUN_ERROR；errorCode 是分類
 * aborted     前端斷線；沒有送結束事件
 */
export type AgentOutcome = "success" | "interrupt" | "error" | "aborted";

export interface AgentRunResult<S> {
  outcome: AgentOutcome;
  errorCode?: string;
  /** 依序附加到對話紀錄的新訊息。不含半截的 assistant 訊息。 */
  appendMessages: Anthropic.MessageParam[];
  /** 這一輪新採用的使用者訊息 id，加進 seenUserMessageIds。 */
  newUserMessageIds: string[];
  /** 取代 thread 原本的待答反問與暫存結果。 */
  pendingInterrupts: PendingInterrupt[];
  heldResults: Anthropic.ToolResultBlockParam[];
  /** 這一輪結束時的共享狀態。 */
  state: S;
  /** 這一輪每次 LLM 呼叫的用量紀錄（已交給 recordUsage）。 */
  calls: LlmCallRecord[];
  /**
   * 這一輪送出的 activity。它們不在 appendMessages 裡（那是給 Claude 的紀錄），呼叫端要另外保存，重整後才還原得出來。
   * 只含「所屬的 assistant 訊息已經進了 appendMessages」的那些：中途取消時，沒有對應 tool_use 的 activity 不會出現在這裡。
   */
  activities: EmittedActivity[];
}

export const RUN_ERROR_MESSAGE = "AI 解讀暫時無法使用。";

type Fields = Record<string, string | number | boolean | null | undefined>;

export async function runAgent<S>(input: RunAgentInput, thread: ThreadSnapshot, deps: AgentDeps<S>): Promise<AgentRunResult<S>> {
  const { client, options, signal, logger } = deps;
  const { threadId, runId } = input;
  const newId = deps.newId ?? ((): string => `msg_local_${randomUUID()}`);
  const send = (e: Event): void => {
    if (signal.aborted) return; // 斷線之後不送任何事件
    deps.emit(deps.now ? { ...e, timestamp: deps.now() } : e);
  };

  const append: Anthropic.MessageParam[] = [];
  const newUserMessageIds: string[] = [];
  const usage: TokenUsage[] = [];
  const calls: LlmCallRecord[] = [];
  const activities: EmittedActivity[] = [];
  let pendingInterrupts: PendingInterrupt[] = [...thread.pendingInterrupts];
  let heldResults: Anthropic.ToolResultBlockParam[] = [...thread.heldResults];
  // 前端送來的狀態是起點（使用者可能在兩輪之間自己點了別的宮位）；驗證後有出入，第 3 步送快照校正
  const sanitized = deps.state.sanitize(input.state);
  let state: S = sanitized.state;
  const usageField = (): { usage?: TokenUsage[] } => (usage.length > 0 ? { usage: aggregateTokenUsage(usage) } : {});
  const logFields = (extra: Fields = {}): Fields => ({ threadId, runId, ...extra });
  const result = (outcome: AgentOutcome, errorCode?: string): AgentRunResult<S> => ({
    outcome,
    ...(errorCode !== undefined ? { errorCode } : {}),
    appendMessages: append,
    newUserMessageIds,
    pendingInterrupts,
    heldResults,
    state,
    calls,
    activities,
  });
  const fail = (code: string): AgentRunResult<S> => {
    send({ type: EventType.RUN_ERROR, message: RUN_ERROR_MESSAGE, code, ...usageField() });
    return result("error", code);
  };

  send({ type: EventType.RUN_STARTED, threadId, runId, protocolVersion: "1.0" });

  // 1. 上一輪留下的反問：答案在 resume
  if (pendingInterrupts.length > 0) {
    const resume = new Map((input.resume ?? []).map((r) => [r.interruptId, r] as const));
    const stillOpen = pendingInterrupts.filter((p) => !resume.has(p.interrupt.id));
    if (stillOpen.length > 0) {
      // 規格：沒被回答的中斷不可當成放棄，也不可以成功結束。原樣再送一次，對話紀錄不動。
      send({ type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: "interrupt", interrupts: stillOpen.map((p) => p.interrupt) } });
      return result("interrupt");
    }
    const answers: Anthropic.ToolResultBlockParam[] = pendingInterrupts.map((p) => {
      const r = resume.get(p.interrupt.id);
      return {
        type: "tool_result",
        tool_use_id: p.toolUseId,
        content: r?.status === "resolved" ? JSON.stringify(r.payload ?? null) : "使用者沒有回答這個問題。",
      };
    });
    append.push({ role: "user", content: [...heldResults, ...answers] });
    pendingInterrupts = [];
    heldResults = [];
  }

  // 2. 新的使用者訊息（以 id 去重；assistant／tool 訊息一律不採信前端版本）
  const seen = new Set(thread.seenUserMessageIds);
  for (const m of input.messages) {
    if (m.role !== "user" || seen.has(m.id)) continue;
    seen.add(m.id);
    newUserMessageIds.push(m.id);
    append.push({ role: "user", content: contentToText(m.content) });
  }
  const lastRole = (append[append.length - 1] ?? thread.transcript[thread.transcript.length - 1])?.role;
  if (lastRole !== "user") return fail("no_new_input");

  // 3. 共享狀態
  if (sanitized.corrected) send({ type: EventType.STATE_SNAPSHOT, snapshot: state });
  const described = deps.state.describe(state);
  if (described !== null) attachToLastUser(append, described);

  const toolsByName = new Map(deps.tools.map((t) => [t.definition.name, t] as const));
  if (toolsByName.has(ASK_USER_TOOL)) throw new Error(`工具名稱 ${ASK_USER_TOOL} 保留給內建的反問工具`);
  const toolDefs: Anthropic.Tool[] = [...deps.tools.map((t) => t.definition), askUserDefinition];
  const hidden: ReadonlySet<string> = new Set([ASK_USER_TOOL]);

  for (let call = 0; call < options.maxLlmCalls; call++) {
    const translator = new ClaudeToAgui(send, hidden, newId);
    const stream = client.messages.stream(
      {
        model: options.model,
        max_tokens: options.maxTokens,
        system: options.system,
        thinking: { type: "adaptive", display: "summarized" },
        output_config: { effort: options.effort },
        tools: toolDefs,
        messages: [...thread.transcript, ...append],
      },
      { signal },
    );
    let msg: Anthropic.Message;
    try {
      for await (const ev of stream) translator.push(ev);
      msg = await stream.finalMessage();
    } catch (err) {
      translator.closeAll(); // 斷線時 send 已經靜音，這行只在一般錯誤時真的送出 *_END
      const response = stream.response ?? null;
      const aborted = signal.aborted;
      if (response) {
        // 已經連上閘道：這次呼叫可能已被計費，記一筆「未知花費」讓帳本看得見
        const rec: LlmCallRecord = {
          litellmCallId: response.headers.get(CALL_ID_HEADER),
          requestedModel: options.model,
          responseModel: null,
          outcome: aborted ? "aborted" : "failed",
          stopReason: null,
          usage: null,
          cost: resolveCallCost({ headers: response.headers, usage: null, model: options.model, prices: options.prices }),
        };
        calls.push(rec);
        const recorded = await tryRecord(deps, rec, logFields);
        if (!recorded && !aborted) return fail("usage_record_failed");
      }
      if (aborted) return result("aborted");
      return failFromError(err);
    }

    const response = stream.response ?? null;
    const tokenUsage = toTokenUsage(msg.model, msg.usage);
    usage.push(tokenUsage);
    const rec: LlmCallRecord = {
      litellmCallId: response?.headers.get(CALL_ID_HEADER) ?? null,
      requestedModel: options.model,
      responseModel: msg.model,
      outcome: "complete",
      stopReason: msg.stop_reason,
      usage: tokenUsage,
      cost: resolveCallCost({ headers: response?.headers ?? null, usage: msg.usage, model: options.model, prices: options.prices }),
    };
    calls.push(rec);
    if (!(await tryRecord(deps, rec, logFields))) return fail("usage_record_failed");
    if (signal.aborted) return result("aborted");

    const assistant: Anthropic.MessageParam = { role: "assistant", content: msg.content }; // thinking 區塊原樣保存
    const hasToolUse = msg.content.some((b) => b.type === "tool_use");

    if (msg.stop_reason === "end_turn" || msg.stop_reason === "stop_sequence") {
      append.push(assistant);
      send({ type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: "success" }, ...usageField() });
      return result("success");
    }
    if (msg.stop_reason !== "tool_use") {
      // max_tokens、refusal 等：使用者已經看到這段文字，所以照樣附加；但含 tool_use 的訊息少了結果，
      // 附加進去會讓下一次呼叫不合法，只好不附加
      if (!hasToolUse) append.push(assistant);
      logger.warn("LLM 回應以非預期的原因停止", logFields({ stopReason: msg.stop_reason, hasToolUse }));
      return fail(`stop_${msg.stop_reason ?? "unknown"}`);
    }

    // 4. 執行工具。ask_user → 中斷；後端工具 → 執行、改狀態、送 STATE_DELTA 與結果
    const results: Anthropic.ToolResultBlockParam[] = [];
    const interrupts: PendingInterrupt[] = [];
    const emitted: EmittedActivity[] = []; // 這則 assistant 訊息的工具送出的 activity；訊息附加之後才算數
    for (const block of msg.content) {
      if (block.type !== "tool_use") continue;
      if (block.name === ASK_USER_TOOL) {
        interrupts.push({ toolUseId: block.id, interrupt: interruptFromAskUser(block.id, block.input) });
        continue;
      }
      const tool = toolsByName.get(block.name);
      let content: string;
      let isError: boolean;
      if (!tool) {
        content = `沒有名為「${block.name}」的工具。`;
        isError = true;
      } else {
        try {
          const r = await tool.run(block.input, { state, signal, toolUseId: block.id });
          content = r.content;
          isError = r.isError ?? false;
          if (r.stateChange) {
            state = r.stateChange.next;
            send({ type: EventType.STATE_DELTA, delta: r.stateChange.patch });
          }
          if (r.activity && !isError) {
            // 排在 STATE_DELTA 之後、TOOL_CALL_RESULT 之前：畫面先對齊狀態，再出現這塊內容
            const act: EmittedActivity = { toolUseId: block.id, messageId: activityMessageId(block.id), activityType: r.activity.activityType, content: r.activity.content };
            send({ type: EventType.ACTIVITY_SNAPSHOT, messageId: act.messageId, activityType: act.activityType, content: act.content, replace: true });
            emitted.push(act);
          }
        } catch (err) {
          if (signal.aborted) return result("aborted");
          logger.error("後端工具執行失敗", err, logFields({ tool: block.name, toolUseId: block.id }));
          return fail("tool_failed");
        }
      }
      if (signal.aborted) return result("aborted");
      send({ type: EventType.TOOL_CALL_RESULT, messageId: `tr_${block.id}`, toolCallId: block.id, content });
      results.push({ type: "tool_result", tool_use_id: block.id, content, is_error: isError });
    }

    append.push(assistant);
    activities.push(...emitted);
    if (interrupts.length > 0) {
      // 這一輪到此為止：反問以中斷結束；同一則訊息裡已答完的結果暫存，等反問答完一起送回
      pendingInterrupts = interrupts;
      heldResults = results;
      send({ type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: "interrupt", interrupts: interrupts.map((p) => p.interrupt) }, ...usageField() });
      return result("interrupt");
    }
    append.push({ role: "user", content: results });
  }
  logger.warn("一輪之內的 LLM 呼叫次數用完", logFields({ maxLlmCalls: options.maxLlmCalls }));
  return fail("llm_call_limit");

  function failFromError(err: unknown): AgentRunResult<S> {
    if (err instanceof Anthropic.AnthropicError) {
      // 閘道與 SDK 的錯誤：只記分類後的欄位，不記原始 message（會帶金鑰片段）
      const info = classifyGatewayError(err);
      logger.warn("LLM 呼叫失敗", logFields({ category: info.category, status: info.status, type: info.type, code: info.code, errorClass: info.errorClass, callId: info.callId }));
      return fail(`llm_${info.category}`);
    }
    logger.error("agent 迴圈發生非預期錯誤", err, logFields());
    return fail("internal_error");
  }
}

async function tryRecord<S>(deps: AgentDeps<S>, rec: LlmCallRecord, logFields: (extra?: Fields) => Fields): Promise<boolean> {
  try {
    await deps.recordUsage(rec);
    return true;
  } catch (err) {
    deps.logger.error("用量紀錄寫入失敗", err, logFields({ callId: rec.litellmCallId, costKind: rec.cost.kind }));
    return false;
  }
}

/** 把狀態描述附加在最後一則（這一輪新增的）使用者訊息末尾；這一輪沒有新的使用者訊息就另起一則。 */
function attachToLastUser(append: Anthropic.MessageParam[], text: string): void {
  const last = append[append.length - 1];
  if (!last || last.role !== "user") {
    append.push({ role: "user", content: [{ type: "text", text }] });
    return;
  }
  const blocks: Anthropic.ContentBlockParam[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
  blocks.push({ type: "text", text });
  append[append.length - 1] = { role: "user", content: blocks };
}
