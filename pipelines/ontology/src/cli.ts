// v4 入庫管線 CLI。
//   pnpm --filter @ziwei/ontology-pipeline v4 load   [--years 1950-2026] [--shapes raw,norm] [--workers 10] [--suffix _probe] [--manifest 檔案]
//   pnpm --filter @ziwei/ontology-pipeline v4 verify [--years …] [--workers 8] [--suffix …] [--verbatim-every 100]
//   pnpm --filter @ziwei/ontology-pipeline v4 status [--suffix …]
//   pnpm --filter @ziwei/ontology-pipeline v4 units-build  [--workers 8] [--suffix …]   建 schema kg 的單元表（P2-3c）
//   pnpm --filter @ziwei/ontology-pipeline v4 units-verify [--suffix …]                 驗證 kg 的單元表
//   pnpm --filter @ziwei/ontology-pipeline v4 induce [--workers 16] [--suffix …]        全量歸納內容單元的出現條件，重建 kg.rules（P2-3d1）
//   pnpm --filter @ziwei/ontology-pipeline v4 induce-verify [--workers 16] [--suffix …] 逐盤重算 kg.rules 的誤判與漏判
//   pnpm --filter @ziwei/ontology-pipeline v4 render-induce [--workers 16]              建渲染產生器（出現條件＋槽位算法），重建 kg.render_generators（P2-3d2b）
//   pnpm --filter @ziwei/ontology-pipeline v4 render-verify [--workers 16] [--out f]    全量用正式渲染器逐字比對渲染行
//   pnpm --filter @ziwei/ontology-pipeline v4 select-induce|select-verify [--probe-cap sid:主題:K] [--probe-swap sid:主題:i:j]  選句規則（清單上限與次序；render-induce 之後跑）
//   pnpm --filter @ziwei/ontology-pipeline v4 kg-compile [--workers 16] [--out 檔案]   編譯圖譜檔 data/derived/knowledge/knowledge-graph.bin（P2-3e）
//   pnpm --filter @ziwei/ontology-pipeline v4 kg-check [--years 1990] [--graph 檔案] [--bench 10000] [--out f] [--probe-rule 單元:主題]  抽樣年份端到端比對與查詢速度
// --manifest 讓探針可以拿一份改過預期值的 MANIFEST 證明斷言會擋；正式入庫用預設的 data/raw/v4/MANIFEST.json。
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { connect, schemasFor } from "./db.ts";
import { DEFAULT_RAW_DIR, loadManifest, REPO_ROOT, type Manifest } from "./manifest.ts";
import { runLoad, reportSizes } from "./load.ts";
import { runVerify } from "./verify.ts";
import { SHAPES, type Shape } from "./schema.ts";
import { describeError, log } from "./log.ts";
import { runUnitsBuild } from "./units/build.ts";
import { runUnitsVerify } from "./units/verify.ts";
import { runInduce } from "./induce/run.ts";
import { runInduceVerify } from "./induce/verify.ts";
import { runRenderInduce } from "./induce/render-run.ts";
import { runRenderVerify } from "./induce/render-verify.ts";
import { runSelectInduce, runSelectVerify } from "./induce/select-run.ts";
import { runKgCompile } from "./compile/kg-compile.ts";
import { runKgCheck } from "./compile/kg-check.ts";

interface Args {
  cmd: string;
  flags: Map<string, string>;
}

function parseArgs(argv: string[]): Args {
  const [cmd = "", ...rest] = argv;
  const flags = new Map<string, string>();
  const known = new Set(["years", "shapes", "workers", "suffix", "manifest", "raw-dir", "verbatim-every", "out", "probe-cap", "probe-swap", "graph", "bench", "probe-rule"]);
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith("--")) throw new Error(`無法解析的參數：${a}`);
    const key = a.slice(2);
    if (!known.has(key)) throw new Error(`未知的參數：${a}`);
    const v = rest[++i];
    if (v === undefined) throw new Error(`${a} 缺少值`);
    flags.set(key, v);
  }
  return { cmd, flags };
}

export function parseYears(spec: string | undefined, m: Manifest): number[] {
  const all = m.files.map((f) => f.year);
  if (spec === undefined) return all;
  const out = new Set<number>();
  for (const part of spec.split(",")) {
    const r = /^(\d{4})(?:-(\d{4}))?$/.exec(part.trim());
    if (!r) throw new Error(`--years 格式錯誤：${part}`);
    const a = Number(r[1]);
    const b = Number(r[2] ?? r[1]);
    for (let y = a; y <= b; y++) {
      if (!all.includes(y)) throw new Error(`MANIFEST 沒有 ${y} 年`);
      out.add(y);
    }
  }
  return [...out].sort((x, y) => x - y);
}

function parseShapes(spec: string | undefined): Shape[] {
  if (spec === undefined) return [...SHAPES];
  const out = spec.split(",").map((x) => x.trim());
  for (const x of out) if (!SHAPES.includes(x as Shape)) throw new Error(`--shapes 只能是 raw、norm：${x}`);
  return out as Shape[];
}

