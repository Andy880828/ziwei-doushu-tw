// 主格局：上游 lib/ziwei/patterns.ts 的 detectPatterns（41 個寬鬆偵測器，輸出 48 種格名之一），
// 以及偵測完後併入《全書》三張格表嚴格版的規則。純函式。
//
// 規則照上游逐條移植，含上游自己的取捨（例如「三方」一律指命宮的三方四正、「會照」不分同宮與三合）；
// 格名、類別、條件標籤在 @ziwei/domain（MAIN_PATTERNS、MAIN_CONDITIONS），這裡只回傳 id。
// 上游的盤面讀法對應到 PatternChart：
//   findStarPalace(名) → starBranch；getSanFangPalaces → palaceOrder 裡屬於命宮三方四正的宮（照宮序，不是三方順序）；
//   isBright／isDim → 該星在所在宮的亮度粗分 bright／dim；getStarSiHua → 生年四化；
//   s.type === 'major' → domain 的 category major。
import { MAIN_PATTERNS, QUANSHU_TABLES, STARS, type MainConditionId, type MainPatternId, type PatternLevel, type PatternPalaceRef, type QuanshuRef, type QuanshuTableId, type SihuaId, type StarId } from "@ziwei/domain";
import { BRIGHTNESS_TONE_OF } from "../chart/brightness.ts";
import { KONGJIE, SHA4, nextBranch, oppositeBranch, prevBranch, sanFang, type PatternChart } from "./view.ts";

/** 一條條件標籤；含 {star} 的標籤由 star 代入 */
export interface MainCondition {
  id: MainConditionId;
  star?: StarId;
}

/** 寬鬆版主格局的一筆命中 */
export interface MainPatternHit {
  kind: "main";
  id: MainPatternId;
  /** 格名含 {star} 的格（化祿入命、化忌入命／遷）命中的那顆星 */
  star?: StarId;
  level: PatternLevel;
  palaces: readonly PatternPalaceRef[];
  required: readonly MainCondition[];
  /** 上游沒有這一層時不出現（與空陣列不同：空陣列是「有這一層、沒有觸發」） */
  bonus?: readonly MainCondition[];
  breaking?: readonly MainCondition[];
}

/** 併入的《全書》嚴格版命中。與寬鬆版同格時取代它的位置，並保留它的加分與破格。 */
export interface QuanshuPatternHit {
  kind: "quanshu";
  quanshu: QuanshuRef;
  level: PatternLevel;
  palaces: readonly PatternPalaceRef[];
  /** 被取代的寬鬆版；沒有就是接在清單最後的嚴格版 */
  replaces?: MainPatternId;
  bonus?: readonly MainCondition[];
  breaking?: readonly MainCondition[];
}

export type MainPatternEntry = MainPatternHit | QuanshuPatternHit;

const SHA_YANG_TUO: readonly StarId[] = ["qingyang", "tuoluo"];
const HUAS: readonly SihuaId[] = ["lu", "quan", "ke", "ji"];

// ── 盤面讀取（上游 patterns.ts 檔頭的輔助函式） ──
const isMajor = (s: StarId): boolean => STARS[s].category === "major";
/** 命宮三方四正的地支（本宮、+4、+8、對宮） */
const sf = (c: PatternChart): readonly number[] => sanFang(c.ming);
const inSanFang = (c: PatternChart, b: number): boolean => sf(c).includes(b);
/** 上游 sanFangAllStars(chart).has(星) */
const sfHas = (c: PatternChart, star: StarId): boolean => sf(c).some((b) => c.has(b, star));
/** 上游 sanFangShaCount(chart, list)：三方四正內 list 的星數 */
const sfCount = (c: PatternChart, list: readonly StarId[]): number => sf(c).reduce((n, b) => n + list.filter((s) => c.has(b, s)).length, 0);
/** 上游 sanFangHasSiHua(chart, 化)：三方四正內任一顆星（不限主星）化某化 */
const sfHasHua = (c: PatternChart, hua: SihuaId): boolean => sf(c).some((b) => c.hasHua(b, hua));
/** 宮內某類煞的顆數（上游 shaCountInPalace） */
const countIn = (c: PatternChart, b: number, list: readonly StarId[]): number => list.filter((s) => c.has(b, s)).length;
/** 星的生年四化（上游 getStarSiHua） */
const huaOf = (c: PatternChart, star: StarId): SihuaId | undefined => {
  const b = c.starBranch(star);
  return b < 0 ? undefined : HUAS.find((h) => c.huaStars(b, [h]).includes(star));
};
/** 星在所在宮的亮度粗分（上游 brightness：bright／normal／dim） */
const toneOf = (c: PatternChart, star: StarId): string | undefined => {
  const b = c.starBranch(star);
  const br = b < 0 ? undefined : c.brightness(b, star);
  return br === undefined ? undefined : BRIGHTNESS_TONE_OF[br];
};
const isBright = (c: PatternChart, star: StarId): boolean => toneOf(c, star) === "bright";
const isDim = (c: PatternChart, star: StarId): boolean => toneOf(c, star) === "dim";
/** 宮內主星，依宮內星序 */
const majorsAt = (c: PatternChart, b: number): StarId[] => c.stars(b).filter(isMajor);
/** 宮內第一顆化某化的主星 */
const majorWithHua = (c: PatternChart, b: number, hua: SihuaId): StarId | undefined => c.huaStars(b, [hua]).find(isMajor);
/** 上游 getSanFangPalaces：chart.palaces 中屬於命宮三方四正的宮，照宮序 */
const sfPalaces = (c: PatternChart): number[] => c.palaceOrder.filter((b) => inSanFang(c, b));
/** 前後兩宮一宮一顆 */
const jia = (c: PatternChart, b: number, x: StarId, y: StarId): boolean =>
  (c.has(prevBranch(b), x) && c.has(nextBranch(b), y)) || (c.has(prevBranch(b), y) && c.has(nextBranch(b), x));
