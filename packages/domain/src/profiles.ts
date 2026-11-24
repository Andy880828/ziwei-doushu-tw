// 具名設定組與它們用到的列舉：設定組（上游口徑／台灣口徑）、宮名慣用語、origin-month 閏日溢位的處理。
// 各設定組的實際內容住在引擎 src/config/profiles.ts；這裡只放列舉與顯示用的值。
import { PALACES, type PalaceId } from "./palaces.ts";

/**
 * 排盤設定組。
 * - upstream：上游口徑，輸出與上游引擎逐盤相同（重寫的驗收基準）
 * - taiwan：台灣口徑，只在具名設定上與上游不同，安星與四化規則不變
 * name 是畫面上給使用者看的名稱（P7-W9a 依 A0 審計改成使用者用語；開發文件仍稱上游口徑／台灣口徑）
 */
export const CHART_PROFILES = [
  { id: "upstream", name: "古籍原樣" },
  { id: "taiwan", name: "台灣慣用" },
] as const;
export type ChartProfileItem = (typeof CHART_PROFILES)[number];
export type ChartProfileId = ChartProfileItem["id"];

/**
 * 宮名慣用語。
 * - classic：PALACES 的 name（古籍與上游用的宮名：僕役、官祿）
 * - taiwan：台灣常見排盤網站的宮名。來源（2026-11-23 實際讀到）：
 *   科技紫微網〈[2] 紫微斗數宮位解說〉（2004.9.22，https://www.click108.com.tw/teaching/teach002.php）
 *   命盤圖與逐宮說明寫作「交友宮」「事業宮」，其餘十宮與古籍同名；
 *   同站文章「夫妻宮為空宮者，請對應對宮事業宮主星」（LINE TODAY 轉載，2018-10-17）。
 *   另參：大紀元〈紫微斗數(二)紫微十二宮〉（2009-06-21）「（奴僕宮）現在又稱此宮為『交友宮』」「官祿宮現在又稱作『事業宮』」。
 */
export const PALACE_NAMINGS = [
  { id: "classic", name: "古籍宮名" },
  { id: "taiwan", name: "台灣慣用宮名" },
] as const;
export type PalaceNamingItem = (typeof PALACE_NAMINGS)[number];
export type PalaceNamingId = PalaceNamingItem["id"];

const CLASSIC_PALACE_NAMES = Object.fromEntries(PALACES.map((p) => [p.id, p.name])) as Readonly<Record<PalaceId, string>>;

/** 各慣用語下的十二宮名（格式與 PALACES.name 相同：命宮帶「宮」字，其餘不帶）。台灣慣用語只改有來源的兩宮。 */
export const PALACE_NAMES: Readonly<Record<PalaceNamingId, Readonly<Record<PalaceId, string>>>> = {
  classic: CLASSIC_PALACE_NAMES,
  taiwan: { ...CLASSIC_PALACE_NAMES, puyi: "交友", guanlu: "事業" },
};

/**
 * origin-month（保留閏月）口徑下，閏月三十出生、而所閏的那個月只有二十九天時怎麼處理。
 * - upstream-error：重現上游的錯誤，拒絕排盤（上游 lunar-lite 先用非閏月建日期而丟錯；見引擎 chart/basis.ts）
 * - effective-day：照 byLunar 一貫的做法，用套用口徑後的農曆日排盤（resolveEffectiveLunarDate 已依目標月——
 *   也就是這個閏月本身——的天數夾過，所以閏月三十就是三十）
 */
export const ORIGIN_MONTH_DAY_OVERFLOWS = [
  { id: "upstream-error", name: "重現上游錯誤（不排盤）" },
  { id: "effective-day", name: "照閏月實際日數排盤" },
] as const;
export type OriginMonthDayOverflowItem = (typeof ORIGIN_MONTH_DAY_OVERFLOWS)[number];
export type OriginMonthDayOverflow = OriginMonthDayOverflowItem["id"];
/** 未指定時的處理＝上游口徑（讓既有呼叫端與差分行為不變） */
export const DEFAULT_ORIGIN_MONTH_DAY_OVERFLOW: OriginMonthDayOverflow = "upstream-error";
