// 單一年份的入庫：讀一次年份檔，同時餵給原樣與正規化兩種形狀（只做還沒完成的形狀）。
// 每個形狀一個 transaction；MANIFEST 斷言在 commit 之前，不符就 rollback，不留部分資料。
import type pg from "pg";
import { connect, type Schemas } from "./db.ts";
import { assertYearMatchesManifest, type Manifest, type ManifestYear } from "./manifest.ts";
import { readYearFile, type ReadStats, type V4Record } from "./source.ts";
import { copyBytea, copyIntArray, copyNullable, copyText, startCopy, type CopyWriter } from "./copy.ts";
import { isHeading, pyStrip, sha256, splitLines } from "./text.ts";
import { sourceId, type Shape } from "./schema.ts";

export interface YearTask {
  year: number;
  file: string;
  expected: ManifestYear;
  shapes: Shape[];
  schemas: Schemas;
  manifest: Manifest;
}

export interface YearResult {
  year: number;
  shapes: Shape[];
  charts: number;
  readings: number;
  rawBytes: number;
  tUtf16Mismatch: number;
  /** 這一年第一次寫進行表的行數（只有 norm）。 */
  newLines: number | null;
  /** 這一年不重複的行數（只有 norm，切行口徑為入庫口徑）。 */
  yearLines: number | null;
  seconds: number;
}

/** 正規化形狀在記憶體裡累積的一年份資料；行的 id 先用年內的區域 id，upsert 後才換成全域 id。 */
export class YearLines {
  readonly index = new Map<string, number>();
  readonly texts: string[] = [];
  readonly counts: number[] = [];
  readonly firstK: string[] = [];
  readonly firstTopic: string[] = [];
  readonly firstHeading: (string | null)[] = [];
  /** 區域 id → 這一行 strip 後若是標題，存標題文字；否則 null。 */
  private readonly headingOf: (string | null)[] = [];

  /** 依序加入一個讀本的所有行，回傳區域 id 陣列。標題狀態照 census.py：同一讀本內延續、含本行。 */
  addReading(k: string, topic: string, text: string): Int32Array {
    const parts = splitLines(text);
    const ids = new Int32Array(parts.length);
    let heading: string | null = null;
    for (let i = 0; i < parts.length; i++) {
      const line = parts[i]!;
      let lid = this.index.get(line);
      if (lid === undefined) {
        lid = this.texts.length;
        this.index.set(line, lid);
        this.texts.push(line);
        this.counts.push(0);
        const s = pyStrip(line);
        const own = s.length > 0 && isHeading(s) ? s : null;
        this.headingOf.push(own);
        this.firstK.push(k);
        this.firstTopic.push(topic);
        this.firstHeading.push(own ?? heading);
      }
      const h = this.headingOf[lid]!;
      if (h !== null) heading = h;
      this.counts[lid]!++;
      ids[i] = lid;
    }
    return ids;
  }
}

/** 年內的雜湊碰撞：同一年裡兩個不同的行算出同一個雜湊。不合併，直接失敗。 */
export function assertNoLocalCollision(texts: readonly string[], hashes: readonly Uint8Array[]): void {
  const seen = new Map<string, number>();
  for (let i = 0; i < hashes.length; i++) {
    const hex = Buffer.from(hashes[i]!).toString("hex");
    const j = seen.get(hex);
    if (j !== undefined && texts[j] !== texts[i]) {
      throw new HashCollisionError(hex, [texts[j]!, texts[i]!]);
    }
    seen.set(hex, i);
  }
}

export class HashCollisionError extends Error {
  readonly hash: string;
  constructor(hash: string, texts: string[]) {
    super(`行的雜湊碰撞：${hash} 對應到不同的文字（長度 ${texts.map((t) => t.length).join("／")}），拒絕合併`);
    this.name = "HashCollisionError";
    this.hash = hash;
  }
}

interface NormReading {
  k: string;
  topic: string;
  ids: Int32Array;
  sha: Buffer;
}

function chartFields(r: V4Record, src: number): string {
  return [copyText(r.k), r.y, r.m, r.d, r.h, r.g, copyNullable(r.ms), copyText(JSON.stringify(r.t)), src].join("\t");
}

async function rollbackQuietly(c: pg.Client | null, inTx: boolean): Promise<void> {
  if (c && inTx) {
    try {
      await c.query("ROLLBACK");
    } catch {
      // 連線已斷時 rollback 也會失敗；伺服器端會自行中止該 transaction
    }
  }
}

