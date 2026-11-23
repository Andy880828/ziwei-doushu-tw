// API 程序進入點：讀設定 → 連資料庫 → 確認 migration 都套用了 → 啟動 HTTP。
import { ConfigError, loadRootEnv, readAppConfig } from "./config.ts";
import { assertMigrated } from "./db/migrate.ts";
import { createPool } from "./db/pool.ts";
import { Logger, parseLogLevel } from "./logging/logger.ts";
import { createApp } from "./app.ts";
import { loadAgentRuntime } from "./agent/runtime.ts";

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
  const app = await createApp(db, root, agent);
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
