// charts 表的存取。每個查詢都帶 user_id 條件：別人的命盤與不存在的命盤在這一層就分不出來（見 charts.controller.ts 為什麼回 404）。
import type { ChartProfileId } from "@ziwei/domain";
import type { BirthInput } from "@ziwei/engine";
import type { Queryable } from "../db/pool.ts";

export interface ChartRecord {
  id: string;
  name: string;
  profile: ChartProfileId;
  birth: BirthInput;
  createdAt: Date;
  updatedAt: Date;
}

const COLS = `id, name, profile, birth_input AS birth, created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function insertChart(db: Queryable, userId: string, c: { name: string; profile: ChartProfileId; birth: BirthInput }): Promise<ChartRecord> {
  const { rows } = await db.query<ChartRecord>(
    `INSERT INTO charts (user_id, name, profile, birth_input) VALUES ($1, $2, $3, $4) RETURNING ${COLS}`,
    [userId, c.name, c.profile, JSON.stringify(c.birth)],
  );
  return rows[0]!;
}

export async function listCharts(db: Queryable, userId: string): Promise<ChartRecord[]> {
  const { rows } = await db.query<ChartRecord>(`SELECT ${COLS} FROM charts WHERE user_id = $1 ORDER BY created_at DESC, id`, [userId]);
  return rows;
}

export async function getChart(db: Queryable, userId: string, id: string): Promise<ChartRecord | null> {
  const { rows } = await db.query<ChartRecord>(`SELECT ${COLS} FROM charts WHERE user_id = $1 AND id = $2`, [userId, id]);
  return rows[0] ?? null;
}

export async function renameChart(db: Queryable, userId: string, id: string, name: string): Promise<ChartRecord | null> {
  const { rows } = await db.query<ChartRecord>(
    `UPDATE charts SET name = $3, updated_at = now() WHERE user_id = $1 AND id = $2 RETURNING ${COLS}`,
    [userId, id, name],
  );
  return rows[0] ?? null;
}

/** 刪除單筆；該命盤的對話經外鍵連帶刪除。 */
export async function deleteChart(db: Queryable, userId: string, id: string): Promise<boolean> {
  const r = await db.query(`DELETE FROM charts WHERE user_id = $1 AND id = $2`, [userId, id]);
  return r.rowCount === 1;
}

/** 清空：刪掉這個使用者的全部命盤（連帶全部對話），回傳刪了幾張。 */
export async function deleteAllCharts(db: Queryable, userId: string): Promise<number> {
  const r = await db.query(`DELETE FROM charts WHERE user_id = $1`, [userId]);
  return r.rowCount ?? 0;
}
