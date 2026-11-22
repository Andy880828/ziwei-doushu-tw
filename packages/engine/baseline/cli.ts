// 引擎差分工具。上游引擎是基準答案，新引擎（候選）在「上游口徑」下必須逐筆相同。
//
//   pnpm baseline build                          用上游產生基準（約一小時，patterns 佔約 31 分鐘；需要上游 clone）
//   pnpm baseline diff --candidate <模組路徑>     全量驗收候選引擎（不需要上游，只讀 golden-manifest.json）
//   pnpm baseline diff --candidate <…> --sample   快速模式（natal 每 97 筆取 1 筆）
//   pnpm baseline diff --candidate <…> --suite calendar,natal@lunar   只驗指定的關卡
//   pnpm baseline self-test                      檢查這個工具自己：上游對上游要全綠、注入的錯誤要紅在對的位置
//
// 關卡（gate）＝項目，或「項目@視角」。視角只比輸出的一部分，讓引擎可以一層一層驗收。
//
// 基準分兩層：golden-manifest.json（每個分片的筆數與摘要，進版控）與
// data/derived/engine-golden/（每筆輸出的雜湊，不進版控，可由 build 重建）。
// 只有 manifest 就能判斷對不對；有雜湊檔才能指出是哪一筆不對；有上游 clone 才能指出是哪個欄位不對。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import { HASH_BYTES, diffPaths, digestOf, sampleOf } from "./canonical.ts";
import { GATE_NAMES, PRIMARY_AS_OF, SUITES, SUITE_NAMES, parseGate, type AsOf, type HoroscopeInput, type LunarInput, type SuiteContext, type SuiteName } from "./suites.ts";
import { FULL_VIEW, type WorkerInit, type WorkerReply, type WorkerTask } from "./protocol.ts";
import { BASELINE_TZ, findLeapMonthRanges, findLunarMonths, identifyUpstream, resolveUpstreamDir, type UpstreamIdentity } from "./upstream.ts";

const HERE = import.meta.dirname;
const MANIFEST_PATH = join(HERE, "golden-manifest.json");
const HASH_DIR = resolve(HERE, "../../../data/derived/engine-golden");
const SELF_CANDIDATE = join(HERE, "candidates/upstream.ts");

interface ShardGolden {
  count: number;
  digest: string;
  sampleCount: number;
  sampleDigest: string;
}
interface GateGolden {
  sampleStride: number;
  total: number;
  /** 上游在這個項目裡丟出例外的筆數（例外也是要比對的輸出） */
  threw: number;
  shards: Record<string, ShardGolden>;
}
interface Manifest {
  schema: 1;
  upstream: UpstreamIdentity;
  timezone: string;
  asOf: AsOf;
  leapMonthRanges: [string, string][];
  /** horoscope 的目標時間取自這張農曆月表（見 SuiteContext.lunarMonths）；舊版 manifest 沒有這個欄位 */
  lunarMonths?: Record<string, string>;
  /** key 是關卡名稱：項目，或「項目@視角」 */
  gates: Record<string, GateGolden>;
}

function readManifest(): Manifest {
  if (!existsSync(MANIFEST_PATH)) throw new Error(`還沒有基準：${MANIFEST_PATH} 不存在。先執行 pnpm baseline build`);
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as Manifest;
}
const gateName = (suite: SuiteName, view: string): string => (view === FULL_VIEW ? suite : `${suite}@${view}`);
const hashFile = (gate: string, shard: string): string => join(HASH_DIR, gate, `${shard}.bin`);
const allViews = (suite: SuiteName): string[] => [FULL_VIEW, ...Object.keys(SUITES[suite].views ?? {})];

// ── worker 池 ──
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type TaskSpec = DistributiveOmit<WorkerTask, "id">;
interface Job {
  task: WorkerTask;
  resolve: (r: WorkerReply) => void;
  reject: (e: Error) => void;
}
class Pool {
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly queue: Job[] = [];
  private readonly running = new Map<number, Job>();
  private nextId = 1;

