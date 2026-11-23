// 匯入外部來源（倪師原話、康奈爾筆記、古籍）與載入去倪師草稿。
import { toTraditional } from "@ziwei/zh";
import type pg from "pg";
import { log } from "../log.ts";
import { detectNc, type NcClass } from "../units/nc.ts";
import { loadResidualDetector } from "../units/residual.ts";
import { buildCorpusIndex, classicsSourceId, coverage, loadWikisource, N_GRAM, PD_MIN_COVERAGE, readClassics, CLASSICS_DIR } from "./classics.ts";
import { assertUpstreamPinned, scriptDetector, traditionalOnlyChars, UPSTREAM_COMMIT, upstreamDir } from "./common.ts";
import { CORNELL_DIR, readCornell } from "./cornell.ts";
import { latestRecords, loadTargets, targetKey } from "./draft.ts";
import { checkDraft } from "./nc-free.ts";
import { SOURCE_DEFS, SOURCE_IDS, type SourceUnit } from "./registry.ts";
import { sourcesDdl, variantsDdl } from "./schema.ts";
import { TIANJI_DIR, readTianji } from "./tianji.ts";

const MOD = "sources-import";

export interface ImportOptions {
  refreshWikisource: boolean;
}

export async function runImport(c: pg.Client, o: ImportOptions): Promise<number> {
  const up = upstreamDir();
  assertUpstreamPinned(up, [TIANJI_DIR, CORNELL_DIR, CLASSICS_DIR]);
  const residual = await loadResidualDetector();
  const sd = scriptDetector(residual, traditionalOnlyChars(residual));

  const tianji = readTianji(up);
  const cornell = readCornell(up);
  const classics = await readClassics(up);
  const pages = await loadWikisource(o.refreshWikisource);
  const idx = buildCorpusIndex(pages.map((p) => p.text));
  const corpus = pages.map((p) => ({ pageid: p.pageid, title: p.title, revid: p.revid }));
  const checks = classics.map((u) => {
    const cov = coverage(u.text, idx);
    u.sourceId = classicsSourceId(cov);
    return { key: u.key, cov, verdict: u.sourceId };
  });
  log("INFO", MOD, `讀入：倪師原話 ${tianji.length}、康奈爾 ${cornell.units.length}（不匯入的行 ${JSON.stringify(cornell.skipped)}）、古籍 ${classics.length}（公有領域 ${checks.filter((x) => x.verdict === "classics-pd").length}）；底本 ${idx.chars} 字`);

  const all: SourceUnit[] = [...tianji, ...cornell.units, ...classics];
  const rows = all.map((u) => {
    const def = SOURCE_DEFS[u.sourceId];
    const { t, script } = sd.convert(u.text);
    const ncText: NcClass = detectNc(u.text);
    const nc: NcClass = def.isNc ? "pure" : ncText;
    return { u, t, script, license: def.license, nc, ncReason: def.isNc ? `source:${u.sourceId}` : "detector", ncText };
  });

  await c.query("BEGIN");
  try {
    await c.query(sourcesDdl());
    for (const id of SOURCE_IDS) {
      const d = SOURCE_DEFS[id];
      await c.query(`INSERT INTO kg.ext_sources VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, d.title, d.upstreamPath, UPSTREAM_COMMIT, d.license, d.commercial, d.isNc, d.attribution]);
    }
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const vals: unknown[] = [];
      const ph = chunk.map((r, j) => {
        vals.push(r.u.key, r.u.sourceId, r.u.kind, r.u.text, r.t, r.script, r.license, r.u.path, r.u.line, UPSTREAM_COMMIT, JSON.stringify(r.u.locator), r.nc, r.ncReason, r.ncText);
        const b = j * 14;
        return `(${Array.from({ length: 14 }, (_x, k) => `$${b + k + 1}`).join(",")})`;
      });
      await c.query(`INSERT INTO kg.source_units VALUES ${ph.join(",")}`, vals);
    }
    for (const x of checks) {
      await c.query(`INSERT INTO kg.classics_checks VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [x.key, JSON.stringify(corpus), N_GRAM, PD_MIN_COVERAGE, x.cov.chars, x.cov.covered, x.cov.ratio, x.cov.longest, x.verdict]);
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  }
  const scripts: Record<string, number> = {};
  for (const r of rows) scripts[r.script] = (scripts[r.script] ?? 0) + 1;
  log("INFO", MOD, `寫入 kg.source_units ${rows.length} 列；字形 ${JSON.stringify(scripts)}`);
  return 0;
}

/** 合格草稿寫進 kg.nc_free_variants（整張表重建）。沒有合格草稿的對象不寫，由 verify 報出缺額。 */
export async function runLoadDrafts(c: pg.Client): Promise<number> {
  const targets = await loadTargets(c);
  const latest = latestRecords(targets);
  const meta = new Map<string, { license: string; source_id: number }>();
  for (const r of (await c.query<{ id: number; license: string; source_id: number }>(`SELECT id, license, source_id FROM kg.units WHERE nc = 'mixed' AND klass IN ('content','structure')`)).rows) meta.set(`unit:${r.id}`, r);
  for (const r of (await c.query<{ id: number; license: string; source_id: number }>(`SELECT id, license, source_id FROM kg.templates WHERE id IN (SELECT template_id FROM kg.units WHERE nc = 'mixed' AND klass = 'render')`)).rows) meta.set(`template:${r.id}`, r);
  let n = 0;
  await c.query("BEGIN");
  try {
    await c.query(variantsDdl());
    for (const t of targets) {
      const key = targetKey(t);
      const r = latest.get(key);
      if (!r?.ok) continue;
      const chk = checkDraft(t, r.raw_draft, r.dropped);
      if (!chk.ok) throw new Error(`${key}：紀錄標 ok 但重新檢查不過：${chk.problems.join("；")}`);
      const draftS = r.dropped ? null : t.lead + chk.draft + t.trail;
      const m = meta.get(key);
      if (!m) throw new Error(`${key}：找不到原單元的授權`);
      await c.query(
        `INSERT INTO kg.nc_free_variants (target, target_kind, unit_id, template_id, original_s, dropped, draft_s, draft_t, slot_map, removed, novel_ratio, model, prompt_version, attempt, call_id, license, source_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [key, t.kind, t.kind === "unit" ? t.id : null, t.kind === "template" ? t.id : null, t.lead + t.original + t.trail, r.dropped, draftS, draftS === null ? null : toTraditional(draftS), t.kind === "template" ? chk.slotMap : null, JSON.stringify(r.removed), chk.novelRatio, r.model, r.prompt_version, r.attempt, r.call_id, m.license, m.source_id],
      );
      n++;
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  }
  log("INFO", MOD, `kg.nc_free_variants 寫入 ${n}/${targets.length}`);
  return n === targets.length ? 0 : 1;
}
