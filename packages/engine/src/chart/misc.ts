// 其餘四十二顆雜曜（domain 裡不是主星、也不屬於十四輔煞星的那些）。純函式。
// 規則出處：iztro 2.6.1 star/adjectiveStar.js（getAdjectiveStar 的 push 順序）、star/location.js
// （getYearlyStarIndex、getMonthlyStarIndex、getDailyStarIndex、getTimelyStarIndex、getHuagaiXianchiIndex、
//  getGuGuaIndex、getLuanXiIndex、getJieshaAdjIndex、getNianjieIndex、getTianshiTianshangIndex）、
// star/decorativeStar.js（getYearly12：歲前龍德、將前劫煞），
// 以及上游 lib/ziwei/algorithm.ts 的修正：applySchoolJiekong（截空副截，陰干對調）、
// applySchoolDahao（年支大耗）、applySchoolFuxun（旬空成對的副旬），與補上的劫煞、龍德。
//
// 各星的依據（與上游一致）：
//   年支系：紅鸞天喜咸池華蓋孤辰寡宿天才天壽破碎蜚廉龍池鳳閣天哭天虛天德月德天空年解、劫煞龍德、大耗
//   年干系：天廚天官天福、旬空（年干＋年支）、截空副截（年干定位、陰陽干決定哪顆在哪）
//   月系：解神天姚天刑陰煞天月天巫（月序 = month-1，用套用口徑後的 info.lunar.month）
//   日系：三台八座恩光天貴（左輔右弼、文昌文曲的位置，再依農曆日；日用真實農曆日 raw.day，同 P1-4）
//   時系：台輔封誥
//   命宮身宮系：天才（命宮起子數到年支）、天壽（身宮起子）、天傷天使（命宮起，奴僕、疾厄）
// 年干年支一律取 info.lunarYearPillar（真實農曆年），與 P1-3～P1-5 一致。非預設閏月口徑（byLunar）在 P1-8 處理。
//
// 上游怪癖（照抄、不修）：
//   - iztro 原本的「截路」改名截空、「空亡」改名副截；陰干年（乙丁己辛癸）兩顆對調位置。
//   - iztro 不安大耗（預設口徑）；上游以年支定：歲破（年支對沖）陽支（子寅辰午申戌）後移一位、陰支前移一位。
//   - 副旬：旬空所在支為陽支（偶數）則在其後一位，陰支則在其前一位。
//   - 劫煞取自將前十二神、龍德取自歲前十二神，上游補在 iztro 雜曜之後；iztro 的 jiesha（劫煞，adjective）
//     只在中州派才安，預設口徑不安，兩處位置相同（驗證過）。
import { STARS, STAR_IDS, mod, type StarId } from "@ziwei/domain";
import { branchIndexOf, stemIndexOf, type CalendarInfo } from "../calendar/index.ts";
import { AUX_STAR_IDS, type AuxPlacement } from "./auxiliary.ts";
import type { ChartFrame } from "./frame.ts";

/** 宮序以寅宮為 0；地支序號以子為 0。 */
const orderOfBranch = (branchIdx: number): number => mod(branchIdx - 2, 12);

/** 以地支序號（子=0）列出的年干表。 */
const byStem = (branches: readonly number[], stem: number): number => orderOfBranch(branches[stem]!);

/** 按三合分組取值（寅午戌、申子辰、巳酉丑、亥卯未）→ 地支序號。 */
function sanhe(yearBranch: number, yinWuXu: number, shenZiChen: number, siYouChou: number, haiMaoWei: number): number {
  switch (mod(yearBranch, 4)) {
    case 2: return yinWuXu; // 寅午戌（2、6、10）
    case 0: return shenZiChen; // 申子辰（8、0、4）
    case 1: return siYouChou; // 巳酉丑（5、9、1）
    default: return haiMaoWei; // 亥卯未（11、3、7）
  }
}

/**
 * 輸出順序（宮內 push 順序的前半段）：照 iztro getAdjectiveStar 的 push 順序，
 * 接著是上游補上的龍德、劫煞（歲前先、將前後）。
 * 截空、副截在陽干年留在這個位置；陰干年被上游搬到對方的宮，改排進 late。
 */
export const MISC_EARLY_IDS = [
  "hongluan", "tianxi", "tianyao", "xianchi", "jieshen", "santai", "bazuo", "enguang", "tiangui", "longchi",
  "fengge", "tiancai", "tianshou", "taifu", "fenggao", "tianwu", "huagai", "tianguan", "tianfuBless", "tianchu",
  "tianyueMonth", "tiande", "yuede", "tiankong", "xunkong", "jiekong", "fujie", "guchen", "guasu", "feilian",
  "posui", "tianxing", "yinsha", "tianku", "tianxu", "tianshi", "tianshang", "nianjie", "longde", "jiesha",
] as const satisfies readonly StarId[];
/** 上游在最後才加的（魁鉞搬動之後）：大耗、副旬；陰干年的截空副截也在這一段（先於大耗）。 */
export const MISC_LATE_IDS = ["dahao", "fuxun"] as const satisfies readonly StarId[];
export const MISC_STAR_IDS = [...MISC_EARLY_IDS, ...MISC_LATE_IDS] as const;
export type MiscStarId = (typeof MISC_STAR_IDS)[number];