  constructor(size: number, init: WorkerInit, env: NodeJS.ProcessEnv = process.env) {
    for (let i = 0; i < size; i++) {
      const w = new Worker(new URL("./shard-worker.ts", import.meta.url), { workerData: init, env });
      w.on("message", (reply: WorkerReply) => {
        const job = this.running.get(reply.id);
        this.running.delete(reply.id);
        this.idle.push(w);
        if (reply.kind === "error") job?.reject(new Error(reply.message));
        else job?.resolve(reply);
        this.pump();
      });
      w.on("error", (err) => {
        for (const job of this.running.values()) job.reject(err instanceof Error ? err : new Error(String(err)));
        this.running.clear();
      });
      this.workers.push(w);
      this.idle.push(w);
    }
  }
  run(spec: TaskSpec): Promise<WorkerReply> {
    return new Promise((resolveJob, reject) => {
      this.queue.push({ task: { ...spec, id: this.nextId++ } as WorkerTask, resolve: resolveJob, reject });
      this.pump();
    });
  }
  private pump(): void {
    while (this.idle.length > 0 && this.queue.length > 0) {
      const w = this.idle.pop() as Worker;
      const job = this.queue.shift() as Job;
      this.running.set(job.task.id, job);
      w.postMessage(job.task);
    }
  }
  async close(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.terminate()));
  }
}
const defaultWorkers = (): number => Math.max(1, Math.min(16, availableParallelism() - 4));

// ── build：用上游產生基準 ──
async function build(opts: { workers: number; suites: SuiteName[] }): Promise<void> {
  const dir = resolveUpstreamDir();
  const upstream = identifyUpstream(dir);
  const previous = existsSync(MANIFEST_PATH) ? readManifest() : null;
  const partial = opts.suites.length < SUITE_NAMES.length;
  if (partial && previous && JSON.stringify(previous.upstream) !== JSON.stringify(upstream)) {
    throw new Error("只重建部分項目的前提是既有基準出自同一版上游；現在不是，請不帶 --suite 全量重建");
  }
  console.log(`上游 ${upstream.commit.slice(0, 8)}（lib/ziwei ${upstream.libZiweiTree.slice(0, 8)}），iztro ${upstream.iztro}，lunar-javascript ${upstream.lunarJavascript}，${opts.workers} 個 worker`);
  const leapMonthRanges = await findLeapMonthRanges(dir);
  const lunarMonths = await findLunarMonths(dir);
  const ctx: SuiteContext = { leapMonthRanges, lunarMonths };
  const built: Record<string, GateGolden> = {};

  const pool = new Pool(opts.workers, { mode: "upstream", upstreamDir: dir, ctx });
  const t0 = performance.now();
  try {
    for (const suite of opts.suites) {
      const def = SUITES[suite];
      const shards = def.shards(ctx);
      const views = allViews(suite);
      const entries = new Map<string, GateGolden>(views.map((v) => [v, { sampleStride: def.sampleStride, total: 0, threw: 0, shards: {} }]));
      let done = 0;
      await Promise.all(
        shards.map(async (shard) => {
          const r = await pool.run({ kind: "hash", suite, shard, views, sampleOnly: false });
          if (r.kind !== "hash" || r.missing) throw new Error(`上游沒有回傳 ${suite}/${shard} 的結果`);
          for (const view of views) {
            const got = r.views[view];
            const entry = entries.get(view) as GateGolden;
            if (!got) throw new Error(`worker 沒有回傳視角 ${gateName(suite, view)}`);
            const sample = sampleOf(got.hashes, def.sampleStride);
            entry.shards[shard] = { count: r.count, digest: got.digest, sampleCount: sample.length / HASH_BYTES, sampleDigest: digestOf(sample) };
            entry.total += r.count;
            entry.threw += r.threw;
            const file = hashFile(gateName(suite, view), shard);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, got.hashes);
          }
          process.stdout.write(`\r  ${suite}: ${++done}/${shards.length} 個分片，${(entries.get(FULL_VIEW) as GateGolden).total} 筆，${Math.round((performance.now() - t0) / 1000)} 秒   `);
        }),
      );
      const full = entries.get(FULL_VIEW) as GateGolden;
      console.log(full.threw > 0 ? `← 其中 ${full.threw} 筆上游丟出例外` : "");
      if (full.total === 0) throw new Error(`${suite} 一筆輸入都沒有，基準無效`);
      for (const [view, entry] of entries) {
        // 依分片順序寫出，讓同一版上游重建出來的 manifest 逐位元組相同
        entry.shards = Object.fromEntries(shards.map((s) => [s, entry.shards[s] as ShardGolden]));
        built[gateName(suite, view)] = entry;
      }
    }
  } finally {
    await pool.close();
  }
  const merged = { ...(partial && previous ? previous.gates : {}), ...built };
  const gates = Object.fromEntries(GATE_NAMES.filter((g) => g in merged).map((g) => [g, merged[g] as GateGolden]));
  const manifest: Manifest = { schema: 1, upstream, timezone: BASELINE_TZ, asOf: PRIMARY_AS_OF, leapMonthRanges, lunarMonths, gates };
  writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`基準已寫入 ${MANIFEST_PATH}（${Object.keys(gates).length} 個關卡）`);
}

