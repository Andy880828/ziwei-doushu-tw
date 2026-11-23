// P2-4 驗證：外部單元的授權與出處、NC 標記、古籍判定依據、去倪師草稿、殘留簡體。任一項不過就 exit 1。
// 「沒有輸出」不等於通過：每一項都印 PASS／FAIL 與實際數字；母體是 0 的項目算 FAIL（空跑防護）。
import { toTraditional } from "@ziwei/zh";
import type pg from "pg";
import { log } from "../log.ts";
import { detectNc } from "../units/nc.ts";
import { loadResidualDetector } from "../units/residual.ts";
import { fill, templateSlotKinds, type SlotKind } from "../units/template.ts";
import { readClassics } from "./classics.ts";
import { scriptDetector, traditionalOnlyChars, UPSTREAM_COMMIT, upstreamDir } from "./common.ts";
import { readCornell } from "./cornell.ts";
import { loadTargets, targetKey } from "./draft.ts";
import { checkDraft, FORBIDDEN_RE, type DraftTarget } from "./nc-free.ts";
import { SOURCE_DEFS, type SourceId } from "./registry.ts";
import { readTianji, TIANJI_EXPECTED } from "./tianji.ts";

const MOD = "sources-verify";

interface Result {
  name: string;
  ok: boolean;
  detail: string;
}

const sample = (xs: readonly string[]): string => (xs.length === 0 ? "" : `；例：${xs.slice(0, 3).join("｜")}`);

