// 總覽骨架與引擎的一致性：1,000 張固定種子的盤，逐段逐條比對。
// 預期值走另一條路徑直接由引擎取（NatalChart 的 palaces／majors／sihua、V4 亮度表、horoscope），不呼叫 skeleton 用的 DTO 函式。
import { Catalog, MessageProcessor } from "@a2ui/web_core";
import { OVERVIEW_CATALOG_ID, OVERVIEW_COMPONENTS, OVERVIEW_SECTIONS, computeChartResponseSchema, overviewOperationsSchema, type OverviewFact, type OverviewOperations } from "@ziwei/contracts";
import { BRANCHES, GENDERS, STEMS, TAIWAN_CITIES, TOPICS, type PalaceId, type StarId } from "@ziwei/domain";
import { chartFromBirth, horoscope, natalAsOf, solarToLunar, type BirthInput, type NatalChart, type Ymd } from "@ziwei/engine";
import { V4_LEVEL_TABLE } from "@ziwei/knowledge";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { computeChart } from "../src/charts/chart-dto.ts";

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

interface Sample {
  birth: BirthInput;
  profile: "upstream" | "taiwan";
  asOf?: Ymd;
}
function* samples(): Generator<Sample> {
  const rnd = mulberry32(20_261_125);
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1));
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  for (;;) {
    const birth: BirthInput = {
      year: { calendar: "gregorian", year: int(1900, 2100) },
      date: rnd() < 0.35 ? { calendar: "lunar", month: int(1, 12), day: int(1, 30), isLeapMonth: rnd() < 0.3 } : { calendar: "solar", month: int(1, 12), day: int(1, 31) },
      time: rnd() < 0.5 ? { kind: "branch", hourBranchIndex: int(0, 11) } : { kind: "taiwan-clock", hour: int(0, 23), minute: int(0, 59), cityId: pick(TAIWAN_CITIES).id },
      gender: pick(GENDERS).id,
    };
    const asOf = rnd() < 0.8 ? { year: int(1900, 2100), month: int(1, 12), day: int(1, 28) } : undefined;
    yield { birth, profile: rnd() < 0.5 ? "upstream" : "taiwan", ...(asOf ? { asOf } : {}) };
  }
}

/** 從操作取出 { 段落 → 事實清單 }（保留順序） */
function factsBySection(ops: OverviewOperations): Record<string, OverviewFact[]> {
  const comps = ops[1].updateComponents.components;
  const byId = new Map(comps.map((c) => [c.id, c]));
  const out: Record<string, OverviewFact[]> = {};
  for (const c of comps) {
    if (c.component !== OVERVIEW_COMPONENTS.section) continue;
    out[c.section] = c.children
      .map((id) => byId.get(id)!)
      .filter((k) => k.component === OVERVIEW_COMPONENTS.fact)
      .map((k) => {
        const { id: _id, component: _component, ...f } = k as Record<string, unknown>;
        return f as unknown as OverviewFact;
      });
  }
  return out;
}

const branchIdx = (id: string): number => BRANCHES.findIndex((b) => b.id === id);
const palaceIdOfBranch = (c: NatalChart, idx: number): PalaceId => c.palaces.find((p) => p.branch.id === BRANCHES[idx]!.id)!.palace.id;
const v4Level = (star: StarId, idx: number) => {
  const l = V4_LEVEL_TABLE[star]?.[idx];
  return l === undefined || l === null || (l as string) === "unmarked" || (l as string) === "unobserved" ? null : (l as Exclude<typeof l, "unmarked">);
};

/** 引擎端的預期事實（獨立於 skeleton.ts） */
function expectedFacts(c: NatalChart, s: Sample): Record<string, OverviewFact[]> {
  const out: Record<string, OverviewFact[]> = {};
  for (const sec of OVERVIEW_SECTIONS) {
    if (sec.topic === null) continue;
    const palaceId = TOPICS.find((t) => t.id === sec.topic)!.palace;
    const p = c.palaces.find((x) => x.palace.id === palaceId)!;
    const facts: OverviewFact[] = [];
    const src = p.isEmpty ? c.palaces[p.borrowedFromOrder!]! : p;
    if (p.isEmpty) facts.push({ fact: "empty", palace: p.palace.id, borrowedFrom: src.palace.id });
    for (const star of src.majors) facts.push({ fact: "star", palace: src.palace.id, star, brightness: v4Level(star, branchIdx(src.branch.id)) });
    for (const star of p.stars) {
      const sh = c.sihua[star];
      if (sh !== undefined) facts.push({ fact: "sihua", palace: p.palace.id, star, sihua: sh });
    }
    if (palaceId === "ming") facts.push({ fact: "ju", wuxingJu: c.frame.wuxingJu.id });
    out[sec.id] = facts;
  }
  if (s.asOf) {
    const lunar = solarToLunar(s.asOf);
    const h = horoscope(c, { year: lunar.year, month: lunar.month, isLeapMonth: lunar.isLeap, day: lunar.day, hourBranchIndex: 0 });
    const facts: OverviewFact[] = [
      { fact: "yearPillar", year: lunar.year, nominalAge: natalAsOf(c, s.asOf).nominalAge, stem: STEMS[h.yearly.stemIndex]!.id, branch: BRANCHES[h.yearly.branchIndex]!.id },
      { fact: "yearMing", palace: palaceIdOfBranch(c, h.yearly.branchIndex) },
    ];
    if (h.decadal !== null) {
      const r = c.decadal.sequence[h.decadalIndex]!;
      facts.push({ fact: "yearDecadal", palace: palaceIdOfBranch(c, h.decadal.branchIndex), startAge: r.startAge, endAge: r.endAge });
    }
    for (const sh of ["lu", "quan", "ke", "ji"] as const) {
      const star = h.yearly.transforms[sh];
      const at = c.palaces.find((p) => p.stars.includes(star));
      facts.push({ fact: "yearSihua", sihua: sh, star, palace: at ? at.palace.id : null });
    }
    out.year = facts;
  }
  return out;
}

