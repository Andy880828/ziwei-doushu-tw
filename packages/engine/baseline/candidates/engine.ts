// 新引擎當候選：把引擎的結果轉成「上游形狀」，交給差分工具逐筆比對。
// 只實作已完成的層；還沒做的項目不出現在這裡，差分工具會把它們列為「未覆蓋」。
//
// 目前完成：曆法層（calendar）、整張本命盤（natal、natal-wide、natal-leap 與各分層視角）、
// 虛歲與目前大限（as-of）、真太陽時（true-solar）、時間層（horoscope）、格局（patterns）、農曆輸入（lunar-input）。
// 引擎的本命盤不含與「現在」有關的欄位；上游的 currentAge、currentDaXianIndex、isCurrentDaXian 由 natalAsOf 以差分工具給的 asOf 另算。
import { DEFAULT_LEAP_MONTH_POLICY, SIHUA, STARS, type LeapMonthPolicy, type StarId, branchIndex as branchIndexOfId, stemIndex as stemIndexOfId } from "@ziwei/domain";
import { branchIndexOf, calendarInfo, isValidLunarDate, leapMonthOfLunarYear, lunarMonthDayCount, lunarToSolar, stemIndexOf, type CalendarInfo, type FourPillars } from "../../src/calendar/index.ts";
import { brightnessUpstream, majorUpstreamName, natalAsOf, natalChart, sihuaUpstream, type NatalAsOf, type NatalChart, type SihuaMap } from "../../src/chart/index.ts";
import { horoscope, type StemLayer } from "../../src/horoscope/index.ts";
import { resolveBirthClock } from "../../src/time/index.ts";
import { CHART_PROFILE_SETTINGS } from "../../src/config/index.ts";
import { detectDingZa, detectMainPatterns, detectQuanshu, type DingZaHit, type MainCondition, type MainPatternEntry } from "../../src/patterns/index.ts";
import { PALACES, type DingZaNo, type GeDef, type MainConditionId, type MainPatternId, type PalaceId, type PatternPalaceRef, type QuanshuTableId } from "@ziwei/domain";
import type { AsOf, AsOfInput, BaselineCandidate, CalendarInput, HoroscopeInput, LunarInput, NatalInput, PatternsInput, TrueSolarInput } from "../suites.ts";

/** 上游的預設閏月口徑（lib/ziwei/school-config.ts DEFAULT_LEAP_MONTH）。兩個設定組的預設相同，不是設定組欄位（見 src/config/profiles.ts） */
const UPSTREAM_DEFAULT_LEAP = DEFAULT_LEAP_MONTH_POLICY;
/** 上游口徑＝upstream 設定組：閏日溢位處理與農曆受理年份都從這裡取，不在候選裡另寫一份 */
const PROFILE = CHART_PROFILE_SETTINGS.upstream;

const pillarNames = (p: FourPillars): [string, string, string, string] => [p.year, p.month, p.day, p.hour].map((s) => s.stem.upstream + s.branch.upstream) as [string, string, string, string];

/** 上游 getLunarInfo 的輸出形狀 */
function upstreamLunarInfo(info: CalendarInfo): unknown {
  return {
    lunarYear: info.lunar.year,
    lunarMonth: info.lunar.month,
    lunarDay: info.lunar.day,
    yearStem: stemIndexOf(info.lunarYearPillar),
    yearBranch: branchIndexOf(info.lunarYearPillar),
    isLeapMonth: info.lunar.isLeap,
    fourPillars: pillarNames(info.solarTermPillars),
    fourPillarsLunar: pillarNames(info.lunarPillars),
  };
}

/** 一顆星在上游的輸出形狀：名稱、分類（取自 domain）、亮度（按最終落宮的地支查）、生年四化。 */
function upstreamStar(id: StarId, branchIdx: number, sihua: SihuaMap): Record<string, unknown> {
  return { name: STARS[id].upstream, type: STARS[id].category, ...brightnessUpstream(id, branchIdx), ...sihuaUpstream(sihua, id) };
}

