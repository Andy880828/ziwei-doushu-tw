// 台灣 UTC 偏移轉換表產生器（開發期工具，不是引擎的一部分）。
//
//   pnpm --filter @ziwei/engine gen:taiwan-dst           重新產生 src/time/taiwan-dst.generated.ts
//   pnpm --filter @ziwei/engine gen:taiwan-dst --check   不寫檔：重算後與現有檔案比對，資料不一致就失敗
//
// 來源是 Node 內建 ICU 的 IANA tzdata（時區 Asia/Taipei）。這裡用 Intl 與 Date 掃描是開發期的事；
// 執行期引擎只查產生的表，不用 Intl、不用 Date（AGENTS.md「引擎」：純函式、不讀本機時區）。
//
// 第二來源：IANA tzdb 原始檔 asia 的 Rule Taiwan 與 Zone Asia/Taipei，人工轉錄在 test/taiwan-time.test.ts，
// 由測試逐筆對照本表。
//
// 輸出穩定：內容只取決於 tzdata 的 Asia/Taipei 歷史，換行一律 \n。檔頭記 tz 與 ICU 版本；
// --check 只比資料段，版本不同時印出提醒但不算失敗（tzdata 更新通常不動台灣的歷史）。
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const ZONE = "Asia/Taipei";
/** 掃描範圍：UTC+8 標準鐘點 1900-01-01 00:00 到 2101-01-01 00:00 */
const FIRST_YEAR = 1900;
const LAST_YEAR = 2100;
const STANDARD_OFFSET = 480;
const OUT_PATH = join(import.meta.dirname, "../src/time/taiwan-dst.generated.ts");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DATA_MARKER = "// ── 資料（以下由產生器輸出）──";

const fmt = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, timeZoneName: "longOffset" });

