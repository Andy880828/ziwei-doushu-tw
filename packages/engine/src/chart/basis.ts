// 排盤依據：安星用的年干支、農曆月、農曆日、時辰支。全引擎只有這裡決定「閏月口徑下各星系取哪一天」，
// 骨架、主星、輔煞、雜曜、四化、大限、虛歲一律只吃這個物件，不各自判斷口徑。純函式。
//
// 規則出處：上游 lib/ziwei/algorithm.ts generateChart 與 iztro 2.6.1 astro/astro.js（bySolar、byLunar）、
// utils/index.js（fixLunarMonthIndex）、lunar-lite 0.2.8 convertor.js（lunar2solar）。
//
// 上游兩條路：
//   bySolar（預設 split 口徑，或出生日不在閏月）：iztro 直接拿公曆日排盤，fixLeap=true。
//     年 = 真實農曆年；月 = 閏月後半月（十六以後）算下個月，其餘是真實月；日 = 真實農曆日（不夾日）。
//   byLunar（非 split 口徑且出生日在閏月）：上游先把口徑換算成農曆日期（月份改了就把日夾到該月月底），
//     iztro 再把這個農曆日期轉回公曆日 S'，用 S' 以 fixLeap=false 排盤。
//     年 = S' 的農曆年；月 = 換算後的月（origin-month 保留閏月，fixLeap=false 時就是它所閏的月）；日 = 換算後（夾過）的日。
//
// 年份為什麼只有一個：上游另有幾項用 getLunarInfo 的真實農曆年（身主、陰陽男女、截空副截的對調、大耗），
// S' 的農曆年只有在「閏十二月改算到次年正月」時才會與真實年不同。曆法資料表 1899–2101 年沒有閏十二月
// （由 test/natal.test.ts 斷言），所以兩者在支援範圍內永遠相同，這裡只留一個年。
import { DEFAULT_ORIGIN_MONTH_DAY_OVERFLOW, ORIGIN_MONTH_DAY_OVERFLOWS, type OriginMonthDayOverflow, type Sexagenary } from "@ziwei/domain";
import { lunarMonthOf, lunarYearPillar, type CalendarInfo } from "../calendar/index.ts";

export interface ChartBasis {
  /** 排盤用的農曆年（虛歲由它起算） */
  lunarYear: number;
  /** 排盤用的年干支 */
  yearPillar: Sexagenary;
  /** 排盤用的農曆月 1–12（命宮身宮、月系星） */
  month: number;
  /** 排盤用的農曆日 1–30（紫微定位、日系星） */
  day: number;
  /** 時辰支 0–11 */
  hourBranchIndex: number;
  /** 上游走哪條路；只供除錯與文件，安星函式不得讀它（要分口徑就改這個檔） */
  route: "bySolar" | "byLunar";
}

/**
 * 上游在 origin-month 口徑下，閏月三十出生、而它所閏的那個月只有二十九天時會丟出例外：
 * lunar-lite 的 lunar2solar 先用「非閏月」建 Lunar.fromYmd(年, 月, 30)，lunar-typescript 檢查天數後丟
 * `Error("only 29 days in lunar year …")`，之後才改成閏月。這是上游的錯誤（不是刻意的輸入驗證），
 * 新引擎在「上游口徑」下照樣拒絕這些輸入，好讓差分逐筆相同；例外類別刻意維持 Error（name 為 "Error"）。
 * 是否放行由具名設定 originMonthDayOverflow 決定（設定組見 src/config/profiles.ts）；預設是上游口徑（丟錯）。
 */
export class UpstreamOriginMonthDayError extends Error {}

export interface ChartBasisOptions {
  /** origin-month 閏日溢位的處理；不給＝上游口徑（DEFAULT_ORIGIN_MONTH_DAY_OVERFLOW） */
  originMonthDayOverflow?: OriginMonthDayOverflow;
}

/** 由曆法資訊與時辰支決定排盤依據。 */
export function chartBasis(info: CalendarInfo, hourBranchIndex: number, options: ChartBasisOptions = {}): ChartBasis {
  const overflow = options.originMonthDayOverflow ?? DEFAULT_ORIGIN_MONTH_DAY_OVERFLOW;
  if (!ORIGIN_MONTH_DAY_OVERFLOWS.some((o) => o.id === overflow)) throw new RangeError(`不認得的閏日溢位處理：${String(overflow)}`);
  if (!Number.isInteger(hourBranchIndex) || hourBranchIndex < 0 || hourBranchIndex > 11) throw new RangeError(`時辰支必須是 0–11 的整數：${hourBranchIndex}`);
  const { lunar, policy } = info;
  if (policy === "split" || !lunar.raw.isLeap) {
    return { lunarYear: lunar.raw.year, yearPillar: lunarYearPillar(lunar.raw.year), month: lunar.month, day: lunar.raw.day, hourBranchIndex, route: "bySolar" };
  }
  // effective-day：不重現上游錯誤，日用套用口徑後的日（已依這個閏月本身的天數夾過），與其他 byLunar 情況一致
  if (lunar.isLeap && overflow === "upstream-error") {
    const base = lunarMonthOf(lunar.year, lunar.month, false);
    if (!base || lunar.day > base.dayCount) {
      throw new UpstreamOriginMonthDayError(`上游口徑不支援：origin-month 下閏${lunar.month}月${lunar.day}日，${lunar.year} 年${lunar.month}月只有 ${base?.dayCount ?? 0} 天`);
    }
  }
  return { lunarYear: lunar.year, yearPillar: lunarYearPillar(lunar.year), month: lunar.month, day: lunar.day, hourBranchIndex, route: "byLunar" };
}