const runNatal = (birth: NatalInput, policy: LeapMonthPolicy): NatalChart =>
  natalChart({ year: birth.year, month: birth.month, day: birth.day, hourBranchIndex: birth.hour, gender: birth.gender, leapMonthPolicy: policy }, { originMonthDayOverflow: PROFILE.originMonthDayOverflow });

/** 上游 generateChart 的完整輸出形狀 */
function upstreamChart(birth: NatalInput, policy: LeapMonthPolicy, asOf: AsOf): unknown {
  const c = runNatal(birth, policy);
  const now = natalAsOf(c, asOf);
  const f = c.frame;
  const branchOf = (order: number): number => branchIndexOfId(c.palaces[order]!.branch.id);
  return {
    birthInfo: { year: birth.year, month: birth.month, day: birth.day, hour: birth.hour, gender: birth.gender, leapMonthPolicy: policy },
    lunarInfo: upstreamLunarInfo(c.calendar),
    daXians: c.decadal.sequence.map((d) => ({ startAge: d.startAge, endAge: d.endAge, palaceBranch: branchOf(d.order), palaceName: c.palaces[d.order]!.palace.upstream })),
    ziweiPos: branchOf(c.ziweiOrder),
    mingGongBranch: branchIndexOfId(f.mingBranch.id),
    shenGongBranch: branchIndexOfId(f.shenBranch.id),
    wuxingJu: f.wuxingJu.num,
    wuxingJuName: f.wuxingJu.upstream,
    mingZhu: f.mingZhu.upstream,
    shenZhu: f.shenZhu.upstream,
    yinYangGender: f.yinyangGender.upstream,
    currentAge: now.nominalAge,
    currentDaXianIndex: now.decadalIndex,
    palaces: c.palaces.map((p) => {
      const branch = branchIndexOfId(p.branch.id);
      const from = p.borrowedFromOrder === undefined ? undefined : c.palaces[p.borrowedFromOrder]!;
      return {
        branch,
        stem: stemIndexOfId(p.stem.id),
        name: p.palace.upstream,
        isMingGong: p.isMing,
        isShenGong: p.isShen,
        isCurrentDaXian: now.decadalOrder === p.order,
        oppositeBranch: (branch + 6) % 12,
        stars: p.stars.map((id) => upstreamStar(id, branch, c.sihua)),
        daXianAge: [p.decadal.startAge, p.decadal.endAge],
        isEmpty: p.isEmpty,
        ...(from
          ? {
              borrowedFromBranch: branchIndexOfId(from.branch.id),
              borrowedFromName: from.palace.upstream,
              borrowedStars: from.majors.map(majorUpstreamName),
            }
          : {}),
      };
    }),
  };
}

/** as-of 關卡只比的三個值（baseline/upstream.ts ageView） */
function upstreamAgeView(c: NatalChart, now: NatalAsOf): unknown {
  return { currentAge: now.nominalAge, currentDaXianIndex: now.decadalIndex, currentPalaceBranches: now.decadalOrder === null ? [] : [branchIndexOfId(c.palaces[now.decadalOrder]!.branch.id)] };
}

/** 時間層的一層：天干序號與四化（上游的 禄/权/科/忌 → 簡體星名） */
function upstreamStemLayer(l: StemLayer): { stemIndex: number; transforms: Record<string, string> } {
  const transforms: Record<string, string> = {};
  for (const h of SIHUA) transforms[h.upstream] = STARS[l.transforms[h.id]].upstream;
  return { stemIndex: l.stemIndex, transforms };
}

