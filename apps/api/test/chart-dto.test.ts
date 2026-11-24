// 命盤 DTO 與引擎輸出的一致性：1,000 張固定種子抽出的命盤（兩個設定組、公曆／民國／農曆、台灣鐘點／時辰支、
// 各種閏月口徑與晚子時規則、有無 asOf），逐欄比對 DTO 與引擎。
//
// 能走不同路徑比對的欄位就走不同路徑，避免「DTO 與測試用同一個函式，錯也一起錯」：
//   - 亮度：DTO 由 brightnessOf 取 7 級 id；這裡用差分工具用的 brightnessUpstream（上游原字元）反查 domain
//   - 生年四化：DTO 取 chart.sihua；這裡用 sihuaUpstream（上游原字元）反查，並反向確認每個生年四化都恰好出現一次
//   - 大限：DTO 取 horoscope；這裡用 natalAsOf（as-of 關卡驗過的另一個函式）的大限宮位比對
//   - 星的分組：三組合起來必須依序等於引擎的 palace.stars
import { chartDtoSchema, computeChartResponseSchema, displayedBrightnessId, timeLayersSchema, type ChartDto } from "@ziwei/contracts";
import {
  ALL_BRIGHTNESSES,
  BRANCHES,
  GENDERS,
  LATE_ZISHI_RULES,
  LEAP_MONTH_POLICIES,
  PALACE_NAMES,
  SIHUA,
  STEMS,
  TAIWAN_CITIES,
  byUpstream,
  branchIndex,
  type BranchId,
  type StarId,
  type StemId,
} from "@ziwei/domain";
import { CALENDAR_RANGE, brightnessUpstream, chartFromBirth, horoscope, natalAsOf, sihuaUpstream, solarToLunar, type BirthInput, type Ymd } from "@ziwei/engine";
import { V4_LEVEL_TABLE, V4_TONE_TABLE } from "@ziwei/knowledge";
import { describe, expect, it } from "vitest";
import { buildChartContext, natalView } from "../src/agent/chart-view.ts";
import { validTimeLayer } from "../src/agent/ui-state.ts";
import { computeChart, yearRangeOf } from "../src/charts/chart-dto.ts";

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

const CHARTS_WANTED = 1_000;
const SEED = 20_261_124;

interface Sample {
  birth: BirthInput;
  profile: "upstream" | "taiwan";
  asOf?: Ymd;
}

function* samples(): Generator<Sample> {
  const rnd = mulberry32(SEED);
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  for (;;) {
    const gYear = int(1900, 2100);
    const year: BirthInput["year"] =
      rnd() < 0.25 ? (gYear >= 1912 ? { calendar: "minguo", era: "minguo", year: gYear - 1911 } : { calendar: "minguo", era: "before-minguo", year: 1912 - gYear }) : { calendar: "gregorian", year: gYear };
    const date: BirthInput["date"] = rnd() < 0.35 ? { calendar: "lunar", month: int(1, 12), day: int(1, 30), isLeapMonth: rnd() < 0.3 } : { calendar: "solar", month: int(1, 12), day: int(1, 31) };
    const time: BirthInput["time"] =
      rnd() < 0.5
        ? { kind: "branch", hourBranchIndex: int(0, 11) }
        : { kind: "taiwan-clock", hour: int(0, 23), minute: int(0, 59), cityId: pick(TAIWAN_CITIES).id, ...(rnd() < 0.2 ? { overlap: pick(["earlier", "later"] as const) } : {}) };
    const birth: BirthInput = {
      year,
      date,
      time,
      gender: pick(GENDERS).id,
      ...(rnd() < 0.5 ? { leapMonthPolicy: pick(LEAP_MONTH_POLICIES).id } : {}),
      ...(rnd() < 0.3 ? { lateZishi: pick(LATE_ZISHI_RULES).id } : {}),
    };
    const asOf = rnd() < 0.8 ? { year: int(1900, 2100), month: int(1, 12), day: int(1, 28) } : undefined;
    yield { birth, profile: rnd() < 0.5 ? "upstream" : "taiwan", ...(asOf ? { asOf } : {}) };
  }
}

/** 四柱比對用干支名（引擎的 Sexagenary.name 是另一條路徑：直接由六十甲子序號組出） */
const pillarName = (p: { stem: StemId; branch: BranchId }): string => STEMS.find((x) => x.id === p.stem)!.name + BRANCHES.find((x) => x.id === p.branch)!.name;

