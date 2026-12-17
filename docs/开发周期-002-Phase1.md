# 开发周期 002 · Phase 1（MVP 落地与极空间实机部署）

> 项目：双人窝（couple-space）
> 周期：2026-12-17
> 状态：正式应用已部署到极空间并在公网 IPv6 / 内网可访问；Android APK 已构建；iOS 工程已生成（需 macOS 构建签名）

## 1. 本周期目标

在 Phase 0 POC 验证通过的基础上，把情侣软件做成可实际使用的完整 MVP，并完成极空间实机部署：

- 正式后端（认证、聊天、同步观影/听歌、弹幕、游戏、Jellyfin 媒体、qBittorrent 下载与自动入库、RSS、上传、导出）；
- 正式前端（React + Vite + PWA，响应式，移动端可用）；
- 极空间 Compose 增加正式应用容器并切换唯一入口；
- 初始化 Jellyfin、qBittorrent、PostgreSQL，并验证下载/入库/备份/恢复；
- Android APK 构建与 iOS 工程生成；
- 外网可达性实测与端口安全收紧。

## 2. 本周期改了什么

### 2.1 正式后端（`server/`）

| 文件 | 说明 |
| --- | --- |
| `server/index.mjs` | Express 应用：认证、聊天、上传、媒体代理、下载、RSS、导出、静态前端与 SPA 回退、健康检查、启动/优雅退出 |
| `server/config.mjs` | 环境变量配置、数据目录初始化、媒体扩展名白名单 |
| `server/db.mjs` + `server/schema.sql` | PostgreSQL 连接池、建表、settings 读写；表：settings、users、sessions、messages、room_state、danmaku、download_tasks、rss_rules、rss_seen、game_state |
| `server/auth.mjs` | scrypt 口令哈希、会话 token（SHA-256 存储、30 天过期）、邀请码注册（最多 2 人）、登录/登出、认证中间件 |
| `server/ws.mjs` | WebSocket 房间：在线状态、房主机制、同步播放状态（revision + 时间锚点）、弹幕（时间轴绑定/限流/历史）、聊天广播、游戏状态广播、重连快照 |
| `server/jellyfin.mjs` | Jellyfin 适配：自动初始化（管理员/媒体库/API Key）、媒体列表（补查时长与海报判断）、视频/音频流 Range 代理、海报代理、刷新媒体库 |
| `server/qbittorrent.mjs` | qBittorrent 适配：登录、磁力/种子添加、任务轮询与状态映射、完成后硬链接入库到媒体库、RSS 规则解析与自动下载、清理 |
| `server/games.mjs` | 五子棋（15×15 服务端权威状态机、胜负判定）与默契问答（8 题、答案按用户裁剪、揭晓计分） |

### 2.2 正式前端（`web/`）

| 文件 | 说明 |
| --- | --- |
| `web/src/App.jsx` | 登录态、WebSocket 连接/重连/时钟同步、房间/弹幕/聊天/游戏状态分发、底部/顶部导航、未读提示 |
| `web/src/components/Login.jsx` | 登录 / 邀请码注册 |
| `web/src/components/Cinema.jsx` | 一起看/一起听：视频/音频统一同步播放器、漂移校正、手势解锁、弹幕时间轴渲染与发送、媒体库列表、进度拖动、声音控制 |
| `web/src/components/Chat.jsx` | 文字/图片/语音消息、自动滚动、图片预览、录音上传 |
| `web/src/components/Games.jsx` | 五子棋棋盘与状态、默契问答答题与揭晓对比 |
| `web/src/components/Downloads.jsx` | 磁力/种子地址、`.torrent` 上传、任务进度、RSS 规则管理 |
| `web/src/styles.css` | 深色主题、响应式（桌面侧栏/移动底部导航） |
| `web/capacitor.config.json` | Capacitor 配置（appId `com.couplespace.app`、appName 双人窝、明文 HTTP 允许） |
| `web/android/` | Capacitor Android 工程（含明文流量配置与录音权限） |
| `web/ios/` | Capacitor iOS 工程（含 ATS、麦克风与本地网络权限描述） |

### 2.3 部署与脚本

