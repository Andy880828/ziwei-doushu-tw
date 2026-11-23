// 結構化 log：一行一筆 JSON，寫到 stdout（error 寫 stderr）。輪替交給執行環境（docker 的 log driver 設 max-size／max-file），
// 程式不自己開檔，避免多一個要維運的檔案輪替元件。
//
// 欄位：time、level、module、msg、requestId（在 HTTP 請求內才有）、以及呼叫端給的 fields。
// 錯誤用 err 欄位，帶完整 stack 與 PostgreSQL 的 SQLSTATE 等欄位（見 serializeError）。
//
// 禁止寫進 log 的內容（apps/api/test/api.test.ts 的 log 掃描測試守著）：
//   密碼、session token（含它的雜湊）、出生資料、對話內容。
// 所以這裡沒有「把 request body 整包記下來」的入口；呼叫端只能給已知安全的欄位。
import { AsyncLocalStorage } from "node:async_hooks";
import type { LoggerService } from "@nestjs/common";

export type LogLevel = "debug" | "info" | "warn" | "error";
const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type LogFields = Record<string, string | number | boolean | null | undefined>;

interface RequestContext {
  requestId: string;
}
export const requestContext = new AsyncLocalStorage<RequestContext>();

/**
 * 錯誤 → 可記錄的物件。PostgreSQL 錯誤保留 code（SQLSTATE）、table、column、constraint、routine；
 * 刻意不取 detail 與 where：detail 會帶出違反約束的那筆值（例如「Key (username_key)=(alice)」），
 * 可能是使用者輸入。message 本身保留。
 */
export function serializeError(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { type: typeof err, value: String(err) };
  const e = err as Error & Record<string, unknown>;
  const out: Record<string, unknown> = { name: e.name, message: e.message, stack: e.stack };
  for (const k of ["code", "table", "column", "constraint", "routine", "severity", "errno", "syscall", "address", "port"] as const) {
    if (e[k] !== undefined) out[k] = e[k];
  }
  if (e.cause !== undefined) out.cause = serializeError(e.cause);
  return out;
}

export class Logger {
  constructor(
    private readonly module: string,
    private readonly minLevel: LogLevel = "info",
  ) {}

  child(module: string): Logger {
    return new Logger(module, this.minLevel);
  }

  debug(msg: string, fields?: LogFields): void {
    this.write("debug", msg, fields);
  }
  info(msg: string, fields?: LogFields): void {
    this.write("info", msg, fields);
  }
  warn(msg: string, fields?: LogFields, err?: unknown): void {
    this.write("warn", msg, fields, err);
  }
  error(msg: string, err: unknown, fields?: LogFields): void {
    this.write("error", msg, fields, err);
  }

  private write(level: LogLevel, msg: string, fields?: LogFields, err?: unknown): void {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[this.minLevel]) return;
    const line: Record<string, unknown> = { time: new Date().toISOString(), level, module: this.module, msg };
    const ctx = requestContext.getStore();
    if (ctx) line.requestId = ctx.requestId;
    if (fields) for (const [k, v] of Object.entries(fields)) if (v !== undefined) line[k] = v;
    if (err !== undefined) line.err = serializeError(err);
    const text = JSON.stringify(line) + "\n";
    if (level === "error") process.stderr.write(text);
    else process.stdout.write(text);
  }
}

export function parseLogLevel(raw: string | undefined): LogLevel {
  if (raw === undefined || raw === "") return "info";
  if (raw in LEVEL_ORDER) return raw as LogLevel;
  throw new Error(`APP_LOG_LEVEL 只接受 debug／info／warn／error，目前是「${raw}」`);
}

/** 讓 NestJS 框架自己的訊息（路由對應、啟動）也走同一個格式。 */
export class NestLoggerAdapter implements LoggerService {
  constructor(private readonly root: Logger) {}
  log(message: unknown, context?: string): void {
    this.root.child(`nest:${context ?? "core"}`).info(String(message));
  }
  error(message: unknown, stack?: string, context?: string): void {
    const err = message instanceof Error ? message : Object.assign(new Error(String(message)), stack ? { stack } : {});
    this.root.child(`nest:${context ?? "core"}`).error("NestJS 回報錯誤", err);
  }
  warn(message: unknown, context?: string): void {
    this.root.child(`nest:${context ?? "core"}`).warn(String(message));
  }
  debug(message: unknown, context?: string): void {
    this.root.child(`nest:${context ?? "core"}`).debug(String(message));
  }
  verbose(message: unknown, context?: string): void {
    this.root.child(`nest:${context ?? "core"}`).debug(String(message));
  }
}
