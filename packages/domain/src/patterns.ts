// 格局列舉：《紫微斗數全書》卷一的格表（序號、繁體名、status）。全 repo 唯一決定點。
//
// 原書卷一共四張格表：定貴局 27、定富局 6、定貧賤局 8、定雜局 8。前三張以「命盤」為命中單位，定義在這裡；
// 定雜局以運限為單位，定義在 patterns-dingza.ts。主格局（上游 detectPatterns）的列舉在本檔後半（MAIN_PATTERNS）。
// 注文與判讀口徑屬知識單元（另帶 license／source），不在這裡；name 是預設繁體名，上游簡體名只出現在差分候選檔。
//
// status 沿用上游的三分法：
//   derivable   照原文可實現，且安星法上存在正例；
//   unreachable 照字面直譯在安星法上不可能成立（不是罕見，是永不可能）——沒有偵測器；
//   disputed    注文歧義、歷代注家無定解，按上游選定的一種讀法實現。
import type { PalaceId } from "./palaces.ts";

export const GE_STATUSES = ["derivable", "unreachable", "disputed"] as const;
export type GeStatus = (typeof GE_STATUSES)[number];

/** 格局等級（上游 Pattern.level 的四級） */
export const PATTERN_LEVELS = ["excellent", "good", "neutral", "caution"] as const;
export type PatternLevel = (typeof PATTERN_LEVELS)[number];

/**
 * 以命盤為命中單位的三張格表。level 是這張表的命中併入主格局清單時的等級
 * （上游 detectQuanshuStrict：定貴局 excellent、定富局 good、定貧賤局 caution）。
 */
export const QUANSHU_TABLES = [
  { id: "dinggui", name: "定貴局", level: "excellent" },
  { id: "dingfu", name: "定富局", level: "good" },
  { id: "dingpin", name: "定貧賤局", level: "caution" },
] as const satisfies readonly { id: string; name: string; level: PatternLevel }[];
export type QuanshuTableId = (typeof QUANSHU_TABLES)[number]["id"];

export interface GeDef {
  /** 原書序號（從 1 起） */
  no: number;
  /** 預設繁體名 */
  name: string;
  status: GeStatus;
}

export const DING_GUI_GE = [
  { no: 1, name: "日月夾命", status: "derivable" },
  { no: 2, name: "日出扶桑", status: "derivable" },
  { no: 3, name: "月落亥宮", status: "derivable" },
  { no: 4, name: "月生滄海", status: "derivable" },
  { no: 5, name: "輔弼拱主", status: "derivable" },
  { no: 6, name: "君臣慶會", status: "derivable" },
  { no: 7, name: "財印夾祿", status: "unreachable" },
  { no: 8, name: "祿馬佩印", status: "derivable" },
  { no: 9, name: "坐貴向貴", status: "derivable" },
  { no: 10, name: "馬頭帶劍", status: "unreachable" },
  { no: 11, name: "七殺朝斗", status: "derivable" },
  { no: 12, name: "日月並明", status: "disputed" },
  { no: 13, name: "明珠出海", status: "derivable" },
  { no: 14, name: "日月同臨", status: "derivable" },
  { no: 15, name: "刑囚夾印", status: "derivable" },
  { no: 16, name: "科權祿拱", status: "derivable" },
  { no: 17, name: "貪火相逢", status: "derivable" },
  { no: 18, name: "武曲守垣", status: "derivable" },
  { no: 19, name: "府相朝垣", status: "derivable" },
  { no: 20, name: "紫府朝垣", status: "derivable" },
  { no: 21, name: "文星暗拱", status: "unreachable" },
  { no: 22, name: "權祿生逢", status: "derivable" },
  { no: 23, name: "羊刃入廟", status: "derivable" },
  { no: 24, name: "巨機居卯", status: "derivable" },
  { no: 25, name: "明祿暗祿", status: "derivable" },
  { no: 26, name: "科明暗祿", status: "disputed" },
  { no: 27, name: "金輿扶駕", status: "unreachable" },
] as const satisfies readonly GeDef[];

export const DING_FU_GE = [
  { no: 1, name: "財蔭夾印", status: "unreachable" },
  { no: 2, name: "日月夾財", status: "derivable" },
  { no: 3, name: "財祿夾馬", status: "derivable" },
  { no: 4, name: "蔭印拱身", status: "unreachable" },
  { no: 5, name: "日月照璧", status: "derivable" },
  { no: 6, name: "金燦光輝", status: "derivable" },
] as const satisfies readonly GeDef[];