/** horoscope 關卡的輸出形狀（baseline/upstream.ts horoscopeView） */
function upstreamHoroscope(input: HoroscopeInput): unknown {
  const c = runNatal(input.birth, UPSTREAM_DEFAULT_LEAP);
  const t = input.target;
  const h = horoscope(c, { year: t.year, month: t.month, isLeapMonth: t.isLeapMonth, day: t.day, hourBranchIndex: t.hour });
  return {
    daXianIndex: h.decadalIndex,
    isChildhoodYear: h.isChildhood,
    daXian: h.decadal && { palaceBranch: h.decadal.branchIndex, startYear: h.decadal.startYear, ...upstreamStemLayer(h.decadal) },
    childhood: h.childhood && { palaceBranch: h.childhood.branchIndex, ...upstreamStemLayer(h.childhood) },
    liuNian: { branchIndex: h.yearly.branchIndex, ...upstreamStemLayer(h.yearly) },
    liuYue: { month: h.monthly.month, ...upstreamStemLayer(h.monthly) },
    liuRi: h.daily && upstreamStemLayer(h.daily),
    liuShi: h.hourly && upstreamStemLayer(h.hourly),
  };
}

/**
 * 《全書》三張格表的上游格名（簡體，上游 patterns-ding{gui,fu,pin}.ts 的 name），依原書序號從 1 起排。
 * 只用在差分的轉換；引擎與 domain 只有繁體名。
 */
export const QUANSHU_UPSTREAM_NAMES: Readonly<Record<QuanshuTableId, readonly string[]>> = {
  dinggui: ["日月夹命", "日出扶桑", "月落亥宫", "月生沧海", "辅弼拱主", "君臣庆会", "财印夹禄", "禄马佩印", "坐贵向贵", "马头带剑", "七杀朝斗", "日月并明", "明珠出海", "日月同临", "刑囚夹印", "科权禄拱", "贪火相逢", "武曲守垣", "府相朝垣", "紫府朝垣", "文星暗拱", "权禄生逢", "羊刃入庙", "巨机居卯", "明禄暗禄", "科明暗禄", "金舆扶驾"],
  dingfu: ["财荫夹印", "日月夹财", "财禄夹马", "荫印拱身", "日月照璧", "金灿光辉"],
  dingpin: ["生不逢时", "禄逢两杀", "马落空亡", "日月藏辉", "财与囚仇", "一生孤贫", "君子在野", "两重华盖"],
};

/** 一條命中的格 → 上游 Ding*Hit 去掉注文的形狀（baseline/upstream.ts geView） */
const upstreamGe = (table: QuanshuTableId) => (g: GeDef): { no: number; name: string; status: string } => {
  const name = QUANSHU_UPSTREAM_NAMES[table][g.no - 1];
  if (name === undefined) throw new Error(`候選：${table} 第 ${g.no} 條沒有上游格名`);
  return { no: g.no, name, status: g.status };
};

/** 上游〈定杂局〉的格名（簡體） */
export const UPSTREAM_ZA_NAME: Readonly<Record<DingZaNo, string>> = { 1: "风云际会", 2: "锦上添花", 3: "禄衰马困", 4: "衣锦还乡", 5: "步数无依", 6: "水上驾星", 7: "吉凶相伴", 8: "枯木逢春" };
/** 上游雜局的 unit 字串 */
const UPSTREAM_ZA_UNIT = { decadal: "大限", yearly: "流年" } as const;

/** 一條雜局命中 → 上游 DingZaHit 去掉注文的形狀 */
const upstreamZa = (h: DingZaHit): object => ({
  no: h.no,
  name: UPSTREAM_ZA_NAME[h.no],
  status: h.status,
  unit: UPSTREAM_ZA_UNIT[h.unit],
  startAge: h.startAge,
  endAge: h.endAge,
  palaceBranch: h.branchIndex,
  palaceName: h.palace.upstream,
});

