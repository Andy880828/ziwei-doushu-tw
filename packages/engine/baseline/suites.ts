// 差分測試的「輸入母體」定義。這裡只枚舉輸入，不 import 上游，也不 import 新引擎：
// 產生基準（上游）與驗收候選（新引擎）兩邊都從這裡取同一批輸入、同一個順序。
// 順序是契約的一部分——每個分片的摘要是「依序串接每筆輸出的雜湊」再雜湊一次。

export interface Ymd {
  year: number;
  month: number;
  day: number;
}
export type Gender = "male" | "female";
export interface NatalInput extends Ymd {
  /** 時辰地支索引 0–11（子=0 … 亥=11），不是鐘點 */
  hour: number;
  gender: Gender;
}
/** 「現在」：上游用系統時鐘算虛歲與目前大限；新引擎必須把它當參數。日期是台北的民用日期。 */
export interface AsOf extends Ymd {
  epochMs: number;
}
/** 曆法查詢：公曆日期＋時辰支 → 農曆年月日、閏月、年干支、兩種四柱 */
export interface CalendarInput extends Ymd {
  hour: number;
}
export type LeapPolicy = "next-month" | "prev-month" | "origin-month";
export type LateZishiRule = "next-day" | "current-day" | "all-current" | "day-cur-time-next";
export interface NatalLeapInput {
  birth: NatalInput;
  policy: LeapPolicy;
}
export interface AsOfInput {
  birth: NatalInput;
  asOf: AsOf;
}
export interface TrueSolarInput extends Ymd {
  clockHour: number;
  clockMinute: number;
  longitude: number | null;
  utcOffsetMinutes: number | null;
  lateZishi: LateZishiRule;
}
/**
 * 時間層的目標時間，用農曆表示（上游各層函式吃的就是農曆）。
 * year 是流年的年序號（2026＝丙午年；上游 yunxian-context.ts 說明它是「农历流年」，與公曆年同一個數字）。
 * 只會出現真的存在的農曆日期（月份大小與閏月取自 SuiteContext.lunarMonths）。
 */
export interface HoroscopeTarget {
  year: number;
  /** 農曆月 1–12（閏月也填月份本身，另以 isLeapMonth 標示） */
  month: number;
  isLeapMonth: boolean;
  day: number;
  /** 流時的時辰地支索引 0–11 */
  hour: number;
}
export interface HoroscopeInput {
  birth: NatalInput;
  target: HoroscopeTarget;
}
/**
 * 格局偵測：一張本命盤（預設口徑）＋一個虛歲。
 * age 只給定雜局（detectDingZa(chart, { age })）的「覆蓋該虛歲的運限」篩選用；其他偵測器只看盤。
 */
export interface PatternsInput {
  birth: NatalInput;
  age: number;
}
/**
 * 農曆生日輸入：農曆年、月（1–12，閏月也填月份本身）、是否閏月、日。
 * 刻意包含不存在的組合（沒有那個閏月、日超過該月天數、日為 0、範圍外年份、非整數）。
 */
export interface LunarInput {
  year: number;
  month: number;
  isLeapMonth: boolean;
  day: number;
}

export const SUITE_NAMES = ["calendar", "natal", "natal-wide", "natal-leap", "as-of", "true-solar", "horoscope", "patterns", "lunar-input"] as const;
export type SuiteName = (typeof SUITE_NAMES)[number];

