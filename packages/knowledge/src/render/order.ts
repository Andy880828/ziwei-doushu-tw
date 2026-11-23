// 宮內星曜的排列順序（P2-3b 由全量驗證：只由年干決定）。原本寫在 pipelines 的 verify-render.ts，P2-3d2b 搬進來，
// 讓渲染器與驗證共用同一個決定點。
//
// 順序：主星（domain 宣告順序＝紫微系先、天府系後）→ 輔煞（AUX_STAR_IDS，辛年被搬動的魁鉞除外）
// → 雜曜前段（MISC_EARLY_IDS，陰干年的截空、副截除外）→ 辛年搬動的魁鉞 → 後段（陰干年的截空、副截，再來 MISC_LATE_IDS）。
import { STAR_IDS, STEMS, type StarId } from "@ziwei/domain";
import { AUX_STAR_IDS, MISC_EARLY_IDS, MISC_LATE_IDS } from "@ziwei/engine";
import { MAJOR_IDS } from "../facts/vocabulary.ts";

function starOrder(stemIdx: number): StarId[] {
  const xin = STEMS[stemIdx]!.id === "xin";
  const yin = stemIdx % 2 === 1;
  const moved: StarId[] = xin ? ["tiankui", "tianyue"] : [];
  const lateMisc: StarId[] = yin ? ["jiekong", "fujie"] : [];
  return [
    ...MAJOR_IDS,
    ...AUX_STAR_IDS.filter((s) => !moved.includes(s)),
    ...MISC_EARLY_IDS.filter((s) => !lateMisc.includes(s)),
    ...moved,
    ...lateMisc,
    ...MISC_LATE_IDS,
  ];
}

/** 年干序（STEMS 的索引）→ 宮內星曜的排列。每一列都涵蓋全部星曜、不重複（模組載入時檢查）。 */
export const STAR_ORDER_BY_STEM: readonly (readonly StarId[])[] = STEMS.map((_, i) => starOrder(i));
for (const o of STAR_ORDER_BY_STEM) if (new Set(o).size !== STAR_IDS.length || o.length !== STAR_IDS.length) throw new Error("宮內排列表沒有涵蓋全部星曜或有重複");
