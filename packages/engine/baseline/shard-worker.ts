// worker：對一個分片逐筆計算輸出的雜湊。上游（產生基準）與候選引擎（驗收）走同一段程式。
// 一筆輸入只算一次，再對每個要求的視角各取一個雜湊（視角 "" 代表完整輸出）。
import { parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import { HASH_BYTES, canonicalJson, digestOf, hashOf } from "./canonical.ts";
import { FULL_VIEW, type WorkerInit, type WorkerReply, type WorkerTask } from "./protocol.ts";
import { PRIMARY_AS_OF, SUITES, applyView, type BaselineCandidate, type SuiteName } from "./suites.ts";
import { freezeClock, loadUpstreamAsCandidate } from "./upstream.ts";

const init = workerData as WorkerInit;
const port = parentPort;
if (!port) throw new Error("shard-worker 只能當 worker 執行");

async function loadImpl(): Promise<BaselineCandidate> {
  if (init.mode === "upstream") return loadUpstreamAsCandidate(init.upstreamDir as string);
  // 候選引擎必須是純函式。這裡故意給它一個錯的時鐘與錯的時區：
  // 只要它偷讀系統時間或本機時區，算出來就會跟基準不同，差分會紅。
  process.env.TZ = "America/New_York";
  freezeClock(Date.UTC(1999, 0, 1));
  const mod = (await import(pathToFileURL(init.candidatePath as string).href)) as { default?: BaselineCandidate; candidate?: BaselineCandidate };
  const impl = mod.default ?? mod.candidate;
  if (!impl) throw new Error(`候選模組沒有 default 或 candidate 匯出：${init.candidatePath}`);
  return impl;
}
const implPromise = loadImpl();

function evaluate(impl: BaselineCandidate, suite: SuiteName, input: unknown): { value: unknown; threw: boolean } {
  const fn = impl[suite] as ((input: never, asOf: typeof PRIMARY_AS_OF) => unknown) | undefined;
  if (!fn) throw new Error(`候選引擎沒有實作 ${suite}`);
  try {
    return { value: fn(input as never, PRIMARY_AS_OF), threw: false };
  } catch (err) {
    // 丟出例外也是一種輸出：兩邊要在同樣的輸入上丟同一類例外
    return { value: { threw: err instanceof Error ? err.name : typeof err }, threw: true };
  }
}
const viewOf = (suite: SuiteName, view: string, value: unknown): unknown => applyView(suite, view === FULL_VIEW ? null : view, value);

port.on("message", (task: WorkerTask) => {
  void (async (): Promise<void> => {
    try {
      const impl = await implPromise;
      const def = SUITES[task.suite];
      if (!impl[task.suite]) {
        port.postMessage(task.kind === "hash" ? ({ id: task.id, kind: "hash", missing: true } satisfies WorkerReply) : ({ id: task.id, kind: "explain", json: null } satisfies WorkerReply));
        return;
      }
      if (task.kind === "explain") {
        let i = 0;
        for (const input of def.inputs(task.shard, init.ctx)) {
          if (i++ === task.index) {
            port.postMessage({ id: task.id, kind: "explain", json: canonicalJson(viewOf(task.suite, task.view, evaluate(impl, task.suite, input).value)) } satisfies WorkerReply);
            return;
          }
        }
        port.postMessage({ id: task.id, kind: "explain", json: null } satisfies WorkerReply);
        return;
      }
      const stride = task.sampleOnly ? def.sampleStride : 1;
      const chunks = new Map<string, Buffer[]>(task.views.map((v) => [v, []]));
      let index = 0;
      let count = 0;
      let threw = 0;
      for (const input of def.inputs(task.shard, init.ctx)) {
        if (index++ % stride !== 0) continue;
        const r = evaluate(impl, task.suite, input);
        if (r.threw) threw++;
        count++;
        for (const [view, list] of chunks) list.push(hashOf(viewOf(task.suite, view, r.value)));
      }
      const views: Record<string, { digest: string; hashes: Uint8Array }> = {};
      const transfer: ArrayBuffer[] = [];
      for (const [view, list] of chunks) {
        const hashes = new Uint8Array(Buffer.concat(list));
        if (hashes.length !== count * HASH_BYTES) throw new Error("雜湊長度與筆數不符");
        views[view] = { digest: digestOf(hashes), hashes };
        transfer.push(hashes.buffer as ArrayBuffer);
      }
      port.postMessage({ id: task.id, kind: "hash", missing: false, count, threw, views } satisfies WorkerReply, transfer);
    } catch (err) {
      port.postMessage({ id: task.id, kind: "error", message: err instanceof Error ? (err.stack ?? err.message) : String(err) } satisfies WorkerReply);
    }
  })();
});
