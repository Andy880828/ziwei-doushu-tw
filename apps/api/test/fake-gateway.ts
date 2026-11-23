// 測試用的替身 LiteLLM 閘道：真的 HTTP 伺服器（127.0.0.1、隨機埠），API 子程序用 LLM_GATEWAY_URL 指過來。
// 每個 POST /v1/messages 依序取一個「劇本」，以 Anthropic Messages API 的 SSE 格式回應（格式照 packages/agent 錄下的真實回應）。
// 記下每次請求的 body 與連線何時被關掉，讓測試可以斷言：送了幾次 LLM 請求、送了什麼、取消有沒有傳到閘道。
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export const FAKE_MODEL = "fake-model";
/** 單價：每百萬 token 輸入 2、輸出 10 美元（數字只是測試用） */
export const FAKE_PRICE_TABLE = JSON.stringify({ [FAKE_MODEL]: { inputPerMTok: "2", outputPerMTok: "10", cacheReadPerMTok: "0.1", cacheWrite5mPerMTok: "2.5", cacheWrite1hPerMTok: "4" } });

export type Block = { type: "text"; text: string } | { type: "tool_use"; name: string; input: unknown };

export interface Script {
  blocks: Block[];
  stopReason?: "end_turn" | "tool_use" | "max_tokens";
  /** 送完前 n 個區塊的前半段就停住、不結束，等 API 那一端斷線（模擬長回應被取消） */
  hangAfterText?: boolean;
  usage?: { input: number; output: number };
  /** 不帶 x-litellm-call-id（模擬閘道沒給 call id） */
  noCallId?: boolean;
}

export interface RecordedRequest {
  body: { model: string; system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string }[]; [k: string]: unknown };
  callId: string | null;
  /** 這個請求的連線在回應寫完之前就被對方關掉 */
  closedEarly: boolean;
  closed: Promise<void>;
}

export interface FakeGateway {
  url: string;
  requests: RecordedRequest[];
  /** 排入接下來要回應的劇本 */
  enqueue: (...s: Script[]) => void;
  pending: () => number;
  close: () => Promise<void>;
}

const sse = (res: ServerResponse, type: string, data: unknown): void => {
  res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...(data as object) })}\n\n`);
};

function play(res: ServerResponse, s: Script, callId: string | null): void {
  const headers: Record<string, string> = { "content-type": "text/event-stream; charset=utf-8" };
  if (callId) headers["x-litellm-call-id"] = callId;
  res.writeHead(200, headers);
  const usage = s.usage ?? { input: 1000, output: 50 };
  sse(res, "message_start", {
    message: { model: FAKE_MODEL, id: `msg_fake_${randomUUID()}`, type: "message", role: "assistant", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: usage.input, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } },
  });
  s.blocks.forEach((b, index) => {
    if (b.type === "text") {
      sse(res, "content_block_start", { index, content_block: { type: "text", text: "" } });
      const half = Math.ceil(b.text.length / 2);
      sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: b.text.slice(0, half) } });
      if (s.hangAfterText) return;
      sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: b.text.slice(half) } });
    } else {
      const id = `toolu_fake_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
      sse(res, "content_block_start", { index, content_block: { type: "tool_use", id, name: b.name, input: {} } });
      sse(res, "content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
    }
    sse(res, "content_block_stop", { index });
  });
  if (s.hangAfterText) return; // 停住：不送 message_delta／message_stop，也不結束回應
  const stop = s.stopReason ?? (s.blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn");
  sse(res, "message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { input_tokens: usage.input, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: usage.output } });
  sse(res, "message_stop", {});
  res.end();
}

export async function startFakeGateway(): Promise<FakeGateway> {
  const queue: Script[] = [];
  const requests: RecordedRequest[] = [];
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let raw = "";
    req.on("data", (d: Buffer) => (raw += d.toString("utf8")));
    req.on("end", () => {
      if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
        res.writeHead(404).end();
        return;
      }
      const s = queue.shift();
      const callId = s?.noCallId ? null : randomUUID();
      let resolveClosed!: () => void;
      const rec: RecordedRequest = { body: JSON.parse(raw) as RecordedRequest["body"], callId, closedEarly: false, closed: new Promise((r) => (resolveClosed = r)) };
      requests.push(rec);
      res.on("close", () => {
        if (!res.writableEnded) rec.closedEarly = true;
        resolveClosed();
      });
      if (!s) {
        // 劇本用完代表 API 多送了一次 LLM 請求：回 500，讓測試因為事件或請求數不符而紅
        res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: { type: "fake_gateway_no_script", code: "500", message: "替身閘道沒有劇本了" } }));
        return;
      }
      play(res, s, callId);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("替身閘道沒有拿到埠");
  return {
    url: `http://127.0.0.1:${addr.port}`,
    requests,
    enqueue: (...s) => void queue.push(...s),
    pending: () => queue.length,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
