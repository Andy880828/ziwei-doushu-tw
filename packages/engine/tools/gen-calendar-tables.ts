// 曆法資料表產生器（開發期工具，不是引擎的一部分）。
//
//   pnpm --filter @ziwei/engine gen:calendar           重新產生 src/calendar/tables.generated.ts
//   pnpm --filter @ziwei/engine gen:calendar --check   不寫檔：檢查現有資料表，並把引擎的曆法函式逐日、逐時辰對照 lunar-javascript
//
// 來源是上游 clone 裡的 lunar-javascript（MIT）。用路徑直接載入，不是本 repo 的相依——
// AGENTS.md 規定 iztro 與 lunar-javascript 不可出現在本 repo 的任何 package.json。
// 執行期引擎只查這裡產生的表，不做天文計算。
//
// 輸出穩定：內容只取決於 lunar-javascript 的版本，不含時間戳；換行一律 \n（git 的 autocrlf 會在 Windows 上轉換，
// 所以「逐位元組相同」要比的是產生器寫出的檔案，或 git diff 是否為空）。
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { resolveUpstreamDir } from "../baseline/upstream.ts";
import { daysFromCivil } from "../src/calendar/solar.ts";

const EXPECTED_VERSION = "1.7.7";
/** 表的範圍：農曆年與節所屬的公曆年都是 1899–2101，讓 1900–2100 的每一天都有完整的前後文 */
const FIRST_YEAR = 1899;
const LAST_YEAR = 2101;
const OUT_PATH = join(import.meta.dirname, "../src/calendar/tables.generated.ts");
/** 節的秒數以這一天 00:00:00（北京時間，不帶時區的民用時刻）為零點 */
const JIE_EPOCH: readonly [number, number, number] = [1899, 1, 1];
const JIE_WIDTH = 7; // 36^7 ≈ 7.8e10 秒，遠大於 203 年
const LUNAR_YEAR_WIDTH = 5; // 4 bit 閏月 + 13 bit 大小月 = 17 bit → 5 位十六進位

// ── lunar-javascript 的最小型別（它沒有 .d.ts）──
interface LjSolar {
  getYear(): number;
  getMonth(): number;
  getDay(): number;
  toYmd(): string;
  toYmdHms(): string;
  getLunar(): LjLunar;
}
interface LjLunar {
  getYear(): number;
  getMonth(): number;
  getDay(): number;
  getYearGan(): string;
  getYearZhi(): string;
  getDayGan(): string;
  getDayZhi(): string;
  getEightChar(): { getYear(): string; getMonth(): string };
}
interface LjLunarMonth {
  getYear(): number;
  getMonth(): number;
  getDayCount(): number;
  getFirstJulianDay(): number;
}
interface LjLunarYear {
  getMonthsInYear(): LjLunarMonth[];
  getJieQiJulianDays(): number[];
}
interface Lj {
  Solar: { fromYmd(y: number, m: number, d: number): LjSolar; fromYmdHms(y: number, m: number, d: number, h: number, mi: number, s: number): LjSolar; fromJulianDay(jd: number): LjSolar };
  LunarYear: { fromYear(y: number): LjLunarYear };
  LunarMonth: { fromYm(y: number, m: number): LjLunarMonth | null };
}

function loadLunarJavascript(): { lj: Lj; version: string } {
  const dir = resolveUpstreamDir();
  const require = createRequire(join(dir, "package.json"));
  const pkgPath = require.resolve("lunar-javascript/package.json");
  const version = (JSON.parse(readFileSync(pkgPath, "utf8")) as { version: string }).version;
  if (version !== EXPECTED_VERSION) throw new Error(`上游的 lunar-javascript 是 ${version}，產生器是對 ${EXPECTED_VERSION} 寫的；先確認差異再改 EXPECTED_VERSION`);
  return { lj: require("lunar-javascript") as Lj, version };
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`產生器斷言失敗：${msg}`);
}

/** "YYYY-MM-DD HH:MM:SS"（北京時間）→ 相對 JIE_EPOCH 的秒數 */
function secondsOf(ymdHms: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(ymdHms);
  assert(m, `看不懂的時刻字串 ${ymdHms}`);
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  return (daysFromCivil(y, mo, d) - daysFromCivil(...JIE_EPOCH)) * 86_400 + h * 3600 + mi * 60 + s;
}

