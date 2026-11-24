// 圖譜檔（P2-3e）的格式：管線的 `kg-compile` 寫、這裡的 loadGraph 讀，兩邊共用同一份型別與編碼函式（單一決定點）。
//
// 檔案＝ MAGIC（4 位元組 "ZWKG"）＋ 表頭長度（uint32 little-endian）＋ 表頭 JSON ＋ 本體 JSON（都是 UTF-8）。
//   - 表頭：格式版本、編譯時事實字典的筆數與摘要、渲染書版本、本體的位元組數與 sha256。
//     載入時字典摘要不符就丟錯：本體裡的條件都是整數事實 id，字典一變 id 就跟著變，用舊檔查會默默查錯。
//   - 本體：GraphBody。所有陣列在編譯期排好序，物件的鍵依固定順序加入，同樣的輸入編碼出逐位元組相同的檔案；
//     檔案裡沒有時間戳記、沒有主機路徑。
// 條件（DNF）一律是整數事實 id：id ≥ 0＝有這個事實，~id（負數）＝沒有（同 render/ 的 compileDnf）。
import { createHash } from "node:crypto";
import type { TopicId } from "@ziwei/domain";
import type { RenderValues, RunExpr, SelectSpec } from "../render/book.ts";

/**
 * 格式版本。2：版面改成「節點」（P2-3e2）——order 的同一個成員可以出現多次、空行模型以節點序號為鍵、
 * 多節點的成員帶佔位條件（placements）；1 的星序重排（starSorted）由節點取代。1 的檔案語意不同，不讀。
 */
export const GRAPH_FORMAT = "ziwei-kg/2" as const;
const MAGIC = [0x5a, 0x57, 0x4b, 0x47] as const; // "ZWKG"

/** 讀本序列的開頭、結尾（空行模型用的哨兵；不會和節點序號撞到） */
export const SEQ_START = 0x7ffffff0;
export const SEQ_END = 0x7ffffff1;

export type NcClass = "none" | "pure" | "mixed";
/** 行的版面角色（對應 pipelines units/scan.ts 的 META）：dep＝內文（內容、渲染行），其餘是結構行 */
export type LineMeta = "dep" | "h1" | "h2" | "h3" | "hr" | "glossary" | "intro" | "quote";
/** 整數 DNF：外層 OR、內層 AND */
export type DnfIds = readonly (readonly number[])[];

export interface GraphHeader {
  format: typeof GRAPH_FORMAT;
  /** 編譯時 @ziwei/knowledge 的事實字典：筆數與 sha256（FACT_NAMES 以換行串接） */
  factCount: number;
  factDigest: string;
  /** 渲染書版本（render/book.ts 的 RenderBook.version） */
  renderBookVersion: 2;
  bodyBytes: number;
  bodySha256: string;
}

export interface GraphSource {
  id: number;
  dataset: string;
  releaseTag: string;
  /** SPDX */
  license: string;
  /** 對外頁面要顯示的來源標註 */
  attribution: string;
}

/** 去倪師版本（只收 review_status = approved 的；dropped＝刪掉倪師內容後沒有實質內容，關閉時整行移除） */
export type UnitVariant = { dropped: true } | { dropped: false; textS: string; textT: string; license: string };

/** 內容單元與結構單元（渲染單元不存文字，見 GraphGenerator） */
export interface GraphUnit {
  id: number;
  klass: "content" | "structure";
  meta: LineMeta;
  nc: NcClass;
  license: string;
  source: number;
  textS: string;
  textT: string;
  variant?: UnitVariant;
  /** 〔词义〕名詞解釋觸發的術語（terms 的索引，依行內順序）；沒有＝不觸發 */
  triggers?: readonly number[];
  /** 〔词义〕行本身解釋的術語（terms 的索引） */
  glossTerms?: readonly number[];
}

