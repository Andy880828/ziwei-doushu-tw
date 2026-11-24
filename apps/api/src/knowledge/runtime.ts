// 知識圖譜的執行期：啟動時讀 KNOWLEDGE_GRAPH_PATH 的編譯檔、用 @ziwei/knowledge 的 loadGraph 載入，整個程序只載一次。
//
// 載入失敗不讓 API 掛掉（ARCHITECTURE：圖譜掛掉時「AI 解讀停用，其餘照常」）：結果是 unavailable 加原因，
// AI 端點與出處卡端點回 503 knowledge_unavailable，GET /health 列出原因。不會默默改用空圖譜——空圖譜會讓 AI 以為
// 「這張盤沒有任何斷語」，那是錯的答案，不是降級。
//
// 原因分四種（contracts 的 KNOWLEDGE_UNAVAILABLE_REASONS）：沒設定、檔案讀不到、檔案壞掉、事實字典不符。
// log 寫原因、路徑、位元組數與錯誤名稱，**不寫錯誤訊息**：JSON 解析錯誤與 loadGraph 的部分訊息會帶出檔案內容的片段。
// 事實字典不符時另記兩邊的摘要前綴（不是檔案內容）。
import { readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { KnowledgeUnavailableReason } from "@ziwei/contracts";
import { decodeGraph, factDictionaryDigest, loadGraph, type KnowledgeGraph } from "@ziwei/knowledge";
import { REPO_ROOT } from "../config.ts";
import type { Logger } from "../logging/logger.ts";

/** AI 端點與出處卡端點在圖譜不可用時的回應（503）。原因不給前端（那是管理員要處理的事），只在 /health 與 log */
export const KNOWLEDGE_UNAVAILABLE = { code: "knowledge_unavailable", message: "斷語資料庫目前沒有載入，AI 解讀暫停使用；命盤照常可看" } as const;

export interface ReadyKnowledge {
  kind: "ready";
  graph: KnowledgeGraph;
  /** 倪師層（全站一個值，APP_NI_LAYER） */
  niLayer: boolean;
}
export type KnowledgeRuntime = ReadyKnowledge | { kind: "unavailable"; reason: KnowledgeUnavailableReason };

/** 相對路徑以 repo 根目錄（.env 所在處）為準，不以程序的工作目錄為準：pnpm --filter 會把工作目錄換成 apps/api。 */
export function resolveGraphPath(raw: string): string {
  return isAbsolute(raw) ? raw : resolve(REPO_ROOT, raw);
}

/** 圖譜檔壞掉時分辨「字典不符」與「其他損壞」：表頭解得開、而且字典摘要和程式碼不同，才是字典不符。 */
function classifyLoadFailure(bytes: Uint8Array): { reason: KnowledgeUnavailableReason; fileDigest?: string } {
  try {
    const { header } = decodeGraph(bytes);
    const code = factDictionaryDigest();
    if (header.factDigest !== code.digest || header.factCount !== code.count) return { reason: "fact_dictionary_mismatch", fileDigest: String(header.factDigest).slice(0, 12) };
  } catch {
    // 表頭或本體摘要就壞了
  }
  return { reason: "file_invalid" };
}

export function loadKnowledgeRuntime(path: string | null, niLayer: boolean, log: Logger): KnowledgeRuntime {
  if (path === null) {
    log.warn("沒有設定 KNOWLEDGE_GRAPH_PATH：AI 解讀停用（AI 端點回 503 knowledge_unavailable），其餘功能照常", { reason: "not_configured" });
    return { kind: "unavailable", reason: "not_configured" };
  }
  const file = resolveGraphPath(path);
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(file);
  } catch (err) {
    log.warn("讀不到知識圖譜檔：AI 解讀停用，其餘功能照常", { reason: "file_missing", path: file, errorCode: (err as NodeJS.ErrnoException).code ?? null });
    return { kind: "unavailable", reason: "file_missing" };
  }
  const started = performance.now();
  try {
    const graph = loadGraph(bytes);
    log.info("知識圖譜已載入", { path: file, bytes: bytes.length, loadMs: Math.round(performance.now() - started), niLayer: niLayer ? "on" : "off" });
    return { kind: "ready", graph, niLayer };
  } catch (err) {
    const c = classifyLoadFailure(bytes);
    log.warn(
      c.reason === "fact_dictionary_mismatch" ? "知識圖譜檔的事實字典與程式碼不一致，要重新編譯（kg:compile）：AI 解讀停用，其餘功能照常" : "知識圖譜檔損壞或不完整：AI 解讀停用，其餘功能照常",
      {
        reason: c.reason,
        path: file,
        bytes: bytes.length,
        errorName: err instanceof Error ? err.name : typeof err,
        ...(c.fileDigest !== undefined ? { fileFactDigest: c.fileDigest, codeFactDigest: factDictionaryDigest().digest.slice(0, 12) } : {}),
      },
    );
    return { kind: "unavailable", reason: c.reason };
  }
}
