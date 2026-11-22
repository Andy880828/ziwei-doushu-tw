// 台灣出生時間：歷史偏移（日本時間、日光節約時間）、空隙與重複的鐘點、與真太陽時的組合。
// 上游沒有台灣的日光節約時間，所以這裡不走差分，走邊界案例。
//
// 依據（兩個來源）：
//   A. src/time/taiwan-dst.generated.ts：由 tools/gen-taiwan-dst.ts 從 Node 內建 ICU 的 tzdata 2026e 掃出。
//   B. IANA tzdb 2026f 的 asia 檔（https://data.iana.org/time-zones/tzdb/asia，2026-11-23 讀取，公有領域），
//      下方 TZDB_ASIA_TAIWAN 是 Rule Taiwan 與 Zone Asia/Taipei 的逐字轉錄（tab 換成空白）。
//   第一組測試把 B 解析成轉換時刻，逐筆對照 A；其餘案例的註解寫出它依據 B 的哪一行。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TAIWAN_CITIES } from "@ziwei/domain";
import { describe, expect, it } from "vitest";
import { TAIWAN_OFFSET_TRANSITIONS } from "../src/time/taiwan-dst.generated.ts";
import { resolveBirthClock, resolveTaiwanBirthClock, taiwanClockToStandard, type CivilMinute } from "../src/time/index.ts";

const TZDB_ASIA_TAIWAN = `
Rule Taiwan 1946 only - May 15 0:00 1:00 D
Rule Taiwan 1946 only - Oct 1 0:00 0 S
Rule Taiwan 1947 only - Apr 15 0:00 1:00 D
Rule Taiwan 1947 only - Nov 1 0:00 0 S
Rule Taiwan 1948 1951 - May 1 0:00 1:00 D
Rule Taiwan 1948 1951 - Oct 1 0:00 0 S
Rule Taiwan 1952 only - Mar 1 0:00 1:00 D
Rule Taiwan 1952 1954 - Nov 1 0:00 0 S
Rule Taiwan 1953 1959 - Apr 1 0:00 1:00 D
Rule Taiwan 1955 1961 - Oct 1 0:00 0 S
Rule Taiwan 1960 1961 - Jun 1 0:00 1:00 D
Rule Taiwan 1974 1975 - Apr 1 0:00 1:00 D
Rule Taiwan 1974 1975 - Oct 1 0:00 0 S
Rule Taiwan 1979 only - Jul 1 0:00 1:00 D
Rule Taiwan 1979 only - Oct 1 0:00 0 S
Zone Asia/Taipei 8:06:00 - LMT 1896 Jan 1
                 8:00 - CST 1937 Oct 1
                 9:00 - JST 1945 Sep 21 1:00
                 8:00 Taiwan C%sT
`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
type At = [number, number, number, number, number];

/** 把轉錄的 tzdb 文字換成轉換時刻（UTC+8 標準鐘點）。規則的 AT 欄是轉換前的當地鐘點（沒有 s／u 後綴）。 */
function transitionsFromTzdb(): { at: At; before: number; after: number }[] {
  const out: { at: At; before: number; after: number }[] = [];
  const shift = (y: number, m: number, d: number, wallMinute: number, offsetBefore: number): At => {
    // 轉換前的當地鐘點 − (轉換前偏移 − 480) = UTC+8 標準鐘點；跨日用 JS 的日期進位只在測試裡做
    const t = new Date(Date.UTC(y, m - 1, d, 0, wallMinute - (offsetBefore - 480)));
    return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes()];
  };
  for (const line of TZDB_ASIA_TAIWAN.trim().split("\n")) {
    const f = line.trim().split(/\s+/);
    if (f[0] !== "Rule") continue;
    const from = Number(f[2]);
    const to = f[3] === "only" ? from : Number(f[3]);
    const month = MONTHS.indexOf(f[5]!) + 1;
    const [h, mi] = f[7]!.split(":").map(Number) as [number, number];
    const save = f[8] === "0" ? 0 : 60;
    for (let y = from; y <= to; y++) {
      const before = save === 0 ? 540 : 480;
      out.push({ at: shift(y, month, Number(f[6]), h * 60 + mi, before), before, after: 480 + save });
    }
  }
  // Zone 的兩個切換：1937 Oct 1（以 CST 的當地鐘點）起 JST；1945 Sep 21 1:00（以 JST 的當地鐘點）起回到 8:00
  out.push({ at: shift(1937, 10, 1, 0, 480), before: 480, after: 540 });
  out.push({ at: shift(1945, 9, 21, 60, 540), before: 540, after: 480 });
  return out.sort((a, b) => a.at.join(",").localeCompare(b.at.join(","), "en", { numeric: true }));
}