const BIRTH_1990: BirthInput = { year: { calendar: "gregorian", year: 1990 }, date: { calendar: "solar", month: 1, day: 1 }, time: { kind: "branch", hourBranchIndex: 4 }, gender: "male" };

describe("總覽骨架", () => {
  const CHARTS = 1_000;

  it("1,000 張盤逐段逐條與引擎一致；每一種事實都真的被比對到（空跑防護）", () => {
    let n = 0;
    const mismatches: string[] = [];
    const byFact = new Map<string, number>();
    for (const s of samples()) {
      const r = chartFromBirth(s.birth, s.profile);
      if (r.kind !== "chart") continue;
      const res = computeChart({ birth: s.birth, profile: s.profile, ...(s.asOf ? { asOf: s.asOf } : {}) });
      if (res.kind !== "chart") throw new Error("同一組輸入兩邊結果不同");
      expect(computeChartResponseSchema.safeParse(res).success).toBe(true);
      const got = factsBySection(res.overview);
      const want = expectedFacts(r.chart, s);
      expect(Object.keys(got), `n=${n} 段落`).toEqual(Object.keys(want));
      for (const k of Object.keys(want)) {
        if (JSON.stringify(got[k]) !== JSON.stringify(want[k])) mismatches.push(`n=${n} ${k}`);
        for (const f of want[k]!) byFact.set(f.fact, (byFact.get(f.fact) ?? 0) + 1);
      }
      for (const c of res.overview[1].updateComponents.components) if (c.component === "Section") expect(c.state).toBe("skeleton");
      if (++n >= CHARTS) break;
    }
    expect(n).toBe(CHARTS);
    expect(mismatches).toEqual([]);
    for (const k of ["star", "empty", "sihua", "ju", "yearPillar", "yearMing", "yearDecadal", "yearSihua"]) expect(byFact.get(k) ?? 0, `事實 ${k} 沒被比對到`).toBeGreaterThan(0);
  });

  it("探針：把一格宮位對錯，比對會在那一段變紅，其他段不受影響", () => {
    let s: Sample | undefined;
    let r: ReturnType<typeof chartFromBirth> | undefined;
    for (const x of samples()) {
      r = chartFromBirth(x.birth, x.profile);
      if (r.kind === "chart") {
        s = x;
        break;
      }
    }
    if (!s || !r || r.kind !== "chart") throw new Error("找不到排得出盤的樣本");
    const want = expectedFacts(r.chart, s);
    const bad = structuredClone(want);
    const f = bad.career!.find((x) => x.fact === "star" || x.fact === "empty" || x.fact === "sihua")! as { palace: PalaceId };
    f.palace = f.palace === "ming" ? "fuqi" : "ming";
    expect(JSON.stringify(bad.career)).not.toBe(JSON.stringify(want.career));
    expect(JSON.stringify(bad.wealth)).toBe(JSON.stringify(want.wealth));
  });

  it("asOf 沒給時沒有 year 段、Overview.asOf 是 null；有 asOf 時 year 段只有事實、沒有任何白話元件", () => {
    const withAsOf = computeChart({ birth: BIRTH_1990, profile: "taiwan", asOf: { year: 2026, month: 11, day: 25 } });
    const without = computeChart({ birth: BIRTH_1990, profile: "taiwan" });
    if (withAsOf.kind !== "chart" || without.kind !== "chart") throw new Error("排不出盤");
    const secs = (o: OverviewOperations) => o[1].updateComponents.components.flatMap((c) => (c.component === "Section" ? [c.section] : []));
    expect(secs(withAsOf.overview)).toEqual(OVERVIEW_SECTIONS.map((s) => s.id));
    expect(secs(without.overview)).toEqual(OVERVIEW_SECTIONS.filter((s) => s.id !== "year").map((s) => s.id));
    expect(without.overview[1].updateComponents.components[0]).toMatchObject({ component: "Overview", asOf: null });
    expect(withAsOf.overview[1].updateComponents.components[0]).toMatchObject({ asOf: "2026-11-25" });
    expect(withAsOf.overview[1].updateComponents.components.some((c) => ["Prose", "Keyword", "Point", "Quote"].includes(c.component))).toBe(false);
  });

  it("官方 MessageProcessor 收得下；元件名都在 catalog 裡", () => {
    const res = computeChart({ birth: BIRTH_1990, profile: "taiwan", asOf: { year: 2026, month: 11, day: 25 } });
    if (res.kind !== "chart") throw new Error("排不出盤");
    expect(overviewOperationsSchema.safeParse(res.overview).success).toBe(true);
    const names: string[] = Object.values(OVERVIEW_COMPONENTS);
    const catalog = new Catalog(OVERVIEW_CATALOG_ID, "1.0", names.map((name) => ({ name, schema: z.object({}).passthrough() })) as never);
    const proc = new MessageProcessor([catalog as never]);
    proc.processMessages(res.overview as never);
    const surface = proc.model.getSurface("overview");
    expect(surface).toBeDefined();
    expect([...surface!.componentsModel.entries].map(([id]) => id)).toEqual(res.overview[1].updateComponents.components.map((c) => c.id));
    for (const [, c] of surface!.componentsModel.entries) expect(names, `${c.id} 的型別 ${c.type}`).toContain(c.type);
  });
});
