// `units verify`：只讀 kg 與 v4_norm，逐項斷言單元表。任何一項 FAIL 就回傳 1，並指出是哪些單元。
import { createHash } from "node:crypto";
import { toTraditional } from "@ziwei/zh";
import { connect } from "../db.ts";
import { describeError, log } from "../log.ts";
import os from "node:os";
import { classifyLines, META_OF_KIND, RESIDUAL_EXCEPTIONS } from "./build.ts";
import { UNIT_CLASSES, type LineKind, type UnitClass } from "./classify.ts";
import { structBase, verifyStructRules } from "./struct-rules.ts";
import { detectNc, finalNc, NC_BLOCK_IDS, NC_BLOCKS, type NcBlockId, type NcClass } from "./nc.ts";
import { loadResidualDetector } from "./residual.ts";
import { KG } from "./schema.ts";
import { copyRows, readSourceLines } from "./source-lines.ts";
import { fill, type SlotKind, templateSlotKinds } from "./template.ts";

/**
 * 預期值。P2-3a 報告的數字（templates.py／linemeta.py 實測）與本包首次全量建表的結果。
 * 變多變少都會紅；改動要能說明差在哪裡。
 */
export const EXPECTED = {
  /** v4_norm.lines 的列數（含 1 個空字串行） */
  lines: 996_322,
  /** 不含空行的樣板數（P2-3a 報告的 6,101；另有空行自成 1 個樣板） */
  templatesNonBlank: 6_101,
  /** 扣掉同坐樣板（區塊開頭行 961,187 行）後的行數＝報告的「非渲染」35,135 */
  nonMatrixLines: 35_135,
  /** 非同坐行中，文字本身的 NC 類別（報告 §4） */
  ncTextPure: 5_275,
  ncTextMixed: 1_318,
} as const;

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const MAX_LIST = 20;

function sample(xs: readonly string[]): string {
  return xs.length === 0 ? "" : `；例：${xs.slice(0, MAX_LIST).join("；")}${xs.length > MAX_LIST ? ` …共 ${xs.length} 筆` : ""}`;
}

interface UnitRow {
  id: number;
  klass: UnitClass;
  kind: string;
  templateId: number;
  lead: string;
  trail: string;
  slotsS: string[];
  slotsT: string[];
  textS: string | null;
  textT: string | null;
  ncText: NcClass;
  ncBlock: NcBlockId | null;
  nc: NcClass;
  license: string | null;
  sourceId: number | null;
}