/** JD 轉 epoch 日數（1970-01-01 = 0）。lunar-javascript 的月首 JD 是當天 00:00 起算的整數＋0.5 以內的值，取 floor(jd + 0.5) 即 JDN */
const JDN_1970 = 2_440_588;
const daysOfJulianDay = (jd: number): number => Math.floor(jd + 0.5) - JDN_1970;

// JIE_QI_IN_USE 的順序：0 前一年大雪、1 冬至、2 小寒、3 大寒、4 立春 … 24 大雪、25 冬至、26 次年小寒、28 次年立春、30 次年驚蟄
const JIE_INDICES = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24] as const;

interface Tables {
  lunarCodes: string[];
  firstNewYear: string;
  jieCodes: string[];
}

function build(lj: Lj): Tables {
  // ── 農曆月表 ──
  const lunarCodes: string[] = [];
  let expectedStart: number | null = null;
  let firstNewYear = "";
  for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
    const months = lj.LunarYear.fromYear(y).getMonthsInYear();
    assert(months.length === 12 || months.length === 13, `${y} 年有 ${months.length} 個月`);
    let leap = 0;
    let bits = 0;
    let expectMonth = 1;
    let day = daysOfJulianDay(months[0]!.getFirstJulianDay());
    if (expectedStart !== null) assert(day === expectedStart, `${y} 年正月初一與上一年的月表不銜接`);
    else firstNewYear = lj.Solar.fromJulianDay(months[0]!.getFirstJulianDay()).toYmd();
    months.forEach((m, i) => {
      assert(m.getYear() === y, `${y} 年的月份屬於 ${m.getYear()} 年`);
      const dc = m.getDayCount();
      assert(dc === 29 || dc === 30, `${y} 年 ${m.getMonth()} 月有 ${dc} 天`);
      assert(daysOfJulianDay(m.getFirstJulianDay()) === day, `${y} 年 ${m.getMonth()} 月的月首不連續`);
      if (m.getMonth() < 0) {
        assert(leap === 0 && -m.getMonth() === expectMonth - 1, `${y} 年的閏月位置不對`);
        leap = -m.getMonth();
      } else {
        assert(m.getMonth() === expectMonth, `${y} 年的月份順序不對（預期 ${expectMonth}，拿到 ${m.getMonth()}）`);
        expectMonth++;
      }
      // LunarMonth.fromYm 是上游 resolveEffectiveLunarDate 夾日數用的介面，要跟月表一致
      assert(lj.LunarMonth.fromYm(y, m.getMonth())?.getDayCount() === dc, `${y} 年 ${m.getMonth()} 月：fromYm 與月表的天數不同`);
      if (dc === 30) bits |= 1 << i;
      day += dc;
    });
    assert(expectMonth === 13 && (leap === 0) === (months.length === 12), `${y} 年的月數與閏月不一致`);
    expectedStart = day;
    lunarCodes.push((leap * 2 ** 13 + bits).toString(16).padStart(LUNAR_YEAR_WIDTH, "0"));
  }

  // ── 十二節的交節時刻 ──
  // lunar-javascript 對每個公曆年各算一份節氣表（含前一年大雪與次年小寒、立春、驚蟄），
  // 上游的月柱只用到「該公曆年的那一份」。這裡斷言相鄰年份重疊的節完全相同，才能把它們合成一條全域的時間線。
  const ymdHmsOf = (y: number, idx: number): string => lj.Solar.fromJulianDay(lj.LunarYear.fromYear(y).getJieQiJulianDays()[idx]!).toYmdHms();
  const jieCodes: string[] = [];
  for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
    assert(ymdHmsOf(y, 0) === ymdHmsOf(y - 1, 24), `${y} 年表裡的前一年大雪與 ${y - 1} 年表不同`);
    for (const [next, own] of [[26, 2], [28, 4], [30, 6]] as const) assert(ymdHmsOf(y, next) === ymdHmsOf(y + 1, own), `${y} 年表裡的次年節（索引 ${next}）與 ${y + 1} 年表不同`);
    let line = "";
    let prev = -Infinity;
    for (const idx of JIE_INDICES) {
      const s = ymdHmsOf(y, idx);
      assert(s.startsWith(`${y}-`), `${y} 年的節（索引 ${idx}）落在別的年份：${s}`);
      const sec = secondsOf(s);
      assert(sec > prev, `${y} 年的節沒有遞增`);
      prev = sec;
      const code = sec.toString(36);
      assert(code.length <= JIE_WIDTH, "節的秒數超出編碼寬度");
      line += code.padStart(JIE_WIDTH, "0");
    }
    jieCodes.push(line);
  }
  return { lunarCodes, firstNewYear, jieCodes };
}

