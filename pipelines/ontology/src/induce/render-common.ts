// 渲染產生器（P2-3d2b）的共用部分：渲染行 → 家族＋槽位值、渲染書的 values、kg 的表、從 kg 讀回渲染書。
//
// 家族＝kg.templates.family（星＋四化＋亮度的串列收成 {STARS}）再接上行的頭尾空白。一個家族的各樣板只差在串列的形狀，
// 所以串列整段當一個槽位（run），由渲染器依事實排出；其餘槽位（宮、四化、數字、五行局…）是純量。
import { ALL_BRIGHTNESSES, SIHUA, type TopicId } from "@ziwei/domain";
import { domainNames, type RenderBook, type RenderGenerator, type RenderValues, type SlotExpr } from "@ziwei/knowledge";
import type pg from "pg";
import { STAR_LIST_RE, familyKey } from "../units/classify.ts";
import { KG } from "../units/schema.ts";
import { V4_BRIGHTNESS_ALIASES } from "../units/vocab.ts";
import { groupKey, isGenItem, loadSelect } from "./select-run.ts";

const MARKER_RE = /\{(S\*|S|J|P|B|H|GZ|N)\}/gu;
const FAMILY_SLOT_RE = /\{(STARS|S\*|S|J|P|B|H|GZ|N)\}/gu;

export interface Decomposed {
  /** 家族文字（頭尾空白已接上），槽位寫成 {STARS}、{P}… */
  family: string;
  /** 家族的固定文字片段（parts.length = kinds.length + 1） */
  parts: string[];
  /** 每個家族槽位的種類：STARS＝串列 */
  kinds: string[];
  /** 每個家族槽位在這一行的值（簡體原文） */
  values: string[];
}

/** 一行（樣板＋槽位值）→ 家族＋家族槽位值。還原（parts 與 values 交錯）一定等於原行，呼叫端會斷言。 */
export function decompose(template: string, slots: readonly string[], lead: string, trail: string): Decomposed {
  const marks = [...template.matchAll(MARKER_RE)];
  if (marks.length !== slots.length) throw new Error(`樣板槽位數 ${marks.length} ≠ 值 ${slots.length}：${template.slice(0, 60)}`);
  const fill = (from: number, to: number): string => {
    let out = "";
    let pos = from;
    marks.forEach((m, i) => {
      if (m.index < from || m.index >= to) return;
      out += template.slice(pos, m.index) + slots[i]!;
      pos = m.index + m[0].length;
    });
    return out + template.slice(pos, to);
  };
  const family = lead + familyKey(template) + trail;
  const parts: string[] = [];
  const kinds: string[] = [];
  const values: string[] = [];
  let pos = 0;
  let acc = lead;
  const runs = [...template.matchAll(new RegExp(STAR_LIST_RE.source, "gu"))];
  let ri = 0;
  let mi = 0;
  while (pos < template.length) {
    const run = runs[ri];
    const mark = marks[mi];
    if (run && run.index === pos) {
      parts.push(acc);
      acc = "";
      kinds.push("STARS");
      values.push(fill(run.index, run.index + run[0].length));
      pos = run.index + run[0].length;
      while (marks[mi] && marks[mi]!.index < pos) mi++;
      ri++;
    } else if (mark && mark.index === pos) {
      parts.push(acc);
      acc = "";
      kinds.push(mark[1]!);
      values.push(slots[mi]!);
      pos += mark[0].length;
      mi++;
    } else {
      const next = Math.min(run?.index ?? template.length, mark?.index ?? template.length);
      acc += template.slice(pos, next);
      pos = next;
    }
  }
  parts.push(acc + trail);
  const fam = [...family.matchAll(FAMILY_SLOT_RE)].map((m) => m[1]!);
  if (fam.join(",") !== kinds.join(",")) throw new Error(`家族槽位與切出的槽位不一致：${family.slice(0, 60)}`);
  return { family, parts, kinds, values };
}

export const joinParts = (parts: readonly string[], values: readonly string[]): string => parts.map((p, i) => p + (i < values.length ? values[i]! : "")).join("");

/** 渲染書的字面值：星名、宮名取 domain 的上游名；四化寫成「化X」；粗分取 v4 的兩字標籤，7 級取 domain（含「闲」）。 */
export function renderValues(): RenderValues {
  const toneWord = (id: "miao" | "xian"): string => Object.entries(V4_BRIGHTNESS_ALIASES).find(([, v]) => v === id)![0];
  return {
    ...domainNames(),
    hua: Object.fromEntries(SIHUA.map((h) => [h.id, `化${h.upstream}`])) as RenderValues["hua"],
    tone: { bright: toneWord("miao"), dim: toneWord("xian") },
    level: Object.fromEntries(ALL_BRIGHTNESSES.map((b) => [b.id, b.upstream])),
  };
}

/** ok＝出現條件與槽位都有；select＝出現條件交給選句模型（kg.select_rules，item = -id），槽位有；fail＝沒做出來 */
export const RENDER_STATUSES = ["ok", "select", "fail"] as const;

const lit = (s: string): string => `'${s.replaceAll("'", "''")}'`;

