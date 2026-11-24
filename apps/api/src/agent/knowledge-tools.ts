// AI 的斷語工具：lookup_readings（查這張盤某個主題的斷語單元）與 show_source（在畫面上打開出處卡）。
//
// 規則（AGENTS.md「LLM」「AG-UI」「授權」）：
//   - AI 的解讀必須以查到的單元為依據並帶出處；查不到就回「查不到」，不回空字串、不回假的單元。
//   - 出處卡是後端工具：改共享狀態的 sourceCard 並送 STATE_DELTA；state 裡只放主題、asOf、單元鍵，不放內容。
//   - 單元鍵必須是這張盤、這個主題、這一輪的 asOf 查得到的，否則回 is_error、不改狀態（模型可能編出不存在的 id）。
//   - 倪師層是全站設定（ReadyKnowledge.niLayer），工具沒有參數可以改它；關閉時查詢本身就不含倪師內容。
//   - 主題列舉取自 @ziwei/domain 的 TOPICS。
import type Anthropic from "@anthropic-ai/sdk";
import type { BackendTool } from "@ziwei/agent";
import { SOURCE_CARD_MAX_UNITS, countUnitKeys, readingUnitKeysSchema, topicIdSchema } from "@ziwei/contracts";
import { TOPICS, type TopicId } from "@ziwei/domain";
import type { Ymd } from "@ziwei/engine";
import { z } from "zod";
import { keyOf, readingFor, unknownKeys, ymdString } from "../knowledge/readings.ts";
import type { ReadyKnowledge } from "../knowledge/runtime.ts";
import type { ChartContext } from "./chart-view.ts";
import { bad, change, json, parse } from "./chart-tools.ts";
import type { SourceCardCheck, UiState } from "./ui-state.ts";

const TOPIC_NAME: Readonly<Record<TopicId, string>> = Object.fromEntries(TOPICS.map((t) => [t.id, t.name])) as Record<TopicId, string>;
const CATEGORY_NAME = { content: "斷語", structure: "標題或說明", render: "盤面推演" } as const;

const topicProp = {
  type: "string",
  enum: TOPICS.map((t) => t.id),
  description: `主題 id（${TOPICS.map((t) => `${t.id} ${t.name}`).join("、")}）`,
} as const;

/** 共享狀態校正用：前端送回的出處卡是否確實是這張盤查得到的 */
export function sourceCardCheck(ctx: ChartContext, k: ReadyKnowledge, asOfOf: (s: string) => Ymd | null): SourceCardCheck {
  return (card) => {
    const asOf = asOfOf(card.asOf);
    if (asOf === null) return false;
    return unknownKeys(readingFor(k, ctx.chart, asOf, card.topic), card.units).length === 0;
  };
}

export function knowledgeTools(ctx: ChartContext, k: ReadyKnowledge, asOf: Ymd): BackendTool<UiState>[] {
  const asOfText = ymdString(asOf);
  return [
    {
      definition: {
        name: "lookup_readings",
        description:
          "查這張盤在某個主題的斷語單元（知識庫依命盤條件查出的讀本，依版面次序）。每個單元有 id（例 content:123）與文字；解讀只能根據這裡查到的單元，引用時記下 id，再用 show_source 打開出處卡；id 是內部編號，只給 show_source 用，回答的文字裡不可以寫出來。查不到就會明說查不到。",
        strict: true,
        input_schema: { type: "object", properties: { topic: topicProp }, required: ["topic"], additionalProperties: false },
      },
      run(input) {
        const p = parse(z.strictObject({ topic: topicIdSchema }), input);
        if (!p.ok) return p.result;
        const topic = p.value.topic;
        const r = readingFor(k, ctx.chart, asOf, topic);
        if (r.items.length === 0) return { content: `查不到：這張盤在「${TOPIC_NAME[topic]}」主題沒有任何斷語單元。不要自行補上斷語。` };
        const sources = [...new Set(r.items.map((x) => x.source))].map((id) => {
          const s = k.graph.sources.find((x) => x.id === id);
          return { source: id, 標註: s ? s.attribution : "（圖譜檔沒有這個來源的資料）" };
        });
        return {
          content: json({
            主題: TOPIC_NAME[topic],
            topic,
            依據日期: asOfText,
            單元: r.items.map((x) => ({ id: keyOf(x), 類別: CATEGORY_NAME[x.category], 文字: x.text, ...(x.nc !== "none" ? { 倪師內容: true } : {}) })),
            出處: sources,
          }),
        };
      },
    },
    {
      definition: {
        name: "show_source",
        description: `在畫面上打開出處卡，列出你正在引用的斷語單元與它們的來源、授權。unitIds 是 lookup_readings 回傳的單元 id（同一個主題、最多 ${SOURCE_CARD_MAX_UNITS} 個、不可重複）。每次引用斷語都要呼叫。出處只透過這個工具打開，回答的文字裡不寫單元 id。`,
        strict: true,
        input_schema: {
          type: "object",
          properties: { topic: topicProp, unitIds: { type: "array", items: { type: "string" } } },
          required: ["topic", "unitIds"],
          additionalProperties: false,
        },
      },
      run(input, { state }) {
        const p = parse(z.strictObject({ topic: topicIdSchema, unitIds: readingUnitKeysSchema }), input);
        if (!p.ok) return p.result;
        const { topic, unitIds } = p.value;
        const missing = unknownKeys(readingFor(k, ctx.chart, asOf, topic), unitIds);
        if (missing.length > 0) {
          return bad(`這些單元不在這張盤「${TOPIC_NAME[topic]}」主題的讀本裡：${missing.join("、")}。只能用 lookup_readings 查到的 id；出處卡沒有改變。`);
        }
        return {
          content: `畫面已打開出處卡：${TOPIC_NAME[topic]}，${unitIds.length} 個單元`,
          stateChange: change(state, { sourceCard: { topic, asOf: asOfText, units: unitIds } }),
        };
      },
    },
  ];
}

/** assistant 文字區塊裡的單元鍵總數（thinking 與 tool_use 不算：畫面不顯示 thinking 以外的內部欄位，這裡只量使用者看得到的回答文字） */
export function countUnitKeysIn(messages: readonly Anthropic.MessageParam[]): number {
  let n = 0;
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    if (typeof m.content === "string") n += countUnitKeys(m.content);
    else for (const b of m.content) if (b.type === "text") n += countUnitKeys(b.text);
  }
  return n;
}
