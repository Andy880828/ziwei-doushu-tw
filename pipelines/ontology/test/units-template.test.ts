// 樣板化：遮罩規則的正反例與逆向還原。例句取自 v4 實際的行。
import { describe, expect, it } from "vitest";
import { fill, templatize, templateSlotKinds } from "../src/units/template.ts";
import { familyKey, isCitationNumber, lineKind, renderVerdict } from "../src/units/classify.ts";
import { extractCitations } from "../src/units/citations.ts";

describe("樣板化", () => {
  const cases: [string, string][] = [
    ["*你的仆役宫除主星「天同」外还同坐：地劫、天伤。以下为各组合专属论断（基于倪师 168 主辅煞组合矩阵）：*",
      "*你的{P}除主星「{S}」外还同坐：{S*}。以下为各组合专属论断（基于倪师 {N} 主辅煞组合矩阵）：*"],
    ["▍**官禄三合·命宫 · 命宫**：天机化科（庙旺）、太阴化禄（落陷）", "▍**{P}三合·{P} · {P}**：{S}{H}（{B}）、{S}{H}（{B}）"],
    ["· 〔倪师断法·应期〕当前大限(62-71岁)走【迁移宫】：太阴[陷]；断这十年「命好不如限好」，以限为准 ——《天纪》p05 00:32:58",
      "· 〔倪师断法·应期〕当前大限({N}-{N}岁)走【{P}】：{S}[{B}]；断这十年「命好不如限好」，以限为准 ——《天纪》p{N} {N}:{N}:{N}"],
    ["本宫主星：天梁（庙旺），金四局", "本宫主星：{S}（{B}），{J}"],
    ["你的交友宫逢甲子年", "你的{P}逢{GZ}年"],
    ["天府（得地）、天相（旺）", "{S}（{B}）、{S}（{B}）"],
    ["没有星名的固定句子。", "没有星名的固定句子。"],
    ["", ""],
  ];
  for (const [line, want] of cases) {
    it(want.slice(0, 40) || "（空行）", () => {
      const t = templatize(line);
      expect(t.template).toBe(want);
      expect(t.slots.map((s) => s.kind)).toEqual(templateSlotKinds(t.template));
      expect(fill(t)).toBe(line);
    });
  }

  it("亮度不在括號內不遮", () => {
    expect(templatize("庙旺的星").template).toBe("庙旺的星");
  });

  it("Unicode 十進位數字也算數字（與原型 Python 的 \\d 一致）", () => {
    expect(templatize("共１２颗").template).toBe("共{N}颗");
  });

  it("頭尾空白另存，還原時接回", () => {
    const line = "  天同化权：福星。 \r";
    const t = templatize(line);
    expect(t.lead).toBe("  ");
    expect(t.trail).toBe(" \r");
    expect(fill(t)).toBe(line);
  });

  it("原文含槽位記號或私用區字元時拒絕（還原會不唯一）", () => {
    expect(() => templatize("出现了{S}这种字")).toThrow();
    expect(() => templatize("私用区字元")).toThrow();
  });

  it("槽位對不上時 fill 丟錯", () => {
    const t = templatize("天同化权");
    expect(() => fill({ ...t, slots: [{ kind: "P", value: "x" }, ...t.slots.slice(1)] })).toThrow();
    expect(() => fill({ ...t, slots: [...t.slots, { kind: "S", value: "多" }] })).toThrow();
  });
});

