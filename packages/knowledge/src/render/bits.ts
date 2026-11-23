// 事實位元表：把一張盤的 chart 事實與某個主題的 t.* 事實載進來，供 FactView 查詢；換主題前 unload。
import type { TopicId } from "@ziwei/domain";
import type { ChartFacts } from "../facts/extract.ts";
import { FACT_COUNT } from "../facts/vocabulary.ts";
import type { FactView } from "./render.ts";

export class FactBits implements FactView {
  private readonly bits = new Uint8Array(FACT_COUNT);
  has(id: number): boolean {
    return id >= 0 && this.bits[id] === 1;
  }
  load(f: ChartFacts, topic: TopicId): void {
    for (const id of f.chart) this.bits[id] = 1;
    for (const id of f.topics[topic]) this.bits[id] = 1;
  }
  unload(f: ChartFacts, topic: TopicId): void {
    for (const id of f.chart) this.bits[id] = 0;
    for (const id of f.topics[topic]) this.bits[id] = 0;
  }
}
