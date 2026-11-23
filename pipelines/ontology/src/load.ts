// load 子命令：建 schema、逐年並行入庫、空間守門、finalize。
import path from "node:path";
import type pg from "pg";
import { connect, loadLockKey, type Schemas } from "./db.ts";
import type { Manifest } from "./manifest.ts";
import { ensureSchemas, type Shape } from "./schema.ts";
import type { YearResult, YearTask } from "./load-year.ts";
import { runPool } from "./pool.ts";
import { describeError, log } from "./log.ts";
import { freeLabel, gib, locateVhdx, lowestFree, MIN_FREE_BYTES, watchedDisks } from "./disk.ts";

export interface LoadOptions {
  schemas: Schemas;
  manifest: Manifest;
  rawDir: string;
  years: number[];
  shapes: Shape[];
  workers: number;
}

async function doneYears(c: pg.Client, schema: string): Promise<Set<number>> {
  const r = await c.query<{ y: number }>(`SELECT y FROM ${schema}.load_status`);
  return new Set(r.rows.map((x) => x.y));
}

export async function runLoad(o: LoadOptions): Promise<number> {
  const t0 = performance.now();
  const main = await connect("ontology-load-main");
  try {
    const lock = await main.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [loadLockKey(o.schemas)]);
    if (!lock.rows[0]?.ok) throw new Error("另一個 load 正在對同一組 schema 執行，拒絕並行");
    const vhdx = locateVhdx();
    const disks = watchedDisks(vhdx);
    log("INFO", "load", `實驗庫 vhdx：${vhdx.file}（來源：${vhdx.source}）；守 ${disks.join("、")}`);
    const free0 = lowestFree(disks);
    log("INFO", "load", `${freeLabel(disks)}（門檻 ${gib(MIN_FREE_BYTES)}）`);
    if (free0.bytes < MIN_FREE_BYTES) throw new Error(`${free0.disk} 剩餘 ${gib(free0.bytes)} 低於門檻，不開工`);
    await ensureSchemas(main, o.schemas, o.manifest, o.shapes);

    const done: Record<Shape, Set<number>> = {
      raw: o.shapes.includes("raw") ? await doneYears(main, o.schemas.raw) : new Set(),
      norm: o.shapes.includes("norm") ? await doneYears(main, o.schemas.norm) : new Set(),
    };
    const tasks: YearTask[] = [];
    for (const year of o.years) {
      const expected = o.manifest.files.find((f) => f.year === year);
      if (!expected) throw new Error(`MANIFEST 沒有 ${year} 年`);
      const shapes = o.shapes.filter((sh) => !done[sh].has(year));
      if (shapes.length === 0) continue;
      tasks.push({ year, file: path.join(o.rawDir, `year-${year}.jsonl.zst`), expected, shapes, schemas: o.schemas, manifest: o.manifest });
    }
    log("INFO", "load", `選定 ${o.years.length} 年、形狀 ${o.shapes.join("+")}；已完成而跳過 ${o.years.length - tasks.length} 年；待做 ${tasks.length} 年；workers=${o.workers}`);

    let diskStop = false;
    const outcome = await runPool<YearTask, YearResult>("load", tasks, o.workers, null, {
      onResult: (task, r) => {
        const free = lowestFree(disks);
        log(
          "INFO", "load",
          `${r.year} 完成 [${r.shapes.join("+")}] charts=${r.charts} readings=${r.readings} rawBytes=${r.rawBytes} ` +
            `t≠utf16=${r.tUtf16Mismatch} yearLines=${r.yearLines ?? "-"} newLines=${r.newLines ?? "-"} ${r.seconds.toFixed(1)}s；${freeLabel(disks)}`,
        );
        if (free.bytes < MIN_FREE_BYTES) {
          diskStop = true;
          log("ERROR", "load", `${free.disk} 剩餘 ${gib(free.bytes)} 低於門檻 ${gib(MIN_FREE_BYTES)}，停止派工並中止執行中的年份（${task.year} 之後）`);
          return "stop";
        }
        return "continue";
      },
      onError: (task, error) => log("ERROR", "load", `${task.year} [${task.shapes.join("+")}] 失敗，該年已 rollback：\n${error}`),
    });

    const failed = outcome.failed.length + outcome.skipped.length;
    if (o.shapes.includes("norm") && failed === 0) await finalize(main, o.schemas.norm);
    await reportSizes(main, o.schemas, o.shapes);
    log("INFO", "size", freeLabel(disks));
    const secs = (performance.now() - t0) / 1000;
    log(
      failed === 0 ? "INFO" : "ERROR", "load",
      `結束：成功 ${outcome.done.length}、失敗 ${outcome.failed.length}（${outcome.failed.map((f) => f.task.year).join(",") || "無"}）、` +
        `未執行 ${outcome.skipped.length}${diskStop ? "（空間不足）" : ""}；總耗時 ${secs.toFixed(0)}s`,
    );
    return failed === 0 ? 0 : 1;
  } catch (e) {
    log("ERROR", "load", describeError(e));
    return 1;
  } finally {
    await main.end();
  }
}

/**
 * 由 line_year 算出 lines 的出現次數與首見欄位，並清掉沒有任何年份指向的行（失敗年份留下的孤兒）。
 * 結果只取決於資料，與並行入庫的順序無關。冪等，可重跑。
 */
export async function finalize(c: pg.Client, norm: string): Promise<void> {
  const t0 = performance.now();
  await c.query("BEGIN");
  try {
    const orphans = await c.query(`DELETE FROM ${norm}.lines l WHERE NOT EXISTS (SELECT 1 FROM ${norm}.line_year ly WHERE ly.line_id = l.id)`);
    const upd = await c.query(`
      UPDATE ${norm}.lines l
      SET occurrences = s.n, first_y = f.y, first_k = f.first_k, first_topic = f.first_topic, first_heading = f.first_heading
      FROM (SELECT line_id, sum(n) AS n FROM ${norm}.line_year GROUP BY line_id) s
      JOIN (SELECT DISTINCT ON (line_id) line_id, y, first_k, first_topic, first_heading
            FROM ${norm}.line_year ORDER BY line_id, y) f USING (line_id)
      WHERE l.id = s.line_id`);
    await c.query("COMMIT");
    log("INFO", "finalize", `${norm}.lines：清掉孤兒 ${orphans.rowCount} 行、更新 ${upd.rowCount} 行，${((performance.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  }
}

export async function reportSizes(c: pg.Client, s: Schemas, shapes: readonly Shape[]): Promise<void> {
  const schemas = shapes.map((sh) => (sh === "raw" ? s.raw : s.norm));
  const r = await c.query<{ name: string; bytes: string }>(
    `SELECT n.nspname || '.' || c.relname AS name, pg_total_relation_size(c.oid) AS bytes
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ANY($1) AND c.relkind = 'r' ORDER BY 2 DESC`,
    [schemas],
  );
  let total = 0;
  for (const row of r.rows) {
    total += Number(row.bytes);
    log("INFO", "size", `${row.name} ${gib(Number(row.bytes))}（${row.bytes} bytes）`);
  }
  log("INFO", "size", `合計 ${gib(total)}`);
}
