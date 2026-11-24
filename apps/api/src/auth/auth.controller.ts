// 註冊、登入、登出、目前登入者、刪除自己的帳號。
//
// 登入失敗的回應一律相同（401 invalid_credentials，同一段訊息）：帳號不存在、密碼錯都一樣，不洩漏帳號是否存在；
// 帳號不存在時也跑一次 argon2 驗證，讓回應時間相近。唯一的例外是「密碼正確但帳號已停用」回 403 account_disabled——
// 知道正確密碼的人本來就知道帳號存在，而他需要知道該去找管理員。
//
// log 只記 userId 與結果分類，不記嘗試登入的名稱（使用者常把密碼誤打進名稱欄）、密碼、session token。
import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { deleteUser, findCredentials, insertUser, type UserRow } from "../accounts/users.repo.ts";
import type { Db } from "../db/pool.ts";
import { pgErrorCode } from "../db/pool.ts";
import { CurrentUser, Public, type AuthedRequest } from "../http/auth.guard.ts";
import { ApiError, parseInput } from "../http/errors.ts";
import { clientIp, tooMany, type RateLimiter } from "../http/rate-limit.ts";
import { DB, LOGGER, RATE_LIMITS } from "../http/tokens.ts";
import type { Logger } from "../logging/logger.ts";
import { aiEligibility } from "../quota/ledger.ts";
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_CHARS, hashPassword, verifyAgainstDummy, verifyPassword } from "./passwords.ts";
import { CLEAR_SESSION_COOKIE, createSession, deleteSession, findSessionUser, readSessionToken, sessionCookie } from "./sessions.ts";
import { USERNAME_MAX, USERNAME_MIN, USERNAME_PATTERN, usernameKey } from "./usernames.ts";

export interface RateLimits {
  loginByName: RateLimiter;
  loginByIp: RateLimiter;
  registerByIp: RateLimiter;
  /** 匿名排盤（POST /charts/compute）：同一個 IP 每個窗口最多幾次，每次請求都算 */
  computeByIp: RateLimiter;
}

export const passwordSchema = z
  .string()
  .refine((s) => [...s].length >= PASSWORD_MIN_CHARS, { message: `密碼至少 ${PASSWORD_MIN_CHARS} 個字元` })
  .refine((s) => Buffer.byteLength(s, "utf8") <= PASSWORD_MAX_BYTES, { message: `密碼不可超過 ${PASSWORD_MAX_BYTES} bytes` });

const usernameSchema = z
  .string()
  .min(USERNAME_MIN, { message: `使用者名稱至少 ${USERNAME_MIN} 個字元` })
  .max(USERNAME_MAX, { message: `使用者名稱最多 ${USERNAME_MAX} 個字元` })
  .regex(USERNAME_PATTERN, { message: "使用者名稱只能用英文字母、數字、底線、連字號、句點，且要以英文字母或數字開頭" });

const registerSchema = z.strictObject({ username: usernameSchema, password: passwordSchema });
// 登入只檢查型別，不檢查名稱規則：規則不符的名稱一律當成登入失敗，回應跟帳號不存在一樣
const loginSchema = z.strictObject({ username: z.string().max(256), password: z.string().max(PASSWORD_MAX_BYTES * 4) });
const deleteAccountSchema = z.strictObject({ password: z.string().max(PASSWORD_MAX_BYTES * 4) });

export function publicUser(u: UserRow): { id: string; username: string; role: string; status: string; aiApproved: boolean; createdAt: string } {
  return { id: u.id, username: u.username, role: u.role, status: u.status, aiApproved: u.aiApprovedAt !== null, createdAt: u.createdAt.toISOString() };
}

const INVALID_CREDENTIALS = (): ApiError => new ApiError(401, "invalid_credentials", "使用者名稱或密碼不正確");

