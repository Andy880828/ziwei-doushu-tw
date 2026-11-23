// Claude 串流事件 → AG-UI 1.0 事件。純轉接器：不做 IO，只把收到的事件交給 emit。
// 由 P0 探針（data/derived/probes/ag-ui-loop/src/translate.ts）移植；對應關係見檔尾的對照表。
import type Anthropic from "@anthropic-ai/sdk";
import { EventType, type Event, type TokenUsage } from "@ag-ui/core";

type Emit = (event: Event) => void;
type OpenBlock = { kind: "text" } | { kind: "reasoning"; id: string } | { kind: "tool"; id: string } | { kind: "hidden" };

export class ClaudeToAgui {
  private messageId = "";
  private readonly open = new Map<number, OpenBlock>();

  /**
   * @param hiddenTools 不對前端送出工具呼叫事件的工具（例如 ask_user：它的對外形式是中斷，不是工具卡）。
   * @param fallbackId  閘道沒有給 message id 時使用，避免兩次呼叫共用空字串當 id。
   */
  constructor(
    private readonly emit: Emit,
    private readonly hiddenTools: ReadonlySet<string>,
    private readonly fallbackId: () => string,
  ) {}

  push(ev: Anthropic.RawMessageStreamEvent): void {
    switch (ev.type) {
      case "message_start":
        this.messageId = ev.message.id || this.fallbackId();
        return;
      case "content_block_start": {
        const b = ev.content_block;
        if (b.type === "text") {
          // 同一則 Claude 訊息的每個文字區塊共用 messageId；規格允許關閉後以相同 id 重開，內容接續
          this.open.set(ev.index, { kind: "text" });
          this.emit({ type: EventType.TEXT_MESSAGE_START, messageId: this.messageId, role: "assistant" });
        } else if (b.type === "thinking") {
          const id = `${this.messageId}:r${ev.index}`;
          this.open.set(ev.index, { kind: "reasoning", id });
          this.emit({ type: EventType.REASONING_START, messageId: id });
          this.emit({ type: EventType.REASONING_MESSAGE_START, messageId: id, role: "reasoning" });
        } else if (b.type === "tool_use" && !this.hiddenTools.has(b.name)) {
          this.open.set(ev.index, { kind: "tool", id: b.id });
          this.emit({ type: EventType.TOOL_CALL_START, toolCallId: b.id, toolCallName: b.name, parentMessageId: this.messageId });
        } else {
          // redacted_thinking、隱藏工具、伺服器端工具：不對前端送事件，但原文仍完整留在後端的對話紀錄
          this.open.set(ev.index, { kind: "hidden" });
        }
        return;
      }
      case "content_block_delta": {
        const blk = this.open.get(ev.index);
        const d = ev.delta;
        if (!blk || blk.kind === "hidden") return;
        if (d.type === "text_delta" && blk.kind === "text" && d.text.length > 0) {
          this.emit({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: this.messageId, delta: d.text });
        } else if (d.type === "thinking_delta" && blk.kind === "reasoning" && d.thinking.length > 0) {
          this.emit({ type: EventType.REASONING_MESSAGE_CONTENT, messageId: blk.id, delta: d.thinking });
        } else if (d.type === "input_json_delta" && blk.kind === "tool" && d.partial_json.length > 0) {
          this.emit({ type: EventType.TOOL_CALL_ARGS, toolCallId: blk.id, delta: d.partial_json });
        }
        // signature_delta 不外送：簽章只對後端有意義，thinking 區塊由後端原樣保存
        return;
      }
      case "content_block_stop":
        this.close(ev.index);
        return;
      default:
        return; // message_delta／message_stop：用量由 finalMessage 取
    }
  }

  /** 串流中斷時把還開著的項目關掉，讓後面可以合法送出結束事件。 */
  closeAll(): void {
    for (const index of [...this.open.keys()]) this.close(index);
  }

  private close(index: number): void {
    const blk = this.open.get(index);
    this.open.delete(index);
    if (!blk) return;
    if (blk.kind === "text") this.emit({ type: EventType.TEXT_MESSAGE_END, messageId: this.messageId });
    else if (blk.kind === "reasoning") {
      this.emit({ type: EventType.REASONING_MESSAGE_END, messageId: blk.id });
      this.emit({ type: EventType.REASONING_END, messageId: blk.id });
    } else if (blk.kind === "tool") this.emit({ type: EventType.TOOL_CALL_END, toolCallId: blk.id });
  }
}

/**
 * Claude 的用量 → AG-UI 的記帳方式。
 * Claude 把快取讀寫列在 input_tokens「旁邊」，AG-UI 要求 inputTokens 是含快取的總數，所以要加回去。
 * 沒回報的欄位保持缺席，不補 0（缺席＝沒資料，0＝量到零）。
 */
export function toTokenUsage(model: string, u: Anthropic.Usage): TokenUsage {
  const read = u.cache_read_input_tokens ?? undefined;
  const write = u.cache_creation_input_tokens ?? undefined;
  const inputTokens = u.input_tokens + (read ?? 0) + (write ?? 0);
  const reasoning = u.output_tokens_details?.thinking_tokens ?? undefined;
  return {
    provider: "anthropic",
    model,
    inputTokens,
    outputTokens: u.output_tokens,
    totalTokens: inputTokens + u.output_tokens,
    ...(read !== undefined ? { cachedInputTokens: read } : {}),
    ...(write !== undefined ? { cacheWriteInputTokens: write } : {}),
    ...(reasoning !== undefined ? { reasoningTokens: reasoning } : {}),
  };
}

// 對照表（Claude → AG-UI）
//   message_start                      → 不送事件；取 message.id 當這則 assistant 訊息的 messageId
//   content_block_start  text          → TEXT_MESSAGE_START {messageId, role: assistant}
//   content_block_delta  text_delta    → TEXT_MESSAGE_CONTENT {delta}
//   content_block_start  thinking      → REASONING_START + REASONING_MESSAGE_START {role: reasoning}
//   content_block_delta  thinking_delta→ REASONING_MESSAGE_CONTENT {delta}
//   content_block_delta  signature_delta → 不送
//   content_block_start  tool_use      → TOOL_CALL_START {toolCallId: tool_use.id, toolCallName, parentMessageId}
//   content_block_delta  input_json_delta → TOOL_CALL_ARGS {delta: partial_json}
//   content_block_stop                 → 對應的 *_END（thinking 另加 REASONING_END）
//   後端執行完的工具                    → TOOL_CALL_RESULT {messageId: 新 id, toolCallId, content}
//   message_delta.usage                → 累加後放進 RUN_FINISHED.usage／RUN_ERROR.usage
