// 管理 API（apps/api/src/accounts/admin.controller.ts，限管理員）。呼叫與錯誤分類走 client.ts 的 callApi。
// 回應形狀由 controller 的 publicUser 決定，這裡用型別守衛逐欄驗；驗不過當成 bad-response。
import {callApi} from './client';
import type {ApiOutcome, CallOptions, Parser} from './client';

export interface AdminUser {
  id: string;
  username: string;
  role: string;
  /** 'active'｜'disabled'；不認得的值原樣保留，畫面不當成啟用 */
  status: string;
  aiApproved: boolean;
  /** ISO 8601（UTC） */
  createdAt: string;
  /** 美元字串，原樣保留；沒有帳本列是 null（不是 0） */
  balanceUsd: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

function adminUserOf(raw: unknown): AdminUser | null {
  if (!isRecord(raw)) return null;
  const {id, username, role, status, aiApproved, createdAt, balanceUsd} = raw;
  if (!isStr(id) || !isStr(username) || !isStr(role) || !isStr(status) || typeof aiApproved !== 'boolean' || !isStr(createdAt)) return null;
  // balanceUsd：只有 GET 清單會帶；操作回應的 publicUser 沒有這欄（本檔不用操作回應的使用者）
  if (!(balanceUsd === null || isStr(balanceUsd))) return null;
  return {id, username, role, status, aiApproved, createdAt, balanceUsd};
}

const listResponse: Parser<AdminUser[]> = {
  safeParse(input) {
    const fail = {success: false as const, error: {issues: '回應形狀不符合 apps/api 的定義'}};
    if (!isRecord(input) || !Array.isArray(input.users)) return fail;
    const users = input.users.map(adminUserOf);
    return users.every((u) => u !== null) ? {success: true, data: users as AdminUser[]} : fail;
  },
};
/** 操作成功只確認回了 {user: {...}}，清單由重新讀取為準 */
const ackResponse: Parser<true> = {
  safeParse: (input) => (isRecord(input) && isRecord(input.user) ? {success: true, data: true} : {success: false, error: {issues: '回應形狀不符合 apps/api 的定義'}}),
};

const json = (method: string, body?: unknown): RequestInit =>
  body === undefined ? {method} : {method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)};
const userPath = (id: string, tail: string) => `/admin/users/${encodeURIComponent(id)}/${tail}`;

export const listUsers = (o: CallOptions = {}): Promise<ApiOutcome<AdminUser[]>> => callApi('/admin/users', json('GET'), listResponse, '管理 API', o);
/** 核可並發放 grantUsd 美元（已核可的再呼叫＝加發）。金額是字串，與後端的 numeric 一致 */
export const approveAi = (id: string, grantUsd: string, o: CallOptions = {}) => callApi(userPath(id, 'ai-approval'), json('POST', {grantUsd}), ackResponse, '管理 API', o);
export const revokeAi = (id: string, o: CallOptions = {}) => callApi(userPath(id, 'ai-approval'), json('DELETE'), ackResponse, '管理 API', o);
export const disableUser = (id: string, o: CallOptions = {}) => callApi(userPath(id, 'disable'), json('POST'), ackResponse, '管理 API', o);
export const enableUser = (id: string, o: CallOptions = {}) => callApi(userPath(id, 'enable'), json('POST'), ackResponse, '管理 API', o);
export const resetPassword = (id: string, newPassword: string, o: CallOptions = {}) =>
  callApi<void>(userPath(id, 'password'), json('POST', {newPassword}), null, '管理 API', o, 204);

/**
 * 發放金額的前端預檢，抄 apps/api/src/quota/ledger.ts 的 isPositiveUsd（USD_PATTERN、>0、≤100000）。
 * 後端才是裁判：預檢只是少一趟來回，漏判的由後端 400 的 fields 顯示。
 */
export const GRANT_USD_HINT = '正的美元金額，最多 10 位小數，上限 100000（例如 5 或 2.5）';
export function isValidGrantUsd(s: string): boolean {
  return /^(?:0|[1-9]\d{0,5})(?:\.\d{1,10})?$/.test(s) && Number(s) > 0 && Number(s) <= 100_000;
}

/** 密碼規則，抄 apps/api/src/auth/passwords.ts（PASSWORD_MIN_CHARS／PASSWORD_MAX_BYTES）；後端為準 */
export const PASSWORD_MIN_CHARS = 10;
export const PASSWORD_MAX_BYTES = 1024;