/** 枚舉輸入時需要、但只有上游算得出來的資料；產生基準時算好寫進 manifest，之後兩邊都讀 manifest。 */
export interface SuiteContext {
  /** 1950–2026 之間所有落在農曆閏月的公曆日期區間（含頭尾） */
  leapMonthRanges: readonly (readonly [string, string])[];
  /**
   * 農曆 LUNAR_TABLE_MIN–LUNAR_TABLE_MAX 年每個月的天數，由上游的曆法掃出來（horoscope 的目標時間只從這裡取）。
   * key 是農曆年；值是依序以空白分隔的「月:天數」，閏月的月份寫成負數（例：「… 2:29 -2:30 3:29 …」）。
   */
  lunarMonths: Readonly<Record<string, string>>;
}
/** lunarMonths 涵蓋的農曆年 */
export const LUNAR_TABLE_MIN = 1950;
export const LUNAR_TABLE_MAX = 2100;
export interface LunarMonthEntry {
  year: number;
  month: number;
  isLeapMonth: boolean;
  days: number;
}
export function parseLunarMonths(ctx: SuiteContext): LunarMonthEntry[] {
  const out: LunarMonthEntry[] = [];
  for (let year = LUNAR_TABLE_MIN; year <= LUNAR_TABLE_MAX; year++) {
    const row = ctx.lunarMonths[String(year)];
    if (!row) throw new Error(`SuiteContext.lunarMonths 沒有農曆 ${year} 年；請重新執行 pnpm baseline build`);
    for (const cell of row.split(" ")) {
      const [m, d] = cell.split(":").map(Number) as [number, number];
      out.push({ year, month: Math.abs(m), isLeapMonth: m < 0, days: d });
    }
  }
  return out;
}

export interface SuiteDef {
  name: SuiteName;
  /** 快速模式只取索引為此數倍數的輸入；1 表示快速模式就是全量 */
  sampleStride: number;
  shards(ctx: SuiteContext): string[];
  inputs(shard: string, ctx: SuiteContext): Iterable<unknown>;
  /** 給人看的輸入標籤，回報不一致時用 */
  label(input: unknown): string;
  /**
   * 分層關卡：只取輸出的一部分來比。關卡名稱是「項目@視角」，例如 natal@lunar。
   * 用途是讓引擎可以一層一層完成、一層一層驗收，不必等整張盤都對才看得到綠燈。
   * 視角函式必須容忍殘缺的輸出（候選引擎可能只回傳了一部分欄位）。
   */
  views?: Readonly<Record<string, (output: unknown) => unknown>>;
}

// ── 共用 ──
/** v4 資料集的年份範圍 */
export const YEAR_MIN = 1950;
export const YEAR_MAX = 2026;
/** 產品要支援的範圍比資料集寬：1950 年以前出生的人，以及往後的流年 */
export const WIDE_YEAR_MIN = 1900;
export const WIDE_YEAR_MAX = 2100;
const GENDERS: readonly Gender[] = ["male", "female"];
const DAY_MS = 86_400_000;

/** 主要的「現在」：全量基準用這一個時間點。台北時間 2026-11-22 12:00。 */
export const PRIMARY_AS_OF: AsOf = { epochMs: Date.UTC(2026, 10, 22, 4), year: 2026, month: 11, day: 22 };

const ymdOf = (t: number): Ymd => {
  const d = new Date(t);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};
const parseYmd = (s: string): number => {
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};
export const fmtYmd = (v: Ymd): string => `${v.year}-${String(v.month).padStart(2, "0")}-${String(v.day).padStart(2, "0")}`;
const fmtNatal = (b: NatalInput): string => `${fmtYmd(b)} 時支${b.hour} ${b.gender}`;

