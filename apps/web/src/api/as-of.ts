// 「今天是哪一天」：時間層（虛歲、大限、流年）的 asOf。
//
// 專案規則是時間與時區換算一律在後端做、前端只呈現；後端也刻意不讀時鐘（引擎是純函式，「現在」是參數）。
// 但「今天」只有使用者的裝置知道，所以這是唯一由前端決定的時間值，取捨如下：
//   - 取瀏覽器本地的年月日，原樣組成 YYYY-MM-DD 送給後端。不做任何時區換算，不用 UTC 的年月日。
//   - 使用者在台灣時，本地日期就是台灣日期；人在國外時送的是當地日期，最多差一天，只影響農曆年交界那一天的流年。
//   - 裝置時鐘設錯，流年就跟著錯；這一點畫面上會回顯「以 YYYY 年 M 月 D 日計算」，讓使用者看得到。

/** 裝置本地日期 → asOf 字串（YYYY-MM-DD）。now 由呼叫端傳入，方便測試。 */
export function localDateAsOf(now: Date): string {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
