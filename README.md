# 双人窝（couple-space）

只服务一对情侣的私有「双人空间」：两个人可以一起看电影、听音乐、聊天、玩游戏；服务端跑在极空间 NAS 的容器里，支持 BT / 磁力自动下载电影和音乐，客户端覆盖 Web、Android 和 iOS。

> 当前状态：**Phase 1 MVP 已上线**；**2026-12-18 新增拍照分享与回忆功能**（共享相册、纪念日/在一起天数、一起做的事、情侣日记），Android APK 已重建（含原生相机插件），iOS 工程已同步。正式应用部署在极空间（`http://192.168.3.6:8088`）。

## 功能

- **一起看 / 一起听**：房主选片/选歌并控制播放、暂停、进度；跟随端自动同步（偏差 >1s 直接跳转，200ms–1s 微调速度），断线重连恢复；电影支持实时弹幕（按视频时间轴绑定、历史回放、多颜色、限流）。
- **聊天**：文字、图片、语音消息；实时广播、历史记录、未读提示；支持拍照后直接发送。
- **拍照分享与回忆**：共享相册（拍照/从相册选、写一句话、实时同步、灯箱大图、保存原图、删除自己的照片）；在一起天数与纪念日倒计时（生日/自定义纪念日）；「一起做的事」愿望清单（完成打勾并记录完成人）；情侣日记/心情（emoji + 文字，双方可见）。
- **游戏**：五子棋（15×15 服务端权威状态机）、默契问答（8 题、双方提交后揭晓计分）。
- **媒体库**：Jellyfin 承载电影与音乐；应用内浏览、海报、流媒体代理（支持 Range 拖动）。
- **下载与自动入库**：支持磁力链接、`.torrent` 文件、RSS 自动下载规则；qBittorrent 下载完成后自动硬链接入库到媒体库并触发 Jellyfin 扫描。
- **移动端**：Web/PWA 响应式；Capacitor Android APK；Capacitor iOS 工程。
- **自托管**：Caddy 唯一入口、PostgreSQL、每日自动备份、Jellyfin、qBittorrent 全部跑在极空间容器里。

## 访问与首次使用

- 内网入口：`http://192.168.3.6:8088`
- 公网 IPv6 入口（动态地址）：`http://[<NAS公网IPv6地址>]:8088`
- 邀请码：部署文件 `.env` 的 `INVITE_CODE`（当前 `<见 .env 的 INVITE_CODE>`）
- 首次打开为注册页：两人用同一个邀请码分别注册（满两位成员后关闭注册）。
- 邀请码、Jellyfin 管理员密码、qBittorrent 密码都在 `.env` 中；Arcane 管理台密码在 `/root/办公/arcane/登录信息.txt`。

## 截图

![登录页](</root/办公/couple-space/docs/screenshots/full-login.png>)

![一起看：同步播放与弹幕](</root/办公/couple-space/docs/screenshots/full-cinema.png>)

![聊天](</root/办公/couple-space/docs/screenshots/full-chat.png>)

![五子棋](</root/办公/couple-space/docs/screenshots/full-games.png>)

![一起听](</root/办公/couple-space/docs/screenshots/full-music.png>)

![回忆：照相册](</root/办公/couple-space/docs/screenshots/full-photos.png>)

![回忆：在一起天数与纪念日](</root/办公/couple-space/docs/screenshots/full-dates.png>)

![回忆：一起做的事](</root/办公/couple-space/docs/screenshots/full-wishes.png>)

![回忆：情侣日记](</root/办公/couple-space/docs/screenshots/full-diary.png>)

![默契问答](</root/办公/couple-space/docs/screenshots/full-quiz.png>)

![下载与 RSS](</root/办公/couple-space/docs/screenshots/full-downloads.png>)

## 技术栈

| 层 | 实现 |
| --- | --- |
| 前端 | React 19 + Vite 7 + 原生 CSS（响应式 / PWA manifest）；Capacitor 8（Android / iOS，含 `@capacitor/camera` 原生相机） |
| 后端 | Node.js 22（ESM）+ Express 5 + `ws` + `pg`；模块化目录 `server/` |
| 数据库 | PostgreSQL 16（会话、聊天、弹幕、房间状态、下载任务、RSS 规则、游戏状态） |
| 媒体 | Jellyfin（媒体库/扫描/流媒体）；应用代理视频/音频流与海报 |
| 下载 | qBittorrent 5.3（磁力/种子/RSS）；完成后硬链接入库 + Jellyfin 刷新 |
| 入口 | Caddy 2（唯一入口，反代 app:3000） |
| 备份 | `couple-db-backup` 容器每日 `pg_dump`，保留 7 天 |
| 部署 | 极空间 Docker Compose（Arcane 管理台部署） |

## 目录结构

