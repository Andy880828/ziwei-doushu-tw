// 生年四化：十個天干各四顆，祿權科忌不重複星內容；沒有四化的星上游給空字串（主星與左右昌曲）或不給欄位。
import { describe, expect, it } from "vitest";
import { natalSihua, sihuaUpstream } from "../src/chart/index.ts";

describe("生年四化", () => {
  it("甲：廉貞祿、破軍權、武曲科、太陽忌；癸：破軍祿、巨門權、太陰科、貪狼忌", () => {
    expect(natalSihua(0)).toEqual({ lianzhen: "lu", pojun: "quan", wuqu: "ke", taiyang: "ji" });
    expect(natalSihua(9)).toEqual({ pojun: "lu", jumen: "quan", taiyin: "ke", tanlang: "ji" });
  });
  it("每個天干剛好四顆不同的星", () => {
    for (let s = 0; s < 10; s++) expect(Object.keys(natalSihua(s))).toHaveLength(4);
  });
  it("輸出：有四化給簡體字元；沒有時主星與左右昌曲給空字串、其他星不出現欄位", () => {
    const m = natalSihua(0);
    expect(sihuaUpstream(m, "lianzhen")).toEqual({ siHua: "禄" });
    expect(sihuaUpstream(m, "pojun")).toEqual({ siHua: "权" });
    expect(sihuaUpstream(m, "ziwei")).toEqual({ siHua: "" });
    expect(sihuaUpstream(m, "zuofu")).toEqual({ siHua: "" });
    expect(sihuaUpstream(m, "lucun")).toEqual({});
  });
  it("年干超出範圍丟錯", () => {
    expect(() => natalSihua(10)).toThrow(RangeError);
  });
});
