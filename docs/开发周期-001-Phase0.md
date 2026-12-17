# 开发周期 001 · Phase 0 可行性验证（技术文档）

> 项目：双人窝（couple-space）
> 周期：2026-12-17
> 状态：本地验证完成；极空间实机部署与外网验证待执行

## 1. 本周期目标

在需求拍板（两人自用、支持 BT/磁力、Android + iOS、一起看电影支持弹幕、中继视情况可选）之后，用最小成本验证整个项目的技术路线是否成立：

1. 一起看/听的同步协议是否可落地（房主控制、跟随对齐、断线重连）；
2. 弹幕能否与视频时间轴绑定、实时广播、历史回放；
3. 极空间容器部署蓝本（Caddy + core/POC + PostgreSQL + Jellyfin + qBittorrent + 备份）是否成形；
4. 架构文档与后续路线是否明确。

## 2. 改了什么（本周期新增内容）

| 文件 | 说明 |
| --- | --- |
| `package.json`、`package-lock.json` | 项目脚本与依赖（`ws`；开发依赖 `puppeteer-core` 用于 UI 验收） |
| `pocs/sync-danmaku/server.mjs` | Phase 0 POC 服务端：HTTP 静态资源（含 Range）、WebSocket 房间、同步状态机、弹幕广播、频率限制、房主转移、心跳 |
| `pocs/sync-danmaku/public/index.html` / `style.css` / `app.js` | Web 客户端：自定义播放器控制、时钟同步、漂移校正、弹幕时间轴渲染、历史列表、颜色/开关、断线重连 |
| `pocs/sync-danmaku/public/favicon.svg` | 页面图标 |
| `pocs/sync-danmaku/public/media/demo.mp4` | 60 秒测试视频（由 `scripts/make-demo-media.sh` 生成） |
| `pocs/sync-danmaku/test/poc.test.mjs` | 协议自动化测试（Node 内置 test runner + `ws` 客户端） |
| `scripts/make-demo-media.sh` | ffmpeg 生成测试视频（H.264/AAC，带计时器与音轨） |
| `scripts/verify-ui.mjs` | 无头 Chrome 双端验收：两个独立浏览器进程分别扮演房主/跟随者，验证同步、弹幕、seek、权限，并截图 |
| `docker-compose.yml` | 极空间 Phase 0 Compose 蓝本：Caddy、POC、PostgreSQL、db-backup、Jellyfin、qBittorrent |
| `deploy/Caddyfile` | Phase 0 内网 HTTP 网关，反代 POC（自动支持 WebSocket） |
| `.env.example`、`.env` | 环境变量模板；`.env` 本地生成随机 PostgreSQL 密码，不提交 git |
| `docs/架构设计.md` | 更新版架构设计：定位、架构图、模块设计（含弹幕、BT/磁力自动下载、Android/iOS、中继）、数据模型、路线、风险 |
| `docs/极空间部署指南.md` | 极空间 GUI 部署步骤、Phase 0 验收清单、常见问题、更新回滚 |
| `README.md` | 项目说明、运行与验收方法、文档索引 |
| `docs/screenshots/poc-host.png`、`poc-follower.png` | 浏览器双端验收截图（两条弹幕同时在两端显示） |
| `media/.gitkeep`、`downloads/.gitkeep` | 运行目录占位 |

## 3. 为什么这么定

### 3.1 用轻量 Node POC 验证协议，而不是直接上完整 MVP

- Phase 0 的目标是验证「同步 + 弹幕」这两个最大的体验风险点。用原生 Node HTTP + `ws` + 内存存储，依赖最少、跑得最快。
- 协议字段与错误码先在这里固化：`hello/welcome`、`room:state`、`room:command`、`room:error`、`sync:ping/pong`、`danmaku:send`、`danmaku:new`、`danmaku:history`、`host:changed`、`peer:join/leave`。Phase 1 迁移到 NestJS + PostgreSQL 时沿用同一套语义。
- POC 服务端代码结构单一，便于在极空间上用 `node:22-alpine` 直接挂载运行，无需在 NAS 上构建镜像（极空间不适合做构建环境）。

### 3.2 同步策略

- 服务端保存权威状态：`playing`、`positionMs`、`playbackRate`、`anchorServerTimeMs`、`revision`、`hostId`。
- 房主命令携带 `expectedRevision`；服务端校验版本后 `revision++` 并广播，旧版本命令被拒绝并回发最新状态，避免并发操作把状态改乱。
- 跟随端每 500ms 校准一次：偏差 > 1s 直接 seek；200ms–1s 按 ±8% 微调播放速度；< 200ms 不处理。POC 实测双端偏差稳定在几十毫秒到一百多毫秒。
- 房主离开自动把控制权转给房间内下一位；客户端重连时 `welcome` 直接带回最新快照和弹幕历史。