function expectChartMatchesEngine(dto: ChartDto, s: Sample, label: string): void {
  const r = chartFromBirth(s.birth, s.profile);
  if (r.kind !== "chart") throw new Error(`${label}：引擎沒排出盤`);
  const c = r.chart;
  expect(chartDtoSchema.safeParse(dto).success, label).toBe(true);
  expect(dto.profile, label).toBe(s.profile);
  expect(PALACE_NAMES[dto.palaceNaming], label).toEqual(r.palaceNames);
  expect([dto.wuxingJu, dto.mingZhu, dto.shenZhu, dto.yinyangGender], label).toEqual([c.frame.wuxingJu.id, c.frame.mingZhu.id, c.frame.shenZhu.id, c.frame.yinyangGender.id]);
  expect(dto.birth.solarDate, label).toEqual(r.birthDate);
  expect(dto.birth.chartDate, label).toEqual({ year: c.input.year, month: c.input.month, day: c.input.day });
  expect(dto.birth.hourBranch, label).toBe(BRANCHES[c.input.hourBranchIndex]!.id);
  expect(dto.birth.lunarDate, label).toEqual({ year: c.calendar.lunar.raw.year, month: c.calendar.lunar.raw.month, day: c.calendar.lunar.raw.day, isLeapMonth: c.calendar.lunar.raw.isLeap });
  expect(dto.birth.clock === null, label).toBe(r.clock === undefined);
  if (r.clock) expect(dto.birth.clock?.utcOffsetMinutes, label).toBe(r.clock.reading.offsetMinutes);
  for (const kind of ["solarTerm", "lunar"] as const) {
    const engine = kind === "solarTerm" ? c.calendar.solarTermPillars : c.calendar.lunarPillars;
    for (const k of ["year", "month", "day", "hour"] as const) {
      expect(pillarName(dto.fourPillars[kind][k]), `${label} 四柱 ${kind}.${k}`).toBe(engine[k].name);
    }
  }

  const sihuaSeen = new Map<StarId, string>();
  expect(dto.palaces, label).toHaveLength(12);
  c.palaces.forEach((p, i) => {
    const d = dto.palaces[i]!;
    const where = `${label} 宮序 ${i}`;
    const b = branchIndex(p.branch.id);
    expect([d.branch, d.stem, d.palace, d.isMing, d.isShen, d.isEmpty], where).toEqual([p.branch.id, p.stem.id, p.palace.id, p.isMing, p.isShen, p.isEmpty]);
    expect(d.decadal, where).toEqual({ startAge: p.decadal.startAge, endAge: p.decadal.endAge });
    expect(d.borrowedFromBranch, where).toBe(p.borrowedFromOrder === undefined ? null : c.palaces[p.borrowedFromOrder]!.branch.id);
    if (d.isEmpty) expect(branchIndex(d.borrowedFromBranch!), where).toBe((b + 6) % 12);
    // 三方四正：不走引擎的 sanFang，直接用地支序位移驗（對宮 +6、三合 +4／+8）；空宮借的就是對宮
    expect(d.sanfang, where).toEqual({ opposite: BRANCHES[(b + 6) % 12]!.id, trines: [BRANCHES[(b + 4) % 12]!.id, BRANCHES[(b + 8) % 12]!.id] });
    if (d.isEmpty) expect(d.sanfang.opposite, where).toBe(d.borrowedFromBranch);
    // 星曜落宮：三組依序合起來等於引擎的 stars；主星組等於引擎的 majors；分組依引擎的 aux／misc
    const all = [...d.majorStars, ...d.auxStars, ...d.miscStars];
    expect(all.map((x) => x.id).sort(), where).toEqual([...p.stars].sort());
    expect(d.majorStars.map((x) => x.id), where).toEqual([...p.majors]);
    for (const x of d.auxStars) expect(Object.hasOwn(c.aux.order, x.id), `${where} ${x.id} 不是輔煞星`).toBe(true);
    for (const x of d.miscStars) expect(Object.hasOwn(c.misc.order, x.id), `${where} ${x.id} 不是雜曜`).toBe(true);
    expect(d.auxStars.map((x) => x.id), where).toEqual(p.stars.filter((id) => Object.hasOwn(c.aux.order, id) && !p.majors.includes(id)));
    expect(d.miscStars.map((x) => x.id), where).toEqual(p.stars.filter((id) => Object.hasOwn(c.misc.order, id)));
    for (const x of all) {
      const up = brightnessUpstream(x.id, b);
      expect(x.brightnessUpstream, `${where} ${x.id} 上游亮度`).toBe(up.brightnessRaw === undefined ? null : byUpstream.brightness.require(up.brightnessRaw).id);
      const h = sihuaUpstream(c.sihua, x.id).siHua;
      expect(x.natalSihua, `${where} ${x.id} 生年四化`).toBe(h === undefined || h === "" ? null : byUpstream.sihua.require(h).id);
      if (x.natalSihua) sihuaSeen.set(x.id, x.natalSihua);
      const tone = V4_TONE_TABLE[x.id];
      const level = V4_LEVEL_TABLE[x.id];
      expect(x.brightnessV4, `${where} ${x.id} v4 亮度`).toEqual(tone === undefined && level === undefined ? null : { tone: tone?.[b] ?? "unobserved", level: level?.[b] ?? "unobserved" });
    }
  });
  expect(Object.fromEntries(sihuaSeen), `${label} 生年四化（反向）`).toEqual({ ...c.sihua });
}

