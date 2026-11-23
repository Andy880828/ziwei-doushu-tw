// 讀 v4_norm 的不重複行與來源（唯讀）。整張行表約 99.6 萬列、200 MB，一次讀進記憶體。
import type pg from "pg";
import { to as copyTo } from "pg-copy-streams";
import readline from "node:readline";

export interface SourceLine {
  id: number;
  text: string;
  occurrences: number;
  sourceId: number;
}

/** COPY TO 的 text 格式會輸出的跳脫序列（PostgreSQL 文件：控制字元用 \b \f \n \r \t \v，不輸出八進位與十六進位）。 */
const UNESCAPE: Readonly<Record<string, string>> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\" };

/** COPY text 格式的反跳脫。遇到不認得的序列就丟錯，不猜。 */
export function uncopyText(s: string): string {
  if (!s.includes("\\")) return s;
  return s.replace(/\\(.)/gsu, (_m, c: string) => {
    const r = UNESCAPE[c];
    if (r === undefined) throw new Error(`COPY 輸出含未預期的跳脫序列 \\${c}`);
    return r;
  });
}

export async function readSourceLines(client: pg.Client, norm = "v4_norm"): Promise<SourceLine[]> {
  const out: SourceLine[] = [];
  const stream = client.query(copyTo(`COPY (SELECT id, occurrences, source_id, text FROM ${norm}.lines ORDER BY id) TO STDOUT`));
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  for await (const row of rl) {
    const a = row.indexOf("\t");
    const b = row.indexOf("\t", a + 1);
    const c = row.indexOf("\t", b + 1);
    const occ = row.slice(a + 1, b);
    if (occ === "\\N") throw new Error(`${norm}.lines.occurrences 有 NULL（尚未 finalize），不能建單元表`);
    out.push({ id: Number(row.slice(0, a)), occurrences: Number(occ), sourceId: Number(row.slice(b + 1, c)), text: uncopyText(row.slice(c + 1)) });
  }
  return out;
}

export interface SourceRow {
  id: number;
  dataset: string;
  releaseTag: string;
  license: string;
  licenseSpdx: string;
}

export async function readSources(client: pg.Client, norm = "v4_norm"): Promise<SourceRow[]> {
  const r = await client.query<{ id: number; dataset: string; release_tag: string; license: string; license_spdx: string }>(
    `SELECT id, dataset, release_tag, license, license_spdx FROM ${norm}.sources ORDER BY id`,
  );
  return r.rows.map((x) => ({ id: x.id, dataset: x.dataset, releaseTag: x.release_tag, license: x.license, licenseSpdx: x.license_spdx }));
}

/** 以 COPY 串流任意查詢，每列拆欄並反跳脫；NULL 回傳 null。 */
export async function copyRows(client: pg.Client, sql: string, onRow: (fields: (string | null)[]) => void): Promise<number> {
  const stream = client.query(copyTo(`COPY (${sql}) TO STDOUT`));
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let n = 0;
  for await (const row of rl) {
    onRow(row.split("\t").map((f) => (f === "\\N" ? null : uncopyText(f))));
    n++;
  }
  return n;
}