const at = (c: PatternChart, b: number): PatternPalaceRef => c.palaceAt(b);
const jiaPalaces = (c: PatternChart): PatternPalaceRef[] => ["ming", at(c, prevBranch(c.ming)), at(c, nextBranch(c.ming))];

type Conds = MainCondition[];
const cd = (id: MainConditionId, star?: StarId): MainCondition => (star === undefined ? { id } : { id, star });
const hit = (id: MainPatternId, level: PatternLevel, palaces: readonly PatternPalaceRef[], required: Conds, bonus?: Conds, breaking?: Conds, star?: StarId): MainPatternHit => ({
  kind: "main",
  id,
  ...(star === undefined ? {} : { star }),
  level,
  palaces,
  required,
  ...(bonus === undefined ? {} : { bonus }),
  ...(breaking === undefined ? {} : { breaking }),
});

type Detector = (c: PatternChart) => MainPatternHit[];

// ── 上格 ──

/** 君臣慶會：紫微入命，左輔、右弼都在三方四正 */
const junChenQingHui: Detector = (c) => {
  if (!c.has(c.ming, "ziwei") || !sfHas(c, "zuofu") || !sfHas(c, "youbi")) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (sfHas(c, "wenchang") || sfHas(c, "wenqu")) bonus.push(cd("zaiHuiChangHuoQu"));
  if (sfHas(c, "tiankui") || sfHas(c, "tianyue")) bonus.push(cd("kuiYueGuiRenJiaZhao"));
  if (huaOf(c, "ziwei") === "quan") bonus.push(cd("ziWeiHuaQuan"));
  if (sfCount(c, KONGJIE) >= 2) breaking.push(cd("kongJieShuangJiaHuiZhao"));
  return [hit("junChenQingHui", breaking.length ? "good" : "excellent", ["ming"], [cd("ziWeiRuMing"), cd("zuoYouHuiSanFangSiZheng")], bonus, breaking)];
};

/** 紫府同宮：紫微、天府同宮（不限命宮） */
const ziFuTongGong: Detector = (c) => {
  const b = c.starBranch("ziwei");
  if (b < 0 || b !== c.starBranch("tianfu")) return [];
  const inMing = b === c.ming;
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (sfHas(c, "zuofu") && sfHas(c, "youbi")) bonus.push(cd("zuoYouTongHui"));
  if (sfHas(c, "wenchang") || sfHas(c, "wenqu")) bonus.push(cd("zaiHuiChangQu"));
  if (c.hasAny(b, KONGJIE)) breaking.push(cd("ziFuZuoKongJie"));
  if (countIn(c, b, SHA4) >= 2) breaking.push(cd("ziFuShuangSha"));
  return [hit("ziFuTongGong", inMing && !breaking.length ? "excellent" : "good", [at(c, b)], [cd(inMing ? "ziFuTongRuMing" : "ziFuTongGongBuZaiMing")], bonus, breaking)];
};

/** 府相朝垣：天府、天相都在命宮三方四正且不同宮 */
const fuXiangChaoYuan: Detector = (c) => {
  const fu = c.starBranch("tianfu");
  const xiang = c.starBranch("tianxiang");
  if (fu < 0 || xiang < 0) return [];
  if (!inSanFang(c, fu) || !inSanFang(c, xiang)) return [];
  if (fu === c.ming && xiang === c.ming) return [];
  if (fu === xiang) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (c.has(c.ming, "lucun") || c.hasHua(c.ming, "lu")) bonus.push(cd("mingJianLu"));
  if (sfHas(c, "zuofu")) bonus.push(cd("zaiHuiZuoFu"));
  if (c.hasAny(c.ming, SHA4)) breaking.push(cd("mingZuoShaXing"));
  if (sfCount(c, SHA4) >= 3) breaking.push(cd("sanFangShaGuoDuo"));
  return [hit("fuXiangChaoYuan", breaking.length ? "good" : "excellent", [at(c, fu), at(c, xiang)], [cd("tianFuZuoMingSanFang"), cd("tianXiangZuoMingSanFang"), cd("liangXingBuTongGong")], bonus, breaking)];
};

