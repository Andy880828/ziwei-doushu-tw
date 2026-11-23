// 命盤輸入的驗證。形狀的唯一決定點是 @ziwei/contracts 的 birthInputSchema（前端表單也用同一份）；
// 它必須與 @ziwei/engine 的 BirthInput 完全相同，由下方的型別斷言守住：任何一邊改了形狀沒跟上，就是型別錯誤。
//
// 兩段驗證：
//   1. zod：形狀、型別、列舉（錯誤指向欄位路徑）。zod 用 strict，多出來的欄位也算錯——存進資料庫的是個資，不收不認得的東西。
//   2. chartFromBirth：實際排一次，排不出盤（日期不存在、超出範圍、鐘點重疊沒選）就不存。
import { birthInputSchema, chartProfileSchema, type BirthInputFixReasonId } from "@ziwei/contracts";
import type { ChartProfileId } from "@ziwei/domain";
import { chartFromBirth, type BirthInput, type BirthInputFixReason } from "@ziwei/engine";
import type { z } from "zod";
import { validationError, type FieldError } from "../http/errors.ts";

export { birthInputSchema, chartProfileSchema };

/** 兩個型別互相可指派（雙向）才是 true */
type SameShape<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// 契約的輸入形狀 ≡ 引擎的 BirthInput；契約的「要改哪裡」分類 ≡ 引擎的 BirthInputFixReason
const BIRTH_SHAPE_MATCHES: SameShape<z.infer<typeof birthInputSchema>, BirthInput> = true;
const FIX_REASONS_MATCH: SameShape<BirthInputFixReasonId, BirthInputFixReason> = true;
void BIRTH_SHAPE_MATCHES;
void FIX_REASONS_MATCH;

/** 引擎的「要改哪裡」→ 對應的欄位路徑（相對於 birth）。 */
const FIX_FIELD: Record<BirthInputFixReason, string> = {
  "minguo-not-accepted": "year.calendar",
  "invalid-year": "year.year",
  "invalid-date": "date",
  "lunar-year-not-accepted": "year",
  "invalid-lunar-date": "date",
  "out-of-range": "date",
  "invalid-time": "time",
  "nonexistent-time": "time",
  "unknown-city": "time.cityId",
  "invalid-gender": "gender",
  "invalid-option": "leapMonthPolicy",
  "upstream-origin-month-day": "leapMonthPolicy",
};

/** 排不出盤時要改的欄位（相對於出生資料；呼叫端加上前綴，例如 birth） */
export function fixFieldOf(reason: BirthInputFixReason, prefix: string): string {
  return `${prefix}.${FIX_FIELD[reason]}`;
}

/** 排得出盤才回傳；排不出就丟 400，fields 帶引擎給的原因（code 就是引擎的 reason）。 */
export function assertChartable(input: BirthInput, profile: ChartProfileId, prefix: string): void {
  const r = chartFromBirth(input, profile);
  if (r.kind === "chart") return;
  let field: FieldError;
  if (r.kind === "needs-overlap-choice") {
    field = { path: `${prefix}.time.overlap`, code: "needs-overlap-choice", message: "這個鐘點在撥慢的那一小時內出現兩次，請選擇較早或較晚的那一次" };
  } else {
    field = { path: fixFieldOf(r.reason, prefix), code: r.reason, message: "這組出生資料排不出命盤，請修正" };
  }
  throw validationError([field]);
}
