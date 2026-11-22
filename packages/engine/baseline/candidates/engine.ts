// 新引擎當候選：把引擎的結果轉成「上游形狀」，交給差分工具逐筆比對。
// 只實作已完成的層；還沒做的項目不出現在這裡，差分工具會把它們列為「未覆蓋」。
//
// 目前完成：曆法層（calendar）、整張本命盤（natal、natal-wide、natal-leap 與各分層視角）、
// 虛歲與目前大限（as-of）、真太陽時（true-solar）。
// 引擎的本命盤不含與「現在」有關的欄位；上游的 currentAge、currentDaXianIndex、isCurrentDaXian 由 natalAsOf 以差分工具給的 asOf 另算。
import { DEFAULT_LEAP_MONTH_POLICY, STARS, type LeapMonthPolicy, type StarId, branchIndex as branchIndexOfId, stemIndex as stemIndexOfId } from "@ziwei/domain";
import { branchIndexOf, calendarInfo, stemIndexOf, type CalendarInfo, type FourPillars } from "../../src/calendar/index.ts";
import { brightnessUpstream, majorUpstreamName, natalAsOf, natalChart, sihuaUpstream, type NatalAsOf, type NatalChart, type SihuaMap } from "../../src/chart/index.ts";
import { resolveBirthClock } from "../../src/time/index.ts";
import type { AsOf, AsOfInput, BaselineCandidate, CalendarInput, NatalInput, TrueSolarInput } from "../suites.ts";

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

const candidate: BaselineCandidate = {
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
