// 讀本查詢的共用層：AI 工具（lookup_readings、show_summary）與出處端點都走這裡，
// 「這張盤在這個主題、這個 asOf 查得到哪些單元」只有這一個算法。
//
// 倪師層一律取 ReadyKnowledge.niLayer（全站設定）；呼叫端沒有參數可以改它。
import { readingUnitKey, type ReadingUnitCategory, type SourceUnitResult } from "@ziwei/contracts";
import type { TopicId } from "@ziwei/domain";
import type { NatalChart, Ymd } from "@ziwei/engine";
import { queryChart, type GraphSource, type Reading, type ReadingItem } from "@ziwei/knowledge";
import type { ReadyKnowledge } from "./runtime.ts";

export const keyOf = (item: ReadingItem): string => readingUnitKey(item.category as ReadingUnitCategory, item.id);

export function readingFor(k: ReadyKnowledge, chart: NatalChart, asOf: Ymd, topic: TopicId): Reading {
  return queryChart(k.graph, chart, asOf, topic, { niLayer: k.niLayer });
}

/** 讀本裡的單元，依鍵查。讀本可能含重複項（v4 的重複行），同鍵保留第一個（見 knowledge 的 `Reading.items`） */
export function itemsByKey(r: Reading): Map<string, ReadingItem> {
  const m = new Map<string, ReadingItem>();
  for (const x of r.items) if (!m.has(keyOf(x))) m.set(keyOf(x), x);
  return m;
}

/** 不在讀本裡的鍵（依輸入順序） */
export function unknownKeys(r: Reading, keys: readonly string[]): string[] {
  const m = itemsByKey(r);
  return keys.filter((k) => !m.has(k));
}

function sourceOf(k: ReadyKnowledge, id: number): GraphSource {
  const s = k.graph.sources.find((x) => x.id === id);
  // 載入時沒有檢查 source 一定存在；查不到是圖譜檔的問題，丟錯讓呼叫端回 500 並記 log，不補一個假的來源
  if (!s) throw new Error(`圖譜檔的 sources 沒有 id ${id}`);
  return s;
}

/** 出處端點：每個鍵各自回報。讀本裡有就是 ok（帶內容），沒有就是 unavailable，不因為一個鍵缺席而整包失敗 */
export function sourceResultsOf(k: ReadyKnowledge, r: Reading, keys: readonly string[]): SourceUnitResult[] {
  const m = itemsByKey(r);
  return keys.map((key): SourceUnitResult => {
    const x = m.get(key);
    if (!x) return { key, status: "unavailable" };
    const s = sourceOf(k, x.source);
    return {
      status: "ok",
      key,
      category: x.category,
      text: x.text,
      license: x.license,
      nc: x.nc,
      niContent: x.nc !== "none",
      ncFree: x.ncFree,
      source: { id: s.id, name: s.dataset, attribution: s.attribution, license: s.license },
    };
  });
}

/** Ymd → YYYY-MM-DD（共享狀態與查詢參數的格式） */
export const ymdString = (d: Ymd): string => `${String(d.year).padStart(4, "0")}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