export const DING_PIN_GE = [
  { no: 1, name: "生不逢時", status: "derivable" },
  { no: 2, name: "祿逢兩殺", status: "derivable" },
  { no: 3, name: "馬落空亡", status: "disputed" },
  { no: 4, name: "日月藏輝", status: "disputed" },
  { no: 5, name: "財與囚仇", status: "derivable" },
  { no: 6, name: "一生孤貧", status: "derivable" },
  { no: 7, name: "君子在野", status: "disputed" },
  { no: 8, name: "兩重華蓋", status: "derivable" },
] as const satisfies readonly GeDef[];

/** 各格表的條目，以表 id 取用 */
export const QUANSHU_GE = { dinggui: DING_GUI_GE, dingfu: DING_FU_GE, dingpin: DING_PIN_GE } as const satisfies Record<QuanshuTableId, readonly GeDef[]>;

type Judgeable<T extends readonly GeDef[]> = Extract<T[number], { status: "derivable" | "disputed" }>["no"];
/** 有偵測器的條目序號（不含 unreachable）。引擎以 Record<…No, 偵測器> 實作，漏一條或多一條都是型別錯誤。 */
export type DingGuiNo = Judgeable<typeof DING_GUI_GE>;
export type DingFuNo = Judgeable<typeof DING_FU_GE>;
export type DingPinNo = Judgeable<typeof DING_PIN_GE>;

// ────────────────── 主格局（上游 lib/ziwei/patterns.ts detectPatterns） ──────────────────
//
// 上游作者自訂的寬鬆格局：每條列「必要／加分／破格」三層條件標籤（required／bonus／breaking）。
// 順序就是上游 detectPatterns 呼叫偵測器的順序（也是輸出順序）；一個上游偵測器可能對應兩個條目
// （火貪／鈴貪、祿存守命／守身…），因為上游以不同格名輸出。
// level 由偵測器依破格、加分等動態決定，不是條目的固定屬性，所以這裡不列。
// quanshu：與《全書》格表同名的條目。上游在偵測完後把同名的嚴格版併入（嚴格版取代寬鬆版，保留寬鬆版的加分與破格）；
// 引擎用這個參照比對，不比名稱字串。

/** 主格局的類別（上游 detectPatterns 內的分段註解） */
export const MAIN_PATTERN_CATEGORIES = [
  { id: "upper", name: "上格" },
  { id: "middle", name: "中格" },
  { id: "support", name: "助力格" },
  { id: "adverse", name: "惡格" },
  { id: "basic", name: "基礎格局" },
] as const;
export type MainPatternCategoryId = (typeof MAIN_PATTERN_CATEGORIES)[number]["id"];

/** 《全書》格表的一條：表與原書序號 */
export interface QuanshuRef {
  table: QuanshuTableId;
  no: number;
}

interface MainPatternDef {
  id: string;
  /** 預設繁體名。含 {star} 的名稱由命中的那顆星代入（上游以星名開頭的格名，如「武曲化祿入命」）。 */
  name: string;
  category: MainPatternCategoryId;
  quanshu?: QuanshuRef;
}