- `docker-compose.yml`：移除 Phase 0 的 `poc` 服务；新增 `app` 服务（`node:22-alpine` 直接挂载 `server/`、`node_modules/`、`package.json` 运行，挂载 `data/`、`media/`、`downloads/`）；Caddy 改为反代 `app:3000`；Postgres 移除宿主端口映射；Jellyfin（8096）与 qBittorrent（8081）仅绑定内网 IPv4 `192.168.3.6`；`db-backup` 修复 `PGPASSWORD` 并验证备份；`.env` 新增 `QB_PASSWORD`、`INVITE_CODE`、`JELLYFIN_ADMIN_PASSWORD`、`JELLYFIN_API_KEY`。
- `deploy/Caddyfile`：唯一入口 `:80` → `app:3000`。
- `scripts/run-local-dev.sh`：本地开发启动（连接宿主 Postgres/Jellyfin/qBittorrent）。
- `scripts/test-api.mjs`：23 项 API + WebSocket 集成测试。
- `scripts/test-import.mjs`：种子完成 → 自动入库 → Jellyfin 扫描全链路测试。
- `scripts/verify-ui-full.mjs`：双浏览器端到端验收（登录、一起看、弹幕、聊天、五子棋、下载页）。
- `scripts/verify-ui-music-quiz.mjs`：一起听同步与默契问答端到端验收。
- `scripts/reset-test-data.mjs`：清理测试数据（保留媒体与已入库下载记录）。
- `scripts/make-demo-media.sh`、`scripts/verify-ui.mjs`：Phase 0 脚本保留。
- `dist/双人窝-Android-debug.apk`：Android Debug APK（约 4.2 MB，包名 `com.couplespace.app`）。
- `docs/Android与iOS构建说明.md`：移动端构建/签名说明。
- `docs/screenshots/`：新增 `full-login.png`、`full-home.png`、`full-cinema.png`、`full-follower.png`、`full-chat.png`、`full-games.png`、`full-downloads.png`、`full-music.png`、`full-quiz.png`。

## 3. 关键决策与踩坑记录

### 3.1 后端实现与架构文档的差异

- 采用轻量 Node.js（Express + `ws` + `pg`）而不是 NestJS + Drizzle + pg-boss，以减少依赖与构建步骤，便于在极空间用 `node:22-alpine` 直接挂载运行；业务按模块拆分（auth / ws / jellyfin / qbittorrent / games），协议与数据模型沿用 Phase 0 设计。
- 定时任务用 `setInterval`（下载同步 5 秒、RSS 检查 15 分钟、房间心跳 30 秒），不引入额外队列组件。
- 数据库仍为 PostgreSQL，直接使用参数化 SQL；表结构见 `server/schema.sql`。

### 3.2 Jellyfin 12.4 适配

- 认证头必须使用 `Authorization: MediaBrowser Token="<API Key 或管理员 token>"`；`X-Emby-Token` 与 `Bearer` 在该版本返回 401。
- `/Items/:id` 必须带 `userId` 查询参数，否则返回 400；列表接口 `/Items` 可以不带，但 `RunTimeTicks` 在列表接口中不返回，需要对每条媒体补查 `/Items/:id?userId=` 获取时长。
- 启动向导与初始化可通过 API 完成：`/Startup/Configuration`、`/Startup/User`、`/Startup/Complete`、`/Users/AuthenticateByName`、`/Library/VirtualFolders`、`/Auth/Keys?app=couple-space`、`/Library/Refresh`。
- 媒体流使用 `/Videos/:id/stream?static=true` 与 `/Audio/:id/stream?static=true`，后端转发 `Range` 头并返回 206；浏览器可直出的格式（H.264/AAC MP4、MP3）优先。

### 3.3 qBittorrent 5.3.1 适配

