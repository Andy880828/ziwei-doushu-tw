// AI 的小結卡工具 show_summary（P6）。
//
// 小結卡：畫面上一張卡（A2UI v1.0 的 surface，以 ACTIVITY_SNAPSHOT 送出並落庫），取代 P5 的出處卡面板。
//
// 規則：
//   - 參數的形狀與上限只有一個決定點：@ziwei/contracts 的 summaryCardInputSchema。這裡的 input_schema 是給模型的提示，不是信任邊界。
//   - 引文的單元鍵必須是這張盤、這個主題、這一輪的 asOf 查得到的（unknownKeys，與出處端點同一個算法）。
//     倪師層關閉時，倪師單元本來就不在讀本裡，會被同一條檢查擋下。
//   - 順序是「先出卡、再寫解讀」：P6-P3 實測，要求「先寫完解讀、最後才出卡」時模型 4 次裡 4 次都只出卡、幾乎不寫解讀（23–47 字）。
//   - 不合法一律回 is_error，畫面不變；不丟例外（丟例外會讓整輪以 tool_failed 結束）。
//   - 送出前把自己產生的操作再驗一次（summaryCardOperationsSchema）：元件名或屬性不在 catalog 是程式錯誤，丟例外而不是送出去（前端渲染前還會再驗一次）。
import type { BackendTool } from "@ziwei/agent";
import {
  A2UI_SURFACE_ACTIVITY_TYPE,
  SUMMARY_CARD_FOLLOW_UP_MAX_CHARS,
  SUMMARY_CARD_MAX_FOLLOW_UPS,
  SUMMARY_CARD_MAX_PALACES,
  SUMMARY_CARD_MAX_QUOTES,
  summaryCardInputSchema,
  summaryCardOperationsSchema,
  toA2uiOperations,
} from "@ziwei/contracts";
import { TOPICS, type TopicId } from "@ziwei/domain";
import type { Ymd } from "@ziwei/engine";
import { readingFor, unknownKeys, ymdString } from "../knowledge/readings.ts";
import type { ReadyKnowledge } from "../knowledge/runtime.ts";
import { PALACE_IDS, type ChartContext } from "./chart-view.ts";
import { bad, parse } from "./chart-tools.ts";
import type { UiState } from "./ui-state.ts";

export const SUMMARY_CARD_TOOL = "show_summary";

const TOPIC_NAME: Readonly<Record<TopicId, string>> = Object.fromEntries(TOPICS.map((t) => [t.id, t.name])) as Record<TopicId, string>;

export function summaryCardTool(ctx: ChartContext, k: ReadyKnowledge, asOf: Ymd): BackendTool<UiState> {
  return {
    definition: {
      name: SUMMARY_CARD_TOOL,
      description: [
        "解讀一個主題時，查完斷語後先呼叫一次：在畫面上放一張小結卡，並在命盤上標出你要講的宮位。呼叫之後再用自己的話寫解讀。",
        `palaces：這段解讀要指的宮位 id，依你要講的先後排（最多 ${SUMMARY_CARD_MAX_PALACES} 個、不可重複），盤上會標上同樣的編號。`,
        `quotes：你的解讀最倚重的斷語單元 id（lookup_readings 回傳的、同一個主題、挑最關鍵的 1 到 ${SUMMARY_CARD_MAX_QUOTES} 個、不可重複）；卡片會顯示它們的原文、來源與授權。`,
        `followUps：建議使用者接著問的問題（最多 ${SUMMARY_CARD_MAX_FOLLOW_UPS} 個、每個 ${SUMMARY_CARD_FOLLOW_UP_MAX_CHARS} 字以內、以問號結尾）；沒有就給空陣列。`,
        "卡片上不能放你自己的解讀文字；解讀寫在回答裡。",
      ].join(""),
      strict: true,
      input_schema: {
        type: "object",
        properties: {
          topic: { type: "string", enum: TOPICS.map((t) => t.id), description: `主題 id（${TOPICS.map((t) => `${t.id} ${t.name}`).join("、")}）` },
          palaces: { type: "array", items: { type: "string", enum: [...PALACE_IDS] } },
          quotes: { type: "array", items: { type: "string" } },
          followUps: { type: "array", items: { type: "string" } },
        },
        required: ["topic", "palaces", "quotes", "followUps"],
        additionalProperties: false,
      },
    },
    run(input, { toolUseId }) {
      const p = parse(summaryCardInputSchema, input);
      if (!p.ok) return p.result;
      const { topic, palaces, quotes, followUps } = p.value;
      const missing = unknownKeys(readingFor(k, ctx.chart, asOf, topic), quotes);
      if (missing.length > 0) {
        return bad(`這些單元不在這張盤「${TOPIC_NAME[topic]}」主題的讀本裡：${missing.join("、")}。只能用 lookup_readings 查到的 id；小結卡沒有顯示。`);
      }
      const ops = summaryCardOperationsSchema.safeParse(toA2uiOperations(p.value, { toolUseId, asOf: ymdString(asOf) }));
      if (!ops.success) throw new Error(`小結卡的 A2UI 操作不合 catalog：${ops.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("；")}`);
      return {
        activity: { activityType: A2UI_SURFACE_ACTIVITY_TYPE, content: { a2ui_operations: ops.data } },
        content: `畫面已顯示小結卡：${TOPIC_NAME[topic]}，標出 ${palaces.map((id) => ctx.palaceNames[id]).join("、")}，引文 ${quotes.length} 則，追問 ${followUps.length} 個。`,
      };
    },
  };
}
