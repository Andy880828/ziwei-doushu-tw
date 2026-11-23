// 選句規則（P2-3d2b）：kg.rules 裡歸納不出的（內容單元, 主題），找出 v4 的「清單有上限」口徑。
//
// 模型（由資料求出，全量驗證）：
//   - 清單＝讀本裡一個結構行（非〔词义〕）之後、到下一個空行／結構行／〔词义〕為止的連續行，以結構行的單元 id 識別（組）。
//   - 組內各行有固定的先後次序（全量觀察到的先後關係做拓撲排序；有矛盾就判失敗）。
//   - 上限 K＝這一組在全量上觀察到的最多行數。
//   - 單元 u 出現 ⇔ 自然條件 N_u 成立，而且依次序排在 u 前面、實際會出現的組內行數 < K。
//   - N_u 的歸納：正例＝u 出現的盤，宇集＝「這一組沒有滿」的盤加上正例（沒滿時 u 不可能被擠掉）。
// 驗證時，組內其他行（有精確規則的內容單元、渲染行）以實際出現代入；它們各自的精確性由 induce:verify、render-verify 守著。
import { TOPICS, type TopicId } from "@ziwei/domain";
import { FACT_NAMES, FactBits, compileDnf, evalDnf, extractFacts, type ChartFacts } from "@ziwei/knowledge";
import { copyText, COPY_NULL, startCopy } from "../copy.ts";
import { connect } from "../db.ts";
import { V4_AS_OF, chartOfKey, streamReadings } from "../derive/v4-scan.ts";
import { describeError, log } from "../log.ts";
import { KG } from "../units/schema.ts";
import { isNegLit, litCol } from "./learn.ts";
import { allocShared, readCorpus, topicColumns } from "./run.ts";
import { buildFactSpace, lineSlots, literalName } from "./space.ts";
import { colViews, runTasks, type LearnOutput, type LearnTask, type ScanPartial, type ScanTask, type SharedInit } from "./workers.ts";

const MOD = "select";
export const KIND = { other: 0, item: 1, head: 2, stop: 3 } as const;

interface Meta {
  kind: Uint8Array;
  text: Map<number, string>;
}

async function readMeta(): Promise<{ meta: Meta; none: { unit: number; topic: number }[] }> {
  const db = await connect("ontology-select-meta");
  try {
    const u = await db.query<{ id: number; klass: string; kind: string }>(`SELECT id, klass, kind FROM ${KG}.units`);
    const maxId = u.rows.reduce((m, r) => Math.max(m, r.id), 0);
    const kind = new Uint8Array(maxId + 1);
    for (const r of u.rows) {
      kind[r.id] = r.klass === "content" || r.klass === "render" ? KIND.item : r.klass === "structure" && r.kind !== "glossary" ? KIND.head : KIND.stop;
    }
    const ti = new Map(TOPICS.map((t, i) => [t.id as string, i]));
    const n = await db.query<{ unit_id: number; topic: string; text_s: string }>(`SELECT r.unit_id, r.topic, u.text_s FROM ${KG}.rules r JOIN ${KG}.units u ON u.id = r.unit_id WHERE r.status = 'none' ORDER BY r.unit_id, r.topic`);
    return { meta: { kind, text: new Map(n.rows.map((r) => [r.unit_id, r.text_s])) }, none: n.rows.map((r) => ({ unit: r.unit_id, topic: ti.get(r.topic)! })) };
  } finally {
    await db.end();
  }
}

/** 一份讀本切成清單：每個清單＝(結構行 id, 之後的連續行)。 */
export function blocks(ids: readonly number[], kind: Uint8Array, cb: (sid: number, items: number[]) => void): void {
  let sid = -1;
  let items: number[] = [];
  const flush = (): void => {
    if (sid >= 0 && items.length > 0) cb(sid, items);
    items = [];
  };
  for (const id of ids) {
    const k = kind[id]!;
    if (k === KIND.item) {
      if (sid >= 0) items.push(id);
    } else {
      flush();
      sid = k === KIND.head ? id : -1;
    }
  }
  flush();
}

interface Group {
  sid: number;
  topic: number;
  cap: number;
  before: Map<string, number>;
  members: Set<number>;
  /** 每盤這一組的行數 */
  size: Uint8Array;
  order?: number[];
  fail?: string;
}

const gkey = (sid: number, topic: number): string => `${sid}:${topic}`;

