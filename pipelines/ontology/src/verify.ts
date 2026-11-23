// verify 子命令：獨立於 load，從資料庫重算每一個驗收數字並與預期比對。任何一項不等就以非 0 結束。
import type pg from "pg";
import { connect, type Schemas } from "./db.ts";
import type { Manifest } from "./manifest.ts";
import { runPool } from "./pool.ts";
import { censusLine, sha256 } from "./text.ts";
import type { Findings, VerifyShared, VerifyYearResult, VerifyYearTask } from "./verify-year.ts";
import { describeError, log } from "./log.ts";

export interface VerifyOptions {
  schemas: Schemas;
  manifest: Manifest;
  years: number[];
  workers: number;
  verbatimEvery: number;
  /** 普查的預期值（data/derived/census/census.json）；只在驗全部年份時需要。 */
  census: { line_unique: number; line_total: number } | null;
}

/**
 * 每一項檢查的母體。部分年份模式下，預期值與實際值必須來自同一個母體，否則就是誤報：
 * - `selection`：實際值與預期值都限定在所選年份（逐年 worker 的結果、以 y 篩選的計數）。
 * - `library`：拿庫裡的東西跟它自己比（例如行文字對自己的 sha256），與選了哪些年份無關。
 * - `complete`：只有涵蓋全部年份才有意義（出現次數、孤兒行、普查口徑、庫裡沒有多餘年份）。部分年份一律 SKIP。
 */
export type CheckScope = "selection" | "library" | "complete";
export type CheckStatus = "PASS" | "FAIL" | "SKIP";

export interface Check {
  name: string;
  scope: CheckScope;
  ok: boolean;
  detail: string;
}

export interface ResolvedCheck {
  name: string;
  status: CheckStatus;
  detail: string;
}

/**
 * 每一項檢查最後印成什麼，只在這裡決定：
 * - 部分年份：`complete` 一律 SKIP（不印 PASS 也不印 FAIL）。
 * - 有年份驗證失敗：依逐年結果加總的 `selection`／`complete` 項都不完整，不可顯示成 PASS。
 */
export function resolveChecks(checks: readonly Check[], partial: { years: number[] } | null, failedYears: readonly number[]): ResolvedCheck[] {
  return checks.map((c): ResolvedCheck => {
    if (partial && c.scope === "complete") {
      return { name: c.name, status: "SKIP", detail: `部分年份（${describeYears(partial.years)}）：這一項要涵蓋全部年份才有意義` };
    }
    if (failedYears.length > 0 && c.scope !== "library" && c.ok) {
      return { name: c.name, status: "FAIL", detail: `${c.detail}（不完整：${failedYears.join(",")} 年驗證失敗）` };
    }
    return { name: c.name, status: c.ok ? "PASS" : "FAIL", detail: c.detail };
  });
}

function describeYears(ys: readonly number[]): string {
  return ys.length <= 5 ? ys.join(",") : `${ys.length} 年：${ys[0]}…${ys[ys.length - 1]}`;
}

function eq(name: string, scope: CheckScope, actual: number, expected: number): Check {
  return { name, scope, ok: actual === expected, detail: `實際 ${actual}，預期 ${expected}` };
}

function none(name: string, f: Findings): Check {
  return { name, scope: "selection", ok: f.count === 0, detail: f.count === 0 ? "0 筆" : `${f.count} 筆，例：${f.sample.join("、")}` };
}

function merge(fs: Findings[]): Findings {
  return { count: fs.reduce((a, f) => a + f.count, 0), sample: fs.flatMap((f) => f.sample).slice(0, 10) };
}

async function count(c: pg.Client, sql: string, params: unknown[] = []): Promise<number> {
  const r = await c.query<{ n: string }>(sql, params);
  return Number(r.rows[0]!.n);
}