export const MAIN_PATTERNS = [
  // 上格
  { id: "junChenQingHui", name: "君臣慶會", category: "upper", quanshu: { table: "dinggui", no: 6 } },
  { id: "ziFuTongGong", name: "紫府同宮", category: "upper" },
  { id: "fuXiangChaoYuan", name: "府相朝垣", category: "upper", quanshu: { table: "dinggui", no: 19 } },
  { id: "yangLiangChangLu", name: "陽梁昌祿", category: "upper" },
  { id: "huoTan", name: "火貪格", category: "upper" },
  { id: "lingTan", name: "鈴貪格", category: "upper" },
  { id: "wuTan", name: "武貪格", category: "upper" },
  { id: "shaPoLang", name: "殺破狼", category: "upper" },
  { id: "jiYueTongLiang", name: "機月同梁", category: "upper" },
  // 中格
  { id: "lianZhenTianXiang", name: "廉貞天相格", category: "middle" },
  { id: "wuQuQiSha", name: "武曲七殺", category: "middle" },
  { id: "tianTongTianLiang", name: "天同天梁格", category: "middle" },
  { id: "riYueTongGong", name: "日月同宮", category: "middle" },
  { id: "riYueJiaMing", name: "日月夾命", category: "middle", quanshu: { table: "dinggui", no: 1 } },
  { id: "juRiTongGong", name: "巨日同宮", category: "middle" },
  { id: "shiZhongYinYu", name: "石中隱玉", category: "middle" },
  { id: "mingZhuChuHai", name: "明珠出海", category: "middle", quanshu: { table: "dinggui", no: 13 } },
  { id: "ziWeiRuMing", name: "紫微入命", category: "middle" },
  // 助力格
  { id: "fuBiJiaMing", name: "輔弼夾命", category: "support" },
  { id: "changQuJiaMing", name: "昌曲夾命", category: "support" },
  { id: "kuiYueJiaMing", name: "魁鉞夾命", category: "support" },
  { id: "shuangLuChaoYuan", name: "雙祿朝垣", category: "support" },
  { id: "sanQiJiaHui", name: "三奇加會", category: "support" },
  { id: "huaLuRuMing", name: "{star}化祿入命", category: "support" },
  // 惡格
  { id: "huaJiRuMing", name: "{star}化忌入命", category: "adverse" },
  { id: "huaJiRuQian", name: "{star}化忌入遷", category: "adverse" },
  { id: "yangTuoJiaJi", name: "羊陀夾忌", category: "adverse" },
  { id: "huoLingJiaMing", name: "火鈴夾命", category: "adverse" },
  { id: "kongJieJiaMing", name: "空劫夾命", category: "adverse" },
  { id: "lianShaYang", name: "廉殺羊", category: "adverse" },
  { id: "juHuoYang", name: "巨火羊", category: "adverse" },
  { id: "lingChangTuoWu", name: "鈴昌陀武", category: "adverse" },
  // 上游作「馬頭帶箭」，與〈定貴局〉第 10 條「馬頭帶劍」不同名，也不參與取代（該條 unreachable）
  { id: "maTouDaiJian", name: "馬頭帶箭", category: "adverse" },
  // 基礎格局
  { id: "luCunShouMing", name: "祿存守命", category: "basic" },
  { id: "luCunShouShen", name: "祿存守身", category: "basic" },
  { id: "tianMaRuMing", name: "天馬入命", category: "basic" },
  { id: "tianMaZaiQian", name: "天馬在遷", category: "basic" },
  { id: "huaLuRuCai", name: "化祿入財", category: "basic" },
  { id: "huaQuanRuGuan", name: "化權入官", category: "basic" },
  { id: "huaKeRuMing", name: "化科入命", category: "basic" },
  { id: "huaKeRuShen", name: "化科入身", category: "basic" },
  { id: "jiYueTongLiangSanXing", name: "機月同梁三星會", category: "basic" },
  { id: "changQuZuoMing", name: "昌曲坐命", category: "basic" },
  { id: "changQuTongHui", name: "昌曲同會", category: "basic" },
  { id: "fuBiTongHui", name: "輔弼同會", category: "basic" },
  { id: "kuiYueTongHui", name: "魁鉞同會", category: "basic" },
  { id: "keQuanShuangHui", name: "科權雙會", category: "basic" },
] as const satisfies readonly MainPatternDef[];
export type MainPatternId = (typeof MAIN_PATTERNS)[number]["id"];

/**
 * 主格局列出的宮位：十二宮之一，或「身宮」。
 * 上游 Pattern.palaces 多半是宮名，但祿存守身、化科入身直接寫「身宮」（身宮不是十二宮之一，是附在某一宮上的標記）。
 */
export type PatternPalaceRef = PalaceId | "shen";
/** 「身宮」的預設繁體名 */
export const SHEN_PALACE_NAME = "身宮";

/**
 * 主格局的條件標籤（上游偵測器 required／bonus／breaking 裡的固定短句），預設繁體。
 * 含 {star} 的標籤由命中的那顆星代入。同一句話在多個格局出現時共用同一個 id。
 */
