// 去倪師版本（kg.nc_free_variants，P2-4 草稿）→ 圖譜檔的 variant。只收 review_status = approved 的；目前 507 份全是 pending，
// 所以實際輸出 0 份，關閉倪師層時 mixed 全部移除（待審清單 ③）。這裡的程式是為了使用者審過之後不必再改圖譜格式。
//
// 單元層（內容、結構單元）：直接換成 draft_s／draft_t。
// 樣板層（渲染產生器）：草稿是樣板（槽位寫成 {P} 等記號、slot_map 指出保留的是原樣板的第幾個槽位），但產生器的槽位是「家族槽位」
// （星曜串列整段是一個槽位）。對應方式：把原樣板與草稿各自依 render-common 的 decompose 拆成家族，槽位值填入代表原槽位序號的
// 私用區字元，草稿的每個家族槽位必須恰好對到原家族的某一個槽位（同一組原槽位）。一個產生器底下有多個樣板時，每個樣板都要有
// 審過的草稿、而且對出相同的結果才採用；對不起來就不採用（回報原因，關閉倪師層時照樣移除），不猜。
import type { GeneratorVariant } from "@ziwei/knowledge";
import { decompose } from "../induce/render-common.ts";

const PUA = 0xe000;
const marker = (i: number): string => String.fromCharCode(PUA + i);
const markersIn = (s: string): string => [...s].filter((c) => c.charCodeAt(0) >= PUA && c.charCodeAt(0) < PUA + 4096).join(",");

export interface TemplateVariantInput {
  templateS: string;
  slotCount: number;
  dropped: boolean;
  draftS: string | null;
  slotMap: readonly number[] | null;
}

/** 一個產生器（lead、trail 固定）在一個樣板上的草稿 → 家族層的 variant；對不起來回傳原因字串。 */
export function templateVariant(t: TemplateVariantInput, lead: string, trail: string, license: string): GeneratorVariant | string {
  if (t.dropped) return { dropped: true };
  if (t.draftS === null || t.slotMap === null) return "草稿沒有內容";
  const orig = decompose(t.templateS, Array.from({ length: t.slotCount }, (_, i) => marker(i)), lead, trail);
  const draft = decompose(t.draftS, t.slotMap.map(marker), lead, trail);
  const byMarkers = new Map(orig.values.map((v, i) => [markersIn(v), i]));
  const slotIdx: number[] = [];
  for (let j = 0; j < draft.values.length; j++) {
    const i = byMarkers.get(markersIn(draft.values[j]!));
    if (i === undefined || orig.kinds[i] !== draft.kinds[j]) return `草稿第 ${j} 個家族槽位（${draft.kinds[j]}）對不到原樣板的槽位`;
    slotIdx.push(i);
  }
  return { dropped: false, parts: draft.parts, slotIdx, license };
}

/** 同一產生器的各樣板結果要完全相同才採用。 */
export function mergeVariants(vs: readonly (GeneratorVariant | string)[]): GeneratorVariant | string {
  if (vs.length === 0) return "沒有樣板";
  const bad = vs.find((v) => typeof v === "string");
  if (bad !== undefined) return bad;
  const key = (v: GeneratorVariant | string): string => JSON.stringify(v);
  const k0 = key(vs[0]!);
  if (vs.some((v) => key(v) !== k0)) return "同一產生器的各樣板草稿對出不同的家族";
  return vs[0]!;
}
