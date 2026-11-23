// session：隨機 32 bytes 的 token 放在 httpOnly cookie，資料庫只存它的 SHA-256。
// 有效期 30 天（從登入起算，不滑動）；登出、停用帳號、管理員重設密碼都會刪掉該使用者的 session。
import { createHash, randomBytes } from "node:crypto";
import type { Queryable } from "../db/pool.ts";
import type { UserRow } from "../accounts/users.repo.ts";

export const SESSION_COOKIE = "ziwei_sid";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hashToken = (token: string): Buffer => createHash("sha256").update(token).digest();

export async function createSession(db: Queryable, userId: string, now: Date): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, [hashToken(token), userId, expiresAt]);
  return { token, expiresAt };
}

/** token → 有效 session 的使用者；過期的順手刪掉。帳號狀態由呼叫端判斷。 */
export async function findSessionUser(db: Queryable, token: string): Promise<UserRow | null> {
  const h = hashToken(token);
  const { rows } = await db.query<UserRow & { expired: boolean }>(
    `UPDATE sessions s SET last_seen_at = now()
       FROM users u
      WHERE s.token_hash = $1 AND u.id = s.user_id
      RETURNING u.id, u.username, u.role, u.status, u.ai_approved_at AS "aiApprovedAt", u.created_at AS "createdAt",
                s.expires_at <= now() AS expired`,
    [h],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.expired) {
    await db.query(`DELETE FROM sessions WHERE token_hash = $1`, [h]);
    return null;
  }
  const { expired: _expired, ...user } = row;
  return user;
}

export async function deleteSession(db: Queryable, token: string): Promise<void> {
  await db.query(`DELETE FROM sessions WHERE token_hash = $1`, [hashToken(token)]);
}

export async function deleteUserSessions(db: Queryable, userId: string): Promise<number> {
  const r = await db.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
  return r.rowCount ?? 0;
}

/** 從 Cookie 標頭取出 session token；沒有就回 null。 */
export function readSessionToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE) {
      const v = part.slice(eq + 1).trim();
      return /^[A-Za-z0-9_-]{43}$/.test(v) ? v : null;
    }
  }
  return null;
}

/** Set-Cookie 的值。Secure 一律開：瀏覽器把 http://localhost 視為安全來源，開發時也能用。 */
export function sessionCookie(token: string, expiresAt: Date): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=${expiresAt.toUTCString()}`;
}
export const CLEAR_SESSION_COOKIE = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
