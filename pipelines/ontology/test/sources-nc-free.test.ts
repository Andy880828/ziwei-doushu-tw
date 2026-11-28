// 去倪師草稿的機械檢查（sources/nc-free.ts）：正例要過、反例要紅，而且紅在對的原因。
// 例句的格式照 v4 實際的 mixed 行（kg.units 656、1137、樣板 741）；倪師標記後引號裡的話是自編的
// （偵測靠「倪师说」「倪海厦《天纪》」這些標記，不靠內容）。
import { describe, expect, it } from "vitest";
import { checkDraft, indexSlots, niQuotes, novelRatio, parseIndexedSlots, type DraftTarget } from "../src/sources/nc-free.ts";

const unit = (original: string): DraftTarget => ({ kind: "unit", id: 1, klass: "content", original, lead: "", trail: "" });
const tpl = (original: string): DraftTarget => ({ kind: "template", id: 1, klass: "render", original, lead: "", trail: "" });

const L1137 =
  "天同太阴只在子、午两宫同坐。倪师说「同阴同宫多半性情温和」，「这种人做事讲究稳当，不喜欢冒险」（倪海厦《天纪》第27集15:41），他没有限定宫位；《全书》卷三在「机月同梁作吏人」下注「命在寅申方论，加吉不论」。两说并列。";
const T741 = "你的身宫落**{P}**（{S}{H}（{B}））——事业对你后天的影响最大。倪师说「身宫在{P}的人，心思多半会放在{P}的事上」（倪海厦《天纪》第{N}集{N}:{N}）。";

describe("內容單元", () => {
  it("正例：刪掉倪師片段、其餘逐字保留 → 通過", () => {
    const r = checkDraft(unit(L1137), "天同太阴只在子、午两宫同坐。《全书》卷三在「机月同梁作吏人」下注「命在寅申方论，加吉不论」。", false);
    expect(r.problems).toEqual([]);
  });
  it("反例：留著「倪师」→ 紅（NC 偵測器與禁字）", () => {
    const r = checkDraft(unit(L1137), "天同太阴只在子、午两宫同坐。倪师认为这是吏人格。", false);
    expect(r.ok).toBe(false);
    expect(r.problems.some((p) => p.includes("NC 偵測器"))).toBe(true);
    expect(r.problems.some((p) => p.includes("「倪」"))).toBe(true);
  });
  it("反例：拿掉歸屬但保留倪師原話引文 → 紅", () => {
    const r = checkDraft(unit(L1137), "天同太阴只在子、午两宫同坐，这种人做事讲究稳当，不喜欢冒险。", false);
    expect(r.problems.some((p) => p.includes("倪師引文"))).toBe(true);
  });
  it("反例：自己寫了新斷語 → 新增字詞比例紅", () => {
    const r = checkDraft(unit(L1137), "天同太阴只在子、午两宫同坐。此格之人适合从事金融投资与跨国贸易，晚年大富。", false);
    expect(r.problems.some((p) => p.includes("新增字詞比例"))).toBe(true);
  });
  it("dropped 必須配空草稿；非 dropped 不可空", () => {
    expect(checkDraft(unit(L1137), "", true).ok).toBe(true);
    expect(checkDraft(unit(L1137), "还有字", true).ok).toBe(false);
    expect(checkDraft(unit(L1137), "", false).ok).toBe(false);
  });
  it("內容單元的草稿不可出現槽位記號", () => {
    expect(checkDraft(unit(L1137), "天同太阴只在{P}两宫同坐。", false).problems.some((p) => p.includes("槽位記號"))).toBe(true);
  });
});

describe("樣板槽位", () => {
  it("indexSlots 依序編號", () => {
    expect(indexSlots("{P}与{S*}、{N}")).toBe("{P#1}与{S*#2}、{N#3}");
  });
  it("正例：只隨倪師片段刪掉後面的槽位 → 通過，slot_map 指回原位置", () => {
    const r = checkDraft(tpl(T741), "你的身宫落**{P#1}**（{S#2}{H#3}（{B#4}））——事业对你后天的影响最大。", false);
    expect(r.problems).toEqual([]);
    expect(r.slotMap).toEqual([0, 1, 2, 3]);
    expect(r.draft).toBe("你的身宫落**{P}**（{S}{H}（{B}））——事业对你后天的影响最大。");
  });
  it("反例：換順序、改種類、新增、去掉序號 → 各自紅", () => {
    expect(parseIndexedSlots("{S#2}{P#1}", T741).problems.some((p) => p.includes("順序"))).toBe(true);
    expect(parseIndexedSlots("{S#1}", T741).problems.some((p) => p.includes("種類"))).toBe(true);
    expect(parseIndexedSlots("{P#1}{N#99}", T741).problems.some((p) => p.includes("不存在"))).toBe(true);
    expect(parseIndexedSlots("{P}", T741).problems.some((p) => p.includes("不認得"))).toBe(true);
  });
});

describe("輔助偵測", () => {
  it("niQuotes 只取有倪師標記那一句裡的引文", () => {
    expect(niQuotes(L1137)).toEqual(["同阴同宫多半性情温和", "这种人做事讲究稳当，不喜欢冒险"]);
  });
  it("niQuotes 不把同一句裡的古書引文算成倪師的", () => {
    expect(niQuotes("《全书》说「火铃夹命，性急刑伤」，倪师也讲过这一格。")).toEqual([]);
    expect(niQuotes("倪师引《全书》「不忌七杀相侵，不畏诸凶同度」。")).toEqual([]);
    expect(niQuotes("这一格「偏财来得快去得也快」〔倪海厦《天纪》第5集37:18〕。")).toEqual(["偏财来得快去得也快"]);
  });
  it("novelRatio：兩字詞的頓號串列也算原文（含標點的片段）", () => {
    expect(novelRatio("擎羊、陀罗、火星", "煞星：擎羊、陀罗、火星、铃星")).toBe(0);
  });
  it("novelRatio：原文的子集是 0，全新的句子接近 1", () => {
    expect(novelRatio("天同太阴只在子、午两宫同坐。", L1137)).toBe(0);
    expect(novelRatio("此格之人适合从事金融投资", L1137)).toBeGreaterThan(0.9);
  });
});
