// v4 亮度表產生器：從入庫的 v4 讀本反推「星 × 地支 → 亮度」，寫成 packages/knowledge/src/facts/v4-brightness.generated.ts。
//
// 為什麼要反推：v4 用的亮度表與上游（＝本 repo 引擎）不同（P2-3a §3.3：主星粗分 34／168 格、7 級 66／168 格不同，
// 還多一級「闲」）。這張表是資料，不是排盤規則，所以不進 engine，只給知識層的事實用。
//
// 方法：
//   - 座標一律用引擎算出的星曜落宮（安星與宮內順序已全量證明與 v4 相同，P2-3a §2）。
//   - 粗分來自三方四正行（`▍**…**：星化X（庙旺）`）：（庙旺）→ bright、（落陷）→ dim、不標 → normal。
//   - 7 級來自應期行（`走【X宫】：星[级]`）：方括號內的字 → domain 的亮度 id（含資料集專有的「闲」）；不標 → "unmarked"。
//   - 掃全部讀本（13 個主題），v4 文字裡所有「星＋亮度」都納入；實測只有十四主星帶亮度（輔星在這兩種行都不出現）。
//   - 每一格在 v4 內必須單值；出現第二種值就失敗，並列出衝突的盤與行。
//
// 用法（工作目錄 pipelines/ontology；不掛進 package script 與 cli.ts）：
//   node --import tsx src/derive/v4-brightness.ts           重算並寫檔
//   node --import tsx src/derive/v4-brightness.ts --check   重算後與既有檔逐位元組比對，不同就失敗（不寫檔）
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ALL_BRIGHTNESSES, BRANCHES, STARS, STAR_IDS, type AnyBrightnessId, type StarId } from "@ziwei/domain";
import { brightnessOf } from "@ziwei/engine";
import { connect } from "../db.ts";
import { describeError, log } from "../log.ts";
import { REPO_ROOT } from "../manifest.ts";
import { renderV4BrightnessFile, type LevelCell, type ToneCell } from "./v4-brightness-render.ts";
import { chartOfKey, linesLike, parseR3, parseYingqi, readV4Source, starBranches, streamReadings, type R3Parsed, type YingqiParsed } from "./v4-scan.ts";

const MOD = "v4-brightness";
export const OUT_FILE = path.join(REPO_ROOT, "packages", "knowledge", "src", "facts", "v4-brightness.generated.ts");

interface Obs {
  n: number;
  samples: { k: string; topic: string; lineId: number }[];
}
/** 「星@地支序」→ 值 → 觀測 */
type Tally = Map<string, Map<string, Obs>>;

function observe(t: Tally, star: StarId, branch: number, value: string, k: string, topic: string, lineId: number): void {
  const key = `${star}@${branch}`;
  let cell = t.get(key);
  if (!cell) t.set(key, (cell = new Map()));
  let o = cell.get(value);
  if (!o) cell.set(value, (o = { n: 0, samples: [] }));
  o.n++;
  if (o.samples.length < 3) o.samples.push({ k, topic, lineId });
}

const LEVEL_BY_UP: ReadonlyMap<string, AnyBrightnessId> = new Map(ALL_BRIGHTNESSES.map((b) => [b.upstream, b.id]));

