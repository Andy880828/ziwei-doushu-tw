// 渲染層：渲染器不含斷語文字、串列算法對引擎命盤的結果、switch 沒有值時回報而不猜、渲染書與字典不一致時拒絕載入、宮內星序。
// 全量正確性（全部渲染家族對 674,976 盤逐字相等）由 pipelines 的 `v4 render-verify` 把關。
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_LEAP_MONTH_POLICY, STARS, type StarId } from "@ziwei/domain";
import { natalChart, type Ymd } from "@ziwei/engine";
import { FactBits, MAJOR_IDS, STAR_ORDER_BY_STEM, domainNames, extractFacts, prepareBook, renderTopic, selectInList, type RenderBook, type RenderGenerator, type RenderValues } from "../src/index.ts";

const AS_OF: Ymd = { year: 2026, month: 6, day: 1 };
const values: RenderValues = { ...domainNames(), hua: { lu: "<lu>", quan: "<quan>", ke: "<ke>", ji: "<ji>" }, tone: { bright: "<b>", dim: "<d>" }, level: {} };
const book = (generators: RenderGenerator[]): RenderBook => ({ version: 2, values, generators });

describe("渲染器不寫死文字", () => {
  it("src/render/ 的程式碼除了註解與錯誤訊息，不含任何中日韓文字", () => {
    const dir = new URL("../src/render/", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(3);
    const strip = (code: string): string =>
      code.replace(/\/\/.*$/gmu, "").replace(/\/\*[\s\S]*?\*\//gu, "").replace(/new Error\((?:`[^`]*`|"[^"]*")\)/gu, "").replace(/error: `[^`]*`/gu, "");
    // 偵測器自身的正反例：斷語字串會被抓到，錯誤訊息與註解不會
    expect(strip('const a = "三方四正";')).toMatch(/[一-鿿]/u);
    expect(strip(["// 註解", "throw new Error(`錯誤`); x = { error: `沒有值` };"].join(String.fromCharCode(10)))).not.toMatch(/[一-鿿]/u);
    for (const f of files) expect(strip(readFileSync(new URL(f, dir), "utf8")), f).not.toMatch(/[一-鿿]/u);
  });
});

describe("串列：取本宮主星", () => {
  const sample = Array.from({ length: 40 }, (_, d) => natalChart({ year: 1960 + d, month: 1 + (d % 12), day: 1 + ((d * 5) % 28), hourBranchIndex: d % 12, gender: d % 2 ? "female" : "male", leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY }));
  const g: RenderGenerator = {
    id: 1, family: "test", topic: "overview", parts: ["[", "]"], presence: [[]],
    slots: [{ kind: "run", run: { refs: [{ role: "self" }], pick: "major", hua: false, mark: null, sep: "|" } }],
  };
  const prepared = prepareBook(book([g]));
  it("命宮主星（引擎順序）以分隔字相連，空宮是空字串", () => {
    let empty = 0;
    for (const c of sample) {
      const ming = c.palaces.find((p) => p.isMing)!;
      const majors = ming.majors;
      if (majors.length === 0) empty++;
      const bits = new FactBits();
      const f = extractFacts(c, AS_OF);
      bits.load(f, "overview");
      const out = renderTopic(prepared, "overview", bits);
      expect(out).toEqual([{ generator: 1, result: { ok: true, text: `[${majors.map((s: StarId) => STARS[s].upstream).join("|")}]` } }]);
    }
    expect(empty).toBeGreaterThan(0);
  });
});

describe("switch 與出現條件", () => {
  const c = natalChart({ year: 1990, month: 5, day: 15, hourBranchIndex: 6, gender: "male", leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY });
  const bits = new FactBits();
  bits.load(extractFacts(c, AS_OF), "career");
  it("沒有成立的值就回報錯誤，不猜", () => {
    const g: RenderGenerator = { id: 2, family: "t", topic: "career", parts: ["", ""], presence: [[]], slots: [{ kind: "switch", cases: [{ when: [["c.gender.female"]], value: "x" }] }] };
    const [r] = renderTopic(prepareBook(book([g])), "career", bits);
    expect(r!.result.ok).toBe(false);
  });
  it("出現條件不成立就不出行；否定文字依「沒有這個事實」求值", () => {
    const mk = (presence: string[][]): RenderGenerator => ({ id: 3, family: "t", topic: "career", parts: ["ok"], presence, slots: [] });
    expect(renderTopic(prepareBook(book([mk([["c.gender.female"]])])), "career", bits)).toEqual([]);
    expect(renderTopic(prepareBook(book([mk([["!c.gender.female"]])])), "career", bits)).toHaveLength(1);
  });
  it("渲染書引用字典沒有的事實就拒絕載入", () => {
    expect(() => prepareBook(book([{ id: 4, family: "t", topic: "career", parts: ["x"], presence: [["c.no.such.fact"]], slots: [] }]))).toThrow(/字典/u);
  });
});

describe("宮內星序（P2-3b 全量驗證的規則）", () => {
  it("主星在最前；辛年魁鉞移到雜曜前段之後；陰干年截空副截移到後段", () => {
    const jia = STAR_ORDER_BY_STEM[0]!, yi = STAR_ORDER_BY_STEM[1]!, xin = STAR_ORDER_BY_STEM[7]!;
    expect(jia.slice(0, MAJOR_IDS.length)).toEqual([...MAJOR_IDS]);
    expect(xin.indexOf("tiankui")).toBeGreaterThan(jia.indexOf("tiankui"));
    expect(yi.indexOf("jiekong")).toBeGreaterThan(jia.indexOf("jiekong"));
  });
});

describe("清單選句（P2-3d2c）", () => {
  it("同組依次序：前面已保留的行數 < cap 才保留；確定出現的行也佔名額", () => {
    const keep = selectInList([
      { group: "a", rank: 5, cap: 2 },
      { group: "a", rank: 1, cap: null },
      { group: "a", rank: 3, cap: 2 },
      { group: "b", rank: 0, cap: 1 },
      { group: "a", rank: 9, cap: null },
    ]);
    expect(keep).toEqual([false, true, true, true, true]);
  });
  it("同組同次序是錯誤（次序必須是全序）", () => {
    expect(() => selectInList([{ group: "a", rank: 1, cap: 1 }, { group: "a", rank: 1, cap: null }])).toThrow();
  });
  it("帶 select 的產生器在 renderTopic 是候選（帶出 select），不在這裡判上限", () => {
    const c = natalChart({ year: 1990, month: 5, day: 15, hourBranchIndex: 6, gender: "male", leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY });
    const bits = new FactBits();
    bits.load(extractFacts(c, AS_OF), "career");
    const g: RenderGenerator = { id: 9, family: "t", topic: "career", parts: ["x"], presence: [[]], slots: [], select: { group: "1:career", rank: 0, cap: 1 } };
    expect(renderTopic(prepareBook(book([g])), "career", bits)).toEqual([{ generator: 9, result: { ok: true, text: "x" }, select: { group: "1:career", rank: 0, cap: 1 } }]);
    expect(() => prepareBook(book([{ ...g, select: { group: "1:career", rank: 0, cap: 0 } }]))).toThrow();
  });
});

describe("串列：majorHua 只取帶生年四化的主星（P2-3d2c）", () => {
  const sample = Array.from({ length: 40 }, (_, d) => natalChart({ year: 1950 + d, month: 1 + (d % 12), day: 2 + ((d * 3) % 27), hourBranchIndex: (d * 5) % 12, gender: d % 2 ? "female" : "male", leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY }));
  const mk = (pick: "hua" | "majorHua"): RenderGenerator => ({ id: 1, family: "t", topic: "overview", parts: ["", ""], presence: [[]], slots: [{ kind: "run", run: { refs: [{ role: "self" }], pick, hua: false, mark: null, sep: "|" } }] });
  it("與 hua 的差別恰好是非主星", () => {
    const major = new Set<string>(MAJOR_IDS.map((s) => STARS[s].upstream));
    let differ = 0;
    for (const c of sample) {
      const bits = new FactBits();
      bits.load(extractFacts(c, AS_OF), "overview");
      const text = (p: "hua" | "majorHua"): string[] => { const r = renderTopic(prepareBook(book([mk(p)])), "overview", bits)[0]!.result; return r.ok && r.text ? r.text.split("|") : []; };
      const all = text("hua"), maj = text("majorHua");
      expect(maj).toEqual(all.filter((n) => major.has(n)));
      if (maj.length !== all.length) differ++;
    }
    expect(differ).toBeGreaterThan(0);
  });
});
