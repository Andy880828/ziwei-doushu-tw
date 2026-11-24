// Migration：src/db/migrations/ 底下的 NNNN_名稱.sql，依檔名順序套用，每個檔一個交易。
//
// 為什麼自己寫而不用 node-pg-migrate／Prisma／Drizzle：schema 要用原生 SQL 寫（COMMENT、trigger、複合外鍵），
// 而且錯誤必須原樣是 pg 的 DatabaseError（帶 SQLSTATE 與 position）。這裡只有「讀檔 → 交易 → 記一筆」，
// 錯誤不經任何包裝直接丟回；工具本身需要的行為（順序、鎖、已套用檔案被改過要擋）都在下面幾十行裡看得到。
//
// 已套用的檔案不可修改：記錄 SHA-256，下次執行時不符就停下。要改 schema 一律加新檔。
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Db } from "./pool.ts";
import { withTransaction } from "./pool.ts";

const DIR = fileURLToPath(new URL("./migrations/", import.meta.url));
const FILE_RE = /^(\d{4})_[a-z0-9_]+\.sql$/;
// 任意固定值；同一時間只讓一個程序跑 migration
const LOCK_KEY = 4_873_201;

export interface MigrationFile {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export class MigrationError extends Error {
  override name = "MigrationError";
}

/**
 * migration 的 checksum：換行先正規化成 LF 再算。
 * Windows 上 core.autocrlf=true 時，同一個 commit 在不同 checkout（主工作樹、git worktree、Docker 建置）
 * 會得到 LF 或 CRLF 兩種位元組，直接雜湊會讓已套用的 migration 被誤判成「被改過」（P6-W7 實測）。
 * 既有資料庫存的都是 LF 版的雜湊，所以正規化後與舊紀錄相容。另由 .gitattributes 讓 *.sql 一律 LF。
 */
export function migrationChecksum(sql: string): string {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

export function listMigrations(dir: string = DIR): MigrationFile[] {
  const names = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  if (names.length === 0) throw new MigrationError(`${dir} 底下沒有任何 migration 檔`);
  const seen = new Set<string>();
  return names.map((name) => {
    const m = FILE_RE.exec(name);
    if (!m) throw new MigrationError(`migration 檔名不合規則（NNNN_小寫名稱.sql）：${name}`);
    const version = m[1]!;
    if (seen.has(version)) throw new MigrationError(`migration 版本號重複：${version}`);
    seen.add(version);
    const sql = readFileSync(dir + name, "utf8");
    return { version, name, sql, checksum: migrationChecksum(sql) };
  });
}

async function ensureTable(db: Db): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    name text NOT NULL,
    checksum text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
}

async function applied(db: Db): Promise<Map<string, { name: string; checksum: string }>> {
  const { rows } = await db.query<{ version: string; name: string; checksum: string }>("SELECT version, name, checksum FROM schema_migrations");
  return new Map(rows.map((r) => [r.version, r]));
}

function verifyApplied(files: MigrationFile[], done: Map<string, { name: string; checksum: string }>): void {
  const known = new Set(files.map((f) => f.version));
  for (const [version, row] of done) {
    if (!known.has(version)) throw new MigrationError(`資料庫套用過 ${version}（${row.name}），但程式裡找不到這個檔：資料庫比程式新，或檔案被刪了`);
  }
  for (const f of files) {
    const row = done.get(f.version);
    if (row && row.checksum !== f.checksum) throw new MigrationError(`${f.name} 已套用過，但內容被改過（checksum 不符）。已套用的 migration 不可修改，請加新檔`);
  }
}

/** 套用所有尚未套用的 migration，回傳這次套用的檔名。 */
export async function migrate(db: Db, dir: string = DIR): Promise<string[]> {
  const files = listMigrations(dir);
  const client = await db.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    await ensureTable(db);
    const done = await applied(db);
    verifyApplied(files, done);
    const out: string[] = [];
    for (const f of files) {
      if (done.has(f.version)) continue;
      await withTransaction(db, async (tx) => {
        await tx.query(f.sql);
        await tx.query("INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)", [f.version, f.name, f.checksum]);
      });
      out.push(f.name);
    }
    return out;
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}

/** 啟動時檢查：有沒套用的 migration 就拒絕啟動（不自動套用，schema 變更要有人明確執行）。 */
export async function assertMigrated(db: Db, dir: string = DIR): Promise<void> {
  const files = listMigrations(dir);
  const { rows } = await db.query<{ exists: boolean }>("SELECT to_regclass('schema_migrations') IS NOT NULL AS exists");
  if (!rows[0]?.exists) throw new MigrationError("資料庫還沒套用任何 migration：請先執行 pnpm db:migrate");
  const done = await applied(db);
  verifyApplied(files, done);
  const pending = files.filter((f) => !done.has(f.version)).map((f) => f.name);
  if (pending.length > 0) throw new MigrationError(`有 ${pending.length} 個 migration 還沒套用（${pending.join("、")}）：請先執行 pnpm db:migrate`);
}