```text
couple-space/
├─ server/                  # 正式后端（Node ESM）
│  ├─ index.mjs             # Express 路由、静态前端、启动
│  ├─ ws.mjs                # WebSocket 房间 / 同步 / 弹幕 / 聊天 / 游戏广播
│  ├─ auth.mjs              # 邀请码注册、登录、会话
│  ├─ jellyfin.mjs          # Jellyfin 适配与流代理
│  ├─ qbittorrent.mjs       # qBittorrent 下载、自动入库、RSS
│  ├─ games.mjs             # 五子棋、默契问答
│  ├─ db.mjs / schema.sql   # PostgreSQL 连接与表结构
│  ├─ config.mjs
│  └─ public/               # 前端构建产物（Web 静态文件）
├─ web/                     # 前端源码（React + Vite）与 Capacitor 工程
│  ├─ src/                  # App.jsx、api.js、components/*、styles.css
│  ├─ android/              # Capacitor Android 工程
│  └─ ios/                  # Capacitor iOS 工程
├─ pocs/sync-danmaku/       # Phase 0 同步+弹幕 POC（保留作协议参考）
├─ scripts/                 # 测试、验收、清理、媒体生成脚本
├─ docs/                    # 架构、部署指南、周期文档、构建说明、截图
├─ dist/                    # Android APK 等交付产物
├─ docker-compose.yml       # 极空间正式部署（6 个容器）
├─ deploy/Caddyfile         # 唯一入口反代 app:3000
├─ .env.example             # 环境变量模板（.env 不提交）
├─ media/                   # 媒体库（Jellyfin 只读挂载）
├─ downloads/               # 下载目录（qBittorrent）
└─ data/                    # 数据库、Jellyfin/qB 配置、上传、备份（不提交）
```

## 本地开发与测试

后端与测试脚本需要 Node.js 20+；前端需要 Node.js 20+。

```bash
npm install                 # 根依赖（后端）
cd web && npm install && npm run build && cd ..   # 构建前端到 server/public

# 本地后端（需要临时给 Postgres 增加宿主端口映射 192.168.3.6:55432:5432）
bash scripts/run-local-dev.sh

# 自动化测试（需先启动本地后端）
node scripts/test-api.mjs          # 23 项 API + WebSocket 集成测试
node scripts/test-import.mjs       # 种子完成 → 自动入库 → Jellyfin 扫描
TEST_BASE=http://127.0.0.1:3100 node scripts/verify-ui-full.mjs
TEST_BASE=http://127.0.0.1:3100 node scripts/verify-ui-music-quiz.mjs
node scripts/test-memories-api.mjs         # 回忆模块 17 项 API + 广播测试
TEST_BASE=http://127.0.0.1:3100 node scripts/verify-ui-memories.mjs
```

Phase 0 POC 仍可独立运行：

```bash
npm run poc:media
npm run poc:server   # http://127.0.0.1:8787
npm run poc:test
```

## 部署与移动端

- 极空间部署、首次使用、备份恢复、外网中继与故障排查：[极空间部署指南](</root/办公/couple-space/docs/极空间部署指南.md>)
- Android / iOS 构建与签名：[Android 与 iOS 构建说明](</root/办公/couple-space/docs/Android与iOS构建说明.md>)
- 架构设计：[架构设计](</root/办公/couple-space/docs/架构设计.md>)
- 本周期完整记录：[开发周期 003 · 拍照分享与回忆功能](</root/办公/couple-space/docs/开发周期-003-拍照分享与回忆功能.md>)
- 社区同类项目调研：[社区同类项目调研](</root/办公/couple-space/docs/社区同类项目调研.md>)
- 上一个周期：[开发周期 002 · Phase 1](</root/办公/couple-space/docs/开发周期-002-Phase1.md>)、[开发周期 001 · Phase 0](</root/办公/couple-space/docs/开发周期-001-Phase0.md>)

## 已知限制

- iOS 未在 Linux 上编译签名，需在 Mac + Xcode 中构建；Android APK 尚未在真机安装验证。
- **相机/拍照**：原生 App 通过 `@capacitor/camera` 调用系统相机/相册；Web 端在 HTTP（非安全上下文）下无法使用 `getUserMedia`，因此用 `<input capture>` 调起手机系统相机、桌面端退化为文件选择；启用 HTTPS 后可升级为应用内实时取景。原生相机的真机验证待做。
- Android APK 因加入原生相机插件增至约 9.5 MB（Debug 签名）。
- 当前公网入口是动态 IPv6 地址 + HTTP；长期使用建议 DDNS + 域名 + HTTPS，或 VPS frp 中继。
- 推送通知（Web Push / APNs）尚未实现。
- 媒体播放优先浏览器可直出的格式（H.264/AAC MP4、MP3）；其他编码依赖 Jellyfin 转码（当前流代理为直出）。
- 默认不是端到端加密：NAS 管理员/数据库拥有者理论上可读聊天与弹幕。
- 极空间管理界面（5055）、Arcane（3552）等既有服务当前可能对公网 IPv6 可达，建议自行收紧。
