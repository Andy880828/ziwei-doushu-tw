// chart_overview_sections 的存取（migration 0004）。每個查詢都帶 user_id：別人的盤與不存在的盤在這一層分不出來（同 charts.repo.ts）。
import type { Queryable } from "../db/pool.ts";

export interface OverviewRowRecord {
  sectionId: string;
  status: "ready" | "failed";
  /** 原樣的 jsonb；讀出後一律再過 overviewSectionInputSchema（資料庫裡的形狀不是信任邊界內的型別） */
  params: unknown;
  errorCode: string | null;
  asOf: string;
  lunarYear: number;
  niLayer: boolean;
  graphDigest: string;
  promptVersion: string;
  updatedAt: Date;
}

/** 這一列生成時的條件（stale 由它與現在比出來） */
export interface OverviewRowBasis {
  asOf: string;
  lunarYear: number;
  niLayer: boolean;
  graphDigest: string;
  promptVersion: string;
}

export type OverviewRowWrite = ({ status: "ready"; params: Record<string, unknown> } | { status: "failed"; errorCode: string }) & OverviewRowBasis;

const COLS = `section_id AS "sectionId", status, params, error_code AS "errorCode", to_char(as_of, 'YYYY-MM-DD') AS "asOf", lunar_year AS "lunarYear",
  ni_layer AS "niLayer", graph_digest AS "graphDigest", prompt_version AS "promptVersion", updated_at AS "updatedAt"`;

export async function listOverviewRows(db: Queryable, userId: string, chartId: string): Promise<OverviewRowRecord[]> {
  const { rows } = await db.query<OverviewRowRecord>(`SELECT ${COLS} FROM chart_overview_sections WHERE user_id = $1 AND chart_id = $2 ORDER BY section_id`, [userId, chartId]);
  return rows;
}

/**
 * 寫入一段（同一段覆寫）。failed 不蓋掉已有參數的列：重生失敗時保留舊的白話（它仍會依條件顯示 ready 或 stale），
 * 回傳 false 表示這次沒有寫入。命盤在生成途中被刪掉時外鍵會擋下（23503），由呼叫端處理。
 */
export async function upsertOverviewRow(db: Queryable, userId: string, chartId: string, sectionId: string, w: OverviewRowWrite): Promise<boolean> {
  const params = w.status === "ready" ? JSON.stringify(w.params) : null;
  const errorCode = w.status === "failed" ? w.errorCode : null;
  const r = await db.query(
    `INSERT INTO chart_overview_sections (chart_id, user_id, section_id, status, params, error_code, as_of, lunar_year, ni_layer, graph_digest, prompt_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (chart_id, section_id) DO UPDATE SET
       status = EXCLUDED.status, params = EXCLUDED.params, error_code = EXCLUDED.error_code, as_of = EXCLUDED.as_of, lunar_year = EXCLUDED.lunar_year,
       ni_layer = EXCLUDED.ni_layer, graph_digest = EXCLUDED.graph_digest, prompt_version = EXCLUDED.prompt_version, updated_at = now()
     WHERE chart_overview_sections.user_id = EXCLUDED.user_id AND (EXCLUDED.status = 'ready' OR chart_overview_sections.params IS NULL)`,
    [chartId, userId, sectionId, w.status, params, errorCode, w.asOf, w.lunarYear, w.niLayer, w.graphDigest, w.promptVersion],
  );
  return r.rowCount === 1;
}

/** 刪掉這張盤的全部段落，回傳刪了幾列。之後再打開這張盤會重新自動生成。 */
export async function deleteOverviewRows(db: Queryable, userId: string, chartId: string): Promise<number> {
  const r = await db.query(`DELETE FROM chart_overview_sections WHERE user_id = $1 AND chart_id = $2`, [userId, chartId]);
  return r.rowCount ?? 0;
}
