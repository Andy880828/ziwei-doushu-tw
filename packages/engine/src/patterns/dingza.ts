// 《紫微斗數全書》卷一〈定雜局〉八格的偵測器。純函式：輸入是本命盤，輸出是「哪一格在哪個運限成立」。
// 規則出處：上游 lib/ziwei/patterns-dingza.ts（逐條照做，差分關卡 patterns@dingza 把關）。
//
// 與前三張格表的根本差別：命中單位是運限（大限或流年），不是命盤。
//
// 共用度量（八條共用同一套口徑，各條不可另判）：
//  - 宮弱：無主星，或主星的亮度全為「陷」（沒有亮度的主星不算陷）；
//  - 宮強：有主星且至少一顆為廟或旺；
//  - 限好：限命宮強，且限命三方四正會吉星 >= 2，且六煞 <= 1；
//  - 吉星：左輔右弼、昌曲、魁鉞、祿存、天馬，另加主星的祿權科（不含忌）；
//  - 空亡：旬空、副旬、截空、副截（上游另列的「截路」「空亡」兩個名稱，盤上不曾出現）；
//  - 流年地支：以公曆年序近似 (出生年 + 虛歲 - 5) mod 12，不是農曆年。立春與農曆新年之間
//    的那段日子，近似會差一年；這是上游的口徑，照做（要換成農曆是另一個決定，不是這裡的 bug）。
//    流年四化不立。
// 上游 palaces 從寅宮起排，這裡一律按地支查，不按陣列索引。
import { DING_ZA_GE, STARS, branchIndex, mod, type DingZaNo, type DingZaStatus, type DingZaUnit, type Palace, type StarId } from "@ziwei/domain";
import { brightnessOf } from "../chart/brightness.ts";
import type { NatalChart, NatalPalace } from "../chart/natal.ts";

const SHA: ReadonlySet<StarId> = new Set<StarId>(["qingyang", "tuoluo", "huoxing", "lingxing", "dikong", "dijie"]);
const JI: ReadonlySet<StarId> = new Set<StarId>(["zuofu", "youbi", "wenchang", "wenqu", "tiankui", "tianyue", "lucun", "tianma"]);
const KONG: ReadonlySet<StarId> = new Set<StarId>(["xunkong", "fuxun", "jiekong", "fujie"]);
/** 四墓庫：丑辰未戌 */
const MU_BRANCHES: readonly number[] = [1, 4, 7, 10];

/** 以地支序號（子=0）查宮 */
interface View {
  chart: NatalChart;
  at: (branch: number) => NatalPalace;
}

function viewOf(chart: NatalChart): View {
  const byBranch = new Map<number, NatalPalace>(chart.palaces.map((p) => [branchIndex(p.branch.id), p]));
  return {
    chart,
    at: (branch) => {
      const p = byBranch.get(mod(branch, 12));
      if (!p) throw new Error(`定雜局：盤上找不到地支 ${branch} 的宮`);
      return p;
    },
  };
}

/** 本宮、三合、對宮 */
const sanFang = (b: number): number[] => [b, (b + 4) % 12, (b + 8) % 12, (b + 6) % 12];
const isMajor = (id: StarId): boolean => STARS[id].category === "major";
const brightId = (id: StarId, branch: number) => brightnessOf(id, branch)?.id;

const majorsAt = (v: View, b: number): StarId[] => v.at(b).stars.filter(isMajor);
const has = (v: View, b: number, id: StarId): boolean => v.at(b).stars.includes(id);
const isLu = (v: View, id: StarId): boolean => v.chart.sihua[id] === "lu";
/** 祿存或化祿 */
const hasLuIn = (v: View, b: number): boolean => v.at(b).stars.some((id) => id === "lucun" || isLu(v, id));

const isWeak = (v: View, b: number): boolean => {
  const m = majorsAt(v, b);
  return m.length === 0 || m.every((id) => brightId(id, b) === "xian");
};
const isStrong = (v: View, b: number): boolean => majorsAt(v, b).some((id) => brightId(id, b) === "miao" || brightId(id, b) === "wang");

const jiCount = (v: View, bs: number[]): number =>
  bs.reduce((n, b) => n + v.at(b).stars.filter((id) => JI.has(id) || (isMajor(id) && v.chart.sihua[id] !== undefined && v.chart.sihua[id] !== "ji")).length, 0);
const shaCount = (v: View, bs: number[]): number => bs.reduce((n, b) => n + v.at(b).stars.filter((id) => SHA.has(id)).length, 0);
const isKong = (v: View, b: number): boolean => v.at(b).stars.some((id) => KONG.has(id));

/** 限好：限命宮強 + 三方四正會吉 >= 2 + 六煞 <= 1 */
const isXianHao = (v: View, b: number): boolean => {
  if (!isStrong(v, b)) return false;
  const sf = sanFang(b);
  return jiCount(v, sf) >= 2 && shaCount(v, sf) <= 1;
};

/** 某星所在宮含空亡星。星不在盤上回 false。 */
const starSitsKong = (v: View, id: StarId): boolean => {
  const p = v.chart.palaces.find((x) => x.stars.includes(id));
  return p ? isKong(v, branchIndex(p.branch.id)) : false;
};