export async function runUnitsVerify(o: { norm: string }): Promise<number> {
  const t0 = Date.now();
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string): void => {
    checks.push({ name, ok, detail });
    log(ok ? "INFO" : "ERROR", "units-verify", `${ok ? "PASS" : "FAIL"} ${name}：${detail}`);
  };
  const client = await connect("ontology-units-verify");
  try {
    const exists = await client.query(`SELECT to_regclass('${KG}.units') IS NOT NULL AS ok`);
    if (!exists.rows[0].ok) throw new Error(`${KG}.units 不存在，先跑 units build`);

    // ── 讀入 ──
    const lines = await readSourceLines(client, o.norm);
    const srcText = new Map(lines.map((l) => [l.id, l.text]));
    const templates = new Map<number, { s: string; t: string; kinds: string[]; license: string | null; sourceId: number | null }>();
    await copyRows(client, `SELECT id, template_s, template_t, array_to_json(slot_kinds), license, source_id FROM ${KG}.templates`, (f) => {
      templates.set(Number(f[0]), { s: f[1]!, t: f[2]!, kinds: JSON.parse(f[3]!) as string[], license: f[4] ?? null, sourceId: f[5] === null ? null : Number(f[5]) });
    });
    const units: UnitRow[] = [];
    await copyRows(
      client,
      `SELECT id, klass, kind, template_id, lead, trail, array_to_json(slots_s), array_to_json(slots_t), text_s, text_t, nc_text, nc_block, nc, license, source_id FROM ${KG}.units ORDER BY id`,
      (f) => units.push({
        id: Number(f[0]), klass: f[1] as UnitClass, kind: f[2]!, templateId: Number(f[3]), lead: f[4]!, trail: f[5]!,
        slotsS: JSON.parse(f[6]!) as string[], slotsT: JSON.parse(f[7]!) as string[], textS: f[8] ?? null, textT: f[9] ?? null,
        ncText: f[10] as NcClass, ncBlock: f[11] as NcBlockId | null, nc: f[12] as NcClass, license: f[13] ?? null, sourceId: f[14] === null ? null : Number(f[14]),
      }),
    );
    log("INFO", "units-verify", `讀入 ${lines.length} 行、${templates.size} 個樣板、${units.length} 個單元（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);

    // 空跑防護
    add("空跑防護", units.length > 0 && templates.size > 0 && lines.length > 0, `units ${units.length}、templates ${templates.size}、lines ${lines.length}`);

    // ── 1. 行數與樣板數 ──
    add("單元涵蓋每一行", units.length === lines.length && units.length === EXPECTED.lines && units.every((u) => srcText.has(u.id)),
      `units ${units.length}、${o.norm}.lines ${lines.length}（預期 ${EXPECTED.lines}）`);
    const blankTpl = [...templates.values()].filter((t) => t.s === "").length;
    add("樣板數", templates.size - blankTpl === EXPECTED.templatesNonBlank && blankTpl === 1,
      `不含空行 ${templates.size - blankTpl}（預期 ${EXPECTED.templatesNonBlank}）＋空行 ${blankTpl}`);

    // ── 2. 全量逆向還原 ──
    const badFill: string[] = [];
    for (const u of units) {
      const tpl = templates.get(u.templateId);
      let got: string;
      try {
        const kinds = templateSlotKinds(tpl!.s);
        got = fill({ lead: u.lead, template: tpl!.s, trail: u.trail, slots: u.slotsS.map((value, i) => ({ kind: kinds[i] as SlotKind, value })) });
      } catch (e) {
        got = `（還原失敗：${(e as Error).message}）`;
      }
      if (got !== srcText.get(u.id) || (u.textS !== null && u.textS !== got)) badFill.push(`#${u.id}`);
    }
    add("全量逆向還原（樣板＋槽位＝原行）", badFill.length === 0, `${units.length - badFill.length}/${units.length} 相等${sample(badFill)}`);

    // 重算樣板化與分類，與表內一致（防止表被手改或程式改了沒重建）
    const { entries } = classifyLines(lines);
    const re = new Map(entries.map((e) => [e.line.id, e]));
    const badTpl: string[] = [];
    const badClass: string[] = [];
    for (const u of units) {
      const e = re.get(u.id)!;
      if (templates.get(u.templateId)!.s !== e.t.template || JSON.stringify(u.slotsS) !== JSON.stringify(e.t.slots.map((s) => s.value))) badTpl.push(`#${u.id}`);
      if (u.klass !== e.klass || u.kind !== e.kind) badClass.push(`#${u.id}(${u.klass}/${u.kind}→${e.klass}/${e.kind})`);
    }
    add("樣板化與重算一致", badTpl.length === 0, `${badTpl.length} 筆不同${sample(badTpl)}`);
    add("分類與重算一致", badClass.length === 0, `${badClass.length} 筆不同${sample(badClass)}`);

    // ── 3. 單元分類數字 ──
    const isMatrix = (id: number): boolean => re.get(id)!.opener !== null;
    const byClass = Object.fromEntries(UNIT_CLASSES.map((k) => [k, 0])) as Record<UnitClass, number>;
    const byClassNonMatrix = Object.fromEntries(UNIT_CLASSES.map((k) => [k, 0])) as Record<UnitClass, number>;
    for (const u of units) {
      byClass[u.klass]++;
      if (!isMatrix(u.id)) byClassNonMatrix[u.klass]++;
    }
    const nonMatrix = units.filter((u) => !isMatrix(u.id)).length;
    add("非同坐行數", nonMatrix === EXPECTED.nonMatrixLines, `${nonMatrix}（預期 ${EXPECTED.nonMatrixLines}）＝ 渲染 ${byClassNonMatrix.render} ＋ 內容 ${byClassNonMatrix.content} ＋ 結構 ${byClassNonMatrix.structure} ＋ 空行 ${byClassNonMatrix.blank}`);
    log("INFO", "units-verify", `單元類別（全部）：內容 ${byClass.content}、渲染 ${byClass.render}、結構 ${byClass.structure}、空行 ${byClass.blank}`);

    // ── 4. 授權與來源 ──
    const missing = units.filter((u) => !u.license || u.sourceId === null).map((u) => `#${u.id}`);
    const missingTpl = [...templates].filter(([, t]) => !t.license || t.sourceId === null).map(([id]) => `template#${id}`);
    add("缺 license／source 的單元", missing.length === 0, `${missing.length} 筆${sample(missing)}`);
    add("缺 license／source 的樣板", missingTpl.length === 0, `${missingTpl.length} 筆${sample(missingTpl)}`);
    const src = await client.query<{ id: number; license_spdx: string; attribution: string }>(`SELECT id, license_spdx, attribution FROM ${KG}.sources`);
    const srcIds = new Set(src.rows.map((r) => r.id));
    const badSrc = units.filter((u) => u.sourceId !== null && !srcIds.has(u.sourceId)).map((u) => `#${u.id}`);
    add("來源都指向 kg.sources 且帶授權", badSrc.length === 0 && src.rows.length > 0 && src.rows.every((r) => r.license_spdx !== "" && r.attribution !== ""),
      `sources ${src.rows.length} 列：${src.rows.map((r) => `${r.id}=${r.license_spdx}`).join("、")}；指向不存在來源的單元 ${badSrc.length}${sample(badSrc)}`);
    const notNull = await client.query<{ table_name: string; column_name: string; is_nullable: string }>(
      `SELECT table_name, column_name, is_nullable FROM information_schema.columns WHERE table_schema = '${KG}' AND table_name IN ('units', 'templates') AND column_name IN ('license', 'source_id')`,
    );
    const nullable = notNull.rows.filter((r) => r.is_nullable !== "NO").map((r) => `${r.table_name}.${r.column_name}`);
    add("license／source_id 有 NOT NULL 約束", notNull.rows.length === 4 && nullable.length === 0, nullable.length ? `可為 NULL：${nullable.join("、")}` : "4 欄皆 NOT NULL");

    // ── 5. 倪師類別 ──
    const badNcText: string[] = [];
    const badNc: string[] = [];
    const dbBlocks = await client.query<{ id: string; is_nc: boolean; opener_pattern: string }>(`SELECT id, is_nc, opener_pattern FROM ${KG}.nc_blocks`);
    const blockOk = dbBlocks.rows.length === NC_BLOCK_IDS.length && dbBlocks.rows.every((r) => {
      const b = NC_BLOCKS[r.id as NcBlockId];
      return b !== undefined && b.isNc === r.is_nc && b.opener.source === r.opener_pattern;
    });
    add("nc_blocks 與程式碼 NC_BLOCKS 一致", blockOk, dbBlocks.rows.map((r) => `${r.id} is_nc=${r.is_nc}`).join("、"));
    const ncCount = { none: 0, pure: 0, mixed: 0 };
    const finalCount = { none: 0, pure: 0, mixed: 0 };
    let byBlock = 0;
    for (const u of units) {
      const text = srcText.get(u.id)!;
      const n = detectNc(text);
      if (n !== u.ncText) badNcText.push(`#${u.id}(表 ${u.ncText}／重算 ${n})：${text.trim().slice(0, 50)}`);
      if (u.nc !== finalNc(u.ncText, u.ncBlock)) badNc.push(`#${u.id}`);
      if (!isMatrix(u.id)) ncCount[n]++;
      finalCount[u.nc]++;
      if (u.ncText === "none" && u.nc !== "none") byBlock++;
    }
    add("nc_text 與偵測器重算一致", badNcText.length === 0, `${badNcText.length} 筆不同${sample(badNcText)}`);
    add("非同坐行的 nc_text 數量與報告相符", ncCount.pure === EXPECTED.ncTextPure && ncCount.mixed === EXPECTED.ncTextMixed,
      `pure ${ncCount.pure}（預期 ${EXPECTED.ncTextPure}）、mixed ${ncCount.mixed}（預期 ${EXPECTED.ncTextMixed}）、none ${ncCount.none}`);
    add("nc ＝ f(nc_text, nc_block)", badNc.length === 0, `${badNc.length} 筆不一致${sample(badNc)}`);
    log("INFO", "units-verify", `最終 nc（全部單元）：none ${finalCount.none}、pure ${finalCount.pure}、mixed ${finalCount.mixed}；其中因區塊歸屬而標 NC ${byBlock}`);

    // ── 6. 繁體與殘留簡體 ──
    const det = await loadResidualDetector();
    const residual: string[] = [];
    const badT: string[] = [];
    const scan = (where: string, s: string): void => {
      for (const r of det.find(s)) if (RESIDUAL_EXCEPTIONS[r.char] === undefined) residual.push(`${where}「${r.char}」…${s.slice(Math.max(0, r.index - 8), r.index + 8)}…`);
    };
    for (const [id, t] of templates) {
      scan(`template#${id}`, t.t);
      if (toTraditional(t.s) !== t.t) badT.push(`template#${id}`);
    }
    const slotSeen = new Set<string>();
    for (const u of units) {
      if (u.textT !== null) {
        scan(`#${u.id}`, u.textT);
        if (toTraditional(u.textS!) !== u.textT) badT.push(`#${u.id}`);
      }
      for (const s of u.slotsT) {
        if (slotSeen.has(s)) continue;
        slotSeen.add(s);
        scan(`#${u.id}.slot`, s);
      }
      if (u.slotsS.length !== u.slotsT.length) badT.push(`#${u.id}.slots`);
    }
    add("殘留偵測器空跑防護", det.simplifiedOnlySize > 1000 && det.find("后来").length > 0, `「簡體才有」${det.simplifiedOnlySize} 字；探針「后来」命中 ${det.find("后来").length}`);
    add("繁體＝toTraditional(簡體)", badT.length === 0, `${badT.length} 筆不同${sample(badT)}`);
    add("殘留簡體", residual.length === 0, `${residual.length} 處${sample(residual)}`);

    // ── 7. 結構依附 ──
    const deps = new Map<number, number>();
    const badDep: string[] = [];
    const klassOf = new Map(units.map((u) => [u.id, u.klass]));
    await copyRows(client, `SELECT structure_id, dep_id FROM ${KG}.unit_deps`, (f) => {
      const s = Number(f[0]);
      const d = Number(f[1]);
      deps.set(s, (deps.get(s) ?? 0) + 1);
      if (klassOf.get(s) !== "structure" || !(klassOf.get(d) === "render" || klassOf.get(d) === "content")) badDep.push(`${s}→${d}`);
    });
    const noDep = units.filter((u) => u.klass === "structure" && !deps.get(u.id)).map((u) => `#${u.id}`);
    add("每個結構單元都有依附", noDep.length === 0 && byClass.structure > 0, `結構單元 ${byClass.structure}、沒有依附 ${noDep.length}${sample(noDep)}`);
    add("依附只連到渲染或內容單元", badDep.length === 0, `${badDep.length} 筆不合${sample(badDep)}`);
    const stats = await client.query<{ key: string; value: string }>(`SELECT key, value::text FROM ${KG}.build_stats ORDER BY key`);
    for (const r of stats.rows) log("INFO", "units-verify", `build_stats ${r.key} = ${r.value}`);
    const st = new Map(stats.rows.map((r) => [r.key, Number(r.value)]));
    add("結構單元每次出現時範圍內都有依附對象", st.get("structure_orphan_occurrences") === 0 && st.get("readings_scanned")! > 0,
      `孤兒出現 ${st.get("structure_orphan_occurrences")} 次（掃描 ${st.get("readings_scanned")} 份讀本）`);

    // ── 8. 結構單元的出現規則（兩個方向，全量重算） ──
    {
      const meta = new Uint8Array(lines.reduce((m, l) => Math.max(m, l.id), 0) + 1);
      for (const u of units) meta[u.id] = META_OF_KIND[u.kind as LineKind];
      const depIds = new Set<number>();
      await copyRows(client, `SELECT DISTINCT dep_id FROM ${KG}.unit_deps`, (f) => void depIds.add(Number(f[0])));
      const structs = units.filter((u) => u.klass === "structure").map((u) => ({ id: u.id, kind: u.kind, text: u.textS! }));
      const base = structBase(o.norm, meta, structs, [...depIds]);
      const anchors: [number, string, number][] = [];
      await copyRows(client, `SELECT structure_id, topic, dep_id FROM ${KG}.structure_anchors`, (f) => void anchors.push([Number(f[0]), f[1]!, Number(f[2])]));
      const triggers = new Map<number, string[]>();
      await copyRows(client, `SELECT unit_id, array_to_json(terms) FROM ${KG}.gloss_triggers`, (f) => void triggers.set(Number(f[0]), JSON.parse(f[1]!) as string[]));
      const glossLines: [number, string, string[]][] = [];
      await copyRows(client, `SELECT unit_id, topic, array_to_json(terms) FROM ${KG}.gloss_lines`, (f) => void glossLines.push([Number(f[0]), f[1]!, JSON.parse(f[2]!) as string[]]));
      add("結構規則空跑防護", anchors.length > 0 && triggers.size > 0 && glossLines.length > 0 && base.anchorUnits.length > 0 && base.glossUnits.length > 0,
        `錨點 ${anchors.length}、觸發行 ${triggers.size}、〔词义〕對照 ${glossLines.length}；依附型結構 ${base.anchorUnits.length}、〔词义〕${base.glossUnits.length}`);
      const years = (await client.query<{ y: number }>(`SELECT DISTINCT y FROM ${o.norm}.charts ORDER BY 1`)).rows.map((r) => r.y);
      const sv = await verifyStructRules(base, { anchors, triggers, glossLines }, years, Math.max(1, Math.floor(os.availableParallelism() / 2)));
      for (const e of sv.examples) log("WARN", "units-verify", `結構規則反例：${e}`);
      const kinds = [["anchor", "依附錨點（標題、引言、小標、分隔線）"], ["gloss", "〔词义〕首次出現的術語"]] as const;
      for (const [kind, label] of kinds) {
        const xs = sv.perUnit.filter((u) => u.kind === kind);
        const fp = xs.filter((u) => u.fp > 0), fn = xs.filter((u) => u.fn > 0), never = xs.filter((u) => u.seen === 0);
        const list = (ys: typeof xs, f: "fp" | "fn"): string[] => ys.map((u) => `#${u.id}（${u[f]} 次）`);
        add(`結構規則 ${label}：反方向（規則說出現、實際沒有）`, fp.length === 0 && xs.length > 0, `${xs.length} 個單元，有反例 ${fp.length} 個${sample(list(fp, "fp"))}`);
        add(`結構規則 ${label}：正方向（實際出現、規則說沒有）`, fn.length === 0 && never.length === 0, `${xs.length} 個單元，有反例 ${fn.length} 個${sample(list(fn, "fn"))}；從沒出現 ${never.length} 個`);
      }
      add("〔词义〕都接在段落之後、推得出的術語序列都有對應行", sv.glossWithoutRun === 0 && sv.glossUnknown === 0, `前面不是段落 ${sv.glossWithoutRun} 次、查無對應行 ${sv.glossUnknown} 次（掃描 ${sv.readings} 份讀本）`);
    }

    // ── 9. 冪等用的內容摘要 ──
    const digest = createHash("sha256");
    // 摘要範圍固定在 P2-3c 的 6 張表（數字可與歷次報告比對）；結構規則表另算一個摘要
    for (const tbl of ["sources", "nc_blocks", "templates", "units", "unit_deps", "build_stats"]) {
      await copyRows(client, `SELECT * FROM ${KG}.${tbl} ORDER BY 1, 2`, (f) => digest.update(JSON.stringify(f)));
    }
    log("INFO", "units-verify", `kg 內容摘要 sha256 = ${digest.digest("hex")}`);
    const digest2 = createHash("sha256");
    for (const [tbl, order] of [["structure_anchors", "1, 2, 3"], ["gloss_triggers", "1"], ["gloss_lines", "1, 2"]] as const) {
      await copyRows(client, `SELECT * FROM ${KG}.${tbl} ORDER BY ${order}`, (f) => digest2.update(JSON.stringify(f)));
    }
    log("INFO", "units-verify", `結構規則摘要 sha256 = ${digest2.digest("hex")}`);

    const failed = checks.filter((c) => !c.ok);
    log(failed.length ? "ERROR" : "INFO", "units-verify", `${checks.length - failed.length}/${checks.length} 項通過（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
    return failed.length ? 1 : 0;
  } catch (e) {
    log("ERROR", "units-verify", describeError(e));
    return 1;
  } finally {
    await client.end();
  }
}
