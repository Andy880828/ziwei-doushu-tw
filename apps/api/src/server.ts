// 啟動流程：讀設定 → 連資料庫 → 確認 migration 都套用了 → 載入知識圖譜 → 啟動 HTTP。
// 正式進入點是 main.ts；測試的故障注入入口（test/fault-entry.ts）也走這一條，只換掉 overrides 裡的元件，
// 這樣「測試跑的 API」與「正式跑的 API」只差在被換掉的那一個元件。
import { loadAgentRuntime } from "./agent/runtime.ts";
import { createApp, type AppOverrides } from "./app.ts";
import { ConfigError, loadRootEnv, readAppConfig } from "./config.ts";
import { assertMigrated } from "./db/migrate.ts";
import { createPool } from "./db/pool.ts";
import { loadKnowledgeRuntime } from "./knowledge/runtime.ts";
import { Logger, parseLogLevel } from "./logging/logger.ts";

export async function startServer(overrides: AppOverrides = {}): Promise<void> {
  loadRootEnv();
  const root = new Logger("api", parseLogLevel(process.env.APP_LOG_LEVEL));
  const log = root.child("main");
  try {
    const cfg = readAppConfig();
    const db = createPool(cfg.db);
    db.on("error", (err) => root.child("db").error("連線池中的閒置連線發生錯誤", err));
    await assertMigrated(db);
    const agent = loadAgentRuntime(process.env, root.child("agent"));
    if (agent.kind === "unconfigured") log.warn("AI 閘道沒有設定，AI 端點會回 503 ai_unavailable", { reason: agent.reason });
    // 知識圖譜：只在啟動時載入一次；失敗時 AI 解讀停用、其餘照常（不讓 API 掛掉）
    const knowledge = loadKnowledgeRuntime(cfg.knowledgeGraphPath, cfg.niLayer, root.child("knowledge"));
    const app = await createApp(db, root, agent, knowledge, { staticDir: cfg.staticDir, ...overrides });
    // createApp 預設不信任代理；在反向代理後面時由 APP_TRUST_PROXY 打開（見 config.ts）
    app.set("trust proxy", cfg.trustProxy);
    app.enableShutdownHooks();
    await app.listen(cfg.port, cfg.host);
    // APP_PORT=0 時由系統挑埠；log 與就緒行寫實際的埠。測試工具以 ZIWEI_API_READY 這一行判斷啟動完成
    const addr: unknown = app.getHttpServer().address();
    const port = typeof addr === "object" && addr !== null && "port" in addr ? Number(addr.port) : cfg.port;
    log.info("API 已啟動", { host: cfg.host, port });
    process.stdout.write(`ZIWEI_API_READY ${cfg.host}:${port}\n`);
  } catch (err) {
    log.error(err instanceof ConfigError ? "設定不完整，無法啟動" : "API 啟動失敗", err);
    process.exit(1);
  }
}
