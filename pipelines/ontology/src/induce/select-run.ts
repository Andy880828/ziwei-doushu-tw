// 選句規則（P2-3d2b 建立、P2-3d2c 改成通用版）：kg.rules 歸納不出的（內容單元, 主題），以及 render-induce 出現條件歸納不出的
// 渲染產生器（status = 'select'），找出 v4 的「清單有上限」口徑。
//
// 模型（由資料求出，全量驗證）：
//   - 清單＝讀本裡一個結構行（非〔词义〕）之後的行，到下一個結構行、或連續兩個空行為止；〔词义〕與單一空行不切斷清單
//     （「针对你的命盘」的段落之間隔一個空行；「关键推导」的〔词义〕之後還有免責附註）。以結構行的單元 id＋主題識別（組）。
//   - 清單的成員（item）：內容單元以單元 id 表示；渲染行以它的產生器表示（負數：-產生器 id），同一產生器的不同行是同一個成員。
//   - 組內各成員有固定的先後次序（全量觀察到的先後關係做拓撲排序）。同一對兩種先後都出現過時：與目標有關就判那個目標
//     失敗；兩者都不是目標就不排這一對（見 canonicalOrder）。
//   - 每個目標 u 有自己的上限 K_u＝u 在全量上出現過的最大位置＋1。
//     u 出現 ⇔ 自然條件 N_u 成立，而且「組內排在 u 前面、實際出現的行數」< K_u。
//   - N_u 的歸納：正例＝u 出現的盤；宇集＝正例 ∪ { 排在 u 前面的行數 < K_u 的盤 }（這些盤上 u 沒出現就只能是 N_u 不成立）。
//     次序一致時，這個定義使「N_u 在宇集上精確」⇔「整條規則在全量上精確」，所以驗證只是再確認一次；
//     N_u 會不會是湊出來的，由留出驗證（兩半各自在宇集內歸納、在另一半檢查）判斷。
//   - 依附（自然條件歸納不出時才試）：u 出現 ⇔ 組內某些成員 D 至少一個出現。D＝「出現時 u 一定也出現」的成員，
//     而且全量沒有「u 出現但 D 都沒出現」的盤。例：「（古籍格局属文学化表述…）」依附同一清單的〔倪师断法·格局〕行。
// 驗證時（select-verify、render-verify），組內依次序逐一決定：有規則的成員用預測值，其餘用實際出現。
// 其餘成員（kg.rules 的內容單元、渲染書裡一般的產生器）的精確性各自由 induce:verify、render-verify 守著；
// 每個成員都精確時，依次序歸納可知整個清單從零推出也精確。
import { TOPICS, type TopicId } from "@ziwei/domain";
import { FACT_NAMES, FactBits, compileDnf, evalDnf, extractFacts, type ChartFacts, type Dnf } from "@ziwei/knowledge";
import type pg from "pg";
import { copyIntArray, copyText, COPY_NULL, startCopy } from "../copy.ts";
import { connect } from "../db.ts";
import { V4_AS_OF, chartOfKey, streamReadings } from "../derive/v4-scan.ts";
import { describeError, log } from "../log.ts";
import { KG } from "../units/schema.ts";
import { MAX_TERMS, isNegLit, litCol } from "./learn.ts";
import { allocShared, holdoutSide, readCorpus, topicColumns } from "./run.ts";
import { buildFactSpace, lineSlots, literalName } from "./space.ts";
import { colViews, runTasks, type HoldoutResult, type LearnOutput, type LearnTask, type ScanPartial, type ScanTask, type SharedInit } from "./workers.ts";

const MOD = "select";
/** 自然條件歸納不出（項數超過 MAX_TERMS）時的放寬上限。理由與門檻見 runSelectInduce 的放寬重試。 */
export const RELAXED_MAX_TERMS = 64;
export const KIND = { other: 0, item: 1, head: 2, blank: 3, gloss: 4 } as const;

/** 清單成員的鍵：內容單元＝單元 id（≥ 0），渲染行＝-產生器 id（< 0）。 */
export const genItem = (gen: number): number => -gen;
export const isGenItem = (item: number): boolean => item < 0;
export const itemLabel = (item: number): string => (item < 0 ? `g${-item}` : `u${item}`);
export const groupKey = (sid: number, topic: string): string => `${sid}:${topic}`;

export interface SelectMeta {
  /** 行 id → KIND */
  kind: Uint8Array;
  /** （主題序 ×（最大行 id＋1）＋行 id）→ 產生器 id；不是渲染行或沒有產生器是 0 */
  gen: Int32Array;
  stride: number;
}