function render(t: Tables, version: string): string {
  const lunarLines: string[] = [];
  for (let i = 0; i < t.lunarCodes.length; i += 10) lunarLines.push(`  "${t.lunarCodes.slice(i, i + 10).join("")}", // ${FIRST_YEAR + i}–${Math.min(FIRST_YEAR + i + 9, LAST_YEAR)}`);
  const jieLines = t.jieCodes.map((c, i) => `  "${c}", // ${FIRST_YEAR + i}`);
  return [
    "// 曆法資料表。由 packages/engine/tools/gen-calendar-tables.ts 產生，不要手改。",
    `// 來源：lunar-javascript ${version}（MIT，© 6tail；授權全文見 packages/engine/LICENSES/lunar-javascript.LICENSE），`,
    "// 從上游 clone 的 node_modules 載入後匯出；重跑產生器必須得到逐位元組相同的檔案。",
    "//",
    "// LUNAR_YEAR_CODES：農曆年 LUNAR_FIRST_YEAR 起每年 5 位十六進位，值 = 閏月 × 2^13 + 大小月位元。",
    "//   大小月位元的第 i 位是「該年依時間順序第 i 個月」（閏月排在它所閏的那個月之後）是否 30 天。",
    "//   各年正月初一依序銜接：下一年的正月初一 = 本年正月初一 + 本年總天數。",
    "// JIE_CODES：公曆年 JIE_FIRST_YEAR 起每年 12 個「節」（小寒、立春、驚蟄、清明、立夏、芒種、小暑、立秋、白露、寒露、立冬、大雪）的交節時刻，",
    "//   每個 7 位 36 進位，值 = 相對 JIE_EPOCH 00:00:00 的秒數；時刻是北京時間（UTC+8）的民用時刻，不含時區資訊。",
    "",
    `export const LUNAR_FIRST_YEAR = ${FIRST_YEAR};`,
    `export const LUNAR_LAST_YEAR = ${LAST_YEAR};`,
    `/** LUNAR_FIRST_YEAR 正月初一的公曆日期 */`,
    `export const LUNAR_FIRST_NEW_YEAR: readonly [number, number, number] = [${t.firstNewYear.split("-").map(Number).join(", ")}];`,
    `export const LUNAR_YEAR_WIDTH = ${LUNAR_YEAR_WIDTH};`,
    "export const LUNAR_YEAR_CODES: string = [",
    ...lunarLines,
    '].join("");',
    "",
    `export const JIE_FIRST_YEAR = ${FIRST_YEAR};`,
    `export const JIE_LAST_YEAR = ${LAST_YEAR};`,
    `export const JIE_EPOCH: readonly [number, number, number] = [${JIE_EPOCH.join(", ")}];`,
    `export const JIE_WIDTH = ${JIE_WIDTH};`,
    "export const JIE_CODES: string = [",
    ...jieLines,
    '].join("");',
    "",
  ].join("\n");
}

