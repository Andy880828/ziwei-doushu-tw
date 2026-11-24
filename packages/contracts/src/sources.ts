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
const UNIT_KEY_BODY = "(?:content|structure|render):(?:0|[1-9]\\d{0,9})";
export const READING_UNIT_KEY_PATTERN = new RegExp(`^${UNIT_KEY_BODY}$`);
/** 文字裡的單元鍵：前面不可接英數字或底線（xcontent:1 不算），後面不可再接數字。每次產生新的 RegExp，不共用 lastIndex */
const EMBEDDED_KEY = `(?<![A-Za-z0-9_])${UNIT_KEY_BODY}(?!\\d)`;
const embeddedUnitKeyPattern = (): RegExp => new RegExp(EMBEDDED_KEY, "g");

/** 文字裡有幾個單元鍵（api 記 log 用） */
export const countUnitKeys = (text: string): number => text.match(embeddedUnitKeyPattern())?.length ?? 0;

/**
 * 把 AI 文字裡的單元鍵拿掉（畫面不顯示內部鍵）。選「移除」而不是換成可點的標記：
 * 模型寫的鍵不保證在目前打開的出處卡裡（P5-2 實測 content:11551 就不在），可點的標記會指向不存在的東西；
 * 出處只有 show_summary 小結卡引用的單元可信。
 * 整組括號裡只有單元鍵與分隔符的（「（content:1、content:2）」）連括號一起拿掉；其餘的鍵只拿掉鍵本身與緊貼的分隔符。
 */
export function stripUnitKeys(text: string): string {
  const group = new RegExp(`[（(]\\s*(?:${EMBEDDED_KEY}[\\s、，,；;／/和及]*)+[）)]`, "g");
  return text
    .replace(group, "")
    .replace(embeddedUnitKeyPattern(), "")
    .replace(/[、，,]\s*(?=[、，,。．；;）)])/g, "")
    .replace(/[ \t]{2,}/g, " ");
}
export const readingUnitKey = (category: ReadingUnitCategory, id: number): string => `${category}:${id}`;

/** 出處端點一次最多查幾個單元（小結卡的引文上限是 SUMMARY_CARD_MAX_QUOTES，這裡留有餘裕） */
export const SOURCE_CARD_MAX_UNITS = 8;

export const topicIdSchema = z.enum(ids(TOPICS));
export const readingUnitKeySchema = z.string().regex(READING_UNIT_KEY_PATTERN, { message: "單元 id 的格式是「類別:數字」，例如 content:123" });
export const readingUnitKeysSchema = z
  .array(readingUnitKeySchema)
  .min(1, { message: "至少要一個單元" })
  .max(SOURCE_CARD_MAX_UNITS, { message: `最多 ${SOURCE_CARD_MAX_UNITS} 個單元` })
  .refine((a) => new Set(a).size === a.length, { message: "單元 id 不可重複" });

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

/** 逐單元回報：查得到是 ok（帶內容），這張盤這個主題讀本裡沒有它是 unavailable（使用者沒有任何事可做，不影響其他單元） */
export const sourceUnitResultSchema = z.discriminatedUnion("status", [
  sourceCardSchema.extend({ status: z.literal("ok") }),
  z.strictObject({ key: readingUnitKeySchema, status: z.literal("unavailable") }),
]);
export type SourceUnitResult = z.infer<typeof sourceUnitResultSchema>;

export const sourceCardsResponseSchema = z.strictObject({
  topic: topicIdSchema,
  asOf: asOfSchema,
  /** 依請求的順序，每個鍵各一筆 */
  cards: z.array(sourceUnitResultSchema),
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

// ---- 來源顯示名稱（唯一決定點；頁尾與出處卡共用） ----

/** 紫微斗數開源解讀數據集 v4.0 的繁體顯示名稱 */
export const DATASET_V4_DISPLAY_NAME = "紫微斗數開源解讀數據集 v4.0";

/**
 * 圖譜檔 source.dataset（出處卡端點的 source.name）→ 繁體顯示名稱。鍵是圖譜檔裡的原字串（簡體加英文，管線用），
 * 選 dataset 而不是 releaseTag：重新編譯換 tag 不該讓來源變成「未登記」；dataset 字串變了才是真的換了資料集，該人工確認。
 * apps/api/test/source-registry.test.ts 守著「圖譜檔的每個來源都登記在這裡」。
 */
export const SOURCE_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  "紫微斗数开源解读数据集 v4.0（Ziwei Doushu open interpretation dataset v4.0）": DATASET_V4_DISPLAY_NAME,
};

export const UNREGISTERED_SOURCE_LABEL = "來源未登記";

export type SourceDisplay = { registered: true; name: string } | { registered: false; name: typeof UNREGISTERED_SOURCE_LABEL };

/** 對不到登記表就明確標「來源未登記」，不退回顯示原字串（原字串可能是簡體或夾英文） */
export function sourceDisplay(dataset: string): SourceDisplay {
  const name = SOURCE_DISPLAY_NAMES[dataset];
  return name === undefined ? { registered: false, name: UNREGISTERED_SOURCE_LABEL } : { registered: true, name };
}

// ---- 授權標示（出處卡只用這個函式決定） ----

export interface LicenseLabelPart {
  text: string;
  /** 有就畫成連結 */
  url?: string;
}

const NI_LICENSE = LICENSES["CC-BY-NC-SA-4.0"]!;

/**
 * 單元的授權標示。資料集的授權（license，SPDX）只涵蓋資料集自己的內容；倪師原話不在其內：
 *   nc none  → 授權 {license}
 *   nc pure  → 整句是倪海廈內容：只標 CC BY-NC-SA 4.0／禁止商用，不出現資料集的授權
 *   nc mixed → 資料集 {license}；內含倪海廈原話，CC BY-NC-SA 4.0／禁止商用
 * license 不在 LICENSES 表就照 SPDX 原樣、不給連結（不猜）。
 */
export function licenseLabel(license: string, nc: (typeof NC_CLASSES)[number]): LicenseLabelPart[] {
  const known = LICENSES[license];
  const own: LicenseLabelPart = known ? { text: known.label, url: known.url } : { text: license };
  const ni: LicenseLabelPart = { text: NI_LICENSE.label, url: NI_LICENSE.url };
  switch (nc) {
    case "none":
      return [{ text: "授權 " }, own];
    case "pure":
      return [{ text: "倪海廈原話，" }, ni, { text: "／禁止商用" }];
    case "mixed":
      return [{ text: "資料集 " }, own, { text: "；內含倪海廈原話，" }, ni, { text: "／禁止商用" }];
  }
}

export const licenseLabelText = (license: string, nc: (typeof NC_CLASSES)[number]): string => licenseLabel(license, nc).map((p) => p.text).join("");