/** 槽位（同 render/book.ts 的 SlotExpr，但 switch 的條件是整數 DNF） */
export type GraphSlot =
  | { kind: "const"; value: string }
  | { kind: "switch"; cases: readonly { when: DnfIds; value: string }[] }
  | { kind: "run"; run: RunExpr };

/** 渲染產生器的去倪師版本：parts 換成草稿的固定文字，slots 取原產生器第 slotIdx[i] 個槽位 */
export type GeneratorVariant = { dropped: true } | { dropped: false; parts: readonly string[]; slotIdx: readonly number[]; license: string };

/** 渲染行觸發的術語：整個產生器相同（const），或依渲染出的簡體行決定（byText；不在表裡＝不觸發） */
export type GeneratorTriggers = { const: readonly number[] } | { byText: readonly (readonly [string, readonly number[]])[] };

export interface GraphGenerator {
  id: number;
  family: string;
  topic: TopicId;
  parts: readonly string[];
  slots: readonly GraphSlot[];
  presence: DnfIds;
  select?: SelectSpec;
  nc: NcClass;
  license: string;
  source: number;
  triggers?: GeneratorTriggers;
  variant?: GeneratorVariant;
}

/** 清單選句的規則：item＝內容單元 id 或 -產生器 id。natural：自然條件成立而且排在前面、已保留的行數 < cap；depends：依附成員至少一個保留 */
export interface GraphSelectRule {
  item: number;
  rank: number;
  cap: number;
  kind: "natural" | "depends";
  /** 內容單元的自然條件；渲染產生器的自然條件就是它的 presence，不重複存 */
  natural?: DnfIds;
  depends?: readonly number[];
}

export interface GraphSelectGroup {
  key: string;
  /** 組內固定的先後次序（成員鍵） */
  members: readonly number[];
  rules: readonly GraphSelectRule[];
}

/**
 * 版面節點的佔位條件（P2-3e2，由全量讀本求出）：
 *   fact＝這個事實成立（整數事實 id）；member＝這個成員（內容／結構單元 id、-產生器 id）在讀本裡出現；
 *   兩者都沒有＝成員出現就佔這個節點；fallback＝只在這個成員的其他節點都不成立時才用：編譯時找不到條件（manifest 的 notes 有記），
 *   或次序分裂的另一種先後（另一個節點掛著區分條件）。
 * 例：三方四正的「✦ **天钺**：…」依「天钺在哪一個角色宮」掛在本宮、三合或對宮的區塊下，條件是 t.<主題>.<角色>.star.tianyue；
 *     雙星同宮段重複列出的核心論斷，第二個節點的條件是那個段的 h2 出現；
 *     love【经典出处】的火星條在辛年排在天魁條之前（年干事實），其他年干落到天魁條之後的 fallback 節點。
 */
export interface GraphPlacement {
  node: number;
  fact?: number;
  member?: number;
  fallback?: true;
}

export interface GraphTopic {
  /** 內容單元的出現條件（不含交給選句的單元）：[單元 id, DNF] */
  rules: readonly (readonly [number, DnfIds])[];
  select: readonly GraphSelectGroup[];
  /** 結構單元（〔词义〕以外）：[結構單元 id, 錨點成員鍵]；任一錨點出現，結構單元就出現 */
  anchors: readonly (readonly [number, readonly number[]])[];
  /** 〔词义〕：[術語序列（terms 的索引）, 〔词义〕單元 id] */
  glossLines: readonly (readonly [readonly number[], number])[];
  /**
   * 版面節點由前到後，值是該節點的成員鍵（內容／結構單元 id、-產生器 id）；節點序號＝陣列索引。
   * 同一個成員可以有多個節點：資料集裡同一行會依命盤落在不同位置（三方四正的星曜行依落宮掛在不同區塊、
   * 四化行依化星所在的角色宮與宮內星序排），也會在同一份讀本出現兩次（--- 分隔線、雙星同宮段重複的核心論斷）。
   */
  order: readonly number[];
  /** 有多個節點、或節點有條件的成員：[成員鍵, 佔位]。沒列的成員在 order 裡只有一個節點，出現就佔它 */
  placements?: readonly (readonly [number, readonly GraphPlacement[]])[];
  /** 空行模型（以節點序號為鍵；開頭是 SEQ_START）：前一個節點 → 最常見的空行數（只列非 0 的）；（前, 後）→ 空行數（只列和前一個節點預設不同的） */
  blankAfter: readonly (readonly [number, number])[];
  blankPairs: readonly (readonly [number, number, number])[];
  /**
   * 段落切點（節點序號對）：這兩個節點之間沒有空行也是兩段，資料集在這裡接過〔词义〕
   * （例：「关键推导」的〔倪师断法·应期〕行後面接〔词义〕，下一行「（古籍格局属文学化表述…）」緊接著，不空行）。
   * 省略＝沒有（段落只由空行切開）。
   */
  paraBreaks?: readonly (readonly [number, number])[];
}

