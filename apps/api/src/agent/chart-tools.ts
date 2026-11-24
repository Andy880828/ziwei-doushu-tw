// AI 的後端工具：讀命盤（read_chart、read_year）與指盤（focus_palace、show_sihua_path、highlight_sanfang、set_time_layer、clear_marks）。
//
// 指盤一律是後端工具（AGENTS.md「AG-UI」）：執行時改共享狀態，迴圈送 STATE_DELTA，同一輪內就反映到畫面。
// 不做成前端工具：前端工具的結果只能跨輪帶回，使用者在兩輪之間重整頁面，後端就卡在等結果。
//
// 工具只操作「這一輪綁定的那張盤」（ChartContext 由端點在檢查所有權後建好），參數裡沒有 chartId，
// 模型無從要求讀別人的盤。參數用 domain 的 id，由 zod 再驗一次（strict 工具定義只是給模型的提示，不是信任邊界）。
//
// 斷語查詢與小結卡（lookup_readings、show_summary）在 knowledge-tools.ts。
import type Anthropic from "@anthropic-ai/sdk";
import type { BackendTool, StateChange, ToolResult } from "@ziwei/agent";
import type { JsonPatchOperation } from "@ag-ui/core";
import { z } from "zod";
import { PALACE_IDS, SIHUA_IDS, flyingSihua, natalView, sanfangOf, yearView, type ChartContext } from "./chart-view.ts";
import { UI_TIME_LAYERS, validTimeLayer, type UiState, type UiTimeLayer } from "./ui-state.ts";

export const json = (v: unknown): string => JSON.stringify(v);
export const bad = (msg: string): ToolResult<UiState> => ({ content: msg, isError: true });

export function change(state: Readonly<UiState>, patch: Partial<UiState>): StateChange<UiState> {
  const next: UiState = { ...state, ...patch };
  // sanitize 保證每個欄位都存在，所以一律用 replace
  const ops: JsonPatchOperation[] = (Object.keys(patch) as (keyof UiState)[]).map((k) => ({ op: "replace", path: `/${k}`, value: next[k] }));
  return { next, patch: ops };
}

/** 驗證工具參數；不合法回給模型一個 is_error 結果（不丟例外：丟例外會讓整輪以 tool_failed 結束）。 */
export function parse<S extends z.ZodType>(schema: S, input: unknown): { ok: true; value: z.infer<S> } | { ok: false; result: ToolResult<UiState> } {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, value: r.data };
  return { ok: false, result: bad(`參數不合法：${r.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("；")}`) };
}

const palaceSchema = z.enum(PALACE_IDS);
export const noArgs: Anthropic.Tool.InputSchema = { type: "object", properties: {}, required: [], additionalProperties: false };
const palaceProp = { type: "string", enum: [...PALACE_IDS], description: "宮位 id（ming 命宮、xiongdi 兄弟、fuqi 夫妻、zinv 子女、caibo 財帛、jie 疾厄、qianyi 遷移、puyi 僕役、guanlu 官祿、tianzhai 田宅、fude 福德、fumu 父母）" } as const;