// ── diff：驗收候選引擎 ──
export interface DiffOptions {
  candidatePath: string;
  gates: string[];
  shardFilter?: Partial<Record<SuiteName, string[]>>;
  sample: boolean;
  workers: number;
  /** 明確同意暫時不比的項目。不在這裡的未實作項目會讓差分失敗。 */
  allowMissing: SuiteName[];
  env?: NodeJS.ProcessEnv;
  quiet?: boolean;
}
export interface Mismatch {
  gate: string;
  shard: string;
  /** 不一致的輸入索引；沒有本機雜湊檔時是 null（只知道這個分片不對） */
  indexes: number[] | null;
  labels: string[];
  countMismatch: string | null;
  explain: string[];
}
export interface DiffResult {
  compared: number;
  shardsCompared: number;
  mismatches: Mismatch[];
  mismatchedInputs: number;
  missing: SuiteName[];
  ok: boolean;
}

export async function runDiff(opts: DiffOptions): Promise<DiffResult> {
  const manifest = readManifest();
  const ctx: SuiteContext = { leapMonthRanges: manifest.leapMonthRanges, lunarMonths: manifest.lunarMonths ?? {} };
  const say = (line: string): void => {
    if (!opts.quiet) console.log(line);
  };
  // 同一個項目的多個視角合成一次計算
  const bySuite = new Map<SuiteName, string[]>();
  for (const gate of opts.gates) {
    const { suite, view } = parseGate(gate);
    bySuite.set(suite, [...(bySuite.get(suite) ?? []), view ?? FULL_VIEW]);
  }
  const pool = new Pool(opts.workers, { mode: "candidate", candidatePath: resolve(opts.candidatePath), ctx }, opts.env);
  const result: DiffResult = { compared: 0, shardsCompared: 0, mismatches: [], mismatchedInputs: 0, missing: [], ok: false };
  try {
    for (const [suite, views] of bySuite) {
      const def = SUITES[suite];
      const goldens = views.map((view) => {
        const g = manifest.gates[gateName(suite, view)];
        if (!g) throw new Error(`基準裡沒有 ${gateName(suite, view)}，請重新執行 pnpm baseline build`);
        return { view, gate: gateName(suite, view), golden: g };
      });
      const shards = opts.shardFilter?.[suite] ?? def.shards(ctx);
      const before = result.mismatches.length;
      let missing = false;
      await Promise.all(
        shards.map(async (shard) => {
          const r = await pool.run({ kind: "hash", suite, shard, views, sampleOnly: opts.sample });
          if (r.kind !== "hash") throw new Error("worker 回覆的種類不對");
          if (r.missing) {
            missing = true;
            return;
          }
          result.compared += r.count;
          result.shardsCompared++;
          for (const { view, gate, golden } of goldens) {
            const g = golden.shards[shard];
            const got = r.views[view];
            if (!g || !got) throw new Error(`基準或 worker 的回覆裡沒有 ${gate}/${shard}`);
            const want = opts.sample ? { count: g.sampleCount, digest: g.sampleDigest } : { count: g.count, digest: g.digest };
            if (r.count === want.count && got.digest === want.digest) continue;
            const m: Mismatch = { gate, shard, indexes: null, labels: [], countMismatch: r.count === want.count ? null : `筆數 ${r.count} ≠ 基準 ${want.count}`, explain: [] };
            if (existsSync(hashFile(gate, shard)) && r.count === want.count) {
              const full = new Uint8Array(readFileSync(hashFile(gate, shard)));
              const gold = opts.sample ? sampleOf(full, def.sampleStride) : full;
              const stride = opts.sample ? def.sampleStride : 1;
              m.indexes = [];
              for (let i = 0; i < r.count; i++) {
                const a = got.hashes.subarray(i * HASH_BYTES, (i + 1) * HASH_BYTES);
                const b = gold.subarray(i * HASH_BYTES, (i + 1) * HASH_BYTES);
                if (Buffer.compare(a, b) !== 0) m.indexes.push(i * stride);
              }
            }
            result.mismatches.push(m);
          }
        }),
      );
      if (missing) {
        result.missing.push(suite);
        say(`  ${suite}: 候選引擎沒有實作 ← 未覆蓋`);
        continue;
      }
      const mode = opts.sample && def.sampleStride > 1 ? `（快速模式，每 ${def.sampleStride} 筆取 1）` : "";
      for (const { gate } of goldens) {
        const bad = result.mismatches.slice(before).filter((m) => m.gate === gate);
        say(`  ${gate}: ${shards.length} 個分片${mode}，${bad.length === 0 ? "全部相同" : `${bad.length} 個分片不一致`}`);
      }
    }
    await explainMismatches(result.mismatches, pool, ctx, say);
  } finally {
    await pool.close();
  }
  result.mismatchedInputs = result.mismatches.reduce((n, m) => n + (m.indexes?.length ?? 0), 0);
  const unexcused = result.missing.filter((s) => !opts.allowMissing.includes(s));
  // 空跑防護：一筆都沒比到不能算通過
  result.ok = result.compared > 0 && result.mismatches.length === 0 && unexcused.length === 0;
  say(
    `差分結果：比對 ${result.compared} 筆輸入、${result.shardsCompared} 個分片；不一致 ${result.mismatches.length} 個（關卡×分片）` +
      `${result.mismatchedInputs > 0 ? `、${result.mismatchedInputs} 筆` : ""}；未覆蓋 ${result.missing.length > 0 ? result.missing.join("、") : "無"} → ${result.ok ? "通過" : "失敗"}`,
  );
  return result;
}

