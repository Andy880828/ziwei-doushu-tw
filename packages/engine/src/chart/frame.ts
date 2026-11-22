// 命盤骨架：命宮、身宮、十二宮宮名與宮干、五行局、命主身主、陰陽男女。
// 純函式：輸入是曆法層的結果（月份已套用閏月口徑），不讀時鐘、不做 IO。
// 規則出處：iztro 2.6.1 astro/palace.js（getSoulAndBody、getFiveElementsClass、getPalaceNames）與
// 上游 lib/ziwei/algorithm.ts（calcMingZhu、calcShenZhu、calcYinYangGender）。
import {
  PALACES, STARS, WUXING_JU, YINYANG_GENDERS, branchAt, branchIndex, mod, stemAt, stemIndex,
  type Branch, type GenderId, type Palace, type Star, type StarId, type Stem, type WuxingJu, type YinyangGender,
} from "@ziwei/domain";
import { branchIndexOf, stemIndexOf, type CalendarInfo } from "../calendar/index.ts";

/** 宮位排列從寅宮起算：寅=0、卯=1 … 丑=11。 */
const YIN = 2;
const palaceOrderToBranchIndex = (order: number): number => mod(YIN + order, 12);

/** 五虎遁：年干 → 寅宮的天干序號。甲己丙寅、乙庚戊寅、丙辛庚寅、丁壬壬寅、戊癸甲寅。 */
const TIGER_START_STEM = [2, 4, 6, 8, 0, 2, 4, 6, 8, 0] as const;

/** 納音取數用的五行局順序：算出 1–5 後依序對應（木三、金四、水二、火六、土五）。 */
const JU_BY_NAYIN_NUMBER = ["wood3", "metal4", "water2", "fire6", "earth5"] as const;

/** 命主：由命宮地支查（上游 MING_ZHU_TABLE，子起）。 */
const MING_ZHU_BY_BRANCH: readonly StarId[] = ["tanlang", "jumen", "lucun", "wenqu", "lianzhen", "wuqu", "pojun", "wuqu", "lianzhen", "wenqu", "lucun", "jumen"];
/** 身主：由「年支」查（上游 SHEN_ZHU_TABLE，子起）。注意命主看命宮支、身主看年支。 */
const SHEN_ZHU_BY_BRANCH: readonly StarId[] = ["huoxing", "tianxiang", "tianliang", "tiantong", "wenchang", "tianji", "huoxing", "tianxiang", "tianliang", "tiantong", "wenchang", "tianji"];

const star = (id: StarId): Star => ({ id, ...STARS[id] });

export interface FramePalace {
  branch: Branch;
  stem: Stem;
  palace: Palace;
  isMing: boolean;
  isShen: boolean;
}

export interface ChartFrame {
  mingBranch: Branch;
  shenBranch: Branch;
  wuxingJu: WuxingJu;
  mingZhu: Star;
  shenZhu: Star;
  yinyangGender: YinyangGender;
  /** 十二宮，依寅宮起的順序（寅、卯 … 丑） */
  palaces: readonly FramePalace[];
}

/** 五行局：命宮干支的納音取數（干數＋支數，超過 5 減 5）。 */
export function wuxingJuOf(stem: Stem, branch: Branch): WuxingJu {
  const stemNo = Math.floor(stemIndex(stem.id) / 2) + 1;
  const branchNo = Math.floor(mod(branchIndex(branch.id), 6) / 2) + 1;
  let n = stemNo + branchNo;
  while (n > 5) n -= 5;
  const id = JU_BY_NAYIN_NUMBER[n - 1]!;
  return WUXING_JU.find((j) => j.id === id)!;
}

/**
 * 骨架。月份用曆法層已套用閏月口徑的月（info.lunar.month），年干用真實農曆年（info.lunarYearPillar），
 * 這與上游一致：split 口徑下上游走 bySolar，年干取公曆日所在的農曆年，不受月份往後挪的影響。
 */
export function computeFrame(info: CalendarInfo, hourBranchIndex: number, gender: GenderId): ChartFrame {
  if (!Number.isInteger(hourBranchIndex) || hourBranchIndex < 0 || hourBranchIndex > 11) throw new RangeError(`時辰支必須是 0–11 的整數：${hourBranchIndex}`);
  const yearStem = stemIndexOf(info.lunarYearPillar);
  const yearBranch = branchIndexOf(info.lunarYearPillar);
  // 寅起正月順數到生月；逆數生時為命宮、順數生時為身宮。月份 13 以上不會出現（曆法層已換成次年正月）
  const monthOrder = info.lunar.month - 1;
  const mingOrder = mod(monthOrder - hourBranchIndex, 12);
  const shenOrder = mod(monthOrder + hourBranchIndex, 12);
  const tigerStem = TIGER_START_STEM[yearStem]!;

  const palaces: FramePalace[] = Array.from({ length: 12 }, (_, order) => ({
    branch: branchAt(palaceOrderToBranchIndex(order)),
    stem: stemAt(tigerStem + order),
    palace: PALACES[mod(mingOrder - order, 12)]!, // 宮名從命宮起沿寅卯辰…的反方向排（domain 的 PALACES 就是這個順序）,
    isMing: order === mingOrder,
    isShen: order === shenOrder,
  }));
  const ming = palaces[mingOrder]!;
  const shen = palaces[shenOrder]!;
  const yang = yearStem % 2 === 0;
  const yinyangGender = YINYANG_GENDERS.find((g) => g.yang === yang && g.gender === gender);
  if (!yinyangGender) throw new RangeError(`不認得的性別：${String(gender)}`);
  return {
    mingBranch: ming.branch,
    shenBranch: shen.branch,
    wuxingJu: wuxingJuOf(ming.stem, ming.branch),
    mingZhu: star(MING_ZHU_BY_BRANCH[branchIndex(ming.branch.id)]!),
    shenZhu: star(SHEN_ZHU_BY_BRANCH[yearBranch]!),
    yinyangGender,
    palaces,
  };
}
