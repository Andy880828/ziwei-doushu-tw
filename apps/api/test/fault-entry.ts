// 故障注入用的 API 進入點：與 src/main.ts 走同一條啟動流程（src/server.ts），只把排盤管線換成會丟例外的版本，
// 例外訊息帶一段哨兵字串。test/compute.test.ts 斷言回應裡找不到哨兵、log 裡找得到（含 stack）。
import { startServer } from "../src/server.ts";

/** 例外訊息裡的哨兵（模仿引擎例外可能帶出的輸入值與內部結構） */
export const FAULT_SENTINEL = "ENGINE-FAULT-SENTINEL-5b1e 時辰支必須是 0–11 的整數：1987-07-23";

function explodingEngineFrame(): never {
  throw new RangeError(FAULT_SENTINEL);
}

// 只有被當成進入點執行時才啟動（測試檔 import FAULT_SENTINEL 時不啟動）
if (process.argv[1]?.replaceAll("\\", "/").endsWith("test/fault-entry.ts")) {
  await startServer({ computeChart: () => explodingEngineFrame() });
}
