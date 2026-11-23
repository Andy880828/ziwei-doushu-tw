// `units build`：從 v4_norm（唯讀）建出 schema kg 的單元表。只重建自己擁有的表（schema.ts 的 OWN_TABLES），
// 同一個 transaction 內完成，重跑結果相同。下游表（kg.rules 等）保留；它們引用的單元若換了內容就整張移除並報錯（downstream.ts）。
import { toTraditional } from "@ziwei/zh";
import { connect } from "../db.ts";
import { copyText, COPY_NULL, startCopy } from "../copy.ts";
import { describeError, log } from "../log.ts";
import { V4_LICENSE_SPDX } from "../schema.ts";
import { extractCitations } from "./citations.ts";
import { familyKey, LINE_KINDS, lineKind, renderVerdict, type LineKind, type RenderVerdict, type UnitClass } from "./classify.ts";
import { detectNc, finalNc, NC_BLOCK_IDS, NC_BLOCKS, ncBlockOpener, type NcBlockId, type NcClass } from "./nc.ts";
import { loadResidualDetector, type ResidualDetector } from "./residual.ts";
import { META, runScan, type MetaCode, type ScanResult } from "./scan.ts";
import { KG, kgDdl, OWN_TABLES } from "./schema.ts";
import { reconcileDownstream, snapshotDownstream } from "./downstream.ts";
import { runStructRules, structBase } from "./struct-rules.ts";

const STRUCT_STAT_NOTES: Readonly<Record<string, string>> = {
  struct_rule_readings: "結構規則兩趟掃描的讀本數。",
  struct_anchor_rows: "structure_anchors 列數。",
  struct_anchor_topics: "有錨點的（結構單元, 主題）數。",
  struct_topics_with_deps: "範圍內有依附對象的（結構單元, 主題）數；必須等於 struct_anchor_topics（每個出現過的組合都要有錨點）。",
  gloss_trigger_lines: "gloss_triggers 列數（會觸發術語的行）。",
  gloss_upper_bound_lines: "由資料求得的觸發上界不是空的行數（其中只看過帶出術語的才寫進 gloss_triggers）。",
  gloss_lines_mapped: "gloss_lines 列數（主題, 術語序列）。",
  gloss_max_terms: "全量觀察到的〔词义〕最多術語數；等於 GLOSS_MAX_TERMS。",
};
import { readSourceLines, readSources, type SourceLine, type SourceRow } from "./source-lines.ts";
import { fill, templatize, type Slot, type Templated } from "./template.ts";

export interface BuildOptions {
  norm: string;
  years: number[];
  workers: number;
}

/** 殘留簡體的例外：繁體結果裡確認可以保留的字（字元 → 理由）。目前沒有；有新增要附理由與出現位置。 */
export const RESIDUAL_EXCEPTIONS: Readonly<Record<string, string>> = {};

export const META_OF_KIND: Readonly<Record<LineKind, MetaCode>> = {
  blank: META.blank, h1: META.h1, h2: META.h2, h3: META.h3, hr: META.hr, glossary: META.glossary,
  quote_intro: META.quote, colon_intro: META.intro, subheading: META.intro, text: META.dep,
};

export interface TemplateEntry {
  id: number;
  template: string;
  slotKinds: string[];
  lineCount: number;
  occurrences: number;
  textLines: number;
  distinct: Set<string>[];
  classes: Set<UnitClass>;
  verdict: RenderVerdict | null;
}

export interface LineEntry {
  line: SourceLine;
  t: Templated;
  kind: LineKind;
  tpl: TemplateEntry;
  klass: UnitClass;
  ncText: NcClass;
  opener: NcBlockId | null;
}

/** 樣板化與分類（純計算，不碰資料庫）。verify 也用同一個函式重算。 */
export function classifyLines(lines: readonly SourceLine[]): { entries: LineEntry[]; templates: TemplateEntry[] } {
  const byKey = new Map<string, TemplateEntry>();
  const templates: TemplateEntry[] = [];
  const pre = lines.map((line) => {
    const t = templatize(line.text);
    const kind = lineKind(line.text);
    let tpl = byKey.get(t.template);
    if (!tpl) {
      tpl = { id: templates.length + 1, template: t.template, slotKinds: t.slots.map((s) => s.kind), lineCount: 0, occurrences: 0, textLines: 0, distinct: t.slots.map(() => new Set()), classes: new Set(), verdict: null };
      byKey.set(t.template, tpl);
      templates.push(tpl);
    }
    tpl.lineCount++;
    tpl.occurrences += line.occurrences;
    if (kind === "text") {
      tpl.textLines++;
      t.slots.forEach((s, i) => tpl.distinct[i]!.add(s.value));
    }
    return { line, t, kind, tpl };
  });
  for (const tpl of templates) {
    if (tpl.textLines > 0) tpl.verdict = renderVerdict({ template: tpl.template, textLines: tpl.textLines, distinct: tpl.distinct.map((d) => d.size) });
  }
  const entries = pre.map((p): LineEntry => {
    const fixed = LINE_KINDS[p.kind].klass;
    const klass: UnitClass = fixed ?? (p.tpl.verdict!.render ? "render" : "content");
    p.tpl.classes.add(klass);
    return { ...p, klass, ncText: detectNc(p.line.text), opener: ncBlockOpener(p.line.text) };
  });
  return { entries, templates };
}

