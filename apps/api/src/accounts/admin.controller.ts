// 管理 API（限管理員）。沒有「把某人升為管理員」的端點：第一個管理員由 CLI 建立（src/cli.ts create-admin），
// 不開放用 API 自我升級。
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import { z } from "zod";
import { hashPassword } from "../auth/passwords.ts";
import { deleteUserSessions } from "../auth/sessions.ts";
import { passwordSchema, publicUser } from "../auth/auth.controller.ts";
import type { Db } from "../db/pool.ts";
import { withTransaction } from "../db/pool.ts";
import { AdminOnly, CurrentUser } from "../http/auth.guard.ts";
import { ApiError, notFound, parseInput } from "../http/errors.ts";
import { DB, LOGGER } from "../http/tokens.ts";
import type { Logger } from "../logging/logger.ts";
import { appendGrant, isPositiveUsd } from "../quota/ledger.ts";
import { findUser, listUsers, setApproval, setPasswordHash, setStatus, type UserRow } from "./users.repo.ts";

const idParam = z.uuid({ message: "不是合法的 id" });
const approvalSchema = z.strictObject({
  grantUsd: z.string().refine(isPositiveUsd, { message: "發放金額要是正的美元金額字串，最多 10 位小數，上限 100000（例如 \"5\" 或 \"2.5\"）" }),
});
const resetPasswordSchema = z.strictObject({ newPassword: passwordSchema });

@AdminOnly()
@Controller("admin/users")
export class AdminController {
  private readonly log: Logger;
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.log = logger.child("admin");
  }

  @Get()
  async list(): Promise<{ users: (ReturnType<typeof publicUser> & { balanceUsd: string | null })[] }> {
    const users = await listUsers(this.db);
    return { users: users.map((u) => ({ ...publicUser(u), balanceUsd: u.balanceUsd })) };
  }

  /** 核可使用 AI，同時發放 grantUsd 美元額度。已核可的帳號再呼叫一次＝加發。兩件事在同一個交易。 */
  @Post(":id/ai-approval")
  @HttpCode(200)
  async approve(@CurrentUser() admin: UserRow, @Param("id") rawId: string, @Body() body: unknown): Promise<{ user: ReturnType<typeof publicUser> }> {
    const id = parseInput(idParam, rawId, "id");
    const input = parseInput(approvalSchema, body);
    const user = await withTransaction(this.db, async (tx) => {
      const u = await setApproval(tx, id, admin.id);
      if (!u) return null;
      await appendGrant(tx, id, input.grantUsd, admin.id);
      return u;
    });
    if (!user) throw notFound("這個使用者");
    this.log.info("核可 AI 並發放額度", { adminId: admin.id, userId: id, grantUsd: input.grantUsd });
    return { user: publicUser(user) };
  }

  /** 取消核可。帳本不動（只能新增）；之後 aiEligibility 回 not-approved。 */
  @Delete(":id/ai-approval")
  async revoke(@CurrentUser() admin: UserRow, @Param("id") rawId: string): Promise<{ user: ReturnType<typeof publicUser> }> {
    const id = parseInput(idParam, rawId, "id");
    const user = await setApproval(this.db, id, null);
    if (!user) throw notFound("這個使用者");
    this.log.info("取消 AI 核可", { adminId: admin.id, userId: id });
    return { user: publicUser(user) };
  }

  /** 停用帳號：同時刪掉他所有的 session，立刻登出。不能停用自己（否則可能沒有管理員能登入）。 */
  @Post(":id/disable")
  @HttpCode(200)
  async disable(@CurrentUser() admin: UserRow, @Param("id") rawId: string): Promise<{ user: ReturnType<typeof publicUser> }> {
    const id = parseInput(idParam, rawId, "id");
    if (id === admin.id) throw new ApiError(409, "cannot_disable_self", "不能停用自己的帳號");
    const user = await withTransaction(this.db, async (tx) => {
      const u = await setStatus(tx, id, "disabled");
      if (u) await deleteUserSessions(tx, id);
      return u;
    });
    if (!user) throw notFound("這個使用者");
    this.log.info("停用帳號", { adminId: admin.id, userId: id });
    return { user: publicUser(user) };
  }

  @Post(":id/enable")
  @HttpCode(200)
  async enable(@CurrentUser() admin: UserRow, @Param("id") rawId: string): Promise<{ user: ReturnType<typeof publicUser> }> {
    const id = parseInput(idParam, rawId, "id");
    const user = await setStatus(this.db, id, "active");
    if (!user) throw notFound("這個使用者");
    this.log.info("恢復帳號", { adminId: admin.id, userId: id });
    return { user: publicUser(user) };
  }

  /** 重設密碼（沒有自助重設，這是唯一的途徑）。舊的 session 全部失效。 */
  @Post(":id/password")
  @HttpCode(204)
  async resetPassword(@CurrentUser() admin: UserRow, @Param("id") rawId: string, @Body() body: unknown): Promise<void> {
    const id = parseInput(idParam, rawId, "id");
    const input = parseInput(resetPasswordSchema, body);
    if (!(await findUser(this.db, id))) throw notFound("這個使用者");
    const hash = await hashPassword(input.newPassword);
    await withTransaction(this.db, async (tx) => {
      await setPasswordHash(tx, id, hash);
      await deleteUserSessions(tx, id);
    });
    this.log.info("重設密碼", { adminId: admin.id, userId: id });
  }
}
