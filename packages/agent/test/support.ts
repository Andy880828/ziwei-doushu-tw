// 測試共用：替身工具、狀態處理、錄好的閘道回應的重播 fetch。
// 替身工具只存在於 test/，正式的指盤工具與圖譜查詢在 P3-3 接上。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Event, RunAgentInput } from "@ag-ui/core";
import { createGatewayClient } from "../src/gateway.ts";
import type { AgentDeps, AgentLogger, AgentOptions, ThreadSnapshot } from "../src/loop.ts";
import type { LlmCallRecord } from "../src/cost.ts";
import type { BackendTool, StateAdapter } from "../src/tools.ts";

// ── 替身命盤與共享狀態 ──
export const TIME_LAYERS = ["本命", "大限", "流年"] as const;
export const FAKE_CHART: Readonly<Record<string, readonly string[]>> = { 命宮: ["紫微", "天府"], 財帛宮: ["武曲", "天相"], 夫妻宮: ["貪狼"] };

export interface TestState {
  timeLayer: (typeof TIME_LAYERS)[number];
  focusPalace: string | null;
}

export const testStateAdapter: StateAdapter<TestState> = {
  sanitize(raw) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const timeLayer = TIME_LAYERS.find((l) => l === r.timeLayer) ?? "本命";
    const focusPalace = typeof r.focusPalace === "string" && r.focusPalace in FAKE_CHART ? r.focusPalace : null;
    const corrected = Object.keys(r).length !== 2 || r.timeLayer !== timeLayer || (r.focusPalace ?? null) !== focusPalace;
    return { state: { timeLayer, focusPalace }, corrected };
  },
  describe: (s) => `<ui_state>${JSON.stringify(s)}</ui_state>`,
};

export const lookupPalace: BackendTool<TestState> = {
  definition: {
    name: "lookup_palace",
    description: "查詢命盤某個宮位裡有哪些星曜。講解宮位之前先查。",
    strict: true,
    input_schema: { type: "object", properties: { palace: { type: "string" } }, required: ["palace"], additionalProperties: false },
  },
  run(input) {
    const palace = String((input as { palace?: unknown }).palace);
    const stars = FAKE_CHART[palace];
    return stars ? { content: JSON.stringify({ palace, stars }) } : { content: `查不到宮位「${palace}」`, isError: true };
  },
};

export const setTimeLayer: BackendTool<TestState> = {
  definition: {
    name: "set_time_layer",
    description: "切換命盤畫面的時間層。",
    strict: true,
    input_schema: { type: "object", properties: { layer: { type: "string", enum: [...TIME_LAYERS] } }, required: ["layer"], additionalProperties: false },
  },
  run(input, { state }) {
    const layer = TIME_LAYERS.find((l) => l === (input as { layer?: unknown }).layer);
    if (!layer) return { content: "不支援的時間層", isError: true };
    return { content: `畫面已切換到${layer}`, stateChange: { next: { ...state, timeLayer: layer }, patch: [{ op: "replace", path: "/timeLayer", value: layer }] } };
  },
};

export const TEST_TOOLS = [lookupPalace, setTimeLayer] as const;

export const TEST_SYSTEM = [
  "你是紫微斗數解讀助手（測試用，命盤是假資料）。用繁體中文，回答兩句以內。",
  "要講解宮位先呼叫 lookup_palace；切換時間層呼叫 set_time_layer。",
  "需要使用者補充資訊時呼叫 ask_user，不要用文字發問。",
  "每則使用者訊息末尾的 <ui_state> 是畫面目前的狀態。",
].join("\n");

export const EMPTY_THREAD: ThreadSnapshot = { transcript: [], seenUserMessageIds: new Set(), pendingInterrupts: [], heldResults: [] };

export function runInput(over: Partial<RunAgentInput> & { userText?: string; userId?: string } = {}): RunAgentInput {
  const { userText, userId, ...rest } = over;
  return {
    threadId: "thread-1",
    runId: "run-1",
    state: { timeLayer: "本命", focusPalace: null },
    messages: userText === undefined ? [] : [{ id: userId ?? "u1", role: "user", content: userText }],
    tools: [],
    context: [],
    forwardedProps: {},
    ...rest,
  };
}

export interface LogLine {
  level: "warn" | "error";
  msg: string;
  fields: unknown;
  err?: unknown;
}

