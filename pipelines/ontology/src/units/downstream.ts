// `units build` 與下游表的契約：唯一決定點。
//
// units build 只重建自己擁有的表（schema.ts 的 OWN_TABLES），不再 DROP 整個 kg schema。
// 別的指令建的表（kg.rules、kg.nc_free_variants…）若有外鍵指向這些表，重建時：
//   1. 先記下下游引用到的每一列「身分」（identity：單元的類別與原文、樣板原文…，見 IDENTITY）；
//   2. DROP 自己的表（CASCADE 只會拿掉下游的外鍵約束，不會刪下游的資料），重建、寫入；
//   3. 逐一比對：下游引用的 id 在新表裡還在、而且身分相同 → 把外鍵原樣加回去；
//      任何一筆不同（例：v4_norm 重新入庫使 lines.id 位移、分類規則改了讓某行不再是內容單元）
//      → 這張下游表（連同 companions）整張移除，build 以非 0 結束並印出要重跑的指令。
// 不做「沿用舊列、只改 id」的修補：下游的內容（規則、草稿）是對舊單元算出來的，換了單元就要重算。
//
// 為什麼不在下游表存 sha256：身分比對在這裡一次做完，下游表不必各自多一欄、也不會有人忘了填；
// 而且 units.id 只要 v4_norm 不重新入庫就是穩定的（id＝v4_norm.lines.id），比對通常全數相同。
import type pg from "pg";
import { KG } from "./schema.ts";

/** 被下游引用時，用來判斷「是不是同一列」的欄位（SQL 運算式，別名 x 是被引用的表）。 */
export const IDENTITY: Readonly<Record<string, { sql: string; why: string }>> = {
  units: {
    sql: `concat_ws(chr(31), x.klass, x.kind, x.lead, (SELECT t.template_s FROM kg.templates t WHERE t.id = x.template_id), x.slots_s::text, x.trail)`,
    why: "類別、版面角色與原文（樣板＋槽位＋頭尾空白）",
  },
  templates: {
    sql: `concat_ws(chr(31), x.klass, x.template_s, x.slot_kinds::text)`,
    why: "樣板原文、槽位種類與類別",
  },
  sources: {
    sql: `concat_ws(chr(31), x.dataset, x.release_tag, x.license_spdx)`,
    why: "來源與授權",
  },
};

export interface Downstream {
  /** 一起失效的表（同一個指令建的統計表等） */
  companions: readonly string[];
  /** 失效後要依序重跑的指令（工作目錄 repo 根目錄） */
  rerun: readonly string[];
  /** 這張下游表對某個被引用表要多比的欄位（覆寫 IDENTITY） */
  identity?: Readonly<Record<string, string>>;
}

/** 有外鍵指向 units build 自有表的下游表。新增下游表時要登記在這裡，否則 build 會直接擋下（不猜）。 */
export const DOWNSTREAM: Readonly<Record<string, Downstream>> = {
  rules: {
    companions: ["induce_stats"],
    rerun: ["pnpm --filter @ziwei/ontology-pipeline induce", "pnpm --filter @ziwei/ontology-pipeline induce:verify"],
  },
  nc_free_variants: {
    companions: [],
    // 草稿只對 nc = mixed 的單元有意義：倪師類別改判（nc.ts 的 NC_BLOCKS）也要讓它失效
    identity: { units: `concat_ws(chr(31), x.klass, x.kind, x.nc, x.lead, (SELECT t.template_s FROM kg.templates t WHERE t.id = x.template_id), x.slots_s::text, x.trail)` },
    rerun: [
      "cd pipelines/ontology && node --import tsx src/sources/main.ts load-drafts",
      "cd pipelines/ontology && node --import tsx src/sources/main.ts verify",
    ],
  },
};

/** 指向自有表的外鍵（pg_constraint 讀出）。 */
export interface DownstreamFk {
  table: string;
  name: string;
  def: string;
  column: string;
  refTable: string;
}

export interface FkCheck {
  fk: DownstreamFk;
  rows: number;
  mismatched: number;
  examples: string[];
}

/** 下游表 table 對被引用表 refTable 的身分運算式。 */
export function identitySql(table: string, refTable: string): string {
  const o = DOWNSTREAM[table]?.identity?.[refTable];
  if (o !== undefined) return o;
  const d = IDENTITY[refTable];
  if (d === undefined) throw new Error(`kg.${refTable} 沒有定義身分比對（units/downstream.ts 的 IDENTITY）`);
  return d.sql;
}

/** 依比對結果決定每張下游表的處置：全部相同→restore，否則→invalidate（連同 companions）。 */
export function planDownstream(checks: readonly FkCheck[]): { restore: DownstreamFk[]; invalidate: Map<string, FkCheck[]> } {
  const bad = new Map<string, FkCheck[]>();
  for (const c of checks) {
    if (c.mismatched > 0) {
      const l = bad.get(c.fk.table) ?? [];
      l.push(c);
      bad.set(c.fk.table, l);
    }
  }
  return { restore: checks.filter((c) => !bad.has(c.fk.table)).map((c) => c.fk), invalidate: bad };
}

