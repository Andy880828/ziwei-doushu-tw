// 引擎輸出 → 命盤 DTO（@ziwei/contracts 的 ComputeChartResponse）。純函式：不讀時鐘、不做 IO。
//
// 這裡只「搬運」引擎已經算好的值、換成 domain 的 id，不新增任何安星、四化、亮度或運限規則：
//   - 宮位、星曜落宮、主星、空宮借對宮、大限區間：NatalChart.palaces
//   - 星的分組：主星＝palace.majors；輔煞星＝引擎 aux 的星；其餘＝引擎 misc 的雜曜
//   - 上游亮度：引擎 brightnessOf（按最終落宮的地支查）；v4 亮度：@ziwei/knowledge 的 V4_TONE_TABLE／V4_LEVEL_TABLE
//   - 生年四化：NatalChart.sihua
//   - 宮名慣用語：引擎的設定組（CHART_PROFILE_SETTINGS[profile].palaceNaming）
//   - 時間層：引擎 natalAsOf（虛歲）與 horoscope（大限、童限、流年），兩者都經過 baseline 差分驗證
// 與引擎輸出的一致性由 test/chart-dto.test.ts 以 1,000 組固定種子的輸入守住。
import type { ChartDto, ChartPalaceDto, ChartStarDto, ComputeChartResponse, TimeLayersDto } from "@ziwei/contracts";
import { BRANCHES, SIHUA, STEMS, branchIndex, stemIndex, type BranchId, type ChartProfileId, type Sexagenary, type StarId, type StemId } from "@ziwei/domain";
import {
  CALENDAR_RANGE,
  CHART_PROFILE_SETTINGS,
  brightnessOf,
  chartFromBirth,
  daysFromCivil,
  horoscope,
  natalSihua,
  natalAsOf,
  sanFang,
  solarToLunar,
  type BirthInput,
  type ChartFromBirthResult,
  type NatalChart,
  type StemLayer,
  type Ymd,
} from "@ziwei/engine";
import { V4_LEVEL_TABLE, V4_TONE_TABLE } from "@ziwei/knowledge";
import { buildOverviewSkeleton } from "../overview/skeleton.ts";
import { fixFieldOf } from "./birth-input.ts";

type ChartResult = Extract<ChartFromBirthResult, { kind: "chart" }>;
type Transforms = Extract<TimeLayersDto, { kind: "resolved" }>["yearly"]["transforms"];

const branchIdAt = (i: number): BranchId => BRANCHES[i]!.id;
const pillar = (p: Sexagenary): { stem: StemId; branch: BranchId } => ({ stem: p.stem.id, branch: p.branch.id });

/** v4 亮度：沒有這顆星的表回 null；表裡這一格是 null（v4 沒出現過）回 "unobserved" */
export function v4BrightnessOf(star: StarId, branchIdx: number): ChartStarDto["brightnessV4"] {
  const toneRow = V4_TONE_TABLE[star];
  const levelRow = V4_LEVEL_TABLE[star];
  if (toneRow === undefined && levelRow === undefined) return null;
  return { tone: toneRow?.[branchIdx] ?? "unobserved", level: levelRow?.[branchIdx] ?? "unobserved" };
}

/** 三方四正：引擎 sanFang 的順序是本宮、+4、+8、對宮 */
function sanfangOf(branchIdx: number): ChartPalaceDto["sanfang"] {
  const [, a, b, opposite] = sanFang(branchIdx);
  if (a === undefined || b === undefined || opposite === undefined) throw new Error(`chart-dto: 引擎 sanFang 應回 4 宮（地支序 ${branchIdx}）`);
  return { opposite: branchIdAt(opposite), trines: [branchIdAt(a), branchIdAt(b)] };
}

