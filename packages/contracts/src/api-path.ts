// `/api` 前綴的唯一決定點：後端的路由不帶前綴，前端一律打 `/api/...`，中間（正式環境是 api 自己，
// 開發時是 apps/web/vite.config.ts 的代理）把前綴剝掉。兩邊都呼叫 stripApiPrefix，不各寫一條規則。

/** 前端打 API 時的路徑前綴 */
export const API_PREFIX = "/api";

/**
 * 輸入請求的 path（可帶 query，例 `/api/me?x=1`）。是 API 請求就回剝掉前綴後的 path；不是就回 null。
 * 只認完整的一段：`/api`、`/api/…`、`/api?…`；`/apix`、`/api-docs` 不是。
 */
export function stripApiPrefix(url: string): string | null {
  if (!url.startsWith(API_PREFIX)) return null;
  const rest = url.slice(API_PREFIX.length);
  if (rest === "") return "/";
  if (rest.startsWith("/")) return rest;
  if (rest.startsWith("?")) return `/${rest}`;
  return null;
}