/** 陽梁昌祿：太陽、天梁、文昌、祿存都在命宮三方四正 */
const yangLiangChangLu: Detector = (c) => {
  if (!sfHas(c, "taiyang") || !sfHas(c, "tianliang") || !sfHas(c, "wenchang") || !sfHas(c, "lucun")) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (isBright(c, "taiyang")) bonus.push(cd("taiYangMiaoWang"));
  if (isBright(c, "tianliang")) bonus.push(cd("tianLiangMiaoWang"));
  if (sfHasHua(c, "ke")) bonus.push(cd("zaiHuiHuaKe"));
  if (isDim(c, "taiyang")) breaking.push(cd("taiYangLuoXian"));
  if (sfCount(c, SHA4) >= 2) breaking.push(cd("sanFangShaZhong"));
  return [
    hit("yangLiangChangLu", breaking.length ? "good" : "excellent", [at(c, c.starBranch("taiyang")), at(c, c.starBranch("tianliang"))], [cd("taiYangHuiSanFang"), cd("tianLiangHuiSanFang"), cd("wenChangHuiSanFang"), cd("luCunHuiSanFang")], bonus, breaking),
  ];
};

/** 火貪格、鈴貪格：火星（鈴星）在貪狼的本宮或三方四正，且貪狼在命宮三方四正。先判火星再判鈴星，兩格可同時成立。 */
const HUO_LING = [
  { sha: "huoxing", id: "huoTan", same: "tanLangTongGongHuoXing", trine: "tanLangHuiZhaoHuoXing" },
  { sha: "lingxing", id: "lingTan", same: "tanLangTongGongLingXing", trine: "tanLangHuiZhaoLingXing" },
] as const satisfies readonly { sha: StarId; id: MainPatternId; same: MainConditionId; trine: MainConditionId }[];
const huoTanLingTan: Detector = (c) => {
  const tan = c.starBranch("tanlang");
  if (tan < 0) return [];
  const out: MainPatternHit[] = [];
  for (const k of HUO_LING) {
    const s = c.starBranch(k.sha);
    if (s < 0) continue;
    if (!sanFang(tan).includes(s)) continue;
    if (!inSanFang(c, tan)) continue;
    const bonus: Conds = [];
    const breaking: Conds = [];
    if (isBright(c, "tanlang")) bonus.push(cd("tanLangMiaoWang"));
    const h = huaOf(c, "tanlang");
    if (h === "lu" || h === "quan") bonus.push(cd("tanLangHuaLuQuan"));
    if (c.hasAny(tan, SHA_YANG_TUO)) breaking.push(cd("tanLangJianYangTuo"));
    if (c.hasAny(tan, KONGJIE)) breaking.push(cd("tanLangYuKongJie"));
    out.push(hit(k.id, breaking.length ? "good" : "excellent", [at(c, tan), at(c, s)], [cd(tan === s ? k.same : k.trine), cd("tanLangHuiZhaoSanFang")], bonus, breaking));
  }
  return out;
};

/** 武貪格：武曲、貪狼同宮或對宮，且其中一顆在命宮三方四正 */
const wuTan: Detector = (c) => {
  const wu = c.starBranch("wuqu");
  const tan = c.starBranch("tanlang");
  if (wu < 0 || tan < 0) return [];
  if (wu !== tan && oppositeBranch(wu) !== tan) return [];
  if (!inSanFang(c, wu) && !inSanFang(c, tan)) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (sfHas(c, "huoxing") || sfHas(c, "lingxing")) bonus.push(cd("zaiYuHuoLing"));
  if (huaOf(c, "wuqu") === "lu") bonus.push(cd("wuQuHuaLu"));
  if (c.hasAny(wu, SHA_YANG_TUO)) breaking.push(cd("wuTanJianYangTuo"));
  if (c.hasAny(wu, KONGJIE)) breaking.push(cd("wuTanYuKongJie"));
  return [hit("wuTan", breaking.length ? "good" : "excellent", [at(c, wu), at(c, tan)], [cd(wu === tan ? "wuTanTongGong" : "wuTanDuiGong"), cd("huiZhaoMingSanFang")], bonus, breaking)];
};