/** 讀 kg.units 的種類與 kg.render_generators 的單元歸屬。 */
export async function readSelectMeta(db: pg.Client): Promise<SelectMeta> {
  const u = await db.query<{ id: number; klass: string; kind: string }>(`SELECT id, klass, kind FROM ${KG}.units`);
  const maxId = u.rows.reduce((m, r) => Math.max(m, r.id), 0);
  const kind = new Uint8Array(new SharedArrayBuffer(maxId + 1));
  for (const r of u.rows) {
    kind[r.id] = r.klass === "content" || r.klass === "render" ? KIND.item : r.klass === "blank" ? KIND.blank : r.kind === "glossary" ? KIND.gloss : r.klass === "structure" ? KIND.head : KIND.other;
  }
  const stride = maxId + 1;
  const gen = new Int32Array(new SharedArrayBuffer(TOPICS.length * stride * 4));
  const ti = new Map(TOPICS.map((t, i) => [t.id as string, i]));
  const g = await db.query<{ id: number; topic: string; units: number[] }>(`SELECT id, topic, units FROM ${KG}.render_generators`);
  for (const r of g.rows) {
    const t = ti.get(r.topic)!;
    for (const id of r.units) gen[t * stride + id] = r.id;
  }
  return { kind, gen, stride };
}

/** 行 id → 清單成員鍵（見 genItem）。 */
export const itemOf = (meta: SelectMeta, topicIdx: number, id: number): number => {
  const g = meta.gen[topicIdx * meta.stride + id]!;
  return g > 0 ? genItem(g) : id;
};

/** 一份讀本切成清單：每個清單＝(結構行 id, 之後的成員行 id)。切法見檔頭。 */
export function blocks(ids: readonly number[], kind: Uint8Array, cb: (sid: number, items: number[]) => void): void {
  let sid = -1;
  let items: number[] = [];
  let blanks = 0;
  const flush = (): void => {
    if (sid >= 0 && items.length > 0) cb(sid, items);
    items = [];
  };
  for (const id of ids) {
    const k = kind[id]!;
    if (k === KIND.item) {
      blanks = 0;
      if (sid >= 0) items.push(id);
    } else if (k === KIND.blank) {
      if (++blanks >= 2) {
        flush();
        sid = -1;
      }
    } else if (k === KIND.gloss) {
      blanks = 0;
    } else {
      flush();
      blanks = 0;
      sid = k === KIND.head ? id : -1;
    }
  }
  flush();
}

/**
 * 先後關係 → 次序。同一對兩種先後都出現過（矛盾）時：
 *   - 兩者都不是選句目標：這一對不排（例：「关键推导」的〔倪师断法·四化〕各行依星而排，產生器之間沒有固定先後），
 *     不影響目標——目標只看「排在我前面的有幾行」；
 *   - 其中一個是目標：回報在 conflicts，呼叫端把那個目標判失敗。
 * 其餘依拓撲排序；同層依鍵排序，結果與掃描順序無關。有環就回報字串（整組失敗）。
 */
export function canonicalOrder(members: Iterable<number>, before: ReadonlyMap<string, number>, targets: ReadonlySet<number> = new Set()): { order: number[]; unordered: number; conflicts: Map<number, string>; unknownTargets: Map<number, Set<number>>; ambiguous: Map<number, Set<number>> } | string {
  const ms = [...members].sort((a, b) => a - b);
  const indeg = new Map(ms.map((m) => [m, 0]));
  const out = new Map<number, number[]>(ms.map((m) => [m, []]));
  const conflicts = new Map<number, string>();
  let unordered = 0;
  for (const k of before.keys()) {
    const [a, b] = k.split(">").map(Number) as [number, number];
    if (a === b) return `${itemLabel(a)} 在同一份清單出現兩次`;
    if (before.has(`${b}>${a}`)) {
      if (a < b) {
        const why = `次序矛盾：${itemLabel(a)} 與 ${itemLabel(b)} 兩種先後都出現過（${before.get(k)}／${before.get(`${b}>${a}`)}）`;
        if (targets.has(a)) conflicts.set(a, why);
        if (targets.has(b)) conflicts.set(b, why);
        if (!targets.has(a) && !targets.has(b)) unordered++;
      }
      continue;
    }
    out.get(a)!.push(b);
  }
  // 從沒和目標 u 同時出現過（直接或經由傳遞）的成員，與 u 的先後無從觀察。非目標的一律排在 u 前面：
  // u 沒出現而 N_u 成立的盤，就是被這些行擠掉的（P2-3d2c 實測：〔疾厄真法〕並列的第二行與「生年化忌坐某宫」從不同現，
  // 依鍵排序把它排到後面，就會把「被並列擠掉」誤當成 N_u 不成立）。補了會成環的記在 ambiguous（歸納時保守地算在前面）。
  // 其他目標與 u 互不同現的（例：12 個「生年化忌坐某宫」）記在 unknownTargets：它們與 u 不會同時出現，歸納時不算在前面。
  const reach = (from: number, adj: Map<number, number[]>): Set<number> => {
    const seen = new Set<number>([from]);
    const stack = [from];
    while (stack.length > 0) for (const b of adj.get(stack.pop()!) ?? []) if (!seen.has(b)) {
      seen.add(b);
      stack.push(b);
    }
    return seen;
  };
  const back = new Map<number, number[]>(ms.map((m) => [m, []]));
  for (const [a, bs] of out) for (const b of bs) back.get(b)!.push(a);
  const unknownTargets = new Map<number, Set<number>>();
  const ambiguous = new Map<number, Set<number>>();
  for (const u of [...targets].sort((a, b) => a - b)) {
    if (!out.has(u) || conflicts.has(u)) continue;
    const known = new Set([...reach(u, out), ...reach(u, back)]);
    const tu = new Set<number>();
    const amb = new Set<number>();
    for (const m of ms) {
      if (known.has(m)) continue;
      if (targets.has(m)) tu.add(m);
      // 補「m 在 u 前面」會成環（u 已經經由別的成員排在 m 前面）就不補，記為 ambiguous：歸納時保守地當成可能在前面
      else if (reach(u, out).has(m)) amb.add(m);
      else {
        out.get(m)!.push(u);
        back.get(u)!.push(m);
      }
    }
    unknownTargets.set(u, tu);
    ambiguous.set(u, amb);
  }
  for (const bs of out.values()) for (const b of bs) indeg.set(b, indeg.get(b)! + 1);
  const ready = ms.filter((m) => indeg.get(m) === 0);
  const res: number[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => a - b);
    const m = ready.shift()!;
    res.push(m);
    for (const b of out.get(m)!) {
      indeg.set(b, indeg.get(b)! - 1);
      if (indeg.get(b) === 0) ready.push(b);
    }
  }
  return res.length === ms.length ? { order: res, unordered, conflicts, unknownTargets, ambiguous } : "次序有環（含「與目標不同現的成員排在目標前面」的補充先後）";
}

