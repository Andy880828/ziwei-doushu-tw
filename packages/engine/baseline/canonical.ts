// 輸出的正規化與雜湊。兩邊的輸出先正規化成同一種 JSON 字串再比，欄位順序不影響結果。
import { createHash } from "node:crypto";

/** 每筆輸出留 16 bytes 的雜湊：675k 筆發生任何碰撞的機率約 1e-27，檔案只有 10.8 MB */
export const HASH_BYTES = 16;

function normalize(value: unknown): unknown {
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "NaN"; // JSON 會把 NaN 寫成 null，那樣就跟真的 null 分不開
    if (!Number.isFinite(value)) return value > 0 ? "Infinity" : "-Infinity";
    if (Number.isInteger(value)) return value === 0 ? 0 : value; // -0 → 0
    return Number(value.toFixed(9)); // 浮點只比到小數 9 位，避免運算順序造成的末位差異
  }
  if (Array.isArray(value)) return value.map(normalize);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = normalize(v); // undefined 視同沒有這個欄位
    }
    return out;
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

export function hashOf(value: unknown): Buffer {
  return createHash("sha256").update(canonicalJson(value)).digest().subarray(0, HASH_BYTES);
}

export function digestOf(hashes: Uint8Array): string {
  return createHash("sha256").update(hashes).digest("hex");
}

/** 取出索引為 stride 倍數的那些雜湊（快速模式的子集） */
export function sampleOf(hashes: Uint8Array, stride: number): Uint8Array {
  const count = hashes.length / HASH_BYTES;
  const picked: Uint8Array[] = [];
  for (let i = 0; i < count; i += stride) picked.push(hashes.subarray(i * HASH_BYTES, (i + 1) * HASH_BYTES));
  return Buffer.concat(picked);
}

/** 兩份正規化後的值有哪些路徑不同；給人看的，最多回傳 limit 條 */
export function diffPaths(a: unknown, b: unknown, limit = 12): string[] {
  const out: string[] = [];
  const walk = (x: unknown, y: unknown, path: string): void => {
    if (out.length >= limit) return;
    if (Array.isArray(x) && Array.isArray(y)) {
      if (x.length !== y.length) out.push(`${path} 長度 ${x.length} ≠ ${y.length}`);
      for (let i = 0; i < Math.min(x.length, y.length); i++) walk(x[i], y[i], `${path}[${i}]`);
      return;
    }
    if (x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) && !Array.isArray(y)) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
      return;
    }
    if (x !== y) out.push(`${path}: 上游=${JSON.stringify(x)} 候選=${JSON.stringify(y)}`);
  };
  walk(normalize(a), normalize(b), "$");
  return out;
}