const cm = (year: number, month: number, day: number, hour: number, minute: number): CivilMinute => ({ year, month, day, hour, minute });
/** 測試用的分鐘加減（測試可以用 Date；引擎不行） */
function addMinutes(c: CivilMinute, delta: number): CivilMinute {
  const t = new Date(Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute + delta));
  return cm(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes());
}
const atToCivil = (at: readonly number[]): CivilMinute => cm(at[0]!, at[1]!, at[2]!, at[3]!, at[4]!);

describe("轉換表與 tzdb 原始檔對照", () => {
  it("產生的 40 筆轉換與 tzdb 2026f 的 Rule Taiwan／Zone Asia/Taipei 逐筆相同", () => {
    const fromTzdb = transitionsFromTzdb();
    expect(fromTzdb.length).toBe(40); // 空跑防護：轉錄解析得出東西
    expect(TAIWAN_OFFSET_TRANSITIONS.map((t) => ({ at: [...t.at], before: t.before, after: t.after }))).toEqual(fromTzdb);
  });
  it("執行期程式不用 Intl、Date（引擎純函式）", () => {
    for (const f of ["taiwan.ts", "taiwan-dst.generated.ts"]) {
      const src = readFileSync(join(import.meta.dirname, "../src/time", f), "utf8").replace(/^\s*\/\/.*$/gm, "");
      expect(src, f).not.toMatch(/\bIntl\b|\bDate\b/);
    }
  });
});

describe("每一段轉換的邊界", () => {
  // 依據：上方 TZDB_ASIA_TAIWAN 每一行 Rule 與 Zone（期望值由第二來源推得，不讀產生的表，
  // 所以表的某一年錯了，紅的是標著那一年的案例）。偏移變大（撥快）→ 空隙；偏移變小（撥慢）→ 重複。
  for (const t of transitionsFromTzdb()) {
    const T = atToCivil(t.at); // UTC+8 標準鐘點的轉換瞬間
    const label = `${t.at.slice(0, 3).join("-")} ${t.before}→${t.after}`;
    if (t.after > t.before) {
      it(`${label}：撥快前一分鐘正常、撥快那一小時不存在、之後正常`, () => {
        // 轉換前的當地鐘點 = T + (before − 480)
        const start = addMinutes(T, t.before - 480);
        expect(taiwanClockToStandard(addMinutes(start, -1))).toEqual({ kind: "resolved", standard: addMinutes(T, -1), offsetMinutes: t.before });
        for (const d of [0, 59]) {
          const r = taiwanClockToStandard(addMinutes(start, d));
          expect(r).toMatchObject({ kind: "needs-input-fix", reason: "nonexistent-time", gap: { from: start, to: addMinutes(start, 60), before: t.before, after: t.after } });
        }
        expect(taiwanClockToStandard(addMinutes(start, 60))).toEqual({ kind: "resolved", standard: T, offsetMinutes: t.after });
      });
    } else {
      it(`${label}：撥慢前正常、重複的那一小時要選、之後正常`, () => {
        // 重複的當地鐘點區間 = [T + (after − 480), T + (before − 480))
        const start = addMinutes(T, t.after - 480);
        expect(taiwanClockToStandard(addMinutes(start, -1))).toEqual({ kind: "resolved", standard: addMinutes(T, -61), offsetMinutes: t.before });
        for (const d of [0, 59]) {
          expect(taiwanClockToStandard(addMinutes(start, d))).toEqual({
            kind: "needs-overlap-choice",
            earlier: { standard: addMinutes(T, d - 60), offsetMinutes: t.before },
            later: { standard: addMinutes(T, d), offsetMinutes: t.after },
          });
        }
        expect(taiwanClockToStandard(addMinutes(start, 60))).toEqual({ kind: "resolved", standard: addMinutes(T, 60), offsetMinutes: t.after });
      });
    }
  }
});