/** 依行建 scan 用的版面代碼與區塊開頭旗標。 */
export function scanInputs(entries: readonly LineEntry[]): { meta: Uint8Array; opener: Uint8Array } {
  const maxId = entries.reduce((m, e) => Math.max(m, e.line.id), 0);
  const meta = new Uint8Array(maxId + 1);
  const opener = new Uint8Array(maxId + 1);
  for (const e of entries) {
    meta[e.line.id] = META_OF_KIND[e.kind];
    if (e.opener !== null) opener[e.line.id] = 1;
  }
  return { meta, opener };
}

/** text[] 的陣列字面值（COPY text 格式之前的那一層）。 */
export function pgTextArray(vals: readonly string[]): string {
  return `{${vals.map((v) => `"${v.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`).join(",")}}`;
}

export interface Converter {
  t(s: string): string;
}

/** toTraditional 加快取：槽位值與出處片段重複極多。 */
export function cachedTraditional(): Converter {
  const cache = new Map<string, string>();
  return {
    t(s: string): string {
      let r = cache.get(s);
      if (r === undefined) cache.set(s, (r = toTraditional(s)));
      return r;
    },
  };
}

interface ResidualHit {
  where: string;
  char: string;
  context: string;
}

function checkResidual(det: ResidualDetector, where: string, s: string, hits: ResidualHit[]): void {
  for (const r of det.find(s)) {
    if (RESIDUAL_EXCEPTIONS[r.char] !== undefined) continue;
    hits.push({ where, char: r.char, context: s.slice(Math.max(0, r.index - 12), r.index + 12) });
  }
}

export function citationsJson(text: string, zh: Converter): string {
  const cs = extractCitations(text).map((c) => ({ ...c, work_t: zh.t(c.work), locator_t: c.locator === null ? null : zh.t(c.locator) }));
  return JSON.stringify(cs);
}

function sourceAttribution(s: SourceRow): string {
  return `來源：${s.dataset}（releaseTag ${s.releaseTag}）；授權 ${s.license}。對外頁面必須標註來源。`;
}

