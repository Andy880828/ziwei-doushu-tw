// 版面模型（P2-3e2）：從全量讀本求出每個主題的「版面節點」、節點次序、多節點成員的佔位條件與空行模型，
// 給圖譜檔的 order／placements／blankAfter／blankPairs。kg 的表只記「出現與否」，讀本的版面不在任何一張表裡，
// 所以這裡另外掃 v4_norm.readings（只讀），每份讀本都排盤抽事實。
//
// 為什麼要「節點」而不是每個成員一個位置（P2-3e 的做法，1990 年只有 1.4% 讀本次序相同）：資料集是依命盤組版的。
//   - 【三方四正联动】本宮、兩個三合、對宮各開一個區塊，星曜說明行（例「✦ **天钺**：…」）依那顆星落在哪個角色宮掛在不同區塊下；
//   - 【四化路径】各化一筆（化星行＋說明行），依化星所在的角色宮、再依宮內星序排；
//   - 同一行會在一份讀本出現兩次（--- 分隔線放在每個 h2 前；雙星同宮段重複列出核心論斷）。
// 所以先把每一行標上「位置脈絡」，同一成員在不同脈絡是不同的候選節點：
//   - 段：最近的 h1／h2（---：後面接的 h1／h2，因為它是下一段的開頭）；
//   - 角色區塊：段內最近一個「頭行」的角色宮。頭行＝星曜槽位只取一個角色宮的渲染行（區塊標題），或取「某一化的星」的渲染行
//     （四化行；角色宮＝化星所在的那一個，另外記化星，讓同一角色宮的兩筆依宮內星序分開）；
//   - 第幾次：同一個（成員, 段, 角色, 星）在讀本裡的第幾次出現。
// 候選節點切得很細，接著在全量的相鄰關係上合併：一個成員的各個候選節點從不同時出現、併成一個之後相鄰關係仍然無環，
// 就併成一個（例：段尾的「◇ **天魁在X**」不管前面是哪個角色宮的四化都排在段尾）。合併先試整個成員，再試同一段內。
// 合併後還有多個節點的成員，每個節點要一個佔位條件：在「這個成員出現的讀本」裡，該節點出現 ⇔ 一個事實成立，或某個成員出現。
// 條件取「全部正例都成立、全部反例都不成立」的單一字面（兩趟掃描：先交集正例、再剔除反例），找不到就記成 fallback 並寫進 notes。
// 次序分裂：靜態次序表達不了「兩個節點的先後依命盤而定」（buildOrder 的衝突對，例：love 的【经典出处】引文依宮內星序排，
// 辛年天魁天钺排在火星之後，其他九個年干在前）。對每個衝突對，在兩者都出現的讀本裡學一個單一字面：
// 它成立 ⇔ 某一種先後（第二趟順便收集）。學到了就把前一個節點的成員多開一個節點放在後一個節點之後，
// 一個節點掛那個字面、另一個當 fallback；學不到就照舊（記進 notes）。
//
// 全部是整數累加、輸出前排序；合併與挑條件都依固定次序（與 worker 完成的先後無關，編譯結果決定性）。
import readline from "node:readline";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { SIHUA, STAR_IDS, TOPICS, type TopicId } from "@ziwei/domain";
import { FACT_COUNT, FactBits, SEQ_END, SEQ_START, SINGLE_ROLES, extractFacts, factName, tryFactId, type ChartFacts } from "@ziwei/knowledge";
import { to as copyTo } from "pg-copy-streams";
import { connect } from "../db.ts";
import { V4_AS_OF, chartOfKey } from "../derive/v4-scan.ts";
import { describeError } from "../log.ts";
import { META, parseIntArray } from "../units/scan.ts";

const NT = TOPICS.length;
const TOPIC_IDX: ReadonlyMap<string, number> = new Map(TOPICS.map((t, i) => [t.id as string, i]));
/** buildOrder／buildBlanks 的鍵位移：節點以主題內的稠密序號（< 2^22）表示 */
const OFF = 2 ** 22;
const SPAN = 2 ** 23;
/** 空行模型的哨兵（輸出時換成 knowledge 的 SEQ_START／SEQ_END） */
const L_START = -(OFF - 1);
const L_END = -(OFF - 2);
const MAX_BLANKS = 7;

export const LINE = { member: 0, blank: 1, gloss: 2, render: 3 } as const;

// ── 候選節點的編碼（48 位元，安全整數）：((((成員+2^22)×2048 ＋ 段)×8 ＋ 角色)×256 ＋ 星)×8 ＋ 第幾次 ──
//   段：h1／h2 的序號×2（---：後面那一段的序號×2＋1）；2047＝「整個成員合併」。角色：0＝無、1–6＝SINGLE_ROLES、7＝頭行找不到角色宮。
//   星：0＝無、1…＝STAR_IDS 序＋1、255＝「同段合併」。
const SEC_ALL = 2047;
const STAR_SEC = 255;
const ROLE_UNKNOWN = 7;
export const MAX_SECTIONS = 1022;
const enc = (m: number, sec: number, role: number, star: number, k: number): number => ((((m + OFF) * 2048 + sec) * 8 + role) * 256 + star) * 8 + k;
export const nodeParts = (n: number): { m: number; sec: number; role: number; star: number; k: number } => {
  const k = n % 8;
  let x = (n - k) / 8;
  const star = x % 256;
  x = (x - star) / 256;
  const role = x % 8;
  x = (x - role) / 8;
  const sec = x % 2048;
  return { m: (x - sec) / 2048 - OFF, sec, role, star, k };
};
const baseOf = (n: number): number => Math.floor(n / 8);

export interface LayoutInit {
  kind: "kg-layout";
  norm: string;
  /** 行 id → LINE */
  lineKind: Uint8Array;
  /** 行 id → META 代碼（成員行；h1／h2／--- 決定段） */
  lineMeta: Uint8Array;
  /** 行 id → 段序號（h1／h2 從 1 起算；其餘 0） */
  secIdx: Int32Array;
  /** 行 id → 渲染單元序（-1＝不是渲染單元） */
  renderIdx: Int32Array;
  nRender: number;
  /** （主題序 × nRender ＋ 渲染單元序）→ 產生器 id（0＝沒有） */
  genOf: Int32Array;
  /** 產生器 id → 頭行的角色宮位元遮罩（SINGLE_ROLES 序；0＝不是頭行） */
  headRoles: Int32Array;
  /** 產生器 id → 頭行取的化（SIHUA 序；-1＝不是四化頭行） */
  headHua: Int8Array;
}

// ── 標記：一份讀本 → 候選節點序列（worker 與單元測試共用） ──

/** 標記需要的事實查詢（c.hua.<星>.<化>、t.<主題>.<角色>.star.<星>） */
export interface LabelFacts {
  has(id: number): boolean;
}
const C_HUA: readonly (readonly number[])[] = STAR_IDS.map((s) => SIHUA.map((h) => tryFactId(`c.hua.${s}.${h.id}`) ?? -1));
const T_STAR: readonly (readonly (readonly number[])[])[] = TOPICS.map((t) => SINGLE_ROLES.map((r) => STAR_IDS.map((s) => tryFactId(`t.${t.id}.${r.id}.star.${s}`) ?? -1)));