describe("具名案例", () => {
  it("1937-10-01 00:30 不存在（Zone：8:00 CST 到 1937 Oct 1，之後 9:00 JST）；1937-1945 的日本時間扣回 UTC+8", () => {
    expect(taiwanClockToStandard(cm(1937, 10, 1, 0, 30))).toMatchObject({ kind: "needs-input-fix", reason: "nonexistent-time" });
    expect(taiwanClockToStandard(cm(1941, 12, 8, 3, 0))).toEqual({ kind: "resolved", standard: cm(1941, 12, 8, 2, 0), offsetMinutes: 540 });
  });
  it("1945-09-21 00:30 重複（Zone：9:00 JST 到 1945 Sep 21 1:00）", () => {
    expect(taiwanClockToStandard(cm(1945, 9, 21, 0, 30))).toMatchObject({ kind: "needs-overlap-choice", earlier: { standard: cm(1945, 9, 20, 23, 30) }, later: { standard: cm(1945, 9, 21, 0, 30) } });
  });
  it("1946-09-30 23:30 重複，而且跨午夜（Rule Taiwan 1946 only - Oct 1 0:00 0 S：當地 10-01 00:00 撥回 09-30 23:00）", () => {
    expect(taiwanClockToStandard(cm(1946, 9, 30, 23, 30))).toEqual({
      kind: "needs-overlap-choice",
      earlier: { standard: cm(1946, 9, 30, 22, 30), offsetMinutes: 540 },
      later: { standard: cm(1946, 9, 30, 23, 30), offsetMinutes: 480 },
    });
    // 當地 10-01 00:00 只出現一次（撥慢之後）
    expect(taiwanClockToStandard(cm(1946, 10, 1, 0, 0))).toEqual({ kind: "resolved", standard: cm(1946, 10, 1, 0, 0), offsetMinutes: 480 });
  });
  it("1979 年有日光節約（Rule Taiwan 1979 only - Jul 1 / Oct 1）；1979-10-01 之後到 2100 年全部 +480", () => {
    expect(taiwanClockToStandard(cm(1979, 7, 1, 0, 30))).toMatchObject({ kind: "needs-input-fix", reason: "nonexistent-time" });
    expect(taiwanClockToStandard(cm(1979, 8, 1, 12, 0))).toMatchObject({ kind: "resolved", offsetMinutes: 540 });
    expect(TAIWAN_OFFSET_TRANSITIONS.filter((t) => t.at[0] >= 1980)).toEqual([]);
    for (let y = 1980; y <= 2100; y++) {
      for (const [m, d] of [[1, 1], [4, 1], [5, 1], [7, 1], [9, 30], [10, 1]] as const) {
        expect(taiwanClockToStandard(cm(y, m, d, 0, 30)), `${y}-${m}-${d}`).toEqual({ kind: "resolved", standard: cm(y, m, d, 0, 30), offsetMinutes: 480 });
      }
    }
  });
  it("輸入要改：年份超出 1900–2100、日期不存在、鐘點不合法", () => {
    expect(taiwanClockToStandard(cm(1899, 12, 31, 12, 0))).toEqual({ kind: "needs-input-fix", reason: "out-of-range" });
    expect(taiwanClockToStandard(cm(2101, 1, 1, 0, 0))).toEqual({ kind: "needs-input-fix", reason: "out-of-range" });
    expect(taiwanClockToStandard(cm(2023, 2, 29, 12, 0))).toEqual({ kind: "needs-input-fix", reason: "invalid-date" });
    expect(taiwanClockToStandard(cm(2023, 2, 28, 24, 0))).toEqual({ kind: "needs-input-fix", reason: "invalid-time" });
    expect(taiwanClockToStandard(cm(2023, 2, 28, 12, 60))).toEqual({ kind: "needs-input-fix", reason: "invalid-time" });
  });
});

