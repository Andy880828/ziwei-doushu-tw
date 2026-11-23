// 渲染器：只用整數事實（FactView.has）與渲染書，產生一個主題的渲染行。純函式，不讀時鐘、不做 IO。
//
// 文字全部來自渲染書（parts、const／switch 的值、values 的星名宮名四化亮度、run 的括號與分隔字），
// 本檔不含任何斷語文字（test/render.test.ts 檢查本目錄沒有中日韓文字）。
import { PALACES, SIHUA, STAR_IDS, STEMS, STARS, TOPICS, type StarId, type TopicId } from "@ziwei/domain";
import { MAJOR_IDS, SINGLE_ROLES, V4_SHA, tryFactId } from "../facts/vocabulary.ts";
import type { DnfNames, PickExpr, RefExpr, RenderBook, RenderGenerator, RenderValues, RunExpr, SelectSpec, SlotExpr } from "./book.ts";
import { STAR_ORDER_BY_STEM } from "./order.ts";

/** 事實查詢：這個事實（整數 id）在不在目前的盤＋主題上。 */
export interface FactView {
  has(id: number): boolean;
}

/** 編譯後的 DNF：每個合取項是文字陣列，id ≥ 0＝有這個事實，~id（負數）＝沒有。 */
export type Dnf = readonly Int32Array[];

const factIdOrThrow = (name: string): number => {
  const id = tryFactId(name);
  if (id === undefined) throw new Error(`渲染書引用了字典裡沒有的事實：${name}（渲染書與事實字典版本不一致）`);
  return id;
};

export function compileDnf(d: DnfNames): Dnf {
  return d.map((term) => Int32Array.from(term, (n) => (n.startsWith("!") ? ~factIdOrThrow(n.slice(1)) : factIdOrThrow(n))));
}

