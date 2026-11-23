// 曆法查詢的契約：GET /calendar/lunar-years/:year。
//
// 資料的唯一來源是 @ziwei/engine 的月表（leapMonthOfLunarYear、lunarMonthDayCount）；這個套件只放形狀，不放任何閏月資料。
// 「查不到」與「這一年沒有閏月」是兩件事：前者是 not-accepted（帶受理區間），後者是 leapMonth＝null。
import { z } from "zod";
import { chartProfileSchema, MINGUO_ERAS, DEFAULT_COMPUTE_PROFILE } from "./birth.ts";

const int = z.number().int();

/**
 * 查詢參數。profile 決定受理的年份區間與是否接受民國年；不給＝台灣口徑。
 * era 有值＝路徑上的年份是民國年（minguo）或民前年（before-minguo），由後端換算成公曆年；不給＝公曆年。
 * 換算只在後端的引擎做，前端不另寫一份。
 */
export const lunarYearQuerySchema = z.strictObject({
  profile: chartProfileSchema.default(DEFAULT_COMPUTE_PROFILE),
  era: z.enum(MINGUO_ERAS).exactOptional(),
});
export type LunarYearQuery = z.input<typeof lunarYearQuerySchema>;

/** 路徑上的年份：整數字串（可帶負號，民前／公元前由引擎判斷合不合法） */
export const LUNAR_YEAR_PARAM_PATTERN = /^-?\d{1,6}$/;

export const lunarYearMonthSchema = z.strictObject({
  month: int.min(1).max(12),
  isLeap: z.boolean(),
  /** 該月天數；月表只有 29 或 30 */
  dayCount: z.union([z.literal(29), z.literal(30)]),
});

/** 不在受理範圍的原因（使用者該怎麼做不同）：年份超出區間要改年份；設定組不收民國年要改填公曆年或換設定組；年份本身不合法要重填 */
export const LUNAR_YEAR_NOT_ACCEPTED_REASONS = ["out-of-range", "minguo-not-accepted", "invalid-year"] as const;
export type LunarYearNotAcceptedReason = (typeof LUNAR_YEAR_NOT_ACCEPTED_REASONS)[number];

export const lunarYearResponseSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("lunar-year"),
    /** 公曆年（民國年已換算） */
    year: int,
    /** 閏幾月；這一年沒有閏月＝null（不是 0） */
    leapMonth: int.min(1).max(12).nullable(),
    /** 依曆序：閏月排在它所閏的月之後 */
    months: z.array(lunarYearMonthSchema).min(12).max(13),
  }),
  z.strictObject({
    kind: z.literal("not-accepted"),
    reason: z.enum(LUNAR_YEAR_NOT_ACCEPTED_REASONS),
    /** 換算後的公曆年；年份本身不合法（例如民國 0 年）時是 null */
    year: int.nullable(),
    /** 這個設定組受理的農曆年區間（含頭尾） */
    accepted: z.strictObject({ min: int, max: int }),
  }),
]);
export type LunarYearResponse = z.infer<typeof lunarYearResponseSchema>;
export type LunarYearInfo = Extract<LunarYearResponse, { kind: "lunar-year" }>;
