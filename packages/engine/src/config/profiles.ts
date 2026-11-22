// 具名設定組的內容：每個設定組一筆。全引擎「上游口徑與台灣口徑差在哪」只在這裡決定。
//
// 欄位只放 chartFromBirth（src/config/birth.ts）真的會讀、而且兩組的值不同的設定；
// 每個欄位在 test/config.test.ts 都有一條「兩組行為不同」的測試。
// 刻意沒放的：預設閏月口徑、預設晚子時規則——找不到台灣慣例與上游預設（split、next-day）不同的可查來源，
// 兩組只會相同，放進來就是假旋鈕；這兩項由使用者在輸入時選，不選就用 @ziwei/domain 的預設值。
import { DEFAULT_ORIGIN_MONTH_DAY_OVERFLOW, type ChartProfileId, type OriginMonthDayOverflow, type PalaceNamingId } from "@ziwei/domain";
import { UPSTREAM_LUNAR_INPUT_YEARS, type LunarInputYears } from "../calendar/index.ts";

export interface ChartProfileSettings {
  id: ChartProfileId;
  /** 宮名慣用語（@ziwei/domain PALACE_NAMES） */
  palaceNaming: PalaceNamingId;
  /** origin-month 下閏月三十而所閏的月只有 29 天時的處理（src/chart/basis.ts） */
  originMonthDayOverflow: OriginMonthDayOverflow;
  /** 農曆生日輸入受理的年份（src/calendar/lunar.ts） */
  lunarInputYears: LunarInputYears;
  /** 年份輸入是否接受民國年（上游只有公曆年） */
  acceptsMinguoYear: boolean;
}

/**
 * 台灣口徑的農曆受理年份上限 2100：曆法資料表與排盤支援到 2101-12-31（CALENDAR_RANGE），
 * 農曆 2100 年最後一天落在 2101 年初，仍在範圍內（test/config.test.ts 斷言）；台灣鐘點表也到 2100 年。
 */
const TAIWAN_LUNAR_INPUT_YEARS: LunarInputYears = { min: 1900, max: 2100 };

export const CHART_PROFILE_SETTINGS: Readonly<Record<ChartProfileId, Readonly<ChartProfileSettings>>> = {
  upstream: {
    id: "upstream",
    palaceNaming: "classic",
    // 上游口徑的值與各函式「不給參數時」的預設是同一個常數，兩者不會分岔
    originMonthDayOverflow: DEFAULT_ORIGIN_MONTH_DAY_OVERFLOW,
    lunarInputYears: UPSTREAM_LUNAR_INPUT_YEARS,
    acceptsMinguoYear: false,
  },
  taiwan: {
    id: "taiwan",
    palaceNaming: "taiwan",
    originMonthDayOverflow: "effective-day",
    lunarInputYears: TAIWAN_LUNAR_INPUT_YEARS,
    acceptsMinguoYear: true,
  },
};
