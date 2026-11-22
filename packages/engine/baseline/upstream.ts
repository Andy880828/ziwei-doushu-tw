// 把上游引擎包成「基準答案」。上游 clone 唯讀：這裡只 import，不改它任何檔案。
//
// 上游的 generateChart 不是純函式——它呼叫 iztro 的 horoscope() 而不帶日期，於是虛歲、
// 目前大限、各宮的 isCurrentDaXian 都跟著系統時鐘走（2026-11-22 實測：同一張盤把時鐘
// 從 2026 換到 2040，這三處會變，其餘不變）。所以載入上游之前要先把全域的 Date 凍住，
// 否則今天產生的基準明年就對不上。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PRIMARY_AS_OF, fmtYmd, YEAR_MAX, YEAR_MIN, type AsOf, type AsOfInput, type CalendarInput, type NatalInput, type NatalLeapInput, type BaselineCandidate, type TrueSolarInput } from "./suites.ts";

export const BASELINE_TZ = "Asia/Taipei";
const RealDate = Date;

/** 把「沒帶參數的 new Date()」與 Date.now() 固定在指定時間點；帶參數的建構不受影響。 */
export function freezeClock(epochMs: number): void {
  class FrozenDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(epochMs);
      else super(...(args as [number]));
    }
    static override now(): number {
      return epochMs;
    }
  }
  globalThis.Date = FrozenDate as DateConstructor;
}

export function pinTimezone(): void {
  process.env.TZ = BASELINE_TZ;
  const offset = new RealDate(2026, 0, 1).getTimezoneOffset();
  if (offset !== -480) throw new Error(`時區沒有固定在 ${BASELINE_TZ}（getTimezoneOffset=${offset}），基準會跟著機器的時區變`);
}

export function resolveUpstreamDir(): string {
  const dir = process.env.UPSTREAM_DIR ?? join(import.meta.dirname, "../../../../ziwei-doushu");
  if (!existsSync(join(dir, "lib/ziwei/algorithm.ts"))) throw new Error(`找不到上游引擎：${dir}（可用環境變數 UPSTREAM_DIR 指定上游 clone 的位置）`);
  return dir;
}

export interface UpstreamIdentity {
  commit: string;
  /** lib/ziwei 這棵樹的 git 雜湊：引擎程式碼沒變，這個值就不變 */
  libZiweiTree: string;
  iztro: string;
  lunarJavascript: string;
}

/** 記下基準是用哪一版上游、哪一版相依套件算出來的；引擎目錄有未提交的改動就拒絕。 */
export function identifyUpstream(dir: string): UpstreamIdentity {
  const git = (...args: string[]): string => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  const dirty = git("status", "--porcelain", "--", "lib/ziwei");
  if (dirty.length > 0) throw new Error(`上游的 lib/ziwei 有未提交的改動，不能當基準：\n${dirty}`);
  const version = (pkg: string): string => (JSON.parse(readFileSync(join(dir, "node_modules", pkg, "package.json"), "utf8")) as { version: string }).version;
  return { commit: git("rev-parse", "HEAD"), libZiweiTree: git("rev-parse", "HEAD:lib/ziwei"), iztro: version("iztro"), lunarJavascript: version("lunar-javascript") };
}

interface UpstreamChart {
  currentAge: number;
  currentDaXianIndex: number;
  palaces: { branch: number; isCurrentDaXian?: boolean }[];
}
interface UpstreamModules {
  algorithm: {
    generateChart(birth: NatalInput, opts?: { leapMonth?: string }): UpstreamChart;
    resolveEffectiveLunarDate(year: number, month: number, day: number, policy: string): { rawLunarMonth: number };
    getLunarInfo(year: number, month: number, day: number, hour: number, policy: string): unknown;
  };
  chartEntry: { resolveTrueSolarBirthInfo(birth: object, clock: object, opts: object): { year: number; month: number; day: number; hour: number } };
  trueSolar: { calculateTrueSolarTime(input: object): unknown };
}