function* daysBetween(startUtc: number, endUtcInclusive: number): Generator<Ymd> {
  for (let t = startUtc; t <= endUtcInclusive; t += DAY_MS) yield ymdOf(t);
}
function* natalOfDays(days: Iterable<Ymd>): Generator<NatalInput> {
  for (const d of days) for (let hour = 0; hour < 12; hour++) for (const gender of GENDERS) yield { ...d, hour, gender };
}
/** 固定種子的亂數：同一個種子永遠產生同一串輸入 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── calendar：1900–2100 每一天、每個時辰的曆法結果（新引擎的曆法層單獨驗收）──
const calendar: SuiteDef = {
  name: "calendar",
  sampleStride: 1,
  shards: () => Array.from({ length: (WIDE_YEAR_MAX - WIDE_YEAR_MIN) / 10 + 1 }, (_, i) => String(WIDE_YEAR_MIN + i * 10)),
  inputs: function* (shard) {
    const from = Number(shard);
    const to = Math.min(from + 9, WIDE_YEAR_MAX);
    for (const d of daysBetween(Date.UTC(from, 0, 1), Date.UTC(to, 11, 31))) for (let hour = 0; hour < 12; hour++) yield { ...d, hour } satisfies CalendarInput;
  },
  label: (i) => `${fmtYmd(i as CalendarInput)} 時支${(i as CalendarInput).hour}`,
};

// ── natal 的分層視角 ──
// 上游命盤的寬鬆形狀：視角函式只讀它需要的欄位，缺了就是 undefined
interface LooseStar {
  name?: string;
  type?: string;
  siHua?: string;
  brightness?: string;
  brightnessRaw?: string;
}
interface LoosePalace {
  branch?: number;
  stem?: number;
  name?: string;
  stars?: LooseStar[];
  daXianAge?: unknown;
  isMingGong?: boolean;
  isShenGong?: boolean;
  isEmpty?: boolean;
  borrowedFromBranch?: number;
  borrowedFromName?: string;
  borrowedStars?: string[];
}
interface LooseChart {
  lunarInfo?: unknown;
  mingGongBranch?: unknown;
  shenGongBranch?: unknown;
  wuxingJu?: unknown;
  wuxingJuName?: unknown;
  ziweiPos?: unknown;
  mingZhu?: unknown;
  shenZhu?: unknown;
  yinYangGender?: unknown;
  daXians?: unknown;
  palaces?: LoosePalace[];
}
const chartOf = (output: unknown): LooseChart => (output !== null && typeof output === "object" ? (output as LooseChart) : {});
/** 依地支排序後逐宮取值。星曜一律排序：視角只比內容、不比順序，順序由完整的 natal 關卡把關。 */
function perPalace<T extends object>(output: unknown, pick: (p: LoosePalace, stars: LooseStar[]) => T): (T & { branch: number | undefined })[] {
  const palaces = chartOf(output).palaces;
  return (Array.isArray(palaces) ? [...palaces] : []).sort((a, b) => (a.branch ?? 0) - (b.branch ?? 0)).map((p) => ({ branch: p.branch, ...pick(p, Array.isArray(p.stars) ? p.stars : []) }));
}
// 這裡用上游的簡體星名：視角看的是「上游形狀」的輸出，不經過 domain 的列舉
const AUX_STARS: ReadonlySet<string> = new Set(["左辅", "右弼", "文昌", "文曲", "天魁", "天钺", "禄存", "天马", "擎羊", "陀罗", "火星", "铃星", "地空", "地劫"]);
const NATAL_VIEWS: NonNullable<SuiteDef["views"]> = {
  /** 曆法：農曆年月日、閏月、年干支、節氣四柱與農曆四柱 */
  lunar: (o) => chartOf(o).lunarInfo,
  /** 骨架：命宮、身宮、五行局、十二宮的宮名與宮干、命主身主、陰陽男女 */
  frame: (o) => {
    const c = chartOf(o);
    return {
      mingGongBranch: c.mingGongBranch,
      shenGongBranch: c.shenGongBranch,
      wuxingJu: c.wuxingJu,
      wuxingJuName: c.wuxingJuName,
      mingZhu: c.mingZhu,
      shenZhu: c.shenZhu,
      yinYangGender: c.yinYangGender,
      palaces: perPalace(o, (p) => ({ stem: p.stem, name: p.name, isMingGong: p.isMingGong, isShenGong: p.isShenGong })),
    };
  },
  /** 十四主星落宮、紫微位置、空宮與借對宮 */
  majors: (o) => ({
    ziweiPos: chartOf(o).ziweiPos,
    palaces: perPalace(o, (p, stars) => ({
      majors: stars.filter((s) => s.type === "major").map((s) => s.name).sort(),
      isEmpty: p.isEmpty,
      borrowedFromBranch: p.borrowedFromBranch,
      borrowedFromName: p.borrowedFromName,
      borrowedStars: Array.isArray(p.borrowedStars) ? [...p.borrowedStars].sort() : undefined,
    })),
  }),
  /** 十四顆輔星與煞星（左右昌曲魁鉞祿馬、羊陀火鈴空劫）落宮與分類 */
  aux: (o) => perPalace(o, (_p, stars) => ({ stars: stars.filter((s) => s.type !== "major" && AUX_STARS.has(s.name ?? "")).map((s) => `${s.type}:${s.name}`).sort() })),
  /** 其餘的雜曜（2026-11-22 的上游有 56 顆，含上游補上的劫煞、龍德、副截、副旬）落宮與分類 */
  misc: (o) => perPalace(o, (_p, stars) => ({ stars: stars.filter((s) => s.type !== "major" && !AUX_STARS.has(s.name ?? "")).map((s) => `${s.type}:${s.name}`).sort() })),
  /** 每顆星的亮度（粗分與原始等級） */
  brightness: (o) => perPalace(o, (_p, stars) => ({ stars: stars.map((s) => `${s.name}:${s.brightness ?? ""}:${s.brightnessRaw ?? ""}`).sort() })),
  /** 生年四化落在哪顆星 */
  // 上游對沒有四化的星有時給空字串、有時不給欄位；這個視角只看真的有四化的星，空字串與缺欄位的差別由完整的 natal 關卡把關
  sihua: (o) => perPalace(o, (_p, stars) => ({ stars: stars.filter((s) => typeof s.siHua === "string" && s.siHua.length > 0).map((s) => `${s.name}:${s.siHua}`).sort() })),
  /** 大限：各宮的年齡區間與大限序列 */
  decadal: (o) => ({ daXians: chartOf(o).daXians, palaces: perPalace(o, (p) => ({ daXianAge: p.daXianAge })) }),
};

