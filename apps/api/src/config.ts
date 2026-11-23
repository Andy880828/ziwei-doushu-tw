// 執行期設定：只從環境變數讀。repo 根目錄的 .env 若存在會先載入（已存在的環境變數優先，不會被 .env 蓋掉）。
// 必填值缺少時直接丟出 ConfigError，不帶預設值啟動：密碼沒設就用空字串連線，錯誤會變成難懂的認證失敗。
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export class ConfigError extends Error {
  override name = "ConfigError";
}

const ROOT_ENV = fileURLToPath(new URL("../../../.env", import.meta.url));

/** 載入 repo 根目錄的 .env（若存在）。只呼叫一次；process.loadEnvFile 不覆寫已存在的環境變數。 */
export function loadRootEnv(): void {
  if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
}

export interface DbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface AppConfig {
  db: DbConfig;
  host: string;
  port: number;
}

function intEnv(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new ConfigError(`${key} 必須是 0–65535 的整數，目前是「${raw}」`);
  return n;
}

export function readDbConfig(env: NodeJS.ProcessEnv = process.env): DbConfig {
  const password = env.APP_PG_PASSWORD;
  if (password === undefined || password === "") {
    throw new ConfigError("缺少 APP_PG_PASSWORD：請在 repo 根目錄的 .env 設定產品資料庫密碼（說明見 .env.example），或以環境變數提供");
  }
  return {
    host: env.APP_PG_HOST || "127.0.0.1",
    port: intEnv(env, "APP_PG_PORT", 54330),
    user: env.APP_PG_USER || "ziwei",
    password,
    database: env.APP_PG_DATABASE || "ziwei",
  };
}

export function readAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return { db: readDbConfig(env), host: env.APP_HOST || "127.0.0.1", port: intEnv(env, "APP_PORT", 3100) };
}
