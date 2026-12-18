#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# 双人小窝 · 一键简单部署（新主机）
#   ./scripts/simple-deploy.sh           生成 .env（随机密码/邀请码）→ 构建镜像 → 启动 → 等健康 → 打印地址
#   ./scripts/simple-deploy.sh --port 9000
#   ./scripts/simple-deploy.sh --dry-run 只生成 .env 并打印计划，不启动 Docker（用于检查）
#   ./scripts/simple-deploy.sh --stop    停止并移除这套容器（数据保留在 ./data）
# 需要：Docker + Docker Compose v2（docker compose version）。
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

MARK="# couple-simple-deploy v1"
COMPOSE_FILE="docker-compose.simple.yml"
PROJECT="couple-simple"
DRY_RUN=0
STOP=0
PORT_ARG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --stop) STOP=1 ;;
    --port)
      shift
      [ $# -gt 0 ] || { echo "--port 需要一个端口号" >&2; exit 2; }
      PORT_ARG="$1"
      ;;
    -h|--help)
      sed -n '2,9p' "$0"; exit 0
      ;;
    *)
      echo "未知参数：$1（可用：--port N / --dry-run / --stop）" >&2; exit 2
      ;;
  esac
  shift
done

[ -f "$COMPOSE_FILE" ] || { echo "缺少 $COMPOSE_FILE（请在双人小窝仓库根目录运行）" >&2; exit 1; }

rand_hex() {
  local n="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$n"
  else
    od -An -tx1 -N "$n" /dev/urandom | tr -d ' \n'
  fi
}

port_free() {
  local p="$1"
  command -v ss >/dev/null 2>&1 || return 0
  ! ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${p}$"
}

pick_port() {
  local start="$1"
  local p="$start"
  local i=0
  while [ "$i" -lt 30 ]; do
    if port_free "$p"; then echo "$p"; return 0; fi
    p=$((p + 1)); i=$((i + 1))
  done
  echo "$start"
}

# 防呆：生产/旧部署目录里的 .env 没有本脚本标记，不要覆盖
if [ -f .env ] && ! grep -qF "$MARK" .env; then
  echo "检测到已有 .env，但不是本脚本生成的（可能是极空间/生产部署）。" >&2
  echo "为避免覆盖密码或与线上容器冲突，一键部署请在新的目录：【下载/克隆一份到新目录】后运行。" >&2
  exit 2
fi
if [ ! -f .env ] && [ -d data ] && [ -n "$(ls -A data 2>/dev/null || true)" ]; then
  echo "检测到 ./data 已有内容（可能是旧部署的数据）。为新部署请换新目录；继续复用已有数据请手动运行 docker compose -f $COMPOSE_FILE up -d。" >&2
  exit 2
fi

if [ "$STOP" = 1 ]; then
  command -v docker >/dev/null 2>&1 || { echo "未找到 docker" >&2; exit 1; }
  docker compose -f "$COMPOSE_FILE" --env-file .env -p "$PROJECT" down
  echo "已停止（数据仍保留在 ./data、./media、./downloads）。"
  exit 0
fi

# —— 首次生成 .env ——
if [ ! -f .env ]; then
  HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  [ -n "$HOST_IP" ] || HOST_IP="127.0.0.1"
  COUPLE_PORT="${PORT_ARG:-$(pick_port 8088)}"
  QB_PORT="$(pick_port "$((COUPLE_PORT + 1))")"
  umask 077
  cat > .env <<ENV
$MARK（由 scripts/simple-deploy.sh 生成；请勿提交到 git）
TZ=Asia/Shanghai
POSTGRES_USER=couple
POSTGRES_DB=couple_space
POSTGRES_PASSWORD=$(rand_hex 16)
JELLYFIN_ADMIN_USER=admin
JELLYFIN_ADMIN_PASSWORD=$(rand_hex 10)
QB_USERNAME=admin
QB_PASSWORD=$(rand_hex 10)
INVITE_CODE=$(rand_hex 4 | tr 'a-f' 'A-F')
COUPLE_PORT=$COUPLE_PORT
QB_WEBUI_PORT=$QB_PORT
PUBLIC_BASE_URL=http://$HOST_IP:$COUPLE_PORT
# 可选：Web Push 通知的 VAPID 密钥（未配置时应用可用，仅系统通知不启用）
# 生成：npx web-push generate-vapid-keys 后把公钥/私钥填到下面两行
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:couple@example.com
ENV
  umask 022
  if [ -n "$PORT_ARG" ]; then
    sed -i.bak -e "s#^PUBLIC_BASE_URL=.*#PUBLIC_BASE_URL=http://$HOST_IP:$PORT_ARG#" .env 2>/dev/null || true
    rm -f .env.bak
  fi
  chmod 600 .env
  echo "已生成 .env（随机密码与邀请码；权限 600）。"
