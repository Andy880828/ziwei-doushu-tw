// 全域認證守衛。每個端點預設要登入；@Public() 開放匿名，@AdminOnly() 限管理員。
//   沒有有效 session → 401 unauthenticated
//   帳號已停用       → 403 account_disabled（停用時 session 已刪，這裡是第二道防線）
//   不是管理員       → 403 forbidden
import { Inject, Injectable, SetMetadata, createParamDecorator, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { UserRow } from "../accounts/users.repo.ts";
import { findSessionUser, readSessionToken } from "../auth/sessions.ts";
import type { Db } from "../db/pool.ts";
import { ApiError } from "./errors.ts";
import { DB } from "./tokens.ts";

type Access = "public" | "user" | "admin";
const ACCESS = "ziwei:access";
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(ACCESS, "public" satisfies Access);
export const AdminOnly = (): MethodDecorator & ClassDecorator => SetMetadata(ACCESS, "admin" satisfies Access);

export interface AuthedRequest extends Request {
  user?: UserRow;
  sessionToken?: string;
}

/** 取出守衛放上的登入者。只能用在非 @Public() 的端點。 */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): UserRow => {
  const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
  if (!user) throw new Error("CurrentUser 用在沒有經過認證的端點上");
  return user;
});

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<Access | undefined>(ACCESS, [ctx.getHandler(), ctx.getClass()]) ?? "user";
    if (access === "public") return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = readSessionToken(req.headers.cookie);
    const user = token ? await findSessionUser(this.db, token) : null;
    if (!token || !user) throw new ApiError(401, "unauthenticated", "請先登入");
    if (user.status !== "active") throw new ApiError(403, "account_disabled", "這個帳號已被停用，請聯絡管理員");
    if (access === "admin" && user.role !== "admin") throw new ApiError(403, "forbidden", "需要管理員權限");
    req.user = user;
    req.sessionToken = token;
    return true;
  }
}