/** 把不一致的地方說清楚：哪幾筆輸入、（上游在的話）哪些欄位。 */
async function explainMismatches(mismatches: Mismatch[], candidatePool: Pool, ctx: SuiteContext, say: (line: string) => void): Promise<void> {
  if (mismatches.length === 0) return;
  const LIMIT = 6;
  let upstreamPool: Pool | null = null;
  try {
    upstreamPool = new Pool(1, { mode: "upstream", upstreamDir: resolveUpstreamDir(), ctx });
  } catch {
    say("  （找不到上游 clone，無法指出是哪個欄位不同）");
  }
  try {
    for (const m of mismatches.slice(0, LIMIT)) {
      const { suite, view } = parseGate(m.gate);
      say(`  ✗ ${m.gate}/${m.shard}${m.countMismatch ? `：${m.countMismatch}` : ""}`);
      if (m.indexes === null) {
        if (!m.countMismatch) say(`    本機沒有 ${hashFile(m.gate, m.shard)}，只知道這個分片不對；執行 pnpm baseline build 後可定位到是哪一筆`);
        continue;
      }
      const wanted = new Set(m.indexes.slice(0, 3));
      const last = Math.max(...wanted);
      let i = 0;
      for (const input of SUITES[suite].inputs(m.shard, ctx)) {
        if (wanted.has(i)) m.labels.push(SUITES[suite].label(input));
        if (++i > last) break;
      }
      say(`    ${m.indexes.length} 筆不一致，前幾筆：${m.labels.join("｜")}`);
      const first = m.indexes[0];
      if (upstreamPool && first !== undefined) {
        const spec = { kind: "explain", suite, shard: m.shard, view: view ?? FULL_VIEW, index: first } as const;
        const [u, c] = await Promise.all([upstreamPool.run(spec), candidatePool.run(spec)]);
        if (u.kind === "explain" && c.kind === "explain" && u.json && c.json) {
          m.explain = diffPaths(JSON.parse(u.json), JSON.parse(c.json));
          for (const line of m.explain) say(`      ${line}`);
        }
      }
    }
    if (mismatches.length > LIMIT) say(`  …另有 ${mismatches.length - LIMIT} 個不一致沒有展開`);
  } finally {
    await upstreamPool?.close();
  }
}

