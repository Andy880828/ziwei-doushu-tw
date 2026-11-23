// 整合測試工具：每個測試檔開一個全新的資料庫（ziwei_test_<隨機>），套用 migration，再以子程序啟動真正的 API，
// 測試一律打 HTTP。API 的 stdout／stderr 全部收進 logs，給 log 掃描測試用。
//
// 需要產品資料庫在跑（docker compose up -d）且有 APP_PG_PASSWORD（repo 根目錄 .env 或環境變數）。
// 缺了就直接失敗，不跳過：跳過的測試看起來跟通過一樣。
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadRootEnv, readDbConfig, type DbConfig } from "../src/config.ts";
import { migrate } from "../src/db/migrate.ts";
import { createPool, type Db } from "../src/db/pool.ts";

const API_DIR = fileURLToPath(new URL("..", import.meta.url));

export interface TestEnv {
  dbName: string;
  dbConfig: DbConfig;
  /** 直連測試資料庫（給 SQL 斷言用） */
  db: Db;
  baseUrl: string;
  /** API 程序到目前為止的全部輸出 */
  logs: () => string;
  stop: () => Promise<void>;
}

function baseDbConfig(): DbConfig {
  loadRootEnv();
  try {
    return readDbConfig();
  } catch (err) {
    throw new Error(`整合測試需要產品資料庫：${(err as Error).message}`, { cause: err });
  }
}

export async function createTestDatabase(): Promise<{ dbName: string; dbConfig: DbConfig; db: Db; drop: () => Promise<void> }> {
  const base = baseDbConfig();
  const admin = createPool(base, { max: 1, applicationName: "ziwei-test-admin" });
  const dbName = `ziwei_test_${randomBytes(6).toString("hex")}`;
  try {
    await admin.query(`CREATE DATABASE ${dbName}`);
  } catch (err) {
    await admin.end();
    throw new Error(`建不了測試資料庫（產品資料庫有沒有在跑？docker compose up -d）：${(err as Error).message}`, { cause: err });
  }
  const dbConfig = { ...base, database: dbName };
  const db = createPool(dbConfig, { max: 4, applicationName: "ziwei-test" });
  await migrate(db);
  return {
    dbName,
    dbConfig,
    db,
    drop: async () => {
      await db.end();
      await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await admin.end();
    },
  };
}

function apiEnv(cfg: DbConfig, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    // 預設不接任何閘道：.env 裡的真閘道設定不可漏進整合測試（要測 AI 的測試自己用 extra 指到替身閘道）
    LLM_GATEWAY_URL: "",
    LLM_GATEWAY_KEY: "",
    LLM_MODEL_MAIN: "",
    LLM_PRICE_TABLE: "",
    APP_PG_HOST: cfg.host,
    APP_PG_PORT: String(cfg.port),
    APP_PG_USER: cfg.user,
    APP_PG_PASSWORD: cfg.password,
    APP_PG_DATABASE: cfg.database,
    APP_HOST: "127.0.0.1",
    APP_PORT: "0",
    APP_LOG_LEVEL: "debug",
    ...extra,
  };
}

/** 跑 CLI 指令（stdin 可給內容），回傳結束碼與輸出。 */
export function runCli(cfg: DbConfig, args: string[], stdin = ""): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ["--import", "tsx", "src/cli.ts", ...args], { cwd: API_DIR, env: apiEnv(cfg) });
    let out = "";
    p.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
    p.stderr.on("data", (d: Buffer) => (out += d.toString("utf8")));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code, out }));
    p.stdin.end(stdin);
  });
}

/**
 * extraEnv 會蓋過預設的環境變數（例如把 LLM_GATEWAY_URL 指到測試用的替身閘道）。
 * entry 是 API 的進入點（相對於 apps/api）；預設是正式的 src/main.ts，故障注入測試用 test/fault-entry.ts。
 */
export async function startApi(extraEnv: NodeJS.ProcessEnv = {}, entry = "src/main.ts"): Promise<TestEnv> {
  const { dbName, dbConfig, db, drop } = await createTestDatabase();
  const child: ChildProcess = spawn(process.execPath, ["--import", "tsx", entry], { cwd: API_DIR, env: apiEnv(dbConfig, extraEnv) });
  let output = "";
  const baseUrl = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`API 60 秒內沒有啟動（機器忙碌時 tsx 冷啟動可超過 20 秒）。輸出：\n${output}`)), 60_000);
    const onData = (d: Buffer): void => {
      output += d.toString("utf8");
      const m = /ZIWEI_API_READY ([\d.]+):(\d+)/.exec(output);
      if (m) {
        clearTimeout(timer);
        resolve(`http://${m[1]}:${m[2]}`);
      }
    };
    child.stdout!.on("data", onData);
    child.stderr!.on("data", onData);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`API 啟動前就結束了（code ${code}）。輸出：\n${output}`));
    });
  });
  return {
    dbName,
    dbConfig,
    db,
    baseUrl,
    logs: () => output,
    stop: async () => {
      await new Promise<void>((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once("exit", () => resolve());
        child.kill();
      });
      await drop();
    },
  };
}

export interface ApiResponse {
  status: number;
  body: any;
  headers: Headers;
  /** Set-Cookie 裡的 session token（有的話） */
  sessionToken: string | null;
}

export class Client {
  cookie: string | null = null;
  constructor(private readonly baseUrl: string) {}

  async call(method: string, path: string, body?: unknown, opts: { rawBody?: string } = {}): Promise<ApiResponse> {
    const headers: Record<string, string> = {};
    if (this.cookie) headers.cookie = this.cookie;
    let payload: string | undefined;
    if (opts.rawBody !== undefined) payload = opts.rawBody;
    else if (body !== undefined) payload = JSON.stringify(body);
    if (payload !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(this.baseUrl + path, { method, headers, ...(payload !== undefined ? { body: payload } : {}) });
    const text = await res.text();
    const setCookie = res.headers.get("set-cookie");
    const m = setCookie ? /ziwei_sid=([^;]*)/.exec(setCookie) : null;
    const sessionToken = m && m[1] ? m[1] : null;
    if (m) this.cookie = m[1] ? `ziwei_sid=${m[1]}` : null;
    return { status: res.status, body: text === "" ? null : JSON.parse(text), headers: res.headers, sessionToken };
  }
}
