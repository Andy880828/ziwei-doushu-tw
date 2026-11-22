// 新引擎當候選：把引擎的結果轉成「上游形狀」，交給差分工具逐筆比對。
// 只實作已完成的層；還沒做的項目不出現在這裡，差分工具會把它們列為「未覆蓋」。
//
// 目前完成：曆法層（calendar）、整張本命盤（natal、natal-wide、natal-leap 與各分層視角）、
// 虛歲與目前大限（as-of）、真太陽時（true-solar）、時間層（horoscope）。
// 引擎的本命盤不含與「現在」有關的欄位；上游的 currentAge、currentDaXianIndex、isCurrentDaXian 由 natalAsOf 以差分工具給的 asOf 另算。
import { DEFAULT_LEAP_MONTH_POLICY, SIHUA, STARS, type LeapMonthPolicy, type StarId, branchIndex as branchIndexOfId, stemIndex as stemIndexOfId } from "@ziwei/domain";
import { branchIndexOf, calendarInfo, isValidLunarDate, leapMonthOfLunarYear, lunarMonthDayCount, lunarToSolar, stemIndexOf, type CalendarInfo, type FourPillars } from "../../src/calendar/index.ts";
import { brightnessUpstream, majorUpstreamName, natalAsOf, natalChart, sihuaUpstream, type NatalAsOf, type NatalChart, type SihuaMap } from "../../src/chart/index.ts";
import { horoscope, type StemLayer } from "../../src/horoscope/index.ts";
import { resolveBirthClock } from "../../src/time/index.ts";
import { detectQuanshu } from "../../src/patterns/index.ts";
import { detectDingZa, type DingZaHit } from "../../src/patterns/dingza.ts";
import type { DingZaNo, GeDef, QuanshuTableId } from "@ziwei/domain";
import type { AsOf, AsOfInput, BaselineCandidate, CalendarInput, HoroscopeInput, LunarInput, NatalInput, PatternsInput, TrueSolarInput } from "../suites.ts";

/** 上游的預設閏月口徑（lib/ziwei/school-config.ts DEFAULT_LEAP_MONTH） */
const UPSTREAM_DEFAULT_LEAP = DEFAULT_LEAP_MONTH_POLICY;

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
  natalChart({ year: birth.year, month: birth.month, day: birth.day, hourBranchIndex: birth.hour, gender: birth.gender, leapMonthPolicy: policy });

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
const QUANSHU_UPSTREAM_NAMES: Readonly<Record<QuanshuTableId, readonly string[]>> = {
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
const UPSTREAM_ZA_NAME: Readonly<Record<DingZaNo, string>> = { 1: "风云际会", 2: "锦上添花", 3: "禄衰马困", 4: "衣锦还乡", 5: "步数无依", 6: "水上驾星", 7: "吉凶相伴", 8: "枯木逢春" };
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

/** patterns 關卡（baseline/upstream.ts patternsView）。main 尚未實作（P1-12d），不放鍵。 */
function upstreamPatterns(input: PatternsInput): unknown {
  const chart = runNatal(input.birth, UPSTREAM_DEFAULT_LEAP);
  const hits = detectQuanshu(chart);
  return {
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
    // 上游以 0 表示「不存在／不受理」；引擎回 null，只在這裡換成上游形狀
    return {
      dayCount: lunarMonthDayCount(year, month, isLeapMonth) ?? 0,
      leapMonth: leapMonthOfLunarYear(year) ?? 0,
      valid: isValidLunarDate(year, month, day, isLeapMonth),
      solar: lunarToSolar(year, month, day, isLeapMonth),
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
