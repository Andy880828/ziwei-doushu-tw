// 測試用的小圖譜檔：用 @ziwei/knowledge 的 encodeGraph 編出真的圖譜檔格式（真的事實字典摘要），寫進暫存目錄，
// API 子程序以 KNOWLEDGE_GRAPH_PATH 讀它。不依賴 data/（不進版控，CI 上沒有）。
//
// 內容（career 主題，條件全部恆真，任何命盤都查得到）：
//   structure:10 標題（none）
//   content:1    一般斷語（none）     content:2 倪師（pure）
//   content:3    夾倪師、沒有審過的版本（mixed，倪師層關閉時移除）
//   content:4    夾倪師、有審過的去倪師版本（mixed，關閉時換上）
//   render:1     渲染行（none）：與 content:1 同號，守「id 一定要帶類別」
// health 主題只有 content:5（none）；其他主題是空讀本（守「查不到」）。
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOPICS, type TopicId } from "@ziwei/domain";
import { domainNames, encodeGraph, factDictionaryDigest, type GraphBody, type GraphTopic, type GraphUnit, type RenderValues } from "@ziwei/knowledge";

export const FIXTURE_ATTRIBUTION = "來源：測試資料集（CC BY 4.0）";
export const FIXTURE_TEXT = {
  c1: "繁：事業穩定，宜守成",
  c2: "繁：倪師說官祿天相位高無權",
  c3: "繁：古書與倪師都說要挑穩定的平臺",
  c4: "繁：要挑穩定的平臺",
  c4Original: "繁：倪師說要挑穩定的平臺",
  c5: "繁：注意作息",
  s10: "繁：【事業總覽】",
  r1: "繁渲染",
} as const;

const values: RenderValues = { ...domainNames(), hua: { lu: "化禄", quan: "化权", ke: "化科", ji: "化忌" }, tone: { bright: "庙旺", dim: "落陷" }, level: {} };
const unit = (id: number, klass: GraphUnit["klass"], meta: GraphUnit["meta"], nc: GraphUnit["nc"], textT: string, extra: Partial<GraphUnit> = {}): GraphUnit =>
  ({ id, klass, meta, nc, license: "CC-BY-4.0", source: 1, textS: `简${id}`, textT, ...extra });
const emptyTopic: GraphTopic = { rules: [], select: [], anchors: [], glossLines: [], order: [], blankAfter: [], blankPairs: [] };

function body(): GraphBody {
  const topics = Object.fromEntries(TOPICS.map((t) => [t.id, emptyTopic])) as Record<TopicId, GraphTopic>;
  topics.career = { ...emptyTopic, rules: [[1, [[]]], [2, [[]]], [3, [[]]], [4, [[]]]], anchors: [[10, [1, 2, 3, 4]]], order: [10, 1, 2, 3, 4, -1] };
  topics.health = { ...emptyTopic, rules: [[5, [[]]]], order: [5] };
  return {
    sources: [{ id: 1, dataset: "測試資料集", releaseTag: "t1", license: "CC-BY-4.0", attribution: FIXTURE_ATTRIBUTION }],
    terms: [],
    glossMaxTerms: 5,
    units: [
      unit(1, "content", "dep", "none", FIXTURE_TEXT.c1),
      unit(2, "content", "dep", "pure", FIXTURE_TEXT.c2),
      unit(3, "content", "dep", "mixed", FIXTURE_TEXT.c3),
      unit(4, "content", "dep", "mixed", FIXTURE_TEXT.c4Original, { variant: { dropped: false, textS: "简4v", textT: FIXTURE_TEXT.c4, license: "CC-BY-4.0" } }),
      unit(5, "content", "dep", "none", FIXTURE_TEXT.c5),
      unit(10, "structure", "h1", "none", FIXTURE_TEXT.s10),
    ],
    render: { values, generators: [{ id: 1, family: "渲染", topic: "career", parts: ["渲染"], slots: [], presence: [[]], nc: "none", license: "CC-BY-4.0", source: 1 }] },
    traditional: [...new Set([...Object.values(values.star), ...Object.values(values.palace), ...Object.values(values.hua), ...Object.values(values.tone), "渲染"])]
      .sort()
      .map((s) => [s, `繁${s}`]),
    topics,
  };
}

export interface FixtureFiles {
  dir: string;
  /** 正常的圖譜檔 */
  good: string;
  /** 事實字典摘要和程式碼不同（格式、本體摘要都對） */
  mismatch: string;
  /** 不是圖譜檔 */
  garbage: string;
  /** 不存在的路徑 */
  missing: string;
}

let memo: FixtureFiles | null = null;

/** 寫出測試用的圖譜檔（同一個測試程序只寫一次） */
export function knowledgeFixture(): FixtureFiles {
  if (memo) return memo;
  const dir = mkdtempSync(join(tmpdir(), "ziwei-kg-test-"));
  const d = factDictionaryDigest();
  const files: FixtureFiles = { dir, good: join(dir, "good.bin"), mismatch: join(dir, "mismatch.bin"), garbage: join(dir, "garbage.bin"), missing: join(dir, "nope.bin") };
  writeFileSync(files.good, encodeGraph(d, body()));
  writeFileSync(files.mismatch, encodeGraph({ count: d.count, digest: "0".repeat(64) }, body()));
  // 開頭對、表頭是合法 JSON，但格式欄位是哨兵：decodeGraph 的錯誤訊息會原樣帶出它（守「log 不寫檔案內容」）
  const header = new TextEncoder().encode(JSON.stringify({ format: "KG-SENTINEL-CONTENT-9f2" }));
  const garbage = new Uint8Array(8 + header.length);
  garbage.set([0x5a, 0x57, 0x4b, 0x47], 0);
  new DataView(garbage.buffer).setUint32(4, header.length, true);
  garbage.set(header, 8);
  writeFileSync(files.garbage, garbage);
  memo = files;
  return files;
}