export function chartTools(ctx: ChartContext): BackendTool<UiState>[] {
  return [
    {
      definition: {
        name: "read_chart",
        description: "讀這張本命盤的結構化內容：十二宮的干支、星曜（含亮度、生年四化）、命主身主、五行局、大限。回答前先讀，不要憑記憶。",
        strict: true,
        input_schema: noArgs,
      },
      run: () => ({ content: json(natalView(ctx)) }),
    },
    {
      definition: {
        name: "read_year",
        description: `讀某個流年的時間層：虛歲、所屬大限、流年命宮落在本命哪一宮、流年四化與大限四化落在哪一宮。year 是農曆流年的年份（例：2026），範圍 ${ctx.yearRange.min}–${ctx.yearRange.max}。`,
        strict: true,
        input_schema: { type: "object", properties: { year: { type: "integer" } }, required: ["year"], additionalProperties: false },
      },
      run(input) {
        const p = parse(z.strictObject({ year: z.number().int() }), input);
        if (!p.ok) return p.result;
        const r = yearView(ctx, p.value.year);
        return r.kind === "ok" ? { content: json(r.view) } : bad(`查不到 ${p.value.year} 年：這張盤可查的流年是 ${ctx.yearRange.min}–${ctx.yearRange.max}`);
      },
    },
    {
      definition: {
        name: "focus_palace",
        description: "讓畫面聚焦在某一宮。講解某一宮時先呼叫。",
        strict: true,
        input_schema: { type: "object", properties: { palace: palaceProp }, required: ["palace"], additionalProperties: false },
      },
      run(input, { state }) {
        const p = parse(z.strictObject({ palace: palaceSchema }), input);
        if (!p.ok) return p.result;
        return { content: `畫面已聚焦在${ctx.palaceNames[p.value.palace]}`, stateChange: change(state, { focusPalace: p.value.palace }) };
      },
    },
    {
      definition: {
        name: "show_sihua_path",
        description: "在畫面上畫出某一宮宮干飛出的四化路徑，並回傳每一化落在哪一宮。sihua 是要畫的種類（lu 祿、quan 權、ke 科、ji 忌）。",
        strict: true,
        input_schema: {
          type: "object",
          properties: { fromPalace: palaceProp, sihua: { type: "array", items: { type: "string", enum: [...SIHUA_IDS] } } },
          required: ["fromPalace", "sihua"],
          additionalProperties: false,
        },
      },
      run(input, { state }) {
        const p = parse(z.strictObject({ fromPalace: palaceSchema, sihua: z.array(z.enum(SIHUA_IDS)).min(1) }), input);
        if (!p.ok) return p.result;
        const sihua = SIHUA_IDS.filter((s) => p.value.sihua.includes(s));
        const lands = flyingSihua(ctx, p.value.fromPalace, sihua);
        return { content: json({ 飛出宮: ctx.palaceNames[p.value.fromPalace], 四化: lands }), stateChange: change(state, { sihuaPath: { fromPalace: p.value.fromPalace, sihua } }) };
      },
    },
    {
      definition: {
        name: "highlight_sanfang",
        description: "在畫面上點亮某一宮的三方四正（本宮、兩個三合宮、對宮），並回傳是哪四宮。",
        strict: true,
        input_schema: { type: "object", properties: { palace: palaceProp }, required: ["palace"], additionalProperties: false },
      },
      run(input, { state }) {
        const p = parse(z.strictObject({ palace: palaceSchema }), input);
        if (!p.ok) return p.result;
        return { content: json({ 三方四正: sanfangOf(ctx, p.value.palace) }), stateChange: change(state, { sanfang: p.value.palace }) };
      },
    },
    {
      definition: {
        name: "set_time_layer",
        description: `切換畫面的時間層。layer：natal 本命、decadal 大限（要給 decadalIndex，0 起算，見 read_chart 的大限）、yearly 流年（要給 year，範圍 ${ctx.yearRange.min}–${ctx.yearRange.max}）。`,
        strict: true,
        input_schema: {
          type: "object",
          properties: { layer: { type: "string", enum: [...UI_TIME_LAYERS] }, decadalIndex: { type: "integer" }, year: { type: "integer" } },
          required: ["layer"],
          additionalProperties: false,
        },
      },
      run(input, { state }) {
        const p = parse(z.strictObject({ layer: z.enum(UI_TIME_LAYERS), decadalIndex: z.number().int().optional(), year: z.number().int().optional() }), input);
        if (!p.ok) return p.result;
        const { layer, decadalIndex, year } = p.value;
        const candidate: unknown = layer === "natal" ? { layer } : layer === "decadal" ? { layer, decadalIndex } : { layer, year };
        const timeLayer: UiTimeLayer | null = validTimeLayer(ctx, candidate);
        if (!timeLayer) {
          return bad(layer === "decadal" ? `decadalIndex 要是 0–${ctx.decadalCount - 1} 的整數` : layer === "yearly" ? `year 要是 ${ctx.yearRange.min}–${ctx.yearRange.max} 的整數` : "參數不合法");
        }
        return { content: `畫面已切換到${json(timeLayer)}`, stateChange: change(state, { timeLayer }) };
      },
    },
    {
      definition: {
        name: "clear_marks",
        description: "清掉畫面上的聚焦、四化路徑與三方四正標示（時間層不變）。",
        strict: true,
        input_schema: noArgs,
      },
      run: (_input, { state }) => ({ content: "已清除畫面標示", stateChange: change(state, { focusPalace: null, sihuaPath: null, sanfang: null }) }),
    },
  ];
}