/** 主格局的上游格名（簡體，上游 patterns.ts 的 Pattern.name）；{star} 代入上游星名 */
export const UPSTREAM_MAIN_NAME: Readonly<Record<MainPatternId, string>> = {
  junChenQingHui: "君臣庆会", ziFuTongGong: "紫府同宫", fuXiangChaoYuan: "府相朝垣", yangLiangChangLu: "阳梁昌禄",
  huoTan: "火贪格", lingTan: "铃贪格", wuTan: "武贪格", shaPoLang: "杀破狼", jiYueTongLiang: "机月同梁",
  lianZhenTianXiang: "廉贞天相格", wuQuQiSha: "武曲七杀", tianTongTianLiang: "天同天梁格", riYueTongGong: "日月同宫",
  riYueJiaMing: "日月夹命", juRiTongGong: "巨日同宫", shiZhongYinYu: "石中隐玉", mingZhuChuHai: "明珠出海", ziWeiRuMing: "紫微入命",
  fuBiJiaMing: "辅弼夹命", changQuJiaMing: "昌曲夹命", kuiYueJiaMing: "魁钺夹命", shuangLuChaoYuan: "双禄朝垣", sanQiJiaHui: "三奇加会",
  huaLuRuMing: "{star}化禄入命",
  huaJiRuMing: "{star}化忌入命", huaJiRuQian: "{star}化忌入迁", yangTuoJiaJi: "羊陀夹忌", huoLingJiaMing: "火铃夹命", kongJieJiaMing: "空劫夹命",
  lianShaYang: "廉杀羊", juHuoYang: "巨火羊", lingChangTuoWu: "铃昌陀武", maTouDaiJian: "马头带箭",
  luCunShouMing: "禄存守命", luCunShouShen: "禄存守身", tianMaRuMing: "天马入命", tianMaZaiQian: "天马在迁",
  huaLuRuCai: "化禄入财", huaQuanRuGuan: "化权入官", huaKeRuMing: "化科入命", huaKeRuShen: "化科入身",
  jiYueTongLiangSanXing: "机月同梁三星会", changQuZuoMing: "昌曲坐命", changQuTongHui: "昌曲同会",
  fuBiTongHui: "辅弼同会", kuiYueTongHui: "魁钺同会", keQuanShuangHui: "科权双会",
};

