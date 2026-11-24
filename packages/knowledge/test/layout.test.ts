// 版面規則（graph/layout.ts）的正反例：結構行的作用範圍、〔词义〕的術語切法與預測。
// 這幾條是 pipelines（units build／verify）與讀本查詢共用的單一決定點，改壞任何一個分支，這裡與 units verify 都要紅。
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GLOSS_MAX_TERMS, META, glossTerms, predictGloss, scopeOf } from "../src/index.ts";

// 行 id → 版面代碼
const meta = new Uint8Array(20);
const B = 1, H1 = 2, H2 = 3, H3 = 4, I = 5, G = 6, HR = 7, Q = 8;
meta[B] = META.blank; meta[H1] = META.h1; meta[H2] = META.h2; meta[H3] = META.h3; meta[I] = META.intro; meta[G] = META.glossary; meta[HR] = META.hr; meta[Q] = META.quote;
for (let i = 10; i < 20; i++) meta[i] = META.dep;

const ids = (pos: number[], arr: number[]): number[] => pos.map((p) => arr[p]!);

describe("scopeOf", () => {
  it("h1 到下一個 h1 為止，跨過 h3 與空行", () => {
    const r = [H1, B, 10, H3, 11, B, H1, 12];
    expect(ids(scopeOf(r, meta, 0)[0], r)).toEqual([10, 11]);
  });
  it("h2 被 h2、--- 截斷；h1 也被 h2 截斷", () => {
    expect(ids(scopeOf([H2, 10, H2, 11], meta, 0)[0], [H2, 10, H2, 11])).toEqual([10]);
    expect(ids(scopeOf([H1, 10, HR, 11], meta, 0)[0], [H1, 10, HR, 11])).toEqual([10]);
    expect(ids(scopeOf([H1, 10, H2, 11], meta, 0)[0], [H1, 10, H2, 11])).toEqual([10]);
  });
  it("h3 到下一個 h3 為止", () => {
    const r = [H3, 10, B, 11, H3, 12];
    expect(ids(scopeOf(r, meta, 0)[0], r)).toEqual([10, 11]);
  });
  it("--- 到下一個 --- 或 h1 為止，跨過 h2", () => {
    const r = [HR, B, H2, 10, B, 11, H1, 12];
    expect(ids(scopeOf(r, meta, 0)[0], r)).toEqual([10, 11]);
    expect(ids(scopeOf([HR, 10, HR, 11], meta, 0)[0], [HR, 10, HR, 11])).toEqual([10]);
  });
  it("引言只取段落；段落是空的才退到標題範圍", () => {
    const r1 = [I, 10, 11, B, 12];
    expect(scopeOf(r1, meta, 0)).toEqual([[1, 2], false]);
    const r2 = [H1, I, B, 10, B, 11, H1, 12];
    const [s2, fb2] = scopeOf(r2, meta, 1);
    expect([ids(s2, r2), fb2]).toEqual([[10, 11], true]);
    // 小標被下一個 h3 截斷
    expect(scopeOf([I, B, H3, 10], meta, 0)).toEqual([[], true]);
  });
  it("〔词义〕往前取同段落；段落是空的才往前退到標題", () => {
    const r = [10, B, 11, 12, G, 13];
    expect(ids(scopeOf(r, meta, 4)[0], r).sort()).toEqual([11, 12]);
    const r2 = [H1, 10, B, G];
    expect([ids(scopeOf(r2, meta, 3)[0], r2), scopeOf(r2, meta, 3)[1]]).toEqual([[10], true]);
  });
  it("> 引言／附註取所在標題段的前後（段尾附註依附前面的內容）", () => {
    const r = [H1, B, 10, 11, B, Q, B, H1, 12];
    expect(ids(scopeOf(r, meta, 5)[0], r).sort()).toEqual([10, 11]);
    const r2 = [H1, Q, B, 10, H3, 11];
    expect(ids(scopeOf(r2, meta, 1)[0], r2)).toEqual([10]);
  });
  it("查詢端的用法：恆等的 ids 加上依位置排的代碼，結果相同", () => {
    const r = [H1, B, 10, H3, 11, B, H1, 12];
    const byPos = Uint8Array.from(r, (id) => meta[id]!);
    const ident = r.map((_, i) => i);
    expect(scopeOf(ident, byPos, 0)).toEqual(scopeOf(r, meta, 0));
  });
});

describe("〔词义〕", () => {
  it("術語取「術語：」的部分，解釋裡的「；」接在上一個術語後面", () => {
    expect(glossTerms("〔词义〕化忌：四化里的减分项——容易卡住；不等于一定出事；对冲：从正对面那个宫顶过来的作用")).toEqual(["化忌", "对冲"]);
    expect(glossTerms("〔词义〕入庙/落陷：星的力道：入庙、庙旺是力道足")).toEqual(["入庙/落陷"]);
  });
  it("不是〔词义〕行、或抽不到術語就丟錯（不回空陣列）", () => {
    expect(() => glossTerms("## 標題")).toThrow();
    expect(() => glossTerms("〔词义〕沒有冒號的說明")).toThrow();
  });
  it("預測：依行序串起、扣掉已解釋的、取前 GLOSS_MAX_TERMS 個", () => {
    const order = new Map<number, number[]>([[1, [0, 1, 2]], [2, [3, 1, 4, 5, 6]]]);
    const of = (d: number): number[] => order.get(d) ?? [];
    expect(GLOSS_MAX_TERMS).toBe(5);
    expect(predictGloss([1, 2], 0, of)).toEqual([0, 1, 2, 3, 4]);
    // 術語 0 先前已解釋：後面的補上
    expect(predictGloss([1, 2], 1 << 0, of)).toEqual([1, 2, 3, 4, 5]);
    // 同一段裡重複的術語只算一次
    expect(predictGloss([2, 2], 0, of)).toEqual([3, 1, 4, 5, 6]);
    // 全部已解釋：不接〔词义〕
    expect(predictGloss([1], 0b111, of)).toEqual([]);
    // 不觸發的行
    expect(predictGloss([9], 0, of)).toEqual([]);
  });
});

describe("單一決定點", () => {
  it("pipelines 不另寫 scopeOf、predictGloss、glossTerms、GLOSS_MAX_TERMS（只能 import knowledge 的）", () => {
    const root = join(import.meta.dirname, "..", "..", "..", "pipelines", "ontology", "src");
    const hits: string[] = [];
    let scanned = 0;
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith(".ts")) {
          scanned++;
          if (/(?:function|const)\s+(?:scopeOf|predictGloss|glossTerms|GLOSS_MAX_TERMS)\b/u.test(readFileSync(p, "utf8"))) hits.push(p);
        }
      }
    };
    walk(root);
    expect(scanned).toBeGreaterThan(20); // 空跑防護：路徑錯了會掃不到東西，不可以當成通過
    expect(hits).toEqual([]);
  });
  it("knowledge 不 import pipelines", () => {
    const src = join(import.meta.dirname, "..", "src");
    const bad: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith(".ts") && /from\s+["'][^"']*(?:pipelines|ontology-pipeline)/u.test(readFileSync(p, "utf8"))) bad.push(p);
      }
    };
    walk(src);
    expect(bad).toEqual([]);
  });
});