/** 流年地支（公曆年序近似）：虛歲 age -> 地支序號 */
const yearBranchOf = (v: View, age: number): number => mod(v.chart.input.year + age - 5, 12);

type Grade = "ji" | "xiong" | "ping";
/** 流年吉凶：凶＝流年命宮坐生年化忌或六煞 >= 2；吉＝三方會祿（祿存或化祿）或會吉 >= 2 且不凶；其餘平 */
function liuNianGrade(v: View, age: number): Grade {
  const b = yearBranchOf(v, age);
  const stars = v.at(b).stars;
  if (stars.some((id) => v.chart.sihua[id] === "ji") || stars.filter((id) => SHA.has(id)).length >= 2) return "xiong";
  const sf = sanFang(b);
  if (sf.some((x) => hasLuIn(v, x)) || jiCount(v, sf) >= 2) return "ji";
  return "ping";
}

export interface DingZaHit {
  no: DingZaNo;
  status: DingZaStatus;
  unit: DingZaUnit;
  /** 大限起歲（大限格）或交替起始歲（流年格）；虛歲 */
  startAge: number;
  endAge: number;
  /** 限命宮（大限格）或後一年的流年命宮（流年格）：地支序號（子=0）與宮名 */
  branchIndex: number;
  palace: Palace;
}

/** 一個運限單位：大限，或流年窗（連續兩歲，branch 是後一年的流年命宮） */
interface Span {
  startAge: number;
  endAge: number;
  branch: number;
}

/** 判一張本命盤的〈定雜局〉。回全量命中（每個大限或流年窗一筆）；`age` 給定時只回覆蓋該虛歲的命中。順序：先格序號、再起歲。 */
export function detectDingZa(chart: NatalChart, opts?: { age?: number }): DingZaHit[] {
  const v = viewOf(chart);
  const dxs: Span[] = chart.decadal.sequence
    .map((d) => ({ startAge: d.startAge, endAge: d.endAge, branch: branchIndex(chart.palaces[d.order]!.branch.id) }))
    .sort((a, b) => a.startAge - b.startAge);
  const ming = branchIndex(chart.frame.mingBranch.id);
  const shen = branchIndex(chart.frame.shenBranch.id);

  const judge: Record<DingZaNo, () => Span[]> = {
    // 身命皆弱，限三方四正會祿（祿存或化祿）且會天馬
    1: () => {
      if (!isWeak(v, ming) || !isWeak(v, shen)) return [];
      return dxs.filter((d) => {
        const sf = sanFang(d.branch);
        return sf.some((b) => hasLuIn(v, b)) && sf.some((b) => has(v, b, "tianma"));
      });
    },
    // 限命宮坐煞，且限好
    2: () => dxs.filter((d) => v.at(d.branch).stars.some((id) => SHA.has(id)) && isXianHao(v, d.branch)),
    // 限三方四正會七殺，且祿存、天馬皆坐空亡
    3: () => dxs.filter((d) => sanFang(d.branch).some((b) => has(v, b, "qisha")) && starSitsKong(v, "lucun") && starSitsKong(v, "tianma")),
    // 大限起歲 >= 40 且限命宮在四墓庫
    4: () => dxs.filter((d) => d.startAge >= 40 && MU_BRANCHES.includes(d.branch)),
    // 相鄰兩限的限命宮皆弱，記在後一限
    5: () => {
      const out: Span[] = [];
      for (let i = 1; i < dxs.length; i++) if (isWeak(v, dxs[i - 1]!.branch) && isWeak(v, dxs[i]!.branch)) out.push(dxs[i]!);
      return out;
    },
    // 連續兩歲吉凶相接（吉到凶或凶到吉）
    6: () => {
      const lastAge = dxs.length ? dxs[dxs.length - 1]!.endAge : 100;
      const out: Span[] = [];
      for (let a = 1; a < lastAge; a++) {
        const g1 = liuNianGrade(v, a);
        const g2 = liuNianGrade(v, a + 1);
        if ((g1 === "ji" && g2 === "xiong") || (g1 === "xiong" && g2 === "ji")) out.push({ startAge: a, endAge: a + 1, branch: yearBranchOf(v, a + 1) });
      }
      return out;
    },
    // 命宮有主星，且該限限好
    7: () => (majorsAt(v, ming).length === 0 ? [] : dxs.filter((d) => isXianHao(v, d.branch))),
    // 命宮弱，且該限限好
    8: () => (!isWeak(v, ming) ? [] : dxs.filter((d) => isXianHao(v, d.branch))),
  };

  const age = opts?.age;
  const out: DingZaHit[] = [];
  for (const ge of DING_ZA_GE) {
    for (const u of judge[ge.no]()) {
      if (age !== undefined && (ge.unit === "decadal" ? age < u.startAge || age > u.endAge : age !== u.startAge && age !== u.endAge)) continue;
      out.push({ no: ge.no, status: ge.status, unit: ge.unit, startAge: u.startAge, endAge: u.endAge, branchIndex: u.branch, palace: v.at(u.branch).palace });
    }
  }
  return out.sort((a, b) => a.no - b.no || a.startAge - b.startAge);
}
