// 出處卡的資料端點與健康檢查。
//
//   GET /charts/:id/sources?topic=&asOf=&units=content:1,render:2
//     要登入；只能看自己的盤，別人的盤回 404（與不存在相同，見 charts.controller.ts）。
//     用保存的出生輸入重算命盤，以同一個主題、asOf 與全站的倪師層重查讀本，回傳每個單元的繁體文字、授權、來源、是否倪師內容。
//     單元鍵不在這份讀本裡（不存在、屬於別的主題或別的盤、倪師層關閉時被移除）就 400，fields 指到那一個鍵。
//     圖譜不可用 503 knowledge_unavailable。
//   GET /health
//     不用登入。API 活著就 200；知識圖譜的狀態另外列（不可用時其餘功能照常）。
import { Controller, Get, Inject, Param, Query } from "@nestjs/common";
import { sourceCardsQuerySchema, type HealthResponse, type SourceCardsResponse } from "@ziwei/contracts";
import { z } from "zod";
import type { UserRow } from "../accounts/users.repo.ts";
import { asOfInRange } from "../charts/chart-dto.ts";
import { getChart } from "../charts/charts.repo.ts";
import { buildChartContext } from "../agent/chart-view.ts";
import type { Db } from "../db/pool.ts";
import { CurrentUser, Public } from "../http/auth.guard.ts";
import { ApiError, notFound, parseInput, validationError } from "../http/errors.ts";
import { DB, KNOWLEDGE, LOGGER } from "../http/tokens.ts";
import type { Logger } from "../logging/logger.ts";
import { cardsOf, readingFor, unknownKeys } from "./readings.ts";
import { KNOWLEDGE_UNAVAILABLE, type KnowledgeRuntime } from "./runtime.ts";

const idParam = z.uuid({ message: "不是合法的 id" });

@Controller()
export class SourcesController {
  private readonly log: Logger;
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
    @Inject(KNOWLEDGE) private readonly knowledge: KnowledgeRuntime,
  ) {
    this.log = logger.child("sources");
  }

  @Public()
  @Get("health")
  health(): HealthResponse {
    const k = this.knowledge;
    return { status: "ok", knowledge: k.kind === "ready" ? { status: "ready", niLayer: k.niLayer ? "on" : "off" } : { status: "unavailable", reason: k.reason } };
  }

  @Get("charts/:id/sources")
  async sources(@CurrentUser() user: UserRow, @Param("id") rawId: string, @Query() query: unknown): Promise<SourceCardsResponse> {
    const id = parseInput(idParam, rawId, "id");
    const q = parseInput(sourceCardsQuerySchema, query);
    const asOf = asOfInRange(q.asOf);
    if (asOf === null) throw validationError([{ path: "asOf", code: "out_of_range", message: "這個日期超出曆法資料表支援的範圍" }]);
    const k = this.knowledge;
    if (k.kind !== "ready") throw new ApiError(503, KNOWLEDGE_UNAVAILABLE.code, KNOWLEDGE_UNAVAILABLE.message);
    const chart = await getChart(this.db, user.id, id);
    if (!chart) throw notFound("這張命盤");
    const built = buildChartContext(chart.id, chart.birth, chart.profile);
    if (built.kind !== "ok") {
      this.log.error("保存的命盤排不出來", new Error(`chartFromBirth 回傳 ${built.reason}`), { userId: user.id, chartId: chart.id });
      throw new ApiError(409, "chart_unchartable", "這張命盤目前排不出來，請重新編輯出生資料");
    }
    const reading = readingFor(k, built.ctx.chart, asOf, q.topic);
    const missing = unknownKeys(reading, q.units);
    if (missing.length > 0) {
      this.log.info("出處卡的單元不在讀本裡", { userId: user.id, chartId: chart.id, topic: q.topic, missing: missing.length });
      throw validationError(missing.map((key) => ({ path: `units.${q.units.indexOf(key)}`, code: "not_in_reading", message: "這個單元不在這張盤這個主題的讀本裡" })));
    }
    return { topic: q.topic, asOf: q.asOf, cards: cardsOf(k, reading, q.units) };
  }
}
