// 把 tables.generated.ts 的編碼字串解成查詢用的結構。只在模組載入時解一次；之後全是查表。
import { JIE_CODES, JIE_EPOCH, JIE_FIRST_YEAR, JIE_LAST_YEAR, JIE_WIDTH, LUNAR_FIRST_NEW_YEAR, LUNAR_FIRST_YEAR, LUNAR_LAST_YEAR, LUNAR_YEAR_CODES, LUNAR_YEAR_WIDTH } from "./tables.generated.ts";
import { daysFromCivil } from "./solar.ts";

export interface LunarMonthEntry {
  /** 1–12；閏月是它所閏的那個月的月數 */
  month: number;
  isLeap: boolean;
  dayCount: 29 | 30;
  /** 初一的日數（1970-01-01 = 0） */
  firstDay: number;
}
export interface LunarYearEntry {
  year: number;
  /** 正月初一的日數 */
  firstDay: number;
  /** 0 表示這年沒有閏月 */
  leapMonth: number;
  /** 依時間順序，閏月排在它所閏的那個月之後 */
  months: readonly LunarMonthEntry[];
}

function decodeLunarYears(): LunarYearEntry[] {
  const count = LUNAR_LAST_YEAR - LUNAR_FIRST_YEAR + 1;
  if (LUNAR_YEAR_CODES.length !== count * LUNAR_YEAR_WIDTH) throw new Error("曆法資料表：農曆月表長度不對");
  const years: LunarYearEntry[] = [];
  let day = daysFromCivil(...LUNAR_FIRST_NEW_YEAR);
  for (let i = 0; i < count; i++) {
    const code = Number.parseInt(LUNAR_YEAR_CODES.slice(i * LUNAR_YEAR_WIDTH, (i + 1) * LUNAR_YEAR_WIDTH), 16);
    const leapMonth = Math.floor(code / 2 ** 13);
    const firstDay = day;
    const months: LunarMonthEntry[] = [];
    let bit = 0;
    for (let m = 1; m <= 12; m++) {
      for (const isLeap of m === leapMonth ? [false, true] : [false]) {
        const dayCount = (code >> bit) & 1 ? 30 : 29;
        months.push({ month: m, isLeap, dayCount, firstDay: day });
        day += dayCount;
        bit++;
      }
    }
    years.push({ year: LUNAR_FIRST_YEAR + i, firstDay, leapMonth, months });
  }
  return years;
}

export const LUNAR_YEARS: readonly LunarYearEntry[] = decodeLunarYears();
/** 表內最後一個農曆月的下一天（不含） */
export const LUNAR_END_DAY: number = ((): number => {
  const last = LUNAR_YEARS[LUNAR_YEARS.length - 1]!.months.at(-1)!;
  return last.firstDay + last.dayCount;
})();

/** 交節時刻的秒數基準：JIE_EPOCH 00:00:00 */
export const JIE_EPOCH_DAY: number = daysFromCivil(...JIE_EPOCH);
export const JIE_PER_YEAR = 12;

function decodeJie(): Float64Array {
  const count = (JIE_LAST_YEAR - JIE_FIRST_YEAR + 1) * JIE_PER_YEAR;
  if (JIE_CODES.length !== count * JIE_WIDTH) throw new Error("曆法資料表：交節時刻長度不對");
  const out = new Float64Array(count);
  for (let i = 0; i < count; i++) out[i] = Number.parseInt(JIE_CODES.slice(i * JIE_WIDTH, (i + 1) * JIE_WIDTH), 36);
  return out;
}

/**
 * 十二節的交節時刻，依時間遞增，從 JIE_FIRST_YEAR 的小寒開始。
 * 第 k 個（k 從 0 起）是公曆年 JIE_FIRST_YEAR + floor(k / 12) 的第 k % 12 個節（0 小寒、1 立春 … 11 大雪）。
 * 值是相對 JIE_EPOCH_DAY 00:00:00 的秒數（北京時間）。
 */
export const JIE_SECONDS: Float64Array = decodeJie();
export { JIE_FIRST_YEAR, JIE_LAST_YEAR, LUNAR_FIRST_YEAR, LUNAR_LAST_YEAR };
