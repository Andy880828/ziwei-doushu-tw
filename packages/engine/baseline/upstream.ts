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
import { LUNAR_TABLE_MAX, LUNAR_TABLE_MIN, PRIMARY_AS_OF, fmtYmd, YEAR_MAX, YEAR_MIN, type AsOf, type AsOfInput, type CalendarInput, type HoroscopeInput, type NatalInput, type NatalLeapInput, type BaselineCandidate, type TrueSolarInput } from "./suites.ts";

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
  daXians: { palaceBranch: number }[];
  currentAge: number;
  currentDaXianIndex: number;
  palaces: { branch: number; isCurrentDaXian?: boolean }[];
}
interface UpstreamModules {
  algorithm: {
    generateChart(birth: NatalInput, opts?: { leapMonth?: string }): UpstreamChart;
    resolveEffectiveLunarDate(year: number, month: number, day: number, policy: string): { lunarYear: number; rawLunarMonth: number; rawLunarDay: number };
    getLunarInfo(year: number, month: number, day: number, hour: number, policy: string): unknown;
  };
  chartEntry: { resolveTrueSolarBirthInfo(birth: object, clock: object, opts: object): { year: number; month: number; day: number; hour: number } };
  trueSolar: { calculateTrueSolarTime(input: object): unknown };
  sihua: {
    getDaXianSiHua(chart: UpstreamChart, dxIndex: number, year?: number): StemLayer | null;
    getLiuNianSiHua(year: number): StemLayer;
    getYearStemIndex(year: number): number;
    getYearBranchIndex(year: number): number;
    getLiuYueSiHua(yearStem: number, month: number, options: { isLeapMonth?: boolean; liuriDay?: number; nextYearStem?: number }): StemLayer & { month: number };
    getLiuRiSiHua(lunarYear: number, lunarMonth: number, lunarDay: number, isLeapMonth?: boolean): StemLayer | null;
    getLiuShiSiHua(dayStemIndex: number, hourBranch: number): StemLayer;
  };
  yunxian: {
    CHILDHOOD_DAXIAN_INDEX: number;
    resolveEffectiveDaXianIndex(chart: UpstreamChart, view: string, liunianYear: number, selectedDaXianIndex?: number | null): number;
    isChildhoodYear(chart: UpstreamChart, year: number): boolean;
    getChildhoodDaXianPalace(chart: UpstreamChart, year?: number): { branch: number } | null;
    getDaXianStartYear(chart: UpstreamChart, index: number): number | null;
  };
}
/** 上游 sihua.ts 各層函式的回傳值（stemName 由 stemIndex 查表而來，不比） */
interface StemLayer {
  stemIndex: number;
  stemName: string;
  transforms: Record<string, string>;
}

async function importUpstream(dir: string): Promise<UpstreamModules> {
  const load = async (file: string): Promise<unknown> => import(pathToFileURL(join(dir, "lib/ziwei", file)).href);
  return {
    algorithm: await load("algorithm.ts"),
    chartEntry: await load("chart-entry.ts"),
    trueSolar: await load("true-solar-time.ts"),
    sihua: await load("sihua.ts"),
    yunxian: await load("yunxian-context.ts"),
  } as UpstreamModules;
}

const stemLayer = (l: StemLayer): { stemIndex: number; transforms: Record<string, string> } => ({ stemIndex: l.stemIndex, transforms: l.transforms });

/**
 * horoscope 關卡比的值：各時間層用的天干序號與四化四星（上游簡體星名，key 是 禄/权/科/忌）。
 * 每個值都是上游 lib/ziwei/sihua.ts、yunxian-context.ts 的函式直接算出來的；這裡只決定「拿什麼參數呼叫哪個函式」：
 * - 大限索引用 resolveEffectiveDaXianIndex(chart, "liunian", 流年)：流年所屬的實際大限，童限與超出範圍是 -1；
 * - daXian 只在索引 ≥ 0 時有值；childhood 只在 isChildhoodYear 為真時有值（童限大命宮由 getChildhoodDaXianPalace 走宮）；
 * - 流年地支是 getYearBranchIndex(流年)（上游 ChartBoard 的十二神也以這個值當流年的錨點）；
 * - 流月的 nextYearStem 給下一個流年的年干（上游只在閏十二月下半月用到它）；
 * - 流時以流日的日干起；流日查不到（上游回 null）時流時也是 null。
 * 上游沒有流月、流日、流時的「命宮」概念，所以那幾層沒有地支。
 */
