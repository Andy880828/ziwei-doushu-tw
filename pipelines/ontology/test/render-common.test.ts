// 渲染產生器的共用部分：行 → 家族＋槽位值的拆解（還原必須等於原行）、選句的清單切分。
import { describe, expect, it } from "vitest";
import { decompose, joinParts, renderValues } from "../src/induce/render-common.ts";
import { KIND, blocks, canonicalOrder, genItem, isGenItem } from "../src/induce/select-run.ts";
import { fill, templatize } from "../src/units/template.ts";

const LINES = [
  "▍**官禄三合·财帛 · 财帛**：武曲化禄（庙旺）、天府（庙旺）",
  "*你的官禄宫除主星「天机」外还同坐：左辅、文昌、陀罗。以下为各组合专属论断（基于倪师 168 主辅煞组合矩阵）：*",
  "· 〔倪师断法·应期〕当前大限(34-43岁)走【命宫宫】：紫微[庙]、天府；断这十年",
  "  七杀（落陷）：将星，孤独果决冒险，宜军警创业，七杀朝斗格则武职大贵。",
  "本宫主星：（官禄空宫，借对宫天机、巨门论事）天机（庙旺）、巨门，水二局",
];

describe("decompose", () => {
  it.each(LINES)("還原等於原行：%s", (line) => {
    const t = templatize(line);
    expect(fill(t)).toBe(line);
    const d = decompose(t.template, t.slots.map((s) => s.value), t.lead, t.trail);
    expect(joinParts(d.parts, d.values)).toBe(line);
    expect(d.parts.length).toBe(d.kinds.length + 1);
  });
  it("星曜串列整段是一個槽位（家族裡只剩 {STARS}）", () => {
    const t = templatize(LINES[0]!);
    const d = decompose(t.template, t.slots.map((s) => s.value), t.lead, t.trail);
    expect(d.kinds).toEqual(["P", "P", "P", "STARS"]);
    expect(d.values[3]).toBe("武曲化禄（庙旺）、天府（庙旺）");
  });
  it("渲染書的字面值：四化寫成「化X」，粗分是 v4 的兩字標籤", () => {
    const v = renderValues();
    expect(v.hua.lu).toBe("化禄");
    expect(v.tone).toEqual({ bright: "庙旺", dim: "落陷" });
    expect(v.level.xianIdle).toBe("闲");
  });
});

describe("選句清單切分", () => {
  const kind = new Uint8Array(20);
  // 1、6：結構行；2、3、5、7、9：成員；4、8：空行；10：〔词义〕
  kind[1] = KIND.head; kind[2] = KIND.item; kind[3] = KIND.item; kind[4] = KIND.blank; kind[5] = KIND.item; kind[6] = KIND.head; kind[7] = KIND.item;
  kind[8] = KIND.blank; kind[9] = KIND.item; kind[10] = KIND.gloss;
  const cut = (ids: number[]): [number, number[]][] => {
    const out: [number, number[]][] = [];
    blocks(ids, kind, (sid, items) => out.push([sid, items]));
    return out;
  };
  it("結構行之前的行不屬於任何清單；下一個結構行切斷清單", () => {
    expect(cut([5, 1, 2, 3, 6, 7])).toEqual([[1, [2, 3]], [6, [7]]]);
  });
  it("單一空行與〔词义〕不切斷（段落清單、词义之後的附註），連續兩個空行切斷", () => {
    expect(cut([1, 2, 4, 3, 10, 5])).toEqual([[1, [2, 3, 5]]]);
    expect(cut([1, 2, 4, 8, 3])).toEqual([[1, [2]]]);
  });
  it("產生器成員的鍵是負數，與內容單元 id 不衝突", () => {
    expect(genItem(7)).toBe(-7);
    expect(isGenItem(genItem(1))).toBe(true);
    expect(isGenItem(0)).toBe(false);
  });
});

describe("清單次序", () => {
  it("由先後關係排出全序；同層依鍵排序", () => {
    expect(canonicalOrder([3, 1, 2], new Map([["3>1", 1]]))).toMatchObject({ order: [2, 3, 1], unordered: 0 });
  });
  it("矛盾牽涉目標就把那個目標記為衝突，不猜；與目標無關的矛盾對不排", () => {
    const before = new Map([["1>2", 5], ["2>1", 1], ["2>3", 4]]);
    const r = canonicalOrder([1, 2, 3], before, new Set([1]));
    expect(typeof r).toBe("object");
    if (typeof r === "object") expect([...r.conflicts.keys()]).toEqual([1]);
    const r2 = canonicalOrder([1, 2, 3], before, new Set([3]));
    if (typeof r2 === "object") expect({ unordered: r2.unordered, conflicts: r2.conflicts.size }).toEqual({ unordered: 1, conflicts: 0 });
    else throw new Error(r2);
  });
});
