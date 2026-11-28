// SSE 串流的開頭與 heartbeat：/agent/run 與 /charts/:id/overview/run 共用的單一決定點。
//
// 為什麼要 heartbeat：正式機經 Cloudflare Tunnel 對外，Cloudflare 對 100 秒內沒有任何位元組的回應會切斷（524）。
// 2026-11-28 本機實測（P8 W0-4 工作包 B）：一輪含 3 次工具呼叫的對話最長靜默 2.6 秒（在工具結果之後，閘道整段緩衝那一段），
// 七段總覽 4.3 秒（第一段完成之前），離 100 秒很遠；但上游過載時 LiteLLM 的重試與退避、或模型思考較久，都會把靜默拉長，
// 而且被切斷時使用者看到的是回答寫到一半就停。heartbeat 的成本只有每 15 秒幾個位元組，所以固定送。
//
// 送的是 SSE 註解行（以冒號開頭）：規格上用戶端必須忽略它；@ag-ui/client 的 parseSSEStream 只取 data: 行，
// 沒有 data: 的事件直接略過（apps/api/test/sse.test.ts 用官方解析器守住）。它不是 AG-UI 事件，不影響事件順序的檢查。
import type { Response } from "express";

/** heartbeat 間隔：遠小於 Cloudflare 的 100 秒，留得下網路抖動與事件迴圈延遲 */
export const SSE_HEARTBEAT_MS = 15_000;

/** 註解行的內容：只有冒號與一個字，不帶任何資料 */
export const SSE_HEARTBEAT_LINE = ": keepalive\n\n";

/**
 * 送出 SSE 的回應標頭並開始 heartbeat。回應結束（end）或前端斷線（close）時 heartbeat 自己停，呼叫端不用收。
 * 呼叫端照舊用 res.write(`data: …\n\n`) 送事件。
 */
export function openSse(res: Response, heartbeatMs: number = SSE_HEARTBEAT_MS): void {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", Connection: "keep-alive" });
  res.flushHeaders();
  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    res.write(SSE_HEARTBEAT_LINE);
  }, heartbeatMs);
  // 不讓 heartbeat 擋住程序結束（關機時由 enableShutdownHooks 收掉連線）
  timer.unref();
  const stop = (): void => clearInterval(timer);
  res.once("finish", stop);
  res.once("close", stop);
}