- 配置文件为 `data/qbittorrent/qBittorrent/qBittorrent.conf`，新版本使用 `[WebUI]` 段；密码键为 `Password_PBKDF2="@ByteArray(<saltBase64>:<hashBase64>)"`（PBKDF2-HMAC-SHA512，100000 次，salt 16 字节，输出 64 字节；`@ByteArray` 内为原始字符串，不是双重 base64）。
- 修改配置必须在容器停止时进行，否则 qBittorrent 退出时会把内存配置写回并覆盖修改。
- 会话 Cookie 名为 `QBT_SID_<端口>`（旧版是 `SID`）。
- WebUI 会校验 Host 头端口与容器内监听端口一致：通过宿主映射端口访问时需要设置 `HostHeaderValidation=false`（本项目已配置）；容器内部访问 `qbittorrent:8080` 时 Host 端口一致，不受影响。
- 首次启动日志中的临时密码会随重启变化，因此设置了固定密码并写入 `.env`（`QB_PASSWORD`）。
- 入库采用硬链接（失败时复制）到 `media/movies` 或 `media/music`，保留原下载文件用于做种；完成后调用 Jellyfin `/Library/Refresh`。

### 3.4 备份修复

- 初始 `db-backup` 的 `pg_dump` 因未传递 `PGPASSWORD`（PostgreSQL 客户端不读取 `POSTGRES_PASSWORD`）生成 0 字节文件；修复为 `PGPASSWORD="$$POSTGRES_PASSWORD" pg_dump ...` 后生成 20 KB 有效备份（文件头 `PGDMP`）。
- 恢复演练：使用 PostgreSQL 16 客户端 `pg_restore` 将备份恢复到临时库 `couple_restore_test`，验证表行数（users=2、messages=6、danmaku=6、download_tasks=1、settings=2），演练后删除临时库。

### 3.5 部署（Arcane）相关

- 极空间容器操作走之前部署的 Arcane 管理台（`http://192.168.3.6:3552`，项目 `couple-space`），通过其 API 触发 Compose `up` 部署；Arcane 管理员密码已重置并保存在 `/root/办公/arcane/登录信息.txt`。
- Arcane 以非 root 用户读取 `/projects/couple-space`，项目文件必须 `chmod -R a+rX`（`.env` 需可读）；Compose 中的 bind 挂载路径必须写宿主绝对路径（`/tmp/zfsv3/sata11/18935291366b/data/hermes-doc/dsh/root-data/办公/couple-space/...`），相对路径在 Arcane 容器内解析会导致 `permission denied`。
- Compose 更新不会自动重建未变化的服务（Caddyfile 内容变化不会触发 Caddy 重建），需要手动重启 Caddy 容器；已从 Compose 移除的 `poc` 容器需要手动停止并删除。

### 3.6 移动端构建

- Android 工程位于 `web/android`，Capacitor 8 要求 Java 21（环境默认 Java 17 会报 `invalid source release: 21`）；已安装 JDK 21 到 `/opt/jdk21`。
- Gradle Wrapper 直连 `services.gradle.org` 超时，已改为腾讯云镜像 `https://mirrors.cloud.tencent.com/gradle/gradle-8.14.3-all.zip`。
- Gradle 在含中文路径（`/root/办公/...`）下会报 `gradle-wrapper.jar` 路径乱码，需要 `LANG=C.UTF-8 LC_ALL=C.UTF-8`。
- Capacitor 的 `server.cleartext` 配置不足以让 Android WebView 访问 HTTP，需要在 `AndroidManifest.xml` 的 `<application>` 增加 `android:usesCleartextTraffic="true"`；已添加。
- 音乐/有声自动播放会被浏览器策略拦截：跟随端在没有用户手势时 `play()` 失败，界面显示「点一下继续播放」覆盖按钮（电影静音时可自动播放，音乐需要一次点击）。真实用户点击即可解锁。
- iOS 工程使用 Capacitor 8 的 Swift Package Manager 结构，已添加 ATS 允许明文、麦克风与本地网络权限描述；Linux 上无法编译签名，需要在 macOS + Xcode 构建。
- 语音消息：浏览器端已验证上传/播放；Android 已加 `RECORD_AUDIO` 权限，WebView 的麦克风运行时授权仍需真机验证；iOS 已加麦克风权限描述，同样待真机验证。

### 3.7 外网访问与端口安全

