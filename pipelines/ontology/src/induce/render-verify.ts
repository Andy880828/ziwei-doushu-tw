// `render-verify`（P2-3d2b）：全量 674,976 盤，用正式的渲染器重算每份讀本的渲染行，與實際逐字比對。
//
// 判定（全部以產生器為單位，再彙總到家族）：
//   - 逐字不一致：產生器出現、實際也有它的行，但文字不同。
//   - 誤判：出現條件成立、實際沒有這一行；漏判：實際有、出現條件不成立。
//   - 未覆蓋：歸納失敗的產生器（不在渲染書裡）的行、歸納時沒見過的（主題, 單元）。這些列出來，不算紅。
//   - 清單選句的產生器（select）：自然條件成立的是候選，依清單上限決定去留（selectInList）；清單裡其他成員以實際出現代入，
//     同組其他選句產生器用渲染器的結果（見 select-run.ts 檔頭）。
// 綠燈＝渲染書裡的產生器全部 0 不一致、0 誤判、0 漏判，switch 都有值，而且 kg.units 的渲染單元與歸納時相同。
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { TOPICS } from "@ziwei/domain";
import { connect } from "../db.ts";
import { log } from "../log.ts";
import { KG } from "../units/schema.ts";
import { decompose, joinParts, loadRenderBook } from "./render-common.ts";
import type { RenderVerifyInit, RenderVerifyPartial } from "./render-verify-year.ts";
import { readCorpus } from "./run.ts";
import { loadSelect, readSelectMeta } from "./select-run.ts";
import { runTasks, type RenderVerifyTask, type SharedInit } from "./workers.ts";

const MOD = "render-verify";

