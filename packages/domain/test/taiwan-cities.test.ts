// 台灣城市表：數量、範圍、id 不重複、每筆都有來源。
import { describe, expect, it } from "vitest";
import { TAIWAN_CITIES, taiwanCityById } from "../src/index.ts";

// 22 個直轄市與縣市（內政部的行政區劃：6 直轄市、3 市、13 縣）
const EXPECTED_NAMES = ["臺北市", "新北市", "桃園市", "臺中市", "臺南市", "高雄市", "基隆市", "新竹市", "嘉義市", "新竹縣", "苗栗縣", "彰化縣", "南投縣", "雲林縣", "嘉義縣", "屏東縣", "宜蘭縣", "花蓮縣", "臺東縣", "澎湖縣", "金門縣", "連江縣"];

describe("台灣城市表", () => {
  it("剛好是 22 個直轄市與縣市，名稱不重不漏、id 不重複", () => {
    expect(TAIWAN_CITIES.length).toBe(22);
    expect([...TAIWAN_CITIES.map((c) => c.name)].sort()).toEqual([...EXPECTED_NAMES].sort());
    expect(new Set(TAIWAN_CITIES.map((c) => c.id)).size).toBe(22);
  });
  it("經緯度都在台灣的範圍內（含金門、馬祖、澎湖）", () => {
    for (const c of TAIWAN_CITIES) {
      expect(c.longitude, c.name).toBeGreaterThan(118.1);
      expect(c.longitude, c.name).toBeLessThan(122.0);
      expect(c.latitude, c.name).toBeGreaterThan(21.9);
      expect(c.latitude, c.name).toBeLessThan(26.4);
    }
    // 離島的位置各自落在對的地方，順便抓經緯度對調
    expect(taiwanCityById("kinmen")!.longitude).toBeLessThan(118.5);
    expect(taiwanCityById("lienchiang")!.latitude).toBeGreaterThan(25.9);
    expect(taiwanCityById("penghu")!.longitude).toBeGreaterThan(119.3);
    expect(taiwanCityById("penghu")!.longitude).toBeLessThan(119.8);
    // 本島的縣市在東經 120 度以東
    for (const c of TAIWAN_CITIES) if (!["kinmen", "lienchiang", "penghu"].includes(c.id)) expect(c.longitude, c.name).toBeGreaterThan(120);
  });
  it("每筆都有可查的來源", () => {
    for (const c of TAIWAN_CITIES) {
      expect(c.source.url, c.name).toMatch(/^https:\/\//);
      expect(c.source.note.length, c.name).toBeGreaterThan(0);
    }
  });
  it("查不到的 id 回 undefined，不補預設城市", () => {
    expect(taiwanCityById("taipei")?.name).toBe("臺北市");
    expect(taiwanCityById("tokyo")).toBeUndefined();
  });
});
