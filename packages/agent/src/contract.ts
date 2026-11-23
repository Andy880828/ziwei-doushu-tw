// AG-UI 1.0 契約檢查（P0 探針 contract.ts 移植）。兩道互補、缺一不可：
//   - 形狀：官方 JSON Schema（spec/ag-ui-1.0/schema.json，釘在同目錄 COMMIT.txt 的 commit）。
//     schema 用 unevaluatedProperties，多一個欄位就不合格；但它看不到「END 沒有對應的 START」。
//   - 順序：@ag-ui/client 的 verifyEvents。它抓得到漏送的 *_END，卻看不到多出來的欄位。
// 以子路徑 @ziwei/agent/contract 匯出：apps/api 用 checkRunAgentInput 擋不合法的輸入（HTTP 400、不開串流），
// 測試用另外兩支驗事件。主進入點不 import 這支，避免 agent 迴圈被 ajv 與 client 拖著載入。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import { verifyEvents } from "@ag-ui/client";
import type { BaseEvent } from "@ag-ui/core";
import { from, lastValueFrom, toArray } from "rxjs";

const schemaPath = fileURLToPath(new URL("../spec/ag-ui-1.0/schema.json", import.meta.url));
const schema = JSON.parse(readFileSync(schemaPath, "utf8")) as { $id: string; $defs: Record<string, unknown> };

const ajv = new Ajv2020({ strict: false, allErrors: true });
ajv.addSchema(schema);

function compileDef(name: string): ValidateFunction {
  if (!(name in schema.$defs)) throw new Error(`官方 schema 沒有 $defs.${name}，契約檢查無法建立`);
  return ajv.compile({ $ref: `${schema.$id}#/$defs/${name}` });
}
const validateEvent = compileDef("Event");
// oneOf 失敗時 ajv 會回報全部分支的錯誤，看不出真正原因；另外依 type 建一份對照，回報時用對應的定義重驗
const byType = new Map<string, ValidateFunction>();
for (const [name, def] of Object.entries(schema.$defs)) {
  const t = (def as { properties?: { type?: { const?: unknown } } }).properties?.type?.const;
  if (name.endsWith("Event") && typeof t === "string") byType.set(t, compileDef(name));
}
// 空跑防護：schema 結構變了、一種事件都沒抓到時，檢查會「永遠通過」，所以先斷言數量
if (byType.size < 30) throw new Error(`只從官方 schema 找到 ${byType.size} 種事件定義，預期 30 種以上；schema 結構可能變了`);
const validateInput = compileDef("RunAgentInput");

export interface SchemaViolation {
  /** 事件在整串裡的位置（從 0 起算） */
  index: number;
  type: unknown;
  errors: string[];
}

const fmt = (errs: ErrorObject[] | null | undefined): string[] =>
  (errs ?? []).map((e) => `${e.instancePath || "/"} ${e.keyword}: ${e.message ?? ""} ${JSON.stringify(e.params)}`);

/** 逐一以官方 schema 驗證事件；回傳所有不合格的事件與原因。 */
export function checkEventShapes(events: readonly unknown[]): SchemaViolation[] {
  const out: SchemaViolation[] = [];
  events.forEach((ev, index) => {
    if (validateEvent(ev)) return;
    const type = (ev as { type?: unknown } | null)?.type;
    const specific = typeof type === "string" ? byType.get(type) : undefined;
    if (!specific) out.push({ index, type, errors: [`未知的事件 type：${JSON.stringify(type)}`] });
    else {
      specific(ev);
      out.push({ index, type, errors: fmt(specific.errors).slice(0, 6) });
    }
  });
  return out;
}

/** 前端送來的 RunAgentInput 是否合乎官方 schema；回傳問題清單，合格回傳空陣列。 */
export function checkRunAgentInput(input: unknown): string[] {
  return validateInput(input) ? [] : fmt(validateInput.errors).slice(0, 8);
}

/** 以官方 client 的順序檢查器重播整串事件；違規時回傳錯誤訊息，合格回傳 null。 */
export async function checkEventSequence(events: readonly unknown[]): Promise<string | null> {
  try {
    await lastValueFrom(from(events as BaseEvent[]).pipe(verifyEvents(), toArray()));
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