async function derive(): Promise<{ text: string; summary: Record<string, unknown> }> {
  const db = await connect("ziwei-derive-v4-brightness");
  try {
    const source = await readV4Source(db);
    // 兩種行先全部解析；解析不了就失敗（不默默略過一種沒見過的寫法）
    const r3 = new Map<number, R3Parsed>();
    const r3Text = await linesLike(db, "▍**%");
    for (const [id, text] of r3Text) {
      if (text === "▍**特殊格局识别**") continue;
      const p = parseR3(text);
      if (!p) throw new Error(`以「▍**」開頭卻不是三方四正行：${text}`);
      r3.set(id, p);
    }
    const yq = new Map<number, YingqiParsed>();
    const yqText = await linesLike(db, "%〔倪师断法·应期〕当前大限%");
    for (const [id, text] of yqText) {
      const p = parseYingqi(text);
      if (!p) throw new Error(`應期行格式不對：${text}`);
      for (const part of p.parts) if (part.level !== null && !LEVEL_BY_UP.has(part.level)) throw new Error(`應期行的亮度字不在 domain（ALL_BRIGHTNESSES）：${part.level}｜${text}`);
      yq.set(id, p);
    }
    log("INFO", MOD, `三方四正行 ${r3.size}、應期行 ${yq.size}`);

    const tone: Tally = new Map();
    const level: Tally = new Map();
    let charts = 0, readings = 0, toneMentions = 0, levelMentions = 0;
    let curK = "";
    let where = new Map<StarId, number>();
    const t0 = Date.now();
    for await (const row of streamReadings(db)) {
      if (row.k !== curK) {
        curK = row.k;
        where = starBranches(chartOfKey(row.k));
        if (++charts % 100000 === 0) log("INFO", MOD, `${charts} 盤，${Math.round((Date.now() - t0) / 1000)} 秒`);
      }
      readings++;
      for (const id of row.lineIds) {
        const a = r3.get(id);
        if (a) {
          for (const part of a.parts ?? []) {
            const b = where.get(part.star);
            if (b === undefined) throw new Error(`盤 ${row.k} 沒有 ${part.star}，行卻寫了它：${r3Text.get(id)}`);
            observe(tone, part.star, b, part.mark === "unmarked" ? "normal" : part.mark, row.k, row.topic, id);
            toneMentions++;
          }
          continue;
        }
        const y = yq.get(id);
        if (y) {
          for (const part of y.parts) {
            const b = where.get(part.star);
            if (b === undefined) throw new Error(`盤 ${row.k} 沒有 ${part.star}，行卻寫了它：${yqText.get(id)}`);
            observe(level, part.star, b, part.level === null ? "unmarked" : LEVEL_BY_UP.get(part.level)!, row.k, row.topic, id);
            levelMentions++;
          }
        }
      }
    }
    log("INFO", MOD, `讀完：${charts} 盤、${readings} 讀本、粗分觀測 ${toneMentions}、7 級觀測 ${levelMentions}，${Math.round((Date.now() - t0) / 1000)} 秒`);

    // 單值檢查
    const conflicts: string[] = [];
    for (const [name, t] of [["粗分", tone], ["7 級", level]] as const) {
      for (const [key, vals] of t) {
        if (vals.size <= 1) continue;
        const [star, b] = key.split("@") as [StarId, string];
        const lines: string[] = [`${name} ${STARS[star].upstream}@${BRANCHES[+b]!.upstream}：${vals.size} 種值`];
        for (const [v, o] of vals) {
          lines.push(`  ${v} ×${o.n}`);
          for (const s of o.samples) lines.push(`    ${s.k} ${s.topic}：${(r3Text.get(s.lineId) ?? yqText.get(s.lineId))!}`);
        }
        conflicts.push(lines.join("\n"));
      }
    }
    if (conflicts.length > 0) throw new Error(`v4 亮度表有 ${conflicts.length} 格不是單值：\n${conflicts.join("\n")}`);

    const single = (t: Tally, star: StarId, b: number): string | null => {
      const c = t.get(`${star}@${b}`);
      return c ? [...c.keys()][0]! : null;
    };
    const toneTable: Partial<Record<StarId, ToneCell[]>> = {};
    const levelTable: Partial<Record<StarId, LevelCell[]>> = {};
    let diffToneVsEngine = 0, diffLevelVsEngine = 0, levelToneMismatch = 0;
    const notes: string[] = [];
    for (const s of STAR_IDS) {
      const tr = BRANCHES.map((_, b) => single(tone, s, b) as ToneCell);
      const lr = BRANCHES.map((_, b) => single(level, s, b) as LevelCell);
      if (tr.some((v) => v !== null)) toneTable[s] = tr;
      if (lr.some((v) => v !== null)) levelTable[s] = lr;
      BRANCHES.forEach((br, b) => {
        const eng = brightnessOf(s, b);
        const tv = tr[b]!, lv = lr[b]!;
        if (tv !== null && eng && eng.tone !== tv) diffToneVsEngine++;
        if (lv !== null && lv !== "unmarked" && eng && eng.id !== lv) diffLevelVsEngine++;
        if (tv !== null && lv !== null && lv !== "unmarked") {
          const lt = ALL_BRIGHTNESSES.find((x) => x.id === lv)!.tone;
          if (lt !== tv) {
            levelToneMismatch++;
            notes.push(`${STARS[s].upstream}@${br.upstream} 粗分=${tv} 7級=${lv} 引擎=${eng?.id ?? "無"}`);
          }
        }
        if (tv !== null && lv === "unmarked") notes.push(`7 級不標：${STARS[s].upstream}@${br.upstream} 粗分=${tv} 引擎=${eng?.id ?? "無"}`);
      });
    }
    const summary = {
      charts, readings, toneMentions, levelMentions,
      toneCells: tone.size, levelCells: level.size,
      toneStars: Object.keys(toneTable), levelStars: Object.keys(levelTable),
      diffToneVsEngine, diffLevelVsEngine, levelToneMismatch, notes,
    };
    const text = renderV4BrightnessFile({
      dataset: source.dataset, releaseTag: source.releaseTag, license: source.licenseSpdx,
      observed: { charts, readings, toneMentions, levelMentions },
      tone: toneTable, level: levelTable,
    });
    return { text, summary };
  } finally {
    await db.end();
  }
}

async function main(): Promise<void> {
  const check = process.argv.includes("--check");
  const { text, summary } = await derive();
  log("INFO", MOD, `摘要 ${JSON.stringify(summary)}`);
  if (check) {
    if (!existsSync(OUT_FILE)) throw new Error(`--check：找不到既有檔 ${OUT_FILE}`);
    const old = readFileSync(OUT_FILE);
    const now = Buffer.from(text, "utf8");
    if (!old.equals(now)) {
      const a = old.toString("utf8").split("\n"), b = text.split("\n");
      const i = a.findIndex((l, j) => l !== b[j]);
      throw new Error(`--check：重算結果與既有檔不同（${old.length} vs ${now.length} 位元組；第一個不同在第 ${i + 1} 行）\n  既有：${a[i] ?? "(檔尾)"}\n  重算：${b[i] ?? "(檔尾)"}`);
    }
    log("INFO", MOD, `--check 通過：${path.relative(REPO_ROOT, OUT_FILE)} 逐位元組相同（${now.length} 位元組）`);
    return;
  }
  writeFileSync(OUT_FILE, text, "utf8");
  log("INFO", MOD, `已寫入 ${path.relative(REPO_ROOT, OUT_FILE)}（${Buffer.byteLength(text)} 位元組）`);
}

main().catch((e: unknown) => {
  log("ERROR", MOD, describeError(e));
  process.exitCode = 1;
});