/** 殺破狼：七殺、破軍、貪狼都在命宮三方四正 */
const SHA_PO_LANG: readonly StarId[] = ["qisha", "pojun", "tanlang"];
const shaPoLang: Detector = (c) => {
  if (!SHA_PO_LANG.every((s) => sfHas(c, s))) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (sfHasHua(c, "lu") || sfHasHua(c, "quan")) bonus.push(cd("sanFangLuQuan"));
  if (sfHas(c, "zuofu") && sfHas(c, "youbi")) bonus.push(cd("fuBiTongHuiGuiRen"));
  if (sfCount(c, SHA4) >= 3) breaking.push(cd("shaXingGuoZhong"));
  if (c.hasAny(c.ming, KONGJIE)) breaking.push(cd("mingZuoKongJieXinKu"));
  // 上游：三方四正中「第一顆主星」是殺破狼之一的宮
  const palaces = sfPalaces(c).filter((b) => {
    const first = majorsAt(c, b)[0];
    return first !== undefined && SHA_PO_LANG.includes(first);
  });
  return [hit("shaPoLang", breaking.length ? "caution" : "good", palaces.map((b) => at(c, b)), [cd("shaPoLangQiRu")], bonus, breaking)];
};

/** 機月同梁：天機、太陰、天同、天梁四星都在命宮三方四正 */
const JI_YUE_TONG_LIANG: readonly StarId[] = ["tianji", "taiyin", "tiantong", "tianliang"];
/** 三方四正中有 stars 任一顆主星的宮，照宮序 */
const sfPalacesWithMajor = (c: PatternChart, stars: readonly StarId[]): PatternPalaceRef[] =>
  sfPalaces(c).filter((b) => stars.some((s) => majorsAt(c, b).includes(s))).map((b) => at(c, b));
const jiYueTongLiang: Detector = (c) => {
  if (!JI_YUE_TONG_LIANG.every((s) => sfHas(c, s))) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (sfHas(c, "wenchang") || sfHas(c, "wenqu")) bonus.push(cd("zaiHuiChangQu"));
  if (sfHasHua(c, "ke")) bonus.push(cd("zaiHuiHuaKe"));
  if (sfCount(c, SHA4) >= 3) breaking.push(cd("shaXingGuoDuoJiYue"));
  if (c.hasAny(c.ming, SHA4)) breaking.push(cd("mingGongZuoSha"));
  return [hit("jiYueTongLiang", breaking.length ? "good" : "excellent", sfPalacesWithMajor(c, JI_YUE_TONG_LIANG), [cd("jiYueTongLiangQiRu")], bonus, breaking)];
};

// ── 中格 ──

/** 兩顆星同宮時回傳該宮地支，否則 -1 */
const together = (c: PatternChart, a: StarId, b: StarId): number => {
  const x = c.starBranch(a);
  return x >= 0 && x === c.starBranch(b) ? x : -1;
};

/** 廉貞天相格：廉貞、天相同宮 */
const lianZhenTianXiang: Detector = (c) => {
  const b = together(c, "lianzhen", "tianxiang");
  if (b < 0) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (c.has(b, "lucun") || huaOf(c, "lianzhen") === "lu") bonus.push(cd("jianLuCunHuoLianLu"));
  if (sfHas(c, "zuofu")) bonus.push(cd("zuoFuHuiZhao"));
  if (c.has(b, "qingyang")) breaking.push(cd("lianXiangZuoQingYang"));
  if (huaOf(c, "lianzhen") === "ji") breaking.push(cd("lianZhenHuaJi"));
  return [hit("lianZhenTianXiang", breaking.length ? "caution" : b === c.ming ? "good" : "neutral", [at(c, b)], [cd("lianXiangTongGong")], bonus, breaking)];
};

/** 武曲七殺：同宮 */
const wuQuQiSha: Detector = (c) => {
  const b = together(c, "wuqu", "qisha");
  if (b < 0) return [];
  const h = huaOf(c, "wuqu");
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (h === "quan") bonus.push(cd("wuQuHuaQuan"));
  if (h === "lu") bonus.push(cd("wuQuHuaLu"));
  if (h === "ji") breaking.push(cd("wuQuHuaJi"));
  if (c.hasAny(b, SHA4)) breaking.push(cd("wuShaShaDuo"));
  return [hit("wuQuQiSha", breaking.length ? "caution" : b === c.ming ? "excellent" : "good", [at(c, b)], [cd("wuShaTongGong")], bonus, breaking)];
};

/** 天同天梁格：同宮 */
const tianTongTianLiang: Detector = (c) => {
  const b = together(c, "tiantong", "tianliang");
  if (b < 0) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (sfHas(c, "wenchang")) bonus.push(cd("wenChangHuiZhao"));
  if (huaOf(c, "tiantong") === "lu") bonus.push(cd("tianTongHuaLu"));
  if (c.hasAny(b, SHA4)) breaking.push(cd("shaXingTongZuo"));
  return [hit("tianTongTianLiang", breaking.length ? "neutral" : "good", [at(c, b)], [cd("tongLiangTongGong")], bonus, breaking)];
};

