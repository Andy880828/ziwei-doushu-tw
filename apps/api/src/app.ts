// 組裝 NestJS 應用：注入 token、全域守衛、錯誤格式、request id 與 access log。
import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { Module, type DynamicModule } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { AdminController } from "./accounts/admin.controller.ts";
import { AgentController } from "./agent/agent.controller.ts";
import type { AgentRuntimeResult } from "./agent/runtime.ts";
import { AuthController, type RateLimits } from "./auth/auth.controller.ts";
import { CalendarController } from "./calendar/calendar.controller.ts";
import { ChartComputeController } from "./charts/compute.controller.ts";
import { computeChart, type ComputeChart } from "./charts/chart-dto.ts";
import { ChartsController } from "./charts/charts.controller.ts";
import { ConversationsController } from "./conversations/conversations.controller.ts";
import type { Db } from "./db/pool.ts";
import { AuthGuard } from "./http/auth.guard.ts";
import { ApiExceptionFilter, routeOf } from "./http/errors.ts";
import { RateLimiter } from "./http/rate-limit.ts";
import { apiPrefix, securityHeaders, staticSite } from "./http/static-site.ts";
import { AGENT_RUNTIME, CHART_COMPUTE, DB, KNOWLEDGE, LOGGER, RATE_LIMITS } from "./http/tokens.ts";
import type { KnowledgeRuntime } from "./knowledge/runtime.ts";
import { SourcesController } from "./knowledge/sources.controller.ts";
import { OverviewController } from "./overview/overview.controller.ts";
import { NestLoggerAdapter, requestContext, type Logger } from "./logging/logger.ts";

const MINUTE = 60_000;

export function defaultRateLimits(): RateLimits {
  return {
    // 同一個名稱 15 分鐘內登入失敗 10 次就先擋（不論帳號存在與否，回應都一樣）
    loginByName: new RateLimiter({ limit: 10, windowMs: 15 * MINUTE }),
    // 同一個 IP 15 分鐘內登入失敗 30 次（擋換名稱猜）
    loginByIp: new RateLimiter({ limit: 30, windowMs: 15 * MINUTE }),
    // 同一個 IP 一小時內最多註冊 10 次
    registerByIp: new RateLimiter({ limit: 10, windowMs: 60 * MINUTE }),
    // 匿名排盤：同一個 IP 每分鐘 60 次。一般使用（改輸入、切設定組、換 asOf）一分鐘遠低於這個數；
    // 擋的是批量爬盤。排一張盤是毫秒級的純計算，這個上限不是為了保護 CPU。
    computeByIp: new RateLimiter({ limit: 60, windowMs: MINUTE }),
  };
}

@Module({})
class ApiModule {
  static create(db: Db, log: Logger, limits: RateLimits, agent: AgentRuntimeResult, knowledge: KnowledgeRuntime, compute: ComputeChart): DynamicModule {
    return {
      module: ApiModule,
      controllers: [AuthController, AdminController, ChartComputeController, CalendarController, ChartsController, ConversationsController, AgentController, SourcesController, OverviewController],
      providers: [
        { provide: DB, useValue: db },
        { provide: LOGGER, useValue: log },
        { provide: RATE_LIMITS, useValue: limits },
        { provide: AGENT_RUNTIME, useValue: agent },
        { provide: KNOWLEDGE, useValue: knowledge },
        { provide: CHART_COMPUTE, useValue: compute },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}

export interface AppOverrides {
  limits?: RateLimits;
  /** 排盤管線；只有測試的故障注入入口（test/fault-entry.ts）會換掉 */
  computeChart?: ComputeChart;
  /** 前端靜態檔目錄（APP_STATIC_DIR）。給了才掛靜態檔與 /api 前綴；不給＝只提供 API */
  staticDir?: string | null;
}

export async function createApp(db: Db, log: Logger, agent: AgentRuntimeResult, knowledge: KnowledgeRuntime, overrides: AppOverrides = {}): Promise<NestExpressApplication> {
  const module = ApiModule.create(db, log, overrides.limits ?? defaultRateLimits(), agent, knowledge, overrides.computeChart ?? computeChart);
  const app = await NestFactory.create<NestExpressApplication>(module, {
    logger: new NestLoggerAdapter(log),
    bodyParser: false,
  });
  const http = log.child("http");
  // request id：每個請求一個，放進回應標頭與這個請求期間的每一行 log
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    res.setHeader("X-Request-Id", requestId);
    const started = performance.now();
    res.on("finish", () => {
      requestContext.run({ requestId }, () =>
        http.info("request", { method: req.method, route: routeOf(req), status: res.statusCode, durationMs: Math.round(performance.now() - started) }),
      );
    });
    requestContext.run({ requestId }, next);
  });
  // 部署時 api 兼送前端：安全標頭 → 剝 /api 前綴 → 靜態檔（/api 的請求放行給路由）。沒設目錄就完全不掛
  if (overrides.staticDir) app.use(securityHeaders, apiPrefix, staticSite(overrides.staticDir));
  // body parser 自己掛，才能讓它的錯誤（JSON 壞掉、太大）也走統一的錯誤格式
  app.useBodyParser("json", { limit: "256kb" });
  app.useGlobalFilters(new ApiExceptionFilter(log.child("http")));
  app.set("trust proxy", false);
  app.disable("x-powered-by");
  return app;
}
