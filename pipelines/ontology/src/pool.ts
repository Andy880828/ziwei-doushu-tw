// 以年份為單位的 worker thread pool。任何一年失敗不會中止其他年份；呼叫端可以要求停止派新工作。
import { Worker } from "node:worker_threads";

export interface PoolOutcome<T, R> {
  done: { task: T; result: R }[];
  failed: { task: T; error: string }[];
  /** 因 stop() 而沒有派出或被中止的工作。 */
  skipped: T[];
}

export interface PoolHooks<T, R> {
  onResult?: (task: T, result: R) => "continue" | "stop";
  onError?: (task: T, error: string) => void;
}

const WORKER_URL = new URL("./worker.ts", import.meta.url);

export async function runPool<T, R>(
  kind: "load" | "verify", tasks: readonly T[], size: number, workerData: unknown, hooks: PoolHooks<T, R>,
): Promise<PoolOutcome<T, R>> {
  const out: PoolOutcome<T, R> = { done: [], failed: [], skipped: [] };
  const queue = [...tasks];
  let stopped = false;
  const workers: Worker[] = [];
  const active = new Map<Worker, T>();

  await new Promise<void>((resolve) => {
    let running = 0;
    const finishIfIdle = (): void => {
      if (running === 0 && (queue.length === 0 || stopped)) {
        out.skipped.push(...queue.splice(0));
        resolve();
      }
    };
    const dispatch = (w: Worker): void => {
      const task = stopped ? undefined : queue.shift();
      if (task === undefined) {
        w.postMessage("exit");
        finishIfIdle();
        return;
      }
      running++;
      active.set(w, task);
      w.postMessage({ kind, task });
    };
    const n = Math.max(1, Math.min(size, tasks.length));
    if (tasks.length === 0) resolve();
    for (let i = 0; i < n; i++) {
      const w = new Worker(WORKER_URL, { workerData });
      workers.push(w);
      w.on("message", (msg: { ok: true; result: R } | { ok: false; error: string }) => {
        const task = active.get(w)!;
        active.delete(w);
        running--;
        if (msg.ok) {
          out.done.push({ task, result: msg.result });
          if (hooks.onResult?.(task, msg.result) === "stop") stopped = true;
        } else {
          out.failed.push({ task, error: msg.error });
          hooks.onError?.(task, msg.error);
        }
        if (stopped) {
          // 停止：其他執行中的 worker 直接終止，它們的 transaction 會因斷線而 rollback
          for (const [other, t] of active) {
            out.skipped.push(t);
            void other.terminate();
          }
          running -= active.size;
          active.clear();
          w.postMessage("exit");
          finishIfIdle();
          return;
        }
        dispatch(w);
      });
      w.on("error", (e: Error) => {
        const task = active.get(w);
        if (task !== undefined) {
          active.delete(w);
          running--;
          out.failed.push({ task, error: e.stack ?? String(e) });
          hooks.onError?.(task, e.stack ?? String(e));
        }
        finishIfIdle();
      });
      dispatch(w);
    }
  });
  await Promise.all(workers.map((w) => w.terminate()));
  return out;
}