@Controller()
export class AuthController {
  private readonly log: Logger;
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
    @Inject(RATE_LIMITS) private readonly limits: RateLimits,
  ) {
    this.log = logger.child("auth");
  }

  @Public()
  @Post("auth/register")
  async register(@Body() body: unknown, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response): Promise<{ user: ReturnType<typeof publicUser> }> {
    const ip = clientIp(req);
    const wait = this.limits.registerByIp.blockedFor(ip);
    if (wait !== null) throw tooMany(wait);
    const input = parseInput(registerSchema, body);
    this.limits.registerByIp.hit(ip);
    let user: UserRow;
    try {
      user = await insertUser(this.db, { username: input.username, usernameKey: usernameKey(input.username), passwordHash: await hashPassword(input.password), role: "user" });
    } catch (err) {
      if (pgErrorCode(err) === "23505") {
        throw new ApiError(409, "username_taken", "這個使用者名稱已經有人使用", [{ path: "username", code: "taken", message: "這個使用者名稱已經有人使用（不分大小寫）" }]);
      }
      throw err;
    }
    const s = await createSession(this.db, user.id, new Date());
    res.setHeader("Set-Cookie", sessionCookie(s.token, s.expiresAt));
    res.status(201);
    this.log.info("註冊成功", { userId: user.id });
    return { user: publicUser(user) };
  }

  @Public()
  @Post("auth/login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response): Promise<{ user: ReturnType<typeof publicUser> }> {
    const input = parseInput(loginSchema, body);
    const ip = clientIp(req);
    const key = usernameKey(input.username);
    const wait = this.limits.loginByIp.blockedFor(ip) ?? this.limits.loginByName.blockedFor(key);
    if (wait !== null) {
      this.log.warn("登入被速率限制擋下", { retryAfterSeconds: wait });
      throw tooMany(wait);
    }
    const cred = await findCredentials(this.db, key);
    const ok = cred ? await verifyPassword(cred.passwordHash, input.password) : (await verifyAgainstDummy(input.password), false);
    if (!cred || !ok) {
      this.limits.loginByIp.hit(ip);
      this.limits.loginByName.hit(key);
      this.log.info("登入失敗", { reason: cred ? "wrong-password" : "unknown-user" });
      throw INVALID_CREDENTIALS();
    }
    if (cred.status !== "active") {
      this.log.info("登入失敗", { reason: "disabled", userId: cred.id });
      throw new ApiError(403, "account_disabled", "這個帳號已被停用，請聯絡管理員");
    }
    this.limits.loginByName.reset(key);
    const s = await createSession(this.db, cred.id, new Date());
    res.setHeader("Set-Cookie", sessionCookie(s.token, s.expiresAt));
    this.log.info("登入成功", { userId: cred.id });
    const { passwordHash: _h, ...user } = cred;
    return { user: publicUser(user) };
  }

  @Post("auth/logout")
  @HttpCode(204)
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response): Promise<void> {
    if (req.sessionToken) await deleteSession(this.db, req.sessionToken);
    res.setHeader("Set-Cookie", CLEAR_SESSION_COOKIE);
  }

  /**
   * 開站時問「現在有沒有登入」：一律 200，沒登入是 {user: null}，不是 401。
   * session 在 httpOnly cookie 裡，前端讀不到；用 GET /me 問的話，每個匿名訪客的 console 都會多一筆 401 錯誤（P5-2）。
   * 判斷與全域守衛相同（readSessionToken → findSessionUser）；帳號停用時也回 null（停用時 session 已刪，這裡是第二道防線）。
   * 其餘要登入的端點照舊回 401；GET /me 保留（compose 的健康檢查靠它的 401）。
   */
  @Public()
  @Get("auth/session")
  async session(@Req() req: AuthedRequest): Promise<{ user: ReturnType<typeof publicUser> | null }> {
    const token = readSessionToken(req.headers.cookie);
    const user = token ? await findSessionUser(this.db, token) : null;
    return { user: user && user.status === "active" ? publicUser(user) : null };
  }

  @Get("me")
  me(@CurrentUser() user: UserRow): { user: ReturnType<typeof publicUser> } {
    return { user: publicUser(user) };
  }

  /** 額度狀態。資料庫錯誤回 503 quota_unavailable，不回「沒有額度」。 */
  @Get("me/ai-quota")
  async quota(@CurrentUser() user: UserRow): Promise<{ allowed: boolean; status: string; balanceUsd: string | null }> {
    const e = await aiEligibility(this.db, user.id);
    switch (e.kind) {
      case "allowed":
        return { allowed: true, status: e.kind, balanceUsd: e.balanceUsd };
      case "exhausted":
        return { allowed: false, status: e.kind, balanceUsd: e.balanceUsd };
      case "not-approved":
      case "no-ledger":
        return { allowed: false, status: e.kind, balanceUsd: null };
      case "account-unavailable":
        return { allowed: false, status: `account-${e.reason}`, balanceUsd: null };
      case "error":
        this.log.error("額度查詢失敗", e.error, { userId: user.id });
        throw new ApiError(503, "quota_unavailable", "暫時查不到額度狀態，請稍後再試");
    }
  }

  /** 刪除自己的帳號：要再輸入一次密碼。連帶刪除命盤、對話、session、額度帳本（外鍵 ON DELETE CASCADE）。 */
  @Delete("me")
  @HttpCode(204)
  async deleteMe(@CurrentUser() user: UserRow, @Body() body: unknown, @Res({ passthrough: true }) res: Response): Promise<void> {
    const input = parseInput(deleteAccountSchema, body ?? {});
    const cred = await findCredentials(this.db, usernameKey(user.username));
    if (!cred || cred.id !== user.id || !(await verifyPassword(cred.passwordHash, input.password))) {
      throw new ApiError(400, "validation_failed", "密碼不正確", [{ path: "password", code: "mismatch", message: "密碼不正確" }]);
    }
    await deleteUser(this.db, user.id);
    res.setHeader("Set-Cookie", CLEAR_SESSION_COOKIE);
    this.log.info("帳號已刪除", { userId: user.id });
  }
}