### 3.3 弹幕设计

- **弹幕绑定视频时间轴**（`positionMs`），不绑定墙钟时间；这样两人在同一剧情点看到同一条弹幕，暂停时弹幕停住，seek 后重新按时间轴触发。
- 渲染用 `requestAnimationFrame` 按当前视频时间计算水平位移，不依赖 CSS 动画计时，天然跟随暂停/seek。
- 新弹幕到达时，如果当前播放位置与弹幕时间点相差 < 2 秒则立即显示，否则等时间轴到达时再显示（保证「发送即看到」）。
- 安全与限制：文本用 `textContent` 渲染（防 XSS）；服务端过滤控制字符；单条 1–60 字；颜色仅接受 `#RRGGBB`；每人每分钟最多 30 条；单房间最多 5000 条（POC 内存上限）。

### 3.4 媒体与下载选型

- 媒体库继续交给 **Jellyfin**（电影 + 音乐统一承载，减少一个服务和适配器）。
- BT/磁力下载交给 **qBittorrent**（Web API 成熟，原生支持磁力/种子/RSS）；core 负责下载任务编排、完成回调、校验、原子入库和触发 Jellyfin 扫描。
- 软件不预置任何索引站或资源搜索服务；磁力/种子/RSS/索引器地址由用户自行提供。这是自用场景下既满足需求又控制风险的做法。
- Phase 0 的 Compose 中临时直接暴露 Jellyfin（8096）和 qBittorrent（8081）便于完成初始化与下载验证；正式 MVP 会收回，只保留 Caddy 一个入口。

### 3.5 客户端与中继

- 客户端方案：React + Vite 一套代码，Web/PWA 直接使用；Android/iOS 用 Capacitor 套原生壳。POC 先用原生 HTML/JS 验证协议与交互，Phase 1 再用正式前端重写并接入 Capacitor。
- 移动端不在本周期直接构建：POC 页面没有采用正式前端结构，套壳意义不大；Android 真机验证与 iOS 签名分发放在 Phase 1/2（架构文档已明确方案与限制）。
- 中继未定案：Phase 0 先用内网 HTTP 完成功能验证，同时按「极空间端口转发 → VPS frp → 隧道 → Overlay VPN」的顺序在部署指南中列出实测项，由实测结果决定。

### 3.6 极空间容器边界

- Compose 不含 `build:`，不在 NAS 上构建；POC 用官方 `node:22-alpine` 直接运行挂载的代码。
- 不挂 `docker.sock`，不用 `privileged`、不用 host 网络。
- POC/Jellyfin 使用 `user: "0:0"`，qBittorrent 使用 `PUID/PGID=0`，避免 NAS 挂载目录权限导致反复重启。
- PostgreSQL 只在内部网络；每日备份由独立容器完成，备份落 `data/backups/`，保留 7 天。

## 4. 怎么验证的

### 4.1 协议自动化测试（通过）

命令：`npm run poc:test`

结果：1 个测试用例通过，覆盖 11 个环节：

1. 第一个加入者为房主，第二个为跟随者，双方收到 `welcome` 快照与 `peer:join`；
2. `sync:ping/pong` 时钟同步；
3. 房主播放 → 双方收到权威状态（`revision` 递增、`commandId` 回执）；
4. 跟随者发送播放命令被拒绝（`NOT_HOST`）；
5. 房主 seek 到 30s → 双方状态推进；
6. 旧 `revision` 命令被拒绝（`REVISION_CONFLICT`）并回发最新状态；
7. 弹幕广播、文本清理、默认颜色、非法弹幕拒绝（空/超长/缺时间点）、历史查询；
8. 弹幕频率限制（每分钟 30 条，第 31 条被 `RATE_LIMITED`）；
9. 跟随者断线重连 → `welcome` 带回最新快照与弹幕历史；
10. 房主离开 → 控制权自动转移（`host:changed` + 新 `room:state`）；
11. HTTP：`/healthz`、首页、视频 Range 请求返回 `206` + `Content-Range` + `accept-ranges`（前 100 字节校验 MP4 `ftyp`）、`HEAD` 返回 `200`、路径穿越返回 403/404。

### 4.2 浏览器双端验收（通过）

命令：`node scripts/verify-ui.mjs`（需先启动 POC 服务；使用本机 Chrome 无头模式，两个独立浏览器进程分别扮演两台设备）

实测数据：