export async function runVerify(c: pg.Client): Promise<number> {
  const results: Result[] = [];
  const check = (name: string, ok: boolean, detail: string): void => {
    results.push({ name, ok, detail });
  };
  const q = async <T extends pg.QueryResultRow>(sql: string): Promise<T[]> => (await c.query<T>(sql)).rows;

  // ── 筆數與上游一致（重讀上游，比對鍵與原文） ─────────────────────────────
  const up = upstreamDir();
  const expect = new Map<string, string>();
  for (const u of readTianji(up)) expect.set(u.key, u.text);
  const cornell = readCornell(up);
  for (const u of cornell.units) expect.set(u.key, u.text);
  const classics = await readClassics(up);
  for (const u of classics) expect.set(u.key, u.text);
  const rows = await q<{ key: string; source_id: SourceId; kind: string; text_s: string; text_t: string; script: string; license: string; source_path: string; source_line: number; upstream_commit: string; locator: Record<string, unknown>; nc: string; nc_reason: string; nc_text: string }>(
    `SELECT * FROM kg.source_units`,
  );
  const bySource: Record<string, number> = {};
  for (const r of rows) bySource[r.source_id] = (bySource[r.source_id] ?? 0) + 1;
  const tianjiN = bySource.tianji ?? 0;
  check("倪師原話筆數 = 上游 1,848", tianjiN === TIANJI_EXPECTED, `kg ${tianjiN}，上游 ${TIANJI_EXPECTED}`);
  const cornellKinds: Record<string, number> = {};
  for (const r of rows) if (r.source_id === "cornell") cornellKinds[r.kind] = (cornellKinds[r.kind] ?? 0) + 1;
  check("康奈爾筆記筆數 = 重新解析上游", (bySource.cornell ?? 0) === cornell.units.length && cornell.units.length > 0, `kg ${bySource.cornell ?? 0}，上游 ${cornell.units.length}（${JSON.stringify(cornellKinds)}；${cornell.episodes.length} 集）`);
  const classicsN = (bySource["classics-pd"] ?? 0) + (bySource["classics-mit"] ?? 0);
  check("古籍段落數 = 上游", classicsN === classics.length && classics.length > 0, `kg ${classicsN}（公有領域 ${bySource["classics-pd"] ?? 0}、上游改寫 ${bySource["classics-mit"] ?? 0}），上游 ${classics.length}`);
  const keyDiff = rows.filter((r) => expect.get(r.key) !== r.text_s).map((r) => r.key);
  check("原文逐字等於上游、沒有多出或缺少的鍵", keyDiff.length === 0 && rows.length === expect.size, `不同 ${keyDiff.length}、kg ${rows.length}、上游 ${expect.size}${sample(keyDiff)}`);

  // ── 授權與出處 ──────────────────────────────────────────────────────────
  const noLic = rows.filter((r) => !r.license || r.license !== SOURCE_DEFS[r.source_id].license).map((r) => r.key);
  check("每一列都有 license，且等於來源的授權（registry 一處決定）", noLic.length === 0 && rows.length > 0, `不符 ${noLic.length}/${rows.length}${sample(noLic)}`);
  const noSrc = rows.filter((r) => !r.source_path || !(r.source_line > 0) || r.upstream_commit !== UPSTREAM_COMMIT || Object.keys(r.locator ?? {}).length === 0).map((r) => r.key);
  check("每一列都有 source（路徑、行號、上游 commit、條目內出處）", noSrc.length === 0 && rows.length > 0, `缺 ${noSrc.length}/${rows.length}${sample(noSrc)}`);
  const tjLoc = rows.filter((r) => r.source_id === "tianji" && !["lecture", "t_hms", "bvid", "part", "url"].every((k) => r.locator[k] !== undefined && r.locator[k] !== "")).map((r) => r.key);
  check("倪師原話都有講次、時間點、bvid／part", tjLoc.length === 0 && tianjiN > 0, `缺 ${tjLoc.length}${sample(tjLoc)}`);
  const extSrc = await q<{ id: SourceId; license: string; is_nc: boolean; commercial: boolean }>(`SELECT id, license, is_nc, commercial FROM kg.ext_sources`);
  const extBad = extSrc.filter((s) => s.license !== SOURCE_DEFS[s.id].license || s.is_nc !== SOURCE_DEFS[s.id].isNc || s.commercial !== SOURCE_DEFS[s.id].commercial).map((s) => s.id);
  check("kg.ext_sources 與 registry 一致", extBad.length === 0 && extSrc.length === Object.keys(SOURCE_DEFS).length, `不符 ${extBad.join(",") || "無"}`);

  // ── NC ─────────────────────────────────────────────────────────────────
  const ncBad = rows.filter((r) => (r.source_id === "tianji" || r.source_id === "cornell") && (r.nc !== "pure" || r.nc_reason !== `source:${r.source_id}`)).map((r) => `${r.key}(${r.nc})`);
  const ncPop = rows.filter((r) => r.source_id === "tianji" || r.source_id === "cornell").length;
  check("倪師原話與康奈爾筆記全部是 NC（pure）", ncBad.length === 0 && ncPop > 0, `不是 NC 的 ${ncBad.length}/${ncPop}${sample(ncBad)}`);
  const clsNc = rows.filter((r) => r.source_id.startsWith("classics") && r.nc !== detectNc(r.text_s)).map((r) => r.key);
  check("古籍的 nc 等於偵測器重算", clsNc.length === 0, `不符 ${clsNc.length}${sample(clsNc)}`);
  const ncTextBad = rows.filter((r) => r.nc_text !== detectNc(r.text_s)).map((r) => r.key);
  check("nc_text 等於偵測器重算", ncTextBad.length === 0, `不符 ${ncTextBad.length}${sample(ncTextBad)}`);

  // ── 古籍判定依據 ───────────────────────────────────────────────────────
  const cc = await q<{ key: string; verdict: string; ratio: number; min_coverage: number; corpus: unknown[] }>(`SELECT key, verdict, ratio, min_coverage, corpus FROM kg.classics_checks`);
  const ccBy = new Map(cc.map((x) => [x.key, x]));
  const pdBad = rows
    .filter((r) => r.source_id === "classics-pd")
    .filter((r) => {
      const x = ccBy.get(r.key);
      return !x || x.verdict !== "classics-pd" || x.ratio < x.min_coverage || x.corpus.length === 0;
    })
    .map((r) => r.key);
  check("標成公有領域的古籍段落都有比對紀錄且達門檻", pdBad.length === 0, `沒有依據 ${pdBad.length}/${bySource["classics-pd"] ?? 0}（判公有領域的段數；0 是比對結果，母體由下一項守住）${sample(pdBad)}`);
  const ccMiss = rows.filter((r) => r.source_id.startsWith("classics") && ccBy.get(r.key)?.verdict !== r.source_id).map((r) => r.key);
  check("每一段古籍都有比對紀錄，判定與來源一致", ccMiss.length === 0 && classicsN > 0, `缺或不符 ${ccMiss.length}/${classicsN}${sample(ccMiss)}`);

  // ── 繁體與殘留簡體 ─────────────────────────────────────────────────────
  const residual = await loadResidualDetector();
  const sd = scriptDetector(residual, traditionalOnlyChars(residual));
  const tBad = rows.filter((r) => {
    const x = sd.convert(r.text_s);
    return x.t !== r.text_t || x.script !== r.script;
  }).map((r) => r.key);
  check("text_t／script 等於重算（繁體原文不經 toTraditional）", tBad.length === 0, `不符 ${tBad.length}${sample(tBad)}`);
  const resid = rows.flatMap((r) => residual.find(r.text_t).map((h) => `${r.key}:${h.char}`));

  // ── 去倪師草稿 ─────────────────────────────────────────────────────────
  const targets = await loadTargets(c);
  const tByKey = new Map<string, DraftTarget>(targets.map((t) => [targetKey(t), t]));
  const vs = await q<{ target: string; target_kind: string; original_s: string; dropped: boolean; draft_s: string | null; draft_t: string | null; slot_map: number[] | null; review_status: string; license: string }>(
    `SELECT target, target_kind, original_s, dropped, draft_s, draft_t, slot_map, review_status, license FROM kg.nc_free_variants`,
  );
  const missing = targets.filter((t) => !vs.some((v) => v.target === targetKey(t))).map(targetKey);
  check("每個 mixed 對象都有草稿", missing.length === 0 && targets.length > 0, `對象 ${targets.length}（單元 ${targets.filter((t) => t.kind === "unit").length}、樣板 ${targets.filter((t) => t.kind === "template").length}），有草稿 ${vs.length}，缺 ${missing.length}${sample(missing)}`);
  const ncDraft = vs.filter((v) => v.draft_s !== null && (detectNc(v.draft_s) !== "none" || FORBIDDEN_RE.test(v.draft_s))).map((v) => v.target);
  const live = vs.filter((v) => v.draft_s !== null).length;
  check("草稿 0 個 NC 標記（偵測器＋「倪」「天纪」字樣）", ncDraft.length === 0 && live > 0, `有標記 ${ncDraft.length}/${live}（另有 dropped ${vs.length - live}）${sample(ncDraft)}`);
  const recheck = vs.filter((v) => {
    const t = tByKey.get(v.target);
    if (!t || t.lead + t.original + t.trail !== v.original_s) return true;
    if (v.dropped) return false;
    const body = v.draft_s!.slice(t.lead.length, v.draft_s!.length - t.trail.length);
    // 樣板草稿已去序號，checkDraft 要帶序號的寫法：依 slot_map 補回
    let i = 0;
    const raw = t.kind === "template" ? body.replace(/\{(S\*|S|J|P|B|H|GZ|N)\}/gu, (_m, k: string) => `{${k}#${(v.slot_map![i++] ?? -1) + 1}}`) : body;
    return !checkDraft(t, raw, false).ok;
  }).map((v) => v.target);
  check("草稿重跑全部機械檢查（引文、新增字詞比例、槽位）", recheck.length === 0 && vs.length > 0, `不過 ${recheck.length}/${vs.length}${sample(recheck)}`);

  // 樣板草稿的槽位：保留的槽位種類與原樣板相同、順序不變；並以實際單元的槽位值逐行渲染
  const tplVs = vs.filter((v) => v.target_kind === "template" && !v.dropped);
  const slotBad: string[] = [];
  let rendered = 0;
  let droppedSlots = 0;
  for (const v of tplVs) {
    const t = tByKey.get(v.target)!;
    const orig = templateSlotKinds(t.original);
    const draft = templateSlotKinds(v.draft_s!);
    const map = v.slot_map!;
    const same = draft.length === map.length && map.every((m, i) => orig[m] === draft[i] && (i === 0 || m > map[i - 1]!));
    if (!same) {
      slotBad.push(v.target);
      continue;
    }
    droppedSlots += orig.length - map.length;
    const us = await q<{ slots_s: string[] }>(`SELECT slots_s FROM kg.units WHERE template_id = ${t.id} ORDER BY id LIMIT 2000`);
    for (const u of us) {
      try {
        fill({ lead: "", trail: "", template: v.draft_s!, slots: map.map((m, i) => ({ kind: draft[i] as SlotKind, value: u.slots_s[m]! })) });
        rendered++;
      } catch {
        slotBad.push(`${v.target}@render`);
        break;
      }
    }
  }
  check("樣板草稿保留的槽位與原樣板相同（種類、順序，不新增），實際槽位值可渲染", slotBad.length === 0 && tplVs.length > 0, `樣板 ${tplVs.length}、不符 ${slotBad.length}、隨倪師片段刪掉的槽位 ${droppedSlots} 個、渲染 ${rendered} 行${sample(slotBad)}`);
  const notPending = vs.filter((v) => v.review_status !== "pending").map((v) => v.target);
  check("草稿 review_status 一律 pending", notPending.length === 0 && vs.length > 0, `非 pending ${notPending.length}`);
  const draftT = vs.filter((v) => v.draft_s !== null && v.draft_t !== toTraditional(v.draft_s)).map((v) => v.target);
  check("draft_t 等於 toTraditional(draft_s)", draftT.length === 0, `不符 ${draftT.length}${sample(draftT)}`);
  for (const v of vs) if (v.draft_t) for (const h of residual.find(v.draft_t)) resid.push(`${v.target}:${h.char}`);
  check("殘留簡體 0（外部單元 text_t＋草稿 draft_t）", resid.length === 0 && rows.length > 0, `殘留 ${resid.length}${sample(resid)}`);

  for (const r of results) log(r.ok ? "INFO" : "ERROR", MOD, `${r.ok ? "PASS" : "FAIL"} ${r.name}：${r.detail}`);
  const fails = results.filter((r) => !r.ok).length;
  log(fails === 0 ? "INFO" : "ERROR", MOD, `${results.length - fails}/${results.length} 通過`);
  return fails === 0 ? 0 : 1;
}
