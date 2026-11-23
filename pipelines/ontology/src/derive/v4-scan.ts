// derive/ 底下各支腳本共用：盤鍵 → 引擎命盤、串流讀全量讀本、v4 兩種「星＋亮度」行的解析。
// 只讀 v4_norm，不寫入。連線一律走 ../db.ts（密碼只從環境變數或 .env 讀，不印出）。
import readline from "node:readline";
import type pg from "pg";
import { to as copyTo } from "pg-copy-streams";
import { DEFAULT_LEAP_MONTH_POLICY, SIHUA, branchIndex, starByUpstream, type SihuaId, type StarId } from "@ziwei/domain";
import { CHART_PROFILE_SETTINGS, natalChart, type NatalChart, type Ymd } from "@ziwei/engine";

/**
 * v4 的「現在」：P2-3a §3.5 實測 v4 以農曆 2026 年算虛歲（目前大限 10,689／10,689 相符）。
 * 引擎的 natalAsOf 收公曆日期再換成農曆年；2026-06-01 落在農曆 2026 年（正月初一是 2026-02-17）。
 */
export const V4_AS_OF: Ymd = { year: 2026, month: 6, day: 1 };

/** 盤鍵 `YYYY-MM-DD-時辰支-性別` → 上游口徑的本命盤（與入庫、P2-3a 相同的口徑：預設閏月、上游 originMonthDayOverflow）。 */
export function chartOfKey(k: string): NatalChart {
  const m = /^(\d{4})-(\d{2})-(\d{2})-(\d{1,2})-(male|female)$/.exec(k);
  if (!m) throw new Error(`盤鍵格式不對：${k}`);
  return natalChart(
    { year: +m[1]!, month: +m[2]!, day: +m[3]!, hourBranchIndex: +m[4]!, gender: m[5] as "male" | "female", leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY },
    { originMonthDayOverflow: CHART_PROFILE_SETTINGS.upstream.originMonthDayOverflow },
  );
}

export interface ReadingRow {
  k: string;
  topic: string;
  lineIds: number[];
}

/**
 * 依盤鍵排序串流全部讀本（約 877 萬列）。同一盤的 13 個主題連續出現，呼叫端只需對每個新盤鍵排一次盤。
 * `where` 只給腳本內寫死的條件（例如抽樣），不接受外部輸入。
 */
export async function* streamReadings(db: pg.Client, where = "true"): AsyncGenerator<ReadingRow> {
  const stream = db.query(copyTo(`COPY (SELECT k, topic, line_ids FROM v4_norm.readings WHERE ${where} ORDER BY k, topic) TO STDOUT`));
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const row of rl) {
    const a = row.indexOf("\t");
    const b = row.indexOf("\t", a + 1);
    const arr = row.slice(b + 2, -1);
    yield { k: row.slice(0, a), topic: row.slice(a + 1, b), lineIds: arr === "" ? [] : arr.split(",").map(Number) };
  }
}

export interface V4Source {
  dataset: string;
  releaseTag: string;
  licenseSpdx: string;
}

/** v4_norm.sources 必須恰好一列（入庫時寫入）；多於一列就不知道表該標哪個版本，直接失敗。 */
export async function readV4Source(db: pg.Client): Promise<V4Source> {
  const r = await db.query<{ dataset: string; release_tag: string; license_spdx: string }>(`SELECT dataset, release_tag, license_spdx FROM v4_norm.sources`);
  if (r.rows.length !== 1) throw new Error(`v4_norm.sources 應為 1 列，實際 ${r.rows.length} 列`);
  const s = r.rows[0]!;
  return { dataset: s.dataset, releaseTag: s.release_tag, licenseSpdx: s.license_spdx };
}

export async function linesLike(db: pg.Client, pattern: string): Promise<Map<number, string>> {
  const r = await db.query<{ id: number; text: string }>(`SELECT id, text FROM v4_norm.lines WHERE text LIKE $1`, [pattern]);
  return new Map(r.rows.map((x) => [x.id, x.text]));
}

