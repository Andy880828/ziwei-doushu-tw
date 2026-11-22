// 主格局（上游 detectPatterns）與《全書》嚴格版合併。
// 範例盤取自 patterns 關卡母體裡每種格名的第一筆命中（1950 年起），另加三張嚴格版取代寬鬆版的盤與兩張隨手挑的女命盤。
// 期望值的產生方式：對每張盤跑上游 39c0abd 的 detectPatterns（經 baseline/upstream.ts patternsView），先斷言它與候選轉換後的
// main 完全相同，再記下引擎的輸出（2026-11-23）。每張盤比完整清單：既是清單內各格的正例，也是其他各格的反例。
// token：寬鬆版「id(星):level」；嚴格版「表#序號>被取代的寬鬆版:level」；後綴「/b加分條數x破格條數」。全量正確性由 `--suite patterns@main` 把關。
import { MAIN_CONDITIONS, MAIN_PATTERNS, type GenderId } from "@ziwei/domain";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { natalChart } from "../src/chart/index.ts";
import { detectMainPatterns, mergeQuanshu, type MainPatternEntry, type MainPatternHit } from "../src/patterns/index.ts";

const UPSTREAM: readonly [string, string[]][] = [
  ["1950-1-1-0-female", ["wuQuQiSha:caution/b1x1", "tianTongTianLiang:good/b0x0", "shiZhongYinYu:excellent/b0x0", "kuiYueTongHui:good"]],
  ["1950-1-1-0-male", ["wuQuQiSha:caution/b1x1", "tianTongTianLiang:good/b0x0", "shiZhongYinYu:excellent/b0x0", "kuiYueTongHui:good"]],
  ["1950-1-1-1-male", ["lingTan:good/b2x1", "wuTan:good/b2x1", "shaPoLang:caution/b1x1", "juRiTongGong:caution/b0x1", "ziWeiRuMing:caution/b0x1", "kongJieJiaMing:caution", "lianShaYang:caution", "tianMaRuMing:neutral", "huaLuRuCai:good", "dingfu#2:good"]],
  ["1950-1-1-10-male", ["jiYueTongLiang:excellent/b2x0", "juRiTongGong:caution/b0x1", "huaKeRuShen:good"]],
  ["1950-1-1-11-male", ["fuXiangChaoYuan:good/b0x1", "wuQuQiSha:good/b1x0", "tianTongTianLiang:neutral/b0x1", "fuBiJiaMing:excellent/b0x0"]],
  ["1950-1-1-2-male", ["jiYueTongLiang:excellent/b2x0", "juRiTongGong:caution/b0x1", "huaKeRuMing:good"]],
  ["1950-1-1-3-male", ["ziFuTongGong:good/b0x1", "lianZhenTianXiang:neutral/b1x0", "jiYueTongLiangSanXing:neutral"]],
  ["1950-1-1-4-male", ["ziFuTongGong:good/b2x0", "wuTan:excellent/b2x0", "shaPoLang:good/b2x0", "lianZhenTianXiang:neutral/b2x0", "fuBiTongHui:good", "kuiYueTongHui:good", "dinggui#11:excellent"]],
  ["1950-1-1-6-male", ["junChenQingHui:excellent/b2x0", "fuXiangChaoYuan:excellent/b2x0", "lingTan:excellent/b2x0", "ziWeiRuMing:excellent/b1x0", "shuangLuChaoYuan:excellent", "luCunShouMing:good", "huaLuRuCai:good", "fuBiTongHui:good", "dinggui#5:excellent"]],
  ["1950-1-1-7-male", ["ziFuTongGong:good/b1x0", "lianZhenTianXiang:neutral/b0x0", "kongJieJiaMing:caution", "tianMaZaiQian:neutral", "dinggui#12:excellent", "dingpin#7:caution"]],
  ["1950-1-1-8-male", ["ziFuTongGong:good/b1x0", "fuXiangChaoYuan:excellent/b1x0", "lingTan:excellent/b2x0", "wuTan:excellent/b1x0", "lianZhenTianXiang:neutral/b0x0", "huaLuRuMing(wuqu):good", "kuiYueTongHui:good"]],
  ["1950-1-1-9-male", ["lingTan:good/b2x1", "wuTan:good/b2x1", "shaPoLang:good/b1x0", "juRiTongGong:caution/b0x1", "lianShaYang:caution", "huaQuanRuGuan:good", "dingpin#6:caution"]],
  ["1950-1-10-9-male", ["lingTan:excellent/b1x0", "shaPoLang:good/b1x0", "wuQuQiSha:excellent/b1x0", "tianTongTianLiang:good/b0x0", "huaLuRuMing(wuqu):good", "lianShaYang:caution", "dinggui#18:excellent"]],
  ["1950-1-14-5-male", ["lingTan:good/b2x1", "wuTan:good/b2x1", "shaPoLang:good/b1x0", "riYueJiaMing:good/b0x1", "juRiTongGong:caution/b0x1", "huaLuRuMing(wuqu):good", "lianShaYang:caution", "dinggui#22:excellent", "dinggui#23:excellent", "dingfu#2:good"]],
  ["1950-1-18-10-male", ["fuXiangChaoYuan:excellent/b1x0", "huoTan:good/b1x1", "fuBiTongHui:good"]],
  ["1950-1-18-5-male", ["juRiTongGong:caution/b0x1", "luCunShouShen:good", "kuiYueTongHui:good"]],
  ["1950-1-2-5-male", ["lingTan:excellent/b1x0", "shaPoLang:good/b1x0", "lianShaYang:caution", "dinggui#15:excellent", "dingpin#1:caution"]],
  ["1950-1-21-2-male", ["riYueTongGong:good/b0x0", "juHuoYang:caution", "tianMaRuMing:neutral", "jiYueTongLiangSanXing:neutral", "fuBiTongHui:good"]],
  ["1950-1-25-0-male", ["wuTan:excellent/b1x0", "shaPoLang:good/b1x0", "dinggui#1>riYueJiaMing:excellent/b2x0", "juRiTongGong:good/b1x0", "huaLuRuMing(wuqu):good", "lianShaYang:caution", "dinggui#22:excellent", "dingfu#2:good"]],
  ["1950-1-3-3-male", ["riYueTongGong:good/b0x1", "jiYueTongLiangSanXing:neutral"]],
  ["1950-1-3-4-male", ["dinggui#19>fuXiangChaoYuan:excellent/b1x0", "lingTan:excellent/b1x0", "riYueTongGong:good/b0x0", "fuBiTongHui:good", "kuiYueTongHui:good", "dingpin#1:caution"]],
  ["1950-1-3-5-male", ["riYueTongGong:good/b0x0", "dinggui#13>mingZhuChuHai:excellent/b0x1", "huaKeRuShen:good", "jiYueTongLiangSanXing:neutral"]],
  ["1950-1-3-6-male", ["shaPoLang:good/b2x0", "riYueTongGong:good/b0x0", "shuangLuChaoYuan:excellent", "luCunShouMing:good", "fuBiTongHui:good", "dinggui#11:excellent", "dinggui#25:excellent"]],
  ["1950-1-4-0-male", ["jiYueTongLiang:excellent/b2x0", "huaKeRuMing:good", "kuiYueTongHui:good", "dinggui#26:excellent"]],
  ["1950-1-4-1-male", ["kongJieJiaMing:caution", "tianMaRuMing:neutral", "jiYueTongLiangSanXing:neutral", "dinggui#2:excellent", "dinggui#3:excellent"]],
  ["1950-1-4-2-male", ["fuXiangChaoYuan:excellent/b1x0", "shuangLuChaoYuan:excellent", "dingpin#5:caution"]],
  ["1950-1-4-3-male", ["lingTan:excellent/b2x0", "wuTan:excellent/b2x0", "shaPoLang:good/b1x0", "juRiTongGong:good/b1x0", "huaQuanRuGuan:good", "dinggui#4:excellent", "dingpin#1:caution", "dingpin#6:caution"]],
  ["1950-1-4-5-male", ["fuXiangChaoYuan:good/b0x1", "riYueJiaMing:excellent/b1x0", "lianShaYang:caution"]],
  ["1950-1-4-6-male", ["luCunShouMing:good", "fuBiTongHui:good", "dingfu#6:good"]],
  ["1950-1-5-2-male", ["jiYueTongLiang:excellent/b2x0", "dingpin#4:caution"]],
  ["1950-1-5-5-male", ["ziFuTongGong:good/b0x0", "lianZhenTianXiang:neutral/b1x0", "huaKeRuMing:good", "jiYueTongLiangSanXing:neutral", "dinggui#23:excellent"]],
  ["1950-1-6-2-male", ["shaPoLang:good/b1x0", "riYueTongGong:good/b0x0", "huaQuanRuGuan:good", "dingfu#5:good"]],
  ["1950-1-6-4-male", ["junChenQingHui:excellent/b2x0", "ziFuTongGong:excellent/b2x0", "fuXiangChaoYuan:excellent/b1x0", "wuTan:excellent/b2x0", "lianZhenTianXiang:neutral/b1x0", "huaLuRuCai:good", "fuBiTongHui:good", "kuiYueTongHui:good", "dinggui#5:excellent", "dinggui#20:excellent"]],
  ["1950-1-6-9-male", ["riYueTongGong:good/b0x0", "dinggui#24:excellent"]],
  ["1950-1-9-5-male", ["riYueTongGong:good/b1x1", "dinggui#14:excellent"]],
  ["1950-10-11-3-male", ["riYueTongGong:good/b1x0", "dinggui#13>mingZhuChuHai:excellent/b1x0", "huaKeRuShen:good", "jiYueTongLiangSanXing:neutral", "changQuZuoMing:good", "kuiYueTongHui:good", "dinggui#9:excellent"]],
  ["1950-2-17-0-male", ["fuXiangChaoYuan:excellent/b0x0", "huoLingJiaMing:caution", "tianMaZaiQian:neutral"]],
  ["1950-2-17-1-male", ["shaPoLang:good/b1x0", "lianShaYang:caution", "huaQuanRuGuan:good", "changQuTongHui:good", "kuiYueTongHui:good", "dinggui#9:excellent"]],
  ["1950-2-17-2-male", ["yangLiangChangLu:excellent/b3x0", "jiYueTongLiang:excellent/b2x0", "shuangLuChaoYuan:excellent", "changQuTongHui:good"]],
  ["1950-2-17-6-male", ["jiYueTongLiang:excellent/b2x0", "wuQuQiSha:caution/b1x1", "tianTongTianLiang:good/b1x0", "huaJiRuMing(tiantong):caution", "yangTuoJiaJi:caution", "huoLingJiaMing:caution", "luCunShouMing:good", "tianMaRuMing:neutral"]],
  ["1950-2-18-9-male", ["riYueTongGong:good/b1x0", "huaJiRuQian(tiantong):caution", "huaLuRuCai:good", "jiYueTongLiangSanXing:neutral", "changQuTongHui:good"]],
  ["1950-2-7-7-male", ["fuXiangChaoYuan:excellent/b1x0", "riYueTongGong:good/b1x1", "shuangLuChaoYuan:excellent/b-x1", "huaLuRuMing(wuqu):good", "luCunShouMing:good", "dingpin#8:caution"]],
  ["1950-3-10-6-male", ["fuXiangChaoYuan:excellent/b2x0", "huoLingJiaMing:caution", "luCunShouMing:good", "tianMaRuMing:neutral", "dinggui#8:excellent"]],
  ["1950-5-26-10-male", ["dinggui#6>junChenQingHui:excellent/b1x0", "huoTan:excellent/b0x0", "shaPoLang:caution/b2x1", "wuQuQiSha:good/b1x0", "tianTongTianLiang:good/b0x0", "ziWeiRuMing:excellent/b1x0", "fuBiTongHui:good", "kuiYueTongHui:good", "dinggui#5:excellent", "dinggui#9:excellent"]],
  ["1950-7-25-9-male", ["ziFuTongGong:good/b0x1", "huoTan:excellent/b1x0", "wuTan:excellent/b1x0", "shaPoLang:good/b1x0", "lianZhenTianXiang:neutral/b0x0", "dinggui#17:excellent"]],
  ["1950-9-12-2-male", ["riYueTongGong:good/b0x0", "dinggui#13>mingZhuChuHai:excellent/b1x1", "changQuJiaMing:excellent", "jiYueTongLiangSanXing:neutral", "fuBiTongHui:good", "kuiYueTongHui:good", "dinggui#9:excellent"]],
  ["1951-10-31-6-male", ["ziFuTongGong:good/b1x0", "lianZhenTianXiang:neutral/b1x0", "shuangLuChaoYuan:excellent/b-x1", "huaLuRuMing(jumen):good", "tianMaRuMing:neutral", "fuBiTongHui:good", "dingpin#2:caution", "dingpin#3:caution"]],
  ["1951-2-6-9-male", ["shaPoLang:good/b0x0", "wuQuQiSha:good/b0x0", "tianTongTianLiang:neutral/b1x1", "tianMaRuMing:neutral", "changQuTongHui:good", "dingpin#1:caution", "dingpin#3:caution"]],
  ["1951-2-7-2-male", ["juRiTongGong:caution/b1x1", "sanQiJiaHui:excellent", "huaLuRuCai:good", "changQuTongHui:good", "dinggui#16:excellent"]],
  ["1951-2-7-6-male", ["lingTan:excellent/b1x0", "shaPoLang:good/b0x0", "lingChangTuoWu:caution"]],
  ["1952-1-27-10-male", ["jiYueTongLiang:good/b2x1", "kuiYueJiaMing:good", "juHuoYang:caution", "huaLuRuCai:good", "fuBiTongHui:good"]],
  ["1953-2-14-2-male", ["juRiTongGong:caution/b1x1", "luCunShouMing:good", "changQuTongHui:good", "keQuanShuangHui:good"]],
  ["1953-2-15-3-male", ["ziFuTongGong:good/b1x1", "lianZhenTianXiang:neutral/b0x0", "tianMaRuMing:neutral", "changQuTongHui:good", "kuiYueTongHui:good", "keQuanShuangHui:good", "dingfu#3:good"]],
  ["1956-2-12-8-male", ["jiYueTongLiang:good/b2x2", "juRiTongGong:caution/b0x1", "sanQiJiaHui:excellent", "huaLuRuMing(tiantong):good", "maTouDaiJian:caution/b0x-", "huaQuanRuGuan:good", "changQuTongHui:good", "dinggui#16:excellent", "dingpin#7:caution"]],
  ["1988-8-8-3-female", ["juRiTongGong:caution/b0x1", "huaJiRuQian(tianji):caution"]],
];