/** 逐份讀本走過清單：cb(盤序, 主題序, 結構行 id, 成員鍵)。盤序依 charts 的盤鍵順序（呼叫端給 keys 斷言）。 */
async function forEachBlock(db: pg.Client, meta: SelectMeta, keys: readonly string[], cb: (ci: number, ti: number, sid: number, items: number[]) => void, onReading?: (ci: number, ti: number) => void): Promise<void> {
  const ti = new Map(TOPICS.map((t, i) => [t.id as string, i]));
  let ci = -1;
  let curK = "";
  for await (const row of streamReadings(db)) {
    if (row.k !== curK) {
      curK = row.k;
      ci++;
      if (keys[ci] !== row.k) throw new Error(`讀本的盤鍵順序與 charts 不一致：${row.k}`);
    }
    const t = ti.get(row.topic);
    if (t === undefined) throw new Error(`未知的主題：${row.topic}`);
    onReading?.(ci, t);
    blocks(row.lineIds, meta.kind, (sid, ids) => cb(ci, t, sid, ids.map((id) => itemOf(meta, t, id))));
  }
  if (ci !== keys.length - 1) throw new Error(`讀本只涵蓋 ${ci + 1} 盤，charts 有 ${keys.length} 盤`);
}

interface Target {
  item: number;
  topic: number;
  /** 槽位引導用的文字：內容單元＝原行；產生器＝家族的固定文字 */
  text: string;
  groups: Set<string>;
}

interface Group {
  sid: number;
  topic: number;
  cap: number;
  /** 成員 → 出現的讀本數、出現過的最大位置 */
  members: Map<number, { count: number; maxPos: number }>;
  before: Map<string, number>;
  /** 目標 → 與它同時出現的成員次數（找依附用） */
  co: Map<number, Map<number, number>>;
  /** 同一讀本這一組出現兩次以上的次數 */
  dup: number;
  order?: number[];
  /** 兩種先後都出現過、但都不是目標而不排的成員對數 */
  unordered?: number;
  /** 與某成員次序矛盾的目標 → 原因 */
  conflicts?: Map<number, string>;
  /** 目標 → 與它從不同現（次序無從觀察）的其他目標 */
  unknownTargets?: Map<number, Set<number>>;
  /** 目標 → 次序無從觀察、又補不進「排在目標前面」的非目標成員 */
  ambiguous?: Map<number, Set<number>>;
  fail?: string;
}

interface TargetStat {
  positives: number[];
  universe: number[];
  /** 依附候選 D 與「u 出現但 D 都沒出現」的讀本數 */
  deps: number[];
  depViolations: number;
}