const SIHUA_BY_UP: ReadonlyMap<string, SihuaId> = new Map(SIHUA.map((h) => [h.upstream, h.id]));

function starOf(name: string, line: string): StarId {
  const s = starByUpstream(name);
  if (!s) throw new Error(`v4 行裡有不認得的星名 ${JSON.stringify(name)}：${line}`);
  return s.id;
}

/**
 * 三方四正行（`▍**本宫 · 官禄**：…`、`▍**官禄三合·财帛 · 财帛**：…`、`▍**官禄对宫·夫妻 · 夫妻**：…`）。
 * 冒號後是「宮名空宫」，或以「、」分隔的主星，各自可帶「化X」與粗分亮度「（庙旺）」「（落陷）」；不帶亮度＝不標。
 */
export const R3_LINE = /^▍\*\*(?:本宫|.+?(?:三合|对宫)·.+?) · (.+?)\*\*：(.+)$/;
export type V4Mark = "bright" | "dim" | "unmarked";
export interface R3Part {
  star: StarId;
  hua: SihuaId | null;
  mark: V4Mark;
}
export interface R3Parsed {
  palaceUp: string;
  /** null＝空宮 */
  parts: R3Part[] | null;
}

export function parseR3(text: string): R3Parsed | null {
  const m = R3_LINE.exec(text);
  if (!m) return null;
  const palaceUp = m[1]!;
  const body = m[2]!;
  if (body === `${palaceUp}空宫`) return { palaceUp, parts: null };
  const parts = body.split("、").map((p): R3Part => {
    const x = /^(.+?)(?:化(.))?(（庙旺）|（落陷）)?$/.exec(p);
    if (!x) throw new Error(`三方四正行的星段格式不對：${p}｜${text}`);
    const hua = x[2] === undefined ? null : SIHUA_BY_UP.get(x[2]);
    if (hua === undefined) throw new Error(`三方四正行的四化不認得：${p}｜${text}`);
    return { star: starOf(x[1]!, text), hua, mark: x[3] === "（庙旺）" ? "bright" : x[3] === "（落陷）" ? "dim" : "unmarked" };
  });
  return { palaceUp, parts };
}

/** 應期行：`· 〔倪师断法·应期〕当前大限(a-b岁)走【X宫】：星[级]、星；…`。7 級亮度在方括號裡，沒有方括號＝不標。 */
export const YINGQI_LINE = /^· 〔倪师断法·应期〕当前大限\((\d+)-(\d+)岁\)走【(.+?)】：(.+?)；/;
export interface YingqiPart {
  star: StarId;
  /** 方括號內的原字（簡體）；null＝不標 */
  level: string | null;
}
export interface YingqiParsed {
  startAge: number;
  endAge: number;
  palaceUp: string;
  parts: YingqiPart[];
}

export function parseYingqi(text: string): YingqiParsed | null {
  const m = YINGQI_LINE.exec(text);
  if (!m) return null;
  // 大限宮是空宮時寫「空宫」，不借星
  const parts = m[4] === "空宫" ? [] : m[4]!.split("、").map((p): YingqiPart => {
    const x = /^([^[\]]+?)(?:\[(.)\])?$/.exec(p);
    if (!x) throw new Error(`應期行的星段格式不對：${p}｜${text}`);
    return { star: starOf(x[1]!, text), level: x[2] ?? null };
  });
  return { startAge: +m[1]!, endAge: +m[2]!, palaceUp: m[3]!, parts };
}

/** 每顆星在這張盤落在哪個地支（子=0）。座標一律用引擎的落宮。 */
export function starBranches(c: NatalChart): Map<StarId, number> {
  const out = new Map<StarId, number>();
  for (const p of c.palaces) {
    const b = branchIndex(p.branch.id);
    for (const s of p.stars) out.set(s, b);
  }
  return out;
}
