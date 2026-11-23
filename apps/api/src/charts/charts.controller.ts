// 命盤的保存 API。只存出生輸入；排盤由 P3-4 的排盤 API 從輸入重算。
//
// 別人的命盤回 404（不是 403）：查詢一律帶 user_id 條件，「不存在」與「不是你的」在資料層就是同一件事；
// 回 403 等於告訴對方「這個 id 存在」。對話同理。
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post } from "@nestjs/common";
import { z } from "zod";
import type { UserRow } from "../accounts/users.repo.ts";
import type { Db } from "../db/pool.ts";
import { CurrentUser } from "../http/auth.guard.ts";
import { notFound, parseInput } from "../http/errors.ts";
import { DB, LOGGER } from "../http/tokens.ts";
import type { Logger } from "../logging/logger.ts";
import { assertChartable, birthInputSchema, chartProfileSchema } from "./birth-input.ts";
import { deleteAllCharts, deleteChart, getChart, insertChart, listCharts, renameChart, type ChartRecord } from "./charts.repo.ts";

const idParam = z.uuid({ message: "不是合法的 id" });
const nameSchema = z.string().trim().min(1, { message: "名稱不可空白" }).max(60, { message: "名稱最多 60 個字元" });
const createSchema = z.strictObject({ name: nameSchema, profile: chartProfileSchema, birth: birthInputSchema });
const renameSchema = z.strictObject({ name: nameSchema });

function view(c: ChartRecord): { id: string; name: string; profile: string; birth: unknown; createdAt: string; updatedAt: string } {
  return { id: c.id, name: c.name, profile: c.profile, birth: c.birth, createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString() };
}

@Controller("charts")
export class ChartsController {
  private readonly log: Logger;
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) logger: Logger,
  ) {
    this.log = logger.child("charts");
  }

  @Post()
  async create(@CurrentUser() user: UserRow, @Body() body: unknown): Promise<{ chart: ReturnType<typeof view> }> {
    const input = parseInput(createSchema, body);
    assertChartable(input.birth, input.profile, "birth");
    const chart = await insertChart(this.db, user.id, input);
    this.log.info("保存命盤", { userId: user.id, chartId: chart.id });
    return { chart: view(chart) };
  }

  @Get()
  async list(@CurrentUser() user: UserRow): Promise<{ charts: ReturnType<typeof view>[] }> {
    return { charts: (await listCharts(this.db, user.id)).map(view) };
  }

  @Get(":id")
  async get(@CurrentUser() user: UserRow, @Param("id") rawId: string): Promise<{ chart: ReturnType<typeof view> }> {
    const chart = await getChart(this.db, user.id, parseInput(idParam, rawId, "id"));
    if (!chart) throw notFound("這張命盤");
    return { chart: view(chart) };
  }

  @Patch(":id")
  async rename(@CurrentUser() user: UserRow, @Param("id") rawId: string, @Body() body: unknown): Promise<{ chart: ReturnType<typeof view> }> {
    const id = parseInput(idParam, rawId, "id");
    const input = parseInput(renameSchema, body);
    const chart = await renameChart(this.db, user.id, id, input.name);
    if (!chart) throw notFound("這張命盤");
    return { chart: view(chart) };
  }

  /** 刪除單筆；這張命盤底下的對話一起刪掉。 */
  @Delete(":id")
  @HttpCode(204)
  async remove(@CurrentUser() user: UserRow, @Param("id") rawId: string): Promise<void> {
    const id = parseInput(idParam, rawId, "id");
    if (!(await deleteChart(this.db, user.id, id))) throw notFound("這張命盤");
    this.log.info("刪除命盤", { userId: user.id, chartId: id });
  }

  /** 清空全部命盤（連帶全部對話）。 */
  @Delete()
  async clear(@CurrentUser() user: UserRow): Promise<{ deleted: number }> {
    const deleted = await deleteAllCharts(this.db, user.id);
    this.log.info("清空命盤", { userId: user.id, deleted });
    return { deleted };
  }
}