export interface Labeled {
  /** 候選節點（空行與〔词义〕不算） */
  nodes: number[];
  /** 每個節點前面的空行數（〔词义〕視為透明）；最後一個值是結尾前的空行數 */
  blanks: number[];
  /** 每個節點前面（與前一個節點之間）有沒有〔词义〕行：有＝前一個節點是段落的結尾（段落切點） */
  glossBefore: boolean[];
  /** 頭行找不到角色宮的次數（必須是 0） */
  unresolved: number;
  /** 沒有產生器的渲染行（必須是 0） */
  unmapped: number;
}

export function labelReading(init: Omit<LayoutInit, "kind" | "norm">, ti: number, ids: readonly number[], facts: LabelFacts): Labeled {
  const nodes: number[] = [], blanks: number[] = [], glossBefore: boolean[] = [];
  let unresolved = 0, unmapped = 0, gloss = false;
  // --- 屬於後面那一段：先由後往前找每一行之後的第一個 h1／h2
  const nextSec = new Int32Array(ids.length);
  for (let i = ids.length - 1, nx = 0; i >= 0; i--) {
    nextSec[i] = nx;
    const id = ids[i]!;
    if (init.lineKind[id] === LINE.member && init.secIdx[id]! > 0) nx = init.secIdx[id]!;
  }
  const occ = new Map<number, number>();
  let sec = 0, role = 0, nb = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    const kind = init.lineKind[id]!;
    if (kind === LINE.blank) {
      nb++;
      continue;
    }
    if (kind === LINE.gloss) {
      gloss = true;
      continue;
    }
    let m = id, star = 0, secF: number;
    if (kind === LINE.render) {
      const g = init.genOf[ti * init.nRender + init.renderIdx[id]!]!;
      if (g <= 0) {
        unmapped++;
        continue;
      }
      m = -g;
      const roles = init.headRoles[g]!;
      if (roles !== 0) {
        const h = init.headHua[g]!;
        if (h < 0) role = 31 - Math.clz32(roles) + 1; // 單一角色宮的區塊標題
        else {
          const s = STAR_IDS.findIndex((_, si) => facts.has(C_HUA[si]![h]!));
          const r = s < 0 ? -1 : SINGLE_ROLES.findIndex((_, ri) => (roles >> ri) & 1 && facts.has(T_STAR[ti]![ri]![s]!));
          if (r < 0) {
            role = ROLE_UNKNOWN;
            unresolved++;
          } else role = r + 1;
          star = s + 1;
        }
      }
      secF = sec * 2;
    } else {
      const meta = init.lineMeta[id]!;
      if (meta === META.h1 || meta === META.h2) {
        sec = init.secIdx[id]!;
        role = 0;
      }
      // --- 是下一段的開頭：段取後面那一段，不帶角色區塊
      secF = meta === META.hr ? nextSec[i]! * 2 + 1 : sec * 2;
    }
    const base = baseOf(enc(m, secF, secF % 2 === 1 ? 0 : role, star, 0));
    const k = occ.get(base) ?? 0;
    if (k > 7) throw new Error(`同一個節點在一份讀本出現超過 8 次（成員 ${m}）`);
    occ.set(base, k + 1);
    if (nb > MAX_BLANKS) throw new Error(`連續空行 ${nb} 超過模型上限 ${MAX_BLANKS}`);
    nodes.push(base * 8 + k);
    blanks.push(nb);
    glossBefore.push(gloss);
    nb = 0;
    gloss = false;
  }
  if (nb > MAX_BLANKS) throw new Error(`連續空行 ${nb} 超過模型上限 ${MAX_BLANKS}`);
  blanks.push(nb);
  return { nodes, blanks, glossBefore, unresolved, unmapped };
}

// ── worker：三趟掃描 ──

/** 第一趟（每主題）：相鄰對、位置、空行、成員出現數、合併群組的同時出現 */
export interface PassAPartial {
  readings: number;
  /** [前, 後, 次數] 攤平（前可以是 L_START 以外的節點） */
  adj: Float64Array[];
  /** [節點, 位置和, 出現讀本數] */
  pos: Float64Array[];
  /** [前（或 L_START）, 後（或 L_END）, 空行數, 次數] */
  blanks: Float64Array[];
  /** [成員, 出現讀本數] */
  members: Float64Array[];
  /** 中間出現過〔词义〕的相鄰對：[前, 後] */
  paraBreaks: Float64Array[];
  /** 兩個以上候選節點同時出現過的群組：整個成員（成員鍵）、同一段（成員鍵×2048＋段） */
  coocMember: Float64Array[];
  coocSec: Float64Array[];
  unresolved: number;
  unmapped: number;
}

/** 第二、三趟的輸入：候選節點 → 最終節點序號，以及要學條件的節點 */
export interface LearnInput {
  /** 每主題：[候選節點, 最終節點序號] 攤平 */
  nodeMap: Float64Array[];
  /** 每主題：最終節點序號 → 要學條件（1）與否 */
  learn: Uint8Array[];
  /** 第三趟：每主題、每個要學的節點的候選字面（遞增）；第二趟是空 */
  cands?: [number, Int32Array][][];
  /** 第二趟：每主題的衝突對（最終節點序號，前＜後＝靜態次序） */
  splits?: [number, number][][];
}
/** 一個衝突對在一年內的統計：兩種先後各自的讀本數、字面交集（null＝沒有這種讀本）與字面聯集 */
export interface SplitStat {
  staticN: number;
  reversedN: number;
  staticInter: Int32Array | null;
  reversedInter: Int32Array | null;
  staticUnion: Int32Array;
  reversedUnion: Int32Array;
}
export interface PassBPartial {
  /** 每主題：[節點, 正例交集] */
  cands: [number, Int32Array][][];
  /** 每主題、每個衝突對（與 LearnInput.splits 同序） */
  splits: SplitStat[][];
}
export interface PassCPartial {
  /** 每主題：[節點, 被反例剔除的候選（與 cands 等長的旗標）] */
  killed: [number, Uint8Array][][];
}

/** 成員字面的編碼：FACT_COUNT ＋ 成員鍵 ＋ 2^22（事實 id 都小於 FACT_COUNT） */
export const memberLit = (m: number): number => FACT_COUNT + m + OFF;

async function* readingsOf(init: LayoutInit, y: number, app: string): AsyncGenerator<{ k: string; ti: number; ids: number[] }> {
  const db = await connect(app);
  try {
    const stream = db.query(copyTo(`COPY (SELECT k, topic, line_ids FROM ${init.norm}.readings WHERE y = ${y} ORDER BY k, topic) TO STDOUT`));
    for await (const row of readline.createInterface({ input: stream, crlfDelay: Infinity })) {
      const a = row.indexOf("\t"), b = row.indexOf("\t", a + 1);
      const ti = TOPIC_IDX.get(row.slice(a + 1, b));
      if (ti === undefined) throw new Error(`未知的主題：${row.slice(a + 1, b)}`);
      yield { k: row.slice(0, a), ti, ids: parseIntArray(row.slice(b + 1), []) };
    }
  } finally {
    await db.end();
  }
}