const chartOf = (key: string) => {
  const [y, m, d, h, g] = key.split("-");
  return natalChart({ year: Number(y), month: Number(m), day: Number(d), hourBranchIndex: Number(h), gender: g as GenderId, leapMonthPolicy: "split" });
};
/** 加分與破格的條數（「-」＝沒有這一層）；兩層都沒有時省略 */
const counts = (e: MainPatternEntry): string => (e.bonus === undefined && e.breaking === undefined ? "" : `/b${e.bonus?.length ?? "-"}x${e.breaking?.length ?? "-"}`);
const token = (e: MainPatternEntry): string =>
  (e.kind === "quanshu" ? `${e.quanshu.table}#${e.quanshu.no}${e.replaces ? `>${e.replaces}` : ""}:${e.level}` : `${e.id}${e.star ? `(${e.star})` : ""}:${e.level}`) + counts(e);
/** token 對應的寬鬆版 id（被取代的也算這一格成立） */
const looseIdOf = (t: string): string | undefined => {
  const m = /^(?:[a-z]+#\d+>)?([A-Za-z]+)(?:\(|:)/.exec(t);
  return m && !/^[a-z]+#\d+:/.test(t) ? m[1] : undefined;
};

describe("主格局：與上游逐盤相同", () => {
  it.each(UPSTREAM)("%s", (key, expected) => {
    expect(detectMainPatterns(chartOf(key)).map(token)).toEqual(expected);
  });

  it("每一種主格局在範例裡至少一正一反", () => {
    for (const p of MAIN_PATTERNS) {
      const hits = UPSTREAM.filter(([, ts]) => ts.some((t) => looseIdOf(t) === p.id)).length;
      expect(hits, `${p.id} 沒有正例`).toBeGreaterThan(0);
      expect(hits, `${p.id} 沒有反例`).toBeLessThan(UPSTREAM.length);
    }
  });
});

describe("主格局：條件與宮位", () => {
  it("1950-2-17-6-male：加分、破格、帶星的格名與夾宮", () => {
    const list = detectMainPatterns(chartOf("1950-2-17-6-male"));
    expect(list[0]).toEqual({ kind: "main", id: "jiYueTongLiang", level: "excellent", palaces: ["caibo", "ming", "guanlu"], required: [{ id: "jiYueTongLiangQiRu" }], bonus: [{ id: "zaiHuiChangQu" }, { id: "zaiHuiHuaKe" }], breaking: [] });
    expect(list[1]).toEqual({ kind: "main", id: "wuQuQiSha", level: "caution", palaces: ["fumu"], required: [{ id: "wuShaTongGong" }], bonus: [{ id: "wuQuHuaQuan" }], breaking: [{ id: "wuShaShaDuo" }] });
    expect(list[3]).toEqual({ kind: "main", id: "huaJiRuMing", star: "tiantong", level: "caution", palaces: ["ming"], required: [{ id: "huaJiZuoMing", star: "tiantong" }] });
    expect(list[4]).toEqual({ kind: "main", id: "yangTuoJiaJi", level: "caution", palaces: ["ming", "xiongdi", "fumu"], required: [{ id: "huaJiZuoMingShort" }, { id: "yangTuoFenJuQianHou" }] });
  });
  it("1950-1-1-1-male：殺破狼的宮位只取「第一顆主星」是殺破狼的宮（上游口徑，這張盤是空的）", () => {
    const spl = detectMainPatterns(chartOf("1950-1-1-1-male")).find((e) => e.kind === "main" && e.id === "shaPoLang");
    expect(spl).toEqual({ kind: "main", id: "shaPoLang", level: "caution", palaces: [], required: [{ id: "shaPoLangQiRu" }], bonus: [{ id: "sanFangLuQuan" }], breaking: [{ id: "shaXingGuoZhong" }] });
  });
  it("1950-1-25-0-male：嚴格版日月夾命取代寬鬆版，保留寬鬆版的加分與破格，等級與宮位用嚴格版的", () => {
    const list = detectMainPatterns(chartOf("1950-1-25-0-male"));
    expect(list[2]).toEqual({ kind: "quanshu", quanshu: { table: "dinggui", no: 1 }, level: "excellent", palaces: ["ming"], replaces: "riYueJiaMing", bonus: [{ id: "taiYangMiaoWang" }, { id: "taiYinMiaoWang" }], breaking: [] });
    expect(list.at(-1)).toEqual({ kind: "quanshu", quanshu: { table: "dingfu", no: 2 }, level: "good", palaces: ["ming"] });
  });
});

describe("mergeQuanshu", () => {
  const loose = (id: MainPatternHit["id"], extra: Partial<MainPatternHit> = {}): MainPatternHit => ({ kind: "main", id, level: "good", palaces: ["ming"], required: [], ...extra });
  it("有對應參照的就地取代；沒有的依定貴、定富、定貧賤的順序接在最後", () => {
    const out = mergeQuanshu([loose("fuBiTongHui"), loose("junChenQingHui", { bonus: [{ id: "ziWeiHuaQuan" }], breaking: [] }), loose("kuiYueTongHui")], {
      dinggui: [{ no: 5 }, { no: 6 }],
      dingfu: [{ no: 2 }],
      dingpin: [{ no: 1 }],
    });
    expect(out.map(token)).toEqual(["fuBiTongHui:good", "dinggui#6>junChenQingHui:excellent/b1x0", "kuiYueTongHui:good", "dinggui#5:excellent", "dingfu#2:good", "dingpin#1:caution"]);
    expect(out[1]).toMatchObject({ bonus: [{ id: "ziWeiHuaQuan" }], breaking: [] });
    expect(out[1]).not.toHaveProperty("required");
  });
  it("寬鬆版沒有加分／破格這一層時，嚴格版也不補空陣列", () => {
    const [e] = mergeQuanshu([loose("mingZhuChuHai")], { dinggui: [{ no: 13 }], dingfu: [], dingpin: [] });
    expect(e).toEqual({ kind: "quanshu", quanshu: { table: "dinggui", no: 13 }, level: "excellent", palaces: ["ming"], replaces: "mingZhuChuHai" });
  });
  it("同名但不同條的不取代（馬頭帶箭 ≠〈定貴局〉第 10 條馬頭帶劍）", () => {
    expect(mergeQuanshu([loose("maTouDaiJian")], { dinggui: [{ no: 10 }], dingfu: [], dingpin: [] }).map(token)).toEqual(["maTouDaiJian:good", "dinggui#10:excellent"]);
  });
});

describe("條件標籤沒有死條目", () => {
  it("MAIN_CONDITIONS 的每個 id 都在 main.ts 被用到", () => {
    const src = readFileSync(new URL("../src/patterns/main.ts", import.meta.url), "utf8");
    const ids = Object.keys(MAIN_CONDITIONS);
    expect(ids.length).toBeGreaterThan(100);
    const unused = ids.filter((id) => !new RegExp(`"${id}"`).test(src));
    expect(unused).toEqual([]);
  });
});
