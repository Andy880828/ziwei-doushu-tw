// 《全書》三張格表的列舉：條數、序號連續、名稱不重複、status 合法。
// unreachable 的條目以上游標記為準（定貴局 7、10、21、27，定富局 1、4；定貧賤局沒有）。
import { describe, expect, it } from "vitest";
import { GE_STATUSES, QUANSHU_GE, QUANSHU_TABLES } from "../src/index.ts";

const EXPECT = {
  dinggui: { size: 27, unreachable: [7, 10, 21, 27] },
  dingfu: { size: 6, unreachable: [1, 4] },
  dingpin: { size: 8, unreachable: [] },
} as const;

describe("《全書》格表列舉", () => {
  it("三張表都有定義，與 QUANSHU_TABLES 一致", () => {
    expect(QUANSHU_TABLES.map((t) => t.id)).toEqual(Object.keys(QUANSHU_GE));
  });
  it.each(QUANSHU_TABLES.map((t) => [t.id] as const))("%s：條數、序號從 1 連續、名稱不重複、status 合法", (id) => {
    const table = QUANSHU_GE[id];
    expect(table).toHaveLength(EXPECT[id].size);
    expect(table.map((g) => g.no)).toEqual(Array.from({ length: table.length }, (_, i) => i + 1));
    expect(new Set(table.map((g) => g.name)).size).toBe(table.length);
    for (const g of table) expect(GE_STATUSES).toContain(g.status);
    expect(table.filter((g) => g.status === "unreachable").map((g) => g.no)).toEqual(EXPECT[id].unreachable);
  });
});