export async function runSelectInduce(opt: { norm: string; workers: number }): Promise<number> {
  const t0 = Date.now();
  const sec = (): string => ((Date.now() - t0) / 1000).toFixed(0);
  const corpus = await readCorpus(opt.norm);
  const n = corpus.keys.length;
  const db = await connect("ontology-select-scan");
  try {
    const meta = await readSelectMeta(db);
    const ti = new Map(TOPICS.map((t, i) => [t.id as string, i]));
    // ── 目標 ──
    const targets: Target[] = [];
    const nr = await db.query<{ unit_id: number; topic: string; text_s: string }>(`SELECT r.unit_id, r.topic, u.text_s FROM ${KG}.rules r JOIN ${KG}.units u ON u.id = r.unit_id WHERE r.status = 'none' ORDER BY r.unit_id, r.topic`);
    for (const r of nr.rows) targets.push({ item: r.unit_id, topic: ti.get(r.topic)!, text: r.text_s, groups: new Set() });
    const sg = await db.query<{ id: number; topic: string; parts: string[] }>(`SELECT id, topic, parts FROM ${KG}.render_generators WHERE status = 'select' ORDER BY id`);
    for (const r of sg.rows) targets.push({ item: genItem(r.id), topic: ti.get(r.topic)!, text: r.parts.join(" "), groups: new Set() });
    const nContent = nr.rows.length;
    log("INFO", MOD, `目標：kg.rules 歸納不出的（內容單元, 主題）${nContent} 對、出現條件歸納不出的渲染產生器 ${sg.rows.length} 個`);
    const tkey = (topic: number, item: number): string => `${topic}:${item}`;
    const targetOf = new Map(targets.map((t, i) => [tkey(t.topic, t.item), i]));

    // ── 第一趟：每個目標所在的組 ──
    await forEachBlock(db, meta, corpus.keys, (_ci, t, sid, items) => {
      for (const it of items) {
        const x = targetOf.get(tkey(t, it));
        if (x !== undefined) targets[x]!.groups.add(groupKey(sid, TOPICS[t]!.id));
      }
    });
    const groups = new Map<string, Group>();
    for (const tg of targets) for (const k of tg.groups) if (!groups.has(k)) {
      const [sid] = k.split(":");
      groups.set(k, { sid: Number(sid), topic: tg.topic, cap: 0, members: new Map(), before: new Map(), co: new Map(), dup: 0 });
    }
    for (const tg of targets) if (tg.groups.size === 1) groups.get([...tg.groups][0]!)!.co.set(tg.item, new Map());
    log("INFO", MOD, `第一趟完成（${sec()} 秒）：組 ${groups.size}`);

    // ── 第二趟：每組的成員、先後、最大位置；目標的同現 ──
    let lastCi = -1, lastT = -1;
    const seenInReading = new Set<string>();
    await forEachBlock(db, meta, corpus.keys, (_ci, t, sid, items) => {
      const k = groupKey(sid, TOPICS[t]!.id);
      const g = groups.get(k);
      if (!g) return;
      if (seenInReading.has(k)) g.dup++;
      seenInReading.add(k);
      g.cap = Math.max(g.cap, items.length);
      for (let i = 0; i < items.length; i++) {
        const a = items[i]!;
        let m = g.members.get(a);
        if (!m) g.members.set(a, (m = { count: 0, maxPos: 0 }));
        m.count++;
        m.maxPos = Math.max(m.maxPos, i);
        for (let j = i + 1; j < items.length; j++) {
          const p = `${a}>${items[j]}`;
          g.before.set(p, (g.before.get(p) ?? 0) + 1);
        }
        const co = g.co.get(a);
        if (co) for (const b of items) if (b !== a) co.set(b, (co.get(b) ?? 0) + 1);
      }
    }, (ci, t) => {
      if (ci !== lastCi || t !== lastT) seenInReading.clear();
      lastCi = ci;
      lastT = t;
    });
    for (const g of groups.values()) {
      if (g.dup > 0) {
        g.fail = `同一讀本出現兩次以上（${g.dup} 份讀本）`;
        continue;
      }
      const o = canonicalOrder(g.members.keys(), g.before, new Set(g.co.keys()));
      if (typeof o === "string") g.fail = o;
      else {
        g.order = o.order;
        g.unordered = o.unordered;
        g.conflicts = o.conflicts;
        g.unknownTargets = o.unknownTargets;
        g.ambiguous = o.ambiguous;
      }
    }
    log("INFO", MOD, `第二趟完成（${sec()} 秒）：${[...groups.entries()].map(([k, g]) => `${k} 最多 ${g.cap} 行、成員 ${g.members.size}${g.unordered ? `、不排的成員對 ${g.unordered}` : ""}${g.conflicts?.size ? `、次序矛盾的目標 ${g.conflicts.size}` : ""}${g.ambiguous && [...g.ambiguous.values()].some((x) => x.size > 0) ? `、次序補不上（保守處理）的（目標, 成員）${[...g.ambiguous.values()].reduce((t, x) => t + x.size, 0)}` : ""}${g.fail ? `（失敗：${g.fail}）` : ""}`).join("；")}`);

    // ── 第三趟：每個目標的正例、宇集、依附檢查 ──
    interface Live { target: number; group: Group; rank: number; k: number; stat: TargetStat; depSet: Set<number>; amb: Set<number>; tu: Set<number> }
    const live = new Map<string, Live[]>();
    const stats = new Map<number, Live>();
    targets.forEach((tg, x) => {
      if (tg.groups.size !== 1) return;
      const gk = [...tg.groups][0]!;
      const g = groups.get(gk)!;
      if (g.fail || g.conflicts!.has(tg.item)) return;
      const m = g.members.get(tg.item)!;
      const co = g.co.get(tg.item)!;
      const deps = [...co.entries()].filter(([d, c]) => c === g.members.get(d)!.count).map(([d]) => d).sort((a, b) => a - b);
      const l: Live = { target: x, group: g, rank: g.order!.indexOf(tg.item), k: m.maxPos + 1, stat: { positives: [], universe: [], deps, depViolations: 0 }, depSet: new Set(deps), amb: g.ambiguous!.get(tg.item) ?? new Set(), tu: g.unknownTargets!.get(tg.item) ?? new Set() };
      let arr = live.get(gk);
      if (!arr) live.set(gk, (arr = []));
      arr.push(l);
      stats.set(x, l);
    });
    const rankOf = new Map<string, Map<number, number>>();
    for (const [gk] of live) rankOf.set(gk, new Map(groups.get(gk)!.order!.map((m, i) => [m, i])));
    // 每份讀本：先收齊各組的成員，讀本結束時對每個目標判一次（沒有這一組的讀本也要判：排在前面的行數＝0）
    const present = new Map<string, number[]>();
    let curCi = -1, curT = -1;
    const byTopic = new Map<number, [string, Live[]][]>();
    for (const [gk, arr] of live) {
      const t = arr[0]!.group.topic;
      let l = byTopic.get(t);
      if (!l) byTopic.set(t, (l = []));
      l.push([gk, arr]);
    }
    const settle = (): void => {
      if (curCi < 0) return;
      for (const [gk, arr] of byTopic.get(curT) ?? []) {
        const items = present.get(gk) ?? [];
        const rk = rankOf.get(gk)!;
        for (const l of arr) {
          const item = targets[l.target]!.item;
          // before＝排在前面的行數。ambiguous 的成員不論排在哪裡都算進去（保守：可能擠掉 u 的盤不當反例）；
          // 與 u 互不同現的其他目標不算（它們是 u 的替代行，出現時 u 本來就不該出現，該由 N_u 說明，而不是由次序）
          let before = 0, has = false, anyDep = false;
          for (const it of items) {
            if (it === item) has = true;
            else if ((rk.get(it)! < l.rank && !l.tu.has(it)) || l.amb.has(it)) before++;
            if (l.depSet.has(it)) anyDep = true;
          }
          if (has) l.stat.positives.push(curCi);
          if (has || before < l.k) l.stat.universe.push(curCi);
          if (has && !anyDep) l.stat.depViolations++;
        }
      }
      present.clear();
    };
    await forEachBlock(db, meta, corpus.keys, (_ci, t, sid, items) => {
      const gk = groupKey(sid, TOPICS[t]!.id);
      if (live.has(gk)) present.set(gk, items);
    }, (ci, t) => {
      settle();
      curCi = ci;
      curT = t;
    });
    settle();
    log("INFO", MOD, `第三趟完成（${sec()} 秒）：可歸納的目標 ${stats.size}／${targets.length}`);

    // ── 自然條件：scan 填共享事實欄，再在各自的宇集上歸納（含留出） ──
    const space = buildFactSpace();
    const ncols = space.colFact.length;
    const { words, chunks } = allocShared(n, ncols);
    const init: SharedInit = { norm: opt.norm, n, words, chunks, contentIdx: new Int32Array(new SharedArrayBuffer(4 * meta.stride)).fill(-1), contentCount: 0 };
    await runTasks<ScanTask, ScanPartial>(init, corpus.years.map((y) => ({ kind: "scan", y: y.y, start: y.start, keys: corpus.keys.slice(y.start, y.start + y.count) })), opt.workers, (t) => `scan ${t.y}`, () => {});
    const views = colViews(init, ncols);
    const { topicCols } = topicColumns(space, views, n);
    const holdout = new Int32Array(new SharedArrayBuffer(words * 4));
    corpus.keys.forEach((k, i) => {
      if (holdoutSide(k) === 0) holdout[i >>> 5]! |= 1 << (i & 31);
    });
    const tasks: LearnTask[] = [];
    const taskTarget: number[] = [];
    for (const [x, l] of stats) {
      const tg = targets[x]!;
      if (l.stat.positives.length === 0) continue;
      const sl = lineSlots(tg.text);
      tasks.push({
        kind: "learn", topic: tg.topic, unitId: tasks.length, positives: Int32Array.from(l.stat.positives), slotTokens: [...sl.stars, ...sl.palaces, ...sl.branches],
        topicPalace: TOPICS[tg.topic]!.palace, universe: Int32Array.from(l.stat.universe), holdout: true,
      });
      taskTarget.push(x);
    }
    const results: LearnOutput[] = [];
    const learnInit = { ...init, topicCols, holdout };
    await runTasks<LearnTask, LearnOutput>(learnInit, tasks, opt.workers, (t) => `learn ${t.unitId}`, (t, r) => (results[t.unitId] = r));
    // 項數超過 MAX_TERMS 的，放寬到 RELAXED_MAX_TERMS 再試；只有留出兩個方向都 0 誤差才採用（不然仍記為失敗），寫進 max_terms 供報告列出
    const retry = tasks.filter((t) => { const r = results[t.unitId]!.result; return r.status === "none" && r.reason === "too_many_terms"; }).map((t) => ({ ...t, maxTerms: RELAXED_MAX_TERMS }));
    const relaxed = new Map<number, LearnOutput>();
    if (retry.length > 0) await runTasks<LearnTask, LearnOutput>(learnInit, retry, opt.workers, (t) => `learn（放寬）${t.unitId}`, (t, r) => relaxed.set(t.unitId, r));
    const relaxedUsed = new Set<number>();
    for (const [id, r] of relaxed) {
      if (r.result.status !== "none" && r.holdout && !holdoutBad(r.holdout)) {
        results[id] = r;
        relaxedUsed.add(taskTarget[id]!);
      }
    }
    log("INFO", MOD, `自然條件：放寬項數上限重試 ${retry.length}，採用 ${relaxedUsed.size}（留出兩個方向都 0 誤差）`);
    const resultOf = new Map(taskTarget.map((x, i) => [x, results[i]!]));

    // ── 寫表 ──
    await db.query("BEGIN");
    await db.query(selectDdl());
    const wg = startCopy(db, `COPY ${KG}.select_groups (sid, topic, cap, members, fail) FROM STDIN`);
    for (const g of groups.values()) await wg.write([String(g.sid), TOPICS[g.topic]!.id, String(g.cap), g.order ? copyIntArray(g.order) : COPY_NULL, g.fail ? copyText(g.fail) : COPY_NULL].join("\t"));
    await wg.end();
    const wr = startCopy(db, `COPY ${KG}.select_rules (item, topic, sid, rank, cap, status, kind, natural_dnf, depends, positives, universe, holdout, max_terms, fail_reason) FROM STDIN`);
    const counts = { natural: 0, depends: 0, fail: 0, holdoutBad: 0 };
    for (let x = 0; x < targets.length; x++) {
      const tg = targets[x]!;
      const l = stats.get(x);
      const base = [String(tg.item), TOPICS[tg.topic]!.id];
      if (!l) {
        const g1 = tg.groups.size === 1 ? groups.get([...tg.groups][0]!)! : null;
        const why = tg.groups.size === 0 ? "找不到所在的清單" : !g1 ? `出現在 ${tg.groups.size} 個不同的清單：${[...tg.groups].join("、")}` : g1.fail ? `清單 ${[...tg.groups][0]} 失敗：${g1.fail}` : g1.conflicts!.get(tg.item)!;
        const sid = tg.groups.size === 1 ? String(groups.get([...tg.groups][0]!)!.sid) : COPY_NULL;
        await wr.write([...base, sid, COPY_NULL, COPY_NULL, "fail", COPY_NULL, COPY_NULL, COPY_NULL, "0", "0", COPY_NULL, COPY_NULL, copyText(why)].join("\t"));
        counts.fail++;
        continue;
      }
      const r = resultOf.get(x);
      const head = [...base, String(l.group.sid), String(l.rank), String(l.k)];
      const sizes = [String(l.stat.positives.length), String(l.stat.universe.length)];
      if (r && r.result.status !== "none") {
        const nat = r.result.terms.map((term) => term.map((lit) => literalName(FACT_NAMES[space.colFact[litCol(lit)]!]!, isNegLit(lit))));
        if (holdoutBad(r.holdout)) counts.holdoutBad++;
        await wr.write([...head, "ok", "natural", copyText(JSON.stringify(nat)), COPY_NULL, ...sizes, r.holdout ? copyText(JSON.stringify(r.holdout)) : COPY_NULL, String(relaxedUsed.has(x) ? RELAXED_MAX_TERMS : MAX_TERMS), COPY_NULL].join("\t"));
        counts.natural++;
        continue;
      }
      if (l.stat.deps.length > 0 && l.stat.depViolations === 0) {
        await wr.write([...head, "ok", "depends", COPY_NULL, copyIntArray(l.stat.deps), ...sizes, COPY_NULL, COPY_NULL, COPY_NULL].join("\t"));
        counts.depends++;
        continue;
      }
      const why = r && r.result.status === "none" ? `自然條件歸納不出（${JSON.stringify(r.result)}）；依附候選 ${l.stat.deps.length} 個、反例 ${l.stat.depViolations}` : "沒有正例";
      await wr.write([...head, "fail", COPY_NULL, COPY_NULL, COPY_NULL, ...sizes, COPY_NULL, COPY_NULL, copyText(why)].join("\t"));
      counts.fail++;
    }
    await wr.end();
    await db.query("COMMIT");
    log("INFO", MOD, `寫入：自然條件 ${counts.natural}（留出有誤差 ${counts.holdoutBad}）、依附 ${counts.depends}、失敗 ${counts.fail}`);
  } catch (e) {
    await db.query("ROLLBACK").catch((re: unknown) => log("ERROR", MOD, describeError(re)));
    throw e;
  } finally {
    await db.end();
  }
  log("INFO", MOD, `完成（${sec()} 秒）`);
  return 0;
}

