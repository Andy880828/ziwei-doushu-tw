// API 錯誤格式的唯一決定點。所有錯誤回應都是：
//   { "error": { "code": "<分類>", "message": "<給人看的中文>", "fields"?: [{ "path": "a.b", "code": "...", "message": "..." }] } }
// 驗證錯誤一律 400、code 是 validation_failed，fields 指出哪個欄位錯。
// 未預期的錯誤一律 500 internal_error，訊息固定，不把內部錯誤內容回給前端；完整錯誤與 stack 寫進 log。
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Request, Response } from "express";
import { z } from "zod";
import type { Logger } from "../logging/logger.ts";

// zod 的預設錯誤訊息改用繁體中文（台灣）。全域設定，唯一決定點在這裡；schema 自己寫了 message 的照舊用自己的。
z.config(z.locales.zhTW());

export interface FieldError {
  path: string;
  code: string;
  message: string;
}

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: FieldError[],
    readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const notFound = (what: string): ApiError => new ApiError(404, "not_found", `找不到${what}`);

export function validationError(fields: FieldError[]): ApiError {
  return new ApiError(400, "validation_failed", "輸入不合法，請檢查標示的欄位", fields);
}

/** 用 zod 驗證跨信任邊界的輸入；失敗丟 400，fields 用點號路徑（陣列索引也是一段，例如 messages.0.role）。 */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown, prefix = ""): z.infer<S> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  const join = (segs: readonly PropertyKey[]): string => [prefix, ...segs.map(String)].filter((s) => s !== "").join(".") || "(root)";
  throw validationError(
    r.error.issues.flatMap((i): FieldError[] =>
      // 多出來的欄位：每個欄位各回一筆，path 指向那個欄位本身
      i.code === "unrecognized_keys"
        ? i.keys.map((k) => ({ path: join([...i.path, k]), code: "unrecognized_key", message: "不認得的欄位" }))
        : [{ path: join(i.path), code: i.code, message: i.message }],
    ),
  );
}

interface ErrorBody {
  error: { code: string; message: string; fields?: FieldError[] };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(private readonly log: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const { status, body, headers } = this.toResponse(exception, req);
    if (status >= 500) this.log.error("請求處理失敗", exception, { method: req.method, route: routeOf(req), status });
    if (headers) for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.status(status).json(body);
  }

  private toResponse(exception: unknown, req: Request): { status: number; body: ErrorBody; headers?: Record<string, string> | undefined } {
    if (exception instanceof ApiError) {
      const error: ErrorBody["error"] = { code: exception.code, message: exception.message };
      if (exception.fields) error.fields = exception.fields;
      return { status: exception.status, body: { error }, headers: exception.headers };
    }
    // express 的 body parser：JSON 壞掉、太大、編碼不對。NestJS 的 express adapter 會把它包成 HttpException，原始錯誤在 cause
    const raw = exception instanceof HttpException && exception.cause !== undefined ? exception.cause : exception;
    const bodyParserType = (raw as { type?: unknown } | null)?.type;
    if (typeof bodyParserType === "string" && raw instanceof Error && "status" in raw) {
      const status = Number((raw as { status: unknown }).status);
      if (bodyParserType === "entity.parse.failed") return { status: 400, body: { error: { code: "invalid_json", message: "請求內容不是合法的 JSON" } } };
      if (bodyParserType === "entity.too.large") return { status: 413, body: { error: { code: "payload_too_large", message: "請求內容太大" } } };
      if (status >= 400 && status < 500) return { status, body: { error: { code: "bad_request", message: "請求格式不正確" } } };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === 404) return { status, body: { error: { code: "route_not_found", message: `沒有這個端點：${req.method} ${req.path}` } } };
      if (status < 500) return { status, body: { error: { code: "bad_request", message: "請求格式不正確" } } };
    }
    return { status: 500, body: { error: { code: "internal_error", message: "伺服器發生錯誤，請稍後再試" } } };
  }
}

/** 由靜態檔中介（static-site.ts）處理的請求。log 記成 "(static)"，不和真的沒對到路由的 "(unmatched)" 混在一起 */
const staticRequests = new WeakSet<Request>();

/** 靜態檔中介接手一個請求時呼叫（不論送出檔案或回 404） */
export function markStatic(req: Request): void {
  staticRequests.add(req);
}

/** log 用的路由樣板（/charts/:id），不用實際路徑，避免把路徑參數以外的東西帶進 log。 */
export function routeOf(req: Request): string {
  if (staticRequests.has(req)) return "(static)";
  const route = (req as { route?: { path?: unknown } }).route;
  return typeof route?.path === "string" ? (req.baseUrl ?? "") + route.path : "(unmatched)";
}
