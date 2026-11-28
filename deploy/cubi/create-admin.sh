#!/usr/bin/env bash
# 在 CUBI 上建立管理員：  deploy/cubi/create-admin.sh <使用者名稱>
# 密碼用 read -rs 從終端機讀（不回顯、不進 shell history、不出現在 process 清單），再以 stdin 交給 api 容器的 cli。
set -u

[ $# -eq 1 ] || { echo "用法：$0 <使用者名稱>" >&2; exit 2; }

read -rs -p "密碼（不會顯示）：" pw
echo
read -rs -p "再輸入一次：" pw2
echo
[ "$pw" = "$pw2" ] || { echo "兩次密碼不一致" >&2; exit 1; }

printf '%s\n' "$pw" | docker exec -i ziwei-api node dist/cli.mjs create-admin "$1"
