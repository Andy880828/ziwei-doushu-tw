// AI 的斷語工具：lookup_readings（查這張盤某個主題的斷語單元）。小結卡 show_summary 在 card-tool.ts。
//
// 規則（AGENTS.md「LLM」「AG-UI」「授權」）：
//   - AI 的解讀必須以查到的單元為依據並帶出處；查不到就回「查不到」，不回空字串、不回假的單元。
//   - 倪師層是全站設定（ReadyKnowledge.niLayer），工具沒有參數可以改它；關閉時查詢本身就不含倪師內容。
//   - 主題列舉取自 @ziwei/domain 的 TOPICS。
import type Anthropic from "@anthropic-ai/sdk";
import type { BackendTool } from "@ziwei/agent";
import { countUnitKeys, topicIdSchema } from "@ziwei/contracts";
import { TOPICS, type TopicId } from "@ziwei/domain";
import type { Ymd } from "@ziwei/engine";
import { z } from "zod";
import { keyOf, readingFor, ymdString } from "../knowledge/readings.ts";
import type { ReadyKnowledge } from "../knowledge/runtime.ts";
import type { ChartContext } from "./chart-view.ts";
import { json, parse } from "./chart-tools.ts";
import type { UiState } from "./ui-state.ts";

const TOPIC_NAME: Readonly<Record<TopicId, string>> = Object.fromEntries(TOPICS.map((t) => [t.id, t.name])) as Record<TopicId, string>;
const CATEGORY_NAME = { content: "斷語", structure: "標題或說明", render: "盤面推演" } as const;

const topicProp = {
  type: "string",
  enum: TOPICS.map((t) => t.id),
  description: `主題 id（${TOPICS.map((t) => `${t.id} ${t.name}`).join("、")}）`,
} as const;

export function knowledgeTools(ctx: ChartContext, k: ReadyKnowledge, asOf: Ymd): BackendTool<UiState>[] {
  const asOfText = ymdString(asOf);
  return [
    {
      definition: {
        name: "lookup_readings",
        description:
          "查這張盤在某個主題的斷語單元（知識庫依命盤條件查出的讀本，依版面次序）。每個單元有 id（例 content:123）與文字；解讀只能根據這裡查到的單元，引用時記下 id，放進 show_summary 的 quotes；id 是內部編號，只給 show_summary 用，回答的文字裡不可以寫出來。查不到就會明說查不到。",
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