export const MAIN_CONDITIONS = {
  // 君臣慶會
  ziWeiRuMing: "紫微入命",
  zuoYouHuiSanFangSiZheng: "左輔右弼同會三方四正",
  zaiHuiChangHuoQu: "再會文昌或文曲",
  kuiYueGuiRenJiaZhao: "魁鉞貴人加照",
  ziWeiHuaQuan: "紫微化權",
  kongJieShuangJiaHuiZhao: "地空地劫雙夾會照（紫微忌空劫）",
  // 紫府同宮
  ziFuTongRuMing: "紫微天府同入命宮",
  ziFuTongGongBuZaiMing: "紫微天府同宮（不在命宮，會照減力）",
  zuoYouTongHui: "左輔右弼同會",
  zaiHuiChangQu: "再會昌曲",
  ziFuZuoKongJie: "紫府宮坐空劫（破紫府之貴氣）",
  ziFuShuangSha: "紫府宮見雙煞同坐",
  // 府相朝垣
  tianFuZuoMingSanFang: "天府坐命三方",
  tianXiangZuoMingSanFang: "天相坐命三方",
  liangXingBuTongGong: "兩星不同宮",
  mingJianLu: "命宮見祿",
  zaiHuiZuoFu: "再會左輔",
  mingZuoShaXing: "命宮坐煞星",
  sanFangShaGuoDuo: "三方四正煞星過多",
  // 陽梁昌祿
  taiYangHuiSanFang: "太陽會命宮三方",
  tianLiangHuiSanFang: "天梁會命宮三方",
  wenChangHuiSanFang: "文昌會命宮三方",
  luCunHuiSanFang: "祿存會命宮三方",
  taiYangMiaoWang: "太陽廟旺",
  tianLiangMiaoWang: "天梁廟旺",
  zaiHuiHuaKe: "再會化科",
  taiYangLuoXian: "太陽落陷（陽梁失輝）",
  sanFangShaZhong: "三方煞重",
  // 火貪格／鈴貪格
  tanLangTongGongHuoXing: "貪狼同宮火星",
  tanLangHuiZhaoHuoXing: "貪狼會照火星",
  tanLangTongGongLingXing: "貪狼同宮鈴星",
  tanLangHuiZhaoLingXing: "貪狼會照鈴星",
  tanLangHuiZhaoSanFang: "貪狼會照命宮三方",
  tanLangMiaoWang: "貪狼廟旺",
  tanLangHuaLuQuan: "貪狼化祿/化權",
  tanLangJianYangTuo: "貪狼宮又見羊陀（破橫發之力）",
  tanLangYuKongJie: "貪狼遇空劫（財來財去）",
  // 武貪格
  wuTanTongGong: "武曲貪狼同宮（丑/未）",
  wuTanDuiGong: "武曲貪狼對宮拱照",
  huiZhaoMingSanFang: "會照命宮三方",
  zaiYuHuoLing: "再遇火星/鈴星（火貪/鈴貪疊加）",
  wuQuHuaLu: "武曲化祿",
  wuTanJianYangTuo: "武貪宮見羊陀",
  wuTanYuKongJie: "武貪宮遇空劫",
  // 殺破狼
  shaPoLangQiRu: "七殺、破軍、貪狼三星齊入命宮三方四正",
  sanFangLuQuan: "三方有化祿或化權（動得有力）",
  fuBiTongHuiGuiRen: "輔弼同會（變動中得貴人）",
  shaXingGuoZhong: "煞星過重（動而無成）",
  mingZuoKongJieXinKu: "命坐空劫（動得辛苦）",
  // 機月同梁
  jiYueTongLiangQiRu: "天機、太陰、天同、天梁四星齊入命宮三方四正",
  shaXingGuoDuoJiYue: "煞星過多（機月同梁忌煞）",
  mingGongZuoSha: "命宮坐煞",
  // 廉貞天相格
  lianXiangTongGong: "廉貞天相同宮",
  jianLuCunHuoLianLu: "見祿存或廉貞化祿",
  zuoFuHuiZhao: "左輔會照",
  lianXiangZuoQingYang: "廉相宮坐擎羊（廉殺羊傾向）",
  lianZhenHuaJi: "廉貞化忌",
  // 武曲七殺
  wuShaTongGong: "武曲七殺同宮",
  wuQuHuaQuan: "武曲化權",
  wuQuHuaJi: "武曲化忌（武曲化忌為財劫之兆）",
  wuShaShaDuo: "武殺宮煞星過多",
  // 天同天梁格
  tongLiangTongGong: "天同天梁同宮",
  wenChangHuiZhao: "文昌會照",
  tianTongHuaLu: "天同化祿",
  shaXingTongZuo: "煞星同坐",
  // 日月同宮
  riYueTongRuChou: "太陽太陰同入丑宮",
  riYueTongRuWei: "太陽太陰同入未宮",
  weiGongRiYueTongHui: "未宮日月同輝（古書云未宮日月雙美）",
  changQuHuiZhao: "昌曲會照",
  riYueGongShaTongZuo: "日月宮煞星同坐",
  // 日月夾命
  riYueFenJuQianHou: "太陽太陰分居命宮前後兩宮",
  taiYinMiaoWang: "太陰廟旺",
  riYueLuoXian: "日月落陷（夾命無光）",
  // 巨日同宮
  juRiTongRuYin: "巨門太陽同入寅宮",
  juRiTongRuShen: "巨門太陽同入申宮",
  yinGongTaiYangMiaoWang: "寅宮太陽廟旺，巨門得日光化解是非",
  juMenLuQuanKouCai: "巨門化祿/化權（口才生財）",
  juMenHuaJiGuanFei: "巨門化忌（口舌官非）",
  shenGongTaiYangPianXi: "申宮太陽偏西，巨門暗曜更顯",
  // 石中隱玉
  juMenRuMingZi: "巨門入命於子宮",
  juMenRuMingWu: "巨門入命於午宮",
  juMenHuaLuQuan: "巨門化祿/化權",
  wenChangHuiZhaoDeMing: "文昌會照（石中隱玉得明）",
  juMenHuaJiYuCang: "巨門化忌（玉藏深泥）",
  mingZuoShaXingShort: "命坐煞星",
  // 明珠出海
  mingZaiWeiKongGong: "命宮在未為空宮",
  duiGongChouRiYue: "對宮丑宮為太陽太陰同度",
  fuBiXiangZhu: "輔弼相助",
  shaXingHuiZhaoZhuGuang: "煞星會照（珠光黯淡）",
  // 紫微入命
  ziWeiDuZuo: "紫微獨坐命宮（無天府同坐）",
  changQuTongHuiShort: "文昌文曲同會",
  wuFuBi: "無輔弼（孤君無臣）",
  ziWeiYuKongJie: "紫微遇空劫（古書最忌）",
  // 夾命諸格
  fuBiFenJuQianHou: "左輔右弼分居命宮前後兩宮",
  zaiHuiKuiYue: "再會魁鉞",
  changQuFenJuQianHou: "文昌文曲分居命宮前後兩宮",
  kuiYueFenJuQianHou: "天魁天鉞分居命宮前後兩宮",
  // 雙祿朝垣、三奇加會
  huaLuHuiZhao: "化祿會照三方四正",
  luCunHuiZhao: "祿存會照三方四正",
  mingZuoKongJieShuangLu: "命坐空劫（雙祿遇空，財來財去）",
  sanQiQiHui: "化祿、化權、化科三吉化齊會命宮三方四正",
  // 化祿入命、化忌入命／遷
  huaLuZuoMing: "{star}化祿坐命宮",
  huaJiZuoMing: "{star}化忌坐命宮",
  huaJiZuoQian: "{star}化忌坐遷宮",
  // 羊陀夾忌、火鈴夾命、空劫夾命
  huaJiZuoMingShort: "化忌坐命",
  yangTuoFenJuQianHou: "擎羊陀羅分居命宮前後兩宮",
  huoLingFenJuQianHou: "火星鈴星分居命宮前後兩宮",
  kongJieFenJuQianHou: "地空地劫分居命宮前後兩宮",
  // 廉殺羊、巨火羊、鈴昌陀武
  lianShaYangHuiZhao: "廉貞、七殺、擎羊三星會照三方四正",
  juHuoYangHuiZhao: "巨門、火星、擎羊三星會照三方四正",
  lingChangTuoWuHuiZhao: "鈴星、文昌、陀羅、武曲四星會照三方四正",
  // 馬頭帶箭
  qingYangWuGongZuoMing: "擎羊於午宮坐命",
  zaiHuiShaPo: "再會七殺或破軍（武職大貴）",
  kuiYueJiaZhao: "魁鉞加照",
  // 基礎格局
  luCunRuMing: "祿存入命宮",
  luCunRuShen: "祿存入身宮",
  tianMaRuMing: "天馬入命宮",
  tianMaRuQian: "天馬入遷移宮",
  huaLuRuCai: "{star}化祿入財帛宮",
  huaQuanRuGuan: "{star}化權入官祿宮",
  huaKeRuMing: "{star}化科入命宮",
  huaKeRuShen: "{star}化科入身宮",
  // 機月同梁三星會：缺哪一顆（其餘三顆依天機、太陰、天同、天梁的順序列出）
  jiYueQueTianJi: "三方四正會太陰、天同、天梁（機月同梁缺天機）",
  jiYueQueTaiYin: "三方四正會天機、天同、天梁（機月同梁缺太陰）",
  jiYueQueTianTong: "三方四正會天機、太陰、天梁（機月同梁缺天同）",
  jiYueQueTianLiang: "三方四正會天機、太陰、天同（機月同梁缺天梁）",
  changQuTongHuiSanFang: "文昌、文曲同會命宮三方四正",
  fuBiTongHuiSanFang: "左輔、右弼同會命宮三方四正",
  kuiYueTongHuiSanFang: "天魁、天鉞同會命宮三方四正",
  keQuanTongHuiSanFang: "化科、化權同會命宮三方四正",
} as const satisfies Record<string, string>;
export type MainConditionId = keyof typeof MAIN_CONDITIONS;
