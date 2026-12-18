---
name: couple-space
description: 管理、部署与排障双人小窝（couple-space，两个人的自托管影音与回忆空间）：检查状态、获取入口/邀请码、导出数据、清理测试数据、更新部署、排查 HTTPS/推送/通话/相机。用户提到双人小窝、couple-space、一起看/听、回忆、情侣空间、拍照分享、爱情树、时间胶囊，或要求管理这台 NAS 上的双人应用时使用。
---

# 双人小窝（couple-space）Agent Skill

双人小窝是只服务两个人的自托管应用：同步观影/听歌 + 弹幕、聊天（文字/图片/语音）、五子棋/默契问答、下载入库、相册/纪念日/愿望/日记/时光轴/时间胶囊/每日一问/爱情树、抽活动卡、1v1 语音/视频通话与屏幕共享、Web Push 系统通知。部署在极空间 NAS 的 Docker Compose 中，代码在 `/root/办公/couple-space`。

## 原则

- 用用户的语言回复；需要汇报时给简洁的 `Key: Value` 摘要 + 结论。
- 不打印或外发：密码、VAPID 私钥、Cloudflare 隧道凭证 JSON、会话 token；`links` 输出的邀请码只发给对方本人。
- 修改 `.env`、`docker-compose.yml`、`deploy/cloudflared/*` 前先备份；不要提交 `.env` 与 `deploy/cloudflared/*.json`。
- 大流量媒体（同步观影/听歌）优先局域网 `http://192.168.3.6:8088` 或公网 IPv6 直连；`https://couple.ppcat.online`（Cloudflare 隧道）用于安全上下文（应用内相机、视频通话、系统通知）与远程访问。
- 用测试用户（小明/小红，口令 test1234）验证后要清理并确认 `Users: 0`；不要把测试数据留给用户。

## 快速命令

```bash
cd /root/办公/couple-space

node scripts/couple-cli.mjs status      # Key: Value 诊断：API/DB/Jellyfin/qBittorrent/注册状态/HTTPS
node scripts/couple-cli.mjs links       # 局域网/HTTPS 入口 + 邀请码 + 注册提示
node scripts/couple-cli.mjs export --name 小明 --password ...   # 导出 JSON 到 data/exports/
node scripts/couple-cli.mjs reset --yes # 清理测试数据（需临时开放 Postgres 55432 端口）
node scripts/couple-cli.mjs help
```

也可以 `npm run couple -- status`。CLI 输出每行一个 `Key: Value`，可直接读；错误会以非零退出码结束。

## 部署与更新

1. 前端：`cd web && npm run build`（同源构建到 `server/public`）；移动端再 `npx cap sync`。
2. 后端/Compose：改 `server/` 或 `docker-compose.yml` → 通过 Arcane 部署/重启 `couple-app`；启动日志应有 `[push] Web Push 已启用`（VAPID 已配置时）。
3. 新数据库表/列在 app 启动时自动创建（`CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`），旧数据保留。
4. 部署后验证（需测试用户）：`node scripts/test-memories-api.mjs`、`node scripts/test-extras-api.mjs`、`node scripts/test-extras-api.mjs` 与 `node scripts/verify-ui-extras.mjs`（默认 HTTPS 入口，无头浏览器 + 假摄像头/麦克风）；完成后清理。
5. 移动端构建与签名见 `docs/Android与iOS构建说明.md`；当前完整 APK 为 `dist/双人小窝-Android-debug.apk`（9,907,116 字节，sha256 d95563fb…77e227a，2026-12-19 周期 015 重建并真机验收——含视频同款/同款 2.0/哄哄/License；旧 `dist/双人窝-Android-debug.apk` 已删除），改完要更新大小与 sha256；真机验收脚本 `scripts/verify-android-device.mjs`（ADB 192.168.3.7:36969，已含视频同款步骤），Web 验收 `scripts/verify-ui-video.mjs` / `verify-ui-studio2.mjs` / `verify-ui-studio.mjs`。

## 数据与备份

- 数据库 PostgreSQL 16（`couple-postgres`）；每日 `couple-db-backup` 做 `pg_dump`，保留 7 天；备份/恢复步骤见 `docs/极空间部署指南.md`。
- 媒体库（`media/`）与下载文件（`downloads/`）保留；测试清理只删 `data/uploads/` 与业务数据，不动媒体与已入库下载记录。
- 清理测试数据：在 `docker-compose.yml` 的 postgres 服务临时加 `192.168.3.6:55432:5432` → 部署 → `node scripts/reset-test-data.mjs` → 移除端口 → 重新部署 → 重启 app；脚本会清空用户/会话/聊天/弹幕/回忆/Phase 3 表、重置爱情树、删除 settings 的 `push_*` 标记。
- 导出：`couple-cli export` 通过 API 生成 JSON（含聊天/照片/回忆/胶囊等）；导出文件含隐私内容，不要提交到 git。

## 排障（先跑 `couple-cli status`）

- `Health: down` / 502：app 容器未启动或启动崩溃；看 `couple-app` 容器日志（常见：依赖 ESM 导入错误、VAPID 配置错误）。
- HTTPS：`couple-cloudflared` 容器日志应有 `Registered tunnel connection`；本地 DNS 可能对新增子域负缓存（`getent` 为空但 DoH 有记录），`couple-cli status` 会通过 DoH 探测并显示 `HTTPSVia`；手机/公网正常。不要把 Cloudflare 边缘 IP 写进代码或 hosts。
- 系统通知：需要 HTTPS 浏览器点顶栏 🔔 允许通知；`GET /api/push/public-key` 应 `enabled=true`；`POST /api/push/test` 检查发送（假 endpoint 失败正常）。Android App WebView 不支持 Web Push；iOS 需先「添加到主屏幕」后在 PWA 里允许通知。
- 通话：需要 HTTPS 且双方在线；仅公共 STUN，无 TURN，跨复杂 NAT 可能失败；屏幕共享需要桌面浏览器选择共享源；原生 App 通话权限待真机确认。
- 应用内相机：仅 HTTPS 安全上下文启用（`getUserMedia`）；HTTP 下回退系统相机 input capture；原生 App 用 Capacitor Camera。
- 测试数据残留：`reset-test-data.mjs` 清空全部新表 + 重置爱情树 + 删除 `push_*` 标记；旧版脚本曾漏清 `love_tree`（无外键，不会被 cascade）。
- 端口：仅 `8088`（Caddy）与隧道对外；Postgres 不暴露（清理时临时开 55432，用完移除）。

## 交接

- 改完代码/部署后：`npm run build`（若前端）、重启 app、跑 `status` 与相关测试，汇报「改了什么、验证结果、未验证/需真机的项」。
- 不确定的浏览器能力（系统通知真实投递、屏幕共享选源、原生 WebView 通话/推送）明确标为需真机确认，不假装已验证。
- 周期结束把本周期全部改动汇总到一份 `docs/开发周期-XXX-*.md`，并归档到技术问题知识库。