function expectTimeLayersMatchEngine(t: unknown, s: Sample, label: string): void {
  const r = chartFromBirth(s.birth, s.profile);
  if (r.kind !== "chart") throw new Error(label);
  const c = r.chart;
  const layers = timeLayersSchema.parse(t);
  if (s.asOf === undefined) {
    expect(layers, label).toEqual({ kind: "needs-as-of", field: "asOf" });
    return;
  }
  if (layers.kind !== "resolved") throw new Error(`${label}：有 asOf 卻沒有時間層`);
  const now = natalAsOf(c, s.asOf);
  const lunar = solarToLunar(s.asOf);
  const h = horoscope(c, { year: lunar.year, month: lunar.month, isLeapMonth: lunar.isLeap, day: lunar.day, hourBranchIndex: 0 });
  expect(layers.nominalAge, label).toBe(now.nominalAge);
  expect(layers.lunarYear, label).toBe(lunar.year);
  // 大限：用 natalAsOf（另一條驗過的路徑）比對所在宮位
  expect(layers.decadal?.index ?? -1, label).toBe(now.decadalIndex);
  expect(layers.decadal?.palaceBranch ?? null, label).toBe(now.decadalOrder === null ? null : c.palaces[now.decadalOrder]!.branch.id);
  const starBranch = (id: StarId): string | null => c.palaces.find((p) => p.stars.includes(id))?.branch.id ?? null;
  const expectLayer = (got: { stem: string; transforms: { sihua: string; star: string; palaceBranch: string | null }[] }, want: { stemIndex: number; transforms: Readonly<Record<string, StarId>> }, what: string): void => {
    expect(got.stem, `${label} ${what} 天干`).toBe(STEMS[want.stemIndex]!.id);
    expect(got.transforms, `${label} ${what} 四化`).toEqual(SIHUA.map((x) => ({ sihua: x.id, star: want.transforms[x.id], palaceBranch: starBranch(want.transforms[x.id]!) })));
  };
  if (h.decadal) {
    expect(layers.decadal?.startYear, label).toBe(h.decadal.startYear);
    expectLayer(layers.decadal!, h.decadal, "大限");
  }
  expect(layers.childhood === null, label).toBe(h.childhood === null);
  if (h.childhood) {
    expect(layers.childhood!.palaceBranch, label).toBe(BRANCHES[h.childhood.branchIndex]!.id);
    expectLayer(layers.childhood!, h.childhood, "童限");
  }
  expect(layers.yearly.branch, label).toBe(BRANCHES[h.yearly.branchIndex]!.id);
  expectLayer(layers.yearly, h.yearly, "流年");

  // 全部大限：12 筆，序號、區間、宮位、宮干依本命盤；起始年在曆法表內時，再逐限對 horoscope 的大限層（天干與四化）
  expect(layers.decadals, label).toHaveLength(12);
  layers.decadals.forEach((d, i) => {
    const seq = c.decadal.sequence[i]!;
    const where = `${label} 第 ${i} 限`;
    expect([d.index, d.startAge, d.endAge, d.startYear, d.palaceBranch, d.stem], where).toEqual([i, seq.startAge, seq.endAge, c.basis.lunarYear + seq.startAge - 1, c.palaces[seq.order]!.branch.id, c.palaces[seq.order]!.stem.id]);
    if (d.startYear <= yearRangeOf(c.basis.lunarYear).max) {
      const hd = horoscope(c, { year: d.startYear, month: 1, isLeapMonth: false, day: 1, hourBranchIndex: 0 }).decadal;
      expect(hd, where).not.toBeNull();
      expectLayer(d, hd!, `${where}`);
    }
  });
  // 流年範圍與逐年：years 必須恰好是 min..max 每一年（少一年這裡就紅，訊息指出是哪一年）
  expect(layers.yearRange, label).toEqual(yearRangeOf(c.basis.lunarYear));
  const have = new Set(layers.years.map((y) => y.year));
  for (let y = layers.yearRange.min; y <= layers.yearRange.max; y++) expect(have.has(y), `${label} 流年 ${y} 不在 years`).toBe(true);
  expect(layers.years, `${label} years 的筆數與順序`).toHaveLength(layers.yearRange.max - layers.yearRange.min + 1);
  for (const y of layers.years) {
    const hy = horoscope(c, { year: y.year, month: 1, isLeapMonth: false, day: 1, hourBranchIndex: 0 });
    expect(y.nominalAge, `${label} 流年 ${y.year}`).toBe(y.year - c.basis.lunarYear + 1);
    expect(y.branch, `${label} 流年 ${y.year}`).toBe(BRANCHES[hy.yearly.branchIndex]!.id);
    expectLayer(y, hy.yearly, `流年 ${y.year}`);
    expect(y.decadalIndex, `${label} 流年 ${y.year} 大限`).toBe(hy.decadalIndex >= 0 ? hy.decadalIndex : null);
    expect(y.childhood === null, `${label} 流年 ${y.year} 童限`).toBe(hy.childhood === null);
    if (hy.childhood) expectLayer(y.childhood!, hy.childhood, `流年 ${y.year} 童限`);
  }
}

