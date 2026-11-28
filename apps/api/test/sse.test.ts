// SSE heartbeat（http/sse.ts）：註解行真的按間隔送出、回應結束後停、官方用戶端的解析器會忽略它；
// 以及「開 SSE 串流」在 src 裡只有 openSse 一個決定點（新的串流端點不可以繞過它、漏掉 heartbeat）。
import { readdirSync, readFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { join, relative } from "node:path";
import { parseSSEStream } from "@ag-ui/client";
import type { Response } from "express";
import { Observable, lastValueFrom, toArray } from "rxjs";
import { afterEach, describe, expect, it } from "vitest";
import { openSse, SSE_HEARTBEAT_LINE } from "../src/http/sse.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

/** 起一個只用 openSse 的伺服器：送一個事件、靜默 waitMs、再送一個事件後結束；回傳用戶端收到的原始位元組 */
async function rawStream(heartbeatMs: number, waitMs: number): Promise<string> {
  server = createServer(async (_req, res) => {
    openSse(res as unknown as Response, heartbeatMs);
    res.write(`data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "t", runId: "r" })}\n\n`);
    await sleep(waitMs);
    res.write(`data: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "t", runId: "r" })}\n\n`);
    res.end();
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port, path: "/", method: "GET" }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c: string) => (body += c));
      res.on("end", () => resolve(body));
    })
      .on("error", reject)
      .end();
  });
}

const count = (s: string, sub: string) => s.split(sub).length - 1;

describe("openSse 的 heartbeat", () => {
  it("靜默期間按間隔送註解行，事件照原樣送達", async () => {
    const body = await rawStream(20, 130);
    expect(count(body, SSE_HEARTBEAT_LINE)).toBeGreaterThanOrEqual(3);
    expect(body.startsWith("data: ")).toBe(true);
    expect(body.endsWith(`"type":"RUN_FINISHED","threadId":"t","runId":"r"}\n\n`)).toBe(true);
  });

  it("回應結束後不再寫（沒有 write after end）", async () => {
    const body = await rawStream(10, 30);
    // 伺服器端 end 之後 interval 若還在跑，會丟 ERR_STREAM_WRITE_AFTER_END；這裡等過好幾個間隔都沒有發生
    await sleep(60);
    expect(body).toContain("RUN_FINISHED");
  });

  it("@ag-ui/client 的 parseSSEStream 忽略註解行，只解出兩個事件", async () => {
    const body = await rawStream(15, 80);
    expect(count(body, SSE_HEARTBEAT_LINE)).toBeGreaterThan(0);
    const bytes = new TextEncoder().encode(body);
    // 切成小塊送，模擬註解行與事件被網路切在任意位置。
    // parseSSEStream 一呼叫就訂閱來源、再經 Subject 往外送：來源要在下一輪事件迴圈才開始送，否則在我們訂閱輸出之前就送完了。
    // HttpEventType 只存在於型別宣告（執行期沒有匯出），用它的值 "data"。
    const source$ = new Observable<Parameters<typeof parseSSEStream>[0] extends Observable<infer E> ? E : never>((sub) => {
      setTimeout(() => {
        for (let i = 0; i < bytes.length; i += 7) sub.next({ type: "data" as never, data: bytes.slice(i, i + 7) });
        sub.complete();
      }, 0);
    });
    const events = await lastValueFrom(parseSSEStream(source$).pipe(toArray()));
    expect(events.map((e: { type: string }) => e.type)).toEqual(["RUN_STARTED", "RUN_FINISHED"]);
  });
});

describe("開 SSE 串流只有 openSse 一個決定點", () => {
  const SRC = join(import.meta.dirname, "..", "src");
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : d.name.endsWith(".ts") ? [join(dir, d.name)] : []));

  it("src 裡寫 text/event-stream 的只有 http/sse.ts；兩個串流端點都呼叫 openSse", () => {
    const all = files(SRC);
    expect(all.length).toBeGreaterThan(20); // 空跑防護：真的掃到了 src
    const writers = all.filter((f) => readFileSync(f, "utf8").includes("text/event-stream")).map((f) => relative(SRC, f).replaceAll("\\", "/"));
    expect(writers).toEqual(["http/sse.ts"]);
    for (const f of ["agent/agent.controller.ts", "overview/overview.controller.ts"]) {
      expect(readFileSync(join(SRC, f), "utf8"), f).toMatch(/\bopenSse\(res\)/);
    }
  });
});