/** 主格局條件標籤的上游原字串（簡體，上游 patterns.ts 偵測器裡的 required／bonus／breaking）；{star} 代入上游星名 */
export const UPSTREAM_CONDITION: Readonly<Record<MainConditionId, string>> = {
  ziWeiRuMing: "紫微入命",
  zuoYouHuiSanFangSiZheng: "左辅右弼同会三方四正",
  zaiHuiChangHuoQu: "再会文昌或文曲",
  kuiYueGuiRenJiaZhao: "魁钺贵人加照",
  ziWeiHuaQuan: "紫微化权",
  kongJieShuangJiaHuiZhao: "地空地劫双夹会照（紫微忌空劫）",
  ziFuTongRuMing: "紫微天府同入命宫",
  ziFuTongGongBuZaiMing: "紫微天府同宫（不在命宫，会照减力）",
  zuoYouTongHui: "左辅右弼同会",
  zaiHuiChangQu: "再会昌曲",
  ziFuZuoKongJie: "紫府宫坐空劫（破紫府之贵气）",
  ziFuShuangSha: "紫府宫见双煞同坐",
  tianFuZuoMingSanFang: "天府坐命三方",
  tianXiangZuoMingSanFang: "天相坐命三方",
  liangXingBuTongGong: "两星不同宫",
  mingJianLu: "命宫见禄",
  zaiHuiZuoFu: "再会左辅",
  mingZuoShaXing: "命宫坐煞星",
  sanFangShaGuoDuo: "三方四正煞星过多",
  taiYangHuiSanFang: "太阳会命宫三方",
  tianLiangHuiSanFang: "天梁会命宫三方",
  wenChangHuiSanFang: "文昌会命宫三方",
  luCunHuiSanFang: "禄存会命宫三方",
  taiYangMiaoWang: "太阳庙旺",
  tianLiangMiaoWang: "天梁庙旺",
  zaiHuiHuaKe: "再会化科",
  taiYangLuoXian: "太阳落陷（阳梁失辉）",
  sanFangShaZhong: "三方煞重",
  tanLangTongGongHuoXing: "贪狼同宫火星",
  tanLangHuiZhaoHuoXing: "贪狼会照火星",
  tanLangTongGongLingXing: "贪狼同宫铃星",
  tanLangHuiZhaoLingXing: "贪狼会照铃星",
  tanLangHuiZhaoSanFang: "贪狼会照命宫三方",
  tanLangMiaoWang: "贪狼庙旺",
  tanLangHuaLuQuan: "贪狼化禄/化权",
  tanLangJianYangTuo: "贪狼宫又见羊陀（破横发之力）",
  tanLangYuKongJie: "贪狼遇空劫（财来财去）",
  wuTanTongGong: "武曲贪狼同宫（丑/未）",
  wuTanDuiGong: "武曲贪狼对宫拱照",
  huiZhaoMingSanFang: "会照命宫三方",
  zaiYuHuoLing: "再遇火星/铃星（火贪/铃贪叠加）",
  wuQuHuaLu: "武曲化禄",
  wuTanJianYangTuo: "武贪宫见羊陀",
  wuTanYuKongJie: "武贪宫遇空劫",
  shaPoLangQiRu: "七杀、破军、贪狼三星齐入命宫三方四正",
  sanFangLuQuan: "三方有化禄或化权（动得有力）",
  fuBiTongHuiGuiRen: "辅弼同会（变动中得贵人）",
  shaXingGuoZhong: "煞星过重（动而无成）",
  mingZuoKongJieXinKu: "命坐空劫（动得辛苦）",
  jiYueTongLiangQiRu: "天机、太阴、天同、天梁四星齐入命宫三方四正",
  shaXingGuoDuoJiYue: "煞星过多（机月同梁忌煞）",
  mingGongZuoSha: "命宫坐煞",
  lianXiangTongGong: "廉贞天相同宫",
  jianLuCunHuoLianLu: "见禄存或廉贞化禄",
  zuoFuHuiZhao: "左辅会照",
  lianXiangZuoQingYang: "廉相宫坐擎羊（廉杀羊倾向）",
  lianZhenHuaJi: "廉贞化忌",
  wuShaTongGong: "武曲七杀同宫",
  wuQuHuaQuan: "武曲化权",
  wuQuHuaJi: "武曲化忌（武曲化忌为财劫之兆）",
  wuShaShaDuo: "武杀宫煞星过多",
  tongLiangTongGong: "天同天梁同宫",
  wenChangHuiZhao: "文昌会照",
  tianTongHuaLu: "天同化禄",
  shaXingTongZuo: "煞星同坐",
  riYueTongRuChou: "太阳太阴同入丑宫",
  riYueTongRuWei: "太阳太阴同入未宫",
  weiGongRiYueTongHui: "未宫日月同辉（古书云未宫日月双美）",
  changQuHuiZhao: "昌曲会照",
  riYueGongShaTongZuo: "日月宫煞星同坐",
  riYueFenJuQianHou: "太阳太阴分居命宫前后两宫",
  taiYinMiaoWang: "太阴庙旺",
  riYueLuoXian: "日月落陷（夹命无光）",
  juRiTongRuYin: "巨门太阳同入寅宫",
  juRiTongRuShen: "巨门太阳同入申宫",
  yinGongTaiYangMiaoWang: "寅宫太阳庙旺，巨门得日光化解是非",
  juMenLuQuanKouCai: "巨门化禄/化权（口才生财）",
  juMenHuaJiGuanFei: "巨门化忌（口舌官非）",
  shenGongTaiYangPianXi: "申宫太阳偏西，巨门暗曜更显",
  juMenRuMingZi: "巨门入命于子宫",
  juMenRuMingWu: "巨门入命于午宫",
  juMenHuaLuQuan: "巨门化禄/化权",
  wenChangHuiZhaoDeMing: "文昌会照（石中隐玉得明）",
  juMenHuaJiYuCang: "巨门化忌（玉藏深泥）",
  mingZuoShaXingShort: "命坐煞星",
  mingZaiWeiKongGong: "命宫在未为空宫",
  duiGongChouRiYue: "对宫丑宫为太阳太阴同度",
  fuBiXiangZhu: "辅弼相助",
  shaXingHuiZhaoZhuGuang: "煞星会照（珠光黯淡）",
  ziWeiDuZuo: "紫微独坐命宫（无天府同坐）",
  changQuTongHuiShort: "文昌文曲同会",
  wuFuBi: "无辅弼（孤君无臣）",
  ziWeiYuKongJie: "紫微遇空劫（古书最忌）",
  fuBiFenJuQianHou: "左辅右弼分居命宫前后两宫",
  zaiHuiKuiYue: "再会魁钺",
  changQuFenJuQianHou: "文昌文曲分居命宫前后两宫",
  kuiYueFenJuQianHou: "天魁天钺分居命宫前后两宫",
  huaLuHuiZhao: "化禄会照三方四正",
  luCunHuiZhao: "禄存会照三方四正",
  mingZuoKongJieShuangLu: "命坐空劫（双禄遇空，财来财去）",
  sanQiQiHui: "化禄、化权、化科三吉化齐会命宫三方四正",
  huaLuZuoMing: "{star}化禄坐命宫",
  huaJiZuoMing: "{star}化忌坐命宫",
  huaJiZuoQian: "{star}化忌坐迁宫",
  huaJiZuoMingShort: "化忌坐命",
  yangTuoFenJuQianHou: "擎羊陀罗分居命宫前后两宫",
  huoLingFenJuQianHou: "火星铃星分居命宫前后两宫",
  kongJieFenJuQianHou: "地空地劫分居命宫前后两宫",
  lianShaYangHuiZhao: "廉贞、七杀、擎羊三星会照三方四正",
  juHuoYangHuiZhao: "巨门、火星、擎羊三星会照三方四正",
  lingChangTuoWuHuiZhao: "铃星、文昌、陀罗、武曲四星会照三方四正",
  qingYangWuGongZuoMing: "擎羊于午宫坐命",
  zaiHuiShaPo: "再会七杀或破军（武职大贵）",
  kuiYueJiaZhao: "魁钺加照",
  luCunRuMing: "禄存入命宫",
  luCunRuShen: "禄存入身宫",
  tianMaRuMing: "天马入命宫",
  tianMaRuQian: "天马入迁移宫",
  huaLuRuCai: "{star}化禄入财帛宫",
  huaQuanRuGuan: "{star}化权入官禄宫",
  huaKeRuMing: "{star}化科入命宫",
  huaKeRuShen: "{star}化科入身宫",
  jiYueQueTianJi: "三方四正会太阴、天同、天梁（机月同梁缺天机）",
  jiYueQueTaiYin: "三方四正会天机、天同、天梁（机月同梁缺太阴）",
  jiYueQueTianTong: "三方四正会天机、太阴、天梁（机月同梁缺天同）",
  jiYueQueTianLiang: "三方四正会天机、太阴、天同（机月同梁缺天梁）",
  changQuTongHuiSanFang: "文昌、文曲同会命宫三方四正",
  fuBiTongHuiSanFang: "左辅、右弼同会命宫三方四正",
  kuiYueTongHuiSanFang: "天魁、天钺同会命宫三方四正",
  keQuanTongHuiSanFang: "化科、化权同会命宫三方四正",
};