export async function runUnitsBuild(o: BuildOptions): Promise<number> {
  const t0 = Date.now();
  const client = await connect("ontology-units-build");
  try {
    const sources = await readSources(client, o.norm);
    for (const s of sources) {
      if (s.licenseSpdx !== V4_LICENSE_SPDX) throw new Error(`${o.norm}.sources id=${s.id} 的授權是 ${s.licenseSpdx}，不是 ${V4_LICENSE_SPDX}；授權變了要先人工確認`);
    }
    const srcById = new Map(sources.map((s) => [s.id, s]));
    const lines = await readSourceLines(client, o.norm);
    log("INFO", "units-build", `讀入 ${lines.length} 行（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);
    const { entries, templates } = classifyLines(lines);
    log("INFO", "units-build", `樣板化完成：${templates.length} 個樣板（${((Date.now() - t0) / 1000).toFixed(1)} 秒）`);

    if (NC_BLOCK_IDS.length !== 1) throw new Error("scan 目前只追蹤一種 NC 區塊；新增區塊要先擴充 scan 的 inBlock");
    const inputs = scanInputs(entries);
    const scan: ScanResult = await runScan({ kind: "units-scan", norm: o.norm, ...inputs }, o.years, o.workers);
    log("INFO", "units-build", `讀本掃描完成：${scan.readings} 份讀本、${scan.years} 年（${scan.seconds.toFixed(0)} 秒）`);

    // 結構單元的出現規則（依附錨點、〔词义〕觸發）：另外兩趟全量掃描
    const depIds = new Set<number>();
    for (const m of scan.deps.values()) for (const d of m.keys()) depIds.add(d);
    const structs = entries.filter((e) => e.klass === "structure").map((e) => ({ id: e.line.id, kind: e.kind, text: e.line.text }));
    const sr = await runStructRules(structBase(o.norm, inputs.meta, structs, [...depIds]), o.years, o.workers);
    log("INFO", "units-build", `結構規則：錨點 ${sr.anchors.length} 列、觸發行 ${sr.triggers.size}、〔词义〕對照 ${sr.glossLines.length}`);

    const zh = cachedTraditional();
    const det = await loadResidualDetector();
    const residual: ResidualHit[] = [];
    const stats = new Map<string, [number, string]>();
    const stat = (k: string, v: number, note: string): void => void stats.set(k, [v, note]);

    // 結構單元的依附：每個結構單元至少要有一個
    let noDeps = 0;
    for (const e of entries) if (e.klass === "structure" && !(scan.deps.get(e.line.id)?.size)) noDeps++;
    let blockUnits = 0;
    let blockAlsoOutside = 0;
    let renderMismatch = 0;
    let orphanTotal = 0;
    let fallbackTotal = 0;
    for (const e of entries) {
      if (scan.inBlock[e.line.id]! > 0) {
        blockUnits++;
        if (scan.outBlock[e.line.id]! > 0) blockAlsoOutside++;
      }
      orphanTotal += scan.orphan[e.line.id]!;
      fallbackTotal += scan.fallback[e.line.id]!;
    }

    let downstream: Awaited<ReturnType<typeof reconcileDownstream>> | null = null;
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('ziwei-kg-units-build'))");
      const downstreamFks = await snapshotDownstream(client, OWN_TABLES);
      await client.query(kgDdl(o.norm));
      for (const s of sources) {
        await client.query(
          `INSERT INTO ${KG}.sources (id, dataset, release_tag, license, license_spdx, attribution, v4_source_id) VALUES ($1, $2, $3, $4, $5, $6, $1)`,
          [s.id, s.dataset, s.releaseTag, s.license, s.licenseSpdx, sourceAttribution(s)],
        );
      }
      for (const id of NC_BLOCK_IDS) {
        const b = NC_BLOCKS[id];
        await client.query(`INSERT INTO ${KG}.nc_blocks (id, is_nc, opener_pattern, why) VALUES ($1, $2, $3, $4)`, [id, b.isNc, b.opener.source, b.why]);
      }

      // 樣板：授權與來源取首見行的來源
      const firstSource = new Map<number, number>();
      for (const e of entries) if (!firstSource.has(e.tpl.id)) firstSource.set(e.tpl.id, e.line.sourceId);
      const wt = startCopy(client, `COPY ${KG}.templates (id, template_s, template_t, slot_kinds, family, klass, render_basis, line_count, occurrences, license, source_id) FROM STDIN`);
      try {
        for (const tpl of templates) {
          const tt = zh.t(tpl.template);
          checkResidual(det, `template#${tpl.id}`, tt, residual);
          const klass = tpl.classes.size === 1 ? [...tpl.classes][0]! : "mixed";
          const src = srcById.get(firstSource.get(tpl.id)!)!;
          await wt.write([
            tpl.id, copyText(tpl.template), copyText(tt), copyText(pgTextArray(tpl.slotKinds)), copyText(familyKey(tpl.template)), klass,
            tpl.verdict ? copyText(tpl.verdict.basis) : COPY_NULL,
            tpl.lineCount, tpl.occurrences, src.licenseSpdx, src.id,
          ].join("\t"));
        }
        await wt.end();
      } catch (e) {
        await wt.abort();
        throw e;
      }

      const wu = startCopy(client, `COPY ${KG}.units (id, klass, kind, template_id, lead, trail, slots_s, slots_t, text_s, text_t, occurrences, citations, nc_text, nc_block, nc, license, source_id) FROM STDIN`);
      const blockId = NC_BLOCK_IDS[0]!;
      try {
        for (const e of entries) {
          const id = e.line.id;
          const slotsT = e.t.slots.map((s: Slot) => zh.t(s.value));
          for (const s of slotsT) checkResidual(det, `unit#${id}.slot`, s, residual);
          let textT: string | null = null;
          if (e.klass !== "render") {
            textT = toTraditional(e.line.text);
            checkResidual(det, `unit#${id}`, textT, residual);
          } else if (fill({ ...e.t, template: zh.t(e.t.template), slots: e.t.slots.map((s, i) => ({ kind: s.kind, value: slotsT[i]! })) }) !== zh.t(e.line.text)) {
            renderMismatch++;
          }
          const cit = citationsJson(e.line.text, zh);
          const ncBlock = scan.inBlock[id]! > 0 ? blockId : null;
          const src = srcById.get(e.line.sourceId);
          if (!src) throw new Error(`行 ${id} 的 source_id ${e.line.sourceId} 不在 ${o.norm}.sources`);
          await wu.write([
            id, e.klass, e.kind, e.tpl.id, copyText(e.t.lead), copyText(e.t.trail),
            copyText(pgTextArray(e.t.slots.map((s) => s.value))), copyText(pgTextArray(slotsT)),
            e.klass === "render" ? COPY_NULL : copyText(e.line.text), textT === null ? COPY_NULL : copyText(textT),
            e.line.occurrences, copyText(cit), e.ncText, ncBlock ?? COPY_NULL, finalNc(e.ncText, ncBlock), src.licenseSpdx, src.id,
          ].join("\t"));
        }
        await wu.end();
      } catch (err) {
        await wu.abort();
        throw err;
      }

      const wd = startCopy(client, `COPY ${KG}.unit_deps (structure_id, dep_id, readings) FROM STDIN`);
      let depRows = 0;
      try {
        for (const s of [...scan.deps.keys()].sort((a, b) => a - b)) {
          const m = scan.deps.get(s)!;
          for (const d of [...m.keys()].sort((a, b) => a - b)) {
            await wd.write(`${s}\t${d}\t${m.get(d)!}`);
            depRows++;
          }
        }
        await wd.end();
      } catch (err) {
        await wd.abort();
        throw err;
      }

      const wa = startCopy(client, `COPY ${KG}.structure_anchors (structure_id, topic, dep_id) FROM STDIN`);
      try {
        for (const [sid, topic, d] of sr.anchors) await wa.write([sid, topic, d].join("\t"));
        await wa.end();
      } catch (err) {
        await wa.abort();
        throw err;
      }
      const wg = startCopy(client, `COPY ${KG}.gloss_triggers (unit_id, terms) FROM STDIN`);
      try {
        for (const id of [...sr.triggers.keys()].sort((a, b) => a - b)) await wg.write([id, copyText(pgTextArray(sr.triggers.get(id)!))].join("\t"));
        await wg.end();
      } catch (err) {
        await wg.abort();
        throw err;
      }
      for (const [uid, topic, terms] of sr.glossLines) await client.query(`INSERT INTO ${KG}.gloss_lines (topic, terms, unit_id) VALUES ($1, $2, $3)`, [topic, terms, uid]);
      for (const [k, v] of Object.entries(sr.stats)) stat(k, v, STRUCT_STAT_NOTES[k] ?? "");

      stat("readings_scanned", scan.readings, "掃描的讀本數（盤×主題）。");
      stat("years_scanned", scan.years, "掃描的年份數。");
      stat("structure_without_deps", noDeps, "沒有任何依附對象的結構單元數；必須是 0。");
      stat("structure_orphan_occurrences", orphanTotal, "結構單元在某讀本中出現、範圍內卻沒有任何依附對象的次數。");
      stat("structure_scope_fallback", fallbackTotal, "引言、小標、〔词义〕的段落範圍為空、改用標題範圍的次數。");
      stat("unit_deps_rows", depRows, "unit_deps 列數。");
      stat("nc_block_units", blockUnits, "曾出現在 NC 區塊內的單元數。");
      stat("nc_block_units_also_outside", blockAlsoOutside, "曾出現在 NC 區塊內、也曾出現在區塊外的單元數（這些行的 nc_block 仍會標上；保守做法）。");
      stat("nc_block_opener_outside_h2", scan.openerOutsideH2, "區塊開頭行所在的段不是以「## 」開頭的次數。");
      stat("render_traditional_mismatch", renderMismatch, "渲染單元「樣板與槽位分開轉繁體再填回」不等於「整行轉繁體」的行數。");
      stat("residual_simplified", residual.length, "繁體結果中殘留的簡體專用字（扣除 RESIDUAL_EXCEPTIONS）；必須是 0。");
      stat("residual_detector_size", det.simplifiedOnlySize, "殘留偵測用的「簡體才有」字元數（空跑防護）。");
      for (const [k, [v, note]] of stats) await client.query(`INSERT INTO ${KG}.build_stats (key, value, note) VALUES ($1, $2, $3)`, [k, v, note]);
      downstream = await reconcileDownstream(client, downstreamFks);
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    }
    if (downstream) {
      log("INFO", "units-build", `下游表：外鍵 ${downstream.kept.length > 0 ? `已對新表重建（${downstream.kept.map((t) => `kg.${t}`).join("、")}）` : "沒有需要保留的"}`);
      for (const m of downstream.messages) log("ERROR", "units-build", m);
    }
    for (const h of residual.slice(0, 50)) log("WARN", "units-build", `殘留簡體「${h.char}」在 ${h.where}：…${h.context}…`);
    for (const [k, [v]] of stats) log("INFO", "units-build", `${k} = ${v}`);
    log("INFO", "units-build", `完成（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
    // 單元表本身已寫入；有下游失效就以 1 結束，讓呼叫端（人或腳本）看得到要重跑什麼
    return downstream && downstream.invalidated.length > 0 ? 1 : 0;
  } catch (e) {
    log("ERROR", "units-build", describeError(e));
    return 1;
  } finally {
    await client.end();
  }
}

