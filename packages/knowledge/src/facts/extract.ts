// 事實抽取：本命盤＋asOf → 整數事實 id 的集合（全盤一組、13 個主題各一組）。純函式，不讀時鐘。
//
// 執行期不組字串：模組載入時把「局部事實 → 各宮、各主題角色的全域 id」先查成整數表，
// 抽取時只做查表與去重。名稱與 id 的對應全由 vocabulary.ts 決定（單一決定點）。
import {
  BRANCHES, GENDERS, PALACES, SIHUA, STAR_IDS, STEMS, TOPICS, WUXING_JU, YINYANG_GENDERS, branchIndex,
  type SihuaId, type StarId, type TopicId,
} from "@ziwei/domain";
import { detectMainPatterns, detectQuanshu, natalAsOf, type NatalChart, type Ymd } from "@ziwei/engine";
import {
  COUNT_MAX, COUNT_SETS, COUNT_SET_IDS, FACT_COUNT, GROUP_ROLES, LOCALS, MAJOR_COMBOS, MAJOR_IDS, SINGLE_ROLES,
  comboName, countLocals, factId, huaLocals, isSingleOnlyLocal, isStarPattern, starAtBranchLocals, tryFactId,
} from "./vocabulary.ts";

/** 一張盤的事實：chart 是 c.*、p.*、g.*；topics 是各主題的 t.<主題>.*。每組內不重複、未排序。 */
export interface ChartFacts {
  chart: Int32Array;
  topics: Readonly<Record<TopicId, Int32Array>>;
}

// ── 模組載入時建表 ──

const NLOC = LOCALS.length;
const LOCAL: ReadonlyMap<string, number> = new Map(LOCALS.map((l, i) => [l, i]));
const loc = (l: string): number => {
  const i = LOCAL.get(l);
  if (i === undefined) throw new Error(`局部事實不在 LOCALS：${l}`);
  return i;
};
const locs = (ls: readonly string[]): Int32Array => Int32Array.from(ls, loc);

const NB = BRANCHES.length;
const NH = SIHUA.length;
const STAR_INDEX: ReadonlyMap<StarId, number> = new Map(STAR_IDS.map((s, i) => [s, i]));
const HUA_INDEX: ReadonlyMap<SihuaId, number> = new Map(SIHUA.map((h, i) => [h.id, i]));
const PALACE_INDEX: ReadonlyMap<string, number> = new Map(PALACES.map((p, i) => [p.id, i]));

/** (星, 地支) → 局部事實 */
const SAB: Int32Array[] = STAR_IDS.flatMap((s) => Array.from({ length: NB }, (_, b) => locs(starAtBranchLocals(s, b))));
/** (星, 化) → 局部事實；不會有的組合是 undefined */
const HUA: (Int32Array | undefined)[] = STAR_IDS.flatMap((s) => SIHUA.map((h) => (LOCAL.has(`hua.${s}.${h.id}`) ? locs(huaLocals(s, h.id)) : undefined)));
const COMBO: ReadonlyMap<string, { combo: number; borrow: number; eff: number }> = new Map(
  MAJOR_COMBOS.map((c) => [c, { combo: loc(`combo.${c}`), borrow: loc(`borrow.${c}`), eff: loc(`effcombo.${c}`) }]),
);
const EFF: Int32Array = Int32Array.from(STAR_IDS, (s) => (MAJOR_IDS.includes(s) ? loc(`eff.${s}`) : -1));
const BRANCH_LOC: Int32Array = Int32Array.from(BRANCHES, (b) => loc(`branch.${b.id}`));
const L_EMPTY = loc("empty"), L_SHEN = loc("shen"), L_CUR = loc("cur"), L_SHAMAX = loc("shamax"), L_HUAMAJOR = loc("huamajor");
const IS_MAJOR: Uint8Array = Uint8Array.from(STAR_IDS, (s) => (MAJOR_IDS.includes(s) ? 1 : 0));

