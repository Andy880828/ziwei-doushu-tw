// 新引擎當候選：把引擎的結果轉成「上游形狀」，交給差分工具逐筆比對。
// 只實作已完成的層；還沒做的項目不出現在這裡，差分工具會把它們列為「未覆蓋」。
//
// 目前完成：曆法層（calendar、natal@lunar）、骨架（natal@frame）、主星（natal@majors）、輔煞星（natal@aux）、其餘雜曜（natal@misc）、
// 亮度（natal@brightness）、生年四化（natal@sihua）、大限（natal@decadal）、真太陽時（true-solar）。
// natal 只回傳已完成的欄位（lunarInfo 與骨架）：完整的 natal 關卡在 P1-8 組裝完之前一定是不一致，這是預期的。
import { DEFAULT_LEAP_MONTH_POLICY, STARS, type StarId, branchIndex as branchIndexOfId, stemIndex as stemIndexOfId } from "@ziwei/domain";
import { branchIndexOf, calendarInfo, stemIndexOf, type CalendarInfo, type FourPillars } from "../../src/calendar/index.ts";
import { brightnessUpstream, computeDecadal, computeFrame, natalSihua, sihuaUpstream, majorUpstreamName, placeAuxFromCalendar, placeMajors, placeMiscFromCalendar, type AuxPlacement, type ChartFrame, type MiscPlacement, type SihuaMap } from "../../src/chart/index.ts";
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

/** 一顆星在上游的輸出形狀：名稱、分類（取自 domain）、亮度（按最終落宮的地支查）、生年四化。 */
function upstreamStar(id: StarId, branchIdx: number, sihua: SihuaMap): Record<string, unknown> {
  return { name: STARS[id].upstream, type: STARS[id].category, ...brightnessUpstream(id, branchIdx), ...sihuaUpstream(sihua, id) };
}

/**
 * 上游 ZiweiChart 的骨架欄位（命宮身宮、五行局、命主身主、陰陽男女、十二宮的宮名與宮干）
 * 加上主星（紫微位置、各宮主星、空宮與借對宮）。
 * 紫微定位用「真實農曆日」raw.day：預設的 split 口徑上游走 bySolar，iztro 直接取公曆日的農曆日，
 * 不受閏月口徑夾日影響。其他口徑（byLunar）在 P1-8 處理。
 */
function upstreamFrame(f: ChartFrame, lunarDay: number, aux: AuxPlacement, misc: MiscPlacement, sihua: SihuaMap): Record<string, unknown> {
  const m = placeMajors(f, lunarDay);
  const dec = computeDecadal(f);
  return {
    daXians: dec.sequence.map((d) => ({ startAge: d.startAge, endAge: d.endAge, palaceBranch: branchIndexOfId(f.palaces[d.order]!.branch.id), palaceName: f.palaces[d.order]!.palace.upstream })),
    ziweiPos: branchIndexOfId(f.palaces[m.ziweiOrder]!.branch.id),
    mingGongBranch: branchIndexOfId(f.mingBranch.id),
    shenGongBranch: branchIndexOfId(f.shenBranch.id),
    wuxingJu: f.wuxingJu.num,
    wuxingJuName: f.wuxingJu.upstream,
    mingZhu: f.mingZhu.upstream,
    shenZhu: f.shenZhu.upstream,
    yinYangGender: f.yinyangGender.upstream,
    palaces: f.palaces.map((p, order) => {
      const mp = m.palaces[order]!;
      const from = mp.borrowedFromOrder === undefined ? undefined : f.palaces[mp.borrowedFromOrder]!;
      return {
        branch: branchIndexOfId(p.branch.id),
        stem: stemIndexOfId(p.stem.id),
        name: p.palace.upstream,
        isMingGong: p.isMing,
        isShenGong: p.isShen,
        stars: [...mp.majors, ...aux.palaces[order]!, ...misc.palaces[order]!.early, ...misc.palaces[order]!.late].map((id) => upstreamStar(id, branchIndexOfId(p.branch.id), sihua)),
        daXianAge: [dec.byOrder[order]!.startAge, dec.byOrder[order]!.endAge],
        isEmpty: mp.isEmpty,
        ...(from && mp.borrowedFromOrder !== undefined
          ? {
              borrowedFromBranch: branchIndexOfId(from.branch.id),
              borrowedFromName: from.palace.upstream,
              borrowedStars: m.palaces[mp.borrowedFromOrder]!.majors.map(majorUpstreamName),
            }
          : {}),
      };
    }),
  };
}

const candidate: BaselineCandidate = {
  calendar: (input: CalendarInput) => upstreamLunarInfo(calendarInfo(input, input.hour, UPSTREAM_DEFAULT_LEAP)),
  natal: (input: NatalInput) => {
    const info = calendarInfo(input, input.hour, UPSTREAM_DEFAULT_LEAP);
    const frame = computeFrame(info, input.hour, input.gender);
    const aux = placeAuxFromCalendar(info, input.hour);
    return { lunarInfo: upstreamLunarInfo(info), ...upstreamFrame(frame, info.lunar.raw.day, aux, placeMiscFromCalendar(info, input.hour, frame, aux), natalSihua(stemIndexOf(info.lunarYearPillar))) };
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
