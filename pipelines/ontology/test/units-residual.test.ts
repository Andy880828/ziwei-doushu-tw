// 殘留簡體偵測：正例（真的殘留）要抓到，反例（簡繁同形字在合法語境）不可誤報。
import { describe, expect, it, beforeAll } from "vitest";
import { toTraditional } from "@ziwei/zh";
import { loadResidualDetector, type ResidualDetector } from "../src/units/residual.ts";

let det: ResidualDetector;
beforeAll(async () => {
  det = await loadResidualDetector();
});

describe("殘留簡體偵測", () => {
  it("空跑防護：集合夠大", () => {
    expect(det.simplifiedOnlySize).toBeGreaterThan(1000);
  });
  it("未轉換的簡體字被抓到，並指出位置", () => {
    expect(det.find("紫微后天")).toEqual([{ index: 2, char: "后" }]);
    expect(det.find("财帛宫").map((r) => r.char)).toEqual(["财", "宫"]);
  });
  it("轉換後的術語與詞組不誤報（天干、斗數、咸池、干擾）", () => {
    for (const s of ["天干地支", "紫微斗数", "咸池", "干扰", "以后", "心里", "丑时"]) {
      const t = toTraditional(s);
      expect(det.find(t), `${s} → ${t}`).toEqual([]);
    }
  });
  it("同一個字落在合法詞組之外仍要抓", () => {
    // 「天干」合法，後面獨立的「干」不在任何合法片段內
    expect(det.find("天干，干").map((r) => r.index)).toEqual([3]);
  });
});