const NSET = COUNT_SET_IDS.length;
/** 計數集合 × n → 局部事實（eq<n>、ge1…ge<n>） */
const COUNT_LOC: Int32Array[][] = COUNT_SET_IDS.map((id) => Array.from({ length: COUNT_MAX[id] + 1 }, (_, n) => locs(countLocals(id, n))));
/** 星 → 屬於哪些計數集合（位元；只含 COUNT_SETS 的星曜集合，化忌另計） */
const SET_MASK: Int32Array = Int32Array.from(STAR_IDS, (s) => COUNT_SETS.reduce((m, set, i) => ((set.stars as readonly StarId[]).includes(s) ? m | (1 << i) : m), 0));
const KILL = COUNT_SETS.findIndex((s) => s.id === "kill");
const WITH_JI_MASK = COUNT_SETS.reduce((m, s, i) => (s.withJi ? m | (1 << i) : m), 0);
const HUA_SET = COUNT_SETS.length; // COUNT_SET_IDS 裡 hua 的位置，其後依序是 hua_<化>
const JI = HUA_INDEX.get("ji")!;

/** (宮, 局部) → p.<宮>.<局部> */
const P_MAP = new Int32Array(PALACES.length * NLOC);
PALACES.forEach((p, pi) => LOCALS.forEach((l, li) => (P_MAP[pi * NLOC + li] = factId(`p.${p.id}.${l}`))));

const ROLE_IDS = [...SINGLE_ROLES.map((r) => r.id), ...GROUP_ROLES.map((r) => r.id)];
/** (主題, 角色) → 局部 → t.<主題>.<角色>.<局部>；多宮角色不收的局部是 -1 */
const T_MAP: Int32Array[][] = TOPICS.map((t) =>
  ROLE_IDS.map((r, ri) => {
    const single = ri < SINGLE_ROLES.length;
    return Int32Array.from(LOCALS, (l) => (single || !isSingleOnlyLocal(l) || l.startsWith("n.") ? factId(`t.${t.id}.${r}.${l}`) : -1));
  }),
);
const TOPIC_PALACE: Int32Array = Int32Array.from(TOPICS, (t) => PALACE_INDEX.get(t.palace)!);
const GROUP_MEMBERS: Int32Array[] = GROUP_ROLES.map((g) => Int32Array.from(g.members, (m) => SINGLE_ROLES.findIndex((r) => r.id === m)));
const ROLE_OFFSET: Int32Array = Int32Array.from(SINGLE_ROLES, (r) => r.offset);

const idsOf = <T extends { id: string }>(items: readonly T[], prefix: string): ReadonlyMap<string, number> => new Map(items.map((x) => [x.id, factId(`${prefix}${x.id}`)]));
const C_GENDER = idsOf(GENDERS, "c.gender.");
const C_YY = idsOf(YINYANG_GENDERS, "c.yy.");
const C_JU = idsOf(WUXING_JU, "c.ju.");
const C_YSTEM = idsOf(STEMS, "c.ystem.");
const C_YBRANCH = idsOf(BRANCHES, "c.ybranch.");
const C_HOUR: Int32Array = Int32Array.from(BRANCHES, (b) => factId(`c.hour.${b.id}`));
const C_MING = idsOf(BRANCHES, "c.ming.");
const C_MINGZHU: Int32Array = Int32Array.from(STAR_IDS, (s) => factId(`c.mingzhu.${s}`));
const C_SHENZHU: Int32Array = Int32Array.from(STAR_IDS, (s) => factId(`c.shenzhu.${s}`));
const C_HUA: Int32Array = Int32Array.from({ length: STAR_IDS.length * NH }, (_, i) => tryFactId(`c.hua.${STAR_IDS[Math.floor(i / NH)]}.${SIHUA[i % NH]!.id}`) ?? -1);
const C_CUR: Int32Array = Int32Array.from(PALACES, (p) => factId(`c.cur.${p.id}`));
const C_CUR_NONE = factId("c.cur.none");
const C_CUR_EMPTY = factId("c.cur.empty"), C_CUR_MAJOR = factId("c.cur.major"), C_LUMA = factId("c.luma"), C_MAKONG = factId("c.makong");
const C_HUABRANCH: Int32Array = Int32Array.from({ length: SIHUA.length * BRANCHES.length }, (_, i) => factId(`c.huabranch.${SIHUA[Math.floor(i / BRANCHES.length)]!.id}.${BRANCHES[i % BRANCHES.length]!.id}`));
const KONG4: ReadonlySet<StarId> = new Set(COUNT_SETS.find((x) => x.id === "kong4")!.stars);
const C_SHAMAX_N: Int32Array = Int32Array.from({ length: COUNT_MAX.kill + 1 }, (_, n) => factId(`c.shamax.n.eq${n}`));
const C_SHAMAX_BRANCH: Int32Array = Int32Array.from(BRANCHES, (b) => factId(`c.shamax.branch.${b.id}`));
const C_SHAMAX_FIRST: Int32Array = Int32Array.from(BRANCHES, (b) => factId(`c.shamax.first.${b.id}`));
const C_SHAMAX_SECOND: Int32Array = Int32Array.from(BRANCHES, (b) => factId(`c.shamax.second.${b.id}`));
/** 地支序（子=0）→ 從寅起算的序（寅=0…丑=11）：c.shamax.first／second 的排法 */
const FROM_YIN = (b: number): number => (b + 10) % 12;
const C_SHAMAX_TOP: Int32Array = Int32Array.from({ length: PALACES.length + 1 }, (_, n) => (n === 0 ? -1 : factId(`c.shamax.top.eq${n}`)));

