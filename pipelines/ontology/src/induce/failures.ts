// 歸納不出的（單元, 主題）的分類：唯一決定點。分類軸是「下一步要做什麼」：
//   missing_fact：在 @ziwei/knowledge 加衍生事實就能歸納；
//   v4_engine   ：v4 用的引擎和我們的不同（同一張盤算出不同結果），事實層無法表達；
//   selection   ：v4 的選句或截斷規則（只列前幾項、多選一），要讀 v4 的排序口徑，P2-3d2 處理；
//   other       ：還沒看懂的，逐條列給主線。
// 分類規則依行文字的樣式判定，每條附判定依據；沒有命中任何規則就是 other（不猜）。
export const FAIL_CLASSES = ["missing_fact", "v4_engine", "selection", "other"] as const;
export type FailClass = (typeof FAIL_CLASSES)[number];

export interface FailRule {
  cls: FailClass;
  /** 行文字（簡體）的辨識式 */
  re: RegExp;
  /** 為什麼這一類行歸納不出（報告與 DB 的 fail_class 依據） */
  why: string;
}

/**
 * 依序比對，第一條命中的為準。每條都是全量歸納後逐條確認過才加（2026-11-23，P2-3d1 報告 §4）：
 * 自然條件（例：命宮化祿）能蓋住全部正例、漏判 0，但多出少量反例；反例的讀本裡同一份清單已經滿了。
 */
export const FAIL_RULES: readonly FailRule[] = [
  {
    cls: "selection",
    re: /^· 《紫微斗数全书·卷二·/u,
    why: "「卷二十二宫断语」清單有上限（1990 年各主題最多 4–7 行），排在後面的條目被截掉；例：命宮化祿但清單已列滿主星、輔星條時，化祿條不出現",
  },
  {
    cls: "selection",
    re: /^· 〔倪师断法·紫微解厄〕/u,
    why: "「关键推导」區塊最多 2 項、〔四化〕優先（1990 年感情婚姻＋遷移外出：紫微解厄 1 項＋四化 2 項的讀本 0 份，四化 2 項有 128 份）；另外「无紫微可解」要表達「本宮沒有紫微、天府、天機」（後兩者改出渲染行「同宫X亦不能解」），現有事實只有正向，P2-3d2 要一併處理",
  },
  {
    cls: "selection",
    re: /^· 〔倪师断法·格局〕/u,
    why: "倪師格局清單有上限與優先序（1990 年命格總覽最多 2 行）；例：命宮殺破狼的盤若已列【七杀朝斗】，【杀破狼】不出現",
  },
  {
    cls: "selection",
    re: /^\*\*.+?\*\* — /u,
    why: "「**標題** — 」重點清單有上限（1990 年命格總覽最多 3 條、感情婚姻 4 條），排在後面的被截掉；例：夫妻宮見魁鉞但已有身宮在夫妻等 4 條時不出現",
  },
  {
    cls: "other",
    re: /^（古籍格局属文学化表述/u,
    why: "免責附註：跟著同一讀本裡的古籍格局行出現（依附型，像結構單元），不是命盤事實能直接表達的條件；P2-3d2 以依附規則處理",
  },
];

export function classifyFailure(text: string): { cls: FailClass; why: string } {
  for (const r of FAIL_RULES) if (r.re.test(text)) return { cls: r.cls, why: r.why };
  return { cls: "other", why: "沒有命中任何分類規則" };
}
