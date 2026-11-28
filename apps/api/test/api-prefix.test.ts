// `/api` 前綴只有一個決定點（@ziwei/contracts 的 stripApiPrefix）：api 的中介與 apps/web/vite.config.ts 的開發代理
// 必須對同一批路徑得到同樣的結果。任何一邊自己改寫規則，這裡就會紅。
import { describe, expect, it } from "vitest";
import viteConfig from "../../web/vite.config.ts";
import { apiPrefix } from "../src/http/static-site.ts";

const SAMPLES = ["/api", "/api/", "/api/me", "/api/me?x=1", "/api?x=1", "/api/agent/run", "/api/a/b/c?d=e&f=%2F", "/apix", "/api-docs", "/chart/api/me", "/", "/me"];

/** api 端：跑中介，回傳它交給路由的 url（沒剝＝原樣） */
function viaApi(url: string): string {
  const req = { url } as { url: string };
  apiPrefix(req as never, { locals: {} } as never, () => {});
  return req.url;
}

/** vite 端：代理的 key 要吃得到這條路徑，吃到了就套 rewrite */
function viaVite(url: string): string {
  const proxy = viteConfig.server?.proxy as Record<string, { rewrite: (p: string) => string }>;
  const entries = Object.entries(proxy);
  expect(entries.length, "vite 代理沒有任何規則：空跑").toBeGreaterThan(0);
  for (const [prefix, rule] of entries) if (url.startsWith(prefix)) return rule.rewrite(url);
  return url;
}

describe("/api 前綴剝除：api 與 vite 開發代理一致", () => {
  it.each(SAMPLES)("%s", (url) => {
    expect(viaApi(url)).toBe(viaVite(url));
  });

  it("規則本身：只認完整的 /api 一段", () => {
    expect(viaApi("/api/me?x=1")).toBe("/me?x=1");
    expect(viaApi("/api")).toBe("/");
    expect(viaApi("/api-docs")).toBe("/api-docs");
    expect(viaApi("/chart/api/me")).toBe("/chart/api/me");
  });
});
