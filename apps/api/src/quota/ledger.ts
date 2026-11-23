// AI 額度帳本與「這個使用者現在能不能呼叫 AI」的唯一判斷點。P3-3 的 AI 端點在送出任何 LLM 請求前呼叫 aiEligibility。
//
// 額度單位：美元（numeric，以字串傳遞，不轉成浮點數）。PRD 沒有定義單位，先對齊 LiteLLM 回報的 cost。
// 帳本只能新增（資料庫 trigger 擋 UPDATE／DELETE，見 migration 0001）。
//
// aiEligibility 的結果以「使用者現在該做什麼」分類，彼此不混用：
//   allowed              可以呼叫
//   not-approved         帳號還沒被管理員核可 → 等核可（不論帳本裡有沒有錢）
//   no-ledger            已核可但帳本沒有任何一列 → 資料不一致（核可時一定會寫一筆發放），請管理員處理；不是「餘額 0」
//   exhausted            已核可、額度用完 → 請管理員加發
//   account-unavailable  帳號不存在或已停用
//   error                資料庫錯誤，現在判斷不了 → 稍後再試；呼叫端回 503，不可當成「沒額度」
import type { Queryable } from "../db/pool.ts";
import { pgErrorCode } from "../db/pool.ts";

export type AiEligibility =
  | { kind: "allowed"; balanceUsd: string }
  | { kind: "not-approved" }
  | { kind: "no-ledger" }
  | { kind: "exhausted"; balanceUsd: string }
  | { kind: "account-unavailable"; reason: "not-found" | "disabled" }
  | { kind: "error"; error: unknown };

export async function aiEligibility(db: Queryable, userId: string): Promise<AiEligibility> {
  try {
    const { rows } = await db.query<{ status: string; approved: boolean; entries: string; balance: string | null; positive: boolean | null }>(
      `SELECT u.status,
              u.ai_approved_at IS NOT NULL AS approved,
              (SELECT COUNT(*) FROM ai_quota_ledger l WHERE l.user_id = u.id)::text AS entries,
              b.balance::text AS balance,
              b.balance > 0 AS positive
         FROM users u
         LEFT JOIN LATERAL (SELECT SUM(amount_usd) AS balance FROM ai_quota_ledger WHERE user_id = u.id) b ON true
        WHERE u.id = $1`,
      [userId],
    );
    const r = rows[0];
    if (!r) return { kind: "account-unavailable", reason: "not-found" };
    if (r.status !== "active") return { kind: "account-unavailable", reason: "disabled" };
    if (!r.approved) return { kind: "not-approved" };
    if (r.entries === "0" || r.balance === null) return { kind: "no-ledger" };
    return r.positive ? { kind: "allowed", balanceUsd: r.balance } : { kind: "exhausted", balanceUsd: r.balance };
  } catch (error) {
    return { kind: "error", error };
  }
}

/** 美元金額：最多 10 位小數的正數字串（例如 "5" 或 "0.012345"），上限 100000。 */
export const USD_PATTERN = /^(?:0|[1-9]\d{0,5})(?:\.\d{1,10})?$/;

export function isPositiveUsd(s: string): boolean {
  return USD_PATTERN.test(s) && Number(s) > 0 && Number(s) <= 100_000;
}

export async function appendGrant(db: Queryable, userId: string, amountUsd: string, grantedBy: string): Promise<void> {
  if (!isPositiveUsd(amountUsd)) throw new RangeError(`發放金額不合法：${amountUsd}`);
  await db.query(`INSERT INTO ai_quota_ledger (user_id, kind, amount_usd, granted_by) VALUES ($1, 'grant', $2, $3)`, [userId, amountUsd, grantedBy]);
}

export type AppendUsageResult = { kind: "recorded" } | { kind: "duplicate-call-id" };

/**
 * 記一筆扣用（給 P3-3）。costUsd 是這次呼叫的花費（正數，寫入時取負號）。
 * 同一個 litellm_call_id 第二次寫入回 duplicate-call-id，不重複扣；其他資料庫錯誤原樣丟出。
 * 0 元的呼叫也不記帳（CHECK 要求扣用為負）：呼叫端自己決定要不要記，不在這裡把 0 湊成負數。
 */
export async function appendUsage(db: Queryable, userId: string, costUsd: string, litellmCallId: string): Promise<AppendUsageResult> {
  if (!isPositiveUsd(costUsd)) throw new RangeError(`扣用金額不合法：${costUsd}`);
  try {
    await db.query(`INSERT INTO ai_quota_ledger (user_id, kind, amount_usd, litellm_call_id) VALUES ($1, 'usage', -($2::numeric), $3)`, [userId, costUsd, litellmCallId]);
    return { kind: "recorded" };
  } catch (err) {
    if (pgErrorCode(err) === "23505") return { kind: "duplicate-call-id" };
    throw err;
  }
}


