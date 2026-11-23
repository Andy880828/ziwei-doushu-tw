// P2-4 來源解析與判定的正反例：古籍比對（原文要過門檻、改寫不可過）、繁體轉換口徑（繁體字原樣保留）。
// 上游解析的全量筆數由 `sources verify` 對上游斷言（測試不讀上游 clone，CI 沒有它）。
import { beforeAll, describe, expect, it } from "vitest";
import { buildCorpusIndex, classicsSourceId, coverage } from "../src/sources/classics.ts";
import { scriptDetector, traditionalOnlyChars, type ScriptDetector } from "../src/sources/common.ts";
import { SOURCE_DEFS } from "../src/sources/registry.ts";
import { loadResidualDetector } from "../src/units/residual.ts";

// 維基文庫《紫微斗數全書》卷一〈太微賦〉開頭（繁體底本）
const CORPUS = "斗數至玄至微，理旨難明，雖設問於百篇之中，猶有言而未盡，至如星之分野，各有所屬，壽夭賢愚，富貴貧賤，不可一概論議。";

describe("古籍比對", () => {
  const idx = buildCorpusIndex([CORPUS]);
  it("正例：簡體的原文（上游寫法）→ 覆蓋率 1、判公有領域", () => {
    const c = coverage("斗数至玄至微，理旨难明，虽设问于百篇之中，犹有言而未尽", idx);
    expect(c.ratio).toBe(1);
    expect(classicsSourceId(c)).toBe("classics-pd");
  });
  it("反例：上游的改寫（qs-1-2）→ 判上游 MIT", () => {
    const c = coverage("命宫主星庙旺，主先天优势，做事事半功倍；落陷则主先天劣势，但反主大成", idx);
    expect(c.ratio).toBeLessThan(0.2);
    expect(classicsSourceId(c)).toBe("classics-mit");
  });
  it("反例：原文片段夾在改寫裡，只覆蓋一部分 → 不可判公有領域", () => {
    const c = coverage("斗数至玄至微，所以现代人要用心理学去理解它的每一颗星曜", idx);
    expect(c.ratio).toBeGreaterThan(0);
    expect(classicsSourceId(c)).toBe("classics-mit");
  });
});

describe("繁體轉換口徑", () => {
  let sd: ScriptDetector;
  beforeAll(async () => {
    const r = await loadResidualDetector();
    sd = scriptDetector(r, traditionalOnlyChars(r));
  });
  it("純簡體 → 經 toTraditional", () => {
    expect(sd.convert("紫微斗数")).toEqual({ t: "紫微斗數", script: "simplified" });
  });
  it("純繁體 → 不經 toTraditional（斗不可變鬥）", () => {
    const s = "紫微斗數，天干地支";
    expect(sd.convert(s)).toEqual({ t: s, script: "traditional" });
  });
  it("繁簡混雜（簡體句子裡夾了繁體字）→ 轉換且繁體字原樣保留", () => {
    const r = sd.convert("这一宫看財帛。");
    expect(r.script).toBe("mixed");
    expect(r.t).toBe("這一宮看財帛。");
  });
});

describe("授權登記", () => {
  it("倪師原話與康奈爾筆記整層 NC、不可商用；古籍改寫是 MIT", () => {
    expect(SOURCE_DEFS.tianji.isNc && !SOURCE_DEFS.tianji.commercial).toBe(true);
    expect(SOURCE_DEFS.cornell.isNc && !SOURCE_DEFS.cornell.commercial).toBe(true);
    expect(SOURCE_DEFS["classics-mit"].license).toBe("MIT");
    expect(SOURCE_DEFS["classics-pd"].isNc).toBe(false);
  });
});
