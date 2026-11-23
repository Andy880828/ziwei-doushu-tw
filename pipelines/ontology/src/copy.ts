// PostgreSQL COPY（text 格式）的欄位編碼與寫入。
import { once } from "node:events";
import { finished } from "node:stream/promises";
import type pg from "pg";
import { from as copyFrom } from "pg-copy-streams";

/** COPY text 格式的欄位跳脫：反斜線、換行、歸位、tab 必須跳脫，否則會被當成分隔符號。 */
export function copyText(s: string): string {
  return s.replace(/[\\\n\r\t]/g, (ch) => (ch === "\\" ? "\\\\" : ch === "\n" ? "\\n" : ch === "\r" ? "\\r" : "\\t"));
}

/** NULL 在 COPY text 格式裡寫成 `\N`。 */
export const COPY_NULL = "\\N";

export function copyNullable(s: string | null): string {
  return s === null ? COPY_NULL : copyText(s);
}

/** bytea 的 hex 表示 `\x…`，反斜線在 COPY 裡要再跳脫一次。 */
export function copyBytea(b: Uint8Array): string {
  return `\\\\x${Buffer.from(b).toString("hex")}`;
}

/** integer[] 的陣列字面值。 */
export function copyIntArray(ids: ArrayLike<number>): string {
  let s = "{";
  for (let i = 0; i < ids.length; i++) s += (i === 0 ? "" : ",") + ids[i];
  return s + "}";
}

export interface CopyWriter {
  /** 寫一列（不含結尾換行）；尊重 backpressure。 */
  write(fields: string): Promise<void>;
  /** 結束 COPY，回傳 PostgreSQL 回報的列數。 */
  end(): Promise<number>;
  /** 中止 COPY（送 CopyFail）。之後同一連線才能 ROLLBACK；不中止的話 ROLLBACK 會排在 COPY 後面永遠等不到。 */
  abort(): Promise<void>;
}

export function startCopy(client: pg.Client, sql: string): CopyWriter {
  const stream = client.query(copyFrom(sql));
  let failure: unknown = null;
  stream.on("error", (e) => (failure = e));
  let buf = "";
  const FLUSH = 1 << 20;
  const flush = async (): Promise<void> => {
    if (failure) throw failure;
    if (buf.length === 0) return;
    const ok = stream.write(buf);
    buf = "";
    if (!ok) await once(stream, "drain");
  };
  return {
    async write(row: string): Promise<void> {
      buf += row + "\n";
      if (buf.length >= FLUSH) await flush();
    },
    async end(): Promise<number> {
      await flush();
      stream.end();
      await finished(stream);
      if (failure) throw failure;
      return stream.rowCount;
    },
    async abort(): Promise<void> {
      if (stream.writableFinished || stream.destroyed) return;
      const closed = once(stream, "close").catch(() => {});
      stream.destroy(new Error("COPY 由管線中止"));
      await closed;
    },
  };
}
