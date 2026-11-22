// 輔煞星容易錯的邊界。全量正確性由 `pnpm baseline diff --suite natal@aux` 把關；這裡釘住口訣的方向、辛年魁鉞修正與分類。
import { STARS } from "@ziwei/domain";
import { describe, expect, it } from "vitest";
import { AUX_STAR_IDS, auxUpstream, placeAux } from "../src/chart/index.ts";

// 宮序以寅為 0：卯1 辰2 巳3 午4 未5 申6 酉7 戌8 亥9 子10 丑11；天干甲=0；地支子=0
const [KIA, , , , , , , XIN, REN] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

describe("輔煞星安星", () => {
  it("左輔右弼：正月左輔在辰、右弼在戌，逐月左輔順行、右弼逆行", () => {
    const m1 = placeAux(1, 0, KIA, 0).order;
    expect([m1.zuofu, m1.youbi]).toEqual([2, 8]);
    const m5 = placeAux(5, 0, KIA, 0).order;
    expect([m5.zuofu, m5.youbi]).toEqual([6, 4]);
    // 13 月（閏月口徑往後挪）繞回正月
    expect(placeAux(13, 0, KIA, 0).order.zuofu).toBe(2);
  });
  it("文昌文曲：子時昌在戌、曲在辰；亥時昌在卯、曲在寅（逆順相反）", () => {
    const zi = placeAux(1, 0, KIA, 0).order;
    expect([zi.wenchang, zi.wenqu]).toEqual([8, 2]);
    const hai = placeAux(1, 11, KIA, 0).order;
    expect([hai.wenchang, hai.wenqu]).toEqual([mod12(8 - 11), mod12(2 + 11)]);
  });
  it("地空地劫：子時空在亥、劫在亥；午時空在巳、劫在巳對面", () => {
    expect(placeAux(1, 0, KIA, 0).order).toMatchObject({ dikong: 9, dijie: 9 });
    expect(placeAux(1, 6, KIA, 0).order).toMatchObject({ dikong: 3, dijie: 3 });
    expect(placeAux(1, 1, KIA, 0).order).toMatchObject({ dikong: 8, dijie: 10 });
  });
  it("祿存羊陀：甲祿在寅、羊在卯、陀在丑；癸祿在子、羊在丑、陀在亥（繞圈）", () => {
    expect(placeAux(1, 0, KIA, 0).order).toMatchObject({ lucun: 0, qingyang: 1, tuoluo: 11 });
    expect(placeAux(1, 0, 9, 0).order).toMatchObject({ lucun: 10, qingyang: 11, tuoluo: 9 });
  });
  it("天馬：寅午戌在申、申子辰在寅、巳酉丑在亥、亥卯未在巳", () => {
    expect(placeAux(1, 0, KIA, 2).order.tianma).toBe(6);
    expect(placeAux(1, 0, KIA, 0).order.tianma).toBe(0);
    expect(placeAux(1, 0, KIA, 5).order.tianma).toBe(9);
    expect(placeAux(1, 0, KIA, 11).order.tianma).toBe(3);
  });
  it("火鈴：申子辰年子時火在寅、鈴在戌；亥卯未年酉起火、戌起鈴，再順數時辰", () => {
    expect(placeAux(1, 0, KIA, 0).order).toMatchObject({ huoxing: 0, lingxing: 8 });
    expect(placeAux(1, 3, KIA, 11).order).toMatchObject({ huoxing: mod12(7 + 3), lingxing: mod12(8 + 3) });
  });
});

describe("天魁天鉞（上游修正）", () => {
  it("辛年上游魁在寅、鉞在午（與 iztro 的魁午鉞寅相反）", () => {
    expect(placeAux(1, 0, XIN, 7).order).toMatchObject({ tiankui: 0, tianyue: 4 });
  });
  it("辛年以外與 iztro 口訣一致：甲丑未、乙子申、丙亥酉、壬卯巳", () => {
    expect(placeAux(1, 0, KIA, 0).order).toMatchObject({ tiankui: 11, tianyue: 5 });
    expect(placeAux(1, 0, 1, 0).order).toMatchObject({ tiankui: 10, tianyue: 6 });
    expect(placeAux(1, 0, 2, 0).order).toMatchObject({ tiankui: 9, tianyue: 7 });
    expect(placeAux(1, 0, REN, 0).order).toMatchObject({ tiankui: 1, tianyue: 3 });
  });
  it("辛年被搬動的魁鉞排在同宮 push 順序的最後（上游先安後搬）", () => {
    // 辛酉年：祿在酉（order 7）；魁搬到寅、鉞搬到午；找一個同宮有其他輔星的時辰檢查順序
    for (let h = 0; h < 12; h++) {
      for (const p of placeAux(1, h, XIN, 9).palaces) {
        const kyIdx = p.findIndex((s) => s === "tiankui" || s === "tianyue");
        if (kyIdx >= 0) expect(p.slice(kyIdx).every((s) => s === "tiankui" || s === "tianyue")).toBe(true);
      }
    }
  });
});

describe("結構不變量與分類", () => {
  it("每個月、時、年干、年支：十四顆各出現恰好一次", () => {
    for (let month = 1; month <= 13; month++) for (let h = 0; h < 12; h++) for (let s = 0; s < 10; s++) for (const b of [0, 5, 7, 11]) {
      expect(placeAux(month, h, s, b).palaces.flat().sort()).toEqual([...AUX_STAR_IDS].sort());
    }
  });
  it("分類取自 domain：六煞為 sha，其餘八顆為 lucky", () => {
    const sha = AUX_STAR_IDS.filter((id) => STARS[id].category === "sha").map((id) => auxUpstream(id).name).sort();
    expect(sha).toEqual(["地劫", "地空", "擎羊", "火星", "铃星", "陀罗"].sort());
    expect(AUX_STAR_IDS.filter((id) => STARS[id].category === "lucky")).toHaveLength(8);
  });
  it("不合法的輸入丟錯，不補預設值", () => {
    expect(() => placeAux(0, 0, 0, 0)).toThrow(RangeError);
    expect(() => placeAux(1, 12, 0, 0)).toThrow(RangeError);
    expect(() => placeAux(1, 0, 10, 0)).toThrow(RangeError);
    expect(() => placeAux(1, 0, 0, 12)).toThrow(RangeError);
  });
});

function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}
