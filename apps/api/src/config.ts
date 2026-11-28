// 執行期設定：只從環境變數讀。repo 根目錄的 .env 若存在會先載入（已存在的環境變數優先，不會被 .env 蓋掉）。
// 必填值缺少時直接丟出 ConfigError，不帶預設值啟動：密碼沒設就用空字串連線，錯誤會變成難懂的認證失敗。
import { existsSync, statSync } from "node:fs";
import { isIP } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export class ConfigError extends Error {
  override name = "ConfigError";
}

const ROOT_ENV = fileURLToPath(new URL("../../../.env", import.meta.url));
/**
 * repo 根目錄（.env 所在處）。設定裡的相對路徑以這裡為準。由 ROOT_ENV 推出，不另寫一個 new URL(…, import.meta.url)：
 * 打包時 deploy/api/build.mjs 會擋下沒登記的相對路徑（容器裡設定一律給絕對路徑，用不到它）。
 */
export const REPO_ROOT = dirname(ROOT_ENV);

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
  /** Express 的 trust proxy。false＝不信任任何代理（直接對外時）；數字＝信任幾層代理；字串＝信任的位址清單 */
  trustProxy: false | number | string;
  /** 倪師層（APP_NI_LAYER，見 readNiLayer）。true＝開 */
  niLayer: boolean;
  /** 知識圖譜編譯檔的路徑（KNOWLEDGE_GRAPH_PATH）；null＝沒設，AI 解讀停用（knowledge/runtime.ts） */
  knowledgeGraphPath: string | null;
  /** 前端靜態檔目錄（APP_STATIC_DIR，見 readStaticDir）；null＝沒設，api 只提供 API */
  staticDir: string | null;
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

const TRUST_PROXY_KEYWORDS = new Set(["loopback", "linklocal", "uniquelocal"]);

/**
 * APP_TRUST_PROXY：API 在反向代理後面時才設（deploy/compose.yml 設 1）。不設＝不信任，速率限制看連線的對端位址。
 * 在代理後面卻不設，所有使用者會共用代理的位址，速率限制等於全站共用一個額度。
 * 接受：代理層數（例 1），或逗號分隔的 IP／CIDR／loopback／linklocal／uniquelocal。
 */
export function readTrustProxy(env: NodeJS.ProcessEnv = process.env): AppConfig["trustProxy"] {
  const raw = env.APP_TRUST_PROXY?.trim();
  if (raw === undefined || raw === "") return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  const parts = raw.split(",").map((p) => p.trim());
  const valid = parts.every((p) => TRUST_PROXY_KEYWORDS.has(p) || isIP(p.split("/")[0] ?? "") !== 0);
  if (!valid) throw new ConfigError(`APP_TRUST_PROXY 必須是代理層數，或逗號分隔的 IP／CIDR／loopback／linklocal／uniquelocal，目前是「${raw}」`);
  return parts.join(",");
}

/**
 * APP_NI_LAYER：倪海廈內容（倪師層）全站開或關，`on`／`off`。只有這一個開關，不分使用者。
 *
 * 預設 off（待審，上線後一次審）。理由：AGENTS.md「授權」——這是公開服務、日後可能轉商用，
 * 倪師原話與內嵌引文是 CC BY-NC-SA 4.0 或未授權、禁止商用；保守起見預設關閉，要開由管理者明確設定。
 * 關閉時讀本把 pure 單元移除、mixed 單元換成審過的去倪師版本（沒有就移除），AI 工具與出處卡都看不到倪師內容。
 * 設了不認得的值就拒絕啟動（不默默當成預設值）。
 */
export function readNiLayer(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.APP_NI_LAYER?.trim();
  if (raw === undefined || raw === "") return false;
  if (raw === "on") return true;
  if (raw === "off") return false;
  throw new ConfigError(`APP_NI_LAYER 只能是 on 或 off，目前是「${raw}」`);
}

/**
 * APP_STATIC_DIR：web dist 所在的目錄（容器內是 /app/web）。設了，api 就兼送前端與處理 /api 前綴（http/static-site.ts）；
 * 不設＝只提供 API（開發與整合測試）。設了卻不是含 index.html 的目錄就拒絕啟動：
 * 靜默退成「只有 API」會讓首頁 404 卻看不出原因。
 */
export function readStaticDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.APP_STATIC_DIR?.trim();
  if (raw === undefined || raw === "") return null;
  let ok = false;
  try {
    ok = statSync(join(raw, "index.html")).isFile();
  } catch {
    ok = false;
  }
  if (!ok) throw new ConfigError(`APP_STATIC_DIR「${raw}」底下沒有 index.html：請指向 Vite 的建置輸出目錄（apps/web/dist）`);
  return raw;
}

export function readAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    db: readDbConfig(env),
    host: env.APP_HOST || "127.0.0.1",
    port: intEnv(env, "APP_PORT", 3100),
    trustProxy: readTrustProxy(env),
    niLayer: readNiLayer(env),
    knowledgeGraphPath: env.KNOWLEDGE_GRAPH_PATH?.trim() || null,
    staticDir: readStaticDir(env),
  };
}
