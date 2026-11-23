// 事實層：空宮借星、asOf、字典穩定、v4 亮度表與產生器一致、輸出集合的形狀。
// 全量正確性（同坐行、三方四正行對 674,976 盤逐字相等）由 pipelines/ontology/src/derive/verify-render.ts 把關；
// 這裡釘住不需要資料庫就能驗的性質。
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL_BRIGHTNESSES, BRIGHTNESS_TONES, DEFAULT_LEAP_MONTH_POLICY, PALACES, STAR_IDS, TOPICS, type GenderId, type StarId } from "@ziwei/domain";
import { natalChart, type NatalChart, type Ymd } from "@ziwei/engine";
import {
  FACT_COUNT, FACT_NAMES, V4_BRIGHTNESS_SOURCE, V4_LEVEL_TABLE, V4_TONE_TABLE, comboName, extractFacts, factDictionary, factId, factName,
  type ChartFacts,
} from "../src/index.ts";
import { renderV4BrightnessFile } from "../../../pipelines/ontology/src/derive/v4-brightness-render.ts";

const chart = (year: number, month: number, day: number, hourBranchIndex: number, gender: GenderId = "male"): NatalChart =>
  natalChart({ year, month, day, hourBranchIndex, gender, leapMonthPolicy: DEFAULT_LEAP_MONTH_POLICY });
const AS_OF: Ymd = { year: 2026, month: 6, day: 1 };
const names = (ids: Int32Array): Set<string> => new Set([...ids].map(factName));

/** 一批涵蓋各種主星排列的盤（日期 × 時辰），不靠特定一張盤 */
const SAMPLE: NatalChart[] = [];
for (let d = 0; d < 60; d++) SAMPLE.push(chart(1960 + (d % 50), 1 + (d % 12), 1 + ((d * 7) % 28), d % 12, d % 2 ? "female" : "male"));

describe("有效主星：空宮借對宮", () => {
  it("1990-05-15 午時男：官祿空宮，借夫妻的天機巨門（v4 也這樣寫：「官禄空宫」＋對宮天机、巨门）", () => {
    const c = chart(1990, 5, 15, 6);
    const f = names(extractFacts(c, AS_OF).topics.career);
    expect(f.has("t.career.self.empty")).toBe(true);
    expect(f.has("t.career.self.borrow.tianji+jumen")).toBe(true);
    expect(f.has("t.career.self.effcombo.tianji+jumen")).toBe(true);
    expect(f.has("t.career.self.eff.tianji") && f.has("t.career.self.eff.jumen")).toBe(true);
    expect([...f].some((n) => n.startsWith("t.career.self.combo."))).toBe(false);
    // 借來的星不算落在本宮
    expect(f.has("t.career.self.star.tianji")).toBe(false);
    expect(f.has("t.career.opp.star.tianji")).toBe(true);
  });
  it("每一宮：eff＝本宮主星，空宮時＝對宮主星；只有空宮有 borrow，只有非空宮有 combo", () => {
    let empties = 0;
    for (const c of SAMPLE) {
      const f = names(extractFacts(c, AS_OF).chart);
      for (const p of c.palaces) {
        const own = p.majors;
        const eff = p.isEmpty ? c.palaces[p.borrowedFromOrder!]!.majors : own;
        const got = STAR_IDS.filter((s) => f.has(`p.${p.palace.id}.eff.${s}`));
        expect(got.sort()).toEqual([...eff].sort());
        expect(f.has(`p.${p.palace.id}.empty`)).toBe(p.isEmpty);
        expect(f.has(`p.${p.palace.id}.borrow.${comboName(eff)}`)).toBe(p.isEmpty && eff.length > 0);
        expect(f.has(`p.${p.palace.id}.combo.${comboName(own)}`)).toBe(!p.isEmpty);
        if (p.isEmpty) empties++;
      }
    }
    expect(empties).toBeGreaterThan(100); // 空跑防護：樣本裡真的有空宮
  });
});