export interface GraphBody {
  sources: readonly GraphSource[];
  /** 〔词义〕的術語表 */
  terms: readonly string[];
  /** 一個〔词义〕最多解釋幾個術語（編譯時的 GLOSS_MAX_TERMS；載入時與程式碼不同就拒絕） */
  glossMaxTerms: number;
  units: readonly GraphUnit[];
  render: { values: RenderValues; generators: readonly GraphGenerator[] };
  /** 渲染用到的每個簡體字串 → 繁體（編譯期以 @ziwei/zh 的 toTraditional 轉換；依簡體排序） */
  traditional: readonly (readonly [string, string])[];
  topics: Readonly<Record<TopicId, GraphTopic>>;
}

const sha256 = (b: Uint8Array): string => createHash("sha256").update(b).digest("hex");

/** 編碼：表頭的本體摘要在這裡算，呼叫端只給字典資訊與本體。 */
export function encodeGraph(fact: { count: number; digest: string }, body: GraphBody): Uint8Array {
  const bodyBytes = new TextEncoder().encode(JSON.stringify(body));
  const header: GraphHeader = { format: GRAPH_FORMAT, factCount: fact.count, factDigest: fact.digest, renderBookVersion: 2, bodyBytes: bodyBytes.length, bodySha256: sha256(bodyBytes) };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + headerBytes.length + bodyBytes.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  out.set(bodyBytes, 8 + headerBytes.length);
  return out;
}

/** 解碼表頭並檢查本體摘要；字典摘要的比對在 loadGraph（這裡只拆檔）。 */
export function decodeGraph(bytes: Uint8Array): { header: GraphHeader; body: GraphBody } {
  if (bytes.length < 8 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error("不是圖譜檔（開頭不是 ZWKG）");
  const hl = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  if (8 + hl > bytes.length) throw new Error(`圖譜檔被截斷：表頭長度 ${hl} 超過檔案大小 ${bytes.length}`);
  const dec = new TextDecoder("utf-8", { fatal: true });
  const header = JSON.parse(dec.decode(bytes.subarray(8, 8 + hl))) as GraphHeader;
  if (header.format !== GRAPH_FORMAT) throw new Error(`圖譜檔格式不支援：${String(header.format)}（這版只讀 ${GRAPH_FORMAT}）`);
  const body = bytes.subarray(8 + hl);
  if (body.length !== header.bodyBytes) throw new Error(`圖譜檔本體長度 ${body.length} ≠ 表頭記載的 ${header.bodyBytes}（檔案被截斷或附加了資料）`);
  const got = sha256(body);
  if (got !== header.bodySha256) throw new Error(`圖譜檔本體摘要不符：表頭 ${header.bodySha256.slice(0, 12)}…，實際 ${got.slice(0, 12)}…（檔案損壞）`);
  return { header, body: JSON.parse(dec.decode(body)) as GraphBody };
}
