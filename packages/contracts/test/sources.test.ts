// 來源顯示名稱、授權標示、單元鍵過濾：各自的正反例。
import { describe, expect, it } from "vitest";
import { DATASET_V4_DISPLAY_NAME, SOURCE_DISPLAY_NAMES, UNREGISTERED_SOURCE_LABEL, countUnitKeys, licenseLabel, licenseLabelText, sourceDisplay, stripUnitKeys } from "../src/sources.ts";

describe("來源顯示名稱", () => {
  it("登記過的來源顯示繁體名稱，沒有簡體字與英文", () => {
    const [dataset] = Object.keys(SOURCE_DISPLAY_NAMES);
    expect(sourceDisplay(dataset!)).toEqual({ registered: true, name: DATASET_V4_DISPLAY_NAME });
    expect(DATASET_V4_DISPLAY_NAME).not.toMatch(/[a-z]{4}|数|开|读/);
  });
  it("沒登記的來源標「來源未登記」，不退回原字串", () => {
    const d = sourceDisplay("某個新資料集（Some dataset）");
    expect(d).toEqual({ registered: false, name: UNREGISTERED_SOURCE_LABEL });
    expect(d.name).not.toContain("新資料集");
  });
});

describe("授權標示", () => {
  const text = (nc: "none" | "pure" | "mixed") => licenseLabelText("CC-BY-4.0", nc);
  it("nc none：授權 CC BY 4.0，沒有倪師字樣", () => {
    expect(text("none")).toBe("授權 CC BY 4.0");
    expect(text("none")).not.toMatch(/倪|NC|禁止/);
  });
  it("nc pure：不出現資料集的 CC BY 4.0，標 CC BY-NC-SA 4.0 與禁止商用", () => {
    expect(text("pure")).not.toMatch(/CC BY 4\.0/);
    expect(text("pure")).toContain("CC BY-NC-SA 4.0");
    expect(text("pure")).toContain("禁止商用");
  });
  it("nc mixed：資料集授權與倪師授權分開寫，不是單獨的「授權 CC BY 4.0」", () => {
    expect(text("mixed")).toBe("資料集 CC BY 4.0；內含倪海廈原話，CC BY-NC-SA 4.0／禁止商用");
    expect(text("mixed")).not.toMatch(/^授權 CC BY 4\.0/);
  });
  it("不認得的 SPDX 照原樣、沒有連結", () => {
    const parts = licenseLabel("LicenseRef-x", "none");
    expect(parts.map((p) => p.text).join("")).toBe("授權 LicenseRef-x");
    expect(parts.some((p) => p.url)).toBe(false);
  });
  it("nc 不是 none 時一定帶倪師授權連結", () => {
    for (const nc of ["pure", "mixed"] as const) expect(licenseLabel("CC-BY-4.0", nc).some((p) => p.url?.includes("by-nc-sa"))).toBe(true);
  });
});

describe("單元鍵過濾", () => {
  it("正例：整組括號、頓號串列、單獨的鍵都被拿掉", () => {
    expect(stripUnitKeys("財運平穩（content:11551、content:13428）。")).toBe("財運平穩。");
    expect(stripUnitKeys("見 content:123 與 render:7。")).not.toMatch(/content:|render:/);
    expect(stripUnitKeys("(structure:10, content:2)好")).toBe("好");
    expect(countUnitKeys("a content:1 b render:22 c")).toBe(2);
  });
  it("反例：一般文字不被誤刪", () => {
    for (const t of ["content: 說明", "the content:foo", "xcontent:12", "content:", "結構與 render 的差別", "時間 10:30"]) {
      expect(stripUnitKeys(t), t).toBe(t);
      expect(countUnitKeys(t), t).toBe(0);
    }
  });
  it("長數字不會只吃掉前段", () => {
    expect(countUnitKeys("content:12345678901")).toBe(0);
    expect(stripUnitKeys("content:1234567890")).toBe("");
  });
});