/** 日月同宮：太陽、太陰同在丑或未 */
const riYueTongGong: Detector = (c) => {
  const b = together(c, "taiyang", "taiyin");
  if (b !== 1 && b !== 7) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (b === 7) bonus.push(cd("weiGongRiYueTongHui"));
  if (sfHas(c, "wenchang") && sfHas(c, "wenqu")) bonus.push(cd("changQuHuiZhao"));
  if (c.hasAny(b, SHA4)) breaking.push(cd("riYueGongShaTongZuo"));
  return [hit("riYueTongGong", breaking.length ? "good" : b === c.ming ? "excellent" : "good", [at(c, b)], [cd(b === 1 ? "riYueTongRuChou" : "riYueTongRuWei")], bonus, breaking)];
};

/** 日月夾命：太陽、太陰分居命宮前後兩宮 */
const riYueJiaMing: Detector = (c) => {
  const p = prevBranch(c.ming);
  const n = nextBranch(c.ming);
  if (!jia(c, c.ming, "taiyang", "taiyin")) return [];
  const sun = c.has(p, "taiyang") ? p : n;
  const moon = c.has(p, "taiyin") ? p : n;
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (isBright(c, "taiyang")) bonus.push(cd("taiYangMiaoWang"));
  if (isBright(c, "taiyin")) bonus.push(cd("taiYinMiaoWang"));
  if (isDim(c, "taiyang") || isDim(c, "taiyin")) breaking.push(cd("riYueLuoXian"));
  return [hit("riYueJiaMing", breaking.length ? "good" : "excellent", [at(c, sun), at(c, moon)], [cd("riYueFenJuQianHou")], bonus, breaking)];
};

/** 巨日同宮：巨門、太陽同在寅或申 */
const juRiTongGong: Detector = (c) => {
  const b = together(c, "jumen", "taiyang");
  if (b !== 2 && b !== 8) return [];
  const h = huaOf(c, "jumen");
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (b === 2) bonus.push(cd("yinGongTaiYangMiaoWang"));
  if (h === "lu" || h === "quan") bonus.push(cd("juMenLuQuanKouCai"));
  if (h === "ji") breaking.push(cd("juMenHuaJiGuanFei"));
  if (b === 8) breaking.push(cd("shenGongTaiYangPianXi"));
  return [hit("juRiTongGong", breaking.length ? "caution" : b === c.ming && b === 2 ? "excellent" : "good", [at(c, b)], [cd(b === 2 ? "juRiTongRuYin" : "juRiTongRuShen")], bonus, breaking)];
};

/** 石中隱玉：巨門坐命於子或午 */
const shiZhongYinYu: Detector = (c) => {
  if (!c.has(c.ming, "jumen") || (c.ming !== 0 && c.ming !== 6)) return [];
  const h = huaOf(c, "jumen");
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (h === "lu" || h === "quan") bonus.push(cd("juMenHuaLuQuan"));
  if (sfHas(c, "wenchang")) bonus.push(cd("wenChangHuiZhaoDeMing"));
  if (h === "ji") breaking.push(cd("juMenHuaJiYuCang"));
  if (c.hasAny(c.ming, SHA4)) breaking.push(cd("mingZuoShaXingShort"));
  return [hit("shiZhongYinYu", breaking.length ? "caution" : "excellent", ["ming"], [cd(c.ming === 0 ? "juMenRuMingZi" : "juMenRuMingWu")], bonus, breaking)];
};

/** 明珠出海：命在未且無主星，對宮（丑）有太陽、太陰 */
const mingZhuChuHai: Detector = (c) => {
  if (c.ming !== 7 || c.majorCount(c.ming) > 0) return [];
  const dui = oppositeBranch(c.ming);
  if (!c.has(dui, "taiyang") || !c.has(dui, "taiyin")) return [];
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (sfHas(c, "wenchang") || sfHas(c, "wenqu")) bonus.push(cd("zaiHuiChangQu"));
  if (sfHas(c, "zuofu") || sfHas(c, "youbi")) bonus.push(cd("fuBiXiangZhu"));
  if (sfCount(c, SHA4) >= 2) breaking.push(cd("shaXingHuiZhaoZhuGuang"));
  return [hit("mingZhuChuHai", breaking.length ? "good" : "excellent", ["ming", at(c, dui)], [cd("mingZaiWeiKongGong"), cd("duiGongChouRiYue")], bonus, breaking)];
};