// ── natal：v4 資料集的輸入母體，PRD 的驗收基準（674,976 組）──
const natal: SuiteDef = {
  name: "natal",
  sampleStride: 97,
  shards: () => Array.from({ length: YEAR_MAX - YEAR_MIN + 1 }, (_, i) => String(YEAR_MIN + i)),
  inputs: (shard) => {
    const y = Number(shard);
    return natalOfDays(daysBetween(Date.UTC(y, 0, 1), Date.UTC(y, 11, 31)));
  },
  label: (i) => fmtNatal(i as NatalInput),
  views: NATAL_VIEWS,
};

// ── natal-wide：資料集範圍以外的出生年（1900–1949、2027–2100），每 37 筆取 1 筆 ──
const NATAL_WIDE_STRIDE = 37;
const NATAL_WIDE_RANGES: Readonly<Record<string, readonly [number, number]>> = { "1900-1949": [WIDE_YEAR_MIN, YEAR_MIN - 1], "2027-2100": [YEAR_MAX + 1, WIDE_YEAR_MAX] };
const natalWide: SuiteDef = {
  name: "natal-wide",
  sampleStride: 1,
  shards: () => Object.keys(NATAL_WIDE_RANGES),
  inputs: function* (shard) {
    const range = NATAL_WIDE_RANGES[shard];
    if (!range) throw new Error(`natal-wide 沒有這個分片：${shard}`);
    let index = 0;
    for (const birth of natalOfDays(daysBetween(Date.UTC(range[0], 0, 1), Date.UTC(range[1], 11, 31)))) if (index++ % NATAL_WIDE_STRIDE === 0) yield birth;
  },
  label: (i) => fmtNatal(i as NatalInput),
};

// ── natal-leap：閏月出生者在三種非預設閏月口徑下的盤（預設的 split 已含在 natal）──
const LEAP_POLICIES: readonly LeapPolicy[] = ["next-month", "prev-month", "origin-month"];
const natalLeap: SuiteDef = {
  name: "natal-leap",
  sampleStride: 1,
  shards: () => [...LEAP_POLICIES],
  inputs: function* (shard, ctx) {
    const policy = shard as LeapPolicy;
    for (const [a, b] of ctx.leapMonthRanges) for (const birth of natalOfDays(daysBetween(parseYmd(a), parseYmd(b)))) yield { birth, policy } satisfies NatalLeapInput;
  },
  label: (i) => `${fmtNatal((i as NatalLeapInput).birth)} 閏月口徑=${(i as NatalLeapInput).policy}`,
};