- 实测公网 IPv6 可直接访问宿主：`http://[<NAS公网IPv6地址>]:8088`（IPv6 地址会随家宽前缀变化，长期使用建议 DDNS + 域名 + HTTPS）。
- 收紧前，公网 IPv6 可访问 Jellyfin（8096）、qBittorrent（8081）、Postgres（55432）与旧 POC（8787）；已调整为：Postgres 不映射宿主端口，Jellyfin/qBittorrent 仅绑定内网 IPv4 `192.168.3.6`，POC 容器与本地测试进程停止。收紧后公网 IPv6 仅 8088 可达。
- 外网测速：IPv6 公网视频流约 40.6 MB/s（与内网 42 MB/s 接近）；Cloudflare Quick Tunnel 返回 429；localhost.run 免费隧道可建立 HTTPS 但被限速到约 2.8 KB/s，仅适合控制面/页面演示，不适合视频流。正式中继仍建议「极空间端口转发/自有域名 + Caddy HTTPS」或 VPS frp。
- 需要提醒：极空间管理界面（5055）、Arcane（3552）以及其他项目端口当前也对公网 IPv6 可达，建议用户在极空间防火墙/端口设置里收紧（本次未改动这些既有服务）。

## 4. 怎么验证的

### 4.1 后端 API + WebSocket 集成测试（23 项全部通过）

命令：`node scripts/test-api.mjs`（本地开发模式，连接宿主映射的 Postgres/Jellyfin/qBittorrent）

覆盖：
- 认证：status、注册两人、第三人被拒、登录、`auth/me` 返回配对用户；
- 媒体：Jellyfin 列表（含 demo）、海报代理（无海报 404 属正常）、视频流 Range 206；
- 房间：welcome、房主选媒体、播放、跟随者控制被拒（NOT_HOST）、seek 同步；
- 弹幕：发送、双端广播、非法弹幕拒绝、历史查询；
- 聊天：实时广播、历史、图片上传与图片消息广播；
- 游戏：五子棋开始/落子/轮次校验；默契问答隐藏答案 → 双端提交 → 揭晓 8/8；
- 下载：添加 Sintel 磁力 → qBittorrent 任务同步；RSS 规则增删查；
- 导出：`/api/export`。

### 4.2 自动入库链路

命令：`node scripts/test-import.mjs`

- 用 `demo.mp4` 现场生成种子并上传到 `/api/downloads/torrent`；
- 6 秒内 qBittorrent 校验完成（100%），7 秒内任务状态变为 `imported`；
- `media/movies/demo-import.mp4` 出现，Jellyfin 扫描到新媒体 `demo-import`；
- 清理测试任务与文件。

另：真实磁力链接 Sintel（Blender 开源电影）从添加 → 下载 124 MB → 自动入库 `media/movies/Sintel.mp4` → Jellyfin 扫描显示 `Sintel`（14:48），全链路成功。

### 4.3 浏览器端到端验收（线上 `http://192.168.3.6:8088`）

`scripts/verify-ui-full.mjs`（两个独立无头 Chrome 进程，分别登录两位成员）：
- 房主选择 demo、播放；跟随端自动播放；播放 5 秒后两端时间 5.30s / 5.26s；
- 双方弹幕互相显示；聊天消息双向送达；五子棋房主落子后跟随端棋盘同步；下载页正常；
- 截图：`full-login.png`、`full-home.png`、`full-cinema.png`、`full-follower.png`、`full-chat.png`、`full-games.png`、`full-downloads.png`。

`scripts/verify-ui-music-quiz.mjs`：
- 房主选择 `test-tone` 音乐并播放；跟随端出现「点一下继续播放」手势按钮，点击后两端音频同步（3.32s / 3.31s）；截图 `full-music.png`；
- 默契问答：双方各答 8 题，揭晓「默契度 8 / 8」；截图 `full-quiz.png`。

### 4.4 部署与运维验证

