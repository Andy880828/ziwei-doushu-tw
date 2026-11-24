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
import { asOfSchema, ids } from "./birth.ts";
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

// ---- A2UI v1.0 線上格式（P6-W6） ----
//
// 小結卡以 A2UI v1.0 的操作送給前端（AG-UI 的 ACTIVITY_SNAPSHOT，activityType 是 A2UI_SURFACE_ACTIVITY_TYPE）。
// A2UI 只當線上格式，渲染器是前端自己寫的（AGENTS.md「AG-UI」）：元件名稱與屬性要在後端送出前、前端渲染前各驗一次，
// 兩邊都用 summaryCardOperationsSchema——因為官方渲染器對不在 catalog 裡的元件名完全靜默（P6-P1 實測）。
//
// 引文元件只帶單元鍵、主題與 asOf，原文由前端向出處端點取。
// asOf 寫在每張卡的操作裡並隨 activity 一起落庫：跨日重整後，前端用同一個 asOf 取出處，查到的才是當時那份讀本。

export const A2UI_SURFACE_ACTIVITY_TYPE = "a2ui-surface";
export const A2UI_VERSION = "1.0";
/** 小結卡的 catalog id。改了元件的屬性形狀就要換版本號，前端只認這個值 */
export const SUMMARY_CARD_CATALOG_ID = "urn:ziwei:a2ui:catalog:summary-card:v1";

/** catalog 裡的四種元件名（唯一決定點；工具、驗證與前端渲染器都從這裡取） */
export const SUMMARY_CARD_COMPONENTS = { card: "SummaryCard", palace: "PalaceTag", quote: "Quote", followUp: "FollowUp" } as const;
export const SUMMARY_CARD_ROOT_ID = "root";

const componentId = z.string().min(1).max(64);
const MAX_CHILDREN = SUMMARY_CARD_MAX_PALACES + SUMMARY_CARD_MAX_QUOTES + SUMMARY_CARD_MAX_FOLLOW_UPS;

export const summaryCardComponentSchema = z.discriminatedUnion("component", [
  z.strictObject({ id: componentId, component: z.literal(SUMMARY_CARD_COMPONENTS.card), topic: topicIdSchema, asOf: asOfSchema, children: z.array(componentId).max(MAX_CHILDREN) }),
  /** order 是畫面上的編號（從 1 起算），與盤上的標記編號一致 */
  z.strictObject({ id: componentId, component: z.literal(SUMMARY_CARD_COMPONENTS.palace), palace: z.enum(ids(PALACES)), order: z.int().min(1).max(SUMMARY_CARD_MAX_PALACES) }),
  z.strictObject({ id: componentId, component: z.literal(SUMMARY_CARD_COMPONENTS.quote), unitKey: readingUnitKeySchema, topic: topicIdSchema, asOf: asOfSchema }),
  z.strictObject({ id: componentId, component: z.literal(SUMMARY_CARD_COMPONENTS.followUp), text: z.string().trim().min(2).max(SUMMARY_CARD_FOLLOW_UP_MAX_CHARS) }),
]);
export type SummaryCardComponent = z.infer<typeof summaryCardComponentSchema>;

export const summaryCardOperationsSchema = z
  .tuple([
    z.strictObject({ version: z.literal(A2UI_VERSION), createSurface: z.strictObject({ surfaceId: z.string().min(1).max(128), catalogId: z.literal(SUMMARY_CARD_CATALOG_ID) }) }),
    z.strictObject({
      version: z.literal(A2UI_VERSION),
      updateComponents: z.strictObject({ surfaceId: z.string().min(1).max(128), components: z.array(summaryCardComponentSchema).min(2).max(1 + MAX_CHILDREN) }),
    }),
  ])
  .superRefine(([create, update], ctx) => {
    const issue = (message: string): void => ctx.addIssue({ code: "custom", message });
    const { surfaceId, components } = update.updateComponents;
    if (create.createSurface.surfaceId !== surfaceId) issue("createSurface 與 updateComponents 的 surfaceId 不同");
    const compIds = components.map((c) => c.id);
    if (!unique(compIds)) issue("元件 id 不可重複");
    const root = components.find((c) => c.id === SUMMARY_CARD_ROOT_ID);
    if (!root || root.component !== SUMMARY_CARD_COMPONENTS.card) {
      issue(`要有一個 id 是 ${SUMMARY_CARD_ROOT_ID} 的 ${SUMMARY_CARD_COMPONENTS.card}`);
      return;
    }
    if (components.filter((c) => c.component === SUMMARY_CARD_COMPONENTS.card).length !== 1) issue(`${SUMMARY_CARD_COMPONENTS.card} 只能有一個（根元件）`);
    // 每個非根元件都要被根元件引用一次；引用的也都要存在（不留孤兒、不指向不存在的元件）
    const others = compIds.filter((i) => i !== SUMMARY_CARD_ROOT_ID);
    if (root.children.length !== others.length || !others.every((i) => root.children.includes(i))) issue("根元件的 children 要剛好列出其餘每個元件一次");
  });
export type SummaryCardOperations = z.infer<typeof summaryCardOperationsSchema>;

/** activity.content 的形狀 */
export const summaryCardActivityContentSchema = z.strictObject({ a2ui_operations: summaryCardOperationsSchema });
export type SummaryCardActivityContent = z.infer<typeof summaryCardActivityContentSchema>;

/**
 * 小結卡的 A2UI v1.0 操作：一個 createSurface 加一個 updateComponents。
 * 純函式：asOf 由呼叫端給（YYYY-MM-DD，後端換算的「現在」），toolUseId 讓同一次工具呼叫永遠對到同一個 surface。
 * 元件順序＝畫面順序：宮位籤、引文、追問；宮位的編號 order 依模型給的先後從 1 起算。
 */
export function toA2uiOperations(input: SummaryCardInput, o: { toolUseId: string; asOf: string }): SummaryCardOperations {
  const surfaceId = `summary_${o.toolUseId}`;
  const palaces = input.palaces.map((palace, i) => ({ id: `palace_${i + 1}`, component: SUMMARY_CARD_COMPONENTS.palace, palace, order: i + 1 }) as const);
  const quotes = input.quotes.map((unitKey, i) => ({ id: `quote_${i + 1}`, component: SUMMARY_CARD_COMPONENTS.quote, unitKey, topic: input.topic, asOf: o.asOf }) as const);
  const followUps = input.followUps.map((text, i) => ({ id: `followup_${i + 1}`, component: SUMMARY_CARD_COMPONENTS.followUp, text }) as const);
  const children = [...palaces, ...quotes, ...followUps];
  const root = { id: SUMMARY_CARD_ROOT_ID, component: SUMMARY_CARD_COMPONENTS.card, topic: input.topic, asOf: o.asOf, children: children.map((c) => c.id) } as const;
  return [
    { version: A2UI_VERSION, createSurface: { surfaceId, catalogId: SUMMARY_CARD_CATALOG_ID } },
    { version: A2UI_VERSION, updateComponents: { surfaceId, components: [root, ...children] } },
  ];
}
