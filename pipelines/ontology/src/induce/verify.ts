// `induce-verify`：獨立重算 kg.rules 每條規則在全量上的誤判與漏判，寫回 verified_*，印出驗收數字。
// 不重用歸納的共享事實欄：worker 逐盤重新排盤、重抽事實（verify-year.ts），規則以名稱經 factId 換成 id（否定文字「!名稱」換成 ~id）。
// 失敗條件（回傳非 0）：任何規則誤判或漏判不為 0；讀本裡出現的（主題, 內容單元）在 kg.rules 沒有列；
// 重數的出現盤數與 support 不同；盤數、讀本數、出現次數與 induce_stats 不同。
import { createHash } from "node:crypto";
import { TOPICS } from "@ziwei/domain";
import { factId } from "@ziwei/knowledge";
import { connect } from "../db.ts";
import { describeError, log } from "../log.ts";
import { KG } from "../units/schema.ts";
import { FAIL_CLASSES } from "./failures.ts";
import { readCorpus } from "./run.ts";
import { parseLiteral } from "./space.ts";
import type { VerifyInit, VerifyPartial } from "./verify-year.ts";
import { runTasks, type SharedInit, type VerifyTask } from "./workers.ts";

const MOD = "induce-verify";

export interface InduceVerifyOptions {
  norm: string;
  workers: number;
}

interface RuleRow {
  unit_id: number;
  topic: string;
  status: string;
  dnf: string[][] | null;
  support: number;
  occurrences: string;
  fail_class: string | null;
}

