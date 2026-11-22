// 新引擎當候選：把引擎的結果轉成「上游形狀」，交給差分工具逐筆比對。
// 只實作已完成的層；還沒做的項目不出現在這裡，差分工具會把它們列為「未覆蓋」。
//
// 目前完成：曆法層（calendar、natal@lunar）、骨架（natal@frame）、真太陽時（true-solar）。
// natal 只回傳已完成的欄位（lunarInfo 與骨架）：完整的 natal 關卡在 P1-8 組裝完之前一定是不一致，這是預期的。
import { DEFAULT_LEAP_MONTH_POLICY, branchIndex as branchIndexOfId, stemIndex as stemIndexOfId } from "@ziwei/domain";
import { branchIndexOf, calendarInfo, stemIndexOf, type CalendarInfo, type FourPillars } from "../../src/calendar/index.ts";
import { computeFrame, type ChartFrame } from "../../src/chart/index.ts";
import { resolveBirthClock } from "../../src/time/index.ts";
import type { BaselineCandidate, CalendarInput, NatalInput, TrueSolarInput } from "../suites.ts";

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

/** 上游 ZiweiChart 的骨架欄位（命宮身宮、五行局、命主身主、陰陽男女、十二宮的宮名與宮干） */
function upstreamFrame(f: ChartFrame): Record<string, unknown> {
  return {
    mingGongBranch: branchIndexOfId(f.mingBranch.id),
    shenGongBranch: branchIndexOfId(f.shenBranch.id),
    wuxingJu: f.wuxingJu.num,
    wuxingJuName: f.wuxingJu.upstream,
    mingZhu: f.mingZhu.upstream,
    shenZhu: f.shenZhu.upstream,
    yinYangGender: f.yinyangGender.upstream,
    palaces: f.palaces.map((p) => ({
      branch: branchIndexOfId(p.branch.id),
      stem: stemIndexOfId(p.stem.id),
      name: p.palace.upstream,
      isMingGong: p.isMing,
      isShenGong: p.isShen,
    })),
  };
}

const candidate: BaselineCandidate = {
  calendar: (input: CalendarInput) => upstreamLunarInfo(calendarInfo(input, input.hour, UPSTREAM_DEFAULT_LEAP)),
  natal: (input: NatalInput) => {
    const info = calendarInfo(input, input.hour, UPSTREAM_DEFAULT_LEAP);
    return { lunarInfo: upstreamLunarInfo(info), ...upstreamFrame(computeFrame(info, input.hour, input.gender)) };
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
