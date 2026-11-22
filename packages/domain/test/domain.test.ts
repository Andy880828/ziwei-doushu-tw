import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BRANCHES, BRIGHTNESSES, BRIGHTNESS_TONES, PALACES, SIHUA, SIHUA_NONE_UPSTREAM, STAR_LIST, STEMS,
  WUXING_JU, YINYANG_GENDERS, branchAt, byUpstream, mod, requireStarByUpstream, sexagenaryAt,
  sexagenaryIndex, starByUpstream, stemAt,
} from "../src/index.ts";

const inv = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../engine/baseline/upstream-inventory.json", import.meta.url)),
    "utf8",
  ),
) as { values: Record<string, string[]> };
const V = inv.values;

/** 清單與列舉項的 upstream 必須互為一一對應；報錯會指出缺的值。 */
function expectBijection(label: string, listed: string[], items: readonly { upstream: string }[], size: number) {
  expect(listed.length, `${label}: 清單數量（空跑防護）`).toBe(size);
  const up = items.map((i) => i.upstream);
  expect(new Set(up).size, `${label}: 列舉內 upstream 有重複`).toBe(up.length);
  expect(new Set(listed).size, `${label}: 清單內有重複`).toBe(listed.length);
  expect(listed.filter((v) => !up.includes(v)), `${label}: 清單有但列舉沒有`).toEqual([]);
  expect(up.filter((v) => !listed.includes(v)), `${label}: 列舉有但清單沒有`).toEqual([]);
}

describe("與 upstream-inventory.json 一一對應", () => {
  it("星曜 70 顆，分類與清單各類一致", () => {
    const cats = { major: 14, lucky: 28, minor: 6, sha: 22 } as const;
    const all: string[] = [];
    for (const [cat, n] of Object.entries(cats)) {
      const listed = V[`星曜:${cat}`] ?? [];
      expect(listed.length, `星曜:${cat} 數量（空跑防護）`).toBe(n);
      const mine = STAR_LIST.filter((s) => s.category === cat);
      expectBijection(`星曜:${cat}`, listed, mine, n);
      all.push(...listed);
    }
    expectBijection("星曜（全）", all, STAR_LIST, 70);
  });
  it("有亮度的星 60 顆、命主、身主都是已知星曜", () => {
    for (const key of ["有亮度的星", "命主", "身主"]) {
      const list = V[key] ?? [];
      expect(list.length, `${key} 數量（空跑防護）`).toBeGreaterThan(0);
      expect(list.filter((n) => !starByUpstream(n)), `${key} 有未知星名`).toEqual([]);
    }
    expect(V["有亮度的星"]?.length).toBe(60);
  });
  it("12 宮", () => expectBijection("宮名", V["宮名"] ?? [], PALACES, 12));
  it("7 級亮度", () => expectBijection("亮度（原始）", V["亮度（原始）"] ?? [], BRIGHTNESSES, 7));
  it("粗分亮度", () => expectBijection("亮度（粗分）", V["亮度（粗分）"] ?? [], BRIGHTNESS_TONES, 3));
  it("四化（空字串表示無四化，不是列舉項）", () => {
    const listed = (V["四化"] ?? []).filter((v) => v !== SIHUA_NONE_UPSTREAM);
    expect(V["四化"]).toContain(SIHUA_NONE_UPSTREAM);
    expectBijection("四化", listed, SIHUA, 4);
  });
  it("五行局", () => expectBijection("五行局", V["五行局"] ?? [], WUXING_JU, 5));
  it("陰陽男女", () => expectBijection("陰陽男女", V["陰陽男女"] ?? [], YINYANG_GENDERS, 4));
});

describe("列舉自身", () => {
  it("繁體名正確且不含簡體殘留", () => {
    const names = [
      ...STAR_LIST.map((s) => s.name), ...PALACES.map((p) => p.name),
      ...SIHUA.map((s) => s.name), ...BRIGHTNESSES.map((b) => b.name),
    ];
    const bad = ["幹", "鬥", "鹹", "宫", "财", "迁", "仆", "禄", "权", "庙", "钺", "诰", "凤", "华", "辅", "杀"];
    expect(names.filter((n) => [...n].some((c) => bad.includes(c)))).toEqual([]);
    expect(starByUpstream("咸池")?.name).toBe("咸池");
    expect(STEMS.map((s) => s.name).join("")).toBe("甲乙丙丁戊己庚辛壬癸");
  });
  it("識別碼唯一", () => {
    for (const items of [STEMS, BRANCHES, PALACES, BRIGHTNESSES, SIHUA, WUXING_JU, STAR_LIST]) {
      const ids = items.map((i) => i.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
  it("反查：已知值找得到、未知值 undefined、require 丟錯", () => {
    expect(starByUpstream("紫微")?.id).toBe("ziwei");
    expect(starByUpstream("紫微星")).toBeUndefined();
    expect(() => requireStarByUpstream("不存在")).toThrow();
    expect(byUpstream.palace.find("命宫")?.id).toBe("ming");
    expect(byUpstream.brightness.require("庙").id).toBe("miao");
    expect(byUpstream.sihua.find("")).toBeUndefined();
  });
});

describe("干支序號", () => {
  it("序號與天干地支互轉，含負數與超界", () => {
    expect(stemAt(0).name).toBe("甲");
    expect(stemAt(-1).name).toBe("癸");
    expect(branchAt(12).name).toBe("子");
    expect(branchAt(-1).name).toBe("亥");
    expect(mod(-1, 12)).toBe(11);
  });
  it("六十甲子", () => {
    expect(sexagenaryAt(0).name).toBe("甲子");
    expect(sexagenaryAt(59).name).toBe("癸亥");
    expect(sexagenaryAt(60).name).toBe("甲子");
    expect(sexagenaryAt(-1).name).toBe("癸亥");
    const names = new Set(Array.from({ length: 60 }, (_, i) => sexagenaryAt(i).name));
    expect(names.size).toBe(60);
    for (let i = 0; i < 60; i++) {
      const g = sexagenaryAt(i);
      expect(sexagenaryIndex(g.stem.id, g.branch.id)).toBe(i);
    }
  });
  it("陰陽不同的干支不存在", () => {
    expect(() => sexagenaryIndex("jia", "chou")).toThrow();
  });
});