/** 同一盤只排一次；bits 載入該主題的事實 */
class FactCursor {
  readonly bits = new FactBits();
  private k = "";
  facts: ChartFacts | null = null;
  private topic: TopicId | null = null;
  at(k: string, ti: number): ChartFacts {
    if (this.facts && this.topic) this.bits.unload(this.facts, this.topic);
    if (k !== this.k || !this.facts) {
      this.k = k;
      this.facts = extractFacts(chartOfKey(k), V4_AS_OF);
    }
    this.topic = TOPICS[ti]!.id;
    this.bits.load(this.facts, this.topic);
    return this.facts;
  }
}

const inc = (m: Map<number, number>, k: number, n = 1): void => {
  m.set(k, (m.get(k) ?? 0) + n);
};
const flatMap2 = (m: Map<number, Map<number, number>>): Float64Array => {
  let n = 0;
  for (const x of m.values()) n += x.size;
  const out = new Float64Array(n * 3);
  let i = 0;
  for (const [a, x] of m) for (const [b, c] of x) {
    out[i++] = a;
    out[i++] = b;
    out[i++] = c;
  }
  return out;
};

async function passA(init: LayoutInit, y: number): Promise<PassAPartial> {
  const adj = Array.from({ length: NT }, () => new Map<number, Map<number, number>>());
  const posSum = Array.from({ length: NT }, () => new Map<number, number>());
  const posCnt = Array.from({ length: NT }, () => new Map<number, number>());
  const blanks = Array.from({ length: NT }, () => new Map<number, Map<number, number>>());
  const members = Array.from({ length: NT }, () => new Map<number, number>());
  const coocM = Array.from({ length: NT }, () => new Set<number>());
  const coocS = Array.from({ length: NT }, () => new Set<number>());
  const breaks = Array.from({ length: NT }, () => new Map<number, Set<number>>());
  const fc = new FactCursor();
  let readings = 0, unresolved = 0, unmapped = 0;
  const seenM = new Map<number, number>(), seenS = new Map<number, number>();
  for await (const r of readingsOf(init, y, `ontology-kg-layout-a-${y}`)) {
    readings++;
    fc.at(r.k, r.ti);
    const lab = labelReading(init, r.ti, r.ids, fc.bits);
    unresolved += lab.unresolved;
    unmapped += lab.unmapped;
    const t = r.ti;
    seenM.clear();
    seenS.clear();
    const ms = new Set<number>();
    let prev = L_START;
    lab.nodes.forEach((n, i) => {
      if (i > 0) {
        let x = adj[t]!.get(prev);
        if (!x) adj[t]!.set(prev, (x = new Map()));
        inc(x, n);
        if (lab.glossBefore[i]) {
          let s = breaks[t]!.get(prev);
          if (!s) breaks[t]!.set(prev, (s = new Set()));
          s.add(n);
        }
      }
      let b = blanks[t]!.get(prev);
      if (!b) blanks[t]!.set(prev, (b = new Map()));
      inc(b, n * 8 + lab.blanks[i]!);
      inc(posSum[t]!, n, i);
      inc(posCnt[t]!, n);
      const p = nodeParts(n);
      ms.add(p.m);
      // 合併群組的同時出現：同一成員（或同一成員同一段）出現兩個不同的候選基底
      const vb = baseOf(n);
      const sm = seenM.get(p.m);
      if (sm !== undefined && sm !== vb) coocM[t]!.add(p.m);
      seenM.set(p.m, vb);
      const sk = (p.m + OFF) * 2048 + p.sec;
      const ss = seenS.get(sk);
      if (ss !== undefined && ss !== vb) coocS[t]!.add(sk);
      seenS.set(sk, vb);
      prev = n;
    });
    let b = blanks[t]!.get(prev);
    if (!b) blanks[t]!.set(prev, (b = new Map()));
    // 結尾：後一個是 L_END（以負數 × 8 編進去會和節點撞，所以 L_END 另外用 -1 當鍵）
    inc(b, -1 - lab.blanks[lab.blanks.length - 1]!);
    for (const m of ms) inc(members[t]!, m);
  }
  const blankFlat = blanks.map((m) => {
    let n = 0;
    for (const x of m.values()) n += x.size;
    const out = new Float64Array(n * 4);
    let i = 0;
    for (const [a, x] of m) for (const [key, c] of x) {
      const end = key < 0;
      out[i++] = a;
      out[i++] = end ? L_END : Math.floor(key / 8);
      out[i++] = end ? -1 - key : key % 8;
      out[i++] = c;
    }
    return out;
  });
  return {
    readings,
    adj: adj.map(flatMap2),
    pos: posSum.map((s, t) => {
      const out = new Float64Array(s.size * 3);
      let i = 0;
      for (const [n, v] of s) {
        out[i++] = n;
        out[i++] = v;
        out[i++] = posCnt[t]!.get(n)!;
      }
      return out;
    }),
    blanks: blankFlat,
    members: members.map((m) => Float64Array.from([...m].flat())),
    paraBreaks: breaks.map((m) => Float64Array.from([...m].flatMap(([a, xs]) => [...xs].flatMap((b) => [a, b])))),
    coocMember: coocM.map((s) => Float64Array.from(s)),
    coocSec: coocS.map((s) => Float64Array.from(s)),
    unresolved,
    unmapped,
  };
}

/** 第二、三趟共用：每份讀本的最終節點集合與在場成員 */
async function* finalOf(init: LayoutInit, li: LearnInput, y: number, app: string): AsyncGenerator<{ t: number; nodes: Set<number>; first: Map<number, number>; present: Set<number>; fc: FactCursor }> {
  const maps = li.nodeMap.map((f) => {
    const m = new Map<number, number>();
    for (let i = 0; i < f.length; i += 2) m.set(f[i]!, f[i + 1]!);
    return m;
  });
  const fc = new FactCursor();
  for await (const r of readingsOf(init, y, app)) {
    fc.at(r.k, r.ti);
    const lab = labelReading(init, r.ti, r.ids, fc.bits);
    const nodes = new Set<number>(), present = new Set<number>();
    const first = new Map<number, number>();
    lab.nodes.forEach((n, i) => {
      const f = maps[r.ti]!.get(n);
      if (f === undefined) throw new Error(`${y} 年：候選節點 ${n} 不在第一趟的結果裡（讀本在兩趟之間變了？）`);
      nodes.add(f);
      if (!first.has(f)) first.set(f, i);
      present.add(nodeParts(n).m);
    });
    yield { t: r.ti, nodes, first, present, fc };
  }
}