describe("行種類", () => {
  const cases: [string, string][] = [
    ["", "blank"],
    ["**【事业总览】**", "h1"],
    ["## ⚙ 主辅煞组合精细论断（官禄宫实际辅煞）", "h2"],
    ["### ⚠ 「天梁+地劫」 — 煞星冲击", "h3"],
    ["---", "hr"],
    ["〔词义〕入庙/落陷：星的力道", "glossary"],
    ["> 紫微斗数讲究阴阳互见，下方为基于本盘特征的中性提醒，知所警惕方能转危为安。", "quote_intro"],
    ["▸ 《紫微斗数全书》卷二十二宫断语（明清刻本原文·传统流派参考，非倪师断法）：", "colon_intro"],
    ["**关键推导**（倪师断法引擎 · 可回溯《天纪》）：", "colon_intro"],
    ["▍**特殊格局识别**", "subheading"],
    // 反例：粗體開頭但不是整行粗體、也不以「：」結尾
    ["**大限走到有本命四化的宫** — 你当前大限（62–71岁）走的宫位里有本命四化（太阴化禄）。", "text"],
    ["▸ **本盘合参**：官禄本宫【天梁】为体、对宫【太阳】为用", "text"],
    ["*你的官禄宫除主星「天梁」外还同坐：禄存。以下为各组合专属论断（基于倪师 168 主辅煞组合矩阵）：*", "text"],
    ["疾厄宫落于 **申宫**，本位地支对应如下，只作参考：", "text"],
  ];
  for (const [line, want] of cases) {
    it(`${want}：${line.slice(0, 24)}`, () => {
      expect(lineKind(line)).toBe(want);
    });
  }
});

describe("渲染判定", () => {
  it("只有一行的樣板是內容", () => {
    expect(renderVerdict({ template: "{S}在{P}，主当官。", textLines: 1, distinct: [1, 1] }).render).toBe(false);
  });
  it("多行、會變的槽位都是命盤事實 → 渲染", () => {
    expect(renderVerdict({ template: "▍**本宫 · {P}**：{S}（{B}）", textLines: 264, distinct: [12, 14, 2] }).render).toBe(true);
    expect(renderVerdict({ template: "当前大限({N}-{N}岁)走【{P}】", textLines: 70, distinct: [40, 40, 12] }).render).toBe(true);
  });
  it("會變的數字是出處（集數、時間碼）→ 不是命盤事實 → 內容", () => {
    const tpl = "{S}很好（倪海厦《天纪》第{N}集{N}:{N}）";
    expect(isCitationNumber(tpl, 1)).toBe(true);
    expect(isCitationNumber(tpl, 2)).toBe(true);
    expect(isCitationNumber("累计 {N} 颗", 0)).toBe(false);
    expect(renderVerdict({ template: tpl, textLines: 2, distinct: [1, 2, 1, 1] }).render).toBe(false);
  });
  it("家族鍵把星串列收成 {STARS}", () => {
    expect(familyKey("▍**{P}三合·{P} · {P}**：{S}{H}（{B}）、{S}（{B}）")).toBe(familyKey("▍**{P}三合·{P} · {P}**：{S*}"));
  });
});

describe("出處抽取", () => {
  it("《全書》卷次與篇目", () => {
    const [c] = extractCitations("· 《紫微斗数全书·卷二·官禄》禄存条：「禄存会吉文武皆良」");
    expect(c).toMatchObject({ work: "紫微斗数全书", locator: "卷二·官禄", episodes: [], times: [] });
  });
  it("書名號後緊接卷次", () => {
    const [c] = extractCitations("▸ 《紫微斗数全书》卷二十二宫断语（非倪师断法）：");
    expect(c).toMatchObject({ work: "紫微斗数全书", locator: "卷二" });
  });
  it("《天纪》集數與時間碼", () => {
    expect(extractCitations("（倪海厦《天纪》第27集15:41、15:51）")[0]).toMatchObject({ work: "天纪", episodes: [27], times: ["15:41", "15:51"] });
    expect(extractCitations("——《天纪》p13 00:00:35 + p13 00:01:02（h3=天梁在午宫）")[0]).toMatchObject({ work: "天纪", episodes: [13, 13], times: ["00:00:35", "00:01:02"] });
    expect(extractCitations("倪师《天纪》BV1KJsLekEfA_p11 00:58:38 更示")[0]).toMatchObject({ episodes: [11], times: ["00:58:38"] });
  });
  it("沒有書名號就沒有出處", () => {
    expect(extractCitations("天梁在官禄，倪师讲主当官。")).toEqual([]);
  });
});
