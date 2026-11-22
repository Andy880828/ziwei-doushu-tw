// 主執行緒與 worker 之間的訊息格式。獨立成檔是因為主執行緒不能 import worker 本體（import 就會執行它）。
import type { SuiteContext, SuiteName } from "./suites.ts";

export interface WorkerInit {
  mode: "upstream" | "candidate";
  upstreamDir?: string;
  candidatePath?: string;
  ctx: SuiteContext;
}
/** 完整輸出的視角代號 */
export const FULL_VIEW = "";
export type WorkerTask =
  | { id: number; kind: "hash"; suite: SuiteName; shard: string; views: string[]; sampleOnly: boolean }
  | { id: number; kind: "explain"; suite: SuiteName; shard: string; view: string; index: number };
export type WorkerReply =
  | { id: number; kind: "hash"; missing: false; count: number; threw: number; views: Record<string, { digest: string; hashes: Uint8Array }> }
  | { id: number; kind: "hash"; missing: true }
  | { id: number; kind: "explain"; json: string | null }
  | { id: number; kind: "error"; message: string };