// ── as-of：同一批盤在不同「現在」下的虛歲與目前大限（上游把這三個欄位綁在系統時鐘上）──
const AS_OFS: readonly AsOf[] = (
  [
    [1960, 1, 1], // 早於多數人的出生日
    [2000, 2, 4], // 2000 年農曆除夕
    [2000, 2, 5], // 2000 年農曆正月初一
    [2026, 2, 16], // 2026 年農曆除夕
    [2026, 2, 17], // 2026 年農曆正月初一
    [2026, 12, 31],
    [2027, 2, 6], // 2027 年農曆正月初一
    [2100, 6, 1], // 遠在所有大限之後
  ] as const
).map(([year, month, day]) => ({ year, month, day, epochMs: Date.UTC(year, month - 1, day, 4) }));
const AS_OF_BIRTH_STRIDE = 499;
const asOf: SuiteDef = {
  name: "as-of",
  sampleStride: 1,
  shards: () => AS_OFS.map(fmtYmd),
  inputs: function* (shard) {
    const at = AS_OFS.find((a) => fmtYmd(a) === shard);
    if (!at) throw new Error(`as-of 沒有這個分片：${shard}`);
    let index = 0;
    for (const birth of natalOfDays(daysBetween(Date.UTC(YEAR_MIN, 0, 1), Date.UTC(YEAR_MAX, 11, 31)))) {
      if (index++ % AS_OF_BIRTH_STRIDE === 0) yield { birth, asOf: at } satisfies AsOfInput;
    }
  },
  label: (i) => `${fmtNatal((i as AsOfInput).birth)} 現在=${fmtYmd((i as AsOfInput).asOf)}`,
};

// ── true-solar：鐘點＋經度＋時區 → 排盤日與時辰支（固定種子抽樣）──
const TRUE_SOLAR_SHARDS = 10;
const TRUE_SOLAR_PER_SHARD = 20_000;
const LATE_ZISHI: readonly LateZishiRule[] = ["next-day", "current-day", "all-current", "day-cur-time-next"];
const UTC_OFFSETS: readonly (number | null)[] = [null, 480, 480, 480, 540, 0, -300, 330];
const DOMAIN_DAYS = Math.round((Date.UTC(YEAR_MAX, 11, 31) - Date.UTC(YEAR_MIN, 0, 1)) / DAY_MS) + 1;
const trueSolar: SuiteDef = {
  name: "true-solar",
  sampleStride: 1,
  shards: () => Array.from({ length: TRUE_SOLAR_SHARDS }, (_, i) => String(i)),
  inputs: function* (shard) {
    const rnd = mulberry32(20_261_122 + Number(shard));
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    for (let n = 0; n < TRUE_SOLAR_PER_SHARD; n++) {
      const date = ymdOf(Date.UTC(YEAR_MIN, 0, 1) + Math.floor(rnd() * DOMAIN_DAYS) * DAY_MS);
      // 一半的樣本把鐘點壓在時辰交界與子時附近：那裡才是換日與時辰支會出錯的地方
      const nearBoundary = rnd() < 0.5;
      const clockHour = nearBoundary ? pick([22, 23, 0, 1, 2, 12, 13]) : Math.floor(rnd() * 24);
      const clockMinute = nearBoundary ? pick([0, 1, 2, 28, 29, 30, 31, 57, 58, 59]) : Math.floor(rnd() * 60);
      const kind = rnd();
      // 經度：一成不填；四成落在台灣（澎湖到花蓮）；三成落在東亞；其餘全球
      const longitude = kind < 0.1 ? null : Number((kind < 0.5 ? 119.3 + rnd() * 2.7 : kind < 0.8 ? 73 + rnd() * 62 : -180 + rnd() * 360).toFixed(4));
      yield { ...date, clockHour, clockMinute, longitude, utcOffsetMinutes: pick(UTC_OFFSETS), lateZishi: pick(LATE_ZISHI) } satisfies TrueSolarInput;
    }
  },
  label: (i) => {
    const v = i as TrueSolarInput;
    return `${fmtYmd(v)} ${v.clockHour}:${String(v.clockMinute).padStart(2, "0")} 經度=${v.longitude} 時區=${v.utcOffsetMinutes} 晚子時=${v.lateZishi}`;
  },
};

