// 渲染產生器的共用部分：行 → 家族＋槽位值的拆解（還原必須等於原行）、選句的清單切分。
import { describe, expect, it } from "vitest";
import { decompose, joinParts, renderValues } from "../src/induce/render-common.ts";
import { KIND, blocks } from "../src/induce/select-run.ts";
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
  kind[1] = KIND.head; kind[2] = KIND.item; kind[3] = KIND.item; kind[4] = KIND.stop; kind[5] = KIND.item; kind[6] = KIND.head; kind[7] = KIND.item;
  it("結構行之後到空行／〔词义〕為止；結構行之前的行不屬於任何清單", () => {
    const out: [number, number[]][] = [];
    blocks([5, 1, 2, 3, 4, 5, 6, 7], kind, (sid, items) => out.push([sid, items]));
    expect(out).toEqual([[1, [2, 3]], [6, [7]]]);
  });
});