/** 留出驗證任一方向有誤差、或訓練半邊歸納不出（fp = -1）。沒有留出結果（某一半沒有正例）不算壞，另行回報。 */
export const holdoutBad = (h: HoldoutResult | null): boolean => !!h && [h.aToB, h.bToA].some((s) => s.fp !== 0 || s.fn !== 0);

export function selectDdl(): string {
  const k = KG;
  return `DROP TABLE IF EXISTS ${k}.select_rules; DROP TABLE IF EXISTS ${k}.select_groups;
CREATE TABLE ${k}.select_groups (sid integer NOT NULL, topic text NOT NULL, cap integer NOT NULL, members integer[], fail text, PRIMARY KEY (sid, topic), CHECK ((members IS NULL) = (fail IS NOT NULL)));
CREATE TABLE ${k}.select_rules (
  item integer NOT NULL, topic text NOT NULL, sid integer, rank integer, cap integer,
  status text NOT NULL CHECK (status IN ('ok', 'fail')), kind text CHECK (kind IN ('natural', 'depends')),
  natural_dnf jsonb, depends integer[], positives integer NOT NULL, universe integer NOT NULL, holdout jsonb, max_terms integer, fail_reason text,
  PRIMARY KEY (item, topic),
  CHECK ((status = 'ok') = (kind IS NOT NULL AND fail_reason IS NULL)),
  CHECK (kind IS DISTINCT FROM 'natural' OR natural_dnf IS NOT NULL),
  CHECK (kind IS DISTINCT FROM 'depends' OR depends IS NOT NULL)
);
COMMENT ON TABLE ${k}.select_groups IS '選句清單（P2-3d2b／d2c）：結構行之後的行為一組（切法見 select-run.ts）；members 是組內固定的先後次序（內容單元 id；負數＝-渲染產生器 id），cap 是全量觀察到的最多行數。由 v4 select-induce 重建；render-induce 重建產生器表時一併移除';
COMMENT ON TABLE ${k}.select_rules IS '選句規則：item＝內容單元 id 或 -渲染產生器 id。kind = natural：出現 ⇔ natural_dnf 成立，而且組內排在它前面（rank 較小）、實際出現的行數 < cap。kind = depends：出現 ⇔ depends 裡的成員至少一個出現。positives／universe 是歸納時的正例與宇集盤數，holdout 是留出驗證，max_terms 是歸納時的析取項數上限（大於 MAX_TERMS＝放寬過，只在留出兩個方向都 0 誤差時採用）。v4 select-verify、render-verify 全量驗證';`;
}