function intFlag(v: string | undefined, dflt: number, name: string): number {
  if (v === undefined) return dflt;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} 要是正整數：${v}`);
  return n;
}

const CENSUS_JSON = path.join(REPO_ROOT, "data", "derived", "census", "census.json");

async function main(): Promise<number> {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  const rawDir = flags.get("raw-dir") ?? DEFAULT_RAW_DIR;
  const manifest = loadManifest(flags.get("manifest") ?? path.join(rawDir, "MANIFEST.json"));
  const schemas = schemasFor(flags.get("suffix") ?? "");
  const years = parseYears(flags.get("years"), manifest);
  const cpus = os.availableParallelism();
  switch (cmd) {
    case "load":
      return runLoad({
        schemas, manifest, rawDir, years,
        shapes: parseShapes(flags.get("shapes")),
        workers: intFlag(flags.get("workers"), Math.max(1, Math.floor(cpus / 2)), "workers"),
      });
    case "verify": {
      const all = years.length === manifest.files.length;
      let census: { line_unique: number; line_total: number } | null = null;
      if (all) {
        if (!existsSync(CENSUS_JSON)) throw new Error(`驗全部年份需要普查結果 ${CENSUS_JSON}`);
        census = JSON.parse(readFileSync(CENSUS_JSON, "utf-8")) as { line_unique: number; line_total: number };
      }
      return runVerify({
        schemas, manifest, years, census,
        workers: intFlag(flags.get("workers"), Math.max(1, Math.floor(cpus / 2)), "workers"),
        verbatimEvery: intFlag(flags.get("verbatim-every"), 100, "verbatim-every"),
      });
    }
    case "status": {
      const c = await connect("ontology-status");
      try {
        for (const schema of [schemas.raw, schemas.norm]) {
          const r = await c.query(`SELECT count(*)::int AS years, coalesce(sum(charts), 0)::int AS charts, coalesce(sum(readings), 0)::int AS readings, coalesce(sum(raw_bytes), 0)::text AS raw_bytes, coalesce(sum(t_utf16_mismatch), 0)::int AS t_mismatch FROM ${schema}.load_status`)
            .catch(() => null);
          log("INFO", "status", `${schema}: ${r ? JSON.stringify(r.rows[0]) : "尚未建立"}`);
        }
        await reportSizes(c, schemas, SHAPES);
      } finally {
        await c.end();
      }
      return 0;
    }
    case "units-build":
      if (flags.has("years")) throw new Error("units-build 一律掃全部年份（依附關係要看全量），不接受 --years");
      return runUnitsBuild({ norm: schemas.norm, years, workers: intFlag(flags.get("workers"), Math.max(1, Math.floor(cpus / 2)), "workers") });
    case "units-verify":
      return runUnitsVerify({ norm: schemas.norm });
    case "induce":
      if (flags.has("years")) throw new Error("induce 一律用全部年份（規則要在全量上精確），不接受 --years");
      return runInduce({ norm: schemas.norm, workers: intFlag(flags.get("workers"), Math.max(1, cpus - 2), "workers") });
    case "induce-verify":
      if (flags.has("years")) throw new Error("induce-verify 一律驗全部年份，不接受 --years");
      return runInduceVerify({ norm: schemas.norm, workers: intFlag(flags.get("workers"), Math.max(1, cpus - 2), "workers") });
    case "render-induce":
      return runRenderInduce({ norm: schemas.norm, workers: intFlag(flags.get("workers"), Math.max(1, cpus - 2), "workers") });
    case "render-verify":
      return runRenderVerify({ norm: schemas.norm, workers: intFlag(flags.get("workers"), Math.max(1, cpus - 2), "workers"), out: flags.get("out") });
    case "select-induce":
      return runSelectInduce({ norm: schemas.norm, workers: intFlag(flags.get("workers"), Math.max(1, cpus - 2), "workers") });
    case "select-verify":
      return runSelectVerify({ norm: schemas.norm, probeCap: flags.get("probe-cap"), probeSwap: flags.get("probe-swap") });
    case "kg-compile":
      if (flags.has("years")) throw new Error("kg-compile 一律用全部年份求版面，不接受 --years");
      return runKgCompile({ norm: schemas.norm, workers: intFlag(flags.get("workers"), Math.max(1, cpus - 2), "workers"), out: flags.get("out") });
    case "kg-check":
      return runKgCheck({
        norm: schemas.norm, years: flags.has("years") ? years : [1990], graph: flags.get("graph"), probeRule: flags.get("probe-rule"), out: flags.get("out"),
        bench: flags.get("bench") === "0" ? 0 : intFlag(flags.get("bench"), 10000, "bench"),
      });
    default:
      throw new Error(`未知的子命令：${cmd}（load、verify、status、units-build、units-verify、induce、induce-verify、render-induce、render-verify、select-induce、select-verify、kg-compile、kg-check）`);
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    log("ERROR", "cli", describeError(e));
    process.exit(1);
  },
);
