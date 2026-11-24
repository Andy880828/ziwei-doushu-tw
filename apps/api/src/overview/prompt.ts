// 命盤總覽白話的提示詞與結構化輸出 schema（P7-W7a）。由 P1 探針（data/derived/probes/overview/call.mts）定稿，再加 P1 結論要收緊的三點：
//   1. 健康段不點名臟腑或器官、不勸檢查或就醫（AGENTS.md「健康內容」：不寫診斷、不給用藥或就醫建議、不附聲明文字）；
//   2. 稱伴侶一律「對方／另一半」，不用他、她；
//   3. 白話只能說讀本裡有的事。
// 三點都由 test/overview.test.ts 對送出的系統提示斷言。改了提示詞內容要遞增 OVERVIEW_PROMPT_VERSION（存在每一列，追查用）。
//
// 上限只有一個決定點：@ziwei/contracts 的 OVERVIEW_LIMITS。json_schema 不支援陣列數量與字串長度的限制（API 文件「JSON Schema Limitations」），
// 所以 keywords／points／quotes 在送給模型的 schema 裡不是陣列，而是有編號欄位的物件（k1…、p1…、q1…；前 min 個必填、到 max 為止）：
// 模型在格式上就交不出第 max+1 個（P7-W7b 實測：陣列形式下健康段交了 4 個要點，整段被退回）。收到後由 fromOutputSlots 轉回陣列，
// 字數等其餘上限仍由 overviewSectionInputSchema 在執行時把關。
import { OVERVIEW_LIMITS, overviewSectionTopic, type OverviewSectionId } from "@ziwei/contracts";
import { TOPICS } from "@ziwei/domain";
import type { Reading } from "@ziwei/knowledge";
import { keyOf } from "../knowledge/readings.ts";

export const OVERVIEW_PROMPT_VERSION = "overview-v2";

/** P1 實測：每段 out 350–440 token；1500 留足餘裕又擋住失控 */
export const OVERVIEW_MAX_TOKENS = 1500;

const L = OVERVIEW_LIMITS;

/** 陣列欄位在輸出 schema 裡的編號欄位：前綴與數量都從 OVERVIEW_LIMITS 來 */
const SLOT_FIELDS = {
  keywords: { prefix: "k", min: 1, max: L.keywords.max },
  points: { prefix: "p", min: 1, max: L.points.max },
  quotes: { prefix: "q", min: L.quotes.min, max: L.quotes.max },
} as const;
type SlotField = keyof typeof SLOT_FIELDS;

function slotSchema(field: SlotField, description: string): Record<string, unknown> {
  const { prefix, min, max } = SLOT_FIELDS[field];
  const names = Array.from({ length: max }, (_, i) => `${prefix}${i + 1}`);
  return {
    type: "object",
    description,
    properties: Object.fromEntries(names.map((n) => [n, { type: "string" }])),
    required: names.slice(0, min),
    additionalProperties: false,
  };
}

export const OVERVIEW_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    prose: { type: "string", description: `白話解讀，繁體中文，不超過 ${L.prose.maxChars} 字，口語、不寫任何單元 id` },
    keywords: slotSchema("keywords", `關鍵詞，每個 ${L.keywords.minChars}–${L.keywords.maxChars} 字；用不到的欄位就不要給`),
    points: slotSchema("points", `要點，每點一句 ${L.points.maxChars} 字內；用不到的欄位就不要給`),
    quotes: slotSchema("quotes", "引用的單元 id（只能取自讀本，例 content:123），挑最關鍵的；用不到的欄位就不要給"),
  },
  required: ["prose", "keywords", "points", "quotes"],
  additionalProperties: false,
};

/**
 * 模型輸出（編號欄位）→ 契約形狀（陣列），依編號排序。欄位名稱不合「前綴＋編號」或超過上限就原樣留下非陣列的值，
 * 讓 overviewSectionInputSchema 判成不合格（invalid_output），不在這裡悄悄丟掉。
 */
export function fromOutputSlots(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const out: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  for (const field of Object.keys(SLOT_FIELDS) as SlotField[]) {
    const v = out[field];
    if (typeof v !== "object" || v === null || Array.isArray(v)) continue;
    const { prefix, max } = SLOT_FIELDS[field];
    const entries = Object.entries(v as Record<string, unknown>).map(([k, x]) => ({ n: new RegExp(`^${prefix}([1-9][0-9]*)$`).exec(k)?.[1], x }));
    if (entries.some((e) => e.n === undefined || Number(e.n) > max)) continue;
    out[field] = entries.sort((a, b) => Number(a.n) - Number(b.n)).map((e) => e.x);
  }
  return out;
}

export const OVERVIEW_SYSTEM_PROMPT = [
  "你是紫微斗數的解讀助手，服務台灣的使用者。依使用者給的命盤與「讀本」（知識庫依這張盤查出的斷語單元，每行格式「單元id｜文字」）寫一段白話總覽。",
  "一律使用繁體中文與台灣慣用語。",
  "規則：",
  "- 白話只能說讀本裡有的事：每一句都要對得回讀本的某個單元；讀本沒寫的不要補，也不要用命理常識或盤面結構自行推論。讀本不足就寫得保守、寫短。",
  `- prose 用自己的話白話說明，不超過 ${L.prose.maxChars} 字；不可出現單元 id（如 content:123），不可照抄整句斷語。`,
  `- quotes 放你實際依據的單元 id，${L.quotes.min}–${L.quotes.max} 個，只能取自這段的讀本；挑最關鍵的，不要湊數。`,
  `- keywords 最多 ${L.keywords.max} 個、每個 ${L.keywords.minChars}–${L.keywords.maxChars} 字；points 最多 ${L.points.max} 個、每點 ${L.points.maxChars} 字以內。`,
  "- 提到伴侶、配偶一律稱「對方」或「另一半」，不用「他」「她」。",
  "- 讀本中標「倪師」的單元是倪海廈的說法，可以用，但不要說成通論。",
  "健康（寫健康段時一定遵守）：",
  "- 只談體質傾向與生活上該留意的方向；不寫疾病診斷，不點名任何臟腑或器官，不給用藥建議，也不勸使用者去檢查或就醫。",
  "- 不附任何聲明或警語文字。",
].join("\n");

const TOPIC_NAME = new Map<string, string>(TOPICS.map((t) => [t.id, t.name]));

/** 讀本 → 給模型的行（同鍵只留第一個、去掉空文字）。單元鍵與出處端點、AI 工具同一個算法（keyOf）。 */
export function readingLines(r: Reading): string[] {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const x of r.items) {
    const k = keyOf(x);
    if (seen.has(k) || x.text.trim() === "") continue;
    seen.add(k);
    lines.push(`${k}｜${x.nc !== "none" ? "（倪師）" : ""}${x.text.replace(/\s*\n\s*/gu, " ")}`);
  }
  return lines;
}

/** 一段的使用者訊息：命盤（natalView 的 JSON）＋這段主題的讀本 */
export function overviewUserMessage(section: OverviewSectionId, chartJson: string, lines: readonly string[]): string {
  const topic = overviewSectionTopic(section);
  if (topic === null) throw new Error(`overview：${section} 沒有主題，不可呼叫 LLM`);
  const name = TOPIC_NAME.get(topic) ?? topic;
  return `命盤：\n${chartJson}\n\n## 讀本：${name}\n${lines.join("\n")}\n\n請寫出「${name}」這一段。`;
}