// ── horoscope：時間層（大限、童限、流年、流月、流日、流時）的天干與四化 ──
// 一張盤配多個目標時間；同一張盤的目標連續出現，讓兩邊都可以只排一次盤。
// 目標的年齡分布刻意壓在會出錯的地方：童限（虛歲 1–5）、第一個大限的交界、
// 之後每個大限的交界（起限歲數 2–6，所以虛歲尾數 1–7 都是某個五行局的交界），以及閏月的上下半月。
const HOROSCOPE_SHARDS = 10;
const HOROSCOPE_BIRTHS_PER_SHARD = 1_000;
const HOROSCOPE_TARGETS_PER_BIRTH = 20;
const horoscope: SuiteDef = {
  name: "horoscope",
  sampleStride: 1,
  shards: () => Array.from({ length: HOROSCOPE_SHARDS }, (_, i) => String(i)),
  inputs: function* (shard, ctx) {
    const months = parseLunarMonths(ctx);
    const leaps = months.filter((m) => m.isLeapMonth);
    const byYear = new Map<number, LunarMonthEntry[]>();
    for (const m of months) byYear.set(m.year, [...(byYear.get(m.year) ?? []), m]);
    const rnd = mulberry32(20_261_123 + Number(shard));
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    /** 上半月或下半月各半：閏月流月以初十五為界 */
    const dayIn = (m: LunarMonthEntry): number => (rnd() < 0.5 ? int(1, 15) : int(16, m.days));
    for (let b = 0; b < HOROSCOPE_BIRTHS_PER_SHARD; b++) {
      const date = ymdOf(Date.UTC(YEAR_MIN, 0, 1) + Math.floor(rnd() * DOMAIN_DAYS) * DAY_MS);
      const birth: NatalInput = { ...date, hour: int(0, 11), gender: pick(GENDERS) };
      for (let n = 0; n < HOROSCOPE_TARGETS_PER_BIRTH; n++) {
        const kind = rnd();
        let entry: LunarMonthEntry | undefined;
        if (kind < 0.2) {
          // 閏月：取出生年以後的任一個閏月
          entry = pick(leaps.filter((m) => m.year >= birth.year - 1));
        } else {
          // 虛歲（以公曆出生年粗估；農曆生年可能少一年，兩邊的交界都會被抽到）
          const age = kind < 0.45 ? int(-1, 8) : kind < 0.75 ? int(0, 12) * 10 + int(1, 7) : int(-1, 130);
          const year = Math.min(LUNAR_TABLE_MAX, Math.max(LUNAR_TABLE_MIN, birth.year + age - 1));
          entry = pick(byYear.get(year) ?? []);
        }
        if (!entry) throw new Error(`horoscope 抽不到目標月份（出生 ${fmtNatal(birth)}）`);
        yield { birth, target: { year: entry.year, month: entry.month, isLeapMonth: entry.isLeapMonth, day: dayIn(entry), hour: int(0, 11) } } satisfies HoroscopeInput;
      }
    }
  },
  label: (i) => {
    const { birth, target: t } = i as HoroscopeInput;
    return `${fmtNatal(birth)} 目標=農曆${t.year}年${t.isLeapMonth ? "閏" : ""}${t.month}月${t.day}日 時支${t.hour}`;
  },
};