/** 一份讀本的字面集合（遞增）：該主題的事實與在場成員 */
function litsOf(f: ChartFacts, t: number, present: ReadonlySet<number>): Int32Array {
  const topic = TOPICS[t]!.id;
  const out = new Int32Array(f.chart.length + f.topics[topic].length + present.size);
  out.set(f.chart, 0);
  out.set(f.topics[topic], f.chart.length);
  let i = f.chart.length + f.topics[topic].length;
  for (const m of present) out[i++] = memberLit(m);
  return out.sort();
}
const holds = (bits: FactBits, present: ReadonlySet<number>, lit: number): boolean => (lit < FACT_COUNT ? bits.has(lit) : present.has(lit - FACT_COUNT - OFF));

async function passB(init: LayoutInit, li: LearnInput, y: number): Promise<PassBPartial> {
  const cands = Array.from({ length: NT }, () => new Map<number, Int32Array>());
  const sp = (li.splits ?? []).map((xs) => xs.map(() => ({ staticN: 0, reversedN: 0, staticInter: null as Int32Array | null, reversedInter: null as Int32Array | null, staticU: new Set<number>(), reversedU: new Set<number>() })));
  for await (const r of finalOf(init, li, y, `ontology-kg-layout-b-${y}`)) {
    const learn = li.learn[r.t]!;
    const c = cands[r.t]!;
    let lits: Int32Array | null = null;
    (li.splits?.[r.t] ?? []).forEach(([a, b], i) => {
      const pa = r.first.get(a), pb = r.first.get(b);
      if (pa === undefined || pb === undefined) return;
      lits ??= litsOf(r.fc.facts!, r.t, r.present);
      const x = sp[r.t]![i]!;
      if (pa < pb) {
        x.staticN++;
        x.staticInter = x.staticInter === null ? lits.slice() : intersect(x.staticInter, lits);
        for (const l of lits) x.staticU.add(l);
      } else {
        x.reversedN++;
        x.reversedInter = x.reversedInter === null ? lits.slice() : intersect(x.reversedInter, lits);
        for (const l of lits) x.reversedU.add(l);
      }
    });
    for (const n of r.nodes) {
      if (!learn[n]) continue;
      const cur = c.get(n);
      if (!cur) {
        lits ??= litsOf(r.fc.facts!, r.t, r.present);
        c.set(n, lits.slice());
        continue;
      }
      let w = 0;
      for (let i = 0; i < cur.length; i++) if (holds(r.fc.bits, r.present, cur[i]!)) cur[w++] = cur[i]!;
      if (w < cur.length) c.set(n, cur.slice(0, w));
    }
  }
  const sorted = (u: Set<number>): Int32Array => Int32Array.from(u).sort();
  return {
    cands: cands.map((m) => [...m]),
    splits: sp.map((xs) => xs.map((x): SplitStat => ({ staticN: x.staticN, reversedN: x.reversedN, staticInter: x.staticInter, reversedInter: x.reversedInter, staticUnion: sorted(x.staticU), reversedUnion: sorted(x.reversedU) }))),
  };
}

async function passC(init: LayoutInit, li: LearnInput, y: number, memberOfNode: Int32Array[]): Promise<PassCPartial> {
  // 每主題：成員 → 它要學的節點；反例＝成員在場、節點不在
  const byMember = li.cands!.map((list, t) => {
    const m = new Map<number, { n: number; cand: Int32Array; killed: Uint8Array }[]>();
    for (const [n, cand] of list) {
      const mem = memberOfNode[t]![n]!;
      if (!m.has(mem)) m.set(mem, []);
      m.get(mem)!.push({ n, cand, killed: new Uint8Array(cand.length) });
    }
    return m;
  });
  for await (const r of finalOf(init, li, y, `ontology-kg-layout-c-${y}`)) {
    const bm = byMember[r.t]!;
    for (const m of r.present) {
      const xs = bm.get(m);
      if (!xs) continue;
      for (const x of xs) {
        if (r.nodes.has(x.n)) continue;
        for (let i = 0; i < x.cand.length; i++) if (!x.killed[i] && holds(r.fc.bits, r.present, x.cand[i]!)) x.killed[i] = 1;
      }
    }
  }
  return { killed: byMember.map((m) => [...m.values()].flat().map((x): [number, Uint8Array] => [x.n, x.killed])) };
}

interface Job {
  pass: "a" | "b" | "c";
  y: number;
}
interface WorkerData {
  init: LayoutInit;
  learn?: LearnInput;
  memberOfNode?: Int32Array[];
}

if (!isMainThread && (workerData as Partial<WorkerData> | null)?.init?.kind === "kg-layout") {
  const port = parentPort!;
  const wd = workerData as WorkerData;
  port.on("message", (j: Job) => {
    const run = j.pass === "a" ? passA(wd.init, j.y) : j.pass === "b" ? passB(wd.init, wd.learn!, j.y) : passC(wd.init, wd.learn!, j.y, wd.memberOfNode!);
    (run as Promise<unknown>).then(
      (r) => port.postMessage({ ok: true, r }),
      (e: unknown) => port.postMessage({ ok: false, error: describeError(e) }),
    );
  });
}

/** 依年份平行執行一趟；任何一年失敗就整體失敗。 */
async function runPass<R>(wd: WorkerData, pass: Job["pass"], years: readonly number[], workers: number, onResult: (r: R, y: number) => void, onYear?: (done: number) => void): Promise<void> {
  const queue = [...years];
  const errors: string[] = [];
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(workers, years.length)) }, async () => {
      const w = new Worker(new URL(import.meta.url), { workerData: wd });
      try {
        for (;;) {
          const y = queue.shift();
          if (y === undefined || errors.length > 0) break;
          type Msg = { ok: true; r: R } | { ok: false; error: string };
          const msg = await new Promise<Msg>((resolve) => {
            const onMsg = (m: Msg): void => {
              w.off("error", onErr);
              resolve(m);
            };
            const onErr = (e: Error): void => {
              w.off("message", onMsg);
              resolve({ ok: false, error: describeError(e) });
            };
            w.once("message", onMsg);
            w.once("error", onErr);
            w.postMessage({ pass, y } satisfies Job);
          });
          if (!msg.ok) {
            errors.push(`第 ${pass} 趟 ${y} 年：${msg.error}`);
            break;
          }
          onResult(msg.r, y);
          onYear?.(++done);
        }
      } finally {
        await w.terminate();
      }
    }),
  );
  if (errors.length > 0) throw new Error(`版面掃描失敗：\n${errors.join("\n")}`);
}

// ── 主執行緒 ──

/** 一個主題的版面結果（節點序號＝order 的索引） */
export interface TopicLayout {
  /** 節點 → 成員鍵 */
  order: number[];
  /** 成員 → [節點, 條件]；條件 null＝無條件、number＝字面（事實 id 或 memberLit）、"fallback" */
  placements: [number, [number, number | null | "fallback"][]][];
  blankAfter: [number, number][];
  blankPairs: [number, number, number][];
  /** 段落切點：[前節點, 後節點]（中間沒有空行也算兩段；〔词义〕接在前一段後面） */
  paraBreaks: [number, number][];
}

