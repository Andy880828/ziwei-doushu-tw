// 圖譜檔裡的每一個來源都要登記顯示名稱（contracts 的 SOURCE_DISPLAY_NAMES）；沒登記畫面會顯示「來源未登記」。
// 讀真的圖譜檔 data/derived/knowledge/knowledge-graph.bin（不進版控；沒有這個檔時明確跳過，不假裝通過）。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SOURCE_DISPLAY_NAMES, sourceDisplay } from "@ziwei/contracts";
import { loadGraph } from "@ziwei/knowledge";

const GRAPH = join(import.meta.dirname, "..", "..", "..", "data", "derived", "knowledge", "knowledge-graph.bin");

describe("圖譜來源登記", () => {
  it.skipIf(!existsSync(GRAPH))("圖譜檔的每個來源都有繁體顯示名稱，且至少有一個來源（空跑防護）", () => {
    const g = loadGraph(readFileSync(GRAPH));
    expect(g.sources.length).toBeGreaterThan(0);
    const missing = g.sources.filter((s) => !sourceDisplay(s.dataset).registered).map((s) => s.dataset);
    expect(missing).toEqual([]);
  });
  it("登記表沒有死條目以外的怪值：每個顯示名稱非空", () => {
    for (const v of Object.values(SOURCE_DISPLAY_NAMES)) expect(v.length).toBeGreaterThan(0);
  });
});

describe("回答裡的單元鍵計數（api log 用）", () => {
  it("只數 assistant 的文字區塊；thinking、tool_use、user 不算；沒有就是 0", async () => {
    const { countUnitKeysIn } = await import("../src/agent/knowledge-tools.ts");
    const msgs = [
      { role: "user", content: "請看 content:1" },
      { role: "assistant", content: [{ type: "thinking", thinking: "content:2", signature: "s" }, { type: "text", text: "好（content:3、render:4）。" }, { type: "tool_use", id: "t", name: "show_source", input: { unitIds: ["content:5"] } }] },
      { role: "assistant", content: "content: 說明" },
    ] as never;
    expect(countUnitKeysIn(msgs)).toBe(2);
    expect(countUnitKeysIn([])).toBe(0);
  });
});
