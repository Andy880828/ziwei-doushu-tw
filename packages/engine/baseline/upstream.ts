// 把上游引擎包成「基準答案」。上游 clone 唯讀：這裡只 import，不改它任何檔案。
//
// 上游的 generateChart 不是純函式——它呼叫 iztro 的 horoscope() 而不帶日期，於是虛歲、
// 目前大限、各宮的 isCurrentDaXian 都跟著系統時鐘走（2026-11-22 實測：同一張盤把時鐘
// 從 2026 換到 2040，這三處會變，其餘不變）。所以載入上游之前要先把全域的 Date 凍住，
// 否則今天產生的基準明年就對不上。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { LUNAR_TABLE_MAX, LUNAR_TABLE_MIN, PRIMARY_AS_OF, fmtYmd, YEAR_MAX, YEAR_MIN, type AsOf, type AsOfInput, type CalendarInput, type HoroscopeInput, type LunarInput, type NatalInput, type PatternsInput, type NatalLeapInput, type BaselineCandidate, type TrueSolarInput } from "./suites.ts";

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
  patterns: { detectPatterns(chart: UpstreamChart): UpstreamPattern[] };
  dinggui: { detectDingGui(chart: UpstreamChart): UpstreamGeHit[] };
  dingfu: { detectDingFu(chart: UpstreamChart): UpstreamGeHit[] };
  dingpin: { detectDingPin(chart: UpstreamChart): UpstreamGeHit[] };
  dingza: { detectDingZa(chart: UpstreamChart, opts?: { age?: number }): UpstreamZaHit[] };
  lunarSolar: {
    lunarMonthDayCount(year: number, month: number, isLeapMonth?: boolean): number;
    leapMonthOfLunarYear(year: number): number;
    isValidLunarDate(year: number, month: number, day: number, isLeapMonth?: boolean): boolean;
    lunarToSolar(year: number, month: number, day: number, isLeapMonth?: boolean): { year: number; month: number; day: number } | null;
  };
}
/** 上游 patterns.ts 的 Pattern */
interface UpstreamPattern {
  name: string;
  level: string;
  description: string;
  palaces: string[];
  conditions?: { required: string[]; bonus?: string[]; breaking?: string[] };
  source?: string;
}
/** 上游 patterns-ding{gui,fu,pin}.ts 的 Ding*Hit */
interface UpstreamGeHit {
  no: number;
  name: string;
  note: string;
  status: string;
}
/** 上游 patterns-dingza.ts 的 DingZaHit */
interface UpstreamZaHit extends UpstreamGeHit {
  unit: string;
  startAge?: number;
  endAge?: number;
  palaceBranch?: number;
  palaceName?: string;
  detail?: string;
  why?: string;
}
/** 上游 sihua.ts 各層函式的回傳值（stemName 由 stemIndex 查表而來，不比） */
interface StemLayer {
  stemIndex: number;
  stemName: string;
  transforms: Record<string, string>;
}

/**
 * 上游 patterns.ts 第一行是 import 'server-only'（Next 建置時才有這個套件，上游 clone 沒裝）。
 * 照上游自己的回歸測試（scripts/regression/patterns-sihua-bonus.test.ts）的做法，把它解析成空模組。
 * 只攔這一個名稱，其餘照常解析。module hooks 是每個執行緒各自註冊的，所以在載入上游的這一處註冊。
 */
let serverOnlyStubbed = false;
function stubServerOnly(): void {
  if (serverOnlyStubbed) return;
  const STUB = "data:text/javascript,";
  registerHooks({
    resolve: (specifier, context, next) => (specifier === "server-only" ? { url: STUB, shortCircuit: true } : next(specifier, context)),
    load: (url, context, next) => (url === STUB ? { format: "module", source: "", shortCircuit: true } : next(url, context)),
  });
  serverOnlyStubbed = true;
}