export interface LayoutResult {
  readings: number;
  topics: TopicLayout[];
  counts: Record<string, number>;
  notes: string[];
}

/**
 * 三趟全量掃描求版面。`need`：每主題規則會用到的成員（資料裡從沒出現過的排在最後，各給一個無條件節點）。
 */
export async function scanLayout(init: LayoutInit, years: readonly number[], workers: number, need: readonly ReadonlySet<number>[], log: (msg: string) => void): Promise<LayoutResult> {
  const counts: Record<string, number> = {};
  const notes: string[] = [];
  // 第一趟
  const adj = Array.from({ length: NT }, () => new Map<number, Map<number, number>>());
  const posSum = Array.from({ length: NT }, () => new Map<number, number>());
  const posCnt = Array.from({ length: NT }, () => new Map<number, number>());
  const blanks = Array.from({ length: NT }, () => new Map<string, number>());
  const memberCnt = Array.from({ length: NT }, () => new Map<number, number>());
  const coocM = Array.from({ length: NT }, () => new Set<number>());
  const coocS = Array.from({ length: NT }, () => new Set<number>());
  const paraBreaks = Array.from({ length: NT }, () => [] as [number, number][]);
  let readings = 0, unresolved = 0, unmapped = 0;
  await runPass<PassAPartial>({ init }, "a", years, workers, (p) => {
    readings += p.readings;
    unresolved += p.unresolved;
    unmapped += p.unmapped;
    for (let t = 0; t < NT; t++) {
      const a = p.adj[t]!;
      for (let i = 0; i < a.length; i += 3) {
        let x = adj[t]!.get(a[i]!);
        if (!x) adj[t]!.set(a[i]!, (x = new Map()));
        inc(x, a[i + 1]!, a[i + 2]!);
      }
      const q = p.pos[t]!;
      for (let i = 0; i < q.length; i += 3) {
        inc(posSum[t]!, q[i]!, q[i + 1]!);
        inc(posCnt[t]!, q[i]!, q[i + 2]!);
      }
      const b = p.blanks[t]!;
      for (let i = 0; i < b.length; i += 4) {
        const k = `${b[i]},${b[i + 1]},${b[i + 2]}`;
        blanks[t]!.set(k, (blanks[t]!.get(k) ?? 0) + b[i + 3]!);
      }
      const mc = p.members[t]!;
      for (let i = 0; i < mc.length; i += 2) inc(memberCnt[t]!, mc[i]!, mc[i + 1]!);
      for (const x of p.coocMember[t]!) coocM[t]!.add(x);
      for (const x of p.coocSec[t]!) coocS[t]!.add(x);
      const pb = p.paraBreaks[t]!;
      for (let i = 0; i < pb.length; i += 2) paraBreaks[t]!.push([pb[i]!, pb[i + 1]!]);
    }
  }, (d) => d % 10 === 0 && log(`版面第一趟 ${d}/${years.length} 年`));
  if (unmapped > 0) throw new Error(`${unmapped} 個渲染行找不到產生器（render-induce 之後讀本或單元變了）`);
  counts.layout_readings = readings;
  counts.layout_head_role_unresolved = unresolved;
  if (unresolved > 0) notes.push(`四化頭行找不到化星所在的角色宮 ${unresolved} 次（這些行的區塊記成「未知」）`);

  // 合併與次序
  const topics: TopicLayout[] = [];
  const nodeMaps: Float64Array[] = [];
  const learnFlags: Uint8Array[] = [];
  const memberOfNode: Int32Array[] = [];
  const roleOfNode: Int8Array[] = [];
  const splitPairs: [number, number][][] = [];
  for (let t = 0; t < NT; t++) {
    const raw = [...posCnt[t]!.keys()].sort((a, b) => a - b);
    const m = mergeNodes(raw, adj[t]!, coocM[t]!, coocS[t]!);
    counts[`layout_nodes_raw_${TOPICS[t]!.id}`] = raw.length;
    counts[`layout_merged_member_${TOPICS[t]!.id}`] = m.mergedMember;
    counts[`layout_merged_sec_${TOPICS[t]!.id}`] = m.mergedSec;
    if (m.cyclicBase) notes.push(`主題 ${TOPICS[t]!.id}：合併前的相鄰關係就有環，沒有做合併`);
    // 最終節點 → 稠密序號（依最終鍵排序，決定性）
    const finals = [...new Set(m.final.values())].sort((a, b) => a - b);
    const dense = new Map(finals.map((f, i) => [f, i]));
    const adjD = new Map<number, number>(), ps = new Map<number, number>(), pc = new Map<number, number>();
    for (const [a, x] of adj[t]!) for (const [b, c] of x) inc(adjD, pairKey(dense.get(m.final.get(a)!)!, dense.get(m.final.get(b)!)!), c);
    for (const [n, c] of posCnt[t]!) {
      const d = dense.get(m.final.get(n)!)!;
      inc(pc, d, c);
      inc(ps, d, posSum[t]!.get(n)!);
    }
    const o = buildOrder(adjD, ps, pc);
    counts[`order_conflicts_${TOPICS[t]!.id}`] = o.conflicts;
    counts[`order_cycle_breaks_${TOPICS[t]!.id}`] = o.cycleBreaks;
    // 規則用到、資料裡沒出現過的成員：排在最後
    const seen = new Set(finals.map((f) => nodeParts(f).m));
    const missing = [...need[t]!].filter((x) => !seen.has(x)).sort((a, b) => a - b);
    if (missing.length > 0) notes.push(`主題 ${TOPICS[t]!.id}：${missing.length} 個成員在讀本裡沒出現過，排在最後`);
    const idxOfDense = new Map<number, number>(o.order.map((d, i) => [d, i]));
    const order = [...o.order.map((d) => nodeParts(finals[d]!).m), ...missing];
    // 次序分裂的候選：衝突對兩邊的成員在 order 裡都只有一個節點（多節點成員已經有佔位條件，不疊加）
    const nodesOfMember = new Map<number, number>();
    for (const m of order) inc(nodesOfMember, m);
    splitPairs.push(
      o.conflictPairs
        .map(([a, b]): [number, number] => {
          const ia = idxOfDense.get(a)!, ib = idxOfDense.get(b)!;
          return ia < ib ? [ia, ib] : [ib, ia];
        })
        .filter(([ia, ib]) => nodesOfMember.get(order[ia]!) === 1 && nodesOfMember.get(order[ib]!) === 1)
        .sort((x, y) => x[0] - y[0] || x[1] - y[1]),
    );
    const nm: number[] = [];
    for (const [n, f] of m.final) nm.push(n, idxOfDense.get(dense.get(f)!)!);
    nodeMaps.push(Float64Array.from(nm));
    // 要學條件的節點：出現的讀本數 < 成員出現的讀本數
    const nodeCnt = new Float64Array(order.length);
    for (const [d, c] of pc) nodeCnt[idxOfDense.get(d)!]! += c;
    const learn = new Uint8Array(order.length);
    const mo = Int32Array.from(order);
    const ro = new Int8Array(order.length);
    o.order.forEach((d, i) => {
      const p = nodeParts(finals[d]!);
      ro[i] = p.sec === SEC_ALL || p.star === STAR_SEC ? 0 : p.role;
      if (nodeCnt[i]! < memberCnt[t]!.get(p.m)!) learn[i] = 1;
    });
    learnFlags.push(learn);
    memberOfNode.push(mo);
    roleOfNode.push(ro);
    // 空行：relabel 到節點序號
    const bl = new Map<number, number>();
    for (const [k, c] of blanks[t]!) {
      const [a, b, nb] = k.split(",").map(Number) as [number, number, number];
      const ia = a === L_START ? L_START : idxOfDense.get(dense.get(m.final.get(a)!)!)!;
      const ib = b === L_END ? L_END : idxOfDense.get(dense.get(m.final.get(b)!)!)!;
      inc(bl, pairKey(ia, ib) * 8 + nb, c);
    }
    const bb = buildBlanks(bl);
    counts[`blank_pair_conflicts_${TOPICS[t]!.id}`] = bb.pairConflicts;
    // 段落切點（中間出現過〔词义〕的相鄰節點），relabel 到節點序號後去重排序
    const nodeIdx = (n: number): number => idxOfDense.get(dense.get(m.final.get(n)!)!)!;
    const pbs = [...new Set(paraBreaks[t]!.map(([a, b]) => `${nodeIdx(a)},${nodeIdx(b)}`))].map((x) => x.split(",").map(Number) as [number, number]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    counts[`para_breaks_${TOPICS[t]!.id}`] = pbs.length;
    topics.push({ order, placements: [], blankAfter: bb.after, blankPairs: bb.pairs, paraBreaks: pbs });
  }

  // 第二、三趟：佔位條件
  const learnInput: LearnInput = { nodeMap: nodeMaps, learn: learnFlags };
  const cands = Array.from({ length: NT }, () => new Map<number, Int32Array | null>());
  const splitStats: SplitStat[][] = splitPairs.map((xs) => xs.map(() => ({ staticN: 0, reversedN: 0, staticInter: null, reversedInter: null, staticUnion: new Int32Array(0), reversedUnion: new Int32Array(0) })));
  const meet = (a: Int32Array | null, b: Int32Array | null): Int32Array | null => (a === null ? b : b === null ? a : intersect(a, b));
  await runPass<PassBPartial>({ init, learn: { ...learnInput, splits: splitPairs }, memberOfNode }, "b", years, workers, (p) => {
    for (let t = 0; t < NT; t++) for (const [n, c] of p.cands[t]!) {
      const cur = cands[t]!.get(n);
      cands[t]!.set(n, cur === undefined ? c : intersect(cur!, c));
    }
    for (let t = 0; t < NT; t++) p.splits[t]!.forEach((x, i) => {
      const cur = splitStats[t]![i]!;
      cur.staticN += x.staticN;
      cur.reversedN += x.reversedN;
      cur.staticInter = meet(cur.staticInter, x.staticInter);
      cur.reversedInter = meet(cur.reversedInter, x.reversedInter);
      cur.staticUnion = union(cur.staticUnion, x.staticUnion);
      cur.reversedUnion = union(cur.reversedUnion, x.reversedUnion);
    });
  }, (d) => d % 10 === 0 && log(`版面第二趟（正例） ${d}/${years.length} 年`));
  const candLists = cands.map((m) => [...m].filter((x): x is [number, Int32Array] => x[1] !== null).sort((a, b) => a[0] - b[0]));
  const killed = candLists.map((l) => new Map(l.map(([n, c]) => [n, new Uint8Array(c.length)])));
  await runPass<PassCPartial>({ init, learn: { ...learnInput, cands: candLists }, memberOfNode }, "c", years, workers, (p) => {
    for (let t = 0; t < NT; t++) for (const [n, k] of p.killed[t]!) {
      const cur = killed[t]!.get(n)!;
      for (let i = 0; i < k.length; i++) if (k[i]) cur[i] = 1;
    }
  }, (d) => d % 10 === 0 && log(`版面第三趟（反例） ${d}/${years.length} 年`));
  let condFact = 0, condMember = 0, condAlways = 0, condFallback = 0;
  for (let t = 0; t < NT; t++) {
    const topic = TOPICS[t]!.id;
    const tl = topics[t]!;
    const byMember = new Map<number, [number, number | null | "fallback"][]>();
    tl.order.forEach((mem, n) => {
      if (!byMember.has(mem)) byMember.set(mem, []);
      byMember.get(mem)!.push([n, null]);
    });
    const candOf = new Map(candLists[t]!);
    for (const [mem, ps] of byMember) {
      for (const p of ps) {
        if (!learnFlags[t]![p[0]]) {
          if (ps.length > 1) condAlways++;
          continue;
        }
        const c = candOf.get(p[0]);
        const k = killed[t]!.get(p[0]);
        const alive = c ? [...c].filter((_, i) => !k![i]) : [];
        if (alive.length === 0) {
          p[1] = "fallback";
          condFallback++;
          notes.push(`主題 ${topic} 成員 ${mem} 的節點 ${p[0]} 找不到佔位條件，記成 fallback`);
          continue;
        }
        p[1] = pickLiteral(alive, topic, roleOfNode[t]![p[0]]!);
        if (p[1] < FACT_COUNT) condFact++;
        else condMember++;
      }
      if (ps.length > 1 || ps.some((p) => p[1] !== null)) tl.placements.push([mem, ps]);
    }
    tl.placements.sort((a, b) => a[0] - b[0]);
  }
  // 次序分裂（見檔頭）：最後才做，因為插入節點會讓後面的節點序號全部位移
  let splitsDone = 0;
  for (let t = 0; t < NT; t++) {
    // 由後往前插，前面的節點序號不受影響
    const plans = splitPairs[t]!.map((pair, i) => ({ pair, st: splitStats[t]![i]! })).sort((x, y) => y.pair[1] - x.pair[1] || y.pair[0] - x.pair[0]);
    for (const { pair: [a, b], st } of plans) {
      const topic = TOPICS[t]!.id;
      const lit = splitLiteral(st);
      if (lit === null) {
        notes.push(`主題 ${topic} 衝突對（節點 ${a}, ${b}）：兩種先後找不到單一字面區分（靜態 ${st.staticN}、相反 ${st.reversedN} 份），維持靜態次序`);
        continue;
      }
      applySplit(topics[t]!, a, b, lit.literal, lit.when);
      splitsDone++;
      notes.push(`主題 ${topic} 次序分裂：成員 ${topics[t]!.order[a]} 在 ${lit.literal < FACT_COUNT ? factName(lit.literal) : `成員 ${lit.literal - FACT_COUNT - OFF} 出現`} 時${lit.when === "static" ? "排在" : "改排在"}成員 ${topics[t]!.order[b]} ${lit.when === "static" ? "之前" : "之後"}（靜態 ${st.staticN}、相反 ${st.reversedN} 份）`);
    }
  }
  counts.layout_order_splits = splitsDone;
  counts.layout_cond_fact = condFact;
  counts.layout_cond_member = condMember;
  counts.layout_cond_always = condAlways;
  counts.layout_cond_fallback = condFallback;
  return { readings, topics, counts, notes };
}

/** 兩個遞增陣列的聯集 */
function union(a: Int32Array, b: Int32Array): Int32Array {
  const out: number[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (j >= b.length || (i < a.length && a[i]! < b[j]!)) out.push(a[i++]!);
    else if (i >= a.length || b[j]! < a[i]!) out.push(b[j++]!);
    else {
      out.push(a[i++]!);
      j++;
    }
  }
  return Int32Array.from(out);
}

/**
 * 衝突對的區分字面：在兩者都出現的讀本裡，它成立 ⇔ 某一種先後。先找「成立 ⇔ 靜態次序」（when＝static），再找「成立 ⇔ 相反」。
 * 事實優先於成員出現（成員出現只是資料上剛好精確，不是組版的理由），同類取編號小的。兩種先後缺一種就不是衝突，回 null。
 */
export function splitLiteral(st: SplitStat): { literal: number; when: "static" | "reversed" } | null {
  if (st.staticN === 0 || st.reversedN === 0) return null;
  const pick = (inter: Int32Array | null, other: Int32Array): number | null => {
    if (inter === null) return null;
    const ban = new Set(other);
    const alive = [...inter].filter((x) => !ban.has(x)).sort((x, y) => Number(x >= FACT_COUNT) - Number(y >= FACT_COUNT) || x - y);
    return alive[0] ?? null;
  };
  const s = pick(st.staticInter, st.reversedUnion);
  if (s !== null) return { literal: s, when: "static" };
  const r = pick(st.reversedInter, st.staticUnion);
  return r === null ? null : { literal: r, when: "reversed" };
}

/**
 * 把節點 a 的成員多開一個節點，放在節點 b 的後面（a＜b）。when＝static：原節點掛字面、新節點是 fallback；reversed 反過來。
 * 新節點的空行與段落切點照抄原節點（它和原節點是同一行，只是位置不同）。
 */
export function applySplit(tl: TopicLayout, a: number, b: number, literal: number, when: "static" | "reversed"): void {
  const at = b + 1;
  const sh = (x: number): number => (x >= at && x < SEQ_START ? x + 1 : x);
  const mem = tl.order[a]!;
  if (tl.placements.some(([m]) => m === mem)) throw new Error(`次序分裂：成員 ${mem} 已經有佔位條件`);
  tl.order.splice(at, 0, mem);
  for (const [, ps] of tl.placements) for (const p of ps) p[0] = sh(p[0]);
  tl.placements.push([mem, when === "static" ? [[a, literal], [at, "fallback"]] : [[a, "fallback"], [at, literal]]]);
  tl.placements.sort((x, y) => x[0] - y[0]);
  tl.blankAfter = tl.blankAfter.map(([p, n]): [number, number] => [sh(p), n]);
  const ba = tl.blankAfter.find(([p]) => p === a);
  if (ba) tl.blankAfter.push([at, ba[1]]);
  tl.blankAfter.sort((x, y) => x[0] - y[0]);
  tl.blankPairs = tl.blankPairs.map(([p, n, c]): [number, number, number] => [sh(p), sh(n), c]);
  for (const [p, n, c] of [...tl.blankPairs]) {
    if (p === a) tl.blankPairs.push([at, n, c]);
    if (n === a) tl.blankPairs.push([p, at, c]);
  }
  tl.blankPairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  tl.paraBreaks = tl.paraBreaks.map(([p, n]): [number, number] => [sh(p), sh(n)]);
  for (const [p, n] of [...tl.paraBreaks]) {
    if (p === a) tl.paraBreaks.push([at, n]);
    if (n === a) tl.paraBreaks.push([p, at]);
  }
  tl.paraBreaks.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
}

/** 兩個遞增陣列的交集 */
function intersect(a: Int32Array, b: Int32Array): Int32Array {
  const out: number[] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i]! < b[j]!) i++;
    else if (a[i]! > b[j]!) j++;
    else {
      out.push(a[i]!);
      i++;
      j++;
    }
  }
  return Int32Array.from(out);
}

