// 《全書》格表偵測的共用跑法：照原書序號逐條判，unreachable 的條目沒有偵測器、直接跳過。純函式。
// 規則出處：上游 patterns-ding{gui,fu,pin}.ts 的 detectDing*（for 迴圈：沒有 fn 就 continue，命中就 push，順序即原書序號）。
import type { GeDef } from "@ziwei/domain";
import type { PatternChart } from "./view.ts";

export type GeDetector = (c: PatternChart) => boolean;

/** 一條命中的格：domain 的條目本身（序號、繁體名、status） */
export type GeHit<T extends GeDef = GeDef> = T;

/** 照格表順序判；detectors 只含有偵測器的序號（型別由 domain 的 *No 決定）。 */
export function runGeTable<T extends GeDef>(table: readonly T[], detectors: Readonly<Partial<Record<number, GeDetector>>>, c: PatternChart): GeHit<T>[] {
  const out: T[] = [];
  for (const g of table) {
    const fn = detectors[g.no];
    if (fn && fn(c)) out.push(g);
  }
  return out;
}