// ── patterns：五個格局偵測器（上游 patterns.ts 與 patterns-ding{gui,fu,pin,za}.ts）的結構化結果 ──
// 母體與 natal 相同（1950–2026 每一天 × 12 時辰 × 2 性別，順序也相同），每筆另配一個固定種子的虛歲給雜局的年齡篩選。
// 只比結構（格局名、等級、宮位、成立條件、序號、status、運限區間），不比描述文字、注文與說明：
// 那些屬於知識單元（要帶 license／source），不是引擎輸出。取捨寫在 upstream.ts 的 patternsView。
/** 雜局年齡篩選用的虛歲範圍：0 與超過最後一個大限的虛歲也要抽到（篩選結果應為空） */
const PATTERNS_AGE_MIN = 0;
const PATTERNS_AGE_MAX = 130;
// 母體涵蓋度（2026-11-23 以上游 39c0abd3 全量實測）：五個偵測器裡每個可判定的格局都至少命中 566 次
// （最少的是定貴局 17 貪火相逢）；命中 0 次的只有上游標為 unreachable、沒有判定函式的 6 條
// （定貴局 7、10、21、27，定富局 1、4）。所以不需要母體以外的定向輸入。
const PATTERNS_VIEWS: NonNullable<SuiteDef["views"]> = {
  /** detectPatterns：主格局清單（含被《全書》三張格表嚴格版取代的同名格） */
  main: (o) => (o !== null && typeof o === "object" ? (o as { main?: unknown }).main : undefined),
  /** detectDingGui：《全書》定貴局 */
  dinggui: (o) => (o !== null && typeof o === "object" ? (o as { dinggui?: unknown }).dinggui : undefined),
  /** detectDingFu：《全書》定富局 */
  dingfu: (o) => (o !== null && typeof o === "object" ? (o as { dingfu?: unknown }).dingfu : undefined),
  /** detectDingPin：《全書》定貧賤局 */
  dingpin: (o) => (o !== null && typeof o === "object" ? (o as { dingpin?: unknown }).dingpin : undefined),
  /** detectDingZa：《全書》定雜局（運限格：全量，與指定虛歲的篩選結果） */
  dingza: (o) => (o !== null && typeof o === "object" ? (o as { dingza?: unknown }).dingza : undefined),
};
const patterns: SuiteDef = {
  name: "patterns",
  sampleStride: 97,
  shards: () => Array.from({ length: YEAR_MAX - YEAR_MIN + 1 }, (_, i) => String(YEAR_MIN + i)),
  inputs: function* (shard) {
    const rnd = mulberry32(20_261_124 + Number(shard));
    const age = (): number => PATTERNS_AGE_MIN + Math.floor(rnd() * (PATTERNS_AGE_MAX - PATTERNS_AGE_MIN + 1));
    const y = Number(shard);
    for (const birth of natalOfDays(daysBetween(Date.UTC(y, 0, 1), Date.UTC(y, 11, 31)))) yield { birth, age: age() } satisfies PatternsInput;
  },
  label: (i) => `${fmtNatal((i as PatternsInput).birth)} 虛歲=${(i as PatternsInput).age}`,
  views: PATTERNS_VIEWS,
};

// ── lunar-input：農曆生日輸入（上游 lunar-solar.ts：月天數、閏月、日期是否存在、農曆轉公曆）──
// 年 × 月 × 是否閏月 × 日（0–31）全格點：所有存在的閏月、每個月 29／30 天的邊界、不存在的閏月與日都在裡面。
// 年份刻意比上游受理的範圍（1900–2050）寬，範圍外應判為不存在。另有一個分片放非整數、NaN、負數等定向的不合法輸入。
const LUNAR_GRID_MIN = 1895;
const LUNAR_GRID_MAX = 2105;
const LUNAR_GRID_DAY_MAX = 31;
const LUNAR_EDGE = {
  years: [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 0, 1, 1000, 1899.5, 1900, 1984, 1984.5, 2023, 2050, 2050.5, 2051, 9999],
  // 上游以負月份表示閏月（閏五月＝-5），但對外的介面是「月份＋isLeapMonth」：負月份要判為不存在
  months: [Number.NaN, -10, -4, 0, 1, 1.5, 2, 4, 10, 12, 12.5, 13],
  days: [Number.NaN, -1, 0, 0.5, 1, 15.5, 29, 30, 31, 32],
} as const;
const lunarInput: SuiteDef = {
  name: "lunar-input",
  sampleStride: 1,
  shards: () => [...Array.from({ length: Math.floor(LUNAR_GRID_MAX / 10) - Math.floor(LUNAR_GRID_MIN / 10) + 1 }, (_, i) => String((Math.floor(LUNAR_GRID_MIN / 10) + i) * 10)), "edge"],
  inputs: function* (shard) {
    if (shard === "edge") {
      for (const year of LUNAR_EDGE.years) for (const month of LUNAR_EDGE.months) for (const isLeapMonth of [false, true]) for (const day of LUNAR_EDGE.days) yield { year, month, isLeapMonth, day } satisfies LunarInput;
      return;
    }
    const from = Math.max(Number(shard), LUNAR_GRID_MIN);
    const to = Math.min(Number(shard) + 9, LUNAR_GRID_MAX);
    for (let year = from; year <= to; year++) {
      for (let month = 1; month <= 12; month++) for (const isLeapMonth of [false, true]) for (let day = 0; day <= LUNAR_GRID_DAY_MAX; day++) yield { year, month, isLeapMonth, day } satisfies LunarInput;
    }
  },
  label: (i) => {
    const v = i as LunarInput;
    return `農曆${v.year}年${v.isLeapMonth ? "閏" : ""}${v.month}月${v.day}日`;
  },
};