/** 紫微入命：紫微坐命、天府不同坐 */
const ziWeiRuMing: Detector = (c) => {
  if (!c.has(c.ming, "ziwei") || c.has(c.ming, "tianfu")) return [];
  const zuo = sfHas(c, "zuofu");
  const you = sfHas(c, "youbi");
  const bonus: Conds = [];
  const breaking: Conds = [];
  if (zuo && you) bonus.push(cd("zuoYouTongHui"));
  if (sfHas(c, "wenchang") && sfHas(c, "wenqu")) bonus.push(cd("changQuTongHuiShort"));
  if (!zuo && !you) breaking.push(cd("wuFuBi"));
  if (c.hasAny(c.ming, KONGJIE)) breaking.push(cd("ziWeiYuKongJie"));
  return [hit("ziWeiRuMing", breaking.length ? "caution" : bonus.length ? "excellent" : "good", ["ming"], [cd("ziWeiDuZuo")], bonus, breaking)];
};

// ── 助力格 ──

/** 輔弼夾命 */
const fuBiJiaMing: Detector = (c) => {
  if (!jia(c, c.ming, "zuofu", "youbi")) return [];
  const bonus: Conds = [];
  if (sfHas(c, "tiankui") || sfHas(c, "tianyue")) bonus.push(cd("zaiHuiKuiYue"));
  return [hit("fuBiJiaMing", "excellent", jiaPalaces(c), [cd("fuBiFenJuQianHou")], bonus, [])];
};

/** 昌曲夾命 */
const changQuJiaMing: Detector = (c) => (jia(c, c.ming, "wenchang", "wenqu") ? [hit("changQuJiaMing", "excellent", jiaPalaces(c), [cd("changQuFenJuQianHou")])] : []);

/** 魁鉞夾命 */
const kuiYueJiaMing: Detector = (c) => (jia(c, c.ming, "tiankui", "tianyue") ? [hit("kuiYueJiaMing", "good", jiaPalaces(c), [cd("kuiYueFenJuQianHou")])] : []);

/** 雙祿朝垣：三方四正有化祿（任一顆星）與祿存 */
const shuangLuChaoYuan: Detector = (c) => {
  if (!sfHasHua(c, "lu") || !sfHas(c, "lucun")) return [];
  // 上游只在破格成立時才有 breaking 這一層，沒有 bonus
  const breaking = c.hasAny(c.ming, KONGJIE) ? [cd("mingZuoKongJieShuangLu")] : undefined;
  return [hit("shuangLuChaoYuan", "excellent", sfPalaces(c).map((b) => at(c, b)), [cd("huaLuHuiZhao"), cd("luCunHuiZhao")], undefined, breaking)];
};

/** 三奇加會：三方四正有化祿、化權、化科（任一顆星） */
const sanQiJiaHui: Detector = (c) =>
  sfHasHua(c, "lu") && sfHasHua(c, "quan") && sfHasHua(c, "ke") ? [hit("sanQiJiaHui", "excellent", sfPalaces(c).map((b) => at(c, b)), [cd("sanQiQiHui")])] : [];

/** 化祿入命：命宮第一顆化祿的主星 */
const huaLuRuMing: Detector = (c) => {
  const s = majorWithHua(c, c.ming, "lu");
  return s === undefined ? [] : [hit("huaLuRuMing", "good", ["ming"], [cd("huaLuZuoMing", s)], undefined, undefined, s)];
};

// ── 惡格 ──

/** 化忌入命、化忌入遷：照宮序走命宮與遷移宮，各取第一顆化忌的主星 */
const huaJiRuMingQian: Detector = (c) => {
  const qian = oppositeBranch(c.ming);
  const out: MainPatternHit[] = [];
  for (const b of c.palaceOrder) {
    if (b !== c.ming && b !== qian) continue;
    const s = majorWithHua(c, b, "ji");
    if (s === undefined) continue;
    const inMing = b === c.ming;
    out.push(hit(inMing ? "huaJiRuMing" : "huaJiRuQian", "caution", [at(c, b)], [cd(inMing ? "huaJiZuoMing" : "huaJiZuoQian", s)], undefined, undefined, s));
  }
  return out;
};

/** 羊陀夾忌：命宮有化忌（任一顆星），擎羊、陀羅分居前後 */
const yangTuoJiaJi: Detector = (c) =>
  c.hasHua(c.ming, "ji") && jia(c, c.ming, "qingyang", "tuoluo") ? [hit("yangTuoJiaJi", "caution", jiaPalaces(c), [cd("huaJiZuoMingShort"), cd("yangTuoFenJuQianHou")])] : [];

/** 火鈴夾命 */
const huoLingJiaMing: Detector = (c) => (jia(c, c.ming, "huoxing", "lingxing") ? [hit("huoLingJiaMing", "caution", jiaPalaces(c), [cd("huoLingFenJuQianHou")])] : []);

/** 空劫夾命 */
const kongJieJiaMing: Detector = (c) => (jia(c, c.ming, "dikong", "dijie") ? [hit("kongJieJiaMing", "caution", jiaPalaces(c), [cd("kongJieFenJuQianHou")])] : []);

