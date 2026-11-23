// 實驗庫連線（docker-compose.lab.yml）。密碼只從環境變數讀；連線字串與密碼不寫進 log。
import { existsSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { REPO_ROOT } from "./manifest.ts";

/** 實驗庫的固定位址：compose 只綁 127.0.0.1:54329（避開開發機常用的 5432 tunnel）。 */
const LAB = { host: "127.0.0.1", port: 54329, user: "lab", database: "ziwei_lab" } as const;

let envLoaded = false;

function labPassword(): string {
  if (!process.env.LAB_PG_PASSWORD && !envLoaded) {
    const envFile = path.join(REPO_ROOT, ".env");
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    envLoaded = true;
  }
  const pw = process.env.LAB_PG_PASSWORD;
  if (!pw) throw new Error("環境變數 LAB_PG_PASSWORD 未設定（repo 根目錄 .env 也沒有）");
  return pw;
}

export async function connect(appName: string): Promise<pg.Client> {
  const client = new pg.Client({ ...LAB, password: labPassword(), application_name: appName });
  await client.connect();
  return client;
}

/** 管線的 schema 名稱。suffix 給探針用的小 schema（例如 `_probe`），正式入庫是空字串。 */
export interface Schemas {
  raw: string;
  norm: string;
}

export function schemasFor(suffix: string): Schemas {
  if (suffix !== "" && !/^_[a-z0-9_]{1,20}$/.test(suffix)) throw new Error(`schema 後綴不合法：${suffix}`);
  return { raw: `v4_raw${suffix}`, norm: `v4_norm${suffix}` };
}

/** 同一組 schema 同時只允許一個 load 行程；以 advisory lock 擋第二個。 */
export function loadLockKey(s: Schemas): string {
  return `ziwei-ontology-load:${s.raw}:${s.norm}`;
}
