// AG-UI 端點的輸入驗證。不合法一律 HTTP 400、不開串流。兩段：
//   1. 官方 JSON Schema（@ziwei/agent/contract 的 checkRunAgentInput）：形狀合不合 AG-UI 1.0 規格。
//   2. 本服務自己的限制：id 長度、user 訊息只收純文字、長度上限、不含 NUL（jsonb 不收 \u0000，見 migration 0001）。
import type { RunAgentInput } from "@ag-ui/core";
import { checkRunAgentInput } from "@ziwei/agent/contract";
import { ApiError, type FieldError } from "../http/errors.ts";

/** 一則 user 訊息的字數上限。解讀對話不需要長文；也是單輪輸入花費的上限之一 */
export const USER_MESSAGE_MAX_CHARS = 4_000;
const ID_MAX = 200;

const invalid = (fields: FieldError[]): ApiError => new ApiError(400, "invalid_run_agent_input", "AI 請求的格式不正確", fields);

/** ajv 的錯誤字串是「/instance/path keyword: ...」：取路徑與 keyword，訊息換成中文（ajv 原文是英文）。 */
function schemaField(problem: string): FieldError {
  const m = /^(\S+) (\w+):/u.exec(problem);
  const path = m ? m[1]!.replace(/^\//u, "").replaceAll("/", ".") || "(root)" : "(root)";
  return { path, code: m ? `schema_${m[2]}` : "schema", message: "不符合 AG-UI 1.0 RunAgentInput 規格" };
}

export function parseRunInput(body: unknown): RunAgentInput {
  const problems = checkRunAgentInput(body);
  if (problems.length > 0) throw invalid(problems.map(schemaField));
  const raw = body as RunAgentInput;
  const fields: FieldError[] = [];
  for (const k of ["threadId", "runId"] as const) {
    if (raw[k].length === 0 || raw[k].length > ID_MAX) fields.push({ path: k, code: "length", message: `長度要在 1–${ID_MAX} 個字元之間` });
  }
  raw.messages.forEach((m, i) => {
    if (m.role !== "user") return; // 其他角色的內容一律不採信，也就不驗
    if (m.id.length === 0 || m.id.length > ID_MAX) fields.push({ path: `messages.${i}.id`, code: "length", message: `長度要在 1–${ID_MAX} 個字元之間` });
    if (typeof m.content !== "string") {
      fields.push({ path: `messages.${i}.content`, code: "unsupported_content", message: "只接受純文字訊息" });
      return;
    }
    if (m.content.trim().length === 0) fields.push({ path: `messages.${i}.content`, code: "empty", message: "訊息不可空白" });
    if ([...m.content].length > USER_MESSAGE_MAX_CHARS) fields.push({ path: `messages.${i}.content`, code: "too_long", message: `訊息最多 ${USER_MESSAGE_MAX_CHARS} 個字` });
    if (m.content.includes("\u0000")) fields.push({ path: `messages.${i}.content`, code: "nul_char", message: "訊息含有不允許的控制字元" });
  });
  if (fields.length > 0) throw invalid(fields);
  // tools／context 在線上是選填，型別要求一定有；前端工具本服務不支援（AGENTS.md「AG-UI」），一律不用
  return { ...raw, tools: raw.tools ?? [], context: raw.context ?? [] };
}

/** 新 thread 要從 state.chartId 知道綁哪張盤；不是 uuid 就是 400（是 uuid 但不是你的，由呼叫端回 404）。 */
export function chartIdFromState(state: unknown): string {
  const id = (state as { chartId?: unknown } | null | undefined)?.chartId;
  if (typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(id)) return id.toLowerCase();
  throw invalid([{ path: "state.chartId", code: "required", message: "新對話要在 state.chartId 指定命盤 id" }]);
}
