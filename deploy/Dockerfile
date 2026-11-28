# syntax=docker/dockerfile:1
# 產品服務的映像（多階段建置）。建置 context 是 repo 根目錄，白名單在 /.dockerignore。
#   target api：NestJS 後端（預先打包的 dist/*.mjs ＋ 只含 --prod 相依的 node_modules）＋前端靜態檔（Vite build 的 dist，
#               含預壓縮的 .br／.gz，放在 /app/web），以 node 使用者執行。api 兼送前端與 /api（APP_STATIC_DIR=/app/web），
#               所以本機與正式機是同一個映像、同一個入口；不自帶反向代理（理由見 docs/ARCHITECTURE.md 部署拓撲）。
# 由 deploy/compose.yml 建置；單獨建置：docker build -f deploy/Dockerfile --target api .

# Node 版本與開發機一致（engines 要求 >=22.15；開發與測試都跑在 26）
ARG NODE_IMAGE=node:26.13.1-slim

# ─── pnpm：映像沒有 corepack（Node 25 起不再附帶），用 npm 只裝 pnpm 本身；專案相依一律由 pnpm 安裝 ───
FROM ${NODE_IMAGE} AS pnpm
RUN npm install -g pnpm@10.33.2 && pnpm --version
ENV CI=true
WORKDIR /repo

# ─── 只放 manifest：原始碼改了，相依那層的快取不會失效 ───
FROM pnpm AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/agent/package.json packages/agent/
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain/package.json packages/domain/
COPY packages/engine/package.json packages/engine/
COPY packages/knowledge/package.json packages/knowledge/
COPY packages/zh/package.json packages/zh/

# ─── 建置用相依（含 dev）：只裝 api、web 與它們依賴的 workspace 套件；pipelines 不在 context 裡，也不安裝 ───
FROM manifests AS build-deps
RUN --mount=type=cache,id=ziwei-pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --package-import-method copy \
      --filter "ziwei-doushu-tw" --filter "@ziwei/api..." --filter "@ziwei/web..."
COPY tsconfig.base.json ./
COPY packages/ packages/

# ─── 執行期相依：apps/api 的 --prod 相依（含它依賴的 workspace 套件的相依），平鋪在 /deploy/node_modules ───
# 用 pnpm deploy 而不是 `install --filter`：hoisted 的 install 會忽略 --filter，把 web 的相依（react、astryx…）也裝進來。
FROM manifests AS api-prod-deps
# workspace 套件已經打包進 bundle；deploy 輸出裡的 @ziwei/* 是用不到的原始碼副本，刪掉
RUN --mount=type=cache,id=ziwei-pnpm-store,target=/pnpm-store \
    pnpm --filter @ziwei/api deploy --prod --legacy --store-dir /pnpm-store --package-import-method copy \
      --config.node-linker=hoisted /deploy \
 && rm -rf /deploy/node_modules/@ziwei /deploy/node_modules/.bin

FROM build-deps AS api-build
COPY apps/api/ apps/api/
COPY deploy/api/build.mjs deploy/api/build.mjs
RUN node deploy/api/build.mjs /out

FROM build-deps AS web-build
COPY apps/web/ apps/web/
COPY deploy/api/precompress.mjs deploy/api/precompress.mjs
RUN pnpm --filter @ziwei/web build && node deploy/api/precompress.mjs apps/web/dist

# ─── target api ───
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-prod-deps /deploy/node_modules ./node_modules
COPY --from=api-build /out/ ./
# 前端靜態檔（含預壓縮）。APP_STATIC_DIR 預設指到這裡；開發時不設，api 只提供 API
COPY --from=web-build /repo/apps/web/dist/ ./web/
ENV APP_STATIC_DIR=/app/web
# 引擎由上游 MIT 程式碼改寫，散布時附上上游的授權聲明
COPY packages/engine/LICENSES/ ./LICENSES/
COPY deploy/api/check-runtime.mjs ./check-runtime.mjs
RUN node check-runtime.mjs && rm check-runtime.mjs
# 檔案屬於 root、對 node 唯讀：程序不能改寫自己的程式碼
USER node
EXPOSE 3100
CMD ["node", "--enable-source-maps", "dist/main.mjs"]