/** 先後關係 → 次序；同一對兩個方向都觀察到就回報矛盾。 */
function canonicalOrder(g: Group): number[] | string {
  const ms = [...g.members].sort((a, b) => a - b);
  const indeg = new Map(ms.map((m) => [m, 0]));
  const out = new Map<number, number[]>(ms.map((m) => [m, []]));
  for (const k of g.before.keys()) {
    const [a, b] = k.split(">").map(Number) as [number, number];
    if (g.before.has(`${b}>${a}`)) return `次序矛盾：${a} 與 ${b} 兩種先後都出現過`;
    out.get(a)!.push(b);
    indeg.set(b, indeg.get(b)! + 1);
  }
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
  return res.length === ms.length ? res : "次序有環";
}

export async function runSelectInduce(opt: { norm: string; workers: number }): Promise<number> {
  const t0 = Date.now();
  const corpus = await readCorpus(opt.norm);
  const n = corpus.keys.length;
  const { meta, none } = await readMeta();
  const noneSet = new Map<string, number>(none.map((x, i) => [`${x.unit}:${x.topic}`, i]));
  const ti = new Map(TOPICS.map((t, i) => [t.id as string, i]));
  log("INFO", MOD, `歸納不出的（單元, 主題）${none.length} 對`);

  // ── 第一趟：找出每一對所在的組 ──
  const pairGroup = new Map<number, Set<string>>();
  const db = await connect("ontology-select-scan");
  try {
    for await (const row of streamReadings(db)) {
      const t = ti.get(row.topic)!;
      blocks(row.lineIds, meta.kind, (sid, items) => {
        for (const id of items) {
          const p = noneSet.get(`${id}:${t}`);
          if (p === undefined) continue;
          let s = pairGroup.get(p);
          if (!s) pairGroup.set(p, (s = new Set()));
          s.add(gkey(sid, t));
        }
      });
    }
    const groups = new Map<string, Group>();
    for (const s of pairGroup.values()) for (const k of s) {
      const [sid, t] = k.split(":").map(Number) as [number, number];
      if (!groups.has(k)) groups.set(k, { sid, topic: t, cap: 0, before: new Map(), members: new Set(), size: new Uint8Array(n) });
    }
    log("INFO", MOD, `第一趟完成（${((Date.now() - t0) / 1000).toFixed(0)} 秒）：組 ${groups.size}`);

    // ── 第二趟：每組的上限、成員、先後、每盤行數 ──
    let ci = -1;
    let curK = "";
    for await (const row of streamReadings(db)) {
      if (row.k !== curK) {
        curK = row.k;
        ci++;
        if (corpus.keys[ci] !== row.k) throw new Error(`讀本的盤鍵順序與 charts 不一致：${row.k}`);
      }
      const t = ti.get(row.topic)!;
      blocks(row.lineIds, meta.kind, (sid, items) => {
        const g = groups.get(gkey(sid, t));
        if (!g) return;
        g.size[ci] = Math.min(255, items.length);
        g.cap = Math.max(g.cap, items.length);
        for (let i = 0; i < items.length; i++) {
          g.members.add(items[i]!);
          for (let j = i + 1; j < items.length; j++) {
            const k = `${items[i]}>${items[j]}`;
            g.before.set(k, (g.before.get(k) ?? 0) + 1);
          }
        }
      });
    }
    for (const g of groups.values()) {
      const o = canonicalOrder(g);
      if (typeof o === "string") g.fail = o;
      else g.order = o;
    }
    log("INFO", MOD, `第二趟完成（${((Date.now() - t0) / 1000).toFixed(0)} 秒）：${[...groups.values()].map((g) => `${g.sid}/${TOPICS[g.topic]!.id} K=${g.cap} 成員 ${g.members.size}${g.fail ? ` ${g.fail}` : ""}`).join("；")}`);

    // ── 自然條件：在「組沒滿」的盤上歸納 ──
    const space = buildFactSpace();
    const ncols = space.colFact.length;
    const { words, chunks } = allocShared(n, ncols);
    const maxId = meta.kind.length - 1;
    const contentIdx = new Int32Array(new SharedArrayBuffer((maxId + 1) * 4)).fill(-1);
    const unitList = [...new Set(none.map((x) => x.unit))];
    unitList.forEach((u, i) => (contentIdx[u] = i));
    const init: SharedInit = { norm: opt.norm, n, words, chunks, contentIdx, contentCount: unitList.length };
    const pos = new Map<number, number[]>();
    await runTasks<ScanTask, ScanPartial>(init, corpus.years.map((y) => ({ kind: "scan", y: y.y, start: y.start, keys: corpus.keys.slice(y.start, y.start + y.count) })), opt.workers, (t) => `scan ${t.y}`, (_t, p) => {
      let o = 0;
      for (let i = 0; i < p.pairs.length; i++) {
        const key = p.pairs[i]!, s = p.support[i]!;
        let l = pos.get(key);
        if (!l) pos.set(key, (l = []));
        for (let j = 0; j < s; j++) l.push(p.charts[o + j]!);
        o += s;
      }
    });
    const views = colViews(init, ncols);
    const { topicCols } = topicColumns(space, views, n);
    const tasks: LearnTask[] = [];
    const taskPair: { pair: number; group: Group }[] = [];
    none.forEach((x, pi) => {
      const gs = pairGroup.get(pi);
      if (!gs || gs.size !== 1) return;
      const g = groups.get([...gs][0]!)!;
      if (g.fail) return;
      const positives = Int32Array.from(pos.get(x.topic * unitList.length + unitList.indexOf(x.unit)) ?? []).sort();
      const inPos = new Uint8Array(n);
      for (const c of positives) inPos[c] = 1;
      const uni: number[] = [];
      for (let c = 0; c < n; c++) if (g.size[c]! < g.cap || inPos[c]) uni.push(c);
      const sl = lineSlots(meta.text.get(x.unit)!);
      tasks.push({ kind: "learn", topic: x.topic, unitId: tasks.length, positives, slotTokens: [...sl.stars, ...sl.palaces, ...sl.branches], topicPalace: TOPICS[x.topic]!.palace, universe: Int32Array.from(uni), holdout: false });
      taskPair.push({ pair: pi, group: g });
    });
    const results: LearnOutput[] = [];
    await runTasks<LearnTask, LearnOutput>({ ...init, topicCols }, tasks, opt.workers, (t) => `learn ${t.unitId}`, (t, r) => (results[t.unitId] = r));

    // ── 寫表 ──
    await db.query("BEGIN");
    await db.query(`DROP TABLE IF EXISTS ${KG}.select_rules; DROP TABLE IF EXISTS ${KG}.select_groups;
CREATE TABLE ${KG}.select_groups (sid integer NOT NULL, topic text NOT NULL, cap integer NOT NULL, members integer[], fail text, PRIMARY KEY (sid, topic));
CREATE TABLE ${KG}.select_rules (unit_id integer NOT NULL, topic text NOT NULL, sid integer, status text NOT NULL CHECK (status IN ('ok', 'fail')), natural_dnf jsonb, fail_reason text, PRIMARY KEY (unit_id, topic));
COMMENT ON TABLE ${KG}.select_groups IS '選句清單（P2-3d2b）：一個結構行之後的連續行為一組；members 是組內固定的先後次序，cap 是全量觀察到的最多行數。由 v4 select-induce 重建';
COMMENT ON TABLE ${KG}.select_rules IS '歸納不出的（內容單元, 主題）的選句規則：出現 ⇔ natural_dnf（DNF）成立，而且組內排在它前面、實際出現的行數 < cap。v4 select-verify 全量驗證';`);
    const wg = startCopy(db, `COPY ${KG}.select_groups (sid, topic, cap, members, fail) FROM STDIN`);
    for (const g of groups.values()) await wg.write([String(g.sid), TOPICS[g.topic]!.id, String(g.cap), g.order ? `{${g.order.join(",")}}` : COPY_NULL, g.fail ? copyText(g.fail) : COPY_NULL].join("\t"));
    await wg.end();
    const wr = startCopy(db, `COPY ${KG}.select_rules (unit_id, topic, sid, status, natural_dnf, fail_reason) FROM STDIN`);
    const done = new Set<number>();
    for (let i = 0; i < tasks.length; i++) {
      const { pair, group } = taskPair[i]!;
      done.add(pair);
      const r = results[i]!.result;
      const x = none[pair]!;
      const nat = r.status === "none" ? null : r.terms.map((term) => term.map((l) => literalName(FACT_NAMES[space.colFact[litCol(l)]!]!, isNegLit(l))));
      await wr.write([String(x.unit), TOPICS[x.topic]!.id, String(group.sid), nat ? "ok" : "fail", nat ? copyText(JSON.stringify(nat)) : COPY_NULL, nat ? COPY_NULL : copyText(`自然條件歸納不出（${r.status === "none" ? r.reason : ""}）`)].join("\t"));
    }
    for (let pi = 0; pi < none.length; pi++) {
      if (done.has(pi)) continue;
      const x = none[pi]!;
      const gs = pairGroup.get(pi);
      const why = !gs ? "找不到所在的清單" : gs.size > 1 ? `出現在 ${gs.size} 個不同的清單` : `清單 ${[...gs][0]} 的次序：${groups.get([...gs][0]!)!.fail}`;
      await wr.write([String(x.unit), TOPICS[x.topic]!.id, gs && gs.size === 1 ? String(groups.get([...gs][0]!)!.sid) : COPY_NULL, "fail", COPY_NULL, copyText(why)].join("\t"));
    }
    await wr.end();
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK").catch((re: unknown) => log("ERROR", MOD, describeError(re)));
    throw e;
  } finally {
    await db.end();
  }
  log("INFO", MOD, `完成（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
  return 0;
}

/** 全量驗證：每份讀本依模型推出選句單元的集合，與實際比較。`probeCap`＝「sid:主題:K」改一組的上限（探針）。 */
export async function runSelectVerify(opt: { norm: string; probeCap?: string | undefined }): Promise<number> {
  const t0 = Date.now();
  const { meta } = await readMeta();
  const db = await connect("ontology-select-verify");
  try {
    const gr = await db.query<{ sid: number; topic: string; cap: number; members: number[] | null }>(`SELECT sid, topic, cap, members FROM ${KG}.select_groups WHERE fail IS NULL`);
    const rr = await db.query<{ unit_id: number; topic: string; sid: number | null; status: string; natural: string[][] | null }>(`SELECT unit_id, topic, sid, status, natural_dnf AS natural FROM ${KG}.select_rules`);
    interface G { cap: number; members: number[]; rules: Map<number, ReturnType<typeof compileDnf>> }
    const groups = new Map<string, G>();
    for (const g of gr.rows) groups.set(`${g.sid}:${g.topic}`, { cap: g.cap, members: g.members!, rules: new Map() });
    if (opt.probeCap) {
      const [sid, topic, k] = opt.probeCap.split(":");
      const g = groups.get(`${sid}:${topic}`);
      if (!g) throw new Error(`探針指定的組不存在：${opt.probeCap}`);
      g.cap = Number(k);
      log("WARN", MOD, `探針：組 ${sid}/${topic} 的上限改成 ${k}`);
    }
    for (const r of rr.rows) if (r.status === "ok") groups.get(`${r.sid}:${r.topic}`)!.rules.set(r.unit_id, compileDnf(r.natural!));
    const stats = new Map<string, { readings: number; bad: number; sample?: string }>();
    for (const r of rr.rows) stats.set(`${r.unit_id}:${r.topic}`, { readings: 0, bad: 0 });
    const bits = new FactBits();
    let curK = "";
    let facts: ChartFacts | null = null;
    for await (const row of streamReadings(db)) {
      const topic = row.topic as TopicId;
      const present = new Map<string, number[]>();
      blocks(row.lineIds, meta.kind, (sid, items) => present.set(`${sid}:${topic}`, items));
      const relevant = [...groups.entries()].filter(([k]) => k.endsWith(`:${topic}`));
      if (relevant.length === 0) continue;
      if (row.k !== curK) {
        curK = row.k;
        facts = extractFacts(chartOfKey(row.k), V4_AS_OF);
      }
      bits.load(facts!, topic);
      try {
        for (const [k, g] of relevant) {
          const actual = new Set(present.get(k) ?? []);
          let count = 0;
          for (const m of g.members) {
            const rule = g.rules.get(m);
            const pred = rule ? evalDnf(rule, bits) && count < g.cap : actual.has(m);
            if (pred) count++;
            if (!rule) continue;
            const s = stats.get(`${m}:${topic}`)!;
            if (actual.has(m) || pred) s.readings++;
            if (pred !== actual.has(m)) {
              s.bad++;
              s.sample ??= `${row.k} 預測 ${pred} 實際 ${actual.has(m)}`;
            }
          }
        }
      } finally {
        bits.unload(facts!, topic);
      }
    }
    const ok = rr.rows.filter((r) => r.status === "ok");
    const equal = ok.filter((r) => stats.get(`${r.unit_id}:${r.topic}`)!.bad === 0);
    log("INFO", MOD, `選句規則 ${rr.rows.length} 對：有規則 ${ok.length}，全量與實際相等 ${equal.length}，不相等 ${ok.length - equal.length}；沒做出來 ${rr.rows.length - ok.length}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
    for (const r of ok) {
      const s = stats.get(`${r.unit_id}:${r.topic}`)!;
      if (s.bad > 0) log("WARN", MOD, `不相等：${r.unit_id}/${r.topic} 讀本 ${s.readings} 不一致 ${s.bad}；例 ${s.sample}`);
    }
    return ok.length === equal.length ? 0 : 1;
  } finally {
    await db.end();
  }
}