/**
 * 佔位條件的挑法（全部候選都在全量資料上精確成立，挑的是「意思最直接」的那個）：
 * 節點有角色宮時優先 t.<主題>.<角色>.*（例：天钺掛在三合區塊 ⇐ t.<主題>.triA.star.tianyue）；其次是成員出現
 * （例：--- 依後面的 h2、重複段落依那一段的標題）；其次其他事實；同類取編號小的。
 */
export function pickLiteral(alive: readonly number[], topic: string, role: number): number {
  const prefix = role > 0 && role < ROLE_UNKNOWN ? `t.${topic}.${SINGLE_ROLES[role - 1]!.id}.` : null;
  const rank = (x: number): number => (x >= FACT_COUNT ? 1 : prefix && factName(x).startsWith(prefix) ? 0 : 2);
  return [...alive].sort((a, b) => rank(a) - rank(b) || a - b)[0]!;
}

/**
 * 合併候選節點（見檔頭）。先試「整個成員」的群組，再試「同一段」的群組；群組內的候選從不同時出現、
 * 合併後的相鄰關係（兩個方向都出現過的相鄰對不算）仍然無環才接受。回傳：候選節點 → 最終節點鍵。
 */
export function mergeNodes(
  raw: readonly number[],
  adj: ReadonlyMap<number, ReadonlyMap<number, number>>,
  coocMember: ReadonlySet<number>,
  coocSec: ReadonlySet<number>,
): { final: Map<number, number>; mergedMember: number; mergedSec: number; cyclicBase: boolean } {
  const id = new Map(raw.map((n, i) => [n, i]));
  const N = raw.length;
  // 邊（去掉兩個方向都出現的相鄰對）
  const src: number[] = [], dst: number[] = [];
  for (const [a, x] of adj) for (const [b] of x) {
    if (adj.get(b)?.has(a)) continue;
    src.push(id.get(a)!);
    dst.push(id.get(b)!);
  }
  const rep = Int32Array.from({ length: N }, (_, i) => i);
  const acyclic = (r: Int32Array): boolean => {
    const indeg = new Int32Array(N), head = new Int32Array(N).fill(-1), next = new Int32Array(src.length), to = new Int32Array(src.length);
    for (let e = 0; e < src.length; e++) {
      const a = r[src[e]!]!, b = r[dst[e]!]!;
      if (a === b) return false;
      to[e] = b;
      next[e] = head[a]!;
      head[a] = e;
      indeg[b]!++;
    }
    const stack: number[] = [];
    let live = 0, seen = 0;
    for (let i = 0; i < N; i++) {
      if (r[i] !== i) continue;
      live++;
      if (indeg[i] === 0) stack.push(i);
    }
    while (stack.length > 0) {
      const v = stack.pop()!;
      seen++;
      for (let e = head[v]!; e >= 0; e = next[e]!) if (--indeg[to[e]!]! === 0) stack.push(to[e]!);
    }
    return seen === live;
  };
  const final = new Map<number, number>(raw.map((n) => [n, n]));
  if (!acyclic(rep)) return { final, mergedMember: 0, mergedSec: 0, cyclicBase: true };
  let mergedMember = 0, mergedSec = 0;
  const tryLevel = (keyOf: (n: number) => number, blocked: ReadonlySet<number>, target: (n: number) => number): number => {
    const groups = new Map<number, number[]>();
    for (const n of raw) {
      if (final.get(n) !== n) continue; // 已經併過
      const k = keyOf(n);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(n);
    }
    let ok = 0;
    for (const k of [...groups.keys()].sort((a, b) => a - b)) {
      const ns = groups.get(k)!;
      if (blocked.has(k) || new Set(ns.map(baseOf)).size < 2) continue;
      // 同一個「第幾次」併成一個節點：代表＝該群組裡鍵最小的候選
      const byK = new Map<number, number[]>();
      for (const n of ns) {
        const kk = n % 8;
        if (!byK.has(kk)) byK.set(kk, []);
        byK.get(kk)!.push(id.get(n)!);
      }
      const trial = rep.slice();
      for (const ids of byK.values()) {
        const r0 = Math.min(...ids);
        for (const i of ids) trial[i] = r0;
      }
      if (!acyclic(trial)) continue;
      rep.set(trial);
      for (const n of ns) final.set(n, target(n));
      ok++;
    }
    return ok;
  };
  mergedMember = tryLevel((n) => nodeParts(n).m, coocMember, (n) => enc(nodeParts(n).m, SEC_ALL, 0, 0, n % 8));
  mergedSec = tryLevel((n) => {
    const p = nodeParts(n);
    return (p.m + OFF) * 2048 + p.sec;
  }, coocSec, (n) => {
    const p = nodeParts(n);
    return enc(p.m, p.sec, 0, STAR_SEC, p.k);
  });
  return { final, mergedMember, mergedSec, cyclicBase: false };
}

