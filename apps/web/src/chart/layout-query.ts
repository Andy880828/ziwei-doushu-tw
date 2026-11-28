// 命盤頁「兩欄（盤＋解讀欄）vs 底部 sheet」的版面斷點：全 repo 的唯一決定點（P8 W2-2）。
//
// 規則：寬 > 60rem 一律兩欄；寬 > 48rem 且橫向且高 ≥ 37.5rem（600px）也兩欄；其餘（直向平板、手機、橫向手機）走 sheet。
// 為什麼不是單純的寬度：768 直向若兩欄，盤只剩約 350px、宮內字擠成一團，比 sheet 糟；
// 960×600、800×600 這類橫向平板與小筆電若走 sheet，盤被半高 sheet 蓋掉而裁。
//
// CSS 讀不到 TS 常數，所以樣式檔裡凡是「兩欄 vs sheet」的 @media 都逐字寫這串（TWO_COLUMN_MEDIA）：
// `@media ${TWO_COLUMN_MEDIA}` 是兩欄、`@media not ${TWO_COLUMN_MEDIA}` 是 sheet、
// `@media ${TWO_COLUMN_MEDIA} and (…)` 是兩欄再加條件。test/layout-breakpoint.test.ts 掃 src/styles/*.css 與原始碼：
// 任何含 60rem 的 @media 沒有逐字帶這串、或這個檔以外的 TS 又出現 60rem，就紅。

/** 兩欄條件（不含 @media）。改這裡就要同步改每個樣式檔裡的同一串，守門測試會逐檔指出哪裡沒改 */
export const TWO_COLUMN_MEDIA = '((width > 60rem) or ((width > 48rem) and (orientation: landscape) and (height >= 37.5rem)))';

/** sheet 版面（兩欄的反面）：ChartViewScreen 的 matchMedia 用 */
export const SHEET_QUERY = `not ${TWO_COLUMN_MEDIA}`;