describe("asOf：與「現在」有關的事實只隨參數變", () => {
  const c = chart(1990, 5, 15, 6);
  const cur = (f: ChartFacts) => [...names(f.chart)].filter((n) => n.startsWith("c.cur."));
  it("同一張盤、asOf 差十年，目前大限換宮；cur 事實跟著移", () => {
    const a = extractFacts(c, { year: 2026, month: 6, day: 1 });
    const b = extractFacts(c, { year: 2036, month: 6, day: 1 });
    expect(cur(a)).not.toEqual(cur(b));
    const palaceOf = (f: ChartFacts): string => cur(f).find((n) => !n.startsWith("c.cur.start.") && n !== "c.cur.empty" && n !== "c.cur.major")!.slice("c.cur.".length);
    const pa = palaceOf(a), pb = palaceOf(b);
    expect(names(a.chart).has(`p.${pa}.cur`)).toBe(true);
    expect(names(b.chart).has(`p.${pa}.cur`)).toBe(false);
    expect(names(b.chart).has(`p.${pb}.cur`)).toBe(true);
    // 本命事實（不含 cur）完全相同
    const strip = (f: ChartFacts) => [...names(f.chart)].filter((n) => !n.startsWith("c.cur") && !n.endsWith(".cur")).sort();
    expect(strip(a)).toEqual(strip(b));
  });
  it("v4 的口徑：農曆 2026 年算虛歲。1990 年生（農曆庚午）虛歲 37，大限起歲落在 35（土五局）", () => {
    expect(names(extractFacts(c, AS_OF).chart).has("c.cur.start.35")).toBe(true);
  });
  it("asOf 早於出生：沒有目前大限（c.cur.none），任何宮都沒有 cur", () => {
    const f = names(extractFacts(c, { year: 1980, month: 1, day: 1 }).chart);
    expect(f.has("c.cur.none")).toBe(true);
    expect([...f].some((n) => n.endsWith(".cur"))).toBe(false);
  });
  it("同樣的輸入兩次結果相同（不讀時鐘）", () => {
    const x = extractFacts(c, AS_OF), y = extractFacts(c, AS_OF);
    expect([...x.chart].sort()).toEqual([...y.chart].sort());
    for (const t of TOPICS) expect([...x.topics[t.id]].sort()).toEqual([...y.topics[t.id]].sort());
  });
});

describe("字典", () => {
  it("排序、不重複，id＝排序位置，名稱與 id 互逆", () => {
    expect([...FACT_NAMES].sort()).toEqual(FACT_NAMES);
    expect(new Set(FACT_NAMES).size).toBe(FACT_COUNT);
    for (const i of [0, 1, 12345, FACT_COUNT - 1]) expect(factId(factName(i))).toBe(i);
    expect(() => factId("t.career.self.star.notAStar")).toThrow();
  });
  it("摘要釘住：事實增減會改動 id，圖譜（P2-3e）要重新編譯；改了這裡要同時說明為什麼", () => {
    const digest = createHash("sha256").update(FACT_NAMES.join("\n")).digest("hex");
    // P2-3d1：+12 個 c.shamax.branch.<地支>（v4「杀星分散」行以地支列出 shamax 宮），92,146 → 92,158
    // P2-3d2c：+24 個 c.shamax.first／second.<地支>（〔疾厄真法〕並列時只列寅起的前兩宮）；
    //   局部事實 +huamajor（有帶生年四化的主星）與計數集合 kong4（地空地劫旬空截空，eq0–4、ge1–4），各乘上 p.*／t.* 的宮位與角色；
    //   全盤 +c.cur.empty／major、c.luma、c.makong、c.huabranch.<化>.<地支>（48），92,158 → 93,394
    expect({ count: FACT_COUNT, digest }).toEqual({ count: 93394, digest: "053e8f4df4d4a0c40a88be2de0bfcc29e7f63ead8eeda640ef334f782056a417" });
  });
  it("可序列化：JSON 來回後相同", () => {
    const d = factDictionary();
    expect(JSON.parse(JSON.stringify(d))).toEqual({ format: d.format, names: [...FACT_NAMES] });
  });
  it("名稱格式：c./p./t./g. 四類，宮與主題用 domain 的 id", () => {
    const palaceIds = new Set<string>(PALACES.map((p) => p.id));
    const topicIds = new Set<string>(TOPICS.map((t) => t.id));
    for (const n of FACT_NAMES) {
      const [kind, a] = n.split(".");
      expect(["c", "p", "t", "g"]).toContain(kind);
      if (kind === "p") expect(palaceIds.has(a!)).toBe(true);
      if (kind === "t") expect(topicIds.has(a!)).toBe(true);
    }
  });
});