/** kg.render_generators／kg.render_stats 的 DDL。不對 kg.units 建外鍵：units build 不必登記下游，改由 render-verify 比對單元摘要。 */
export function renderDdl(): string {
  const k = KG;
  return `
DROP TABLE IF EXISTS ${k}.select_rules;
DROP TABLE IF EXISTS ${k}.select_groups;
DROP TABLE IF EXISTS ${k}.render_generators;
DROP TABLE IF EXISTS ${k}.render_stats;
CREATE TABLE ${k}.render_generators (
  id integer PRIMARY KEY,
  family text NOT NULL,
  topic text NOT NULL,
  split_key text NOT NULL,
  status text NOT NULL CHECK (status IN (${RENDER_STATUSES.map(lit).join(", ")})),
  parts jsonb NOT NULL,
  presence jsonb,
  slots jsonb,
  units integer[] NOT NULL,
  support integer NOT NULL,
  occurrences bigint NOT NULL,
  fail_reason text,
  detail jsonb NOT NULL,
  CHECK ((status = 'ok') = (presence IS NOT NULL AND slots IS NOT NULL AND fail_reason IS NULL) OR status = 'select'),
  CHECK (status <> 'select' OR (presence IS NULL AND slots IS NOT NULL AND fail_reason IS NULL)),
  UNIQUE (family, topic, split_key)
);
CREATE TABLE ${k}.render_stats (key text PRIMARY KEY, value text NOT NULL, note text NOT NULL);
COMMENT ON TABLE ${k}.render_generators IS ${lit("渲染單元的產生器（P2-3d2b）：一列一個（家族, 主題[, 分拆鍵]）。presence 是出現條件（事實名稱的 DNF，「!」＝否定），成立就出現恰好一行；slots 是每個槽位的算法（const／switch／run，見 @ziwei/knowledge 的 render/book.ts）。由 `v4 render-induce` 整表重建，`v4 render-verify` 全量逐字比對。")};
COMMENT ON COLUMN ${k}.render_generators.split_key IS ${lit("同一讀本裡同一家族會出現多行時（例：兩個三合宮），依純量槽位值拆成多個產生器，這是拆分的鍵；沒拆是空字串")};
COMMENT ON COLUMN ${k}.render_generators.units IS ${lit("歸到這個產生器的渲染單元（kg.units.id）")};
COMMENT ON COLUMN ${k}.render_generators.support IS ${lit("出現的盤數（＝讀本數，一盤一個主題一份讀本）")};
COMMENT ON COLUMN ${k}.render_generators.detail IS ${lit("歸納過程的紀錄：串列槽位選中的算法、switch 的值數、失敗時的例子")};
COMMENT ON TABLE ${k}.render_stats IS ${lit("render-induce 的數字（單元摘要、產生器數、失敗數）；render-verify 用單元摘要確認 kg.units 沒有在歸納後被換掉")};
`;
}

/**
 * 從 kg 讀回渲染書：status = 'ok' 的產生器，加上 status = 'select' 而且 kg.select_rules 有自然條件規則的產生器
 * （presence＝自然條件，select＝{組, 次序, 上限}）。其餘算沒做出來（failed），原因逐個回報在 unresolved。
 */
export async function loadRenderBook(db: pg.Client): Promise<{ book: RenderBook; units: Map<number, number[]>; failed: number; selected: number; unresolved: string[] }> {
  const r = await db.query<{ id: number; family: string; topic: TopicId; status: string; parts: string[]; presence: string[][] | null; slots: SlotExpr[] | null; units: number[]; fail_reason: string | null }>(
    `SELECT id, family, topic, status, parts, presence, slots, units, fail_reason FROM ${KG}.render_generators ORDER BY id`,
  );
  const sel = await loadSelect(db);
  const ruleOf = new Map((sel?.rules ?? []).filter((x) => isGenItem(x.item)).map((x) => [-x.item, x]));
  const failOf = new Map((sel?.failed ?? []).filter((x) => isGenItem(x.item)).map((x) => [-x.item, x.reason]));
  const generators: RenderGenerator[] = [];
  const units = new Map<number, number[]>();
  const unresolved: string[] = [];
  let failed = 0, selected = 0;
  for (const g of r.rows) {
    units.set(g.id, g.units);
    if (g.status === "ok") {
      generators.push({ id: g.id, family: g.family, topic: g.topic, parts: g.parts, slots: g.slots!, presence: g.presence! });
      continue;
    }
    failed++;
    if (g.status !== "select") {
      unresolved.push(`產生器 ${g.id}（${g.topic}）：${g.fail_reason}`);
      continue;
    }
    const rule = ruleOf.get(g.id);
    if (!sel) unresolved.push(`產生器 ${g.id}（${g.topic}）：交給選句，但 ${KG}.select_rules 不存在（先跑 select-induce）`);
    else if (!rule) unresolved.push(`產生器 ${g.id}（${g.topic}）：選句沒做出來：${(failOf.get(g.id) ?? "select_rules 沒有這一列").slice(0, 160)}`);
    else if (rule.kind !== "natural") unresolved.push(`產生器 ${g.id}（${g.topic}）：選句規則是依附（${rule.kind}），渲染書只支援自然條件`);
    else {
      failed--;
      selected++;
      generators.push({ id: g.id, family: g.family, topic: g.topic, parts: g.parts, slots: g.slots!, presence: rule.natural!, select: { group: groupKey(rule.sid, rule.topic), rank: rule.rank, cap: rule.cap } });
    }
  }
  return { book: { version: 2, values: renderValues(), generators }, units, failed, selected, unresolved };
}
