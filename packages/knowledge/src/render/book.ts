// 渲染書（RenderBook）：渲染單元的編譯資料。由 pipelines（`v4 render-induce`）從 kg 產生，P2-3e 併進圖譜檔。
//
// 一個「產生器」對應一個（家族, 主題[, 分拆鍵]）：
//   - parts：家族樣板切開後的固定文字，槽位夾在中間（parts.length = slots.length + 1）。文字全部來自資料，渲染器不寫死任何字。
//   - presence：出現條件（DNF，元素是事實名稱，「!」前綴＝否定）。為真就出現一行，為假就不出現；每個產生器至多一行。
//   - slots：每個槽位怎麼由事實算出值——const（固定值）、switch（每個值一個 DNF，恰好一個成立）、run（星曜串列）。
// 星名、宮名、四化、亮度的字面值放在 values（由管線從 domain 與資料填入），渲染器只查表。
import type { AnyBrightnessId, PalaceId, SihuaId, StarId, TopicId } from "@ziwei/domain";
import type { SingleRoleId } from "../facts/vocabulary.ts";

/** 事實名稱的 DNF：外層 OR、內層 AND；空的外層＝永不成立，含一個空合取＝恆真。 */
export type DnfNames = readonly (readonly string[])[];

/** 星曜串列從哪一宮取。role＝主題相對宮位；palace＝絕對宮位；where＝「局部事實成立的那一宮」（例 shen、cur、branch.yin）。 */
export type RefExpr = { role: SingleRoleId } | { palace: PalaceId } | { where: string };

/**
 * 取哪些星：
 *   major＝本宮主星；eff＝有效主星（空宮時改取對宮，亮度與四化也看對宮）；minor＝主星以外的全部星；
 *   set＝指定集合；hua＝帶生年四化的星（huaOf 限定某一化）；kill＝V4_SHA 加化忌的星；star＝指定的一顆（在該宮才出現）。
 */
export type PickExpr = "major" | "eff" | "minor" | "hua" | "kill" | { set: readonly StarId[] } | { huaOf: SihuaId } | { star: StarId };

export interface RunExpr {
  refs: readonly RefExpr[];
  pick: PickExpr;
  /** 只取第 index 顆（0 起算）；省略＝全部 */
  index?: number;
  /** 星名後面接生年四化（values.hua） */
  hua: boolean;
  /** 亮度標記：tone＝v4 粗分（values.tone），level＝v4 7 級（values.level）；open／close 是括號（資料提供） */
  mark: { by: "tone" | "level"; open: string; close: string } | null;
  /** 星與星之間的分隔字（資料提供） */
  sep: string;
}

export type SlotExpr =
  | { kind: "const"; value: string }
  | { kind: "switch"; cases: readonly { when: DnfNames; value: string }[] }
  | { kind: "run"; run: RunExpr };

export interface RenderGenerator {
  id: number;
  /** 家族鍵（kg.templates.family 再接上頭尾空白），供報告與追查 */
  family: string;
  topic: TopicId;
  parts: readonly string[];
  slots: readonly SlotExpr[];
  presence: DnfNames;
}

export interface RenderValues {
  star: Readonly<Record<StarId, string>>;
  palace: Readonly<Record<PalaceId, string>>;
  hua: Readonly<Record<SihuaId, string>>;
  tone: Readonly<Record<"bright" | "dim", string>>;
  level: Readonly<Partial<Record<AnyBrightnessId, string>>>;
}

export interface RenderBook {
  version: 1;
  values: RenderValues;
  generators: readonly RenderGenerator[];
}