// ── self-test：檢查工具自己 ──
async function selfTest(workers: number): Promise<void> {
  const base: DiffOptions = {
    candidatePath: SELF_CANDIDATE,
    gates: ["calendar", "natal", "as-of", "true-solar", "horoscope", "patterns", "lunar-input"],
    shardFilter: { calendar: ["1900", "2100"], natal: ["1984", "1990"], "as-of": ["2026-02-17"], "true-solar": ["0"], horoscope: ["0"], patterns: ["1990"], "lunar-input": ["2020", "edge"] },
    sample: true,
    workers,
    allowMissing: [],
    quiet: true,
  };
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  const run = (mutant: string, over: Partial<DiffOptions> = {}): Promise<DiffResult> => runDiff({ ...base, ...over, env: { ...process.env, BASELINE_MUTANT: mutant } });
  const only1990: Partial<DiffOptions> = { shardFilter: { natal: ["1990"] } };

  const clean = await run("");
  checks.push({ name: "上游對上游：全部相同", ok: clean.ok && clean.compared > 60_000, detail: `比對 ${clean.compared} 筆、不一致 ${clean.mismatches.length} 個` });

  // 弄壞 1990 年第 3880 筆（97 的倍數，快速模式看得到）：1990-06-11 時支 8 男
  const star = await run("star:1990-6-11-8-male", { gates: ["natal"] });
  const hit = star.mismatches[0];
  checks.push({
    name: "少一顆星：紅在 natal/1990 的第 3880 筆，而且只有那一筆",
    ok: !star.ok && star.mismatches.length === 1 && hit?.shard === "1990" && hit.indexes?.join() === "3880" && hit.labels[0] === "1990-06-11 時支8 male" && hit.explain.some((l) => l.includes(".stars")),
    detail: `位置 ${star.mismatches.map((m) => `${m.gate}/${m.shard}`).join()}；索引 ${hit?.indexes?.join() ?? "無"}；標籤 ${hit?.labels[0] ?? "無"}；欄位 ${hit?.explain[0] ?? "無"}`,
  });

  const clock = await run("clock", { gates: ["natal"], ...only1990 });
  checks.push({ name: "偷讀系統時鐘：被假時鐘抓到", ok: !clock.ok && clock.mismatchedInputs > 50 && (clock.mismatches[0]?.explain.some((l) => l.includes("currentAge")) ?? false), detail: `不一致 ${clock.mismatchedInputs} 筆；欄位 ${clock.mismatches[0]?.explain[0] ?? "無"}` });

  // 只做完曆法層的引擎：natal@lunar 要綠，其餘視角與完整的 natal 要紅
  const partial = await run("lunar-only", { gates: ["natal@lunar", "natal@frame", "natal@majors", "natal"], ...only1990 });
  const redGates = [...new Set(partial.mismatches.map((m) => m.gate))].sort().join();
  checks.push({ name: "分層關卡：只有曆法的引擎過得了 natal@lunar，過不了其他關卡", ok: !partial.ok && redGates === "natal,natal@frame,natal@majors", detail: `紅的關卡 ${redGates || "無"}` });

  // 流年四化少一顆：只紅 horoscope，筆數恰為分片 0 裡流年＝2000 的輸入數，欄位指到 liuNian 的化忌
  const manifest = readManifest();
  const ctx: SuiteContext = { leapMonthRanges: manifest.leapMonthRanges, lunarMonths: manifest.lunarMonths ?? {} };
  let expected2000 = 0;
  for (const input of SUITES.horoscope.inputs("0", ctx)) if ((input as HoroscopeInput).target.year === 2000) expected2000++;
  const ji = await run("liunian-ji:2000", { gates: ["horoscope"] });
  checks.push({
    name: "流年四化少一顆：只紅 horoscope/0 裡流年 2000 的那些筆，欄位是 liuNian.transforms.忌",
    ok: !ji.ok && expected2000 > 0 && ji.mismatches.length === 1 && ji.mismatches[0]?.gate === "horoscope" && ji.mismatchedInputs === expected2000 && (ji.mismatches[0]?.explain.length === 1 && ji.mismatches[0].explain[0]!.startsWith("$.liuNian.transforms.忌")),
    detail: `不一致 ${ji.mismatchedInputs} 筆（預期 ${expected2000}）；欄位 ${ji.mismatches[0]?.explain.join("；") ?? "無"}`,
  });

  // 某個主格局永遠不命中：只紅 patterns 與 patterns@main，四張格表的視角與 lunar-input 不受影響，欄位指到 main
  const patternGates = ["patterns", ...Object.keys(SUITES.patterns.views ?? {}).map((v) => `patterns@${v}`), "lunar-input"];
  const never = await run("pattern-never:紫微入命", { gates: patternGates });
  const neverRed = [...new Set(never.mismatches.map((m) => m.gate))].sort().join();
  const neverFull = never.mismatches.find((m) => m.gate === "patterns");
  checks.push({
    name: "某格局永遠不命中：只紅 patterns 與 patterns@main，欄位是 main",
    ok: !never.ok && neverRed === "patterns,patterns@main" && never.mismatchedInputs > 0 && (neverFull?.explain.some((l) => l.startsWith("$.main")) ?? false),
    detail: `紅的關卡 ${neverRed || "無"}；不一致 ${never.mismatchedInputs} 筆；欄位 ${neverFull?.explain[0] ?? "無"}`,
  });

  // 2023 年的閏二月判成不存在：只紅 lunar-input，筆數恰為兩個分片裡年份 2023 的輸入數，第一筆只差 leapMonth
  let expected2023 = 0;
  for (const shard of ["2020", "edge"]) for (const input of SUITES["lunar-input"].inputs(shard, ctx)) if ((input as LunarInput).year === 2023) expected2023++;
  const leap = await run("leap-missing:2023", { gates: patternGates });
  const leapRed = [...new Set(leap.mismatches.map((m) => m.gate))].sort().join();
  checks.push({
    name: "閏月判成不存在：只紅 lunar-input 裡年份 2023 的那些筆，第一筆的欄位是 leapMonth",
    ok: !leap.ok && leapRed === "lunar-input" && expected2023 > 0 && leap.mismatchedInputs === expected2023 && (leap.mismatches[0]?.explain[0]?.startsWith("$.leapMonth") ?? false),
    detail: `紅的關卡 ${leapRed || "無"}；不一致 ${leap.mismatchedInputs} 筆（預期 ${expected2023}）；欄位 ${leap.mismatches[0]?.explain.join("；") ?? "無"}`,
  });

  const missing = await run("missing");
  checks.push({ name: "少實作一個項目：差分失敗並列為未覆蓋", ok: !missing.ok && missing.missing.join() === "true-solar" && missing.mismatches.length === 0, detail: `未覆蓋 ${missing.missing.join() || "無"}` });

  const excused = await run("missing", { allowMissing: ["true-solar"] });
  checks.push({ name: "明確同意暫不比的項目：通過，但仍列在未覆蓋", ok: excused.ok && excused.missing.join() === "true-solar", detail: `未覆蓋 ${excused.missing.join() || "無"}` });

  for (const c of checks) console.log(`[${c.ok ? "PASS" : "FAIL"}] ${c.name}\n       ${c.detail}`);
  const failed = checks.filter((c) => !c.ok).length;
  console.log(`self-test：${checks.length - failed} 通過、${failed} 失敗`);
  if (failed > 0) process.exitCode = 1;
}

