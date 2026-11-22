// 《全書》卷一〈定貧賤局〉八格的偵測器（照上游嚴格版）。純函式。
// 規則出處：上游 lib/ziwei/patterns-dingpin.ts 的 DING_PIN_GE[].fn；序號、名稱、status 在 @ziwei/domain DING_PIN_GE。
// 本表八條都有偵測器（上游標 disputed 的 3、4、7 照上游選定的讀法）。
import { DING_PIN_GE, type DingPinNo } from "@ziwei/domain";
import { runGeTable, type GeDetector, type GeHit } from "./quanshu.ts";
import { KONGJIE, SHA4, isKong, isXian, sanFang, type PatternChart } from "./view.ts";

export const DING_PIN_DETECTORS: Readonly<Record<DingPinNo, GeDetector>> = {
  // 1 生不逢時：命宮坐空亡且有廉貞
  1: (c) => isKong(c, c.ming) && c.has(c.ming, "lianzhen"),
  // 2 祿逢兩殺：命宮有祿存或化祿、坐空亡，且地空地劫都在命宮
  2: (c) => {
    const b = c.ming;
    const lu = c.has(b, "lucun") || c.hasHua(b, "lu");
    return lu && isKong(c, b) && KONGJIE.every((x) => c.has(b, x));
  },
  // 3 馬落空亡：天馬守命且命宮坐空亡
  3: (c) => c.has(c.ming, "tianma") && isKong(c, c.ming),
  // 4 日月藏輝：太陽或太陰（在其所在宮）落陷，且命宮三方四正有落陷的巨門
  4: (c) => {
    const ri = c.starBranch("taiyang");
    const yue = c.starBranch("taiyin");
    if (ri < 0 || yue < 0) return false;
    const fanBei = isXian(c, ri, "taiyang") || isXian(c, yue, "taiyin");
    if (!fanBei) return false;
    return sanFang(c.ming).some((x) => c.has(x, "jumen") && isXian(c, x, "jumen"));
  },
  // 5 財與囚仇：武曲、廉貞一在命宮、一在身宮
  5: (c) => (c.has(c.ming, "wuqu") && c.has(c.shen, "lianzhen")) || (c.has(c.ming, "lianzhen") && c.has(c.shen, "wuqu")),
  // 6 一生孤貧：破軍守命且落陷
  6: (c) => c.has(c.ming, "pojun") && isXian(c, c.ming, "pojun"),
  // 7 君子在野：命宮有兩顆以上四煞，且其中一顆落陷
  7: (c) => {
    const b = c.ming;
    const sha = SHA4.filter((s) => c.has(b, s));
    if (sha.length < 2) return false;
    return sha.some((s) => isXian(c, b, s));
  },
  // 8 兩重華蓋：祿存坐命、命宮有化祿，且命宮有地空或地劫
  8: (c) => {
    const b = c.ming;
    return c.has(b, "lucun") && c.hasHua(b, "lu") && c.hasAny(b, KONGJIE);
  },
};

export type DingPinHit = GeHit<(typeof DING_PIN_GE)[number]>;

/** 判一張盤的〈定貧賤局〉格；回傳順序即原書序號。 */
export function detectDingPin(c: PatternChart): DingPinHit[] {
  return runGeTable(DING_PIN_GE, DING_PIN_DETECTORS, c);
}
