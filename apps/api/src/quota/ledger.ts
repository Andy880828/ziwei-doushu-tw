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
import { toLedgerUsage, type LlmCallRecord } from "@ziwei/agent";
import type { Queryable } from "../db/pool.ts";
import { pgErrorCode } from "../db/pool.ts";
import type { Logger } from "../logging/logger.ts";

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



/**
 * AI 端點拒絕呼叫時的 HTTP 回應（唯一決定點）。分類軸是「使用者現在該做什麼」：
 *   403 → 要找管理員（核可、加發額度、修帳本、帳號停用）：重試沒用
 *   503 → 系統暫時判斷不了：稍後再試
 * 畫面靠 status 與 code 分辨，不靠 message。回 null＝可以呼叫。
 */
export interface EligibilityRejection {
  status: 403 | 503;
  code: "ai_not_approved" | "ai_quota_exhausted" | "ai_quota_missing" | "account_disabled" | "quota_unavailable";
  message: string;
}

export function eligibilityRejection(e: AiEligibility): EligibilityRejection | null {
  switch (e.kind) {
    case "allowed":
      return null;
    case "not-approved":
      return { status: 403, code: "ai_not_approved", message: "AI 解讀需要管理員核可後才能使用，請聯絡管理員" };
    case "exhausted":
      return { status: 403, code: "ai_quota_exhausted", message: "AI 額度已經用完，請聯絡管理員加發" };
    case "no-ledger":
      return { status: 403, code: "ai_quota_missing", message: "AI 額度資料有誤，請聯絡管理員" };
    case "account-unavailable":
      return { status: 403, code: "account_disabled", message: "這個帳號已被停用，請聯絡管理員" };
    case "error":
      return { status: 503, code: "quota_unavailable", message: "暫時無法確認 AI 額度，請稍後再試" };
  }
}

/**
 * agent 迴圈的 recordUsage：每次 LLM 呼叫拿到回應後記一筆。toLedgerUsage 的三種結果各自處理：
 *   append        寫進帳本（同一個 call id 第二次寫入不重扣，記 warn）
 *   zero-cost     量到是 0 元：帳本不收 0，記 info
 *   unrecordable  花費未知或沒有 call id：這次呼叫可能有花錢但記不進帳本，一定寫 warn 讓管理員看見，不可默默略過
 * 資料庫錯誤原樣丟出：迴圈會以 RUN_ERROR usage_record_failed 結束這一輪（不在記不了帳的情況下繼續花錢）。
 *
 * 額度用完時的行為：先擋下一輪，不在一輪中途打斷。端點只在一輪開始前呼叫 aiEligibility；
 * 一輪之中即使餘額扣到 0 以下也讓它跑完（使用者已經看到一半的回答，中途切斷只會浪費已花的錢），
 * 下一輪開始時才以 ai_quota_exhausted 拒絕。單輪最多能超扣多少由 RUN_LIMITS（agent/runtime.ts）決定。
 */
export function ledgerRecorder(db: Queryable, userId: string, log: Logger, fields: Record<string, string>): (rec: LlmCallRecord) => Promise<void> {
  return async (rec) => {
    const base = { ...fields, userId, callId: rec.litellmCallId, callOutcome: rec.outcome, costKind: rec.cost.kind };
    const l = toLedgerUsage(rec);
    switch (l.kind) {
      case "append": {
        const r = await appendUsage(db, userId, l.costUsd, l.litellmCallId);
        if (r.kind === "duplicate-call-id") log.warn("同一個 call id 已經記過帳，這次不重扣", base);
        else log.debug("記入額度帳本", { ...base, costUsd: l.costUsd });
        return;
      }
      case "zero-cost":
        log.info("LLM 呼叫花費為 0，不記帳", base);
        return;
      case "unrecordable":
        log.warn("LLM 呼叫的花費記不進額度帳本", { ...base, reason: l.reason, costReason: rec.cost.kind === "unknown" ? rec.cost.reason : undefined });
        return;
    }
  };
}