const PALACE_UPSTREAM = Object.fromEntries(PALACES.map((p) => [p.id, p.upstream])) as Readonly<Record<PalaceId, string>>;
/** 主格局的宮位 → 上游字串；身宮上游寫「身宫」 */
const upstreamPalace = (p: PatternPalaceRef): string => (p === "shen" ? "身宫" : PALACE_UPSTREAM[p]);
const withStar = (template: string, star: StarId | undefined): string => (star === undefined ? template : template.replace("{star}", STARS[star].upstream));
const upstreamConds = (cs: readonly MainCondition[] | undefined): string[] | undefined => cs?.map((x) => withStar(UPSTREAM_CONDITION[x.id], x.star));

/** 主格局一筆 → baseline/upstream.ts patternsView 的 main 形狀 */
function upstreamMain(e: MainPatternEntry): object {
  const palaces = e.palaces.map(upstreamPalace);
  if (e.kind === "main") {
    return { name: withStar(UPSTREAM_MAIN_NAME[e.id], e.star), level: e.level, palaces, required: upstreamConds(e.required), bonus: upstreamConds(e.bonus), breaking: upstreamConds(e.breaking) };
  }
  const { table, no } = e.quanshu;
  const name = QUANSHU_UPSTREAM_NAMES[table][no - 1];
  if (name === undefined) throw new Error(`候選：${table} 第 ${no} 條沒有上游格名`);
  return { name, level: e.level, palaces, quanshu: { table, no }, bonus: upstreamConds(e.bonus), breaking: upstreamConds(e.breaking) };
}