describe("輸出集合", () => {
  it("每組不重複；全盤組只有 c./p./g.，主題組只有自己的 t.<主題>", () => {
    for (const c of SAMPLE.slice(0, 10)) {
      const f = extractFacts(c, AS_OF);
      expect(new Set(f.chart).size).toBe(f.chart.length);
      for (const n of names(f.chart)) expect(/^[cpg]\./.test(n)).toBe(true);
      for (const t of TOPICS) {
        const ids = f.topics[t.id];
        expect(new Set(ids).size).toBe(ids.length);
        for (const n of names(ids)) expect(n.startsWith(`t.${t.id}.`)).toBe(true);
      }
    }
  });
  it("t.<主題>.self 與該主題宮位的 p.<宮> 是同一組局部事實（主題相對座標的定義）", () => {
    const c = SAMPLE[3]!;
    const f = extractFacts(c, AS_OF);
    const chartNames = names(f.chart);
    for (const t of TOPICS) {
      const self = [...names(f.topics[t.id])].filter((n) => n.startsWith(`t.${t.id}.self.`)).map((n) => n.slice(`t.${t.id}.self.`.length)).sort();
      const pal = [...chartNames].filter((n) => n.startsWith(`p.${t.palace}.`)).map((n) => n.slice(`p.${t.palace}.`.length)).sort();
      expect(self).toEqual(pal);
    }
  });
  it("sf 的計數＝本宮、兩個三合、對宮的加總", () => {
    for (const c of SAMPLE.slice(0, 10)) {
      const f = names(extractFacts(c, AS_OF).topics.career);
      const eq = (role: string, set: string) => Number([...f].find((n) => n.startsWith(`t.career.${role}.n.${set}.eq`))!.split(".eq")[1]);
      for (const set of ["sha6", "sha7", "kill", "hua"]) expect(eq("sf", set)).toBe(eq("self", set) + eq("triA", set) + eq("triB", set) + eq("opp", set));
    }
  });
  it("shamax：kill 數最多的宮（並列全算），c.shamax.n／top 記最大值與並列數", () => {
    for (const c of SAMPLE.slice(0, 20)) {
      const f = names(extractFacts(c, AS_OF).chart);
      const kill = (pid: string) => Number([...f].find((n) => n.startsWith(`p.${pid}.n.kill.eq`))!.split(".eq")[1]);
      const max = Math.max(...PALACES.map((p) => kill(p.id)));
      const top = PALACES.filter((p) => kill(p.id) === max).map((p) => p.id);
      expect(PALACES.filter((p) => f.has(`p.${p.id}.shamax`)).map((p) => p.id)).toEqual(max > 0 ? top : []);
      expect(f.has(`c.shamax.n.eq${max}`)).toBe(true);
      if (max > 0) expect(f.has(`c.shamax.top.eq${top.length}`)).toBe(true);
    }
  });
  it("c.shamax.branch：shamax 宮所在的地支，與 p.<宮>.shamax＋p.<宮>.branch 一一對應；最大數 0 時不發", () => {
    for (const c of SAMPLE) {
      const f = names(extractFacts(c, AS_OF).chart);
      const expected = PALACES.filter((p) => f.has(`p.${p.id}.shamax`))
        .map((p) => [...f].find((n) => n.startsWith(`p.${p.id}.branch.`))!.slice(`p.${p.id}.branch.`.length))
        .sort();
      const got = [...f].filter((n) => n.startsWith("c.shamax.branch.")).map((n) => n.slice("c.shamax.branch.".length)).sort();
      expect(got).toEqual(expected);
      if (f.has("c.shamax.n.eq0")) expect(got).toEqual([]);
    }
    expect(SAMPLE.length).toBeGreaterThan(0);
  });
});

