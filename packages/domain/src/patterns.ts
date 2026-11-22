// 格局列舉：《紫微斗數全書》卷一的格表（序號、繁體名、status）。全 repo 唯一決定點。
//
// 原書卷一共四張格表：定貴局 27、定富局 6、定貧賤局 8、定雜局 8。前三張以「命盤」為命中單位，定義在這裡；
// 定雜局以運限為單位，定義在 patterns-dingza.ts。主格局（上游 detectPatterns）的列舉之後也接在本檔。
// 注文與判讀口徑屬知識單元（另帶 license／source），不在這裡；name 是預設繁體名，上游簡體名只出現在差分候選檔。
//
// status 沿用上游的三分法：
//   derivable   照原文可實現，且安星法上存在正例；
//   unreachable 照字面直譯在安星法上不可能成立（不是罕見，是永不可能）——沒有偵測器；
//   disputed    注文歧義、歷代注家無定解，按上游選定的一種讀法實現。

export const GE_STATUSES = ["derivable", "unreachable", "disputed"] as const;
export type GeStatus = (typeof GE_STATUSES)[number];

/** 以命盤為命中單位的三張格表 */
export const QUANSHU_TABLES = [
  { id: "dinggui", name: "定貴局" },
  { id: "dingfu", name: "定富局" },
  { id: "dingpin", name: "定貧賤局" },
] as const;
export type QuanshuTableId = (typeof QUANSHU_TABLES)[number]["id"];

export interface GeDef {
  /** 原書序號（從 1 起） */
  no: number;
  /** 預設繁體名 */
  name: string;
  status: GeStatus;
}

export const DING_GUI_GE = [
  { no: 1, name: "日月夾命", status: "derivable" },
  { no: 2, name: "日出扶桑", status: "derivable" },
  { no: 3, name: "月落亥宮", status: "derivable" },
  { no: 4, name: "月生滄海", status: "derivable" },
  { no: 5, name: "輔弼拱主", status: "derivable" },
  { no: 6, name: "君臣慶會", status: "derivable" },
  { no: 7, name: "財印夾祿", status: "unreachable" },
  { no: 8, name: "祿馬佩印", status: "derivable" },
  { no: 9, name: "坐貴向貴", status: "derivable" },
  { no: 10, name: "馬頭帶劍", status: "unreachable" },
  { no: 11, name: "七殺朝斗", status: "derivable" },
  { no: 12, name: "日月並明", status: "disputed" },
  { no: 13, name: "明珠出海", status: "derivable" },
  { no: 14, name: "日月同臨", status: "derivable" },
  { no: 15, name: "刑囚夾印", status: "derivable" },
  { no: 16, name: "科權祿拱", status: "derivable" },
  { no: 17, name: "貪火相逢", status: "derivable" },
  { no: 18, name: "武曲守垣", status: "derivable" },
  { no: 19, name: "府相朝垣", status: "derivable" },
  { no: 20, name: "紫府朝垣", status: "derivable" },
  { no: 21, name: "文星暗拱", status: "unreachable" },
  { no: 22, name: "權祿生逢", status: "derivable" },
  { no: 23, name: "羊刃入廟", status: "derivable" },
  { no: 24, name: "巨機居卯", status: "derivable" },
  { no: 25, name: "明祿暗祿", status: "derivable" },
  { no: 26, name: "科明暗祿", status: "disputed" },
  { no: 27, name: "金輿扶駕", status: "unreachable" },
] as const satisfies readonly GeDef[];

export const DING_FU_GE = [
  { no: 1, name: "財蔭夾印", status: "unreachable" },
  { no: 2, name: "日月夾財", status: "derivable" },
  { no: 3, name: "財祿夾馬", status: "derivable" },
  { no: 4, name: "蔭印拱身", status: "unreachable" },
  { no: 5, name: "日月照璧", status: "derivable" },
  { no: 6, name: "金燦光輝", status: "derivable" },
] as const satisfies readonly GeDef[];

export const DING_PIN_GE = [
  { no: 1, name: "生不逢時", status: "derivable" },
  { no: 2, name: "祿逢兩殺", status: "derivable" },
  { no: 3, name: "馬落空亡", status: "disputed" },
  { no: 4, name: "日月藏輝", status: "disputed" },
  { no: 5, name: "財與囚仇", status: "derivable" },
  { no: 6, name: "一生孤貧", status: "derivable" },
  { no: 7, name: "君子在野", status: "disputed" },
  { no: 8, name: "兩重華蓋", status: "derivable" },
] as const satisfies readonly GeDef[];

/** 各格表的條目，以表 id 取用 */
export const QUANSHU_GE = { dinggui: DING_GUI_GE, dingfu: DING_FU_GE, dingpin: DING_PIN_GE } as const satisfies Record<QuanshuTableId, readonly GeDef[]>;

type Judgeable<T extends readonly GeDef[]> = Extract<T[number], { status: "derivable" | "disputed" }>["no"];
/** 有偵測器的條目序號（不含 unreachable）。引擎以 Record<…No, 偵測器> 實作，漏一條或多一條都是型別錯誤。 */
export type DingGuiNo = Judgeable<typeof DING_GUI_GE>;
export type DingFuNo = Judgeable<typeof DING_FU_GE>;
export type DingPinNo = Judgeable<typeof DING_PIN_GE>;