export function horoscopeView(up: Pick<UpstreamModules, "sihua" | "yunxian">, chart: UpstreamChart, input: HoroscopeInput): unknown {
  const { sihua, yunxian } = up;
  const t = input.target;
  const daXianIndex = yunxian.resolveEffectiveDaXianIndex(chart, "liunian", t.year);
  const dx = daXianIndex >= 0 ? sihua.getDaXianSiHua(chart, daXianIndex, t.year) : null;
  const isChildhood = yunxian.isChildhoodYear(chart, t.year);
  const child = isChildhood ? sihua.getDaXianSiHua(chart, yunxian.CHILDHOOD_DAXIAN_INDEX, t.year) : null;
  const liuNian = sihua.getLiuNianSiHua(t.year);
  const liuYue = sihua.getLiuYueSiHua(liuNian.stemIndex, t.month, { isLeapMonth: t.isLeapMonth, liuriDay: t.day, nextYearStem: sihua.getYearStemIndex(t.year + 1) });
  const liuRi = sihua.getLiuRiSiHua(t.year, t.month, t.day, t.isLeapMonth);
  return {
    daXianIndex,
    isChildhoodYear: isChildhood,
    daXian: dx && { palaceBranch: chart.daXians[daXianIndex]?.palaceBranch, startYear: yunxian.getDaXianStartYear(chart, daXianIndex), ...stemLayer(dx) },
    childhood: child && { palaceBranch: yunxian.getChildhoodDaXianPalace(chart, t.year)?.branch, ...stemLayer(child) },
    liuNian: { branchIndex: sihua.getYearBranchIndex(t.year), ...stemLayer(liuNian) },
    liuYue: { month: liuYue.month, ...stemLayer(liuYue) },
    liuRi: liuRi && stemLayer(liuRi),
    liuShi: liuRi && stemLayer(sihua.getLiuShiSiHua(liuRi.stemIndex, t.hour)),
  };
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
  // horoscope 的輸入是「一張盤配多個目標」連續出現：同一張盤只排一次。
  // 時間層的函式不讀盤裡與現在有關的欄位（currentAge、currentDaXianIndex），所以盤在哪個時鐘下排都一樣；這裡沿用 PRIMARY_AS_OF。
  let lastBirthKey = "";
  let lastChart: UpstreamChart | null = null;
  const chartOf = (birth: NatalInput): UpstreamChart => {
    const key = JSON.stringify(birth);
    if (key !== lastBirthKey || !lastChart) {
      lastChart = up.algorithm.generateChart(birth);
      lastBirthKey = key;
    }
    return lastChart;
  };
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
    horoscope: (input: HoroscopeInput) => horoscopeView(up, chartOf(input.birth), input),
  };
}

/**
 * 農曆 LUNAR_TABLE_MIN–LUNAR_TABLE_MAX 年每個月的天數（閏月的月份為負）。逐日掃上游的 resolveEffectiveLunarDate 取原始農曆月日。
 * 結果寫進 manifest：horoscope 的目標時間只從這裡取，候選那邊不必有曆法也拿得到同一批合法的農曆日期。
 */
export async function findLunarMonths(dir: string): Promise<Record<string, string>> {
  pinTimezone();
  const up = await importUpstream(dir);
  const days = new Map<string, number>();
  const order: string[] = [];
  // split 口徑會改寫閏月日期的 lunarYear／lunarMonth，所以閏月沿用前一個非閏日的農曆年（閏月不跨年）
  let lastYear = Number.NaN;
  for (let t = RealDate.UTC(LUNAR_TABLE_MIN, 0, 1); t <= RealDate.UTC(LUNAR_TABLE_MAX + 1, 2, 31); t += 86_400_000) {
    const d = new RealDate(t);
    const e = up.algorithm.resolveEffectiveLunarDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), "split");
    if (e.rawLunarMonth > 0) lastYear = e.lunarYear;
    const key = `${lastYear}:${e.rawLunarMonth}`;
    if (!days.has(key)) order.push(key);
    days.set(key, Math.max(days.get(key) ?? 0, e.rawLunarDay));
  }
  const out: Record<string, string> = {};
  for (let year = LUNAR_TABLE_MIN; year <= LUNAR_TABLE_MAX; year++) {
    const cells = order.filter((k) => k.startsWith(`${year}:`)).map((k) => `${k.slice(k.indexOf(":") + 1)}:${days.get(k)}`);
    const normal = cells.filter((c) => !c.startsWith("-")).length;
    if (normal !== 12 || cells.length > 13 || !cells[0]?.startsWith("1:")) throw new Error(`農曆 ${year} 年的月表不完整：${cells.join(" ")}`);
    out[String(year)] = cells.join(" ");
  }
  return out;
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
