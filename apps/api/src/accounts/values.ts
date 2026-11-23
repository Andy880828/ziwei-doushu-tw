// 帳號相關列舉的唯一決定點（TS 端）。資料庫的 CHECK 約束寫著同一組值，
// apps/api/test/api.test.ts 的 schema 稽核會比對兩邊，有一邊改了另一邊沒跟上會紅。
export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["active", "disabled"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LEDGER_KINDS = ["grant", "usage"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const MESSAGE_ROLES = ["user", "assistant"] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];
