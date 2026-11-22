// 時間層：大限、童限、流年、流月、流日、流時的天干與四化。純函式：輸入本命盤與農曆目標時間，不讀時鐘、不查 manifest。
// 規則出處：上游 lib/ziwei/sihua.ts 與 yunxian-context.ts。四化表只有 chart/sihua.ts 一份（natalSihua 本來就是「依天干」）。
//
// 照抄的上游怪癖：
// - 流年天干、地支用農曆流年的年序號直接算 (year − 4) 取模（正月初一換年，與目標以農曆表示一致）。
// - 虛歲 = 流年 − 本命盤排盤農曆年 + 1；大限區間首尾均含；超出最後一限或虛歲 ≤ 0 是 -1（不回退到「現在」的大限）。
// - 童限只在 1 ≤ 虛歲 < 第一限起始歲數；大命宮 = 命宮地支 + 偏移 {1:0, 2:−4, 3:−5, 4:−2, 5:+2}，宮干取該宮。
// - 流月：閏月日 > 15 改算下一月（12 → 1），且只有這時（閏十二月）才改用下一年的年干；閏月 ≤ 15 算本月。
// - 流時干由流日干以五鼠遁起；流日不存在時流日與流時皆 null。
import { branchIndex, mod, stemIndex, type SihuaId, type StarId } from "@ziwei/domain";
import { lunarDayPillar, stemIndexOf } from "../calendar/index.ts";
import { natalSihua, type NatalChart } from "../chart/index.ts";

/** 農曆目標時間。year 是農曆流年的年序號（與公曆年同一個數字，如 2026＝丙午年） */
export interface HoroscopeTarget {
  year: number;
  /** 農曆月 1–12（閏月也填所閏的月，另以 isLeapMonth 標示） */
  month: number;
  isLeapMonth: boolean;
  day: number;
  /** 流時的時辰支 0–11 */
  hourBranchIndex: number;
}

/** 一層的天干與該天干的四化（四化→星）。 */
export interface StemLayer {
  stemIndex: number;
  transforms: Readonly<Record<SihuaId, StarId>>;
}

export interface HoroscopeResult {
  /** 流年所屬的大限（chart.decadal.sequence 的索引）；童限或超出範圍是 -1 */
  decadalIndex: number;
  isChildhood: boolean;
  /** decadalIndex ≥ 0 時有值：該大限所在宮的地支、起始農曆流年、宮干與四化 */
  decadal: (StemLayer & { branchIndex: number; startYear: number }) | null;
  /** 童限時有值：童限大命宮的地支、宮干與四化 */
  childhood: (StemLayer & { branchIndex: number }) | null;
  yearly: StemLayer & { branchIndex: number };
  /** month 是實際用來起干的月（閏月下半月已進月） */
  monthly: StemLayer & { month: number };
  /** 該農曆日不存在時為 null（流時同） */
  daily: StemLayer | null;
  hourly: StemLayer | null;
}

/** 依天干取四化層。 */
function layerOf(stem: number): StemLayer {
  const byStar = natalSihua(stem);
  const transforms = {} as Record<SihuaId, StarId>;
  for (const [star, h] of Object.entries(byStar) as [StarId, SihuaId][]) transforms[h] = star;
  return { stemIndex: stem, transforms };
}

/** 流年天干／地支：(年 − 4) 取模 */
const yearStemOf = (year: number): number => mod(year - 4, 10);
const yearBranchOf = (year: number): number => mod(year - 4, 12);

/** 童限大命宮相對命宮地支的偏移（虛歲 1–5） */
const CHILDHOOD_OFFSET: Readonly<Record<number, number>> = { 1: 0, 2: -4, 3: -5, 4: -2, 5: 2 };

/** 五虎遁：流月天干（month 已是實際月 1–12） */
const liuYueStem = (yearStem: number, month: number): number => (((yearStem % 5) * 2 + 2) + (month - 1)) % 10;

/** 五鼠遁：流時天干 */
const liuShiStem = (dayStem: number, hourBranch: number): number => ((dayStem % 5) * 2 + hourBranch) % 10;

export function horoscope(chart: NatalChart, t: HoroscopeTarget): HoroscopeResult {
  if (!Number.isInteger(t.hourBranchIndex) || t.hourBranchIndex < 0 || t.hourBranchIndex > 11) throw new RangeError(`時辰支必須是 0–11 的整數：${t.hourBranchIndex}`);
  if (!Number.isInteger(t.month) || t.month < 1 || t.month > 12) throw new RangeError(`農曆月必須是 1–12 的整數：${t.month}`);
  const age = t.year - chart.basis.lunarYear + 1;
  const seq = chart.decadal.sequence;
  const decadalIndex = seq.findIndex((d) => age >= d.startAge && age <= d.endAge);
  const firstStart = seq[0]!.startAge;
  const isChildhood = age >= 1 && age < firstStart;
  const palaceAt = (branch: number) => {
    const p = chart.palaces.find((x) => branchIndex(x.branch.id) === branch);
    if (!p) throw new RangeError(`本命盤沒有地支 ${branch} 的宮位`);
    return p;
  };

  let decadal: HoroscopeResult["decadal"] = null;
  if (decadalIndex >= 0) {
    const d = seq[decadalIndex]!;
    const p = chart.palaces[d.order]!;
    decadal = { ...layerOf(stemIndex(p.stem.id)), branchIndex: branchIndex(p.branch.id), startYear: chart.basis.lunarYear + d.startAge - 1 };
  }
  let childhood: HoroscopeResult["childhood"] = null;
  if (isChildhood) {
    const offset = CHILDHOOD_OFFSET[age];
    if (offset === undefined) throw new RangeError(`童限虛歲 ${age} 不在偏移表內（1–5）`);
    const p = palaceAt(mod(branchIndex(chart.frame.mingBranch.id) + offset, 12));
    childhood = { ...layerOf(stemIndex(p.stem.id)), branchIndex: branchIndex(p.branch.id) };
  }

  const yearStem = yearStemOf(t.year);
  const lower = t.isLeapMonth && t.day > 15; // 閏月下半月進下一月
  const month = lower ? (t.month >= 12 ? 1 : t.month + 1) : t.month;
  const monthYearStem = lower && month === 1 ? yearStemOf(t.year + 1) : yearStem;
  const dayPillar = lunarDayPillar(t.year, t.month, t.isLeapMonth, t.day);
  const dayStem = dayPillar ? stemIndexOf(dayPillar) : null;
  return {
    decadalIndex: decadalIndex,
    isChildhood,
    decadal,
    childhood,
    yearly: { ...layerOf(yearStem), branchIndex: yearBranchOf(t.year) },
    monthly: { ...layerOf(liuYueStem(monthYearStem, month)), month },
    daily: dayStem === null ? null : layerOf(dayStem),
    hourly: dayStem === null ? null : layerOf(liuShiStem(dayStem, t.hourBranchIndex)),
  };
}
