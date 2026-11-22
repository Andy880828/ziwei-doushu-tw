// 整張本命盤的組裝，以及「現在」相關的欄位（虛歲、目前大限）。純函式。
//
// 本命盤本身不含任何與「現在」有關的欄位；虛歲與目前大限一律由 natalAsOf(chart, asOf) 另算，
// asOf 由呼叫端傳入（上游 generateChart 讀系統時鐘，這裡不讀）。
//
// 宮內星曜的順序照上游 generateChart 的組裝順序（lib/ziwei/algorithm.ts）：
//   1. 主星（iztro majorStars：紫微系先、天府系後）
//   2. 輔煞星（iztro minorStars 的 push 順序），但不含被上游魁鉞修正搬走的星
//   3. 雜曜 early（iztro adjectiveStars，接著上游補上的龍德、劫煞）
//   4. 被搬動的魁鉞（applySchoolKuiyue 在組完十二宮之後才 relocate，push 到目標宮最後）
//   5. 雜曜 late（陰干年對調的截空副截、大耗、副旬：都在魁鉞修正之後才加）
import type { GenderId, LeapMonthPolicy, StarId } from "@ziwei/domain";
import { calendarInfo, solarToLunar, stemIndexOf, type CalendarInfo, type Ymd } from "../calendar/index.ts";
import { placeAuxFromBasis, type AuxPlacement } from "./auxiliary.ts";
import { chartBasis, type ChartBasis, type ChartBasisOptions } from "./basis.ts";
import { computeDecadal, type DecadalPlacement, type DecadalRange } from "./decadal.ts";
import { computeFrame, type ChartFrame, type FramePalace } from "./frame.ts";
import { placeMajors } from "./majors.ts";
import { placeMiscFromBasis, type MiscPlacement } from "./misc.ts";
import { natalSihua, type SihuaMap } from "./sihua.ts";

/** 排盤輸入：排盤日（真太陽時與晚子時的換日已在上一層處理）、時辰支、性別、閏月口徑 */
export interface NatalChartInput extends Ymd {
  /** 時辰支 0–11（子=0） */
  hourBranchIndex: number;
  gender: GenderId;
  leapMonthPolicy: LeapMonthPolicy;
}

export interface NatalPalace extends FramePalace {
  /** 宮序（寅=0） */
  order: number;
  /** 宮內全部星曜，依上游的組裝順序（見檔頭） */
  stars: readonly StarId[];
  /** 此宮的主星 */
  majors: readonly StarId[];
  isEmpty: boolean;
  /** 空宮才有：借的對宮（宮序） */
  borrowedFromOrder?: number;
  decadal: DecadalRange;
}

export interface NatalChart {
  /** 輸入的回顯 */
  input: NatalChartInput;
  calendar: CalendarInfo;
  basis: ChartBasis;
  frame: ChartFrame;
  ziweiOrder: number;
  tianfuOrder: number;
  aux: AuxPlacement;
  misc: MiscPlacement;
  sihua: SihuaMap;
  decadal: DecadalPlacement;
  /** 十二宮，依寅宮起的順序 */
  palaces: readonly NatalPalace[];
}

/** 排一張本命盤。options 是具名設定（不給＝上游口徑），不回顯在 input 裡。 */
export function natalChart(input: NatalChartInput, options: ChartBasisOptions = {}): NatalChart {
  const { year, month, day, hourBranchIndex, gender, leapMonthPolicy } = input;
  const calendar = calendarInfo({ year, month, day }, hourBranchIndex, leapMonthPolicy);
  const basis = chartBasis(calendar, hourBranchIndex, options);
  const frame = computeFrame(basis, gender);
  const majors = placeMajors(frame, basis.day);
  const aux = placeAuxFromBasis(basis);
  const misc = placeMiscFromBasis(basis, frame, aux);
  const sihua = natalSihua(stemIndexOf(basis.yearPillar));
  const decadal = computeDecadal(frame);
  const palaces = frame.palaces.map((p, order): NatalPalace => {
    const mp = majors.palaces[order]!;
    const auxHere = aux.palaces[order]!;
    const miscHere = misc.palaces[order]!;
    const stars: StarId[] = [
      ...mp.majors,
      ...auxHere.filter((id) => !aux.moved.has(id)),
      ...miscHere.early,
      ...auxHere.filter((id) => aux.moved.has(id)),
      ...miscHere.late,
    ];
    return {
      ...p,
      order,
      stars,
      majors: mp.majors,
      isEmpty: mp.isEmpty,
      ...(mp.borrowedFromOrder !== undefined ? { borrowedFromOrder: mp.borrowedFromOrder } : {}),
      decadal: decadal.byOrder[order]!,
    };
  });
  return { input: { ...input }, calendar, basis, frame, ziweiOrder: majors.ziweiOrder, tianfuOrder: majors.tianfuOrder, aux, misc, sihua, decadal, palaces };
}

export interface NatalAsOf {
  /** 虛歲：asOf 所在農曆年 − 出生農曆年 + 1（正月初一換歲，與上游 iztro ageDivide:'normal' 相同；可能 ≤ 0） */
  nominalAge: number;
  /** 目前大限在 chart.decadal.sequence 的索引；不在任何大限內（年紀太小或超過最後一限）是 -1 */
  decadalIndex: number;
  /** 目前大限所在的宮序；沒有時為 null */
  decadalOrder: number | null;
}

/**
 * 與「現在」有關的欄位。asOf 是「現在」的民用日期（時區換算由呼叫端先做完，引擎不讀時鐘、不讀時區）。
 * 規則出處：iztro 2.6.1 astro/FunctionalAstrolabe.js _getHoroscopeBySolarDate（nominalAge）與上游
 * generateChart 的 currentDaXianIndex、isCurrentDaXian（虛歲落在 [startAge, endAge] 的那一限）。
 */
export function natalAsOf(chart: NatalChart, asOf: Ymd): NatalAsOf {
  const nominalAge = solarToLunar(asOf).year - chart.basis.lunarYear + 1;
  const decadalIndex = chart.decadal.sequence.findIndex((d) => nominalAge >= d.startAge && nominalAge <= d.endAge);
  return { nominalAge, decadalIndex, decadalOrder: decadalIndex < 0 ? null : chart.decadal.sequence[decadalIndex]!.order };
}
