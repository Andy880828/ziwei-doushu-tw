// 主題小結卡（P6）：AI 講完一個主題時交出的結構化小結，畫面上是一張卡，取代原本的出處卡面板。
//
// 模型只交三樣：這段解讀指到哪幾宮、引用哪幾個斷語單元、建議接著問什麼。
// **卡片上沒有模型自己寫的斷語**：引文只收單元鍵，原文、來源與授權由前端向出處端點取（AGENTS.md「LLM」：
// 解讀必須以圖譜查到的單元為依據並帶出處）。唯一的自由文字是追問，所以它要短、要是問句。
//
// 這份 schema 是三處共用的唯一決定點：工具給模型的參數定義、後端執行前的驗證、前端渲染時的形狀。
// strict 工具定義不支援陣列長度與字串長度的限制，上限一律由這裡的 zod 在執行時把關。
import { PALACES } from "@ziwei/domain";
import { z } from "zod";
import { ids } from "./birth.ts";
import { readingUnitKeySchema, topicIdSchema } from "./sources.ts";

/** 一張卡最多指幾宮：本宮加三方四正正好四宮，再多就不是「指」了 */
export const SUMMARY_CARD_MAX_PALACES = 4;
/**
 * 一張卡最多幾則引文。P6-P3 實測：上限是 8 時模型每次都塞滿 8 則（還試過 10 則被退回），卡片變成一面引文牆。
 * 卡片是「挑最關鍵的幾句」，不是讀本的全文；要看更多可以追問。
 */
export const SUMMARY_CARD_MAX_QUOTES = 4;
export const SUMMARY_CARD_MAX_FOLLOW_UPS = 3;
/** 追問是唯一的自由文字欄位；壓短，免得被拿來寫斷語 */
export const SUMMARY_CARD_FOLLOW_UP_MAX_CHARS = 30;

const unique = <T>(a: readonly T[]): boolean => new Set(a).size === a.length;

export const summaryCardInputSchema = z.strictObject({
  topic: topicIdSchema,
  /** 依講到的先後；畫面上的編號就是這個順序（從 1 起算） */
  palaces: z
    .array(z.enum(ids(PALACES)))
    .min(1, { message: "至少要指一個宮位" })
    .max(SUMMARY_CARD_MAX_PALACES, { message: `最多 ${SUMMARY_CARD_MAX_PALACES} 個宮位` })
    .refine(unique, { message: "宮位不可重複" }),
  /** 引用的斷語單元鍵（同一個主題）。至少一個：沒有依據就不該出卡 */
  quotes: z
    .array(readingUnitKeySchema)
    .min(1, { message: "至少要一則引文" })
    .max(SUMMARY_CARD_MAX_QUOTES, { message: `最多 ${SUMMARY_CARD_MAX_QUOTES} 則引文` })
    .refine(unique, { message: "引文不可重複" }),
  followUps: z
    .array(
      z
        .string()
        .trim()
        .min(2, { message: "追問太短" })
        .max(SUMMARY_CARD_FOLLOW_UP_MAX_CHARS, { message: `追問最多 ${SUMMARY_CARD_FOLLOW_UP_MAX_CHARS} 個字` })
        .regex(/[？?]$/u, { message: "追問要是問句，以問號結尾" }),
    )
    .max(SUMMARY_CARD_MAX_FOLLOW_UPS, { message: `最多 ${SUMMARY_CARD_MAX_FOLLOW_UPS} 個追問` })
    .refine(unique, { message: "追問不可重複" }),
});
export type SummaryCardInput = z.infer<typeof summaryCardInputSchema>;
