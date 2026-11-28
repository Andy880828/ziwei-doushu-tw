#!/usr/bin/env bash
# CUBI 上的更新部署：git pull --ff-only → build → migrate → up -d --wait → 驗證。
# 任一步失敗就以非 0 結束，並印出是哪一步；不會在失敗後繼續下一步。
# 在 clone 的任何位置執行都可以（它會自己切到 repo 根目錄）。需要 repo 根目錄有 .env（見 .env.example 的「部署」一節）。
set -u

cd "$(dirname "${BASH_SOURCE[0]}")/../.." || { echo "失敗：找不到 repo 根目錄" >&2; exit 1; }

COMPOSE=(docker compose -f deploy/compose.yml -f deploy/compose.cubi.yml --env-file .env)
STEP="（尚未開始）"

fail() {
  echo "失敗於步驟「${STEP}」（結束碼 $1）。後面的步驟沒有執行。" >&2
  exit "$1"
}

run() {
  STEP="$1"
  shift
  echo "==> ${STEP}"
  "$@" || fail $?
}

if [ ! -f .env ]; then
  STEP="檢查 repo 根目錄的 .env"
  echo "找不到 .env" >&2
  fail 1
fi

run "git pull --ff-only" git pull --ff-only
run "build 映像" "${COMPOSE[@]}" build
run "套用 migration" "${COMPOSE[@]}" run --rm migrate
run "啟動並等 healthy" "${COMPOSE[@]}" up -d --wait

# 驗證從容器內打自己：api 在這台機器上不發布埠，入口只有前面的反向代理
probe() {
  docker exec ziwei-api node -e "$1"
}

STEP="驗證 /api/health 的 knowledge 是 ready"
echo "==> ${STEP}"
probe "fetch('http://127.0.0.1:3100/api/health').then(r=>r.json()).then(j=>{console.log(JSON.stringify(j));process.exit(j.knowledge&&j.knowledge.status==='ready'?0:1)},e=>{console.error(String(e));process.exit(1)})" || fail $?

STEP="驗證首頁回 200"
echo "==> ${STEP}"
probe "fetch('http://127.0.0.1:3100/').then(r=>{console.log(r.status);process.exit(r.status===200?0:1)},e=>{console.error(String(e));process.exit(1)})" || fail $?

echo "完成：ziwei 已更新並通過驗證"
