// 產品資料庫連線。直接用 node-postgres（pg），不包 ORM：錯誤原樣是 pg 的 DatabaseError，帶 SQLSTATE（code）、
// constraint、table，呼叫端靠它分類（例如 23505 名稱重複）。ORM 會把這些包掉，正是我們判斷正確性要用的訊號。
import pg from "pg";
import type { DbConfig } from "../config.ts";

export type Db = pg.Pool;
/** 可以下查詢的東西：連線池或交易中的單一連線。repository 函式一律收這個型別，交易與否由呼叫端決定。 */
export type Queryable = Pick<pg.Pool | pg.PoolClient, "query">;

export function createPool(cfg: DbConfig, opts: { max?: number; applicationName?: string } = {}): Db {
  return new pg.Pool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    max: opts.max ?? 10,
    application_name: opts.applicationName ?? "ziwei-api",
    connectionTimeoutMillis: 5_000,
  });
}

/** 在單一交易內執行；fn 丟出例外就 ROLLBACK 並原樣丟回。 */
export async function withTransaction<T>(db: Db, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** pg 的錯誤帶 SQLSTATE；用這個判斷，不比對訊息字串。 */
export function pgErrorCode(err: unknown): string | undefined {
  if (err instanceof Error && typeof (err as { code?: unknown }).code === "string") return (err as unknown as { code: string }).code;
  return undefined;
}