/** 三方四正同時有 stars 全部時成立、只有一條 required 的惡格 */
const allInSanFang = (id: MainPatternId, stars: readonly StarId[], required: MainConditionId): Detector => (c) =>
  stars.every((s) => sfHas(c, s)) ? [hit(id, "caution", ["ming"], [cd(required)])] : [];

/** 廉殺羊 */
const lianShaYang = allInSanFang("lianShaYang", ["lianzhen", "qisha", "qingyang"], "lianShaYangHuiZhao");
/** 巨火羊 */
const juHuoYang = allInSanFang("juHuoYang", ["jumen", "huoxing", "qingyang"], "juHuoYangHuiZhao");
/** 鈴昌陀武 */
const lingChangTuoWu = allInSanFang("lingChangTuoWu", ["lingxing", "wenchang", "tuoluo", "wuqu"], "lingChangTuoWuHuiZhao");

/** 馬頭帶箭：命在午且擎羊坐命 */
const maTouDaiJian: Detector = (c) => {
  if (c.ming !== 6 || !c.has(c.ming, "qingyang")) return [];
  const bonus: Conds = [];
  if (sfHas(c, "qisha") || sfHas(c, "pojun")) bonus.push(cd("zaiHuiShaPo"));
  if (sfHas(c, "tiankui") || sfHas(c, "tianyue")) bonus.push(cd("kuiYueJiaZhao"));
  // 上游這一格沒有 breaking 這一層
  return [hit("maTouDaiJian", bonus.length ? "good" : "caution", ["ming"], [cd("qingYangWuGongZuoMing")], bonus)];
};

// ── 基礎格局 ──

/** 祿存守命（優先）、祿存守身 */
const luCunShouShen: Detector = (c) => {
  const b = c.starBranch("lucun");
  if (b < 0) return [];
  if (b === c.ming) return [hit("luCunShouMing", "good", ["ming"], [cd("luCunRuMing")])];
  if (b === c.shen) return [hit("luCunShouShen", "good", ["shen"], [cd("luCunRuShen")])];
  return [];
};

/** 天馬入命（優先）、天馬在遷 */
const tianMaRuMing: Detector = (c) => {
  const b = c.starBranch("tianma");
  if (b < 0) return [];
  if (b === c.ming) return [hit("tianMaRuMing", "neutral", [at(c, b)], [cd("tianMaRuMing")])];
  if (b === oppositeBranch(c.ming)) return [hit("tianMaZaiQian", "neutral", [at(c, b)], [cd("tianMaRuQian")])];
  return [];
};

/** 化祿入財：財帛宮第一顆化祿的主星 */
const huaLuRuCai: Detector = (c) => {
  const s = majorWithHua(c, c.palaceBranch("caibo"), "lu");
  return s === undefined ? [] : [hit("huaLuRuCai", "good", ["caibo"], [cd("huaLuRuCai", s)])];
};

/** 化權入官：官祿宮第一顆化權的主星 */
const huaQuanRuGuan: Detector = (c) => {
  const s = majorWithHua(c, c.palaceBranch("guanlu"), "quan");
  return s === undefined ? [] : [hit("huaQuanRuGuan", "good", ["guanlu"], [cd("huaQuanRuGuan", s)])];
};

/** 化科入命（優先）、化科入身：只輸出一筆 */
const huaKeRuMingShen: Detector = (c) => {
  for (const b of [c.ming, c.shen]) {
    const s = majorWithHua(c, b, "ke");
    if (s === undefined) continue;
    const isMing = b === c.ming;
    return [hit(isMing ? "huaKeRuMing" : "huaKeRuShen", "good", [isMing ? "ming" : "shen"], [cd(isMing ? "huaKeRuMing" : "huaKeRuShen", s)])];
  }
  return [];
};

/** 機月同梁三星會：四星恰有三顆在命宮三方四正（四顆齊由機月同梁處理） */
const JI_YUE_MISSING = { tianji: "jiYueQueTianJi", taiyin: "jiYueQueTaiYin", tiantong: "jiYueQueTianTong", tianliang: "jiYueQueTianLiang" } as const satisfies Partial<Record<StarId, MainConditionId>>;
const jiYueTongLiangSanXing: Detector = (c) => {
  const has = JI_YUE_TONG_LIANG.filter((s) => sfHas(c, s));
  if (has.length !== 3) return [];
  const missing = JI_YUE_TONG_LIANG.find((s) => !has.includes(s)) as keyof typeof JI_YUE_MISSING;
  return [hit("jiYueTongLiangSanXing", "neutral", sfPalacesWithMajor(c, has), [cd(JI_YUE_MISSING[missing])])];
};