export function evalDnf(d: Dnf, v: FactView): boolean {
  for (const term of d) {
    let ok = true;
    for (let i = 0; i < term.length; i++) {
      const l = term[i]!;
      if (l >= 0 ? !v.has(l) : v.has(~l)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

// ── 宮位事實表（模組載入時查好；字典沒有的組合是 -1） ──

const NP = PALACES.length;
const fid = (n: string): number => tryFactId(n) ?? -1;
const SI: ReadonlyMap<StarId, number> = new Map(STAR_IDS.map((s, i) => [s, i]));
const P_STAR = PALACES.map((p) => STAR_IDS.map((s) => fid(`p.${p.id}.star.${s}`)));
const P_EMPTY = PALACES.map((p) => fid(`p.${p.id}.empty`));
const P_HUA = PALACES.map((p) => STAR_IDS.map((s) => SIHUA.map((h) => fid(`p.${p.id}.hua.${s}.${h.id}`))));
const P_TONE = PALACES.map((p) => STAR_IDS.map((s) => (["bright", "dim"] as const).map((t) => fid(`p.${p.id}.v4tone.${s}.${t}`))));
const LEVEL_IDS = ["miao", "wang", "de", "li", "ping", "bu", "xian", "xianIdle"] as const;
const P_LEVEL = PALACES.map((p) => STAR_IDS.map((s) => LEVEL_IDS.map((l) => fid(`p.${p.id}.v4bright.${s}.${l}`))));
const C_YSTEM = STEMS.map((s) => fid(`c.ystem.${s.id}`));
const ROLE_OFFSET: ReadonlyMap<string, number> = new Map(SINGLE_ROLES.map((r) => [r.id, r.offset]));
const MAJOR_SET: ReadonlySet<StarId> = new Set(MAJOR_IDS);
const KILL_SET: ReadonlySet<StarId> = new Set(V4_SHA);
const JI = SIHUA.findIndex((h) => h.id === "ji");
/** 對宮（宮名序 ±6；宮名序與宮序方向相反，±6 相同） */
const opposite = (pi: number): number => (pi + 6) % NP;

// ── 編譯 ──

type PreparedRef = { fixed: number } | { where: Int32Array };
export interface PreparedRun {
  refs: PreparedRef[];
  pick: PickExpr;
  pickSet: ReadonlySet<StarId> | null;
  huaOf: number;
  index: number;
  hua: boolean;
  mark: RunExpr["mark"];
  sep: string;
}
export type PreparedSlot =
  | { kind: "const"; value: string }
  | { kind: "switch"; cases: { when: Dnf; value: string }[] }
  | { kind: "run"; run: PreparedRun };

export interface PreparedGenerator {
  id: number;
  family: string;
  topic: TopicId;
  parts: readonly string[];
  slots: PreparedSlot[];
  presence: Dnf;
  select?: SelectSpec;
}

export interface PreparedBook {
  values: RenderValues;
  generators: readonly PreparedGenerator[];
  /** 主題 → 該主題的產生器 */
  byTopic: Readonly<Record<TopicId, readonly PreparedGenerator[]>>;
}

function prepareRef(r: RefExpr, topic: TopicId): PreparedRef {
  if ("role" in r) {
    const tp = PALACES.findIndex((p) => p.id === TOPICS.find((t) => t.id === topic)!.palace);
    const off = ROLE_OFFSET.get(r.role);
    if (off === undefined) throw new Error(`不認得的角色：${r.role}`);
    return { fixed: (((tp - off) % NP) + NP) % NP };
  }
  if ("palace" in r) {
    const pi = PALACES.findIndex((p) => p.id === r.palace);
    if (pi < 0) throw new Error(`不認得的宮：${r.palace}`);
    return { fixed: pi };
  }
  return { where: Int32Array.from(PALACES, (p) => factIdOrThrow(`p.${p.id}.${r.where}`)) };
}

export function prepareSlot(s: SlotExpr, topic: TopicId): PreparedSlot {
  if (s.kind === "const") return s;
  if (s.kind === "switch") return { kind: "switch", cases: s.cases.map((c) => ({ when: compileDnf(c.when), value: c.value })) };
  const r = s.run;
  const pick = r.pick;
  const pickSet = typeof pick === "object" && "set" in pick ? new Set(pick.set) : typeof pick === "object" && "star" in pick ? new Set([pick.star]) : null;
  const huaOf = typeof pick === "object" && "huaOf" in pick ? SIHUA.findIndex((h) => h.id === pick.huaOf) : -1;
  return { kind: "run", run: { refs: r.refs.map((x) => prepareRef(x, topic)), pick, pickSet, huaOf, index: r.index ?? -1, hua: r.hua, mark: r.mark, sep: r.sep } };
}

export function prepareBook(book: RenderBook): PreparedBook {
  if (book.version !== 2) throw new Error(`渲染書版本不支援：${String(book.version)}`);
  const generators = book.generators.map((g: RenderGenerator): PreparedGenerator => {
    if (g.parts.length !== g.slots.length + 1) throw new Error(`產生器 ${g.id} 的 parts 與 slots 數量對不上`);
    if (g.select && !(Number.isInteger(g.select.rank) && Number.isInteger(g.select.cap) && g.select.cap > 0)) throw new Error(`產生器 ${g.id} 的 select 不合法`);
    const out: PreparedGenerator = { id: g.id, family: g.family, topic: g.topic, parts: g.parts, slots: g.slots.map((s) => prepareSlot(s, g.topic)), presence: compileDnf(g.presence) };
    if (g.select) out.select = g.select;
    return out;
  });
  const byTopic = Object.fromEntries(TOPICS.map((t) => [t.id, generators.filter((g) => g.topic === t.id)])) as Record<TopicId, PreparedGenerator[]>;
  return { values: book.values, generators, byTopic };
}

// ── 渲染 ──

function picks(run: PreparedRun, s: StarId, src: number, v: FactView): boolean {
  const p = run.pick;
  if (p === "major" || p === "eff") return MAJOR_SET.has(s);
  if (p === "minor") return !MAJOR_SET.has(s);
  const si = SI.get(s)!;
  if (p === "hua" || p === "majorHua") return (p === "hua" || MAJOR_SET.has(s)) && P_HUA[src]![si]!.some((id) => id >= 0 && v.has(id));
  if (p === "kill") return KILL_SET.has(s) || (P_HUA[src]![si]![JI]! >= 0 && v.has(P_HUA[src]![si]![JI]!));
  if (run.huaOf >= 0) {
    const id = P_HUA[src]![si]![run.huaOf]!;
    return id >= 0 && v.has(id);
  }
  return run.pickSet!.has(s);
}

export function renderRun(run: PreparedRun, values: RenderValues, v: FactView): string {
  const stem = C_YSTEM.findIndex((id) => id >= 0 && v.has(id));
  if (stem < 0) throw new Error("事實裡沒有年干（c.ystem.*）");
  const order = STAR_ORDER_BY_STEM[stem]!;
  const out: string[] = [];
  for (const ref of run.refs) {
    const palaces: number[] = [];
    if ("fixed" in ref) palaces.push(ref.fixed);
    else for (let pi = 0; pi < NP; pi++) if (v.has(ref.where[pi]!)) palaces.push(pi);
    for (const pi of palaces) {
      const src = run.pick === "eff" && v.has(P_EMPTY[pi]!) ? opposite(pi) : pi;
      for (const s of order) {
        const si = SI.get(s)!;
        if (!v.has(P_STAR[src]![si]!) || !picks(run, s, src, v)) continue;
        let text = values.star[s];
        if (run.hua) {
          const hi = P_HUA[src]![si]!.findIndex((id) => id >= 0 && v.has(id));
          if (hi >= 0) text += values.hua[SIHUA[hi]!.id];
        }
        if (run.mark) {
          let word: string | undefined;
          if (run.mark.by === "tone") {
            const ti = P_TONE[src]![si]!.findIndex((id) => id >= 0 && v.has(id));
            if (ti >= 0) word = values.tone[ti === 0 ? "bright" : "dim"];
          } else {
            const li = P_LEVEL[src]![si]!.findIndex((id) => id >= 0 && v.has(id));
            if (li >= 0) word = values.level[LEVEL_IDS[li]!];
          }
          if (word !== undefined) text += run.mark.open + word + run.mark.close;
        }
        out.push(text);
      }
    }
  }
  if (run.index >= 0) return out[run.index] ?? "";
  return out.join(run.sep);
}

export type RenderResult = { ok: true; text: string } | { ok: false; error: string };

/** 一個產生器的一行（呼叫端先確認 presence 成立）。switch 沒有任何一個值成立時回報錯誤，不猜。 */
export function renderGenerator(g: PreparedGenerator, values: RenderValues, v: FactView): RenderResult {
  let text = g.parts[0]!;
  for (let i = 0; i < g.slots.length; i++) {
    const s = g.slots[i]!;
    let val: string;
    if (s.kind === "const") val = s.value;
    else if (s.kind === "run") val = renderRun(s.run, values, v);
    else {
      const c = s.cases.find((x) => evalDnf(x.when, v));
      if (!c) return { ok: false, error: `產生器 ${g.id} 第 ${i} 個槽位沒有成立的值` };
      val = c.value;
    }
    text += val + g.parts[i + 1]!;
  }
  return { ok: true, text };
}

export interface RenderedLine {
  generator: number;
  result: RenderResult;
  /** 清單選句的候選：自然條件成立，但還要由呼叫端用 selectInList 依清單上限決定去留 */
  select?: SelectSpec;
}

/**
 * 一個主題的全部渲染行（依產生器序）。出現條件不成立的產生器不出行。
 * 帶 select 的行是候選：清單裡還有內容單元（不在渲染書），上限要等整份讀本的行都到齊才能判，所以這裡不判。
 */
export function renderTopic(book: PreparedBook, topic: TopicId, v: FactView): RenderedLine[] {
  const out: RenderedLine[] = [];
  for (const g of book.byTopic[topic]) {
    if (!evalDnf(g.presence, v)) continue;
    const line: RenderedLine = { generator: g.id, result: renderGenerator(g, book.values, v) };
    if (g.select) line.select = g.select;
    out.push(line);
  }
  return out;
}

/** 清單裡的一行：已經確定出現的（cap = null）或選句候選（cap = 上限）。 */
export interface ListEntry {
  group: string;
  rank: number;
  cap: number | null;
}

/**
 * 清單上限：同一 group 依 rank 由小到大，候選在「前面已保留的行數 < cap」時保留；cap = null 的行一定保留。
 * 保留的行（不論哪一種）都佔一個名額。回傳與輸入同序的保留與否。同 group 同 rank 視為錯誤（次序必須是全序）。
 */
export function selectInList(entries: readonly ListEntry[]): boolean[] {
  const idx = entries.map((_, i) => i).sort((a, b) => {
    const x = entries[a]!, y = entries[b]!;
    return x.group < y.group ? -1 : x.group > y.group ? 1 : x.rank - y.rank;
  });
  const keep = new Array<boolean>(entries.length).fill(false);
  let group: string | null = null, rank = 0, count = 0;
  for (const i of idx) {
    const e = entries[i]!;
    if (e.group !== group) {
      group = e.group;
      count = 0;
    } else if (e.rank === rank) throw new Error(`清單 ${e.group} 有兩行的次序相同：${e.rank}`);
    rank = e.rank;
    if (e.cap === null || count < e.cap) {
      keep[i] = true;
      count++;
    }
  }
  return keep;
}

/** 由 domain 填 values 的星名、宮名（上游簡體名）；四化、亮度的字由呼叫端（管線）從資料給。 */
export function domainNames(): Pick<RenderValues, "star" | "palace"> {
  return {
    star: Object.fromEntries(STAR_IDS.map((s) => [s, STARS[s].upstream])) as RenderValues["star"],
    palace: Object.fromEntries(PALACES.map((p) => [p.id, p.upstream])) as RenderValues["palace"],
  };
}