// ── 抽取時的工作區（模組層級重用，避免每次配置；抽取是同步的，不會重入） ──

const stamp = new Int32Array(FACT_COUNT);
let epoch = 0;
let buf = new Int32Array(1 << 14);
let len = 0;
function begin(): void {
  if (++epoch === 0x7fffffff) {
    stamp.fill(0);
    epoch = 1;
  }
  len = 0;
}
function emit(id: number): void {
  if (id < 0 || stamp[id] === epoch) return;
  stamp[id] = epoch;
  if (len === buf.length) {
    const next = new Int32Array(buf.length * 2);
    next.set(buf);
    buf = next;
  }
  buf[len++] = id;
}
const take = (): Int32Array => buf.slice(0, len);

const MAX_LOCAL_PER_PALACE = 1024;
const codes = new Int32Array(12 * MAX_LOCAL_PER_PALACE);
const codeLen = new Int32Array(12);
const counts = new Int32Array(12 * NSET);
const sums = new Int32Array(NSET);
const palaceOfOrder = new Int32Array(12);
const orderOfPalace = new Int32Array(12);

function push(o: number, c: number): void {
  codes[o * MAX_LOCAL_PER_PALACE + codeLen[o]!++] = c;
}
function pushAll(o: number, cs: Int32Array): void {
  for (let i = 0; i < cs.length; i++) push(o, cs[i]!);
}
function comboOf(majors: readonly StarId[]): { combo: number; borrow: number; eff: number } {
  const c = COMBO.get(comboName(majors));
  if (!c) throw new Error(`主星組合不在字典裡：${comboName(majors)}`);
  return c;
}

/**
 * 抽出一張本命盤的全部事實。asOf 是「現在」的民用日期（時區換算由呼叫端先做完），只影響 cur 類事實。
 * 「有效主星」：本宮有主星就是本宮主星；空宮時借對宮主星（eff、effcombo、borrow）。
 * 「shamax」：全盤 kill 數（V4_SHA＋化忌星）最多的宮，並列時每一宮都算；c.shamax.n／top 記最大數與並列宮數，
 * c.shamax.branch.<地支> 記這些宮所在的地支，c.shamax.first／second 記其中依「寅起」地支序的第 1、2 個
 * （最大數為 0 時這些都不發，只發 c.shamax.n.eq0）。
 */