describe("resolveTaiwanBirthClock：台灣鐘點＋城市 → 排盤日與時辰", () => {
  const taipeiLon = TAIWAN_CITIES.find((c) => c.id === "taipei")!.longitude;
  it("沒有日光節約的日子：等同以 UTC+8 與城市經度直接呼叫 resolveBirthClock", () => {
    for (const city of TAIWAN_CITIES) {
      const r = resolveTaiwanBirthClock({ year: 1990, month: 3, day: 15, hour: 23, minute: 10, cityId: city.id });
      const direct = resolveBirthClock({ year: 1990, month: 3, day: 15, clockHour: 23, clockMinute: 10, longitude: city.longitude, utcOffsetMinutes: 480 });
      expect(r).toEqual({ kind: "resolved", ...direct, reading: { standard: cm(1990, 3, 15, 23, 10), offsetMinutes: 480 }, longitude: city.longitude });
    }
  });
  it("重複的鐘點沒給 overlap：回「要選」，不丟例外也不猜", () => {
    const r = resolveTaiwanBirthClock({ year: 1946, month: 9, day: 30, hour: 23, minute: 30, cityId: "taipei" });
    expect(r.kind).toBe("needs-overlap-choice");
  });
  it("1946-09-30 23:30 臺北，跨午夜與晚子時的交互：先＝亥時當天；後＝晚子時，next-day 進到 10-01、current-day 留在 09-30", () => {
    // 先（日光節約）：標準鐘點 22:30，真太陽時約 22:46 → 亥（11）
    const earlier = resolveTaiwanBirthClock({ year: 1946, month: 9, day: 30, hour: 23, minute: 30, cityId: "taipei", overlap: "earlier" });
    expect(earlier).toMatchObject({ kind: "resolved", overlap: "earlier", resolved: { year: 1946, month: 9, day: 30, hour: 11 } });
    // 後（標準時間）：標準鐘點 23:30，真太陽時約 23:46 → 晚子時
    const later = resolveTaiwanBirthClock({ year: 1946, month: 9, day: 30, hour: 23, minute: 30, cityId: "taipei", overlap: "later" });
    expect(later).toMatchObject({ kind: "resolved", overlap: "later", resolved: { year: 1946, month: 10, day: 1, hour: 0 } });
    const laterCur = resolveTaiwanBirthClock({ year: 1946, month: 9, day: 30, hour: 23, minute: 30, cityId: "taipei", overlap: "later", lateZishi: "current-day" });
    expect(laterCur).toMatchObject({ kind: "resolved", resolved: { year: 1946, month: 9, day: 30, hour: 0 } });
  });
  it("日光節約期間的鐘點先扣一小時再做真太陽時（1979-08-01 12:30 臺北 → 標準 11:30 → 真太陽時約 11:30 → 午時）", () => {
    const r = resolveTaiwanBirthClock({ year: 1979, month: 8, day: 1, hour: 12, minute: 30, cityId: "taipei" });
    expect(r).toMatchObject({ kind: "resolved", reading: { standard: cm(1979, 8, 1, 11, 30), offsetMinutes: 540 }, resolved: { day: 1, hour: 6 }, longitude: taipeiLon });
    if (r.kind === "resolved") expect(r.solar.longitudeCorrectionMinutes).toBeCloseTo((taipeiLon - 120) * 4, 9);
  });
  it("撥快的空隙跨午夜：1946-05-15 00:30 不存在；當地 05-14 23:59 的真太陽時已過午夜，next-day 下排盤日是 05-15 子時", () => {
    expect(resolveTaiwanBirthClock({ year: 1946, month: 5, day: 15, hour: 0, minute: 30, cityId: "taipei" })).toMatchObject({ kind: "needs-input-fix", reason: "nonexistent-time" });
    expect(resolveTaiwanBirthClock({ year: 1946, month: 5, day: 14, hour: 23, minute: 59, cityId: "taipei" })).toMatchObject({ kind: "resolved", resolved: { year: 1946, month: 5, day: 15, hour: 0 } });
  });
  it("不在表裡的時候 overlap 不起作用；未知城市回「輸入要改」", () => {
    const a = resolveTaiwanBirthClock({ year: 2000, month: 1, day: 1, hour: 12, minute: 0, cityId: "kinmen", overlap: "earlier" });
    expect(a.kind).toBe("resolved");
    expect("overlap" in a).toBe(false);
    expect(resolveTaiwanBirthClock({ year: 2000, month: 1, day: 1, hour: 12, minute: 0, cityId: "atlantis" })).toEqual({ kind: "needs-input-fix", reason: "unknown-city" });
  });
});