describe("v4 亮度表", () => {
  const file = new URL("../src/facts/v4-brightness.generated.ts", import.meta.url);
  it("產出檔＝產生器的渲染（手改任何一格或檔頭都會紅：檔內的表摘要由產生器寫入；表與入庫資料一致由產生器 --check 把關）", () => {
    const text = renderV4BrightnessFile({
      dataset: V4_BRIGHTNESS_SOURCE.dataset,
      releaseTag: V4_BRIGHTNESS_SOURCE.releaseTag,
      license: V4_BRIGHTNESS_SOURCE.license,
      observed: V4_BRIGHTNESS_SOURCE.observed,
      tone: V4_TONE_TABLE,
      level: V4_LEVEL_TABLE,
    });
    expect(readFileSync(file, "utf8")).toBe(text);
  });
  it("帶 CC BY 4.0 來源與產生器路徑", () => {
    expect(V4_BRIGHTNESS_SOURCE.license).toBe("CC-BY-4.0");
    expect(V4_BRIGHTNESS_SOURCE.releaseTag).toMatch(/^v4\./);
    expect(readFileSync(new URL("../../../" + V4_BRIGHTNESS_SOURCE.generator, import.meta.url), "utf8")).toContain("renderV4BrightnessFile");
  });
  it("十四主星 × 12 地支兩張表都滿格，值都是 domain 的 id", () => {
    const tones = new Set<string>(BRIGHTNESS_TONES.map((t) => t.id));
    const levels = new Set<string>([...ALL_BRIGHTNESSES.map((b) => b.id), "unmarked"]);
    let cells = 0;
    for (const [s, row] of Object.entries(V4_TONE_TABLE) as [StarId, readonly (string | null)[]][]) {
      expect(row).toHaveLength(12);
      for (const v of row) { expect(v !== null && tones.has(v)).toBe(true); cells++; }
      for (const v of V4_LEVEL_TABLE[s]!) expect(v !== null && levels.has(v)).toBe(true);
    }
    expect(cells).toBe(168);
  });
  it("7 級的粗分與 v4 自己的粗分表一致（「闲」歸 dim）", () => {
    for (const [s, row] of Object.entries(V4_LEVEL_TABLE) as [StarId, readonly (string | null)[]][]) {
      row.forEach((lv, b) => {
        const tone = ALL_BRIGHTNESSES.find((x) => x.id === lv)?.tone;
        if (tone) expect(`${s}@${b}:${tone}`).toBe(`${s}@${b}:${V4_TONE_TABLE[s]![b]}`);
      });
    }
  });
  it("事實用的是 v4 表，不是上游表：七殺在卯 v4 落陷（上游旺）", () => {
    // P2-3a 主線抽查過的那一格：命宮在卯、武曲七殺同宮
    const c = SAMPLE.concat([chart(1990, 5, 15, 6)]).find((x) => x.palaces.some((p) => p.branch.id === "mao" && p.stars.includes("qisha")));
    expect(c).toBeDefined();
    const p = c!.palaces.find((x) => x.branch.id === "mao" && x.stars.includes("qisha"))!;
    const f = names(extractFacts(c!, AS_OF).chart);
    expect(f.has(`p.${p.palace.id}.v4tone.qisha.dim`)).toBe(true);
    expect(f.has(`p.${p.palace.id}.tone.qisha.bright`)).toBe(true);
  });
});

