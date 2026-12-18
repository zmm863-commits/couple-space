#!/usr/bin/env bash
# 本地开发运行：在 DSH 容器内启动正式后端，连接已部署在极空间的 Postgres / Jellyfin / qBittorrent。
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
. ./.env
set +a
export DATABASE_URL="postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@192.168.3.6:55432/${POSTGRES_DB}"
export JELLYFIN_URL=http://192.168.3.6:8096
export QB_URL=http://192.168.3.6:8081
export DATA_DIR="$PWD/data"
export MEDIA_DIR="$PWD/media"
export DOWNLOADS_DIR="$PWD/downloads"
export PORT="${PORT:-3100}"
# 与线上容器一致：按北京时间计算「今日」（每日一问/推送日期键）；便于本地测试与线上读到同一天
export TZ="${TZ:-Asia/Shanghai}"
exec node server/index.mjs