// ── inventory：上游輸出裡實際出現過哪些值 ──
// packages/domain 的列舉以這份清單為準，不憑記憶列星名。清單進版控，上游更新後重跑即可看出差異。
async function inventory(stride: number): Promise<void> {
  const { loadUpstreamAsCandidate } = await import("./upstream.ts");
  const dir = resolveUpstreamDir();
  const up = await loadUpstreamAsCandidate(dir);
  const ctx: SuiteContext = { leapMonthRanges: [], lunarMonths: {} };
  const sets: Record<string, Set<string>> = {};
  const add = (key: string, value: unknown): void => {
    if (value !== undefined && value !== null) (sets[key] ??= new Set()).add(String(value));
  };
  type Star = { name?: string; type?: string; siHua?: string; brightness?: string; brightnessRaw?: string };
  type Chart = { wuxingJuName?: string; mingZhu?: string; shenZhu?: string; yinYangGender?: string; palaces?: { name?: string; stars?: Star[] }[] };
  let charts = 0;
  let maxStars = 0;
  let index = 0;
  for (const shard of SUITES.natal.shards(ctx)) {
    for (const input of SUITES.natal.inputs(shard, ctx)) {
      if (index++ % stride !== 0) continue;
      const chart = up.natal(input as never, PRIMARY_AS_OF) as Chart;
      charts++;
      add("五行局", chart.wuxingJuName);
      add("命主", chart.mingZhu);
      add("身主", chart.shenZhu);
      add("陰陽男女", chart.yinYangGender);
      for (const p of chart.palaces ?? []) {
        add("宮名", p.name);
        maxStars = Math.max(maxStars, p.stars?.length ?? 0);
        for (const s of p.stars ?? []) {
          add(`星曜:${s.type}`, s.name);
          add("四化", s.siHua);
          add("亮度（粗分）", s.brightness);
          add("亮度（原始）", s.brightnessRaw);
          if (s.brightnessRaw !== undefined) add("有亮度的星", s.name);
        }
      }
    }
  }
  if (charts < 1000) throw new Error(`只取樣到 ${charts} 張盤，不足以當清單`);
  const out = {
    upstream: identifyUpstream(dir),
    sampledCharts: charts,
    stride,
    maxStarsInOnePalace: maxStars,
    values: Object.fromEntries(Object.keys(sets).sort().map((k) => [k, [...(sets[k] as Set<string>)].sort()])),
  };
  const file = join(HERE, "upstream-inventory.json");
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`取樣 ${charts} 張盤；${Object.entries(out.values).map(([k, v]) => `${k} ${v.length} 種`).join("、")}\n已寫入 ${file}`);
}