/** 找不到登記的下游表：回傳錯誤訊息（空陣列＝全部有登記）。 */
export function unregistered(fks: readonly DownstreamFk[]): string[] {
  const out: string[] = [];
  for (const f of fks) {
    if (DOWNSTREAM[f.table] === undefined) out.push(`kg.${f.table} 的外鍵 ${f.name} 指向 kg.${f.refTable}，但沒有登記在 units/downstream.ts 的 DOWNSTREAM`);
    if (IDENTITY[f.refTable] === undefined) out.push(`kg.${f.table} 的外鍵 ${f.name} 指向 kg.${f.refTable}，這張表沒有定義身分比對（units/downstream.ts 的 IDENTITY）`);
  }
  return out;
}

// ── 資料庫端（在 units build 的同一個 transaction 裡呼叫） ──

/** 讀出下游指向自有表的外鍵，並把下游引用到的每一列身分存進暫存表（transaction 結束即刪）。 */
export async function snapshotDownstream(client: pg.Client, ownTables: readonly string[]): Promise<DownstreamFk[]> {
  const ex = await client.query<{ t: string }>(`SELECT t FROM unnest($1::text[]) t WHERE to_regclass('${KG}.' || t) IS NOT NULL`, [ownTables]);
  const existing = ex.rows.map((x) => x.t);
  if (existing.length === 0) return [];
  const r = await client.query<{ tbl: string; name: string; def: string; cols: string[]; ref: string }>(
    `SELECT c.conrelid::regclass::text AS tbl, c.conname AS name, pg_get_constraintdef(c.oid) AS def,
            ARRAY(SELECT a.attname::text FROM unnest(c.conkey) k JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k) AS cols,
            c.confrelid::regclass::text AS ref
       FROM pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = ANY($1::regclass[]) AND NOT (c.conrelid = ANY($1::regclass[]))
      ORDER BY 1, 2`,
    [existing.map((t) => `${KG}.${t}`)],
  );
  const fks: DownstreamFk[] = r.rows.map((x) => {
    if (x.cols.length !== 1) throw new Error(`${x.tbl} 的外鍵 ${x.name} 是多欄外鍵（${x.cols.join(", ")}），units build 只支援單欄`);
    const strip = (s: string): string => s.replace(/^kg\./, "");
    return { table: strip(x.tbl), name: x.name, def: x.def, column: x.cols[0]!, refTable: strip(x.ref) };
  });
  const bad = unregistered(fks);
  if (bad.length > 0) throw new Error(`不認得的下游表，拒絕重建（重建會讓它們的外鍵指向新表而無人檢查）：\n${bad.join("\n")}`);
  for (const [i, f] of fks.entries()) {
    await client.query(
      `CREATE TEMP TABLE _downstream_${i} ON COMMIT DROP AS
         SELECT d.${f.column} AS id, (SELECT ${identitySql(f.table, f.refTable)} FROM ${KG}.${f.refTable} x WHERE x.id = d.${f.column}) AS ident, count(*)::int AS rows
           FROM ${KG}.${f.table} d WHERE d.${f.column} IS NOT NULL GROUP BY 1`,
    );
  }
  return fks;
}

/**
 * 自有表重建、寫入之後呼叫：逐一比對下游引用的身分，相同的把外鍵加回去，不同的整張移除。
 * 回傳失效的下游表與說明（空＝全部保留）。
 */
export async function reconcileDownstream(client: pg.Client, fks: readonly DownstreamFk[]): Promise<{ kept: string[]; invalidated: string[]; messages: string[] }> {
  const checks: FkCheck[] = [];
  for (const [i, f] of fks.entries()) {
    const r = await client.query<{ total: number; bad: number; ex: string[] | null }>(
      `SELECT coalesce(sum(o.rows), 0)::int AS total,
              (count(*) FILTER (WHERE n.ident IS DISTINCT FROM o.ident OR o.ident IS NULL))::int AS bad,
              (array_agg(o.id::text ORDER BY o.id) FILTER (WHERE n.ident IS DISTINCT FROM o.ident OR o.ident IS NULL))[1:10] AS ex
         FROM _downstream_${i} o
         LEFT JOIN LATERAL (SELECT ${identitySql(f.table, f.refTable)} AS ident FROM ${KG}.${f.refTable} x WHERE x.id = o.id) n ON true`,
    );
    checks.push({ fk: f, rows: r.rows[0]!.total, mismatched: r.rows[0]!.bad, examples: r.rows[0]!.ex ?? [] });
  }
  const plan = planDownstream(checks);
  for (const f of plan.restore) await client.query(`ALTER TABLE ${KG}.${f.table} ADD CONSTRAINT ${f.name} ${f.def}`);
  const messages: string[] = [];
  for (const [table, cs] of plan.invalidate) {
    const d = DOWNSTREAM[table]!;
    const drop = [table, ...d.companions].map((t) => `${KG}.${t}`);
    await client.query(`DROP TABLE IF EXISTS ${drop.join(", ")} CASCADE`);
    const why = cs.map((c) => `${c.fk.column} → kg.${c.fk.refTable}：${c.mismatched} 個 id 不在新表或內容不同（例：${c.examples.join(", ")}）`).join("；");
    messages.push(`下游 kg.${table} 引用的單元換了：${why}。已移除 ${drop.join("、")}，依序重跑：${d.rerun.join("  →  ")}`);
  }
  const kept = [...new Set(plan.restore.map((f) => f.table))];
  return { kept, invalidated: [...plan.invalidate.keys()], messages };
}