- Arcane 部署 `couple-space`：6 个容器全部运行/健康（caddy、app、postgres、db-backup、jellyfin、qbittorrent）；
- `GET /api/health`：db=true、jellyfin=true、qbittorrent=true；
- Jellyfin 初始化完成，媒体库 Movies/Music，媒体：demo（Movie，01:00）、Sintel（Movie，14:48）、test-tone（Audio，00:30）；
- qBittorrent 固定密码可登录（宿主 8081 内网），任务 Sintel 100%；
- PostgreSQL 备份：`data/backups/couple-20261217-181310.dump`（20 KB，PGDMP）；`pg_restore` 恢复演练成功；
- 端口安全：公网 IPv6 仅 8088 可达，8096/8081/55432/8787/3100 均不可达；内网 IPv4 8088/8096/8081 正常；
- 外网：IPv6 直连 8088 返回正式应用首页与健康检查；localhost.run 临时 HTTPS 也可返回首页（限速，仅演示）。

### 4.5 Android 构建

- 环境：JDK 21（`/opt/jdk21`）、Android SDK（platform 36 / build-tools 36.0.0）、Gradle 8.14.3（腾讯镜像）；
- 命令：`cd web && npx cap sync && cd android && LANG=C.UTF-8 JAVA_HOME=/opt/jdk21 ANDROID_HOME=/opt/android-sdk ./gradlew assembleDebug --no-daemon`；
- 产物：`dist/双人窝-Android-debug.apk`（4.2 MB，包名 `com.couplespace.app`，应用名「双人窝」，versionName 1.0，sha256 `c3fd3bec33d8652586149a19a888bf68b66008a791fa781dc7caf08a3bd6ea00`）；
- 未做真机安装：adb 当前无在线设备（仅一个 offline 的 emulator）。

### 4.6 测试数据清理

- 最终已清理测试用户、会话、聊天、弹幕、RSS 规则、房间状态、游戏状态与上传文件；保留媒体文件（demo、Sintel、test-tone）、Jellyfin 初始化数据与已入库的 Sintel 下载记录；
- 当前 `GET /api/auth/status` 返回 `initialized=false, userCount=0`，首次打开为注册页；邀请码为 `.env` 中的 `INVITE_CODE`。

## 5. 未完成项 / 下一步

1. **iOS 真机构建与签名**：需在 macOS + Xcode 中打开 `web/ios/App`，配置 Team/Bundle ID 后运行；自用可用免费 Apple ID（7 天有效）或 TestFlight/开发者账号。
2. **Android 真机安装**：APK 已出，需在手机上安装（文件传输或 `adb install`）并验证局域网/外网访问、语音录音权限。
3. **长期外网入口**：当前依赖动态 IPv6 地址直连 HTTP；建议配置 DDNS + 域名 + Caddy 自动 HTTPS（443/8443），或 VPS frp；Cloudflare 隧道/VPS 中继视条件选择。
4. **推送通知**：Web Push/APNs 未实现（MVP 以应用内未读与页面实时消息为主）。
5. **HTTPS 与证书**：当前应用入口为 HTTP（IPv6 直连）；正式使用前建议加 HTTPS。
6. **其他**：音乐歌单/队列、更多游戏、E2EE、多租户、上架应用商店属于 Phase 2/3 范围，未做。
7. **安全提醒**：极空间 5055、Arcane 3552 以及其他项目端口当前对公网 IPv6 可达，建议在极空间防火墙/端口设置中收紧（本次未改动既有服务）。

## 6. 运行与维护入口

- 应用入口（内网）：`http://192.168.3.6:8088`
- 应用入口（公网 IPv6，动态）：`http://[<NAS公网IPv6地址>]:8088`
- 邀请码：`.env` 的 `INVITE_CODE`（当前 `<见 .env 的 INVITE_CODE>`）
- Jellyfin 管理：`http://192.168.3.6:8096`（账号 admin，密码见 `.env` 的 `JELLYFIN_ADMIN_PASSWORD`）
- qBittorrent 管理：`http://192.168.3.6:8081`（账号 admin，密码见 `.env` 的 `QB_PASSWORD`）
- Arcane 管理台：`http://192.168.3.6:3552`（账号 arcane，密码见 `/root/办公/arcane/登录信息.txt`）
- 数据库备份：`data/backups/couple-*.dump`（每日一次，保留 7 天）
- 详细部署/恢复/故障排查见 `docs/极空间部署指南.md`；移动端构建见 `docs/Android与iOS构建说明.md`。
