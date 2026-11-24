// AG-UI 共享狀態：畫面上「現在看哪裡」。前端在兩輪之間自己改（使用者點了別的宮），下一輪帶給後端；
// 後端在一輪之中由指盤工具改，並送 STATE_DELTA。
//
// 規則（AGENTS.md「AG-UI」）：
//   - 前端送來的 state 是跨信任邊界的輸入：逐欄驗證，不合法的欄位退回預設值；有任何改動就送 STATE_SNAPSHOT 讓前端對齊。
//   - state 只放 id，不放命盤內容，也不放機密（它每一輪都會往返）。
//   - 列舉值一律取自 @ziwei/domain。
//
// chartId 的權威來源是後端：既有對話用對話綁定的那張盤；新對話用驗證過所有權的那張盤。前端送別的值會被校正。
// 出處卡（sourceCard）只放主題、asOf 與單元鍵；鍵必須是這張盤在這個主題、這個 asOf 查得到的（由呼叫端注入的 validCard 判斷），
// 否則整欄退回 null。卡片內容由前端拿這些 id 打 GET /charts/:id/sources 取。
import { sourceCardStateSchema, type SourceCardState } from "@ziwei/contracts";
import { PALACES, SIHUA, TIME_LAYERS, type PalaceId, type SihuaId, type TimeLayerId } from "@ziwei/domain";
import type { StateAdapter } from "@ziwei/agent";
import type { ChartContext } from "./chart-view.ts";

/** 畫面支援的時間層：domain TIME_LAYERS 的子集（流月以下還沒做）。 */
export const UI_TIME_LAYERS = ["natal", "decadal", "yearly"] as const satisfies readonly TimeLayerId[];
export type UiTimeLayerId = (typeof UI_TIME_LAYERS)[number];
// 守門：子集裡的每個值都要真的在 domain 裡（satisfies 只擋型別，這裡擋執行期資料被改）
for (const id of UI_TIME_LAYERS) if (!TIME_LAYERS.some((l) => l.id === id)) throw new Error(`domain 的 TIME_LAYERS 沒有 ${id}`);

export type UiTimeLayer = { layer: "natal" } | { layer: "decadal"; decadalIndex: number } | { layer: "yearly"; year: number };

export interface UiState {
  chartId: string;
  timeLayer: UiTimeLayer;
  focusPalace: PalaceId | null;
  /** 畫面上的四化飛線：從哪一宮的宮干飛出、畫哪幾種化 */
  sihuaPath: { fromPalace: PalaceId; sihua: SihuaId[] } | null;
  /** 點亮哪一宮的三方四正 */
  sanfang: PalaceId | null;
  /** 畫面上的出處卡：AI 用 show_source 指出的單元（只有 id） */
  sourceCard: SourceCardState | null;
}

export const UI_STATE_KEYS = ["chartId", "timeLayer", "focusPalace", "sihuaPath", "sanfang", "sourceCard"] as const satisfies readonly (keyof UiState)[];