async function importUpstream(dir: string): Promise<UpstreamModules> {
  const load = async (file: string): Promise<unknown> => import(pathToFileURL(join(dir, "lib/ziwei", file)).href);
  return { algorithm: await load("algorithm.ts"), chartEntry: await load("chart-entry.ts"), trueSolar: await load("true-solar-time.ts") } as UpstreamModules;
}

/** 受「現在」影響的三個值。as-of 分片只比這個。 */
export function ageView(chart: UpstreamChart): { currentAge: number; currentDaXianIndex: number; currentPalaceBranches: number[] } {
  return { currentAge: chart.currentAge, currentDaXianIndex: chart.currentDaXianIndex, currentPalaceBranches: chart.palaces.filter((p) => p.isCurrentDaXian).map((p) => p.branch) };
}

/** 上游以「候選引擎」的同一個介面呈現，差分工具兩邊用同一段程式跑。 */
export async function loadUpstreamAsCandidate(dir: string): Promise<Required<BaselineCandidate>> {
  pinTimezone();
  freezeClock(PRIMARY_AS_OF.epochMs);
  const up = await importUpstream(dir);
  const withClock = <T>(asOf: AsOf, fn: () => T): T => {
    freezeClock(asOf.epochMs);
    try {
      return fn();
    } finally {
      freezeClock(PRIMARY_AS_OF.epochMs);
    }
  };
  return {
    calendar: (input: CalendarInput) => up.algorithm.getLunarInfo(input.year, input.month, input.day, input.hour, "split"),
    natal: (input: NatalInput, asOf: AsOf) => withClock(asOf, () => up.algorithm.generateChart(input)),
    "natal-wide": (input: NatalInput, asOf: AsOf) => withClock(asOf, () => up.algorithm.generateChart(input)),
    "natal-leap": (input: NatalLeapInput, asOf: AsOf) => withClock(asOf, () => up.algorithm.generateChart(input.birth, { leapMonth: input.policy })),
    "as-of": (input: AsOfInput) => withClock(input.asOf, () => ageView(up.algorithm.generateChart(input.birth))),
    "true-solar": (input: TrueSolarInput) => {
      const { year, month, day, clockHour, clockMinute, longitude, utcOffsetMinutes, lateZishi } = input;
      const lon = longitude ?? undefined;
      const offset = utcOffsetMinutes ?? undefined;
      const resolved = up.chartEntry.resolveTrueSolarBirthInfo(
        { year, month, day, hour: 0, gender: "male", ...(lon !== undefined ? { longitude: lon } : {}) },
        { year, month, day, clockHour, clockMinute, ...(offset !== undefined ? { utcOffsetMinutes: offset } : {}) },
        { lateZishi },
      );
      const solar = up.trueSolar.calculateTrueSolarTime({ year, month, day, clockHour, clockMinute, longitude: lon, utcOffsetMinutes: offset });
      return { resolved: { year: resolved.year, month: resolved.month, day: resolved.day, hour: resolved.hour }, solar };
    },
  };
}

/** 1950–2026 之間落在農曆閏月的公曆日期區間。只有上游的曆法算得出來，結果寫進 manifest。 */
export async function findLeapMonthRanges(dir: string): Promise<[string, string][]> {
  pinTimezone();
  const up = await importUpstream(dir);
  const ranges: [string, string][] = [];
  let open: string | null = null;
  let prev = "";
  for (let t = RealDate.UTC(YEAR_MIN, 0, 1); t <= RealDate.UTC(YEAR_MAX, 11, 31); t += 86_400_000) {
    const d = new RealDate(t);
    const ymd = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
    const isLeap = up.algorithm.resolveEffectiveLunarDate(ymd.year, ymd.month, ymd.day, "split").rawLunarMonth < 0;
    if (isLeap && open === null) open = fmtYmd(ymd);
    if (!isLeap && open !== null) {
      ranges.push([open, prev]);
      open = null;
    }
    prev = fmtYmd(ymd);
  }
  if (open !== null) ranges.push([open, prev]);
  return ranges;
}