export function toChartDto(r: ChartResult): ChartDto {
  const c = r.chart;
  const star = (id: StarId, branchIdx: number): ChartStarDto => ({
    id,
    brightnessUpstream: brightnessOf(id, branchIdx)?.id ?? null,
    brightnessV4: v4BrightnessOf(id, branchIdx),
    natalSihua: c.sihua[id] ?? null,
  });
  return {
    profile: r.profile,
    palaceNaming: CHART_PROFILE_SETTINGS[r.profile].palaceNaming,
    birth: {
      solarDate: { year: r.birthDate.year, month: r.birthDate.month, day: r.birthDate.day },
      chartDate: { year: c.input.year, month: c.input.month, day: c.input.day },
      hourBranch: branchIdAt(c.input.hourBranchIndex),
      lunarDate: { year: c.calendar.lunar.raw.year, month: c.calendar.lunar.raw.month, day: c.calendar.lunar.raw.day, isLeapMonth: c.calendar.lunar.raw.isLeap },
      clock:
        r.clock === undefined
          ? null
          : { utcOffsetMinutes: r.clock.reading.offsetMinutes, overlap: r.clock.overlap ?? null, trueSolarTime: { hour: r.clock.solar.hour, minute: r.clock.solar.minute } },
    },
    wuxingJu: c.frame.wuxingJu.id,
    mingZhu: c.frame.mingZhu.id,
    shenZhu: c.frame.shenZhu.id,
    yinyangGender: c.frame.yinyangGender.id,
    fourPillars: {
      solarTerm: { year: pillar(c.calendar.solarTermPillars.year), month: pillar(c.calendar.solarTermPillars.month), day: pillar(c.calendar.solarTermPillars.day), hour: pillar(c.calendar.solarTermPillars.hour) },
      lunar: { year: pillar(c.calendar.lunarPillars.year), month: pillar(c.calendar.lunarPillars.month), day: pillar(c.calendar.lunarPillars.day), hour: pillar(c.calendar.lunarPillars.hour) },
    },
    palaces: c.palaces.map((p) => {
      const b = branchIndex(p.branch.id);
      const isAux = (id: StarId): boolean => Object.hasOwn(c.aux.order, id);
      const majors = new Set<StarId>(p.majors);
      return {
        branch: p.branch.id,
        stem: p.stem.id,
        palace: p.palace.id,
        isMing: p.isMing,
        isShen: p.isShen,
        majorStars: p.stars.filter((id) => majors.has(id)).map((id) => star(id, b)),
        auxStars: p.stars.filter((id) => !majors.has(id) && isAux(id)).map((id) => star(id, b)),
        miscStars: p.stars.filter((id) => !majors.has(id) && !isAux(id)).map((id) => star(id, b)),
        isEmpty: p.isEmpty,
        borrowedFromBranch: p.borrowedFromOrder === undefined ? null : c.palaces[p.borrowedFromOrder]!.branch.id,
        decadal: { startAge: p.decadal.startAge, endAge: p.decadal.endAge },
        sanfang: sanfangOf(b),
      };
    }),
  };
}

/** asOf 字串（已通過 contracts 的格式檢查）→ Ymd；超出曆法資料表範圍回 null（呼叫端回 400 指向 asOf） */
export function asOfInRange(s: string): Ymd | null {
  const [year, month, day] = s.split("-").map(Number) as [number, number, number];
  const n = daysFromCivil(year, month, day);
  if (n < daysFromCivil(...CALENDAR_RANGE.first) || n > daysFromCivil(...CALENDAR_RANGE.last)) return null;
  return { year, month, day };
}

const TAIPEI_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" });

/** 「今天」的唯一換算：把一個時間點換成台灣日期與其農曆年。讀時鐘的一方（端點）只讀一次，再把結果往下傳。 */
export function taipeiToday(at: Date): { ymd: string; asOf: Ymd; lunarYear: number } {
  const ymd = TAIPEI_DATE.format(at);
  const [year, month, day] = ymd.split("-").map(Number) as [number, number, number];
  const asOf = { year, month, day };
  return { ymd, asOf, lunarYear: solarToLunar(asOf).year };
}

/** 流年可選範圍（農曆年序號，含頭尾）：出生那一年起最多 120 年，止於曆法表最後一年之前。toTimeLayers 與 AI 的 chart-view 共用這一個決定點。 */
export function yearRangeOf(birthLunarYear: number): { min: number; max: number } {
  return { min: birthLunarYear, max: Math.min(birthLunarYear + 119, CALENDAR_RANGE.last[0] - 1) };
}