// ── 純函式：由相鄰統計建次序與空行模型（有單元測試） ──

const pairKey = (a: number, b: number): number => (a + OFF) * SPAN + (b + OFF);
const pairOf = (k: number): [number, number] => [Math.floor(k / SPAN) - OFF, (k % SPAN) - OFF];

export interface OrderResult {
  order: number[];
  /** 兩種先後都出現、因而不採用的相鄰對 */
  conflicts: number;
  conflictPairs: [number, number][];
  /** 拓撲排序卡住（有環）時改依平均位置挑的次數 */
  cycleBreaks: number;
}

/**
 * 相鄰對 → 全序。adj：相鄰對鍵（pairKey）→ 次數；posSum／posCnt：節點 → 位置和、出現次數。
 * 同層依平均位置（以整數交叉相乘比較，不受浮點誤差影響）、再依節點鍵。
 */
export function buildOrder(adj: ReadonlyMap<number, number>, posSum: ReadonlyMap<number, number>, posCnt: ReadonlyMap<number, number>): OrderResult {
  const nodes = [...posCnt.keys()].sort((a, b) => a - b);
  const out = new Map<number, number[]>(nodes.map((n) => [n, []]));
  const indeg = new Map<number, number>(nodes.map((n) => [n, 0]));
  let conflicts = 0;
  const conflictPairs: [number, number][] = [];
  const keys = [...adj.keys()].sort((a, b) => a - b);
  for (const k of keys) {
    const [a, b] = pairOf(k);
    if (adj.has(pairKey(b, a))) {
      if (a < b) {
        conflicts++;
        conflictPairs.push([a, b]);
      }
      continue;
    }
    if (!out.has(a) || !out.has(b)) throw new Error(`相鄰對 ${a},${b} 的節點沒有位置統計`);
    out.get(a)!.push(b);
    indeg.set(b, indeg.get(b)! + 1);
  }
  const less = (x: number, y: number): boolean => {
    const l = posSum.get(x)! * posCnt.get(y)!, r = posSum.get(y)! * posCnt.get(x)!;
    return l < r || (l === r && x < y);
  };
  const done = new Set<number>();
  const order: number[] = [];
  let cycleBreaks = 0;
  while (order.length < nodes.length) {
    let best: number | null = null;
    for (const n of nodes) if (!done.has(n) && indeg.get(n) === 0 && (best === null || less(n, best))) best = n;
    if (best === null) {
      cycleBreaks++;
      for (const n of nodes) if (!done.has(n) && (best === null || less(n, best))) best = n;
    }
    done.add(best!);
    order.push(best!);
    for (const b of out.get(best!)!) indeg.set(b, indeg.get(b)! - 1);
  }
  return { order, conflicts, conflictPairs, cycleBreaks };
}