/** 某個 UTC 瞬間在台灣的 UTC 偏移（分鐘，東正） */
function offsetAt(utcMs: number): number {
  const name = fmt.formatToParts(new Date(utcMs)).find((p) => p.type === "timeZoneName")?.value;
  if (name === undefined) throw new Error(`Intl 沒有回傳時區名稱：${new Date(utcMs).toISOString()}`);
  if (name === "GMT") return 0;
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
  if (!m) throw new Error(`看不懂的偏移字串 ${name}`);
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

interface Transition {
  /** 轉換瞬間，以 UTC+8 標準鐘點表示 */
  at: [number, number, number, number, number];
  before: number;
  after: number;
}

function scan(): Transition[] {
  const start = Date.UTC(FIRST_YEAR, 0, 1) - STANDARD_OFFSET * MINUTE;
  const end = Date.UTC(LAST_YEAR + 1, 0, 1) - STANDARD_OFFSET * MINUTE;
  const out: Transition[] = [];
  let prev = offsetAt(start);
  if (prev !== STANDARD_OFFSET) throw new Error(`${FIRST_YEAR} 年初的偏移是 ${prev}，表的格式假設它是 ${STANDARD_OFFSET}`);
  let hours = 0;
  for (let t = start + HOUR; t <= end; t += HOUR, hours++) {
    const cur = offsetAt(t);
    if (cur === prev) continue;
    // 二分到分鐘：lo 仍是舊偏移、hi 已是新偏移
    let lo = t - HOUR;
    let hi = t;
    while (hi - lo > MINUTE) {
      const mid = lo + Math.floor((hi - lo) / (2 * MINUTE)) * MINUTE;
      if (offsetAt(mid) === prev) lo = mid;
      else hi = mid;
    }
    const s = new Date(hi + STANDARD_OFFSET * MINUTE);
    out.push({ at: [s.getUTCFullYear(), s.getUTCMonth() + 1, s.getUTCDate(), s.getUTCHours(), s.getUTCMinutes()], before: prev, after: cur });
    prev = cur;
  }
  // 空跑防護：掃描範圍要真的走過 201 年，而且 Asia/Taipei 至少要有 1937 的日本時間轉換
  if (hours < 201 * 365 * 24) throw new Error(`只掃了 ${hours} 小時，範圍設定有誤`);
  if (out.length === 0) throw new Error("一筆轉換都沒掃到：ICU 可能沒有完整的 tzdata（small-icu？）");
  if (prev !== STANDARD_OFFSET) throw new Error(`${LAST_YEAR} 年底的偏移是 ${prev}，不是 ${STANDARD_OFFSET}`);
  return out;
}

function render(list: Transition[]): { header: string; data: string } {
  const header = [
    "// 台灣（Asia/Taipei）的 UTC 偏移轉換表。由 packages/engine/tools/gen-taiwan-dst.ts 產生，不要手改。",
    `// 來源：Node 內建 ICU 的 IANA tzdata；產生時 process.versions.tz = ${process.versions.tz}、process.versions.icu = ${process.versions.icu}。`,
    "// 第二來源對照：IANA tzdb 2026f 的 asia 檔（Rule Taiwan、Zone Asia/Taipei，公有領域），逐筆轉錄在 test/taiwan-time.test.ts；",
    "//   2026-11-23 對照結果：40 筆轉換全部一致。",
    "//",
    "// 欄位：at 是轉換瞬間的 UTC+8 標準鐘點（年、月、日、時、分）；before／after 是轉換前後的 UTC 偏移（分鐘）。",
    "// 注意兩種不同性質的偏移：",
    "//   - 1937-10-01 到 1945-09-21 的 +540 是日本中央標準時（tzdata 的 JST），不是日光節約時間；",
    "//   - 1946 到 1979 的 +540 才是日光節約時間（tzdata 的 CDT）。1979 年 10 月 1 日之後全部是 +480。",
    `// 範圍：${FIRST_YEAR}-01-01 到 ${LAST_YEAR}-12-31；${FIRST_YEAR} 年初的偏移是 TAIWAN_BASE_OFFSET。`,
    "",
  ].join("\n");
  const rows = list.map((t) => `  { at: [${t.at.join(", ")}], before: ${t.before}, after: ${t.after} },`);
  const data = [
    DATA_MARKER,
    `export const TAIWAN_OFFSET_RANGE = { firstYear: ${FIRST_YEAR}, lastYear: ${LAST_YEAR} } as const;`,
    `export const TAIWAN_BASE_OFFSET = ${STANDARD_OFFSET};`,
    "export interface TaiwanOffsetTransition {",
    "  readonly at: readonly [number, number, number, number, number];",
    "  readonly before: number;",
    "  readonly after: number;",
    "}",
    "export const TAIWAN_OFFSET_TRANSITIONS: readonly TaiwanOffsetTransition[] = [",
    ...rows,
    "];",
    "",
  ].join("\n");
  return { header, data };
}

const { values } = parseArgs({ options: { check: { type: "boolean", default: false } } });
const { header, data } = render(scan());
if (values.check) {
  const existing = readFileSync(OUT_PATH, "utf8").replace(/\r\n/g, "\n");
  const idx = existing.indexOf(DATA_MARKER);
  if (idx < 0) {
    console.error(`--check：${OUT_PATH} 找不到資料段標記，檔案被改壞了`);
    process.exitCode = 1;
  } else {
    if (existing.slice(0, idx) !== header) console.warn(`--check 提醒：檔頭不同（多半是 tz／ICU 版本變了；現在是 tz ${process.versions.tz}、ICU ${process.versions.icu}）`);
    const a = existing.slice(idx).split("\n");
    const b = data.split("\n");
    const diffs: string[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) diffs.push(`  第 ${i + 1} 行\n    現有：${a[i] ?? "（無）"}\n    重算：${b[i] ?? "（無）"}`);
    const count = (data.match(/^ {2}\{ at:/gm) ?? []).length;
    console.log(`--check：重算 ${count} 筆轉換（tz ${process.versions.tz}），資料段不一致 ${diffs.length} 行`);
    if (diffs.length > 0) {
      console.error(diffs.join("\n"));
      process.exitCode = 1;
    }
  }
} else {
  writeFileSync(OUT_PATH, header + data);
  console.log(`已寫入 ${OUT_PATH}`);
}