const isPalace = (v: unknown): v is PalaceId => typeof v === "string" && PALACES.some((p) => p.id === v);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const sameKeys = (o: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(o).length === keys.length && keys.every((k) => k in o);

export function defaultUiState(chartId: string): UiState {
  return { chartId, timeLayer: { layer: "natal" }, focusPalace: null, sihuaPath: null, sanfang: null, sourceCard: null };
}

/** 時間層是否落在這張盤的範圍內（大限序號、流年年份）。工具與 sanitize 共用。 */
export function validTimeLayer(ctx: ChartContext, raw: unknown): UiTimeLayer | null {
  if (!isRecord(raw)) return null;
  if (raw.layer === "natal" && sameKeys(raw, ["layer"])) return { layer: "natal" };
  if (raw.layer === "decadal" && sameKeys(raw, ["layer", "decadalIndex"])) {
    const i = raw.decadalIndex;
    return Number.isInteger(i) && (i as number) >= 0 && (i as number) < ctx.decadalCount ? { layer: "decadal", decadalIndex: i as number } : null;
  }
  if (raw.layer === "yearly" && sameKeys(raw, ["layer", "year"])) {
    const y = raw.year;
    return Number.isInteger(y) && (y as number) >= ctx.yearRange.min && (y as number) <= ctx.yearRange.max ? { layer: "yearly", year: y as number } : null;
  }
  return null;
}

/** 四化種類：去重並依 domain 的 SIHUA 順序排好；有不認得的值或是空的回 null。 */
export function canonicalSihua(raw: unknown): SihuaId[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  if (!raw.every((v) => SIHUA.some((s) => s.id === v))) return null;
  return SIHUA.filter((s) => raw.includes(s.id)).map((s) => s.id);
}

export interface SanitizeReport {
  state: UiState;
  corrected: boolean;
  /** 被校正的欄位名稱（只給 log，不含值） */
  correctedFields: string[];
}

/** 出處卡的單元是否確實是這張盤查得到的（主題、asOf、每個鍵）。由端點用知識圖譜建好注入 */
export type SourceCardCheck = (card: SourceCardState) => boolean;

/** 逐欄驗證前端送來的 state。 */
export function sanitizeUiState(ctx: ChartContext, raw: unknown, validCard: SourceCardCheck): SanitizeReport {
  const r = isRecord(raw) ? raw : {};
  const fields: string[] = [];
  if (!isRecord(raw)) fields.push("(root)");
  for (const k of Object.keys(r)) if (!(UI_STATE_KEYS as readonly string[]).includes(k)) fields.push(k);

  const def = defaultUiState(ctx.chartId);
  if (r.chartId !== ctx.chartId) fields.push("chartId");

  let timeLayer = validTimeLayer(ctx, r.timeLayer);
  if (!timeLayer) {
    fields.push("timeLayer");
    timeLayer = def.timeLayer;
  }

  let focusPalace: PalaceId | null = null;
  if (r.focusPalace === null || isPalace(r.focusPalace)) focusPalace = r.focusPalace;
  else fields.push("focusPalace");

  let sihuaPath: UiState["sihuaPath"] = null;
  if (r.sihuaPath !== null) {
    const p = r.sihuaPath;
    const sihua = isRecord(p) ? canonicalSihua(p.sihua) : null;
    if (isRecord(p) && sameKeys(p, ["fromPalace", "sihua"]) && isPalace(p.fromPalace) && sihua) {
      sihuaPath = { fromPalace: p.fromPalace, sihua };
      if (JSON.stringify(sihua) !== JSON.stringify(p.sihua)) fields.push("sihuaPath.sihua");
    } else fields.push("sihuaPath");
  }

  let sanfang: PalaceId | null = null;
  if (r.sanfang === null || isPalace(r.sanfang)) sanfang = r.sanfang;
  else fields.push("sanfang");

  let sourceCard: SourceCardState | null = null;
  if (r.sourceCard !== null) {
    const c = sourceCardStateSchema.safeParse(r.sourceCard);
    if (c.success && validCard(c.data)) sourceCard = c.data;
    else fields.push("sourceCard");
  }

  return { state: { chartId: ctx.chartId, timeLayer, focusPalace, sihuaPath, sanfang, sourceCard }, corrected: fields.length > 0, correctedFields: fields };
}

/** 給 @ziwei/agent 迴圈用的 StateAdapter。onCorrected 只拿到欄位名稱（給 log）。 */
export function uiStateAdapter(ctx: ChartContext, validCard: SourceCardCheck, onCorrected: (fields: string[]) => void): StateAdapter<UiState> {
  return {
    sanitize(raw) {
      const r = sanitizeUiState(ctx, raw, validCard);
      if (r.corrected) onCorrected(r.correctedFields);
      return { state: r.state, corrected: r.corrected };
    },
    describe: (s) => `<ui_state>${JSON.stringify(s)}</ui_state>`,
  };
}
