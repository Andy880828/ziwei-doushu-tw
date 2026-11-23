// worker_threads 入口：依訊息類型執行一年的入庫或驗證，結果回傳給主執行緒。
import { parentPort, workerData } from "node:worker_threads";
import { loadYear, type YearTask } from "./load-year.ts";
import { verifyYear, type VerifyShared, type VerifyYearTask } from "./verify-year.ts";
import { describeError } from "./log.ts";

type Job = { kind: "load"; task: YearTask } | { kind: "verify"; task: VerifyYearTask };

const port = parentPort;
if (!port) throw new Error("worker.ts 只能在 worker thread 裡執行");
const shared = workerData as VerifyShared | null;

port.on("message", (job: Job | "exit") => {
  if (job === "exit") {
    port.close();
    return;
  }
  const run = job.kind === "load" ? loadYear(job.task) : verifyYear(job.task, shared!);
  run.then(
    (result) => port.postMessage({ ok: true, result }),
    (e: unknown) => port.postMessage({ ok: false, error: describeError(e) }),
  );
});