export function toTimeLayers(c: NatalChart, asOf: Ymd | undefined): TimeLayersDto {
  if (asOf === undefined) return { kind: "needs-as-of", field: "asOf" };
  const lunar = solarToLunar(asOf);
  const now = natalAsOf(c, asOf);
  // 大限、童限、流年只看農曆年；月、日、時辰給 asOf 當天（時辰取子時），流月以下不暴露
  const h = horoscope(c, { year: lunar.year, month: lunar.month, isLeapMonth: lunar.isLeap, day: lunar.day, hourBranchIndex: 0 });
  const starBranch = (id: StarId): BranchId | null => c.palaces.find((p) => p.stars.includes(id))?.branch.id ?? null;
  const transforms = (l: StemLayer): Transforms =>
    SIHUA.map((s) => ({ sihua: s.id, star: l.transforms[s.id], palaceBranch: starBranch(l.transforms[s.id]) }));
  const stemId = (l: StemLayer): StemId => STEMS[l.stemIndex]!.id;
  const range = h.decadalIndex >= 0 ? c.decadal.sequence[h.decadalIndex]! : null;
  const layerOfYear = (year: number) => {
    const y = horoscope(c, { year, month: 1, isLeapMonth: false, day: 1, hourBranchIndex: 0 });
    return {
      year,
      nominalAge: year - c.basis.lunarYear + 1,
      stem: stemId(y.yearly),
      branch: branchIdAt(y.yearly.branchIndex),
      transforms: transforms(y.yearly),
      decadalIndex: y.decadalIndex >= 0 ? y.decadalIndex : null,
      childhood: y.childhood === null ? null : { palaceBranch: branchIdAt(y.childhood.branchIndex), stem: stemId(y.childhood), transforms: transforms(y.childhood) },
    };
  };
  // 大限層直接由宮干與四化表取（不經 horoscope 的年份查詢）：後段大限的起始年可能已超出曆法表，但大限本身仍要給
  const decadals = c.decadal.sequence.map((d, index) => {
    const p = c.palaces[d.order]!;
    const stemIdx = stemIndex(p.stem.id);
    const byStar = natalSihua(stemIdx);
    const inv = {} as Record<string, StarId>;
    for (const [star, sh] of Object.entries(byStar)) inv[sh as string] = star as StarId;
    return {
      index,
      palaceBranch: p.branch.id,
      startAge: d.startAge,
      endAge: d.endAge,
      startYear: c.basis.lunarYear + d.startAge - 1,
      stem: p.stem.id,
      transforms: transforms({ stemIndex: stemIdx, transforms: inv as StemLayer["transforms"] }),
    };
  });
  const yearRange = yearRangeOf(c.basis.lunarYear);
  const years = [];
  for (let y = yearRange.min; y <= yearRange.max; y++) years.push(layerOfYear(y));
  return {
    kind: "resolved",
    asOf: { year: asOf.year, month: asOf.month, day: asOf.day },
    lunarYear: lunar.year,
    nominalAge: now.nominalAge,
    decadal:
      h.decadal === null || range === null
        ? null
        : { index: h.decadalIndex, palaceBranch: branchIdAt(h.decadal.branchIndex), startAge: range.startAge, endAge: range.endAge, startYear: h.decadal.startYear, stem: stemId(h.decadal), transforms: transforms(h.decadal) },
    childhood: h.childhood === null ? null : { palaceBranch: branchIdAt(h.childhood.branchIndex), stem: stemId(h.childhood), transforms: transforms(h.childhood) },
    yearly: { year: lunar.year, stem: stemId(h.yearly), branch: branchIdAt(h.yearly.branchIndex), transforms: transforms(h.yearly) },
    decadals,
    yearRange,
    years,
  };
}

export interface ComputeInput {
  birth: BirthInput;
  profile: ChartProfileId;
  asOf?: Ymd;
}

/** 整條排盤管線：出生資料 → chartFromBirth → DTO。引擎的例外照樣往上丟（由呼叫端記 log、回固定文案）。 */
export function computeChart(input: ComputeInput): ComputeChartResponse {
  const r = chartFromBirth(input.birth, input.profile);
  if (r.kind === "needs-overlap-choice") {
    return {
      kind: "needs-overlap-choice",
      field: "birth.time.overlap",
      options: [
        { overlap: "earlier", utcOffsetMinutes: r.earlier.offsetMinutes, standard: { ...r.earlier.standard } },
        { overlap: "later", utcOffsetMinutes: r.later.offsetMinutes, standard: { ...r.later.standard } },
      ],
    };
  }
  if (r.kind === "needs-input-fix") {
    return {
      kind: "needs-input-fix",
      reason: r.reason,
      field: fixFieldOf(r.reason, "birth"),
      gap: r.gap === undefined ? null : { from: { ...r.gap.from }, to: { ...r.gap.to }, before: r.gap.before, after: r.gap.after },
    };
  }
  const chart = toChartDto(r);
  const timeLayers = toTimeLayers(r.chart, input.asOf);
  return { kind: "chart", chart, timeLayers, overview: buildOverviewSkeleton(chart, timeLayers) };
}

/** 注入用的型別：controller 透過 token 拿到它，測試的故障注入入口可以換掉（見 test/fault-entry.ts）。 */
export type ComputeChart = typeof computeChart;
