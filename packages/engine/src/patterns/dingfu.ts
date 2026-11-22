// 《全書》卷一〈定富局〉六格的偵測器（照上游嚴格版）。純函式。
// 規則出處：上游 lib/ziwei/patterns-dingfu.ts 的 DING_FU_GE[].fn；序號、名稱、status 在 @ziwei/domain DING_FU_GE。
// unreachable 的 1、4 沒有偵測器（梁相夾／拱家族，安星法上無解）。
import { DING_FU_GE, type DingFuNo } from "@ziwei/domain";
import { runGeTable, type GeDetector, type GeHit } from "./quanshu.ts";
import { nextBranch, prevBranch, type PatternChart } from "./view.ts";

export const DING_FU_DETECTORS: Readonly<Record<DingFuNo, GeDetector>> = {
  // 2 日月夾財：武曲守命或守財帛，前一宮太陰、後一宮太陽（上游只認這一種形態）
  2: (c) => {
    const wu = c.starBranch("wuqu");
    if (wu < 0) return false;
    const jia = c.has(prevBranch(wu), "taiyin") && c.has(nextBranch(wu), "taiyang");
    return (c.ming === wu && jia) || (c.palaceBranch("caibo") === wu && jia);
  },
  // 3 財祿夾馬：天馬守命，前一宮武曲、後一宮祿存
  3: (c) => {
    const b = c.ming;
    if (!c.has(b, "tianma")) return false;
    return c.has(prevBranch(b), "wuqu") && c.has(nextBranch(b), "lucun");
  },
  // 5 日月照璧：日月同在田宅宮
  5: (c) => {
    const tz = c.palaceBranch("tianzhai");
    if (tz < 0) return false;
    return c.has(tz, "taiyang") && c.has(tz, "taiyin");
  },
  // 6 金燦光輝：命在午，太陽單守（午宮只有一顆主星）
  6: (c) => c.ming === 6 && c.has(6, "taiyang") && c.majorCount(6) === 1,
};

export type DingFuHit = GeHit<(typeof DING_FU_GE)[number]>;

/** 判一張盤的〈定富局〉格；回傳順序即原書序號。 */
export function detectDingFu(c: PatternChart): DingFuHit[] {
  return runGeTable(DING_FU_GE, DING_FU_DETECTORS, c);
}
