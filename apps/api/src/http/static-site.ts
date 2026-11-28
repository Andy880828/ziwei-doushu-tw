// 前端靜態檔與 /api 前綴：部署時 api 自己送 web dist，前面不再放 Caddy／nginx 這類代理（見 docs/ARCHITECTURE.md 部署拓撲）。
// 只在設了 APP_STATIC_DIR 時由 createApp 掛上；沒設時 api 只提供 API，行為與沒有這個檔案時完全相同。
//
// 規則（原本由 deploy/caddy/Caddyfile 做的事）：
//   1. /api、/api/*：剝前綴後交給既有路由（規則在 @ziwei/contracts 的 stripApiPrefix，與 vite 開發代理共用）。
//      /api/不存在 因此是 API 自己的 JSON 404，不會落到 SPA。
//   2. 其餘 GET／HEAD：送 web dist 裡的檔案；依 Accept-Encoding 送建置時預壓縮的 .br、.gz（不現場壓）。
//   3. 找不到檔：沒有副檔名或 .html 才回 index.html（SPA 路由）；其他（例如不存在的 /assets/x.js）回 404，
//      否則瀏覽器會把 HTML 當 JS 執行。
//   4. /assets/*（Vite 輸出，檔名帶雜湊）長期快取；其餘 no-cache。
//   5. 全部回應帶 nosniff 與 Referrer-Policy。HSTS 不送（由前面的 TLS 終結者負責）。
import { realpathSync, statSync } from "node:fs";
import { extname, posix, resolve, sep } from "node:path";
import { stripApiPrefix } from "@ziwei/contracts";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { markStatic } from "./errors.ts";

/** 預壓縮的編碼，優先序＝由小到大（br 本來就最小）。副檔名由 deploy/api/precompress.mjs 產生 */
const ENCODINGS = [
  { coding: "br", ext: ".br" },
  { coding: "gzip", ext: ".gz" },
] as const;

const ASSETS_PREFIX = "/assets/";
const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "no-cache";

/** 每個回應（API 與靜態檔）都帶的安全標頭 */
export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
};

/** /api 前綴剝掉後交給後續路由；不是 /api 的請求不動 */
export const apiPrefix: RequestHandler = (req, res, next) => {
  const stripped = stripApiPrefix(req.url);
  if (stripped !== null) {
    // 標記：後面的靜態檔中介看到這個就一律放行給 API（不可落到 SPA fallback）
    res.locals.isApi = true;
    req.url = stripped;
  }
  next();
};

/** Accept-Encoding 裡 q>0 的編碼名稱（小寫）。`*` 不當成認得 br／gzip：只送明確被接受的 */
function acceptedCodings(header: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const part of (header ?? "").split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    if (!name) continue;
    const q = params.map((p) => /^\s*q\s*=\s*([\d.]+)\s*$/.exec(p)).find((m) => m !== null);
    if (q && Number(q[1]) === 0) continue;
    out.add(name);
  }
  return out;
}

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * 把請求 path 對到 root 底下的檔案（相對 posix 路徑）。不在 root 內、含 NUL 或反斜線、編碼壞掉都回 null。
 * 防穿越的三道：解碼後拒絕反斜線與 NUL（Windows 的 `..\`）→ posix.normalize 吃掉 `..` →
 * realpath 後再確認仍在 root 內（擋符號連結）。
 */
function locate(root: string, rawPath: string): { rel: string; abs: string } | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  let rel = posix.normalize(decoded).replace(/^\/+/, "");
  if (rel === "" || decoded.endsWith("/")) rel = posix.join(rel, "index.html");
  const abs = resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + sep)) return null;
  if (!isFile(abs)) return { rel, abs };
  try {
    const real = realpathSync(abs);
    if (!real.startsWith(root + sep)) return null;
  } catch {
    return null;
  }
  return { rel, abs };
}

/**
 * 靜態檔中介。dir 必須是存在的目錄（由 config.ts 在啟動時檢查）。
 * 非 GET／HEAD、以及 /api 的請求一律放行給 Nest。
 */
export function staticSite(dir: string): RequestHandler {
  const root = realpathSync(dir);

  function send(req: Request, res: Response, next: NextFunction, rel: string, cacheControl: string): void {
    const abs = resolve(root, rel);
    // 預壓縮變體：.br／.gz 與原檔並存時才有；一旦存在就一律帶 Vary，快取才不會把壓縮版給不支援的用戶端
    const variants = ENCODINGS.filter((e) => isFile(abs + e.ext));
    let sendRel = rel;
    if (variants.length > 0) {
      res.setHeader("Vary", "Accept-Encoding");
      const accepted = acceptedCodings(req.headers["accept-encoding"]);
      const chosen = variants.find((e) => accepted.has(e.coding));
      if (chosen) {
        sendRel = rel + chosen.ext;
        res.setHeader("Content-Encoding", chosen.coding);
      }
    }
    // Content-Type 要照原檔：sendFile 看到 .br 這種副檔名會猜不出型別；先設了它就不會再改
    res.type(extname(rel) || ".html");
    res.setHeader("Cache-Control", cacheControl);
    res.sendFile(sendRel, { root, dotfiles: "deny" }, (err) => {
      if (err && !res.headersSent) next(err);
    });
  }

  return (req, res, next) => {
    if (res.locals.isApi) return next();
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    // 從這裡起由靜態檔中介負責回應（檔案、SPA fallback 或 404），log 的 route 記成 "(static)"
    markStatic(req);
    const qs = req.url.indexOf("?");
    const pathname = qs === -1 ? req.url : req.url.slice(0, qs);
    const hit = locate(root, pathname);
    if (hit === null) {
      res.status(404).type("text/plain").send("Not Found");
      return;
    }
    if (isFile(hit.abs)) {
      send(req, res, next, hit.rel, pathname.startsWith(ASSETS_PREFIX) ? IMMUTABLE : REVALIDATE);
      return;
    }
    const ext = extname(hit.rel).toLowerCase();
    if (ext === "" || ext === ".html") {
      send(req, res, next, "index.html", REVALIDATE);
      return;
    }
    res.status(404).type("text/plain").send("Not Found");
  };
}
