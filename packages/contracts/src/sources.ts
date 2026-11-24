// 斷語出處（P3-4b）：讀本單元的識別、出處卡端點的請求與回應、授權標示、健康檢查。
//
// 授權標示的唯一決定點（AGENTS.md「授權」）：
//   - 單元的授權是 SPDX 字串（圖譜檔帶來的）；顯示名稱與連結查 LICENSES。表裡沒有的授權照 SPDX 原樣顯示，不猜。
//   - 來源名稱與來源標註由圖譜檔的 sources 提供（出處卡端點原樣轉出），這裡不另寫一份。
//   - 倪海廈內容（nc ≠ none）一律另外標 NI_CONTENT_NOTICE：資料集整體是 CC BY 4.0，但其中的倪師原話與轉述禁止商用。
//   - 不寫「古籍原文屬公有領域」：上游的古籍全是改寫，0 段是公有領域原文。
import { TOPICS } from "@ziwei/domain";
import { z } from "zod";
import { asOfSchema, ids } from "./birth.ts";

/** SPDX → 顯示名稱與授權條款連結 */
export const LICENSES: Readonly<Record<string, { label: string; url: string }>> = {
  "CC-BY-4.0": { label: "CC BY 4.0", url: "https://creativecommons.org/licenses/by/4.0/deed.zh-hant" },
  "CC-BY-NC-SA-4.0": { label: "CC BY-NC-SA 4.0", url: "https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hant" },
};

/** 倪海廈內容的標示（出處卡與頁尾共用） */
export const NI_CONTENT_NOTICE = "含倪海廈《天紀》的原話或轉述：著作權歸原權利人，僅供非商業的學習研究使用（CC BY-NC-SA 4.0），禁止商用。";

/** 讀本單元的類別：內容（斷語）、結構（標題、說明、〔詞義〕）、渲染（依命盤組出的盤面推演行） */
export const READING_UNIT_CATEGORIES = ["content", "structure", "render"] as const;
export type ReadingUnitCategory = (typeof READING_UNIT_CATEGORIES)[number];

/**
 * 單元鍵：「類別:id」。內容／結構單元與渲染產生器的 id 是兩套編號，會撞號（實測 256 個），所以 id 前面一定帶類別。
 * AI 工具、共享狀態與出處卡端點都用這個格式。
 */
export const READING_UNIT_KEY_PATTERN = /^(content|structure|render):(0|[1-9]\d{0,9})$/;
export const readingUnitKey = (category: ReadingUnitCategory, id: number): string => `${category}:${id}`;

/** 一張出處卡最多幾個單元：AI 一次指出處只指它正在講的那幾句 */
export const SOURCE_CARD_MAX_UNITS = 8;

export const topicIdSchema = z.enum(ids(TOPICS));
export const readingUnitKeySchema = z.string().regex(READING_UNIT_KEY_PATTERN, { message: "單元 id 的格式是「類別:數字」，例如 content:123" });
export const readingUnitKeysSchema = z
  .array(readingUnitKeySchema)
  .min(1, { message: "至少要一個單元" })
  .max(SOURCE_CARD_MAX_UNITS, { message: `最多 ${SOURCE_CARD_MAX_UNITS} 個單元` })
  .refine((a) => new Set(a).size === a.length, { message: "單元 id 不可重複" });

/**
 * 共享狀態裡的出處卡（AG-UI state 的 sourceCard 欄位）：只放 id，不放內容。
 * asOf 是 AI 查詢時用的「現在」（影響「目前大限」類的條件）；取卡片內容時用同一個 asOf 重查，才查得到同一份讀本。
 */
export const sourceCardStateSchema = z.strictObject({ topic: topicIdSchema, asOf: asOfSchema, units: readingUnitKeysSchema });
export type SourceCardState = z.infer<typeof sourceCardStateSchema>;

/** GET /charts/:id/sources 的查詢參數。units 是逗號分隔的單元鍵 */
export const sourceCardsQuerySchema = z.strictObject({
  topic: topicIdSchema,
  asOf: asOfSchema,
  units: z.string().transform((s) => s.split(",")).pipe(readingUnitKeysSchema),
});
export type SourceCardsQuery = z.input<typeof sourceCardsQuerySchema>;

export const NC_CLASSES = ["none", "pure", "mixed"] as const;

export const knowledgeSourceSchema = z.strictObject({
  id: z.number().int(),
  /** 資料集名稱（原名，照圖譜檔） */
  name: z.string(),
  /** 對外頁面要顯示的來源標註（照圖譜檔） */
  attribution: z.string(),
  /** SPDX */
  license: z.string(),
});

export const sourceCardSchema = z.strictObject({
  key: readingUnitKeySchema,
  category: z.enum(READING_UNIT_CATEGORIES),
  /** 繁體文字 */
  text: z.string(),
  /** 這一行的授權（SPDX） */
  license: z.string(),
  /** 倪師內容的分類：none 不含、pure 整句是倪師內容、mixed 夾有倪師內容 */
  nc: z.enum(NC_CLASSES),
  /** 是不是倪海廈內容（nc ≠ none）：是就要標 NI_CONTENT_NOTICE */
  niContent: z.boolean(),
  /** 這一行換成了審過的去倪師版本（倪師層關閉時才會出現） */
  ncFree: z.boolean(),
  source: knowledgeSourceSchema,
});
export type SourceCardDto = z.infer<typeof sourceCardSchema>;

export const sourceCardsResponseSchema = z.strictObject({
  topic: topicIdSchema,
  asOf: asOfSchema,
  /** 依請求的順序 */
  cards: z.array(sourceCardSchema),
});
export type SourceCardsResponse = z.infer<typeof sourceCardsResponseSchema>;

/**
 * 知識圖譜不可用的原因（給健康檢查與 log；AI 端點只回 knowledge_unavailable）。四種都要管理員處理：
 *   not_configured            沒設 KNOWLEDGE_GRAPH_PATH
 *   file_missing              檔案不存在或讀不到
 *   file_invalid              不是圖譜檔、被截斷、本體摘要不符、內容引用不完整
 *   fact_dictionary_mismatch  圖譜檔的事實字典與程式碼不一致（要重新 kg:compile）
 */
export const KNOWLEDGE_UNAVAILABLE_REASONS = ["not_configured", "file_missing", "file_invalid", "fact_dictionary_mismatch"] as const;
export type KnowledgeUnavailableReason = (typeof KNOWLEDGE_UNAVAILABLE_REASONS)[number];

/** GET /health：API 本身活著就是 200；知識圖譜的狀態另外列，掛掉時只有 AI 解讀停用 */
export const healthResponseSchema = z.strictObject({
  status: z.literal("ok"),
  knowledge: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("ready"), niLayer: z.enum(["on", "off"]) }),
    z.strictObject({ status: z.literal("unavailable"), reason: z.enum(KNOWLEDGE_UNAVAILABLE_REASONS) }),
  ]),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
