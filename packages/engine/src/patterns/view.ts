// 格局偵測用的盤面讀取：一律按地支（子=0）查，不按宮序。純函式。
//
// 規則出處：上游 lib/ziwei/patterns-ding{gui,fu,pin}.ts 檔頭的盤面讀取輔助函式（palaceAt、has、starBranch、palaceBranch、
// sanFang、prev/next/oppositeBranch、hasHua、isMiaoWang、isXian、majorCount、isKong、jiCount）。上游的 palaces 從寅宮起排，
// 上游自己也註明「一律按 branch 查，禁止用下標」；這裡先把盤轉成按地支索引的表，之後主格局（patterns.ts）也用同一份。
//
// 上游口徑（照抄）：
//   - 「夾」= 相鄰前後一宮（±1），不是隔位；
//   - 三方四正 = 本宮、+4、+8、對宮（+6），依此順序；
//   - 四化只看生年四化（上游 star.siHua）；
//   - 亮度用最終落宮地支查表的 7 級（上游 brightnessRaw）。
import { branchIndex, type BrightnessId, type PalaceId, type SihuaId, type StarId } from "@ziwei/domain";
import { brightnessOf, type NatalChart } from "../chart/index.ts";

/** 地支序（子=0）正規化到 0–11 */
export const mod12 = (b: number): number => ((b % 12) + 12) % 12;
/** 前一宮（逆時針相鄰） */
export const prevBranch = (b: number): number => mod12(b - 1);
/** 後一宮（順時針相鄰） */
export const nextBranch = (b: number): number => mod12(b + 1);
/** 對宮 */
export const oppositeBranch = (b: number): number => mod12(b + 6);
/** 三方四正：本宮、+4、+8、對宮（上游的順序） */
export const sanFang = (b: number): readonly number[] => [mod12(b), mod12(b + 4), mod12(b + 8), mod12(b + 6)];

/**
 * 空亡諸星（上游 KONG_STARS：旬空、副旬、截路、截空、空亡、副截）。
 * 上游盤上不存在「截路」「空亡」兩顆星，所以等於本 repo 的這四顆。
 */
export const KONG_STARS: readonly StarId[] = ["xunkong", "fuxun", "jiekong", "fujie"];
/**
 * 吉星口徑（上游 patterns-dinggui.ts JI_STARS）：左右、昌曲、魁鉞、祿存、天馬；另加生年化祿權科（見 jiCount）。
 * 天馬入吉星是上游的取捨（從寬）。
 */
export const JI_STARS: readonly StarId[] = ["zuofu", "youbi", "wenchang", "wenqu", "tiankui", "tianyue", "lucun", "tianma"];
/** 地空、地劫 */
export const KONGJIE: readonly StarId[] = ["dikong", "dijie"];
/** 四煞：擎羊、陀羅、火星、鈴星 */
export const SHA4: readonly StarId[] = ["qingyang", "tuoluo", "huoxing", "lingxing"];

/** 按地支索引的本命盤讀取介面 */
export interface PatternChart {
  /** 命宮地支 */
  readonly ming: number;
  /** 身宮地支 */
  readonly shen: number;
  /** 某地支宮內是否有這顆星 */
  has(branch: number, star: StarId): boolean;
  /** 任一顆在宮內 */
  hasAny(branch: number, stars: readonly StarId[]): boolean;
  /** 星所在宮的地支；不在盤上回 -1（與上游相同） */
  starBranch(star: StarId): number;
  /** 宮名所在的地支 */
  palaceBranch(palace: PalaceId): number;
  /** 宮內有沒有化某化的星（生年四化） */
  hasHua(branch: number, hua: SihuaId): boolean;
  /** 宮內化祿或化權等的星（生年四化），依宮內星序 */
  huaStars(branch: number, huas: readonly SihuaId[]): readonly StarId[];
  /** 星在宮內時的 7 級亮度；星不在該宮或沒有亮度回 undefined */
  brightness(branch: number, star: StarId): BrightnessId | undefined;
  /** 宮內主星數（不含借對宮） */
  majorCount(branch: number): number;
  /** 宮內的星，依宮內星序（上游 palace.stars 的順序） */
  stars(branch: number): readonly StarId[];
  /** 某地支宮的宮名 */
  palaceAt(branch: number): PalaceId;
  /** 各宮地支，依本命盤的宮序（與上游 chart.palaces 相同，從寅宮起）。上游以 chart.palaces.find／filter 走訪時要照這個順序。 */
  readonly palaceOrder: readonly number[];
}

interface BranchSlot {
  stars: ReadonlySet<StarId>;
  order: readonly StarId[];
  majorCount: number;
  palace: PalaceId;
}

/** 由本命盤建立按地支索引的讀取介面。 */
export function patternChart(chart: NatalChart): PatternChart {
  const slots: BranchSlot[] = new Array<BranchSlot>(12);
  const starAt = new Map<StarId, number>();
  const palaceAt = new Map<PalaceId, number>();
  const palaceOrder: number[] = [];
  for (const p of chart.palaces) {
    const b = branchIndex(p.branch.id);
    slots[b] = { stars: new Set(p.stars), order: p.stars, majorCount: p.majors.length, palace: p.palace.id };
    for (const id of p.stars) if (!starAt.has(id)) starAt.set(id, b);
    palaceAt.set(p.palace.id, b);
    palaceOrder.push(b);
  }
  const slot = (b: number): BranchSlot => slots[mod12(b)]!;
  const sihua = chart.sihua;
  const view: PatternChart = {
    ming: branchIndex(chart.frame.mingBranch.id),
    shen: branchIndex(chart.frame.shenBranch.id),
    has: (b, star) => slot(b).stars.has(star),
    hasAny: (b, stars) => stars.some((s) => slot(b).stars.has(s)),
    starBranch: (star) => starAt.get(star) ?? -1,
    palaceBranch: (palace) => palaceAt.get(palace) ?? -1,
    hasHua: (b, hua) => slot(b).order.some((s) => sihua[s] === hua),
    huaStars: (b, huas) => slot(b).order.filter((s) => {
      const h = sihua[s];
      return h !== undefined && huas.includes(h);
    }),
    brightness: (b, star) => (slot(b).stars.has(star) ? brightnessOf(star, mod12(b))?.id : undefined),
    majorCount: (b) => slot(b).majorCount,
    stars: (b) => slot(b).order,
    palaceAt: (b) => slot(b).palace,
    palaceOrder,
  };
  return view;
}

/** 廟旺：廟、旺兩級（上游 isMiaoWang） */
export const isMiaoWang = (c: PatternChart, b: number, star: StarId): boolean => {
  const br = c.brightness(b, star);
  return br === "miao" || br === "wang";
};
/** 落陷：只有「陷」一級（上游 isXian） */
export const isXian = (c: PatternChart, b: number, star: StarId): boolean => c.brightness(b, star) === "xian";
/** 宮內有空亡諸星（上游 isKong） */
export const isKong = (c: PatternChart, b: number): boolean => c.hasAny(b, KONG_STARS);
/** 宮內吉星數：JI_STARS 的顆數，再加生年化祿、化權、化科各算一（上游 jiCount） */
export const jiCount = (c: PatternChart, b: number): number => {
  let n = JI_STARS.filter((s) => c.has(b, s)).length;
  for (const h of ["lu", "quan", "ke"] as const) if (c.hasHua(b, h)) n++;
  return n;
};