/** 掃描一個年份檔，每筆交給 `onRecord`；回傳讀檔統計。MANIFEST 斷言由呼叫端在 commit 前做。 */
export async function scanYear(task: Pick<YearTask, "file" | "manifest">, onRecord: (r: V4Record) => Promise<void> | void): Promise<ReadStats> {
  const stats: ReadStats = { rawBytes: 0, records: 0, zstSha256: "" };
  for await (const rec of readYearFile(task.file, task.manifest.topics, stats)) await onRecord(rec);
  return stats;
}

export async function loadYear(task: YearTask): Promise<YearResult> {
  const started = performance.now();
  const { year, schemas: s, manifest: m } = task;
  const topics = m.topics;
  const doRaw = task.shapes.includes("raw");
  const doNorm = task.shapes.includes("norm");
  let rawClient: pg.Client | null = null;
  let normClient: pg.Client | null = null;
  let rawTx = false;
  let normTx = false;
  // 進行中的 COPY；出錯時要先中止它，否則 ROLLBACK 會排在 COPY 後面卡住
  const openCopies = new Set<CopyWriter>();
  const track = (w: CopyWriter): CopyWriter => {
    openCopies.add(w);
    return w;
  };
  try {
    let rawCopy: CopyWriter | null = null;
    let rawSrc = 0;
    if (doRaw) {
      rawClient = await connect(`ontology-load-raw-${year}`);
      rawSrc = await sourceId(rawClient, s.raw, m);
      await rawClient.query("BEGIN");
      rawTx = true;
      // 正常情況下這兩句刪不到東西（未完成的年份不會有已 commit 的列）；留著是為了防手動改過狀態表
      await rawClient.query(`DELETE FROM ${s.raw}.charts WHERE y = $1`, [year]);
      await rawClient.query(`DELETE FROM ${s.raw}.load_status WHERE y = $1`, [year]);
      rawCopy = track(startCopy(rawClient, `COPY ${s.raw}.charts (k, y, m, d, h, g, ms, t, source_id, ${topics.join(", ")}) FROM STDIN`));
    }

    const lines = new YearLines();
    const chartRows: string[] = [];
    const readings: NormReading[] = [];
    let normSrc = 0;
    if (doNorm) {
      normClient = await connect(`ontology-load-norm-${year}`);
      normSrc = await sourceId(normClient, s.norm, m);
    }

    let tMismatch = 0;
    const stats = await scanYear(task, async (rec) => {
      for (const topic of topics) if (rec.t[topic] !== rec.c[topic]!.length) tMismatch++;
      if (rawCopy) {
        await rawCopy.write(`${chartFields(rec, rawSrc)}\t${topics.map((t) => copyText(rec.c[t]!)).join("\t")}`);
      }
      if (doNorm) {
        chartRows.push(chartFields(rec, normSrc));
        for (const topic of topics) {
          const text = rec.c[topic]!;
          readings.push({ k: rec.k, topic, ids: lines.addReading(rec.k, topic, text), sha: sha256(text) });
        }
      }
    });
    const rawCopied = rawCopy ? await rawCopy.end() : null;

    // MANIFEST 斷言：不符就丟錯，catch 裡 rollback，兩種形狀都不寫入
    assertYearMatchesManifest(task.expected, { charts: stats.records, rawBytes: stats.rawBytes, zstSha256: stats.zstSha256 });
    const nReadings = stats.records * topics.length;

    if (rawClient) {
      if (rawCopied !== stats.records) throw new Error(`${year} raw COPY 回報 ${rawCopied} 列，讀到 ${stats.records} 筆`);
      await insertStatus(rawClient, s.raw, "raw", year, stats, nReadings, tMismatch, started);
      await rawClient.query("COMMIT");
      rawTx = false;
    }

    let newLines: number | null = null;
    if (normClient) {
      const { globalIds, inserted } = await upsertLines(normClient, s.norm, normSrc, lines.texts);
      newLines = inserted;
      await normClient.query("BEGIN");
      normTx = true;
      for (const t of ["charts", "readings", "line_year", "load_status"]) {
        await normClient.query(`DELETE FROM ${s.norm}.${t} WHERE y = $1`, [year]);
      }
      const cc = track(startCopy(normClient, `COPY ${s.norm}.charts (k, y, m, d, h, g, ms, t, source_id) FROM STDIN`));
      for (const row of chartRows) await cc.write(row);
      if ((await cc.end()) !== stats.records) throw new Error(`${year} norm charts COPY 列數不符`);

      const rc = track(startCopy(normClient, `COPY ${s.norm}.readings (k, y, topic, line_ids, sha256) FROM STDIN`));
      for (const r of readings) {
        const gids = new Int32Array(r.ids.length);
        for (let i = 0; i < r.ids.length; i++) gids[i] = globalIds[r.ids[i]!]!;
        await rc.write(`${copyText(r.k)}\t${year}\t${r.topic}\t${copyIntArray(gids)}\t${copyBytea(r.sha)}`);
      }
      if ((await rc.end()) !== nReadings) throw new Error(`${year} readings COPY 列數不符`);

      const lc = track(startCopy(normClient, `COPY ${s.norm}.line_year (line_id, y, n, first_k, first_topic, first_heading) FROM STDIN`));
      for (let lid = 0; lid < lines.texts.length; lid++) {
        await lc.write(
          `${globalIds[lid]}\t${year}\t${lines.counts[lid]}\t${copyText(lines.firstK[lid]!)}\t${lines.firstTopic[lid]}\t${copyNullable(lines.firstHeading[lid]!)}`,
        );
      }
      if ((await lc.end()) !== lines.texts.length) throw new Error(`${year} line_year COPY 列數不符`);

      await insertStatus(normClient, s.norm, "norm", year, stats, nReadings, tMismatch, started);
      await normClient.query("COMMIT");
      normTx = false;
    }

    return {
      year,
      shapes: task.shapes,
      charts: stats.records,
      readings: nReadings,
      rawBytes: stats.rawBytes,
      tUtf16Mismatch: tMismatch,
      newLines,
      yearLines: doNorm ? lines.texts.length : null,
      seconds: (performance.now() - started) / 1000,
    };
  } catch (e) {
    for (const w of openCopies) await w.abort().catch(() => {});
    await rollbackQuietly(rawClient, rawTx);
    await rollbackQuietly(normClient, normTx);
    throw e;
  } finally {
    await rawClient?.end().catch(() => {});
    await normClient?.end().catch(() => {});
  }
}