describe("命盤 DTO 與引擎一致（固定種子）", () => {
  it(`${CHARTS_WANTED} 張盤的星曜落宮、亮度、四化、時間層與引擎完全一致；排不出盤的結果也與引擎一致`, () => {
    const counts = { chart: 0, "needs-overlap-choice": 0, "needs-input-fix": 0, withAsOf: 0, childhood: 0, decadal: 0, upstream: 0, taiwan: 0, clock: 0, empty: 0 };
    let n = 0;
    for (const s of samples()) {
      if (counts.chart >= CHARTS_WANTED) break;
      if (++n > CHARTS_WANTED * 3) throw new Error(`抽了 ${n} 組只排出 ${counts.chart} 張`);
      const label = `#${n} ${JSON.stringify(s)}`;
      const res = computeChart(s);
      expect(computeChartResponseSchema.safeParse(res).success, label).toBe(true);
      counts[res.kind]++;
      const r = chartFromBirth(s.birth, s.profile);
      expect(res.kind, label).toBe(r.kind);
      if (res.kind === "needs-input-fix" && r.kind === "needs-input-fix") expect(res.reason, label).toBe(r.reason);
      if (res.kind === "needs-overlap-choice" && r.kind === "needs-overlap-choice") {
        expect(res.options.map((o) => o.utcOffsetMinutes), label).toEqual([r.earlier.offsetMinutes, r.later.offsetMinutes]);
      }
      if (res.kind !== "chart") continue;
      counts[s.profile]++;
      if (res.chart.birth.clock) counts.clock++;
      if (res.chart.palaces.some((p) => p.isEmpty)) counts.empty++;
      if (s.asOf) counts.withAsOf++;
      if (res.timeLayers.kind === "resolved" && res.timeLayers.childhood) counts.childhood++;
      if (res.timeLayers.kind === "resolved" && res.timeLayers.decadal) counts.decadal++;
      expectChartMatchesEngine(res.chart, s, label);
      expectTimeLayersMatchEngine(res.timeLayers, s, label);
    }
    // 母體涵蓋度：每一類都要真的被抽到，否則上面的比對可能根本沒跑到那條路
    expect(counts.chart).toBe(CHARTS_WANTED);
    for (const k of ["needs-input-fix", "upstream", "taiwan", "clock", "empty", "withAsOf", "decadal"] as const) expect(counts[k], `${k} ${JSON.stringify(counts)}`).toBeGreaterThan(50);
    console.info(`[chart-dto] 抽了 ${n} 組：${JSON.stringify(counts)}`);
  }, 60_000); // 1,000 張盤，單獨約 1.4 秒；整套平行跑時會超過 vitest 預設的 5 秒
});

