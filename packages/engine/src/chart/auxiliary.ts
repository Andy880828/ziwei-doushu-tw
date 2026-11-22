// 十四輔星與煞星：左輔右弼、文昌文曲、天魁天鉞、祿存擎羊陀羅天馬、火星鈴星、地空地劫。純函式。
// 規則出處：iztro 2.6.1 star/minorStar.js（getMinorStar）與 star/location.js
// （getZuoYouIndex、getChangQuIndex、getKuiYueIndex、getLuYangTuoMaIndex、getHuoLingIndex、getKongJieIndex），
// 以及上游 lib/ziwei/algorithm.ts 的 applySchoolKuiyue（辛年魁鉞對調）。
//
// 各星的依據（與上游一致）：
//   月系：左輔右弼 → 套用閏月口徑後的月（info.lunar.month，與命宮同一個月；閏月後半月的夾日已在曆法層處理）
//   時系：文昌文曲、地空地劫 → 時辰支
//   年干系：天魁天鉞、祿存擎羊陀羅 → 真實農曆年的天干（預設 split 口徑上游走 bySolar、yearDivide 為 normal，正月初一換年）
//   年支系：天馬 → 年支；火星鈴星 → 年支定起點，再依時辰支順數
// 年干年支一律取 info.lunarYearPillar（不受月份往後挪影響）。非預設閏月口徑（byLunar）在 P1-8 處理。
import { STARS, mod, type StarId } from "@ziwei/domain";
import { branchIndexOf, stemIndexOf, type CalendarInfo } from "../calendar/index.ts";

/** 宮序以寅宮為 0；地支序號以子為 0。 */
const orderOfBranch = (branchIdx: number): number => mod(branchIdx - 2, 12);

/** 天魁天鉞（年干 → [魁, 鉞] 的地支序號，子=0）。iztro 的表：甲戊庚丑未、乙己子申、丙丁亥酉、辛午寅、壬癸卯巳。 */
const KUI_YUE_ISO: readonly (readonly [number, number])[] = [
  [1, 7], [0, 8], [11, 9], [11, 9], [1, 7], [0, 8], [1, 7], [6, 2], [3, 5], [3, 5],
];
/**
 * 上游修正（lib/ziwei/algorithm.ts applySchoolKuiyue，KY_ARR1）：十個天干只有辛年不同，
 * 魁在寅、鉞在午（與 iztro 的辛年「魁午鉞寅」相反）。上游是先照 iztro 安星再搬動，
 * 所以搬過去的星排在該宮 push 順序的最後；單看星曜集合不受影響。
 */
const KUI_YUE_UPSTREAM: readonly (readonly [number, number])[] = [
  [1, 7], [0, 8], [11, 9], [11, 9], [1, 7], [0, 8], [1, 7], [2, 6], [3, 5], [3, 5],
];
/** 祿存（年干 → 地支序號）：甲寅乙卯、丙戊巳、丁己午、庚申辛酉壬亥癸子。羊刃在祿前一位、陀羅在祿後一位。 */
const LU_BRANCH: readonly number[] = [2, 3, 5, 6, 5, 6, 8, 9, 11, 0];
/** 天馬（年支 → 地支序號）：寅午戌在申、申子辰在寅、巳酉丑在亥、亥卯未在巳。 */
function MA_BY_YEAR_BRANCH(b: number): number {
  switch (mod(b, 4)) {
    case 2: return 8; // 寅午戌（2、6、10）
    case 0: return 2; // 申子辰（8、0、4）
    case 1: return 11; // 巳酉丑（5、9、1）
    default: return 5; // 亥卯未（11、3、7）
  }
}
/** 火星鈴星的起點（年支三合 → [火起點, 鈴起點] 的地支序號），再從起點順數時辰支。 */
const HUO_LING_START: Readonly<Record<number, readonly [number, number]>> = (() => {
  const t: Record<number, readonly [number, number]> = {};
  for (const b of [2, 6, 10]) t[b] = [1, 3]; // 寅午戌：丑、卯
  for (const b of [8, 0, 4]) t[b] = [2, 10]; // 申子辰：寅、戌
  for (const b of [5, 9, 1]) t[b] = [3, 10]; // 巳酉丑：卯、戌
  for (const b of [11, 3, 7]) t[b] = [9, 10]; // 亥卯未：酉、戌
  return t;
})();

