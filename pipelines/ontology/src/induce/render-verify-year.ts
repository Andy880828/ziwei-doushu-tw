// render-verify 的 worker 端（一個年份）：逐盤重新排盤、抽事實，用正式的渲染器（@ziwei/knowledge 的 render/）
// 產生每個主題的渲染行，與該讀本實際的渲染行逐字比對。不用共享事實欄，與 induce 的歸納完全獨立。
import readline from "node:readline";
import { TOPICS, type TopicId } from "@ziwei/domain";
import { FactBits, extractFacts, prepareBook, renderTopic, selectInList, type ListEntry, type PreparedBook, type RenderBook, type RenderedLine } from "@ziwei/knowledge";
import { to as copyTo } from "pg-copy-streams";
import { connect } from "../db.ts";
import { V4_AS_OF, chartOfKey } from "../derive/v4-scan.ts";
import { parseIntArray } from "./verify-year.ts";
import { blocks, genItem, groupKey } from "./select-run.ts";

export interface RenderVerifyInit {
  book: RenderBook;
  /** 渲染單元 id → 單元序（SharedArrayBuffer） */
  unitIdx: Int32Array;
  unitCount: number;
  /** （主題序 × 單元數 ＋ 單元序）→ 產生器 id；歸納時沒見過的是 -1（SharedArrayBuffer） */
  genOf: Int32Array;
  /** 單元序 → 家族序（未見過的行依家族歸帳） */
  famOf: Int32Array;
  familyCount: number;
  /** 單元原行（UTF-8 串接）與起點（長度 單元數＋1） */
  text: SharedArrayBuffer;
  textOff: Int32Array;
  maxGen: number;
  /** 行 id → select-run 的 KIND（切清單用，SharedArrayBuffer） */
  kind: Uint8Array;
  /** 有選句產生器的清單：組鍵 → 成員次序（內容單元 id；負數＝-產生器 id） */
  listGroups: Record<string, number[]>;
}

export interface RenderVerifyPartial {
  y: number;
  charts: number;
  readings: number;
  /** 依產生器 id：實際行數、逐字不一致、誤判（渲染出但實際沒有）、漏判（實際有但沒渲染）、switch 沒有值 */
  actual: Int32Array;
  mismatch: Int32Array;
  fp: Int32Array;
  fn: Int32Array;
  noCase: Int32Array;
  /** 依家族：歸納時沒見過（主題, 單元）的行數 */
  unseen: Int32Array;
  /** 同一讀本同一產生器實際有兩行以上 */
  multi: number;
  samples: { k: string; topic: string; gen: number; kind: string; actual?: string; rendered?: string }[];
}

let prepared: PreparedBook | null = null;

