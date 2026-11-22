// 《全書》三張格表的列舉：條數、序號連續、名稱不重複、status 合法。
// unreachable 的條目以上游標記為準（定貴局 7、10、21、27，定富局 1、4；定貧賤局沒有）。
// 主格局（上游 detectPatterns）的列舉：id、名稱、類別、《全書》參照、條件標籤。
import { describe, expect, it } from "vitest";
import { GE_STATUSES, MAIN_CONDITIONS, MAIN_PATTERN_CATEGORIES, MAIN_PATTERNS, PATTERN_LEVELS, QUANSHU_GE, QUANSHU_TABLES } from "../src/index.ts";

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

describe("主格局列舉", () => {
  it("id 與名稱不重複，類別與等級合法", () => {
    expect(new Set(MAIN_PATTERNS.map((p) => p.id)).size).toBe(MAIN_PATTERNS.length);
    expect(new Set(MAIN_PATTERNS.map((p) => p.name)).size).toBe(MAIN_PATTERNS.length);
    for (const p of MAIN_PATTERNS) expect(MAIN_PATTERN_CATEGORIES.map((c) => c.id)).toContain(p.category);
    for (const t of QUANSHU_TABLES) expect(PATTERN_LEVELS).toContain(t.level);
  });
  it("quanshu 參照指向存在且可判定的條目，且繁體名與該條相同", () => {
    const refs = MAIN_PATTERNS.flatMap((p) => ("quanshu" in p ? [p] : []));
    expect(refs.map((p) => p.id)).toEqual(["junChenQingHui", "fuXiangChaoYuan", "riYueJiaMing", "mingZhuChuHai"]);
    for (const p of refs) {
      const g = QUANSHU_GE[p.quanshu.table].find((x) => x.no === p.quanshu.no);
      expect(g?.name).toBe(p.name);
      expect(g?.status).not.toBe("unreachable");
    }
  });
  it("沒有 quanshu 參照的主格局，名稱不與任何格表條目同名（上游以名稱比對取代，這條保證改用參照比對時結果相同）", () => {
    const quanshuNames = new Set<string>(Object.values(QUANSHU_GE).flatMap((t) => t.map((g) => g.name)));
    const clash = MAIN_PATTERNS.filter((p) => !("quanshu" in p) && quanshuNames.has(p.name)).map((p) => p.id);
    expect(clash).toEqual([]);
  });
  it("條件標籤不重複；含 {star} 的只有帶星的那幾條", () => {
    const labels = Object.values(MAIN_CONDITIONS);
    expect(new Set(labels).size).toBe(labels.length);
    expect(Object.entries(MAIN_CONDITIONS).filter(([, v]) => v.includes("{star}")).map(([k]) => k).sort()).toEqual(
      ["huaJiZuoMing", "huaJiZuoQian", "huaKeRuMing", "huaKeRuShen", "huaLuRuCai", "huaLuZuoMing", "huaQuanRuGuan"].sort(),
    );
  });
});