async function importUpstream(dir: string): Promise<UpstreamModules> {
  stubServerOnly();
  const load = async (file: string): Promise<unknown> => import(pathToFileURL(join(dir, "lib/ziwei", file)).href);
  return {
    algorithm: await load("algorithm.ts"),
    chartEntry: await load("chart-entry.ts"),
    trueSolar: await load("true-solar-time.ts"),
    sihua: await load("sihua.ts"),
    yunxian: await load("yunxian-context.ts"),
    patterns: await load("patterns.ts"),
    dinggui: await load("patterns-dinggui.ts"),
    dingfu: await load("patterns-dingfu.ts"),
    dingpin: await load("patterns-dingpin.ts"),
    dingza: await load("patterns-dingza.ts"),
    lunarSolar: await load("lunar-solar.ts"),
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

/**
 * patterns 關卡比的值：五個偵測器的結構化結果。每個值都由上游的偵測器算出（執行，非抄寫）；這裡只拿掉文字欄位。
 *
 * 拿掉的欄位與理由（都是知識單元的內容，要另外帶 license／source，不是引擎輸出）：
 * - Pattern.description：上游作者自寫的格局解說（簡體）；
 * - Pattern.source：出處標籤（《紫微斗数全书·…》《骨髓赋》等），由格局名決定；
 * - Ding*Hit.note：《紫微斗數全書》卷一四張格表的原書注文（古籍，公有領域）；
 * - DingZaHit.why：上游作者對讀法的說明；
 * - DingZaHit.detail：由同一筆的 startAge／endAge／palaceName 與排序後的前一個大限組出的句子，資訊不多於其他欄位與盤。
 * 保留的 conditions.required／bonus／breaking 是上游作者寫在偵測器裡的條件標籤（簡體短句），用來比「哪些條件成立」。
 *
 * 主格局裡被《全書》嚴格版取代的同名格（上游 detectQuanshuStrict），上游把 conditions.required 換成
 * 「《全书》<表名>第<n>条：<注文>」。這裡把它還原成 quanshu: { table, no }，並斷言字串與注文完全對得上：
 * 對不上就丟例外（基準會把它記成上游丟例外，build 會印出筆數），不會悄悄丟掉資訊。
 * 陣列一律保留上游的順序（順序也是上游輸出的一部分）。
 */
const QUANSHU_TABLES = { 定贵局: "dinggui", 定富局: "dingfu", 定贫贱局: "dingpin" } as const;
const QUANSHU_SOURCE = /^《紫微斗数全书·卷一·(定贵局|定富局|定贫贱局)》第(\d+)条$/;
const geView = (h: UpstreamGeHit): { no: number; name: string; status: string } => ({ no: h.no, name: h.name, status: h.status });
const zaView = (h: UpstreamZaHit): object => ({ no: h.no, name: h.name, status: h.status, unit: h.unit, startAge: h.startAge, endAge: h.endAge, palaceBranch: h.palaceBranch, palaceName: h.palaceName });
export function patternsView(up: Pick<UpstreamModules, "patterns" | "dinggui" | "dingfu" | "dingpin" | "dingza">, chart: UpstreamChart, input: PatternsInput): unknown {
  const hits = { dinggui: up.dinggui.detectDingGui(chart), dingfu: up.dingfu.detectDingFu(chart), dingpin: up.dingpin.detectDingPin(chart) };
  const main = up.patterns.detectPatterns(chart).map((p) => {
    const c = p.conditions;
    const m = p.source === undefined ? null : QUANSHU_SOURCE.exec(p.source);
    if (!m) return { name: p.name, level: p.level, palaces: p.palaces, required: c?.required, bonus: c?.bonus, breaking: c?.breaking };
    const tableName = m[1] as keyof typeof QUANSHU_TABLES;
    const table = QUANSHU_TABLES[tableName];
    const no = Number(m[2]);
    const hit = hits[table].find((h) => h.no === no);
    const expected = hit && `《全书》${tableName}第${no}条：${hit.note}`;
    if (!hit || !c || c.required.length !== 1 || c.required[0] !== expected) throw new Error(`patternsView：${p.name} 的 required 與《全書》${tableName}第 ${no} 條的注文對不上`);
    return { name: p.name, level: p.level, palaces: p.palaces, quanshu: { table, no }, bonus: c.bonus, breaking: c.breaking };
  });
  return {
    main,
    dinggui: hits.dinggui.map(geView),
    dingfu: hits.dingfu.map(geView),
    dingpin: hits.dingpin.map(geView),
    dingza: { all: up.dingza.detectDingZa(chart).map(zaView), atAge: up.dingza.detectDingZa(chart, { age: input.age }).map(zaView) },
  };
}

/** lunar-input 關卡比的值：上游 lunar-solar.ts 四個匯出函式的結果（它們內部用 lunar-javascript 換算，這裡照實執行）。 */
export function lunarInputView(up: Pick<UpstreamModules, "lunarSolar">, input: LunarInput): unknown {
  const { year, month, isLeapMonth, day } = input;
  const ls = up.lunarSolar;
  return {
    dayCount: ls.lunarMonthDayCount(year, month, isLeapMonth),
    leapMonth: ls.leapMonthOfLunarYear(year),
    valid: ls.isValidLunarDate(year, month, day, isLeapMonth),
    solar: ls.lunarToSolar(year, month, day, isLeapMonth),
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
    // 格局偵測器不讀盤裡與「現在」有關的欄位（currentAge 等），所以盤沿用 PRIMARY_AS_OF 排
    patterns: (input: PatternsInput) => patternsView(up, chartOf(input.birth), input),
    "lunar-input": (input: LunarInput) => lunarInputView(up, input),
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
