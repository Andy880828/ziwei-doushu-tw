// 民國紀年 → 公曆年。純函式。
// 依據：民國元年＝公曆 1912 年；公曆 1911 年記為「民國前 1 年」（民前 1 年），1910 年為民前 2 年，依此類推；
// 沒有民國 0 年。所以 民國 n 年 = 1911 + n（n ≥ 1），民前 n 年 = 1912 − n（n ≥ 1）。
// （中文維基百科〈民國紀年〉，2026-11-23 讀到：「以西元1912年中華民國建立為元年，與西元紀年相差1911年」
//  「西元1911年可記為民國前1年，簡稱民前1年，1910年為民前2年」）
//
// 這裡只換算，不判斷年份是否在排盤支援範圍內（那由曆法、台灣鐘點與農曆受理年份各自把關）。

/** 民國紀年：minguo＝民國 n 年，before-minguo＝民前 n 年；n 都從 1 起算 */
export interface MinguoYear {
  era: "minguo" | "before-minguo";
  year: number;
}

/** 民國紀年 → 公曆年；n 不是正整數（含民國 0 年）或紀元不認得時回傳 null。 */
export function minguoToGregorian(v: MinguoYear): number | null {
  if (!Number.isInteger(v.year) || v.year < 1) return null;
  if (v.era === "minguo") return 1911 + v.year;
  if (v.era === "before-minguo") return 1912 - v.year;
  return null;
}
