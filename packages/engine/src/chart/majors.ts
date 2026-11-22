// 十四主星：紫微定位、紫微系與天府系安星、空宮與借對宮。純函式。
// 規則出處：iztro 2.6.1 star/location.js（getStartIndex）與 star/majorStar.js（getMajorStar），
// 空宮與借對宮出自上游 lib/ziwei/algorithm.ts 的「借对宫结构化字段」。
import { STARS, mod, type StarId, type WuxingJu } from "@ziwei/domain";
import type { ChartFrame } from "./frame.ts";

/** 宮序以寅宮為 0（與 ChartFrame.palaces 相同）。 */

/** 紫微系：從紫微所在宮「逆」數，位移 i 宮安一顆；null 表示空一宮。（安紫微諸星訣） */
const ZIWEI_GROUP: readonly (StarId | null)[] = ["ziwei", "tianji", null, "taiyang", "wuqu", "tiantong", null, null, "lianzhen"];
/** 天府系：從天府所在宮「順」數；null 表示空一宮。（安天府諸星訣：七殺後空三宮才是破軍） */
const TIANFU_GROUP: readonly (StarId | null)[] = ["tianfu", "taiyin", "tanlang", "jumen", "tianxiang", "tianliang", "qisha", null, null, null, "pojun"];

export interface ZiweiPlacement {
  /** 紫微所在宮序（寅=0） */
  ziweiOrder: number;
  /** 天府所在宮序（寅=0）；與紫微對稱於寅申軸 */
  tianfuOrder: number;
}

/**
 * 紫微定位（起紫微星訣：六五四三二，酉午亥辰丑，局數除日數，商數宮前走，數無餘便起虎口，日數小於局還直宮中守）。
 * 農曆日加上 offset 直到能被局數整除；商（取 12 的餘數）減一為起點（寅起算），
 * offset 為偶數逆時針（宮序加）、奇數順時針（宮序減）。
 * 照抄 iztro：先 `quotient %= 12` 再減一，所以商為 12 的倍數時落在寅宮前一格（丑，order 11）再位移。
 *
 * lunarDay 必須是 1 以上的整數；呼叫端傳排盤依據的日（basis.ts 的 day：bySolar 是真實農曆日，byLunar 是換算後夾過的日）。
 */
export function placeZiwei(ju: Pick<WuxingJu, "num">, lunarDay: number): ZiweiPlacement {
  if (!Number.isInteger(lunarDay) || lunarDay < 1) throw new RangeError(`農曆日必須是 1 以上的整數：${lunarDay}`);
  const n = ju.num;
  let offset = 0;
  while ((lunarDay + offset) % n !== 0) offset++;
  const quotient = Math.floor((lunarDay + offset) / n) % 12;
  const base = quotient - 1;
  const ziweiOrder = mod(offset % 2 === 0 ? base + offset : base - offset, 12);
  return { ziweiOrder, tianfuOrder: mod(-ziweiOrder, 12) };
}

export interface MajorPalace {
  /** 此宮的主星（依安星順序：紫微系先、天府系後） */
  majors: readonly StarId[];
  isEmpty: boolean;
  /** 空宮才有：借的對宮（宮序）。對宮永遠存在，所以空宮必有借宮；借到的主星可能仍是空的（雙空宮） */
  borrowedFromOrder?: number;
}

export interface MajorsLayout extends ZiweiPlacement {
  /** 十二宮，依寅宮起的順序 */
  palaces: readonly MajorPalace[];
}

/** 安十四主星並標出空宮與借對宮。 */
export function placeMajors(frame: Pick<ChartFrame, "wuxingJu">, lunarDay: number): MajorsLayout {
  const { ziweiOrder, tianfuOrder } = placeZiwei(frame.wuxingJu, lunarDay);
  const stars: StarId[][] = Array.from({ length: 12 }, () => []);
  ZIWEI_GROUP.forEach((s, i) => { if (s) stars[mod(ziweiOrder - i, 12)]!.push(s); });
  TIANFU_GROUP.forEach((s, i) => { if (s) stars[mod(tianfuOrder + i, 12)]!.push(s); });
  const palaces = stars.map((majors, order): MajorPalace => {
    const isEmpty = majors.length === 0;
    return isEmpty ? { majors, isEmpty, borrowedFromOrder: mod(order + 6, 12) } : { majors, isEmpty };
  });
  return { ziweiOrder, tianfuOrder, palaces };
}

/** 供差分與顯示用：主星 id → 上游字串。 */
export const majorUpstreamName = (id: StarId): string => STARS[id].upstream;