export function extractFacts(chart: NatalChart, asOf: Ymd): ChartFacts {
  const P = chart.palaces;
  if (P.length !== 12) throw new RangeError(`命盤應有 12 宮，實際 ${P.length}`);
  const cur = natalAsOf(chart, asOf);
  // 第一輪：每宮的局部事實與計數
  counts.fill(0);
  for (let o = 0; o < 12; o++) {
    const p = P[o]!;
    codeLen[o] = 0;
    const pi = PALACE_INDEX.get(p.palace.id)!;
    palaceOfOrder[o] = pi;
    orderOfPalace[pi] = o;
    const b = branchIndex(p.branch.id);
    const cb = o * NSET;
    let huaMajor = false;
    for (const s of p.stars) {
      const si = STAR_INDEX.get(s)!;
      pushAll(o, SAB[si * NB + b]!);
      let mask = SET_MASK[si]!;
      const h = chart.sihua[s];
      if (h !== undefined) {
        const hi = HUA_INDEX.get(h)!;
        pushAll(o, HUA[si * NH + hi]!);
        counts[cb + HUA_SET]!++;
        counts[cb + HUA_SET + 1 + hi]!++;
        if (hi === JI) mask |= WITH_JI_MASK;
        if (IS_MAJOR[si]) huaMajor = true;
      }
      for (let k = 0; mask !== 0; k++, mask >>>= 1) if (mask & 1) counts[cb + k]!++;
    }
    let eff: readonly StarId[];
    if (p.isEmpty) {
      push(o, L_EMPTY);
      eff = P[p.borrowedFromOrder!]!.majors;
      if (eff.length > 0) push(o, comboOf(eff).borrow);
    } else {
      eff = p.majors;
      push(o, comboOf(eff).combo);
    }
    if (eff.length > 0) {
      push(o, comboOf(eff).eff);
      for (const s of eff) push(o, EFF[STAR_INDEX.get(s)!]!);
    }
    if (huaMajor) push(o, L_HUAMAJOR);
    push(o, BRANCH_LOC[b]!);
    if (p.isShen) push(o, L_SHEN);
    if (o === cur.decadalOrder) push(o, L_CUR);
  }
  let killMax = 0, killTop = 0;
  for (let o = 0; o < 12; o++) killMax = Math.max(killMax, counts[o * NSET + KILL]!);
  for (let o = 0; o < 12; o++) {
    if (counts[o * NSET + KILL] === killMax) {
      killTop++;
      if (killMax > 0) push(o, L_SHAMAX);
    }
  }

  // 全盤：c.*、p.*、g.*
  begin();
  const f = chart.frame;
  emit(C_GENDER.get(chart.input.gender)!);
  emit(C_YY.get(f.yinyangGender.id)!);
  emit(C_JU.get(f.wuxingJu.id)!);
  emit(C_YSTEM.get(chart.basis.yearPillar.stem.id)!);
  emit(C_YBRANCH.get(chart.basis.yearPillar.branch.id)!);
  emit(C_HOUR[chart.input.hourBranchIndex]!);
  emit(C_MING.get(f.mingBranch.id)!);
  emit(C_MINGZHU[STAR_INDEX.get(f.mingZhu.id)!]!);
  emit(C_SHENZHU[STAR_INDEX.get(f.shenZhu.id)!]!);
  for (const [s, h] of Object.entries(chart.sihua) as [StarId, SihuaId][]) emit(C_HUA[STAR_INDEX.get(s)! * NH + HUA_INDEX.get(h)!]!);
  for (let o = 0; o < 12; o++) {
    const p = P[o]!;
    let ma = false, lu = false, kong = false;
    for (const s of p.stars) {
      const h = chart.sihua[s];
      if (h !== undefined) emit(C_HUABRANCH[HUA_INDEX.get(h)! * BRANCHES.length + branchIndex(p.branch.id)]!);
      if (s === "tianma") ma = true;
      if (s === "lucun" || h === "lu") lu = true;
      if (KONG4.has(s)) kong = true;
    }
    if (ma && lu) emit(C_LUMA);
    if (ma && kong) emit(C_MAKONG);
  }
  if (cur.decadalOrder === null) emit(C_CUR_NONE);
  else {
    emit(P[cur.decadalOrder]!.isEmpty ? C_CUR_EMPTY : C_CUR_MAJOR);
    emit(C_CUR[palaceOfOrder[cur.decadalOrder]!]!);
    emit(factId(`c.cur.start.${chart.decadal.sequence[cur.decadalIndex]!.startAge}`));
  }
  emit(C_SHAMAX_N[killMax]!);
  if (killMax > 0) {
    emit(C_SHAMAX_TOP[killTop]!);
    const tied: number[] = [];
    for (let o = 0; o < 12; o++) if (counts[o * NSET + KILL] === killMax) tied.push(branchIndex(P[o]!.branch.id));
    for (const b of tied) emit(C_SHAMAX_BRANCH[b]!);
    tied.sort((a, b) => FROM_YIN(a) - FROM_YIN(b));
    emit(C_SHAMAX_FIRST[tied[0]!]!);
    if (tied.length > 1) emit(C_SHAMAX_SECOND[tied[1]!]!);
  }
  for (const e of detectMainPatterns(chart)) {
    if (e.kind !== "main") continue;
    emit(factId(isStarPattern(e.id) ? `g.${e.id}.${e.star!}` : `g.${e.id}`));
  }
  const q = detectQuanshu(chart);
  for (const hit of q.dinggui) emit(factId(`g.q.dinggui.${hit.no}`));
  for (const hit of q.dingfu) emit(factId(`g.q.dingfu.${hit.no}`));
  for (const hit of q.dingpin) emit(factId(`g.q.dingpin.${hit.no}`));
  for (let o = 0; o < 12; o++) {
    const base = palaceOfOrder[o]! * NLOC;
    const c0 = o * MAX_LOCAL_PER_PALACE;
    for (let i = 0; i < codeLen[o]!; i++) emit(P_MAP[base + codes[c0 + i]!]!);
    for (let k = 0; k < NSET; k++) {
      const cs = COUNT_LOC[k]![counts[o * NSET + k]!]!;
      for (let i = 0; i < cs.length; i++) emit(P_MAP[base + cs[i]!]!);
    }
  }
  const chartSet = take();

  // 各主題
  const topics = {} as Record<TopicId, Int32Array>;
  for (let t = 0; t < TOPICS.length; t++) {
    begin();
    const self = orderOfPalace[TOPIC_PALACE[t]!]!;
    const maps = T_MAP[t]!;
    for (let r = 0; r < SINGLE_ROLES.length; r++) {
      const o = (self + ROLE_OFFSET[r]!) % 12;
      const m = maps[r]!;
      const c0 = o * MAX_LOCAL_PER_PALACE;
      for (let i = 0; i < codeLen[o]!; i++) emit(m[codes[c0 + i]!]!);
      for (let k = 0; k < NSET; k++) {
        const cs = COUNT_LOC[k]![counts[o * NSET + k]!]!;
        for (let i = 0; i < cs.length; i++) emit(m[cs[i]!]!);
      }
    }
    for (let g = 0; g < GROUP_ROLES.length; g++) {
      const m = maps[SINGLE_ROLES.length + g]!;
      const members = GROUP_MEMBERS[g]!;
      sums.fill(0);
      for (let j = 0; j < members.length; j++) {
        const o = (self + ROLE_OFFSET[members[j]!]!) % 12;
        const c0 = o * MAX_LOCAL_PER_PALACE;
        for (let i = 0; i < codeLen[o]!; i++) emit(m[codes[c0 + i]!]!);
        for (let k = 0; k < NSET; k++) sums[k]! += counts[o * NSET + k]!;
      }
      for (let k = 0; k < NSET; k++) {
        const cs = COUNT_LOC[k]![sums[k]!]!;
        for (let i = 0; i < cs.length; i++) emit(m[cs[i]!]!);
      }
    }
    topics[TOPICS[t]!.id] = take();
  }
  return { chart: chartSet, topics };
}
