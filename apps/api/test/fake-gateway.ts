// 測試用的替身 LiteLLM 閘道：真的 HTTP 伺服器（127.0.0.1、隨機埠），API 子程序用 LLM_GATEWAY_URL 指過來。
// 每個 POST /v1/messages 依序取一個「劇本」，以 Anthropic Messages API 的 SSE 格式回應（格式照 packages/agent 錄下的真實回應）。
// 記下每次請求的 body 與連線何時被關掉，讓測試可以斷言：送了幾次 LLM 請求、送了什麼、取消有沒有傳到閘道。
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

export const FAKE_MODEL = "fake-model";
/** 單價：每百萬 token 輸入 2、輸出 10 美元（數字只是測試用） */
export const FAKE_PRICE_TABLE = JSON.stringify({ [FAKE_MODEL]: { inputPerMTok: "2", outputPerMTok: "10", cacheReadPerMTok: "0.1", cacheWrite5mPerMTok: "2.5", cacheWrite1hPerMTok: "4" } });

export type Block = { type: "text"; text: string } | { type: "tool_use"; name: string; input: unknown; /** 指定 tool_use id（測試要對回 activity 時用）；不給就隨機 */ id?: string };

export interface Script {
  blocks: Block[];
  stopReason?: "end_turn" | "tool_use" | "max_tokens";
  /** 送完前 n 個區塊的前半段就停住、不結束，等 API 那一端斷線（模擬長回應被取消） */
  hangAfterText?: boolean;
  usage?: { input: number; output: number };
  /** 不帶 x-litellm-call-id（模擬閘道沒給 call id） */
  noCallId?: boolean;
  /**
   * 模擬真的串流：每個文字區塊拆成這麼多段 text_delta，段與段之間隔 deltaIntervalMs 毫秒才送。
   * 不給就照舊（每個文字區塊兩段、同步寫完）。用來守「api 不把串流聚成一團」（見 agent.test.ts 的「串流不聚團」）。
   */
  paced?: { chunks: number; deltaIntervalMs: number };
  /** 回一個 HTTP 錯誤（JSON 本體，LiteLLM 的外形），不送串流。message 是哨兵：測試斷言它不進 log、不進回應 */
  error?: { status: number; type: string; code: string; message: string };
  /**
   * 這個劇本只回給符合條件的請求（平行呼叫時請求到達的順序不固定，用內容對回劇本）。
   * 不給＝符合任何請求。取劇本時取佇列裡第一個符合的。
   */
  match?: (body: RecordedRequest["body"]) => boolean;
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

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 把文字切成 n 段（以字元為單位，最後一段可能較短）。 */
function splitText(t: string, n: number): string[] {
  const chars = [...t];
  const size = Math.ceil(chars.length / n);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += size) out.push(chars.slice(i, i + size).join(""));
  return out;
}

async function play(res: ServerResponse, s: Script, callId: string | null): Promise<void> {
  const headers: Record<string, string> = { "content-type": "text/event-stream; charset=utf-8" };
  if (callId) headers["x-litellm-call-id"] = callId;
  res.writeHead(200, headers);
  const usage = s.usage ?? { input: 1000, output: 50 };
  sse(res, "message_start", {
    message: { model: FAKE_MODEL, id: `msg_fake_${randomUUID()}`, type: "message", role: "assistant", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: usage.input, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 1 } },
  });
  for (const [index, b] of s.blocks.entries()) {
    if (b.type === "text") {
      sse(res, "content_block_start", { index, content_block: { type: "text", text: "" } });
      if (s.paced) {
        for (const [i, part] of splitText(b.text, s.paced.chunks).entries()) {
          if (i > 0) await sleep(s.paced.deltaIntervalMs);
          if (res.destroyed) return; // API 那一端斷線了
          sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: part } });
        }
      } else {
        const half = Math.ceil(b.text.length / 2);
        sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: b.text.slice(0, half) } });
        if (s.hangAfterText) return;
        sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: b.text.slice(half) } });
      }
    } else {
      const id = b.id ?? `toolu_fake_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
      sse(res, "content_block_start", { index, content_block: { type: "tool_use", id, name: b.name, input: {} } });
      sse(res, "content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
    }
    sse(res, "content_block_stop", { index });
  }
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
      const parsed = JSON.parse(raw) as RecordedRequest["body"];
      const at = queue.findIndex((q) => !q.match || q.match(parsed));
      const s = at >= 0 ? queue.splice(at, 1)[0] : undefined;
      const callId = s?.noCallId ? null : randomUUID();
      let resolveClosed!: () => void;
      const rec: RecordedRequest = { body: parsed, callId, closedEarly: false, closed: new Promise((r) => (resolveClosed = r)) };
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
      if (s.error) {
        const headers: Record<string, string> = { "content-type": "application/json" };
        if (callId) headers["x-litellm-call-id"] = callId;
        res.writeHead(s.error.status, headers).end(JSON.stringify({ error: { type: s.error.type, code: s.error.code, message: s.error.message } }));
        return;
      }
      void play(res, s, callId);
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