async function insertStatus(
  c: pg.Client, schema: string, shape: Shape, year: number, stats: ReadStats, readings: number, tMismatch: number, started: number,
): Promise<void> {
  await c.query(
    `INSERT INTO ${schema}.load_status (y, shape, charts, readings, raw_bytes, zst_sha256, t_utf16_mismatch, seconds)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [year, shape, stats.records, readings, stats.rawBytes, stats.zstSha256, tMismatch, (performance.now() - started) / 1000],
  );
}

/**
 * 把一年的不重複行寫進行表並取回全域 id。在該年的 transaction 之外、以自動 commit 執行：
 * 行表是只增不改的去重表，長 transaction 持有它的唯一鍵會讓並行的年份互相等待。
 * 依雜湊排序後插入，讓並行的 upsert 取得唯一鍵的順序一致，不會死結。
 * 該年之後若失敗，這裡插入的行沒有 line_year 指向它，finalize 會清掉。
 */
async function upsertLines(c: pg.Client, schema: string, src: number, texts: readonly string[]): Promise<{ globalIds: Int32Array; inserted: number }> {
  const hashes = texts.map((t) => sha256(t));
  assertNoLocalCollision(texts, hashes);
  await c.query(`CREATE TEMP TABLE IF NOT EXISTS tmp_lines (lid integer PRIMARY KEY, sha256 bytea NOT NULL, text text NOT NULL)`);
  await c.query(`TRUNCATE tmp_lines`);
  const w = startCopy(c, `COPY tmp_lines (lid, sha256, text) FROM STDIN`);
  for (let i = 0; i < texts.length; i++) await w.write(`${i}\t${copyBytea(hashes[i]!)}\t${copyText(texts[i]!)}`);
  await w.end();
  const ins = await c.query(
    `INSERT INTO ${schema}.lines (text, sha256, source_id)
     SELECT text, sha256, $1 FROM tmp_lines ORDER BY sha256
     ON CONFLICT (sha256) DO NOTHING`,
    [src],
  );
  // 碰撞偵測：雜湊相同就取回行表裡的文字逐字比對，不同就失敗
  const res = await c.query<{ lid: number; id: number; same: boolean }>(
    `SELECT t.lid, l.id, l.text = t.text AS same FROM tmp_lines t JOIN ${schema}.lines l ON l.sha256 = t.sha256`,
  );
  if (res.rows.length !== texts.length) throw new Error(`行表取回 ${res.rows.length} 個 id，預期 ${texts.length}`);
  const globalIds = new Int32Array(texts.length).fill(-1);
  for (const row of res.rows) {
    if (!row.same) throw new HashCollisionError(Buffer.from(hashes[row.lid]!).toString("hex"), [texts[row.lid]!, "（行表中的既有文字）"]);
    globalIds[row.lid] = row.id;
  }
  if (globalIds.includes(-1)) throw new Error("行表 id 對應不完整");
  return { globalIds, inserted: ins.rowCount ?? 0 };
}