export async function renderVerifyYear(init: RenderVerifyInit, norm: string, y: number): Promise<RenderVerifyPartial> {
  prepared ??= prepareBook(init.book);
  const G = init.maxGen + 1;
  const out: RenderVerifyPartial = {
    y, charts: 0, readings: 0, actual: new Int32Array(G), mismatch: new Int32Array(G), fp: new Int32Array(G), fn: new Int32Array(G), noCase: new Int32Array(G),
    unseen: new Int32Array(init.familyCount), multi: 0, samples: [],
  };
  // 只在渲染書裡的產生器（歸納成功的）才判紅；歸納失敗的產生器的行在主流程記為未覆蓋
  const inBook = new Uint8Array(G);
  for (const g of init.book.generators) inBook[g.id] = 1;
  const textOf = (ui: number): string => Buffer.from(init.text, init.textOff[ui]!, init.textOff[ui + 1]! - init.textOff[ui]!).toString("utf8");
  const topicIdx = new Map(TOPICS.map((t, i) => [t.id as string, i]));
  const bits = new FactBits();
  const actualOf = new Map<number, number>();
  const ids: number[] = [];
  let curK = "";
  let facts: ReturnType<typeof extractFacts> | null = null;
  const sample = (s: RenderVerifyPartial["samples"][number]): void => {
    if (out.samples.length < 30) out.samples.push(s);
  };
  const rankOf = new Map(Object.entries(init.listGroups).map(([k, order]) => [k, new Map(order.map((m, i) => [m, i]))]));
  const selectGen = new Set(init.book.generators.filter((g) => g.select).map((g) => g.id));
  /** 清單上限：讀本裡實際的成員（內容單元、一般產生器）照實際出現，選句候選依上限決定去留 */
  const applyLists = (lines: RenderedLine[], lineIds: readonly number[], ti: number, topic: string): RenderedLine[] => {
    const entries: ListEntry[] = [];
    blocks(lineIds, init.kind, (sid, items) => {
      const gk = groupKey(sid, topic);
      const rk = rankOf.get(gk);
      if (!rk) return;
      for (const id of items) {
        const ui = id < init.unitIdx.length ? init.unitIdx[id]! : -1;
        const g = ui >= 0 ? init.genOf[ti * init.unitCount + ui]! : -1;
        if (g > 0 && selectGen.has(g)) continue;
        const item = g > 0 ? genItem(g) : id;
        const r = rk.get(item);
        if (r === undefined) throw new Error(`清單 ${gk} 出現次序表沒有的成員 ${item}：select-induce 之後讀本或單元變了`);
        entries.push({ group: gk, rank: r, cap: null });
      }
    });
    const cand: number[] = [];
    lines.forEach((l, i) => {
      if (!l.select) return;
      cand.push(i);
      entries.push({ group: l.select.group, rank: l.select.rank, cap: l.select.cap });
    });
    const keep = selectInList(entries);
    const drop = new Set<number>();
    cand.forEach((li, j) => {
      if (!keep[entries.length - cand.length + j]) drop.add(li);
    });
    return lines.filter((_, i) => !drop.has(i));
  };
  const db = await connect(`ontology-render-verify-${y}`);
  try {
    const stream = db.query(copyTo(`COPY (SELECT k, topic, line_ids FROM ${norm}.readings WHERE y = ${y} ORDER BY k, topic) TO STDOUT`));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const row of rl) {
      const a = row.indexOf("\t"), b = row.indexOf("\t", a + 1);
      const k = row.slice(0, a);
      const topic = row.slice(a + 1, b) as TopicId;
      const ti = topicIdx.get(topic);
      if (ti === undefined) throw new Error(`未知的主題：${topic}`);
      if (k !== curK) {
        curK = k;
        facts = extractFacts(chartOfKey(k), V4_AS_OF);
        out.charts++;
      }
      out.readings++;
      parseIntArray(row.slice(b + 1), ids);
      actualOf.clear();
      for (const id of ids) {
        const ui = id < init.unitIdx.length ? init.unitIdx[id]! : -1;
        if (ui < 0) continue;
        const g = init.genOf[ti * init.unitCount + ui]!;
        if (g < 0) {
          out.unseen[init.famOf[ui]!]!++;
          continue;
        }
        out.actual[g]!++;
        if (actualOf.has(g) && inBook[g]) out.multi++;
        actualOf.set(g, ui);
      }
      bits.load(facts!, topic);
      try {
        let lines = renderTopic(prepared, topic, bits);
        if (lines.some((l) => l.select)) lines = applyLists(lines, ids, ti, topic);
        for (const line of lines) {
          const g = line.generator;
          const ui = actualOf.get(g);
          if (!line.result.ok) {
            out.noCase[g]!++;
            if (ui !== undefined) actualOf.delete(g);
            sample({ k, topic, gen: g, kind: "noCase" });
            continue;
          }
          if (ui === undefined) {
            out.fp[g]!++;
            sample({ k, topic, gen: g, kind: "fp", rendered: line.result.text });
            continue;
          }
          actualOf.delete(g);
          const act = textOf(ui);
          if (act !== line.result.text) {
            out.mismatch[g]!++;
            sample({ k, topic, gen: g, kind: "mismatch", actual: act, rendered: line.result.text });
          }
        }
      } finally {
        bits.unload(facts!, topic);
      }
      for (const [g, ui] of actualOf) {
        out.fn[g]!++;
        if (inBook[g]) sample({ k, topic, gen: g, kind: "fn", actual: textOf(ui) });
      }
    }
  } finally {
    await db.end();
  }
  return out;
}
