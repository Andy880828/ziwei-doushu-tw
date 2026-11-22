// 台灣（Asia/Taipei）的 UTC 偏移轉換表。由 packages/engine/tools/gen-taiwan-dst.ts 產生，不要手改。
// 來源：Node 內建 ICU 的 IANA tzdata；產生時 process.versions.tz = 2026e、process.versions.icu = 78.3。
// 第二來源對照：IANA tzdb 2026f 的 asia 檔（Rule Taiwan、Zone Asia/Taipei，公有領域），逐筆轉錄在 test/taiwan-time.test.ts；
//   2026-11-23 對照結果：40 筆轉換全部一致。
//
// 欄位：at 是轉換瞬間的 UTC+8 標準鐘點（年、月、日、時、分）；before／after 是轉換前後的 UTC 偏移（分鐘）。
// 注意兩種不同性質的偏移：
//   - 1937-10-01 到 1945-09-21 的 +540 是日本中央標準時（tzdata 的 JST），不是日光節約時間；
//   - 1946 到 1979 的 +540 才是日光節約時間（tzdata 的 CDT）。1979 年 10 月 1 日之後全部是 +480。
// 範圍：1900-01-01 到 2100-12-31；1900 年初的偏移是 TAIWAN_BASE_OFFSET。
// ── 資料（以下由產生器輸出）──
export const TAIWAN_OFFSET_RANGE = { firstYear: 1900, lastYear: 2100 } as const;
export const TAIWAN_BASE_OFFSET = 480;
export interface TaiwanOffsetTransition {
  readonly at: readonly [number, number, number, number, number];
  readonly before: number;
  readonly after: number;
}
export const TAIWAN_OFFSET_TRANSITIONS: readonly TaiwanOffsetTransition[] = [
  { at: [1937, 10, 1, 0, 0], before: 480, after: 540 },
  { at: [1945, 9, 21, 0, 0], before: 540, after: 480 },
  { at: [1946, 5, 15, 0, 0], before: 480, after: 540 },
  { at: [1946, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1947, 4, 15, 0, 0], before: 480, after: 540 },
  { at: [1947, 10, 31, 23, 0], before: 540, after: 480 },
  { at: [1948, 5, 1, 0, 0], before: 480, after: 540 },
  { at: [1948, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1949, 5, 1, 0, 0], before: 480, after: 540 },
  { at: [1949, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1950, 5, 1, 0, 0], before: 480, after: 540 },
  { at: [1950, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1951, 5, 1, 0, 0], before: 480, after: 540 },
  { at: [1951, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1952, 3, 1, 0, 0], before: 480, after: 540 },
  { at: [1952, 10, 31, 23, 0], before: 540, after: 480 },
  { at: [1953, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1953, 10, 31, 23, 0], before: 540, after: 480 },
  { at: [1954, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1954, 10, 31, 23, 0], before: 540, after: 480 },
  { at: [1955, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1955, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1956, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1956, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1957, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1957, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1958, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1958, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1959, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1959, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1960, 6, 1, 0, 0], before: 480, after: 540 },
  { at: [1960, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1961, 6, 1, 0, 0], before: 480, after: 540 },
  { at: [1961, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1974, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1974, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1975, 4, 1, 0, 0], before: 480, after: 540 },
  { at: [1975, 9, 30, 23, 0], before: 540, after: 480 },
  { at: [1979, 7, 1, 0, 0], before: 480, after: 540 },
  { at: [1979, 9, 30, 23, 0], before: 540, after: 480 },
];
