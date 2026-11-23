// 重錄測試夾具：真的打 LiteLLM 閘道，把每次回應的原始 SSE 與追蹤標頭存成 test/fixtures/*.json。
// 用法（repo 根目錄的 .env 要有 LLM_GATEWAY_URL／LLM_GATEWAY_KEY，另外指定 LLM_MODEL_MAIN）：
//   LLM_MODEL_MAIN=<別名> pnpm --filter @ziwei/agent record-fixtures
// 只留 content-type 與 x-litellm-call-id 兩個標頭；body 裡沒有金鑰與閘道網址。每次重錄約花 US$0.05 以內。
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { RunAgentInput } from "@ag-ui/core";
import { CALL_ID_HEADER, createGatewayClient, readAgentConfig } from "../src/gateway.ts";
import { runAgent, type ThreadSnapshot } from "../src/loop.ts";
import { COST_HEADER } from "../src/cost.ts";
import { EMPTY_THREAD, TEST_OPTIONS, TEST_TOOLS, captureLogger, runInput, testStateAdapter, type RecordedResponse, type RecordedScenario } from "./support.ts";

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const cfg = readAgentConfig(process.env);

let captured: RecordedResponse[] = [];
const pending: Promise<void>[] = [];
const recordingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const keep: Record<string, string> = {};
  for (const h of ["content-type", CALL_ID_HEADER, COST_HEADER]) {
    const v = res.headers.get(h);
    if (v !== null) keep[h] = v;
  }
  const slot: RecordedResponse = { status: res.status, headers: keep, body: "" };
  captured.push(slot);
  pending.push(res.clone().text().then((t) => void (slot.body = t)));
  return res;
};
const client = createGatewayClient(cfg.gateway, { fetch: recordingFetch });

async function run(input: RunAgentInput, thread: ThreadSnapshot, effort: "low" | "medium" | "high" = "medium"): Promise<ThreadSnapshot> {
  const logger = captureLogger();
  const r = await runAgent(input, thread, {
    client,
    options: { ...TEST_OPTIONS, model: cfg.model, effort },
    tools: TEST_TOOLS,
    state: testStateAdapter,
    emit: () => {},
    recordUsage: async () => {},
    logger,
    signal: new AbortController().signal,
  });
  if (r.outcome === "error") throw new Error(`錄製失敗：${r.errorCode}；log=${JSON.stringify(logger.lines)}`);
  console.log(`  outcome=${r.outcome} calls=${r.calls.length} blocks=${JSON.stringify(r.appendMessages.map((m) => (typeof m.content === "string" ? "text" : m.content.map((b) => b.type).join("+"))))}`);
  return {
    transcript: [...thread.transcript, ...r.appendMessages],
    seenUserMessageIds: new Set([...thread.seenUserMessageIds, ...r.newUserMessageIds]),
    pendingInterrupts: r.pendingInterrupts,
    heldResults: r.heldResults,
  };
}

async function scenario(name: string, note: string, body: () => Promise<void>): Promise<void> {
  captured = [];
  pending.length = 0;
  console.log(`[錄製] ${name}`);
  await body();
  await Promise.all(pending);
  const out: RecordedScenario = { recordedAt: new Date().toISOString(), model: cfg.model, note, responses: captured };
  writeFileSync(fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url)), JSON.stringify(out, null, 1) + "\n");
}

await scenario("text", "純文字：一次呼叫，含 thinking 與文字", async () => {
  await run(runInput({ userText: "先在心裡推算：命宮在寅，順時針數到第五個宮位是哪個地支？只用一句話回答地支，不要呼叫工具。" }), EMPTY_THREAD);
});

await scenario("tool-state", "後端工具：第一次呼叫帶 thinking 與 set_time_layer、lookup_palace，第二次收尾文字（驗 thinking 原樣帶回）", async () => {
  await run(runInput({ userText: "命宮在寅、逆時針排十二宮時，財帛宮落在哪個地支？先仔細推理。接著把畫面切到大限，再查財帛宮有哪些星，最後一句話說明。兩個工具都要呼叫。" }), EMPTY_THREAD, "high");
});

await scenario("ask-user", "反問：第一輪呼叫 ask_user 中斷；第二輪帶 resume 續跑到收尾", async () => {
  const t1 = await run(runInput({ userText: "幫我看感情運。先用 ask_user 問我目前的感情狀態（選項：單身、交往中、已婚），拿到答案後再查夫妻宮回答。" }), EMPTY_THREAD);
  const p = t1.pendingInterrupts[0];
  if (!p) throw new Error("第一輪沒有產生反問，夾具不成立；請重錄");
  await run(runInput({ runId: "run-2", userText: "幫我看感情運。", resume: [{ interruptId: p.interrupt.id, status: "resolved", payload: { answer: "單身" } }] }), t1);
});
console.log("完成");