/** 讀回選句：每組的次序與每個規則。render-verify 與 select-verify 共用。 */
export interface SelectRule {
  item: number;
  topic: TopicId;
  sid: number;
  rank: number;
  cap: number;
  kind: "natural" | "depends";
  natural: string[][] | null;
  depends: number[] | null;
}
export async function loadSelect(db: pg.Client): Promise<{ groups: Map<string, number[]>; rules: SelectRule[]; failed: { item: number; topic: string; reason: string }[] } | null> {
  const ex = await db.query<{ t: string | null }>(`SELECT to_regclass('${KG}.select_rules')::text AS t`);
  if (!ex.rows[0]!.t) return null;
  const gr = await db.query<{ sid: number; topic: string; members: number[] }>(`SELECT sid, topic, members FROM ${KG}.select_groups WHERE fail IS NULL`);
  const rr = await db.query<{ item: number; topic: TopicId; sid: number; rank: number; cap: number; status: string; kind: "natural" | "depends"; natural_dnf: string[][] | null; depends: number[] | null; fail_reason: string | null }>(
    `SELECT item, topic, sid, rank, cap, status, kind, natural_dnf, depends, fail_reason FROM ${KG}.select_rules ORDER BY item, topic`,
  );
  const groups = new Map(gr.rows.map((g) => [groupKey(g.sid, g.topic), g.members]));
  const rules: SelectRule[] = [];
  const failed: { item: number; topic: string; reason: string }[] = [];
  for (const r of rr.rows) {
    if (r.status !== "ok") failed.push({ item: r.item, topic: r.topic, reason: r.fail_reason! });
    else rules.push({ item: r.item, topic: r.topic, sid: r.sid, rank: r.rank, cap: r.cap, kind: r.kind, natural: r.natural_dnf, depends: r.depends });
  }
  return { groups, rules, failed };
}