describe("AI 讀盤的亮度與畫面同一套表", () => {
  // 守的錯：畫面改顯示 v4 表後，read_chart 仍給上游表，AI 說「廟」、盤上寫「陷」
  it("natalView 每顆星的亮度＝命盤 DTO 經 displayedBrightnessId 的結果；而且兩套表不同的格子真的有被抽到", () => {
    const names = new Map<string, string>(ALL_BRIGHTNESSES.map((b) => [b.id, b.name]));
    let compared = 0;
    let differs = 0;
    for (const s of samples()) {
      if (compared >= 3_000) break;
      const res = computeChart(s);
      if (res.kind !== "chart") continue;
      const built = buildChartContext("c", s.birth, s.profile);
      if (built.kind !== "ok") throw new Error("排得出 DTO 卻建不出 ChartContext");
      const view = natalView(built.ctx) as { 十二宮: { 星曜: { id: StarId; 亮度?: string }[] }[] };
      res.chart.palaces.forEach((d, i) => {
        const byId = new Map(view.十二宮[i]!.星曜.map((x) => [x.id, x.亮度]));
        for (const x of [...d.majorStars, ...d.auxStars, ...d.miscStars]) {
          const id = displayedBrightnessId(x);
          expect(byId.get(x.id), `${x.id}`).toBe(id === null ? undefined : names.get(id));
          if (id !== displayedBrightnessId(x, "upstream")) differs++;
          compared++;
        }
      });
    }
    expect(compared).toBeGreaterThan(1_000);
    expect(differs, "兩套表不同的格子一個都沒抽到，這個測試分不出用的是哪一套").toBeGreaterThan(0);
  });
});

describe("時間層：UI 可選的每個值 DTO 都有資料", () => {
  const timeLayersOf = (birth: BirthInput) => {
    const res = computeChart({ birth, profile: "taiwan", asOf: { year: 2026, month: 11, day: 24 } });
    if (res.kind !== "chart" || res.timeLayers.kind !== "resolved") throw new Error("排不出盤");
    const built = buildChartContext("c", birth, "taiwan");
    if (built.kind !== "ok") throw new Error("建不出 ChartContext");
    return { layers: res.timeLayers, ctx: built.ctx };
  };
  const birthOf = (year: number): BirthInput => ({ year: { calendar: "gregorian", year }, date: { calendar: "solar", month: 6, day: 15 }, time: { kind: "branch", hourBranchIndex: 4 }, gender: "male" });

  // 守的錯：validTimeLayer 放行的值，前端換層時 DTO 查不到（畫面空白）
  it.each([1950, 1990, 2005, 2015, 2026])("%i 年生：validTimeLayer 接受的每個大限序號與流年，DTO 都查得到；範圍外一律拒絕", (year) => {
    const { layers, ctx } = timeLayersOf(birthOf(year));
    for (let i = -1; i <= ctx.decadalCount; i++) {
      const ok = validTimeLayer(ctx, { layer: "decadal", decadalIndex: i }) !== null;
      expect(ok, `${year} 大限 ${i}`).toBe(i >= 0 && i < 12);
      if (ok) expect(layers.decadals[i], `${year} 大限 ${i} 在 DTO 沒資料`).toBeDefined();
    }
    for (let y = ctx.yearRange.min - 2; y <= ctx.yearRange.max + 2; y++) {
      const ok = validTimeLayer(ctx, { layer: "yearly", year: y }) !== null;
      expect(ok, `${year} 流年 ${y}`).toBe(y >= ctx.yearRange.min && y <= ctx.yearRange.max);
      if (ok) expect(layers.years.some((x) => x.year === y), `${year} 流年 ${y} 在 DTO 沒資料`).toBe(true);
    }
    expect(ctx.yearRange).toEqual(layers.yearRange);
  });

  // 邊界：2015 年生，後段流年超出曆法表。年被截在曆法表最後一年之前；大限 12 筆仍都在，且超出範圍的大限沒有對應的流年
  it("2015 年生：years 止於曆法表最後一年之前，decadals 仍是 12 筆", () => {
    const { layers } = timeLayersOf(birthOf(2015));
    const last = CALENDAR_RANGE.last[0] - 1;
    expect(layers.yearRange).toEqual({ min: 2015, max: last });
    expect(layers.years.at(-1)!.year).toBe(last);
    expect(layers.years.length).toBeLessThan(120);
    expect(layers.decadals).toHaveLength(12);
    expect(layers.decadals.at(-1)!.startYear).toBeGreaterThan(last);
    expect(layers.years.some((y) => y.year === layers.decadals.at(-1)!.startYear)).toBe(false);
  });
});