/** 昌曲坐命（文昌文曲都在命宮）、昌曲同會（都在三方四正） */
const changQuTongHui: Detector = (c) => {
  if (!sfHas(c, "wenchang") || !sfHas(c, "wenqu")) return [];
  const inMing = c.has(c.ming, "wenchang") && c.has(c.ming, "wenqu");
  return [hit(inMing ? "changQuZuoMing" : "changQuTongHui", "good", ["ming"], [cd("changQuTongHuiSanFang")])];
};

/** 輔弼同會 */
const fuBiTongHui: Detector = (c) => (sfHas(c, "zuofu") && sfHas(c, "youbi") ? [hit("fuBiTongHui", "good", ["ming"], [cd("fuBiTongHuiSanFang")])] : []);

/** 魁鉞同會 */
const kuiYueTongHui: Detector = (c) => (sfHas(c, "tiankui") && sfHas(c, "tianyue") ? [hit("kuiYueTongHui", "good", ["ming"], [cd("kuiYueTongHuiSanFang")])] : []);

/** 科權雙會：三方四正有化科的主星與化權的主星 */
const keQuanShuangHui: Detector = (c) =>
  sf(c).some((b) => majorWithHua(c, b, "ke") !== undefined) && sf(c).some((b) => majorWithHua(c, b, "quan") !== undefined) ? [hit("keQuanShuangHui", "good", ["ming"], [cd("keQuanTongHuiSanFang")])] : [];

/** 上游 detectPatterns 的呼叫順序（也是輸出順序） */
const DETECTORS: readonly Detector[] = [
  // 上格
  junChenQingHui, ziFuTongGong, fuXiangChaoYuan, yangLiangChangLu, huoTanLingTan, wuTan, shaPoLang, jiYueTongLiang,
  // 中格
  lianZhenTianXiang, wuQuQiSha, tianTongTianLiang, riYueTongGong, riYueJiaMing, juRiTongGong, shiZhongYinYu, mingZhuChuHai, ziWeiRuMing,
  // 助力格
  fuBiJiaMing, changQuJiaMing, kuiYueJiaMing, shuangLuChaoYuan, sanQiJiaHui, huaLuRuMing,
  // 惡格
  huaJiRuMingQian, yangTuoJiaJi, huoLingJiaMing, kongJieJiaMing, lianShaYang, juHuoYang, lingChangTuoWu, maTouDaiJian,
  // 基礎格局
  luCunShouShen, tianMaRuMing, huaLuRuCai, huaQuanRuGuan, huaKeRuMingShen, jiYueTongLiangSanXing, changQuTongHui, fuBiTongHui, kuiYueTongHui, keQuanShuangHui,
];

/** 寬鬆版主格局（上游 detectPatterns 併入嚴格版之前的清單） */
export function detectLoosePatterns(c: PatternChart): MainPatternHit[] {
  return DETECTORS.flatMap((d) => d(c));
}

/** 《全書》三張格表的命中序號，依表 */
export type QuanshuHitNos = Readonly<Record<QuanshuTableId, readonly { no: number }[]>>;

const QUANSHU_OF: ReadonlyMap<MainPatternId, QuanshuRef> = new Map(
  MAIN_PATTERNS.flatMap((p): [MainPatternId, QuanshuRef][] => ("quanshu" in p ? [[p.id, p.quanshu]] : [])),
);

/**
 * 併入《全書》嚴格版（上游 detectPatterns 結尾）：依序走定貴局、定富局、定貧賤局的命中；
 * 寬鬆版裡有對應同一條（domain 的 quanshu 參照）的，就在原位置換成嚴格版並保留寬鬆版的加分與破格，
 * 否則接在清單最後。等級取該表的等級，宮位一律是命宮。
 * 上游以格名比對；這裡比 quanshu 參照。兩者等價由 patterns@main 全量差分證明。
 */
export function mergeQuanshu(loose: readonly MainPatternHit[], hits: QuanshuHitNos): MainPatternEntry[] {
  const out: MainPatternEntry[] = [...loose];
  for (const t of QUANSHU_TABLES) {
    for (const h of hits[t.id]) {
      const quanshu: QuanshuRef = { table: t.id, no: h.no };
      const idx = out.findIndex((e) => {
        if (e.kind !== "main") return false;
        const ref = QUANSHU_OF.get(e.id);
        return ref !== undefined && ref.table === t.id && ref.no === h.no;
      });
      const base: QuanshuPatternHit = { kind: "quanshu", quanshu, level: t.level, palaces: ["ming"] };
      const replaced = idx < 0 ? undefined : (out[idx] as MainPatternHit);
      if (replaced === undefined) {
        out.push(base);
        continue;
      }
      out[idx] = {
        ...base,
        replaces: replaced.id,
        ...(replaced.bonus === undefined ? {} : { bonus: replaced.bonus }),
        ...(replaced.breaking === undefined ? {} : { breaking: replaced.breaking }),
      };
    }
  }
  return out;
}
