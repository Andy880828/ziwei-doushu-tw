// 《紫微斗數全書》卷一〈定雜局〉八格的列舉。全 repo 唯一決定點。
// 與前三張格表（定貴局、定富局、定貧賤局）不同：命中單位不是命盤而是運限（大限或流年），
// 所以每格要標 unit。status 沿用上游的分類：derivable＝原文可直接推導，disputed＝原文歧義、取了某種讀法。
// 注文與判讀口徑屬知識單元（另帶 license／source），不在這裡。

import type { TimeLayerId } from "./misc.ts";
import type { GeStatus } from "./patterns.ts";

// 狀態與單位都是既有列舉的子集，不另開一份值清單（單一決定點）。
export type DingZaStatus = Extract<GeStatus, "derivable" | "disputed">;
export type DingZaUnit = Extract<TimeLayerId, "decadal" | "yearly">;

export const DING_ZA_GE = [
  { no: 1, name: "風雲際會", status: "derivable", unit: "decadal" },
  { no: 2, name: "錦上添花", status: "derivable", unit: "decadal" },
  { no: 3, name: "祿衰馬困", status: "derivable", unit: "decadal" },
  { no: 4, name: "衣錦還鄉", status: "disputed", unit: "decadal" },
  { no: 5, name: "步數無依", status: "disputed", unit: "decadal" },
  { no: 6, name: "水上駕星", status: "disputed", unit: "yearly" },
  { no: 7, name: "吉凶相伴", status: "disputed", unit: "decadal" },
  { no: 8, name: "枯木逢春", status: "derivable", unit: "decadal" },
] as const satisfies readonly { no: number; name: string; status: DingZaStatus; unit: DingZaUnit }[];

export type DingZaNo = (typeof DING_ZA_GE)[number]["no"];