/** patterns 關卡（baseline/upstream.ts patternsView） */
function upstreamPatterns(input: PatternsInput): unknown {
  const chart = runNatal(input.birth, UPSTREAM_DEFAULT_LEAP);
  const hits = detectQuanshu(chart);
  return {
    main: detectMainPatterns(chart).map(upstreamMain),
    dinggui: hits.dinggui.map(upstreamGe("dinggui")),
    dingfu: hits.dingfu.map(upstreamGe("dingfu")),
    dingpin: hits.dingpin.map(upstreamGe("dingpin")),
    dingza: { all: detectDingZa(chart).map(upstreamZa), atAge: detectDingZa(chart, { age: input.age }).map(upstreamZa) },
  };
}

const candidate: BaselineCandidate = {
  patterns: upstreamPatterns,
  "lunar-input": (input: LunarInput) => {
    const { year, month, isLeapMonth, day } = input;
    const years = PROFILE.lunarInputYears;
    // 上游以 0 表示「不存在／不受理」；引擎回 null，只在這裡換成上游形狀
    return {
      dayCount: lunarMonthDayCount(year, month, isLeapMonth, years) ?? 0,
      leapMonth: leapMonthOfLunarYear(year, years) ?? 0,
      valid: isValidLunarDate(year, month, day, isLeapMonth, years),
      solar: lunarToSolar(year, month, day, isLeapMonth, years),
    };
  },
  horoscope: upstreamHoroscope,
  calendar: (input: CalendarInput) => upstreamLunarInfo(calendarInfo(input, input.hour, UPSTREAM_DEFAULT_LEAP)),
  natal: (input, asOf) => upstreamChart(input, UPSTREAM_DEFAULT_LEAP, asOf),
  "natal-wide": (input, asOf) => upstreamChart(input, UPSTREAM_DEFAULT_LEAP, asOf),
  "natal-leap": (input, asOf) => upstreamChart(input.birth, input.policy, asOf),
  "as-of": (input: AsOfInput) => {
    const c = runNatal(input.birth, UPSTREAM_DEFAULT_LEAP);
    return upstreamAgeView(c, natalAsOf(c, input.asOf));
  },
  "true-solar": (input: TrueSolarInput) => {
    const { year, month, day, clockHour, clockMinute, longitude, utcOffsetMinutes, lateZishi } = input;
    return resolveBirthClock({
      year, month, day, clockHour, clockMinute, lateZishi,
      ...(longitude !== null ? { longitude } : {}),
      ...(utcOffsetMinutes !== null ? { utcOffsetMinutes } : {}),
    });
  },
};

export default candidate;