else
  echo "复用已有 .env（本脚本此前生成）。"
fi

# 读取变量（只含 KEY=VALUE 与 # 注释）
set -a
# shellcheck disable=SC1091
. ./.env
set +a

if [ "$DRY_RUN" = 1 ]; then
  command -v docker >/dev/null 2>&1 || echo "（dry-run：未检测到 docker，仅生成 .env 与打印计划）"
  echo "计划：docker compose -f $COMPOSE_FILE --env-file .env -p $PROJECT up -d --build"
  echo "访问地址：${PUBLIC_BASE_URL}   邀请码：${INVITE_CODE}"
  echo "qB 管理页：http://$HOST_IP:${QB_WEBUI_PORT}（首次需改密码，见输出）"
  exit 0
fi

command -v docker >/dev/null 2>&1 || { echo "未找到 docker：请先安装 Docker（NAS/云主机上的 Docker + Compose v2 即可）。" >&2; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "需要 Docker Compose v2（docker compose 子命令）。" >&2; exit 1; }

mkdir -p data/jellyfin/config data/jellyfin/cache data/qbittorrent data/backups media/movies media/music downloads

echo "启动服务（首次会构建 app 镜像并初始化 Jellyfin/数据库，约 1–3 分钟）…"
docker compose -f "$COMPOSE_FILE" --env-file .env -p "$PROJECT" up -d --build

echo -n "等待应用健康检查"
OK=0
for i in $(seq 1 90); do
  if curl -fsS -m 3 "http://127.0.0.1:${COUPLE_PORT}/api/health" 2>/dev/null | grep -q '"ok":true'; then OK=1; break; fi
  echo -n "."
  sleep 2
done
echo
if [ "$OK" != 1 ]; then
  echo "健康检查未在 3 分钟内通过。请查看日志：docker logs ${PROJECT}-app-1 --tail 80" >&2
  echo "（Jellyfin 首次启动较慢时可稍等后重试：curl http://127.0.0.1:${COUPLE_PORT}/api/health）" >&2
  exit 1
fi

echo
echo "======================================================================"
echo "  双人小窝已启动"
echo "  访问地址（局域网）：${PUBLIC_BASE_URL}"
echo "  邀请码：           ${INVITE_CODE}"
echo "  （首次打开为注册页：用邀请码分别注册两位成员；之后直接登录）"
echo
echo "  qBittorrent 下载：首次请打开 http://$HOST_IP:${QB_WEBUI_PORT} "
echo "    用日志里的临时密码登录（docker logs ${PROJECT}-qbittorrent-1 --tail 40），"
echo "    然后在 设置→Web UI→密码 改成：${QB_PASSWORD} （用户名 ${QB_USERNAME}）"
echo "    之后「下载」页添加磁力/种子即可；下载完成自动入库到 ./media。"
echo
echo "  电影放哪：拷贝到 ./media/movies（音乐 ./media/music），在应用内点媒体库「刷新」；"
echo "  也可以直接在应用「下载」页添加磁源自动下载/入库。"
echo "  HTTPS / 外网访问 / 系统通知：可选，按 README/部署指南配 Caddy 或隧道；"
echo "  局域网内观看多人大流量视频建议直接用本 HTTP 地址（不经隧道/不卡）。"
echo
echo "  常用："
echo "    看日志：docker logs ${PROJECT}-app-1 --tail 80 -f"
echo "    停止：  ./scripts/simple-deploy.sh --stop"
echo "    重启：  docker compose -f $COMPOSE_FILE -p $PROJECT restart"
echo "  数据/备份：./data（数据库备份在 ./data/backups）"
echo "======================================================================"