/** 空行統計（（前,後）對鍵 × 8 ＋ 空行數 → 次數）→ 前一個節點的預設空行數（只列非 0）與例外對。哨兵換成 SEQ_START／SEQ_END。 */
export function buildBlanks(blanks: ReadonlyMap<number, number>): { after: [number, number][]; pairs: [number, number, number][]; pairConflicts: number } {
  const ext = (m: number): number => (m === L_START ? SEQ_START : m === L_END ? SEQ_END : m);
  const byPair = new Map<number, Map<number, number>>();
  const byPrev = new Map<number, Map<number, number>>();
  const add = (m: Map<number, Map<number, number>>, k: number, b: number, n: number): void => {
    let x = m.get(k);
    if (!x) m.set(k, (x = new Map()));
    x.set(b, (x.get(b) ?? 0) + n);
  };
  for (const [k, n] of blanks) {
    const b = k % 8, pk = Math.floor(k / 8);
    add(byPair, pk, b, n);
    add(byPrev, pairOf(pk)[0], b, n);
  }
  // 最常見的值；同票取小的
  const mode = (x: Map<number, number>): number => [...x].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]![0];
  const prevMode = new Map<number, number>();
  for (const [p, x] of byPrev) prevMode.set(p, mode(x));
  const after = [...prevMode].filter(([, b]) => b !== 0).map(([p, b]): [number, number] => [ext(p), b]).sort((x, y) => x[0] - y[0]);
  const pairs: [number, number, number][] = [];
  let pairConflicts = 0;
  for (const [pk, x] of byPair) {
    if (x.size > 1) pairConflicts++;
    const [a, b] = pairOf(pk);
    const m = mode(x);
    if (m !== prevMode.get(a)) pairs.push([ext(a), ext(b), m]);
  }
  pairs.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { after, pairs, pairConflicts };
}

export const layoutKeys = { pairKey, L_START, L_END };