/**
 * 全量驗證：每份讀本依模型推出選句目標的去留，與實際比較。
 * 探針：`probeCap`＝「sid:主題:K」把那一組全部規則的上限改成 K；`probeSwap`＝「sid:主題:i:j」對調那一組次序的第 i、j 個成員。
 */
export async function runSelectVerify(opt: { norm: string; probeCap?: string | undefined; probeSwap?: string | undefined }): Promise<number> {
  const t0 = Date.now();
  const db = await connect("ontology-select-verify");
  try {
    const meta = await readSelectMeta(db);
    const sel = await loadSelect(db);
    if (!sel) throw new Error(`${KG}.select_rules 不存在：先跑 select-induce`);
    interface R { rule: SelectRule; dnf: Dnf | null; readings: number; bad: number; fp: number; fn: number; sample?: string }
    interface G { order: number[]; rules: Map<number, R> }
    const groups = new Map<string, G>();
    for (const [k, order] of sel.groups) groups.set(k, { order: [...order], rules: new Map() });
    if (opt.probeSwap) {
      const [sid, topic, i, j] = opt.probeSwap.split(":");
      const g = groups.get(groupKey(Number(sid), topic!));
      if (!g || !(Number(i) < g.order.length && Number(j) < g.order.length)) throw new Error(`探針指定的組或位置不存在：${opt.probeSwap}`);
      const a = g.order[Number(i)]!, b = g.order[Number(j)]!;
      g.order[Number(i)] = b;
      g.order[Number(j)] = a;
      log("WARN", MOD, `探針：組 ${sid}/${topic} 次序第 ${i}（${itemLabel(a)}）與第 ${j}（${itemLabel(b)}）對調`);
    }
    for (const r of sel.rules) {
      const g = groups.get(groupKey(r.sid, r.topic));
      if (!g) throw new Error(`選句規則 ${itemLabel(r.item)}/${r.topic} 的組 ${r.sid} 不存在`);
      g.rules.set(r.item, { rule: r, dnf: r.natural ? compileDnf(r.natural) : null, readings: 0, bad: 0, fp: 0, fn: 0 });
    }
    if (opt.probeCap) {
      const [sid, topic, k] = opt.probeCap.split(":");
      const g = groups.get(groupKey(Number(sid), topic!));
      if (!g) throw new Error(`探針指定的組不存在：${opt.probeCap}`);
      for (const r of g.rules.values()) r.rule = { ...r.rule, cap: Number(k) };
      log("WARN", MOD, `探針：組 ${sid}/${topic} 的上限改成 ${k}`);
    }
    const byTopic = new Map<string, [string, G][]>();
    for (const [k, g] of groups) {
      if (g.rules.size === 0) continue;
      const t = k.slice(k.indexOf(":") + 1);
      let l = byTopic.get(t);
      if (!l) byTopic.set(t, (l = []));
      l.push([k, g]);
    }
    const ti = new Map(TOPICS.map((t, i) => [t.id as string, i]));
    const bits = new FactBits();
    let curK = "";
    let facts: ChartFacts | null = null;
    for await (const row of streamReadings(db)) {
      const relevant = byTopic.get(row.topic);
      if (!relevant) continue;
      const topic = row.topic as TopicId;
      const t = ti.get(topic)!;
      const present = new Map<string, Set<number>>();
      blocks(row.lineIds, meta.kind, (sid, ids) => present.set(groupKey(sid, topic), new Set(ids.map((id) => itemOf(meta, t, id)))));
      if (row.k !== curK) {
        curK = row.k;
        facts = extractFacts(chartOfKey(row.k), V4_AS_OF);
      }
      bits.load(facts!, topic);
      try {
        for (const [k, g] of relevant) {
          const actual = present.get(k) ?? new Set<number>();
          const final = new Set<number>();
          for (const m of g.order) {
            const r = g.rules.get(m);
            let pred: boolean;
            if (!r) pred = actual.has(m);
            else if (r.rule.kind === "natural") pred = evalDnf(r.dnf!, bits) && final.size < r.rule.cap;
            else pred = r.rule.depends!.some((d) => final.has(d));
            if (pred) final.add(m);
            if (!r) continue;
            if (actual.has(m) || pred) r.readings++;
            if (pred !== actual.has(m)) {
              r.bad++;
              if (pred) r.fp++;
              else r.fn++;
              r.sample ??= `${row.k} 預測 ${pred} 實際 ${actual.has(m)}`;
            }
          }
        }
      } finally {
        bits.unload(facts!, topic);
      }
    }
    const all = [...groups.values()].flatMap((g) => [...g.rules.values()]);
    const equal = all.filter((r) => r.bad === 0);
    const content = all.filter((r) => !isGenItem(r.rule.item));
    log("INFO", MOD, `選句目標 ${all.length + sel.failed.length}：有規則 ${all.length}（內容單元 ${content.length}、渲染產生器 ${all.length - content.length}），全量與實際相等 ${equal.length}（內容單元 ${content.filter((r) => r.bad === 0).length}），不相等 ${all.length - equal.length}；沒做出來 ${sel.failed.length}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
    for (const r of all) if (r.bad > 0) log("WARN", MOD, `不相等：${itemLabel(r.rule.item)}/${r.rule.topic}（組 ${r.rule.sid}）讀本 ${r.readings} 不一致 ${r.bad}（誤判 ${r.fp}、漏判 ${r.fn}）；例 ${r.sample}`);
    for (const f of sel.failed) log("WARN", MOD, `沒做出來：${itemLabel(f.item)}/${f.topic}：${f.reason.slice(0, 200)}`);
    return all.length === equal.length && sel.failed.length === 0 ? 0 : 1;
  } finally {
    await db.end();
  }
}