| 环节 | 房主端 | 跟随端 | 结论 |
| --- | --- | --- | --- |
| 点击播放 2.5s 后 | `currentTime=2.46s`，`syncDiff=49ms` | `currentTime=2.46s`，`syncDiff=42ms` | 同步正常 |
| 双方各发一条弹幕后 | 画面显示「一起看呀～」「好呀好呀」 | 画面同样显示两条弹幕，历史列表一致 | 弹幕广播/渲染正常 |
| 房主 seek 到 30s 后 1.6s | `currentTime=31.44s`，`syncDiff=159ms` | `currentTime=31.45s`，`syncDiff=151ms` | 拖动同步正常 |
| 跟随端播放按钮 | — | `disabled=true` | 权限控制正常 |

- 截图证据：`docs/screenshots/poc-host.png`、`docs/screenshots/poc-follower.png`（顶部状态栏可见「已连接」「房主/跟随者」「2 人在线」、时钟偏差与同步偏差；画面上方可见两条彩色弹幕）。
- 验收过程中发现并修正：同一浏览器窗口下后台标签页会被浏览器暂停媒体，导致同步偏差假象；改为两个独立浏览器进程后数据稳定。真实使用中两人分处两台设备，不存在该问题。
- 另外补充了 `/favicon.svg`，消除页面 favicon 404。

### 4.3 本周期未验证（需实机/后续）

- **极空间真实部署**：本机无 `docker.sock`、宿主用户不在 docker 组，Compose 未在极空间上实际启动；需要按《极空间部署指南》在极空间 GUI 操作后逐项勾选验收清单。
- **Jellyfin / qBittorrent 镜像实际运行**：包括镜像拉取、卷权限、Jellyfin 初始化与媒体扫描、qBittorrent 首次密码与磁力下载。
- **外网可达性与带宽**：端口转发/中继、手机 4G/5G 下 POC 与 Jellyfin 播放体感、家宽上行带宽。
- **PostgreSQL 备份恢复**：`pg_dump` 与 `pg_restore` 需在容器实际运行后验证。
- **Android / iOS 真机**：Capacitor 工程、Android APK 构建、iOS 签名分发、后台音频与推送，安排在 Phase 1/2。

## 5. 未完成项 / 下一步

### Phase 0 收尾（需要实机操作）

1. 按 `docs/极空间部署指南.md` 在极空间新建 Compose 项目并启动 6 个容器；
2. 完成 5 项验收（POC 双端同步与弹幕、Jellyfin 播放、qBittorrent 下载、PostgreSQL 备份恢复、外网访问与带宽），把结果填回指南中的记录表；
3. 根据实测结果确定中继方案与 HTTPS 入口。

### Phase 1 · MVP

1. 正式技术栈落地：NestJS 模块化单体 + PostgreSQL + Drizzle + pg-boss；把 POC 协议迁移为正式模块；
2. 邀请码配对、登录与会话；双人聊天（文本/图片/语音消息）；
3. Jellyfin 适配器：媒体浏览、播放票据、Caddy 鉴权代理；一起看/听房间接入真实媒体；
4. qBittorrent 适配器：磁力/种子提交、任务状态、完成回调、入库 worker、Jellyfin 扫描；
5. 正式前端（React + Vite + PWA）；Capacitor Android 壳与真机验证；
6. 2 个小游戏（如默契问答、五子棋）；
7. 备份、健康检查、日志与部署文档完善。

### Phase 2 · 完整版

iOS 壳与签名分发、音乐歌单/队列、RSS 自动下载规则、更多游戏、低带宽降级、推送与后台音频、锁屏控制。

## 6. 风险与注意事项

- **版权与合规**：BT/磁力下载功能仅用于用户自用，软件不预置索引站；文档与界面需明示来源与责任边界。
- **iOS 分发**：免费签名 7 天有效；长期使用需要 TestFlight 或开发者账号（费用与审核）。
- **iOS 后台音频与推送**：PWA 能力受限，必须依赖 Capacitor 原生壳与 APNs。
- **外网上行带宽**：两人都在外网时 1080p 约需 10–16 Mbps 稳定上行；4K 不现实。
- **单 NAS 单点故障**：备份必须落异地，并定期恢复演练。
- **隐私**：默认非端到端加密，NAS 管理员理论上可读数据；文档已明示。
- **镜像版本**：Phase 0 Compose 使用 `latest` 便于快速验证；正式使用前固定版本 tag。
- **路径依赖**：`docker-compose.yml` 使用相对路径，项目目录需为 `couple-space` 根目录；若极空间 GUI 不支持指定项目目录，按部署指南改为宿主绝对路径。