export async function runRenderVerify(opt: { norm: string; workers: number; out?: string | undefined }): Promise<number> {
  const t0 = Date.now();
  const corpus = await readCorpus(opt.norm);
  const db = await connect("ontology-render-verify-read");
  let init: RenderVerifyInit;
  let genFamily: Map<number, { family: string; topic: string; ok: boolean }>;
  let famNames: string[];
  try {
    const { book, units: genUnits, failed, selected, unresolved } = await loadRenderBook(db);
    for (const u of unresolved.slice(0, 60)) log("WARN", MOD, `未覆蓋：${u}`);
    // 清單選句：帶 select 的產生器所在的組，要整組的次序（含內容單元）才能在讀本裡判上限
    const sel = await loadSelect(db);
    const listGroups: Record<string, number[]> = {};
    for (const g of book.generators) if (g.select) listGroups[g.select.group] = sel!.groups.get(g.select.group)!;
    const meta = await readSelectMeta(db);
    const st = await db.query<{ key: string; value: string }>(`SELECT key, value FROM ${KG}.render_stats`);
    const stat = new Map(st.rows.map((r) => [r.key, r.value]));
    const r = await db.query<{ id: number; lead: string; trail: string; slots_s: string[]; template_s: string; text: string }>(
      `SELECT u.id, u.lead, u.trail, u.slots_s, t.template_s, l.text FROM ${KG}.units u JOIN ${KG}.templates t ON t.id = u.template_id JOIN ${opt.norm}.lines l ON l.id = u.id WHERE u.klass = 'render' ORDER BY u.id`,
    );
    const digest = createHash("sha256");
    for (const row of r.rows) digest.update(`${row.id}\t${row.text}\n`);
    if (digest.digest("hex") !== stat.get("render_units_sha256")) throw new Error("kg.units 的渲染單元與 render-induce 當時不同：先重跑 render-induce");
    const nu = r.rows.length;
    const maxId = r.rows.reduce((m, x) => Math.max(m, x.id), 0);
    const unitIdx = new Int32Array(new SharedArrayBuffer((maxId + 1) * 4)).fill(-1);
    const famIdx = new Map<string, number>();
    famNames = [];
    const famOf = new Int32Array(new SharedArrayBuffer(nu * 4));
    const enc = r.rows.map((row) => Buffer.from(row.text, "utf8"));
    const textOff = new Int32Array(new SharedArrayBuffer((nu + 1) * 4));
    r.rows.forEach((row, i) => {
      unitIdx[row.id] = i;
      const dec = decompose(row.template_s, row.slots_s, row.lead, row.trail);
      if (joinParts(dec.parts, dec.values) !== row.text) throw new Error(`單元 ${row.id} 拆解還原不等於原行`);
      let f = famIdx.get(dec.family);
      if (f === undefined) {
        famIdx.set(dec.family, (f = famNames.length));
        famNames.push(dec.family);
      }
      famOf[i] = f;
      textOff[i + 1] = textOff[i]! + enc[i]!.length;
    });
    const text = new SharedArrayBuffer(textOff[nu]!);
    const tv = new Uint8Array(text);
    enc.forEach((b, i) => tv.set(b, textOff[i]!));
    const g = await db.query<{ id: number; family: string; topic: string; status: string }>(`SELECT id, family, topic, status FROM ${KG}.render_generators`);
    // 「在渲染書裡」才算有覆蓋：status = 'ok'，或 status = 'select' 而且選句規則做出來了（loadRenderBook 決定）
    const inBook = new Set(book.generators.map((x) => x.id));
    genFamily = new Map(g.rows.map((x) => [x.id, { family: x.family, topic: x.topic, ok: inBook.has(x.id) }]));
    const maxGen = g.rows.reduce((m, x) => Math.max(m, x.id), 0);
    const genOf = new Int32Array(new SharedArrayBuffer(TOPICS.length * nu * 4)).fill(-1);
    const ti = new Map(TOPICS.map((t, i) => [t.id as string, i]));
    for (const [gid, us] of genUnits) {
      const t = ti.get(genFamily.get(gid)!.topic)!;
      for (const id of us) genOf[t * nu + unitIdx[id]!] = gid;
    }
    init = { book, unitIdx, unitCount: nu, genOf, famOf, familyCount: famNames.length, text, textOff, maxGen, kind: meta.kind, listGroups };
    log("INFO", MOD, `渲染書：產生器 ${book.generators.length}（其中清單選句 ${selected}，另有沒做出來 ${failed}）、渲染單元 ${nu}、家族 ${famNames.length}、選句清單 ${Object.keys(listGroups).length}`);
  } finally {
    await db.end();
  }

  const G = init.maxGen + 1;
  const sum = { charts: 0, readings: 0, actual: new Float64Array(G), mismatch: new Float64Array(G), fp: new Float64Array(G), fn: new Float64Array(G), noCase: new Float64Array(G), unseen: new Float64Array(init.familyCount), multi: 0 };
  const samples: RenderVerifyPartial["samples"] = [];
  const shared: SharedInit = { norm: opt.norm, n: corpus.keys.length, words: 0, chunks: [], contentIdx: new Int32Array(0), contentCount: 0, renderVerify: init };
  const tasks: RenderVerifyTask[] = corpus.years.map((y) => ({ kind: "render-verify", y: y.y }));
  let done = 0;
  await runTasks<RenderVerifyTask, RenderVerifyPartial>(shared, tasks, opt.workers, (t) => `render-verify ${t.y} 年`, (_t, p) => {
    sum.charts += p.charts;
    sum.readings += p.readings;
    sum.multi += p.multi;
    for (let i = 0; i < G; i++) {
      sum.actual[i]! += p.actual[i]!;
      sum.mismatch[i]! += p.mismatch[i]!;
      sum.fp[i]! += p.fp[i]!;
      sum.fn[i]! += p.fn[i]!;
      sum.noCase[i]! += p.noCase[i]!;
    }
    for (let i = 0; i < init.familyCount; i++) sum.unseen[i]! += p.unseen[i]!;
    for (const s of p.samples) if (samples.length < 60) samples.push(s);
    if (++done % 10 === 0) log("INFO", MOD, `${done}/${tasks.length} 年`);
  });
  if (sum.charts !== corpus.keys.length || sum.readings !== corpus.keys.length * TOPICS.length) throw new Error(`盤數 ${sum.charts}／讀本數 ${sum.readings} 與 charts 不符`);

  // 依家族彙總
  interface Fam { family: string; lines: number; mismatch: number; fp: number; fn: number; noCase: number; uncovered: number; generators: number; failedGenerators: number }
  const fams = new Map<string, Fam>();
  const famOfName = (f: string): Fam => {
    let x = fams.get(f);
    if (!x) fams.set(f, (x = { family: f, lines: 0, mismatch: 0, fp: 0, fn: 0, noCase: 0, uncovered: 0, generators: 0, failedGenerators: 0 }));
    return x;
  };
  for (const [gid, info] of genFamily) {
    const f = famOfName(info.family);
    f.lines += sum.actual[gid]!;
    if (info.ok) {
      f.generators++;
      f.mismatch += sum.mismatch[gid]!;
      f.fp += sum.fp[gid]!;
      f.fn += sum.fn[gid]!;
      f.noCase += sum.noCase[gid]!;
    } else {
      f.failedGenerators++;
      f.uncovered += sum.actual[gid]!;
    }
  }
  famNames.forEach((name, i) => {
    if (sum.unseen[i]! > 0) {
      const f = famOfName(name);
      f.lines += sum.unseen[i]!;
      f.uncovered += sum.unseen[i]!;
    }
  });
  const list = [...fams.values()].sort((a, b) => b.lines - a.lines);
  const tot = list.reduce((s, f) => ({ lines: s.lines + f.lines, mismatch: s.mismatch + f.mismatch, fp: s.fp + f.fp, fn: s.fn + f.fn, noCase: s.noCase + f.noCase, uncovered: s.uncovered + f.uncovered }), { lines: 0, mismatch: 0, fp: 0, fn: 0, noCase: 0, uncovered: 0 });
  const red = list.filter((f) => f.mismatch + f.fp + f.fn + f.noCase > 0);
  const secs = Math.round((Date.now() - t0) / 1000);
  log("INFO", MOD, `完成：${sum.charts} 盤、${sum.readings} 讀本、${secs} 秒`);
  log("INFO", MOD, `渲染行 ${tot.lines}：逐字不一致 ${tot.mismatch}、誤判 ${tot.fp}、漏判 ${tot.fn}、switch 無值 ${tot.noCase}；未覆蓋 ${tot.uncovered}；同讀本同產生器多行 ${sum.multi}`);
  log("INFO", MOD, `家族 ${list.length}：全綠 ${list.filter((f) => f.uncovered === 0 && f.mismatch + f.fp + f.fn + f.noCase === 0).length}、有紅 ${red.length}、有未覆蓋 ${list.filter((f) => f.uncovered > 0).length}`);
  for (const f of red.slice(0, 20)) log("WARN", MOD, `紅：${JSON.stringify({ ...f, family: f.family.slice(0, 60) })}`);
  for (const s of samples.slice(0, 8)) log("WARN", MOD, `樣本 ${JSON.stringify(s)}`);
  if (opt.out) writeFileSync(opt.out, JSON.stringify({ seconds: secs, charts: sum.charts, readings: sum.readings, total: tot, multi: sum.multi, families: list, samples }, null, 1));
  return red.length > 0 || sum.multi > 0 ? 1 : 0;
}

