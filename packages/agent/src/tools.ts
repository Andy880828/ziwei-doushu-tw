// 工具框架。工具只有兩類：
//   - 後端工具（BackendTool）：在後端執行，可以改共享狀態；改了就由迴圈送 STATE_DELTA，同一輪內反映到畫面。
//     AI 指盤（聚焦宮位、四化路徑、三方四正、時間層、出處卡）與圖譜查詢都是這類，P3-3 才接上真的實作。
//   - 反問工具 ask_user：由本套件內建，對外形式是中斷（RUN_FINISHED 的 interrupt），不送 TOOL_CALL_* 事件。
// 不支援前端工具：規格規定前端工具的結果只能跨輪帶回，使用者在兩輪之間重整頁面，後端就卡在等結果（AGENTS.md「AG-UI」）。
import type Anthropic from "@anthropic-ai/sdk";
import type { Interrupt, JsonPatchOperation } from "@ag-ui/core";

/** 工具改了共享狀態：next 是改完的整份狀態，patch 是送給前端的 JSON Patch（兩者要一致，由工具負責）。 */
export interface StateChange<S> {
  next: S;
  patch: JsonPatchOperation[];
}

export interface ToolResult<S> {
  /** 給模型看的結果（同時以 TOOL_CALL_RESULT 送給前端）。查不到就明說查不到，不要回空字串。 */
  content: string;
  isError?: boolean;
  stateChange?: StateChange<S>;
}

export interface ToolContext<S> {
  state: Readonly<S>;
  signal: AbortSignal;
}

export interface BackendTool<S> {
  /** 給模型的工具定義。建議 strict: true（claude-sonnet-5-5 不接受強制 tool_choice，靠 strict 保證輸入合乎 schema）。 */
  definition: Anthropic.Tool;
  /** 丟出例外＝程式錯誤：這一輪以 RUN_ERROR（tool_failed）結束，不把例外訊息交給模型。 */
  run(input: unknown, ctx: ToolContext<S>): Promise<ToolResult<S>> | ToolResult<S>;
}

/** 共享狀態的處理方式由呼叫端注入；前端送來的 state 是跨信任邊界的輸入。 */
export interface StateAdapter<S> {
  /** 逐欄驗證前端送來的狀態；不合法的欄位退回預設值。corrected 為 true 時迴圈會送 STATE_SNAPSHOT 讓前端對齊。 */
  sanitize(raw: unknown): { state: S; corrected: boolean };
  /** 附加在這一輪最後一則使用者訊息末尾、給模型看的狀態描述；回 null 表示不附加。 */
  describe(state: S): string | null;
}

export const ASK_USER_TOOL = "ask_user";

export const askUserDefinition: Anthropic.Tool = {
  name: ASK_USER_TOOL,
  description: "需要使用者補充資訊才能繼續時呼叫。問題不要用一般文字提出，一律用這個工具；options 是讓使用者點選的選項。",
  strict: true,
  input_schema: {
    type: "object",
    properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } } },
    required: ["question", "options"],
    additionalProperties: false,
  },
};

/** ask_user 的 tool_use → AG-UI 中斷。中斷 id 由 tool_use id 決定，續跑時用它對回原本的工具呼叫。 */
export function interruptFromAskUser(toolUseId: string, input: unknown): Interrupt {
  const q = (input ?? {}) as { question?: unknown; options?: unknown };
  const options = Array.isArray(q.options) ? q.options.filter((o): o is string => typeof o === "string") : [];
  return {
    id: `int_${toolUseId}`,
    reason: ASK_USER_TOOL,
    message: typeof q.question === "string" ? q.question : "",
    responseSchema: {
      type: "object",
      properties: { answer: options.length > 0 ? { type: "string", enum: options } : { type: "string" } },
      required: ["answer"],
    },
  };
}