// ── 進入點 ──
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { candidate: { type: "string" }, suite: { type: "string" }, shard: { type: "string" }, sample: { type: "boolean", default: false }, workers: { type: "string" }, "allow-missing": { type: "string" } },
});
const list = (raw: string | undefined): string[] => (raw ? raw.split(",").map((s) => s.trim()).filter((s) => s.length > 0) : []);
const asSuites = (names: string[], flag: string): SuiteName[] => {
  const unknown = names.filter((n) => !(SUITE_NAMES as readonly string[]).includes(n));
  if (unknown.length > 0) throw new Error(`${flag} 只接受項目名稱（${SUITE_NAMES.join("、")}），不認得：${unknown.join("、")}`);
  return names as SuiteName[];
};
const workers = values.workers ? Number(values.workers) : defaultWorkers();
const command = positionals[0];
if (command === "build") {
  const suites = list(values.suite);
  await build({ workers, suites: suites.length > 0 ? asSuites(suites, "build 的 --suite") : [...SUITE_NAMES] });
} else if (command === "diff") {
  if (!values.candidate) throw new Error("diff 需要 --candidate <候選引擎的模組路徑>");
  const gates = list(values.suite);
  const chosen = gates.length > 0 ? gates : [...SUITE_NAMES];
  const suitesChosen = [...new Set(chosen.map((g) => parseGate(g).suite))];
  if (values.shard && suitesChosen.length !== 1) throw new Error("--shard 只能在所有關卡屬於同一個項目時使用");
  const result = await runDiff({
    candidatePath: values.candidate,
    gates: chosen,
    ...(values.shard ? { shardFilter: { [suitesChosen[0] as SuiteName]: list(values.shard) } } : {}),
    sample: values.sample,
    workers,
    allowMissing: asSuites(list(values["allow-missing"]), "--allow-missing"),
  });
  if (!result.ok) process.exitCode = 1;
} else if (command === "self-test") {
  await selfTest(Math.min(workers, 6));
} else if (command === "inventory") {
  await inventory(211);
} else {
  console.log(`用法：pnpm baseline <build|diff|self-test|inventory> [--candidate 路徑] [--suite 關卡,…] [--shard x,y] [--sample] [--workers N] [--allow-missing 項目,…]\n關卡：${GATE_NAMES.join("、")}`);
  process.exitCode = 1;
}
