// 契約檢查器自身的正反例：先證明兩道檢查會紅、而且紅在對的事件，再拿它們去驗 agent 迴圈。
import { describe, expect, it } from "vitest";
import { checkEventSequence, checkEventShapes, checkRunAgentInput } from "../src/contract.ts";

const good = [
  { type: "RUN_STARTED", threadId: "t", runId: "r" },
  { type: "TEXT_MESSAGE_START", messageId: "m", role: "assistant" },
  { type: "TEXT_MESSAGE_CONTENT", messageId: "m", delta: "hi" },
  { type: "TEXT_MESSAGE_END", messageId: "m" },
  { type: "RUN_FINISHED", threadId: "t", runId: "r", outcome: { type: "success" } },
];

describe("官方 JSON Schema（形狀）", () => {
  it("合格的事件串沒有違規", () => {
    expect(checkEventShapes(good)).toEqual([]);
  });
  it("缺欄位、多欄位、outcome 夾帶別的分支欄位、未知 type 都紅在該事件", () => {
    const bad = [
      good[0],
      { type: "TEXT_MESSAGE_CONTENT", messageId: "m" },
      { type: "TEXT_MESSAGE_END", messageId: "m", bogus: 1 },
      { type: "RUN_FINISHED", threadId: "t", runId: "r", outcome: { type: "success", interrupts: [] } },
      { type: "NOT_AN_EVENT" },
    ];
    const v = checkEventShapes(bad);
    expect(v.map((x) => x.index)).toEqual([1, 2, 3, 4]);
    expect(v[0]?.errors.join()).toMatch(/delta/u);
    expect(v[1]?.errors.join()).toMatch(/bogus/u);
    expect(v[2]?.errors.join()).toMatch(/interrupts/u);
    expect(v[3]?.errors.join()).toMatch(/未知的事件/u);
  });
  it("RunAgentInput：缺 runId、型別錯誤都報出來", () => {
    expect(checkRunAgentInput({ threadId: "t", runId: "r", messages: [], tools: [], context: [], state: {}, forwardedProps: {} })).toEqual([]);
    const p = checkRunAgentInput({ threadId: 1, messages: "x" });
    expect(p.join("\n")).toMatch(/runId/u);
    expect(p.join("\n")).toMatch(/threadId/u);
  });
});

// activity（P6：工具送出的結構化內容，例如 A2UI surface）
const activity = { type: "ACTIVITY_SNAPSHOT", messageId: "act_1", activityType: "a2ui-surface", content: { a2ui_operations: [] }, replace: true };
const withActivity = [good[0], activity, ...good.slice(1)];

describe("ACTIVITY_SNAPSHOT", () => {
  it("合格：形狀與順序都通過，content 內部的鍵不受限", async () => {
    expect(checkEventShapes(withActivity)).toEqual([]);
    expect(await checkEventSequence(withActivity)).toBeNull();
  });
  it("事件本身多一個欄位、content 不是物件、缺 activityType，都紅在該事件", () => {
    const bad = [good[0], { ...activity, toolUseId: "x" }, { ...activity, content: "x" }, { type: "ACTIVITY_SNAPSHOT", messageId: "a", content: {} }, good[4]];
    const v = checkEventShapes(bad);
    expect(v.map((x) => x.index)).toEqual([1, 2, 3]);
    expect(v[0]?.errors.join()).toMatch(/toolUseId/u);
    expect(v[2]?.errors.join()).toMatch(/activityType/u);
  });
  it("在 RUN_STARTED 之前、或 RUN_FINISHED 之後送出，順序檢查會紅", async () => {
    expect(await checkEventSequence([activity, ...good])).toMatch(/RUN_STARTED/u);
    expect(await checkEventSequence([...good, activity])).not.toBeNull();
  });
});

describe("@ag-ui/client 的 verifyEvents（順序）", () => {
  it("合格的事件串通過", async () => {
    expect(await checkEventSequence(good)).toBeNull();
  });
  it("沒有 START 的 CONTENT、不以 RUN_STARTED 開頭、結束時還有開著的訊息，都會紅", async () => {
    expect(await checkEventSequence([good[0], good[2], good[4]])).toMatch(/TEXT_MESSAGE_CONTENT/u);
    expect(await checkEventSequence(good.slice(1))).toMatch(/RUN_STARTED/u);
    expect(await checkEventSequence([good[0], good[1], good[2], good[4]])).toMatch(/RUN_FINISHED/u);
  });
});