// ── --check：把引擎的曆法函式逐日、逐時辰對照 lunar-javascript（含 1899、2101 這兩個基準沒覆蓋的頭尾年）──
async function check(lj: Lj): Promise<void> {
  const cal = await import("../src/calendar/index.ts");
  const stems = "甲乙丙丁戊己庚辛壬癸";
  const branches = "子丑寅卯辰巳午未申酉戌亥";
  const [y0, m0, d0] = cal.CALENDAR_RANGE.first;
  const [y1, m1, d1] = cal.CALENDAR_RANGE.last;
  let days = 0;
  let mismatches = 0;
  const report = (what: string, got: unknown, want: unknown): void => {
    if (mismatches++ < 20) console.error(`不一致：${what}：引擎 ${JSON.stringify(got)}，lunar-javascript ${JSON.stringify(want)}`);
  };
  for (let n = daysFromCivil(y0, m0, d0); n <= daysFromCivil(y1, m1, d1); n++) {
    const ymd = cal.civilFromDays(n);
    const { year, month, day } = ymd;
    const ref = lj.Solar.fromYmd(year, month, day).getLunar();
    const got = cal.solarToLunar(ymd);
    const want = { year: ref.getYear(), month: Math.abs(ref.getMonth()), day: ref.getDay(), isLeap: ref.getMonth() < 0 };
    if (got.year !== want.year || got.month !== want.month || got.day !== want.day || got.isLeap !== want.isLeap) report(`${year}-${month}-${day} 農曆`, got, want);
    const yp = cal.lunarYearPillar(got.year);
    if (stems[cal.stemIndexOf(yp)] !== ref.getYearGan() || branches[cal.branchIndexOf(yp)] !== ref.getYearZhi()) report(`${year}-${month}-${day} 農曆年干支`, yp.name, ref.getYearGan() + ref.getYearZhi());
    const dp = cal.dayPillar(ymd);
    if (dp.name !== ref.getDayGan() + ref.getDayZhi()) report(`${year}-${month}-${day} 日柱`, dp.name, ref.getDayGan() + ref.getDayZhi());
    for (let h = 0; h < 24; h += 2) {
      const ec = lj.Solar.fromYmdHms(year, month, day, h, 0, 0).getLunar().getEightChar();
      const t = { ...ymd, hour: h, minute: 0, second: 0 };
      const ypj = cal.yearPillarByLichun(t).name;
      const mpj = cal.monthPillarByJie(t).name;
      if (ypj !== ec.getYear() || mpj !== ec.getMonth()) report(`${year}-${month}-${day} ${h}:00 節氣年月柱`, [ypj, mpj], [ec.getYear(), ec.getMonth()]);
    }
    days++;
  }
  // 交節時刻本身：前一秒屬上一個月、當秒起屬下一個月（lunar-javascript 以字串比較 time >= 交節時刻）
  for (const t of cal.jieMoments()) {
    for (const delta of [-1, 0]) {
      const sec = t.hour * 3600 + t.minute * 60 + t.second + delta;
      const at = sec < 0 ? { ...cal.civilFromDays(daysFromCivil(t.year, t.month, t.day) - 1), hour: 23, minute: 59, second: 59 } : { year: t.year, month: t.month, day: t.day, hour: Math.floor(sec / 3600), minute: Math.floor(sec / 60) % 60, second: sec % 60 };
      if (daysFromCivil(at.year, at.month, at.day) < daysFromCivil(y0, m0, d0)) continue;
      const ec = lj.Solar.fromYmdHms(at.year, at.month, at.day, at.hour, at.minute, at.second).getLunar().getEightChar();
      const got = [cal.yearPillarByLichun(at).name, cal.monthPillarByJie(at).name];
      if (got[0] !== ec.getYear() || got[1] !== ec.getMonth()) report(`交節時刻 ${JSON.stringify(at)}`, got, [ec.getYear(), ec.getMonth()]);
    }
  }
  if (days === 0) throw new Error("--check 沒有比對到任何一天，檢查範圍設定");
  console.log(`--check：比對 ${days} 天（${cal.CALENDAR_RANGE.first.join("-")} – ${cal.CALENDAR_RANGE.last.join("-")}）× 12 時辰，加上每個交節時刻的前一秒與當秒；不一致 ${mismatches} 筆`);
  if (mismatches > 0) process.exitCode = 1;
}

const { values } = parseArgs({ options: { check: { type: "boolean", default: false } } });
const { lj, version } = loadLunarJavascript();
const text = render(build(lj), version);
if (values.check) {
  const current = readFileSync(OUT_PATH, "utf8").replace(/\r\n/g, "\n");
  if (current !== text) {
    console.error(`${OUT_PATH} 與產生器的輸出不同：重跑 gen:calendar`);
    process.exitCode = 1;
  } else console.log(`資料表與產生器的輸出相同（${Buffer.byteLength(text)} bytes）`);
  await check(lj);
} else {
  writeFileSync(OUT_PATH, text);
  console.log(`已寫入 ${OUT_PATH}（${Buffer.byteLength(text)} bytes）`);
}
