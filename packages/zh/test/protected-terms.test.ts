// 術語保護表的守門測試：每個詞要有正例與反例，標 fix 的要證明不保護就會轉錯，標 pin 的要證明目前本來就對。
import { describe, expect, it } from "vitest";
import { PITFALL_CHARS, PROTECTED_TERMS, toTraditional, toTraditionalUnprotected } from "../src/index.ts";

describe("保護表的結構", () => {
  it("每個易錯字至少有一筆保護（AGENTS.md 列的 干斗咸后里历云发钟台，加 v4 實測的丑、凶）", () => {
    const covered = new Set(PROTECTED_TERMS.map((t) => t.char));
    const missing = PITFALL_CHARS.filter((c) => !covered.has(c));
    expect(missing).toEqual([]);
  });
  it("term 不重複，且都含有所屬的易錯字", () => {
    const terms = PROTECTED_TERMS.map((t) => t.term);
    expect(new Set(terms).size).toBe(terms.length);
    const bad = PROTECTED_TERMS.filter((t) => !t.term.includes(t.char)).map((t) => t.term);
    expect(bad).toEqual([]);
  });
  it("每筆都有理由、至少一個正例與一個反例", () => {
    const bad = PROTECTED_TERMS.filter((t) => t.why.trim() === "" || t.pos.length === 0 || t.neg.length === 0).map((t) => t.term);
    expect(bad).toEqual([]);
  });
});

for (const char of PITFALL_CHARS) {
  describe(`${char}`, () => {
    const terms = PROTECTED_TERMS.filter((t) => t.char === char);
    for (const t of terms) {
      describe(`${char}：${t.term}（${t.kind}）`, () => {
        it("正例：保護生效的語境轉出期望", () => {
          for (const [input, expected] of t.pos) {
            expect(input, `正例要含 ${t.term}`).toContain(t.term);
            expect(toTraditional(input)).toBe(expected);
          }
        });
        it("反例：同一字在別的語境照常轉換，且反例不含該詞", () => {
          for (const [input, expected] of t.neg) {
            if (t.term.length > 1) expect(input, `反例不可含 ${t.term}`).not.toContain(t.term);
            // 單字保護（凶）：反例是「更長的字典詞優先」，轉出來不該再含那個字
            else expect(expected, `單字保護的反例要轉掉 ${t.term}`).not.toContain(t.term);
            expect(toTraditional(input)).toBe(expected);
          }
        });
        it(t.kind === "fix" ? "必要性：不保護就會轉錯（否則這筆該改成 pin 或刪除）" : "釘住：不保護時 OpenCC 本來就轉對（否則這筆其實是 fix）", () => {
          const wrong = t.pos.filter(([input, expected]) => toTraditionalUnprotected(input) !== expected);
          if (t.kind === "fix") expect(wrong.length, `${t.term} 不保護也轉對了`).toBeGreaterThan(0);
          else expect(wrong, `${t.term} 不保護就轉錯，應標 fix`).toEqual([]);
        });
      });
    }
  });
}

describe("轉換器本身", () => {
  it("標點與英數原樣通過", () => {
    expect(toTraditional("ABC 123，。「」（）— 紫微斗数 命宫")).toBe("ABC 123，。「」（）— 紫微斗數 命宮");
  });
  it("不做詞彙層轉換（软件→軟體 之類）：只轉字形與台灣異體字，不改詞", () => {
    // 斷語是命理文字，詞彙替換可能改壞術語；台灣用語的命理差異（宮名等）走 domain 的具名設定。
    expect(toTraditional("软件")).toBe("軟件");
    expect(toTraditional("信息")).toBe("信息");
  });
  it("台灣異體字：里→裡、着→著", () => {
    expect(toTraditional("心里")).toBe("心裡");
    expect(toTraditional("跟着")).toBe("跟著");
  });
});