export const SUITES: Readonly<Record<SuiteName, SuiteDef>> = { calendar, natal, "natal-wide": natalWide, "natal-leap": natalLeap, "as-of": asOf, "true-solar": trueSolar, horoscope, patterns, "lunar-input": lunarInput };

/** 所有關卡的名稱：每個項目本身，加上它的分層視角（項目@視角） */
export const GATE_NAMES: readonly string[] = SUITE_NAMES.flatMap((name) => [name, ...Object.keys(SUITES[name].views ?? {}).map((v) => `${name}@${v}`)]);

export function parseGate(gate: string): { suite: SuiteName; view: string | null } {
  const [suite, view] = gate.split("@") as [string, string | undefined];
  if (!(SUITE_NAMES as readonly string[]).includes(suite) || (view !== undefined && !SUITES[suite as SuiteName].views?.[view])) {
    throw new Error(`不認得的關卡：${gate}；可用的有 ${GATE_NAMES.join("、")}`);
  }
  return { suite: suite as SuiteName, view: view ?? null };
}

/** 套用視角。視角丟例外時視同不一致，而不是讓整個分片失敗。 */
export function applyView(suite: SuiteName, view: string | null, output: unknown): unknown {
  if (view === null) return output;
  try {
    return SUITES[suite].views?.[view]?.(output);
  } catch {
    return { viewThrew: view };
  }
}

/**
 * 候選引擎要實作的介面：每個函式回傳「上游形狀」的結果，差分工具拿它跟上游的輸出逐筆比對。
 * 少實作的會被明確列為「未覆蓋」並讓差分失敗，不會被悄悄跳過。
 */
export interface BaselineCandidate {
  /** 上游 getLunarInfo(year, month, day, hour, "split") 的完整輸出 */
  calendar?(input: CalendarInput): unknown;
  /**
   * 上游 generateChart(birth) 的完整輸出；虛歲與目前大限以 asOf 計算。
   * 還沒做完的引擎可以只回傳已完成的欄位，先過對應的分層關卡（natal@lunar、natal@frame…）。
   */
  natal?(input: NatalInput, asOf: AsOf): unknown;
  /** 與 natal 相同，輸入是資料集範圍以外的出生年 */
  "natal-wide"?(input: NatalInput, asOf: AsOf): unknown;
  /** 上游 generateChart(birth, { leapMonth: policy }) 的完整輸出 */
  "natal-leap"?(input: NatalLeapInput, asOf: AsOf): unknown;
  /** 只回傳受「現在」影響的三個值：{ currentAge, currentDaXianIndex, currentPalaceBranches } */
  "as-of"?(input: AsOfInput): unknown;
  /** { resolved: {year, month, day, hour}, solar: 上游 calculateTrueSolarTime 的完整結果 } */
  "true-solar"?(input: TrueSolarInput): unknown;
  /**
   * 時間層：上游 lib/ziwei/sihua.ts 與 yunxian-context.ts 的各層函式對同一張本命盤（預設口徑）的結果。
   * 形狀見 baseline/upstream.ts 的 HoroscopeView。與「現在」無關，所以不帶 asOf。
   */
  horoscope?(input: HoroscopeInput): unknown;
  /**
   * 格局：上游五個偵測器對同一張本命盤（預設口徑）的結構化結果，形狀見 baseline/upstream.ts 的 patternsView。
   * 不含描述、注文、說明等文字欄位。與「現在」無關（上游偵測器不讀 currentAge），所以不帶 asOf。
   */
  patterns?(input: PatternsInput): unknown;
  /**
   * 農曆生日輸入：上游 lib/ziwei/lunar-solar.ts 四個函式的結果
   * { dayCount: lunarMonthDayCount, leapMonth: leapMonthOfLunarYear(year), valid: isValidLunarDate, solar: lunarToSolar }。
   * 不合法的輸入上游不丟例外，而是回 0／false／null。
   */
  "lunar-input"?(input: LunarInput): unknown;
}