export function captureLogger(): AgentLogger & { lines: LogLine[] } {
  const lines: LogLine[] = [];
  return {
    lines,
    warn: (msg, fields) => void lines.push({ level: "warn", msg, fields }),
    error: (msg, err, fields) => void lines.push({ level: "error", msg, fields, err }),
  };
}

// ── 錄好的閘道回應 ──

/** 一次 HTTP 回應：狀態、保留的標頭、原始 body（SSE 文字或 JSON）。 */
export interface RecordedResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}
export interface RecordedScenario {
  recordedAt: string;
  model: string;
  note: string;
  responses: RecordedResponse[];
}

export function loadFixture(name: string): RecordedScenario {
  const p = fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url));
  return JSON.parse(readFileSync(p, "utf8")) as RecordedScenario;
}

export interface ReplayFetch {
  fetch: typeof fetch;
  /** 迴圈實際送給閘道的請求 body（已解析） */
  requests: { messages: { role: string; content: unknown }[]; tools?: { name: string }[]; [k: string]: unknown }[];
  /** 每次請求收到的 AbortSignal（驗證取消真的傳到 fetch 層） */
  signals: (AbortSignal | null)[];
}

/**
 * 依序把錄好的回應交給 SDK。多送一次請求就丟錯（代表迴圈多呼叫了一次 LLM）。
 * abortAfterEvents：送完前 n 個 SSE frame 後停住（不結束），等 signal 觸發才以 AbortError 結束，模擬串流中途斷線。
 */
export function replayFetch(responses: readonly RecordedResponse[], opts: { abortAfterEvents?: { response: number; events: number } } = {}): ReplayFetch {
  const requests: ReplayFetch["requests"] = [];
  const signals: (AbortSignal | null)[] = [];
  let i = 0;
  const f = async (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const idx = i++;
    const r = responses[idx];
    if (!r) throw new Error(`重播夾具只有 ${responses.length} 筆回應，迴圈送了第 ${idx + 1} 次請求`);
    requests.push(JSON.parse(String(init?.body)) as ReplayFetch["requests"][number]);
    signals.push(init?.signal ?? null);
    const headers = new Headers(r.headers);
    const cut = opts.abortAfterEvents;
    if (!cut || cut.response !== idx) return new Response(r.body, { status: r.status, headers });
    const frames = r.body.split(/(?<=\n\n)/u);
    const signal = init?.signal;
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const fr of frames.slice(0, cut.events)) controller.enqueue(enc.encode(fr));
        const fail = (): void => controller.error(new DOMException("This operation was aborted", "AbortError"));
        if (signal?.aborted) fail();
        else signal?.addEventListener("abort", fail, { once: true });
      },
    });
    return new Response(body, { status: r.status, headers });
  };
  return { fetch: f as typeof fetch, requests, signals };
}

export const TEST_OPTIONS: AgentOptions = {
  model: "test-alias",
  prices: { "test-alias": { inputPerMTok: "3", outputPerMTok: "15", cacheReadPerMTok: "0.3", cacheWrite5mPerMTok: "3.75", cacheWrite1hPerMTok: "6" } },
  system: TEST_SYSTEM,
  maxTokens: 4000,
  effort: "low",
  maxLlmCalls: 6,
};

export interface Harness {
  deps: AgentDeps<TestState>;
  events: Event[];
  records: LlmCallRecord[];
  logger: ReturnType<typeof captureLogger>;
  controller: AbortController;
}

export function harness(fetchImpl: typeof fetch, over: Partial<AgentDeps<TestState>> = {}): Harness {
  const events: Event[] = [];
  const records: LlmCallRecord[] = [];
  const logger = captureLogger();
  const controller = new AbortController();
  const client = createGatewayClient({ baseURL: "http://gateway.invalid", apiKey: "sk-test-not-a-real-key", timeoutMs: 10_000 }, { fetch: fetchImpl });
  let n = 0;
  const deps: AgentDeps<TestState> = {
    client,
    options: TEST_OPTIONS,
    tools: TEST_TOOLS,
    state: testStateAdapter,
    emit: (e) => void events.push(e),
    recordUsage: async (r) => void records.push(r),
    logger,
    signal: controller.signal,
    newId: () => `local_${++n}`,
    ...over,
  };
  return { deps, events, records, logger, controller };
}