export async function runVerify(o: VerifyOptions): Promise<number> {
  const t0 = performance.now();
  const { raw, norm } = o.schemas;
  const files = o.manifest.files.filter((f) => o.years.includes(f.year));
  const years = files.map((f) => f.year);
  const partial = files.length === o.manifest.files.length ? null : { years };
  let failedYears: number[] = [];
  const expCharts = files.reduce((a, f) => a + f.charts, 0);
  const expReadings = files.reduce((a, f) => a + f.readings, 0);
  const checks: Check[] = [];
  const c = await connect("ontology-verify-main");
  try {
    // 1. 空跑防護：先確認掃得到東西，而且量等於預期。計數限定在所選年份，與預期值同一個母體
    const inYears = "WHERE y = ANY($1::smallint[])";
    const rawCharts = await count(c, `SELECT count(*) AS n FROM ${raw}.charts ${inYears}`, [years]);
    const normCharts = await count(c, `SELECT count(*) AS n FROM ${norm}.charts ${inYears}`, [years]);
    const readings = await count(c, `SELECT count(*) AS n FROM ${norm}.readings ${inYears}`, [years]);
    checks.push({ name: "空跑防護：所選年份在三張主表都掃到資料", scope: "selection", ok: rawCharts > 0 && normCharts > 0 && readings > 0, detail: `raw.charts=${rawCharts} norm.charts=${normCharts} norm.readings=${readings}` });
    checks.push(eq("盤數（原樣）", "selection", rawCharts, expCharts));
    checks.push(eq("盤數（正規化）", "selection", normCharts, expCharts));
    checks.push(eq("讀本數（正規化）", "selection", readings, expReadings));

    // 2. 載入狀態：所選年份兩種形狀都完成，且記錄的量等於 MANIFEST。只看所選年份的狀態列；
    //    舊版拿「狀態列總數」比「所選年份數」，部分年份時必紅、訊息卻寫「不符 無」
    const outside: string[] = [];
    for (const schema of [raw, norm]) {
      const st = await c.query<{ y: number; charts: number; raw_bytes: string; zst_sha256: string }>(`SELECT y, charts, raw_bytes, zst_sha256 FROM ${schema}.load_status`);
      const byY = new Map(st.rows.map((r) => [r.y, r]));
      const missing = files.filter((f) => !byY.has(f.year)).map((f) => f.year);
      const bad = files
        .filter((f) => {
          const r = byY.get(f.year);
          return r !== undefined && (r.charts !== f.charts || Number(r.raw_bytes) !== f.rawBytes || r.zst_sha256 !== f.sha256);
        })
        .map((f) => f.year);
      checks.push({
        name: `${schema}.load_status 所選年份都完成且與 MANIFEST 相等`, scope: "selection", ok: missing.length === 0 && bad.length === 0,
        detail: `所選 ${files.length} 年中 ${files.length - missing.length} 年有狀態；缺 ${missing.join(",") || "無"}；與 MANIFEST 不符 ${bad.join(",") || "無"}`,
      });
      const extra = st.rows.filter((r) => !years.includes(r.y)).length;
      if (extra > 0) outside.push(`${schema}.load_status 有 ${extra} 年`);
    }
    // 庫裡不該有所選年份以外的資料；只在全部年份時有意義（部分年份時其他年份本來就在）
    for (const [schema, table] of [[raw, "charts"], [norm, "charts"], [norm, "readings"], [norm, "line_year"]] as const) {
      const n = await count(c, `SELECT count(*) AS n FROM ${schema}.${table} WHERE NOT (y = ANY($1::smallint[]))`, [years]);
      if (n > 0) outside.push(`${schema}.${table} 有 ${n} 列`);
    }
    checks.push({ name: "庫裡沒有 MANIFEST 以外年份的資料", scope: "complete", ok: outside.length === 0, detail: outside.join("；") || "0 列" });

    // 3. 行表：雜湊與文字一致、已 finalize
    const lines = await c.query<{ id: number; text: string; sha256: Buffer; occurrences: string | null }>(`SELECT id, text, sha256, occurrences FROM ${norm}.lines ORDER BY id`);
    const maxId = lines.rows.reduce((a, r) => Math.max(a, r.id), 0);
    const texts: (string | null)[] = new Array(maxId + 1).fill(null);
    const occStored = new Float64Array(maxId + 1).fill(-1);
    const encoded: Buffer[] = [];
    let totalBytes = 0;
    const lineHashBad: Findings = { count: 0, sample: [] };
    let notFinalized = 0;
    for (const r of lines.rows) {
      const b = Buffer.from(r.text, "utf8");
      encoded.push(b);
      totalBytes += b.length;
      texts[r.id] = r.text;
      if (r.occurrences === null) notFinalized++;
      else occStored[r.id] = Number(r.occurrences);
      if (!sha256(b).equals(r.sha256)) {
        lineHashBad.count++;
        if (lineHashBad.sample.length < 10) lineHashBad.sample.push(`line ${r.id}`);
      }
    }
    checks.push({ name: "行表：每行文字與其 sha256 相符", scope: "library", ok: lineHashBad.count === 0, detail: lineHashBad.count === 0 ? `${lines.rows.length} 行` : `${lineHashBad.count} 行不符，例：${lineHashBad.sample.join("、")}` });
    checks.push({ name: "行表：已 finalize（occurrences 非 NULL）", scope: "library", ok: notFinalized === 0, detail: `未 finalize ${notFinalized} 行` });

    const shared: VerifyShared = {
      bytes: new SharedArrayBuffer(Math.max(1, totalBytes)),
      start: new SharedArrayBuffer(4 * (maxId + 1)),
      len: new SharedArrayBuffer(4 * (maxId + 1)),
      len16: new SharedArrayBuffer(4 * (maxId + 1)),
      census: new SharedArrayBuffer(maxId + 1),
      maxId,
    };
    const bytes = new Uint8Array(shared.bytes);
    const start = new Int32Array(shared.start);
    const len = new Int32Array(shared.len).fill(-1);
    const len16 = new Int32Array(shared.len16);
    const census = new Uint8Array(shared.census);
    let p = 0;
    lines.rows.forEach((r, i) => {
      const b = encoded[i]!;
      bytes.set(b, p);
      start[r.id] = p;
      len[r.id] = b.length;
      len16[r.id] = r.text.length;
      census[r.id] = censusLine(r.text) === null ? 0 : 1;
      p += b.length;
    });
    encoded.length = 0;
    log("INFO", "verify", `行表 ${lines.rows.length} 行、${totalBytes} bytes 已載入；開始逐年驗證 ${files.length} 年，workers=${o.workers}`);

    // 4. 逐年（worker）
    const tasks: VerifyYearTask[] = files.map((f) => ({ year: f.year, schemas: o.schemas, topics: o.manifest.topics, verbatimEvery: o.verbatimEvery }));
    const outcome = await runPool<VerifyYearTask, VerifyYearResult>("verify", tasks, o.workers, shared, {
      onResult: (t, r) => {
        log("INFO", "verify", `${t.year} readings=${r.readings} recon≠=${r.reconMismatch.count} raw≠=${r.rawMismatch.count} verbatim=${r.verbatimChecked}`);
        return "continue";
      },
      onError: (t, e) => log("ERROR", "verify", `${t.year} 驗證失敗：\n${e}`),
    });
    failedYears = outcome.failed.map((f) => f.task.year);
    checks.push({ name: "所選年份的逐年驗證全部執行完", scope: "selection", ok: outcome.failed.length === 0 && outcome.done.length === files.length, detail: `完成 ${outcome.done.length}／${files.length}，失敗 ${outcome.failed.map((f) => f.task.year).join(",") || "無"}` });
    const rs = outcome.done.map((d) => d.result).sort((a, b) => a.year - b.year);
    const yearBad = rs.filter((r) => {
      const f = files.find((x) => x.year === r.year)!;
      return r.rawCharts !== f.charts || r.normCharts !== f.charts || r.readings !== f.readings;
    });
    checks.push({ name: "逐年盤數與讀本數等於 MANIFEST", scope: "selection", ok: yearBad.length === 0, detail: yearBad.map((r) => `${r.year}: raw=${r.rawCharts} norm=${r.normCharts} readings=${r.readings}`).join("；") || "全部相等" });
    checks.push(none("盤鍵：原樣形狀缺的盤（對照每日×12 時辰×2 性別）", merge(rs.map((r) => r.missingRaw))));
    checks.push(none("盤鍵：正規化形狀缺的盤", merge(rs.map((r) => r.missingNorm))));
    checks.push(none("盤鍵：不該存在的盤", merge(rs.map((r) => r.extraKeys))));
    checks.push(none("讀本：每盤 13 個主題齊全", merge(rs.map((r) => r.incompleteReadings))));
    checks.push(none("命盤欄位（y,m,d,h,g,ms,t）兩種形狀相等", merge(rs.map((r) => r.metaMismatch))));
    checks.push(none("讀本引用了行表沒有的 id", merge(rs.map((r) => r.missingLineIds))));
    checks.push(none("全量重組：正規化重組的 SHA-256 等於入庫時原文的 SHA-256", merge(rs.map((r) => r.reconMismatch))));
    checks.push(none("全量比對：原樣形狀原文的 SHA-256 等於入庫時原文的 SHA-256", merge(rs.map((r) => r.rawMismatch))));
    const verbatim = rs.reduce((a, r) => a + r.verbatimChecked, 0);
    const vm = merge(rs.map((r) => r.verbatimMismatch));
    checks.push({ name: `逐字比對（每 ${o.verbatimEvery} 盤取 1 盤，原樣原文 vs 重組）`, scope: "selection", ok: verbatim > 0 && vm.count === 0, detail: `比對 ${verbatim} 個讀本，不符 ${vm.count}${vm.count ? `，例：${vm.sample.join("、")}` : ""}` });
    const tm = merge(rs.map((r) => r.tUtf16Mismatch));
    checks.push({ name: "t[主題] 等於原文的 UTF-16 單元數", scope: "selection", ok: tm.count === 0, detail: tm.count === 0 ? `${readings} 個讀本全部相等` : `${tm.count} 個不等，例：${tm.sample.join("、")}` });

    // 5. 出現次數：重算的次數與 finalize 存的相等、沒有孤兒行
    const occ = new Float64Array(maxId + 1);
    for (const r of rs) for (let i = 0; i < r.occIds.length; i++) occ[r.occIds[i]!]! += r.occCounts[i]!;
    let occBad = 0;
    let orphan = 0;
    const occSample: string[] = [];
    for (const r of lines.rows) {
      if (occ[r.id] === 0) orphan++;
      if (occStored[r.id] !== -1 && occStored[r.id] !== occ[r.id]) {
        occBad++;
        if (occSample.length < 10) occSample.push(`line ${r.id}: 存 ${occStored[r.id]} 算 ${occ[r.id]}`);
      }
    }
    checks.push({ name: "lines.occurrences 等於由讀本重算的出現次數", scope: "complete", ok: occBad === 0, detail: occBad === 0 ? "全部相等" : `${occBad} 行不等，例：${occSample.join("、")}` });
    checks.push({ name: "行表沒有孤兒行（每行至少出現一次）", scope: "complete", ok: orphan === 0, detail: `${orphan} 行` });

    // 6. 普查口徑：strip 後丟空行
    const lineTotal = rs.reduce((a, r) => a + r.censusLineTotal, 0);
    const uniq = new Set<string>();
    for (let id = 0; id <= maxId; id++) {
      const t = texts[id];
      if (t === null || t === undefined || occ[id] === 0) continue;
      const s = censusLine(t);
      if (s !== null) uniq.add(s);
    }
    if (partial) {
      // 部分年份沒有預期值；resolveChecks 會把它們印成 SKIP
      checks.push({ name: "普查口徑 line_unique（strip 後不重複、非空）", scope: "complete", ok: false, detail: "" });
      checks.push({ name: "普查口徑 line_total（strip 後非空的出現總數）", scope: "complete", ok: false, detail: "" });
    } else {
      if (!o.census) throw new Error("驗全部年份需要普查的預期值");
      checks.push(eq("普查口徑 line_unique（strip 後不重複、非空）", "complete", uniq.size, o.census.line_unique));
      checks.push(eq("普查口徑 line_total（strip 後非空的出現總數）", "complete", lineTotal, o.census.line_total));
    }
  } catch (e) {
    checks.push({ name: "驗證過程沒有例外", scope: "library", ok: false, detail: describeError(e) });
  } finally {
    await c.end();
  }
  const resolved = resolveChecks(checks, partial, failedYears);
  const failed = resolved.filter((x) => x.status === "FAIL");
  const skipped = resolved.filter((x) => x.status === "SKIP");
  for (const x of resolved) process.stdout.write(`${x.status}  ${x.name}：${x.detail}\n`);
  const summary = failed.length === 0 ? "全部通過" : `${failed.length} 項不通過`;
  process.stdout.write(`\n${summary}（${resolved.length} 項，SKIP ${skipped.length}；${((performance.now() - t0) / 1000).toFixed(0)}s）\n`);
  return failed.length === 0 ? 0 : 1;
}