describe("shamax 並列的前兩宮（P2-3d2c）", () => {
  const BR = ["zi", "chou", "yin", "mao", "chen", "si", "wu", "wei", "shen", "you", "xu", "hai"];
  const fromYin = (b: string): number => (BR.indexOf(b) + 10) % 12;
  it("first＝並列地支中寅起最前的、second＝第二個；沒有並列就沒有 second；最大數 0 時都不發", () => {
    let tied = 0;
    for (const c of SAMPLE) {
      const f = names(extractFacts(c, AS_OF).chart);
      const pick = (p: string): string[] => [...f].filter((n) => n.startsWith(p)).map((n) => n.slice(p.length));
      const set = pick("c.shamax.branch.").sort((a, b) => fromYin(a) - fromYin(b));
      expect(pick("c.shamax.first.")).toEqual(set.slice(0, 1));
      expect(pick("c.shamax.second.")).toEqual(set.slice(1, 2));
      if (set.length > 1) tied++;
    }
    expect(tied).toBeGreaterThan(5);
  });
});

describe("huamajor 與 kong4（P2-3d2c）", () => {
  it("huamajor＝宮內有帶生年四化的主星；kong4＝地空地劫旬空截空的顆數", () => {
    let hm = 0, kong = 0;
    for (const c of SAMPLE) {
      const f = names(extractFacts(c, AS_OF).chart);
      for (const p of c.palaces) {
        const want = p.majors.some((s) => c.sihua[s] !== undefined);
        expect(f.has(`p.${p.palace.id}.huamajor`), `${p.palace.id}`).toBe(want);
        if (want) hm++;
        const k = p.stars.filter((s) => ["dikong", "dijie", "xunkong", "jiekong"].includes(s)).length;
        expect(f.has(`p.${p.palace.id}.n.kong4.eq${k}`)).toBe(true);
        if (k > 0) kong++;
      }
    }
    expect(hm).toBeGreaterThan(0);
    expect(kong).toBeGreaterThan(0);
  });
});

describe("選句行的全盤衍生事實（P2-3d2c）", () => {
  it("c.cur.empty／major 與目前大限宮一致；c.huabranch 與生年四化所在地支一致；c.luma、c.makong 是「同宮」", () => {
    let luma = 0, makong = 0;
    for (const c of SAMPLE) {
      const f = names(extractFacts(c, AS_OF).chart);
      const curPalace = [...f].find((n) => /^p\.[a-z]+\.cur$/u.test(n));
      if (curPalace) {
        const p = c.palaces.find((x) => x.palace.id === curPalace.split(".")[1])!;
        expect(f.has(p.isEmpty ? "c.cur.empty" : "c.cur.major")).toBe(true);
        expect(f.has(p.isEmpty ? "c.cur.major" : "c.cur.empty")).toBe(false);
      }
      for (const p of c.palaces) for (const s of p.stars) {
        const h = c.sihua[s];
        if (h) expect(f.has(`c.huabranch.${h}.${p.branch.id}`)).toBe(true);
      }
      expect([...f].filter((n) => n.startsWith("c.huabranch.")).length).toBe(Object.keys(c.sihua).length);
      const same = (a: (s: string) => boolean): boolean => c.palaces.some((p) => p.stars.includes("tianma") && p.stars.some(a));
      const wantLuma = same((s) => s === "lucun" || c.sihua[s as StarId] === "lu");
      const wantMakong = same((s) => ["dikong", "dijie", "xunkong", "jiekong"].includes(s));
      expect(f.has("c.luma")).toBe(wantLuma);
      expect(f.has("c.makong")).toBe(wantMakong);
      if (wantLuma) luma++;
      if (wantMakong) makong++;
    }
    expect(luma).toBeGreaterThan(0);
    expect(makong).toBeGreaterThan(0);
  });
});
