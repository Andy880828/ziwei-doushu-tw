// 靜態檔中介（http/static-site.ts）與 /api 前綴。
// 單元部分：用一個空的 Nest 應用掛上中介，不需要資料庫；整合部分：真的 api 子程序加 APP_STATIC_DIR（證明設定被讀到）。
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, readStaticDir } from "../src/config.ts";
import { apiPrefix, securityHeaders, staticSite } from "../src/http/static-site.ts";
import { startApi, type TestEnv } from "./harness.ts";

interface Raw {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/** 用 node:http 取原始回應（fetch 會自動解壓縮，看不到 Content-Encoding 與位元組） */
function get(base: string, path: string, headers: Record<string, string> = {}, method = "GET"): Promise<Raw> {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    // path 原樣送出：new URL 會把 `/../` 正規化掉，穿越測試要的是未經正規化的請求列
    const req = request({ host: u.hostname, port: u.port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

let tmp: string;
let dist: string;
const INDEX = "<!doctype html><title>ziwei</title>";
const BIG_JS = `console.log(${JSON.stringify("x".repeat(3000))});`;

function writeDist(): void {
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(join(dist, "index.html"), INDEX);
  writeFileSync(join(dist, "robots.txt"), "User-agent: *");
  writeFileSync(join(dist, "assets", "app-abc123.js"), BIG_JS);
  writeFileSync(join(dist, "assets", "app-abc123.js.br"), brotliCompressSync(Buffer.from(BIG_JS)));
  writeFileSync(join(dist, "assets", "app-abc123.js.gz"), gzipSync(Buffer.from(BIG_JS)));
  // 目錄外的檔：穿越成功時會讀到它
  writeFileSync(join(tmp, "secret.txt"), "TOP-SECRET");
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), "ziwei-static-"));
  dist = join(tmp, "dist");
  mkdirSync(dist);
  writeDist();
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("readStaticDir（APP_STATIC_DIR）", () => {
  it("沒設或空字串＝null（只提供 API）", () => {
    expect(readStaticDir({})).toBeNull();
    expect(readStaticDir({ APP_STATIC_DIR: "  " })).toBeNull();
  });
  it("設了且有 index.html＝原值", () => {
    expect(readStaticDir({ APP_STATIC_DIR: dist })).toBe(dist);
  });
  it("設了但沒有 index.html 或目錄不存在＝拒絕啟動，不默默退成只有 API", () => {
    expect(() => readStaticDir({ APP_STATIC_DIR: tmp })).toThrow(ConfigError);
    expect(() => readStaticDir({ APP_STATIC_DIR: join(tmp, "nope") })).toThrow(ConfigError);
  });
});

describe("staticSite 中介", () => {
  let app: NestExpressApplication;
  let base: string;
  /** 放行到「API」的請求（中介之後）看到的 url */
  const seenByApi: string[] = [];

  beforeAll(async () => {
    @Module({})
    class EmptyModule {}
    app = await NestFactory.create<NestExpressApplication>(EmptyModule, { logger: false });
    app.use(securityHeaders, apiPrefix, staticSite(dist));
    app.use((req: { url: string }, _res: unknown, next: () => void) => {
      seenByApi.push(req.url);
      next();
    });
    await app.listen(0, "127.0.0.1");
    const addr = app.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${addr.port}`;
  });
  afterAll(async () => {
    await app.close();
  });

  it("/api/* 剝前綴後交給 API；/api/不存在 是 API 的 JSON 404，不是 index.html", async () => {
    const r = await get(base, "/api/不存在".replace("不存在", encodeURIComponent("不存在")));
    expect(r.status).toBe(404);
    expect(String(r.headers["content-type"])).toContain("application/json");
    expect(seenByApi.at(-1)).toBe("/" + encodeURIComponent("不存在"));
    await get(base, "/api/me?x=1");
    expect(seenByApi.at(-1)).toBe("/me?x=1");
  });

  it("首頁與 SPA 路由回 index.html，no-cache；帶安全標頭、不帶 HSTS", async () => {
    for (const p of ["/", "/chart/abc", "/about", "/index.html", "/deep/link/"]) {
      const r = await get(base, p);
      expect(r.status, p).toBe(200);
      expect(r.body.toString(), p).toBe(INDEX);
      expect(r.headers["cache-control"], p).toBe("no-cache");
      expect(String(r.headers["content-type"]), p).toContain("text/html");
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(r.headers["strict-transport-security"]).toBeUndefined();
    }
  });

  it("/assets/* 長期快取；其他檔 no-cache", async () => {
    const a = await get(base, "/assets/app-abc123.js");
    expect(a.status).toBe(200);
    expect(a.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const t = await get(base, "/robots.txt");
    expect(t.headers["cache-control"]).toBe("no-cache");
  });

  it("找不到的檔案（有副檔名）回 404，不回 index.html", async () => {
    for (const p of ["/assets/missing.js", "/assets/missing.css", "/nope.png"]) {
      const r = await get(base, p);
      expect(r.status, p).toBe(404);
      expect(r.body.toString(), p).not.toContain("<!doctype");
    }
  });

  it("預壓縮：br 優先、其次 gzip、不接受就送原檔；Vary 與原檔的 Content-Type", async () => {
    const br = await get(base, "/assets/app-abc123.js", { "accept-encoding": "gzip, br" });
    expect(br.headers["content-encoding"]).toBe("br");
    expect(br.headers["vary"]).toBe("Accept-Encoding");
    expect(String(br.headers["content-type"])).toMatch(/javascript/);
    expect(br.body.equals(brotliCompressSync(Buffer.from(BIG_JS)))).toBe(true);

    const gz = await get(base, "/assets/app-abc123.js", { "accept-encoding": "gzip" });
    expect(gz.headers["content-encoding"]).toBe("gzip");
    expect(String(gz.headers["content-type"])).toMatch(/javascript/);

    const noBr = await get(base, "/assets/app-abc123.js", { "accept-encoding": "br;q=0, gzip" });
    expect(noBr.headers["content-encoding"]).toBe("gzip");

    const plain = await get(base, "/assets/app-abc123.js", { "accept-encoding": "identity" });
    expect(plain.headers["content-encoding"]).toBeUndefined();
    expect(plain.headers["vary"]).toBe("Accept-Encoding");
    expect(plain.body.toString()).toBe(BIG_JS);
  });

  it("HEAD 不帶 body；POST 等其他方法放行給 API", async () => {
    const h = await get(base, "/", {}, "HEAD");
    expect(h.status).toBe(200);
    expect(h.body.length).toBe(0);
    const before = seenByApi.length;
    const p = await get(base, "/whatever", {}, "POST");
    expect(p.status).toBe(404);
    expect(seenByApi.length).toBe(before + 1);
  });

  it("路徑穿越讀不到目錄外的檔（原始 ..、編碼、雙重編碼、反斜線、NUL、符號連結不在此測）", async () => {
    const attempts = [
      "/../secret.txt",
      "/%2e%2e/secret.txt",
      "/%2E%2E/secret.txt",
      "/assets/../../secret.txt",
      "/assets/%2e%2e/%2e%2e/secret.txt",
      "/..%2fsecret.txt",
      "/%2e%2e%2fsecret.txt",
      "/..%5csecret.txt",
      "/..\\secret.txt",
      "/%252e%252e/secret.txt",
      "/%00",
      "/%",
    ];
    for (const p of attempts) {
      const r = await get(base, p);
      expect(r.body.toString(), p).not.toContain("TOP-SECRET");
      // 只能是 404（拒絕）或 SPA 的 index.html；不可是 500
      expect([200, 400, 404], p).toContain(r.status);
      if (r.status === 200) expect(r.body.toString(), p).toBe(INDEX);
    }
  });
});

describe("整合：api 子程序帶 APP_STATIC_DIR", () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await startApi({ APP_STATIC_DIR: dist });
  });
  afterAll(async () => {
    await env.stop();
  });

  it("設定真的被讀到：首頁是 index.html，/api/me 走到 API 回 401", async () => {
    const home = await get(env.baseUrl, "/");
    expect(home.status).toBe(200);
    expect(home.body.toString()).toBe(INDEX);
    const me = await get(env.baseUrl, "/api/me");
    expect(me.status).toBe(401);
    expect(String(me.headers["content-type"])).toContain("application/json");
    const missing = await get(env.baseUrl, "/api/no-such-route");
    expect(missing.status).toBe(404);
    expect(String(missing.headers["content-type"])).toContain("application/json");
  });
});

describe("整合：沒設 APP_STATIC_DIR 時行為照舊", () => {
  let env: TestEnv;
  beforeAll(async () => {
    env = await startApi();
  });
  afterAll(async () => {
    await env.stop();
  });

  it("只有 API：/me 是 401、首頁與 /api/me 都是 404 JSON，沒有 nosniff 標頭", async () => {
    expect((await get(env.baseUrl, "/me")).status).toBe(401);
    const home = await get(env.baseUrl, "/");
    expect(home.status).toBe(404);
    expect(String(home.headers["content-type"])).toContain("application/json");
    expect((await get(env.baseUrl, "/api/me")).status).toBe(404);
    expect(home.headers["x-content-type-options"]).toBeUndefined();
  });
});

describe("啟動時的設定檢查", () => {
  it("APP_STATIC_DIR 指到沒有 index.html 的目錄＝api 拒絕啟動", async () => {
    await expect(startApi({ APP_STATIC_DIR: tmp })).rejects.toThrow(/APP_STATIC_DIR/);
  });
});

describe("log 的 route 標籤", () => {
  it("靜態檔中介接手的請求記成 (static)；沒對到路由的仍是 (unmatched)", async () => {
    const { markStatic, routeOf } = await import("../src/http/errors.ts");
    const asReq = (o: object) => o as Parameters<typeof routeOf>[0];
    const stat = asReq({ url: "/assets/a.js" });
    markStatic(stat);
    expect(routeOf(stat)).toBe("(static)");
    expect(routeOf(asReq({ url: "/nope" }))).toBe("(unmatched)");
    expect(routeOf(asReq({ baseUrl: "", route: { path: "/charts/:id" } }))).toBe("/charts/:id");
  });
});
