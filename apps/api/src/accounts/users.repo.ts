// users 表的存取。只回傳不含密碼雜湊的列；需要雜湊的只有登入（findCredentials）。
import type { Queryable } from "../db/pool.ts";
import type { UserRole, UserStatus } from "./values.ts";

export interface UserRow {
  id: string;
  username: string;
  role: UserRole;
  status: UserStatus;
  aiApprovedAt: Date | null;
  createdAt: Date;
}

const COLS = `id, username, role, status, ai_approved_at AS "aiApprovedAt", created_at AS "createdAt"`;

export async function insertUser(db: Queryable, u: { username: string; usernameKey: string; passwordHash: string; role: UserRole }): Promise<UserRow> {
  const { rows } = await db.query<UserRow>(
    `INSERT INTO users (username, username_key, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING ${COLS}`,
    [u.username, u.usernameKey, u.passwordHash, u.role],
  );
  return rows[0]!;
}

export async function findCredentials(db: Queryable, usernameKey: string): Promise<(UserRow & { passwordHash: string }) | null> {
  const { rows } = await db.query<UserRow & { passwordHash: string }>(
    `SELECT ${COLS}, password_hash AS "passwordHash" FROM users WHERE username_key = $1`,
    [usernameKey],
  );
  return rows[0] ?? null;
}

export async function findUser(db: Queryable, id: string): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLS} FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export interface UserWithBalance extends UserRow {
  /** 帳本加總（美元，字串保留 numeric 精度）；沒有任何帳本列時是 null，不是 0 */
  balanceUsd: string | null;
}

export async function listUsers(db: Queryable): Promise<UserWithBalance[]> {
  const { rows } = await db.query<UserWithBalance>(
    `SELECT u.id, u.username, u.role, u.status, u.ai_approved_at AS "aiApprovedAt", u.created_at AS "createdAt",
            (SELECT SUM(l.amount_usd)::text FROM ai_quota_ledger l WHERE l.user_id = u.id) AS "balanceUsd"
       FROM users u ORDER BY u.created_at`,
  );
  return rows;
}

export async function setStatus(db: Queryable, id: string, status: UserStatus): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(`UPDATE users SET status = $2, updated_at = now() WHERE id = $1 RETURNING ${COLS}`, [id, status]);
  return rows[0] ?? null;
}

export async function setPasswordHash(db: Queryable, id: string, passwordHash: string): Promise<boolean> {
  const r = await db.query(`UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, [id, passwordHash]);
  return r.rowCount === 1;
}

export async function setApproval(db: Queryable, id: string, approvedBy: string | null): Promise<UserRow | null> {
  const { rows } = await db.query<UserRow>(
    approvedBy === null
      ? `UPDATE users SET ai_approved_at = NULL, ai_approved_by = NULL, updated_at = now() WHERE id = $1 RETURNING ${COLS}`
      : `UPDATE users SET ai_approved_at = now(), ai_approved_by = $2, updated_at = now() WHERE id = $1 RETURNING ${COLS}`,
    approvedBy === null ? [id] : [id, approvedBy],
  );
  return rows[0] ?? null;
}

/** 刪除帳號：只下這一句，其餘資料靠外鍵 ON DELETE CASCADE 連帶刪除（見 migration 0001 檔頭）。 */
export async function deleteUser(db: Queryable, id: string): Promise<boolean> {
  const r = await db.query(`DELETE FROM users WHERE id = $1`, [id]);
  return r.rowCount === 1;
}