/** 輸出順序照 iztro getMinorStar 的 push 順序（魁鉞若被上游修正搬動，另行排到所在宮的最後）。 */
export const AUX_STAR_IDS = [
  "zuofu", "youbi", "wenchang", "wenqu", "tiankui", "tianyue", "lucun", "tianma",
  "dikong", "dijie", "huoxing", "lingxing", "qingyang", "tuoluo",
] as const satisfies readonly StarId[];
export type AuxStarId = (typeof AUX_STAR_IDS)[number];

export interface AuxPlacement {
  /** 每顆輔煞星所在的宮序（寅=0） */
  order: Readonly<Record<AuxStarId, number>>;
  /** 十二宮各自的輔煞星，依 push 順序（魁鉞修正後搬動的排在最後） */
  palaces: readonly (readonly AuxStarId[])[];
}

/**
 * 安十四輔煞星。
 * @param month 套用閏月口徑後的農曆月（1–13，13 會自動繞回；曆法層通常已換成次年正月）
 * @param hourBranchIndex 時辰支 0–11
 * @param yearStem 年干序號（甲=0）
 * @param yearBranch 年支序號（子=0）
 */
export function placeAux(month: number, hourBranchIndex: number, yearStem: number, yearBranch: number): AuxPlacement {
  if (!Number.isInteger(month) || month < 1) throw new RangeError(`農曆月必須是 1 以上的整數：${month}`);
  if (!Number.isInteger(hourBranchIndex) || hourBranchIndex < 0 || hourBranchIndex > 11) throw new RangeError(`時辰支必須是 0–11 的整數：${hourBranchIndex}`);
  if (!Number.isInteger(yearStem) || yearStem < 0 || yearStem > 9) throw new RangeError(`年干必須是 0–9 的整數：${yearStem}`);
  if (!Number.isInteger(yearBranch) || yearBranch < 0 || yearBranch > 11) throw new RangeError(`年支必須是 0–11 的整數：${yearBranch}`);
  const t = hourBranchIndex;
  const [kuiIztro, yueIztro] = KUI_YUE_ISO[yearStem]!;
  const [kuiBranch, yueBranch] = KUI_YUE_UPSTREAM[yearStem]!;
  const [huoStart, lingStart] = HUO_LING_START[yearBranch]!;
  const lu = orderOfBranch(LU_BRANCH[yearStem]!);
  const order: Record<AuxStarId, number> = {
    zuofu: mod(2 + (month - 1), 12), // 辰上順正尋左輔
    youbi: mod(8 - (month - 1), 12), // 戌上逆正右弼當
    wenchang: mod(8 - t, 12), // 戌上逆時覓文昌
    wenqu: mod(2 + t, 12), // 辰上順時文曲位
    tiankui: orderOfBranch(kuiBranch),
    tianyue: orderOfBranch(yueBranch),
    lucun: lu,
    tianma: orderOfBranch(MA_BY_YEAR_BRANCH(yearBranch)),
    dikong: mod(9 - t, 12), // 亥上逆時地空
    dijie: mod(9 + t, 12), // 亥上順時地劫
    huoxing: orderOfBranch(huoStart + t),
    lingxing: orderOfBranch(lingStart + t),
    qingyang: mod(lu + 1, 12), // 祿前羊刃當
    tuoluo: mod(lu - 1, 12), // 祿後陀羅府
  };
  const palaces: AuxStarId[][] = Array.from({ length: 12 }, () => []);
  const moved = new Set<AuxStarId>();
  if (kuiBranch !== kuiIztro) moved.add("tiankui");
  if (yueBranch !== yueIztro) moved.add("tianyue");
  for (const id of AUX_STAR_IDS) if (!moved.has(id)) palaces[order[id]]!.push(id);
  for (const id of AUX_STAR_IDS) if (moved.has(id)) palaces[order[id]]!.push(id);
  return { order, palaces };
}

/** 從曆法資訊取依據後安星（年干年支用真實農曆年；月用套用口徑後的月）。 */
export function placeAuxFromCalendar(info: CalendarInfo, hourBranchIndex: number): AuxPlacement {
  return placeAux(info.lunar.month, hourBranchIndex, stemIndexOf(info.lunarYearPillar), branchIndexOf(info.lunarYearPillar));
}

/** 供差分與顯示用：輔煞星 id → 上游字串與分類（分類取自 domain，不手寫）。 */
export const auxUpstream = (id: AuxStarId): { name: string; type: string } => ({ name: STARS[id].upstream, type: STARS[id].category });
