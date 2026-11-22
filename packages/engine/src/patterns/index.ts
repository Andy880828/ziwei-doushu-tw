// 格局偵測。輸入是本命盤（natalChart 的結果），先轉成按地支索引的 PatternChart 再判。
export * from "./view.ts";
export * from "./quanshu.ts";
export * from "./dinggui.ts";
export * from "./dingfu.ts";
export * from "./dingpin.ts";
export * from "./dingza.ts";
export * from "./main.ts";

import type { NatalChart } from "../chart/index.ts";
import { detectDingFu, type DingFuHit } from "./dingfu.ts";
import { detectDingGui, type DingGuiHit } from "./dinggui.ts";
import { detectDingPin, type DingPinHit } from "./dingpin.ts";
import { detectLoosePatterns, mergeQuanshu, type MainPatternEntry } from "./main.ts";
import { patternChart, type PatternChart } from "./view.ts";

/** 《全書》三張以命盤為單位的格表的命中結果 */
export interface QuanshuHits {
  dinggui: DingGuiHit[];
  dingfu: DingFuHit[];
  dingpin: DingPinHit[];
}

const quanshuOf = (c: PatternChart): QuanshuHits => ({ dinggui: detectDingGui(c), dingfu: detectDingFu(c), dingpin: detectDingPin(c) });

/** 判一張本命盤的定貴局、定富局、定貧賤局。 */
export function detectQuanshu(chart: NatalChart): QuanshuHits {
  return quanshuOf(patternChart(chart));
}

/** 主格局清單（上游 detectPatterns）：寬鬆版偵測後併入《全書》嚴格版。 */
export function detectMainPatterns(chart: NatalChart): MainPatternEntry[] {
  const c = patternChart(chart);
  return mergeQuanshu(detectLoosePatterns(c), quanshuOf(c));
}