export interface MiscInput {
  /** 套用閏月口徑後的農曆月（1–12；曆法層已把 13 換成次年正月） */
  month: number;
  /** 真實農曆日（1–30，不含晚子時加一天：引擎的時辰支只有 0–11） */
  day: number;
  /** 時辰支 0–11 */
  hourBranchIndex: number;
  /** 年干序號（甲=0） */
  yearStem: number;
  /** 年支序號（子=0） */
  yearBranch: number;
  /** 命宮、身宮的宮序（寅=0） */
  mingOrder: number;
  shenOrder: number;
  /** 左輔、右弼、文昌、文曲的宮序（日系星由它們起算，取 placeAux 的結果） */
  zuofu: number;
  youbi: number;
  wenchang: number;
  wenqu: number;
}

export interface MiscPlacement {
  /** 每顆雜曜所在的宮序（寅=0）；陰干年的截空副截是對調後的位置 */
  order: Readonly<Record<MiscStarId, number>>;
  /** 十二宮各自的雜曜：early 在魁鉞搬動之前，late 在其後（陰干年的截空副截、大耗、副旬），各自依 push 順序 */
  palaces: readonly { early: readonly MiscStarId[]; late: readonly MiscStarId[] }[];
}

const intIn = (name: string, v: number, lo: number, hi: number): void => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${name} 必須是 ${lo}–${hi} 的整數：${v}`);
};

/** 安雜曜。 */
export function placeMisc(i: MiscInput): MiscPlacement {
  intIn("農曆月", i.month, 1, 12);
  intIn("農曆日", i.day, 1, 30);
  intIn("時辰支", i.hourBranchIndex, 0, 11);
  intIn("年干", i.yearStem, 0, 9);
  intIn("年支", i.yearBranch, 0, 11);
  for (const [k, v] of [["命宮", i.mingOrder], ["身宮", i.shenOrder], ["左輔", i.zuofu], ["右弼", i.youbi], ["文昌", i.wenchang], ["文曲", i.wenqu]] as const) intIn(k, v, 0, 11);
  const { yearStem: s, yearBranch: b, hourBranchIndex: t } = i;
  const mi = i.month - 1; // 月序（正月 = 0）
  const di = i.day - 1; // 日序（初一 = 0）
  const yb = orderOfBranch(b); // 年支所在的宮序

  // 旬空：年支所在宮往後數（癸 − 年干 + 1）宮，若奇偶與年支不同再 +1（落在與年支同陰陽的支）
  let xun = mod(yb + 9 - s + 1, 12);
  if (b % 2 !== xun % 2) xun = mod(xun + 1, 12);
  // 截空副截：iztro 的截路（陽宮）、空亡（陰宮）；陰干年上游對調
  const jielu = byStem([8, 6, 4, 2, 0, 8, 6, 4, 2, 0], s);
  const kongwang = byStem([9, 7, 5, 3, 1, 9, 7, 5, 3, 1], s);
  const yinStem = s % 2 === 1;
  // 大耗：歲破（年支對沖）陽支後移一位、陰支前移一位
  const suipo = mod(b + 6, 12);
  const dahao = orderOfBranch(b % 2 === 0 ? suipo + 1 : suipo - 1);
  const feilianBranches = [8, 9, 10, 5, 6, 7, 2, 3, 4, 11, 0, 1];
  const gu = [[5, 1], [8, 4], [11, 7], [2, 10]][Math.floor(mod(b - 2, 12) / 3)]!; // 寅卯辰、巳午未、申酉戌、亥子丑

  const order: Record<MiscStarId, number> = {
    hongluan: mod(1 - b, 12), // 卯上起子逆數到年支
    tianxi: mod(1 - b + 6, 12), // 對宮
    tianyao: mod(11 + mi, 12), // 丑宮起正月順數
    xianchi: orderOfBranch(sanhe(b, 3, 9, 6, 0)),
    jieshen: orderOfBranch([8, 10, 0, 2, 4, 6][Math.floor(mi / 2)]!),
    santai: mod(i.zuofu + di, 12),
    bazuo: mod(i.youbi - di, 12),
    enguang: mod(i.wenchang + di - 1, 12),
    tiangui: mod(i.wenqu + di - 1, 12),
    longchi: mod(2 + b, 12), // 辰宮起子順數
    fengge: mod(8 - b, 12), // 戌宮起子逆數
    tiancai: mod(i.mingOrder + b, 12),
    tianshou: mod(i.shenOrder + b, 12),
    taifu: mod(4 + t, 12), // 午宮起子時順數
    fenggao: mod(0 + t, 12), // 寅宮起子時順數
    tianwu: orderOfBranch([5, 8, 2, 11][mi % 4]!),
    huagai: orderOfBranch(sanhe(b, 10, 4, 1, 7)),
    tianguan: byStem([7, 4, 5, 2, 3, 9, 11, 9, 10, 6], s),
    tianfuBless: byStem([9, 8, 0, 11, 3, 2, 6, 5, 6, 5], s),
    tianchu: byStem([5, 6, 0, 5, 6, 8, 2, 6, 9, 11], s),
    tianyueMonth: orderOfBranch([10, 5, 4, 2, 7, 3, 11, 7, 2, 6, 10, 2][mi]!),
    tiande: mod(7 + b, 12),
    yuede: mod(3 + b, 12),
    tiankong: mod(yb + 1, 12),
    xunkong: xun,
    jiekong: yinStem ? kongwang : jielu,
    fujie: yinStem ? jielu : kongwang,
    guchen: orderOfBranch(gu[0]!),
    guasu: orderOfBranch(gu[1]!),
    feilian: orderOfBranch(feilianBranches[b]!),
    posui: orderOfBranch([5, 1, 9][b % 3]!),
    tianxing: mod(7 + mi, 12), // 酉宮起正月順數
    yinsha: orderOfBranch([2, 0, 10, 8, 6, 4][mi % 6]!),
    tianku: mod(4 - b, 12), // 午宮起子逆數
    tianxu: mod(4 + b, 12), // 午宮起子順數
    tianshi: mod(7 + i.mingOrder, 12), // 疾厄宮：iztro PALACES 序第 7 位（命宮起 +7）
    tianshang: mod(5 + i.mingOrder, 12), // 交友（奴僕）宮：iztro PALACES 序第 5 位（命宮起 +5）
    nianjie: orderOfBranch([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 11][b]!),
    longde: mod(yb + 7, 12), // 歲前十二神第八位
    jiesha: sanhe(b, 9, 3, 0, 6), // 將前十二神第六位；寅午戌 9、申子辰 3、巳酉丑 0、亥卯未 6（直接是宮序，同 getJieshaAdjIndex）
    dahao,
    fuxun: mod(xun + (xun % 2 === 0 ? 1 : -1), 12),
  };
  const palaces = Array.from({ length: 12 }, () => ({ early: [] as MiscStarId[], late: [] as MiscStarId[] }));
  for (const id of MISC_EARLY_IDS) {
    const late = yinStem && (id === "jiekong" || id === "fujie");
    if (!late) palaces[order[id]]!.early.push(id);
  }
  // 上游的搬動順序：截空進副截那宮、副截進截空那宮（兩宮不同，彼此順序不影響結果），再加大耗、副旬
  if (yinStem) {
    palaces[order.jiekong]!.late.push("jiekong");
    palaces[order.fujie]!.late.push("fujie");
  }
  palaces[order.dahao]!.late.push("dahao");
  palaces[order.fuxun]!.late.push("fuxun");
  return { order, palaces };
}

/** 從曆法資訊、骨架與輔煞星的結果取依據後安星（日取真實農曆日 raw.day；年干支取真實農曆年）。 */
export function placeMiscFromCalendar(info: CalendarInfo, hourBranchIndex: number, frame: ChartFrame, aux: AuxPlacement): MiscPlacement {
  return placeMisc({
    month: info.lunar.month,
    day: info.lunar.raw.day,
    hourBranchIndex,
    yearStem: stemIndexOf(info.lunarYearPillar),
    yearBranch: branchIndexOf(info.lunarYearPillar),
    mingOrder: frame.palaces.findIndex((p) => p.isMing),
    shenOrder: frame.palaces.findIndex((p) => p.isShen),
    zuofu: aux.order.zuofu, youbi: aux.order.youbi, wenchang: aux.order.wenchang, wenqu: aux.order.wenqu,
  });
}

/** 供差分與顯示用：雜曜 id → 上游字串與分類（分類取自 domain，不手寫）。 */
export const miscUpstream = (id: MiscStarId): { name: string; type: string } => ({ name: STARS[id].upstream, type: STARS[id].category });

/** domain 中不是主星、也不在十四輔煞星裡的星曜，應該與 MISC_STAR_IDS 完全相同（由測試斷言）。 */
export const MISC_EXPECTED_IDS: readonly StarId[] = STAR_IDS.filter((id) => STARS[id].category !== "major" && !(AUX_STAR_IDS as readonly StarId[]).includes(id));
