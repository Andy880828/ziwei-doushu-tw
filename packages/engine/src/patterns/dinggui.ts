// 《全書》卷一〈定貴局〉二十七格的偵測器（照上游嚴格版）。純函式。
// 規則出處：上游 lib/ziwei/patterns-dinggui.ts 的 DING_GUI_GE[].fn；序號、名稱、status 在 @ziwei/domain DING_GUI_GE。
// unreachable 的 7、10、21、27 沒有偵測器（安星法上無解，理由見上游該條的 why）。
// 條件照上游逐字移植，含上游自己的讀法取捨；註解只寫「判什麼」，讀法的理由屬知識單元。
import { DING_GUI_GE, type DingGuiNo } from "@ziwei/domain";
import { runGeTable, type GeDetector, type GeHit } from "./quanshu.ts";
import { isKong, isMiaoWang, jiCount, nextBranch, oppositeBranch, prevBranch, sanFang, type PatternChart } from "./view.ts";

/** 子、寅、午、申（七殺朝斗的四宮） */
const CHAO_DOU = [0, 2, 6, 8];
/** 丑、辰、未、戌（四墓） */
const SI_MU = [1, 4, 7, 10];

export const DING_GUI_DETECTORS: Readonly<Record<DingGuiNo, GeDetector>> = {
  // 1 日月夾命：命宮不坐空亡、本宮有吉星，前後兩宮一太陽一太陰
  1: (c) => {
    const b = c.ming;
    if (isKong(c, b)) return false;
    if (jiCount(c, b) === 0) return false;
    return (c.has(prevBranch(b), "taiyang") && c.has(nextBranch(b), "taiyin")) || (c.has(prevBranch(b), "taiyin") && c.has(nextBranch(b), "taiyang"));
  },
  // 2 日出扶桑：太陽在卯，且命宮或官祿宮在卯
  2: (c) => c.starBranch("taiyang") === 3 && (c.ming === 3 || c.palaceBranch("guanlu") === 3),
  // 3 月落亥宮：太陰在亥且命宮在亥
  3: (c) => c.starBranch("taiyin") === 11 && c.ming === 11,
  // 4 月生滄海：太陰在子且田宅宮在子
  4: (c) => c.starBranch("taiyin") === 0 && c.palaceBranch("tianzhai") === 0,
  // 5 輔弼拱主：紫微守命，左右在三方四正（各自），或夾命，或同守命
  5: (c) => {
    const b = c.ming;
    if (!c.has(b, "ziwei")) return false;
    const gong = sanFang(b).some((x) => c.has(x, "zuofu")) && sanFang(b).some((x) => c.has(x, "youbi"));
    const jia = (c.has(prevBranch(b), "zuofu") && c.has(nextBranch(b), "youbi")) || (c.has(prevBranch(b), "youbi") && c.has(nextBranch(b), "zuofu"));
    const tong = c.has(b, "zuofu") && c.has(b, "youbi");
    return gong || jia || tong;
  },
  // 6 君臣慶會：紫微、左輔、右弼同在命宮
  6: (c) => c.has(c.ming, "ziwei") && c.has(c.ming, "zuofu") && c.has(c.ming, "youbi"),
  // 8 祿馬佩印：天馬守命，祿存或化祿在命宮或後一宮，且天相在命宮
  8: (c) => {
    const b = c.ming;
    if (!c.has(b, "tianma")) return false;
    const luAt = (x: number): boolean => c.has(x, "lucun") || c.hasHua(x, "lu");
    return (luAt(b) || luAt(nextBranch(b))) && c.has(b, "tianxiang");
  },
  // 9 坐貴向貴：魁鉞一在命宮、一在對宮
  9: (c) => {
    const b = c.ming;
    const dui = oppositeBranch(b);
    return (c.has(b, "tiankui") && c.has(dui, "tianyue")) || (c.has(b, "tianyue") && c.has(dui, "tiankui"));
  },
  // 11 七殺朝斗：七殺守命，命宮在子寅午申
  11: (c) => c.has(c.ming, "qisha") && CHAO_DOU.includes(c.ming),
  // 12 日月並明：太陽在巳、太陰在酉，命宮在巳或酉
  12: (c) => c.starBranch("taiyang") === 5 && c.starBranch("taiyin") === 9 && (c.ming === 5 || c.ming === 9),
  // 13 明珠出海：命在未且無主星，對宮（丑）日月同宮
  13: (c) => {
    const b = c.ming;
    if (b !== 7) return false;
    if (c.majorCount(b) > 0) return false;
    const dui = oppositeBranch(b);
    return c.has(dui, "taiyang") && c.has(dui, "taiyin");
  },
  // 14 日月同臨：日月同在命宮
  14: (c) => c.has(c.ming, "taiyang") && c.has(c.ming, "taiyin"),
  // 15 刑囚夾印：天刑與廉貞同在命宮或身宮
  15: (c) => {
    const hit = (b: number): boolean => c.has(b, "tianxing") && c.has(b, "lianzhen");
    return hit(c.ming) || hit(c.shen);
  },
  // 16 科權祿拱：生年化祿、化權、化科都在命宮三方四正
  16: (c) => {
    const s = sanFang(c.ming);
    return (["lu", "quan", "ke"] as const).every((h) => s.some((x) => c.hasHua(x, h)));
  },
  // 17 貪火相逢：貪狼、火星同在命宮，且都廟旺
  17: (c) => {
    const b = c.ming;
    return c.has(b, "tanlang") && c.has(b, "huoxing") && isMiaoWang(c, b, "tanlang") && isMiaoWang(c, b, "huoxing");
  },
  // 18 武曲守垣：命宮在卯且武曲在卯
  18: (c) => c.ming === 3 && c.has(3, "wuqu"),
  // 19 府相朝垣：命在寅申，天府天相分居財帛、官祿
  19: (c) => {
    const b = c.ming;
    if (b !== 2 && b !== 8) return false;
    const cai = c.palaceBranch("caibo");
    const guan = c.palaceBranch("guanlu");
    const tf = c.starBranch("tianfu");
    const tx = c.starBranch("tianxiang");
    return (tf === cai && tx === guan) || (tf === guan && tx === cai);
  },
  // 20 紫府朝垣：命在寅申，紫微天府同在命宮
  20: (c) => (c.ming === 2 || c.ming === 8) && c.has(c.ming, "ziwei") && c.has(c.ming, "tianfu"),
  // 22 權祿生逢：命宮有化權與化祿，所化之星都不落陷
  22: (c) => {
    const b = c.ming;
    if (!c.hasHua(b, "quan") || !c.hasHua(b, "lu")) return false;
    return c.huaStars(b, ["quan", "lu"]).every((s) => c.brightness(b, s) !== "xian");
  },
  // 23 羊刃入廟：命在四墓、擎羊守命，命宮有吉星
  23: (c) => {
    const b = c.ming;
    if (!SI_MU.includes(b)) return false;
    if (!c.has(b, "qingyang")) return false;
    return jiCount(c, b) > 0;
  },
  // 24 巨機居卯：命在卯，巨門天機同宮
  24: (c) => c.ming === 3 && c.has(3, "jumen") && c.has(3, "tianji"),
  // 25 明祿暗祿：祿存守命，對宮有化祿
  25: (c) => c.has(c.ming, "lucun") && c.hasHua(oppositeBranch(c.ming), "lu"),
  // 26 科明暗祿：命宮有化科，對宮有祿存
  26: (c) => c.hasHua(c.ming, "ke") && c.has(oppositeBranch(c.ming), "lucun"),
};

export type DingGuiHit = GeHit<(typeof DING_GUI_GE)[number]>;

/** 判一張盤的〈定貴局〉格；回傳順序即原書序號。 */
export function detectDingGui(c: PatternChart): DingGuiHit[] {
  return runGeTable(DING_GUI_GE, DING_GUI_DETECTORS, c);
}
