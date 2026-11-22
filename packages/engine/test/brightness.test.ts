// 亮度的邊界。全量正確性由 `pnpm baseline diff --suite natal@brightness` 把關；
// 這裡釘住：無亮度與「平」要分得開、粗分對應、上游補上的星不查表。
import { BRIGHTNESSES, BRIGHTNESS_TONES, STARS } from "@ziwei/domain";
import { describe, expect, it } from "vitest";
import { BRIGHTNESS_STAR_IDS, BRIGHTNESS_TONE_OF, brightnessOf, brightnessUpstream } from "../src/chart/index.ts";

describe("亮度表", () => {
  it("紫微在丑（子=0 → 丑=1）是廟、在寅旺、在子是平；天機在子廟、在丑陷", () => {
    expect(brightnessUpstream("ziwei", 1)).toEqual({ brightness: "bright", brightnessRaw: "庙" });
    expect(brightnessUpstream("ziwei", 2)).toEqual({ brightness: "bright", brightnessRaw: "旺" });
    expect(brightnessUpstream("ziwei", 0)).toEqual({ brightness: "normal", brightnessRaw: "平" });
    expect(brightnessOf("tianji", 1)?.id).toBe("xian");
  });
  it("沒有亮度（不是 0、不是平）：劫煞龍德不查表、表內留白的宮也沒有", () => {
    expect(brightnessUpstream("jiesha", 0)).toEqual({});
    expect(brightnessUpstream("longde", 0)).toEqual({});
    expect(brightnessUpstream("taifu", 0)).toEqual({});
    expect(brightnessOf("lucun", 1)).toBeUndefined(); // 祿存在丑留白，子是廟
  });
  it("粗分：廟旺 bright、不陷 dim、得利平 normal；七級都有對應且指向 domain 的粗分", () => {
    expect(Object.keys(BRIGHTNESS_TONE_OF).sort()).toEqual(BRIGHTNESSES.map((b) => b.id).sort());
    for (const t of Object.values(BRIGHTNESS_TONE_OF)) expect(BRIGHTNESS_TONES.map((x) => x.id)).toContain(t);
    expect(BRIGHTNESS_TONE_OF).toMatchObject({ miao: "bright", wang: "bright", bu: "dim", xian: "dim", de: "normal", li: "normal", ping: "normal" });
  });
  it("宮支超出範圍丟錯；表內的星都是 domain 的星", () => {
    expect(() => brightnessOf("ziwei", 12)).toThrow(RangeError);
    for (const id of BRIGHTNESS_STAR_IDS) expect(STARS[id]).toBeDefined();
    expect(BRIGHTNESS_STAR_IDS.length).toBeGreaterThan(50);
  });
});
