// 命盤輸入的驗證。形狀以 @ziwei/engine 的 BirthInput 為準：zod schema 用 `satisfies z.ZodType<BirthInput>` 綁住型別，
// 引擎改了輸入形狀而這裡沒跟上會是型別錯誤。列舉值一律從 @ziwei/domain 取。
//
// 兩段驗證：
//   1. zod：形狀、型別、列舉（錯誤指向欄位路徑）。zod 用 strict，多出來的欄位也算錯——存進資料庫的是個資，不收不認得的東西。
//   2. chartFromBirth：實際排一次，排不出盤（日期不存在、超出範圍、鐘點重疊沒選）就不存。
import { CHART_PROFILES, GENDERS, LATE_ZISHI_RULES, LEAP_MONTH_POLICIES, type ChartProfileId } from "@ziwei/domain";
import { chartFromBirth, type BirthInput, type BirthInputFixReason } from "@ziwei/engine";
import { z } from "zod";
import { validationError, type FieldError } from "../http/errors.ts";

const ids = <T extends readonly { id: string }[]>(items: T) => items.map((i) => i.id) as [T[number]["id"], ...T[number]["id"][]];

const int = z.number().int();

const yearSchema = z.discriminatedUnion("calendar", [
  z.strictObject({ calendar: z.literal("gregorian"), year: int }),
  z.strictObject({ calendar: z.literal("minguo"), era: z.enum(["minguo", "before-minguo"]), year: int }),
]);

const dateSchema = z.discriminatedUnion("calendar", [
  z.strictObject({ calendar: z.literal("solar"), month: int, day: int }),
  z.strictObject({ calendar: z.literal("lunar"), month: int, day: int, isLeapMonth: z.boolean() }),
]);

const timeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("taiwan-clock"),
    hour: int,
    minute: int,
    cityId: z.string().min(1).max(64),
    overlap: z.enum(["earlier", "later"]).exactOptional(),
  }),
  z.strictObject({ kind: z.literal("branch"), hourBranchIndex: int }),
]);

export const birthInputSchema = z.strictObject({
  year: yearSchema,
  date: dateSchema,
  time: timeSchema,
  gender: z.enum(ids(GENDERS)),
  leapMonthPolicy: z.enum(ids(LEAP_MONTH_POLICIES)).exactOptional(),
  lateZishi: z.enum(ids(LATE_ZISHI_RULES)).exactOptional(),
}) satisfies z.ZodType<BirthInput>;

export const chartProfileSchema = z.enum(ids(CHART_PROFILES));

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

/** 排得出盤才回傳；排不出就丟 400，fields 帶引擎給的原因（code 就是引擎的 reason）。 */
export function assertChartable(input: BirthInput, profile: ChartProfileId, prefix: string): void {
  const r = chartFromBirth(input, profile);
  if (r.kind === "chart") return;
  let field: FieldError;
  if (r.kind === "needs-overlap-choice") {
    field = { path: `${prefix}.time.overlap`, code: "needs-overlap-choice", message: "這個鐘點在撥慢的那一小時內出現兩次，請選擇較早或較晚的那一次" };
  } else {
    field = { path: `${prefix}.${FIX_FIELD[r.reason]}`, code: r.reason, message: "這組出生資料排不出命盤，請修正" };
  }
  throw validationError([field]);
}
