// 排盤 API：出生資料 → 命盤 DTO（契約在 @ziwei/contracts）。
//
//   POST /charts/compute         匿名可用，有速率限制（同一個 IP，app.ts defaultRateLimits 的 computeByIp）
//   GET  /charts/:id/computed    要登入；用保存的出生輸入與設定組重算。別人的命盤回 404（與不存在相同，見 charts.controller.ts）
//
// 回應：
//   200  ComputeChartResponse，依 kind 分流（chart／needs-overlap-choice／needs-input-fix）。
//        「排不出盤」是這個查詢的正常答案（前端要據此請使用者選擇或修正），不是請求格式錯誤，所以不用 4xx。
//        時間層在 asOf 沒給時是 needs-as-of：後端不讀時鐘。
//   400  validation_failed：形狀、列舉、多出欄位、asOf 格式或超出曆法範圍；fields 指向欄位。
//   429  too_many_attempts（只有匿名端點）。
//   500  chart_compute_failed：引擎丟出例外（程式錯誤）。完整錯誤與 stack 只進 log，回應是固定文案，
//        不含例外訊息——例外訊息可能帶出輸入的值（出生資料是個資）或內部結構。
//
// log 不記出生資料（個資），只記設定組與有沒有 asOf。
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from "@nestjs/common";
import { computeChartRequestSchema, computedChartQuerySchema, type ComputeChartResponse } from "@ziwei/contracts";
import type { ChartProfileId } from "@ziwei/domain";
import type { BirthInput, Ymd } from "@ziwei/engine";
import type { Request } from "express";
import { z } from "zod";
import type { UserRow } from "../accounts/users.repo.ts";
import type { RateLimits } from "../auth/auth.controller.ts";
import type { Db } from "../db/pool.ts";
import { CurrentUser, Public } from "../http/auth.guard.ts";
import { ApiError, notFound, parseInput, validationError } from "../http/errors.ts";
import { clientIp, tooMany } from "../http/rate-limit.ts";
import { CHART_COMPUTE, DB, LOGGER, RATE_LIMITS } from "../http/tokens.ts";
import type { Logger } from "../logging/logger.ts";
import { asOfInRange, type ComputeChart } from "./chart-dto.ts";
import { getChart } from "./charts.repo.ts";

const idParam = z.uuid({ message: "不是合法的 id" });

/** 引擎例外時的固定回應。訊息不含任何例外內容。 */
export const CHART_COMPUTE_FAILED = { code: "chart_compute_failed", message: "排盤時發生錯誤，請稍後再試" } as const;

function asOfOf(raw: string | undefined): Ymd | undefined {
  if (raw === undefined) return undefined;
  const ymd = asOfInRange(raw);
  if (ymd === null) throw validationError([{ path: "asOf", code: "out_of_range", message: "這個日期超出曆法資料表支援的範圍" }]);
  return ymd;
}

@Controller("charts")
export class ChartComputeController {
  private readonly log: Logger;
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
    @Inject(RATE_LIMITS) private readonly limits: RateLimits,
    @Inject(CHART_COMPUTE) private readonly compute: ComputeChart,
  ) {
    this.log = logger.child("chart-compute");
  }

  @Public()
  @Post("compute")
  @HttpCode(200)
  computeAnonymous(@Body() body: unknown, @Req() req: Request): ComputeChartResponse {
    const ip = clientIp(req);
    const wait = this.limits.computeByIp.blockedFor(ip);
    if (wait !== null) throw tooMany(wait);
    this.limits.computeByIp.hit(ip);
    const input = parseInput(computeChartRequestSchema, body);
    return this.run(input.birth, input.profile, asOfOf(input.asOf), null);
  }

  @Get(":id/computed")
  async computeSaved(@CurrentUser() user: UserRow, @Param("id") rawId: string, @Query() query: unknown): Promise<ComputeChartResponse> {
    const id = parseInput(idParam, rawId, "id");
    const q = parseInput(computedChartQuerySchema, query);
    const chart = await getChart(this.db, user.id, id);
    if (!chart) throw notFound("這張命盤");
    return this.run(chart.birth, chart.profile, asOfOf(q.asOf), chart.id);
  }

  private run(birth: BirthInput, profile: ChartProfileId, asOf: Ymd | undefined, chartId: string | null): ComputeChartResponse {
    try {
      return this.compute({ birth, profile, ...(asOf !== undefined ? { asOf } : {}) });
    } catch (err) {
      this.log.error("排盤失敗：引擎丟出例外", err, { profile, hasAsOf: asOf !== undefined, ...(chartId !== null ? { chartId } : {}) });
      throw new ApiError(500, CHART_COMPUTE_FAILED.code, CHART_COMPUTE_FAILED.message);
    }
  }
}