export async function runInduceVerify(opt: InduceVerifyOptions): Promise<number> {
  const t0 = Date.now();
  const corpus = await readCorpus(opt.norm);
  const nc = corpus.units.length;
  const db = await connect("ontology-induce-verify");
  try {
    const rr = await db.query<RuleRow>(`SELECT unit_id, topic, status, dnf, support, occurrences::text, fail_class FROM ${KG}.rules ORDER BY topic, unit_id`);
    const rows = rr.rows;
    if (rows.length === 0) throw new Error(`${KG}.rules 是空的：先跑 induce`);
    const stats = new Map((await db.query<{ key: string; value: string }>(`SELECT key, value::text FROM ${KG}.induce_stats`)).rows.map((r) => [r.key, Number(r.value)]));
    const contentOf = new Map(corpus.units.map((u, i) => [u.id, i]));
    const topicIdx = new Map(TOPICS.map((t, i) => [t.id as string, i]));

    // 編譯：名稱 → 事實 id（名稱不在字典裡 factId 會丟錯，規則與字典不同步時直接失敗）
    const rowOfPair = new SharedArrayBuffer(TOPICS.length * nc * 4);
    const rop = new Int32Array(rowOfPair).fill(-1);
    const ruled: number[][] = TOPICS.map(() => []);
    const termOff: number[] = [0];
    const atomOff: number[] = [0];
    const atoms: number[] = [];
    const rowContent = new Int32Array(rows.length);
    rows.forEach((r, i) => {
      const ti = topicIdx.get(r.topic)!, ci = contentOf.get(r.unit_id);
      if (ci === undefined) throw new Error(`kg.rules 的單元 ${r.unit_id} 不是內容單元`);
      rop[ti * nc + ci] = i;
      rowContent[i] = ci;
      if (r.dnf) {
        ruled[ti]!.push(i);
        for (const term of r.dnf) {
          // 否定文字存成 ~id（負數），verify-year 依正負號求值
          for (const nm of term) {
            const lit = parseLiteral(nm);
            const id = factId(lit.fact);
            atoms.push(lit.negated ? ~id : id);
          }
          atomOff.push(atoms.length);
        }
      }
      termOff.push(atomOff.length - 1);
    });
    const vinit: VerifyInit = {
      rows: rows.length, contentCount: nc, contentIdx: corpus.contentIdx, rowOfPair: rop,
      ruledRows: ruled.map((x) => Int32Array.from(x)), termOff: Int32Array.from(termOff), atomOff: Int32Array.from(atomOff), atoms: Int32Array.from(atoms), rowContent,
    };
    const init: SharedInit = { norm: opt.norm, n: corpus.keys.length, words: 0, chunks: [], contentIdx: corpus.contentIdx, contentCount: nc, verify: vinit };

    const R = rows.length;
    const fp = new Float64Array(R), fn = new Float64Array(R), support = new Float64Array(R), occ = new Float64Array(R);
    let charts = 0, readings = 0, missingRows = 0;
    let missingExample: string | null = null;
    let doneYears = 0;
    const tasks: VerifyTask[] = corpus.years.map((y) => ({ kind: "verify", y: y.y }));
    await runTasks<VerifyTask, VerifyPartial>(init, tasks, opt.workers, (t) => `verify ${t.y} 年`, (_t, p) => {
      charts += p.charts;
      readings += p.readings;
      missingRows += p.missingRows;
      missingExample ??= p.missingExample;
      for (let i = 0; i < R; i++) {
        fp[i]! += p.fp[i]!;
        fn[i]! += p.fn[i]!;
        support[i]! += p.support[i]!;
        occ[i]! += p.occ[i]!;
      }
      if (++doneYears % 10 === 0) log("INFO", MOD, `${doneYears}/${tasks.length} 年`);
    });

    // 寫回 verified_*
    await db.query("BEGIN");
    await db.query(`CREATE TEMP TABLE v (unit_id integer, topic text, fp integer, fn integer, support integer) ON COMMIT DROP`);
    const BATCH = 2000;
    for (let a = 0; a < R; a += BATCH) {
      const vals: unknown[] = [];
      const ph: string[] = [];
      for (let i = a; i < Math.min(R, a + BATCH); i++) {
        const r = rows[i]!;
        const ruledRow = r.dnf !== null;
        vals.push(r.unit_id, r.topic, ruledRow ? fp[i] : null, ruledRow ? fn[i] : null, support[i]);
        const b = vals.length - 4;
        ph.push(`($${b}::int, $${b + 1}::text, $${b + 2}::int, $${b + 3}::int, $${b + 4}::int)`);
      }
      await db.query(`INSERT INTO v VALUES ${ph.join(",")}`, vals);
    }
    await db.query(`UPDATE ${KG}.rules r SET verified_fp = v.fp, verified_fn = v.fn, verified_support = v.support FROM v WHERE r.unit_id = v.unit_id AND r.topic = v.topic`);
    await db.query("COMMIT");

    // 數字
    const problems: string[] = [];
    let ruledRows = 0, sumFp = 0, sumFn = 0, badRules = 0, supportMismatch = 0, occMismatch = 0;
    let occRuled = 0, occAll = 0;
    const noneBy = new Map<string, { rows: number; occ: number }>(FAIL_CLASSES.map((c) => [c, { rows: 0, occ: 0 }]));
    const byStatus = new Map<string, number>();
    const badExamples: string[] = [];
    rows.forEach((r, i) => {
      byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1);
      occAll += occ[i]!;
      if (support[i] !== r.support) supportMismatch++;
      if (occ[i] !== Number(r.occurrences)) occMismatch++;
      if (r.dnf) {
        ruledRows++;
        occRuled += occ[i]!;
        sumFp += fp[i]!;
        sumFn += fn[i]!;
        if (fp[i]! > 0 || fn[i]! > 0) {
          badRules++;
          if (badExamples.length < 20) badExamples.push(`單元 ${r.unit_id}／${r.topic}：誤判 ${fp[i]}、漏判 ${fn[i]}`);
        }
      } else {
        const b = noneBy.get(r.fail_class!)!;
        b.rows++;
        b.occ += occ[i]!;
      }
    });
    if (charts !== stats.get("charts")) problems.push(`盤數 ${charts} ≠ induce_stats ${stats.get("charts")}`);
    if (readings !== stats.get("readings")) problems.push(`讀本數 ${readings} ≠ induce_stats ${stats.get("readings")}`);
    if (occAll !== stats.get("content_occurrences") || occAll !== corpus.contentOccurrences) problems.push(`內容單元出現次數 ${occAll} ≠ induce_stats ${stats.get("content_occurrences")}／kg.units ${corpus.contentOccurrences}`);
    if (missingRows > 0) problems.push(`讀本裡有 ${missingRows} 次（主題, 內容單元）在 kg.rules 沒有列；例：${missingExample}`);
    if (supportMismatch > 0) problems.push(`${supportMismatch} 列重數的出現盤數 ≠ support`);
    if (occMismatch > 0) problems.push(`${occMismatch} 列重數的出現次數 ≠ occurrences`);
    if (badRules > 0) problems.push(`${badRules} 條規則有誤判或漏判（誤判合計 ${sumFp}、漏判合計 ${sumFn}）：\n  ${badExamples.join("\n  ")}`);

    const digest = await rulesDigest(db);
    const pct = (x: number): string => `${((100 * x) / occAll).toFixed(3)}%`;
    log("INFO", MOD, `盤 ${charts}、讀本 ${readings}、內容單元出現次數 ${occAll}`);
    log("INFO", MOD, `（內容單元, 主題）共 ${R} 對：${[...byStatus].map(([k, v]) => `${k} ${v}`).join("、")}`);
    log("INFO", MOD, `有規則 ${ruledRows} 對：全量誤判 ${sumFp}、漏判 ${sumFn}；有誤差的規則 ${badRules} 條`);
    log("INFO", MOD, `沒有規則 ${R - ruledRows} 對：${[...noneBy].map(([k, v]) => `${k} ${v.rows} 對（出現 ${v.occ} 次）`).join("、")}`);
    log("INFO", MOD, `有規則的（單元, 主題）占內容單元出現次數 ${occRuled}/${occAll} ＝ ${pct(occRuled)}`);
    log("INFO", MOD, `kg.rules 規則內容摘要 sha256 ${digest}（不含 verified_*；重跑 induce 應相同）`);
    log("INFO", MOD, `耗時 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
    if (problems.length > 0) {
      for (const p of problems) log("ERROR", MOD, p);
      return 1;
    }
    log("INFO", MOD, "PASS");
    return 0;
  } catch (e) {
    await db.query("ROLLBACK").catch((re: unknown) => log("ERROR", MOD, `ROLLBACK 失敗：${describeError(re)}`));
    throw e;
  } finally {
    await db.end();
  }
}

/** kg.rules 歸納結果的摘要（不含 verified_*），用來確認重跑 induce 冪等。 */
export async function rulesDigest(db: Awaited<ReturnType<typeof connect>>): Promise<string> {
  const r = await db.query<{ line: string }>(
    `SELECT concat_ws('|', unit_id, topic, status, tier, dnf::text, terms, atoms, support, occurrences, induce_fp, induce_fn, array_to_string(unrelated_facts, ','), fail_class, fail_reason, fail_detail::text) AS line FROM ${KG}.rules ORDER BY topic, unit_id`,
  );
  const h = createHash("sha256");
  for (const x of r.rows) h.update(x.line + "\n");
  return h.digest("hex");
}
