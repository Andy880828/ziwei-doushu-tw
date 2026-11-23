// 出生資料輸入的契約（前端表單送出的形狀＝後端驗證的形狀）。
//
// 形狀的基準是 @ziwei/engine 的 BirthInput；這個套件不能 import engine（前端要用），
// 所以兩邊的對應由 apps/api 的型別斷言守住（apps/api/src/charts/birth-input.ts）：哪邊改了形狀沒跟上，就是型別錯誤。
// 列舉值一律取自 @ziwei/domain。zod 用 strict：多出來的欄位也算錯（出生資料是個資，不收不認得的東西）。
import { CHART_PROFILES, GENDERS, LATE_ZISHI_RULES, LEAP_MONTH_POLICIES, type ChartProfileId } from "@ziwei/domain";
import { z } from "zod";

/** domain 列舉 → zod enum 的值清單 */
export const ids = <T extends readonly { id: string }[]>(items: T) => items.map((i) => i.id) as [T[number]["id"], ...T[number]["id"][]];

const int = z.number().int();

/** 台灣鐘點在撥慢那一小時出現兩次時的選擇：earlier＝先出現的那一次（日光節約時間），later＝後出現的那一次（標準時間） */
export const OVERLAP_CHOICES = ["earlier", "later"] as const;
export type OverlapChoiceId = (typeof OVERLAP_CHOICES)[number];

/** 民國紀年：minguo＝民國 n 年，before-minguo＝民前 n 年 */
export const MINGUO_ERAS = ["minguo", "before-minguo"] as const;

export const birthYearSchema = z.discriminatedUnion("calendar", [
  z.strictObject({ calendar: z.literal("gregorian"), year: int }),
  z.strictObject({ calendar: z.literal("minguo"), era: z.enum(MINGUO_ERAS), year: int }),
]);

export const birthDateSchema = z.discriminatedUnion("calendar", [
  z.strictObject({ calendar: z.literal("solar"), month: int, day: int }),
  z.strictObject({ calendar: z.literal("lunar"), month: int, day: int, isLeapMonth: z.boolean() }),
]);

export const birthTimeSchema = z.discriminatedUnion("kind", [
  /** 台灣當地鐘點＋縣市（cityId 取自 @ziwei/domain 的 TAIWAN_CITIES；不認得的縣市由排盤回 needs-input-fix） */
  z.strictObject({
    kind: z.literal("taiwan-clock"),
    hour: int,
    minute: int,
    cityId: z.string().min(1).max(64),
    overlap: z.enum(OVERLAP_CHOICES).exactOptional(),
  }),
  /** 直接給時辰支 0–11（子=0） */
  z.strictObject({ kind: z.literal("branch"), hourBranchIndex: int }),
]);

export const birthInputSchema = z.strictObject({
  year: birthYearSchema,
  date: birthDateSchema,
  time: birthTimeSchema,
  gender: z.enum(ids(GENDERS)),
  /** 不給＝@ziwei/domain 的 DEFAULT_LEAP_MONTH_POLICY */
  leapMonthPolicy: z.enum(ids(LEAP_MONTH_POLICIES)).exactOptional(),
  /** 只用在台灣鐘點；不給＝@ziwei/domain 的 DEFAULT_LATE_ZISHI_RULE */
  lateZishi: z.enum(ids(LATE_ZISHI_RULES)).exactOptional(),
});
export type BirthInputDto = z.infer<typeof birthInputSchema>;

export const chartProfileSchema = z.enum(ids(CHART_PROFILES));

/** 排盤 API 沒指定設定組時用台灣口徑（產品面向台灣使用者；上游口徑是驗收基準，要用時明確指定）。 */
export const DEFAULT_COMPUTE_PROFILE: ChartProfileId = "taiwan";

const daysInMonth = (y: number, m: number): number => (m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);

const AS_OF_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 「現在」：公曆日期字串 YYYY-MM-DD，台灣當地的日期。時間層（虛歲、大限、流年）以它為準。
 * 後端不讀時鐘：前端不給，時間層就回 needs-as-of。這裡只驗格式與日期存在；是否在曆法支援範圍內由後端判斷（400 並指向 asOf）。
 */
export const asOfSchema = z
  .string()
  .regex(AS_OF_PATTERN, { message: "日期格式要是 YYYY-MM-DD" })
  .refine(
    (s) => {
      // 格式不對時 regex 已經回報過，這裡不再重複一筆
      if (!AS_OF_PATTERN.test(s)) return true;
      const [y, m, d] = s.split("-").map(Number) as [number, number, number];
      return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
    },
    { message: "沒有這一天" },
  );

/** POST /charts/compute 的請求。profile 不給＝DEFAULT_COMPUTE_PROFILE；asOf 不給＝時間層回 needs-as-of。 */
export const computeChartRequestSchema = z.strictObject({
  birth: birthInputSchema,
  profile: chartProfileSchema.default(DEFAULT_COMPUTE_PROFILE),
  asOf: asOfSchema.exactOptional(),
});
export type ComputeChartRequest = z.input<typeof computeChartRequestSchema>;

/** GET /charts/:id/computed 的查詢參數 */
export const computedChartQuerySchema = z.strictObject({ asOf: asOfSchema.exactOptional() });
