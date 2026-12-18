# 开发周期 004 · Phase 3 全功能（HTTPS 入口、应用内相机、Web Push、通话与全部借鉴功能）

> 项目：双人窝（couple-space）
> 周期：2026-12-18（第二个开发轮次，接开发周期 003）
> 状态：已上线极空间；Android APK 已重建；iOS 工程已同步；不依赖 Mac 的功能全部完成
> 目标：把上一轮「还需要做的」与调研中排入后续的功能全部做完

## 1. 本轮完成情况一览

| 事项 | 状态 | 说明 |
| --- | --- | --- |
| HTTPS 入口 | ✅ | `https://couple.ppcat.online`（Cloudflare 命名隧道，Compose 常驻 `cloudflared` 服务） |
| 应用内实时相机（取景/切换摄像头/拍照） | ✅ | HTTPS 安全上下文下启用；HTTP 与原生端保留原有降级 |
| Web Push 通知 | ⚠ 已实现并验证服务端与订阅链路 | 真实系统通知投递需在 HTTPS 浏览器中手动允许通知（无头环境无法验证）；纪念日/胶囊/每日问答提醒定时调度已启用 |
| 抽活动卡 | ✅ | 宅家/出门两堆共 24 张，抽卡不重复、收藏、历史 |
| 时间胶囊（惊喜信） | ✅ | 解锁前对方看不到内容（服务端裁剪），解锁后双方可见并推送提醒 |
| 时光轴 | ✅ | 照片/视频、日记、完成的愿望、已解锁胶囊按日聚合 |
| 每日一问 | ✅ | 30 题库按日轮换，先答后才能看到对方答案，历史记录 |
| 相册增强 | ✅ | 视频、收藏、幻灯片、上一张/下一张 |
| 爱情树（共同养成） | ✅ | 每日每人浇水一次，阶段成长、浇水统计 |
| 语音/视频通话 + 屏幕共享 | ✅ 视频通话已实测连通；屏幕共享代码完成未实测 | 双无头 Chrome（fake 摄像头/麦克风）经 HTTPS 完成 calling → incoming → active，`pc=connected`；STUN-only；屏幕共享需真实浏览器确认 |
| Android 真机安装/相机验证 | ❌ 环境受限 | adb 设备 `100.66.1.2:5555` offline，`adb connect` 失败；APK 已含相机插件与权限，需真机确认 |
| iOS 构建与签名 | ❌ 环境受限 | 当前为 Linux 无 Xcode/macOS；远程 Mac 方案需另一台 Mac 人工操作；工程已同步依赖与权限，待 Mac 构建 |
| APK 重建 | ✅ | 9.5 MB，新增 `CAMERA` 权限，含最新前端与 Service Worker |
| 测试数据清理 | ✅ | 清理脚本已补齐新表与爱情树重置，最终回到首次注册状态 |

## 2. HTTPS 入口（Cloudflare 命名隧道）

- 新建**专用隧道** `couplespace`（ID `b12500a6-ed5f-4087-b0ec-d66a37bc544a`），`couple.ppcat.online` 的 CNAME 指向该隧道（Cloudflare 代理）。现有 `paopaocat`、`ppcat.online`、`zspace-nas` 隧道未改动、未复用。
- `docker-compose.yml` 新增 `cloudflared` 服务（`cloudflare/cloudflared:latest`，`tunnel --no-autoupdate --config /etc/cloudflared/config.yml run`，`depends_on: caddy`，加入 `couple` 网络）：
  - 挂载 `deploy/cloudflared/config.yml`（ingress：`couple.ppcat.online → http://caddy:80`）与隧道凭证 `deploy/cloudflared/b12500a6-....json`。
  - 凭证 JSON **不提交 git**（`.gitignore` 已忽略 `deploy/cloudflared/*.json`，宿主权限 600）；`deploy/cloudflared/README.md` 记录重建步骤。
- 部署后 `couple-cloudflared` 健康，4 条隧道连接注册（`Registered tunnel connection`）；`deploy/cloudflared/config.yml` 为 644、`user: "0:0"` 运行。
- 验证：经 Cloudflare 边缘 `https://couple.ppcat.online/api/health` → 200，`/` → 200（标题「双人窝 · 一起看电影听音乐」）。
- **本地 DNS 现象**：DSH 容器内 `getent hosts couple.ppcat.online` 为空（本地 resolver 负缓存），而 Cloudflare DoH 已解析出 A `104.21.1.224` / `172.67.152.101` 与 AAAA。本轮浏览器与自动化测试通过 `--host-resolver-rules=MAP couple.ppcat.online 104.21.1.224` 指向 Cloudflare 边缘验证；手机/外网使用公共 DNS 可正常访问。局域网 `http://192.168.3.6:8088` 保留不变。
- 媒体流经由 Cloudflare 代理可能受带宽/服务条款影响：同步观影等大流量建议仍用局域网或 IPv6 直连；HTTPS 入口用于获得安全上下文能力（应用内相机、通话、系统通知、Service Worker）与远程访问。
- APK 前端仍默认指向局域网地址（构建时可用 `VITE_API_BASE=https://couple.ppcat.online` 覆盖）；Web 端通过 HTTPS 域名访问即自动同源调用 `wss://couple.ppcat.online/ws`。

## 3. 应用内相机与相册增强

### 3.1 应用内实时相机

- 新增 `web/src/CameraModal.jsx`：`getUserMedia` 取景（理想 1280×960）、前后摄像头切换、快门拍照（canvas → JPEG，质量 0.9，前置镜像后按所见即所得）、关闭时停止媒体轨、权限被拒/无摄像头/重试/关闭提示。
- `canUseLiveCamera()`：存在 `mediaDevices.getUserMedia` 且 `window.isSecureContext`。
- 集成方式（保留所有降级路径）：
  - **Memories 相册「📷 拍照」**：原生 App 优先 Capacitor Camera；Web 安全上下文 → 应用内相机；否则 `<input type="file" accept="image/*" capture="environment">`（手机浏览器调系统相机、桌面选文件）。
  - **聊天输入栏「📷」**：同上；应用内相机拍照后直接上传并作为图片消息发送。
- 相机照片进入既有发布流程（预览 + 一句话 → 分享到相册）。

### 3.2 相册增强

- **视频**：从相册选按钮接受 `image/*,video/*`；服务端上传上限从 30 MB 提升到 200 MB（multer 磁盘存储）；`POST /api/photos` 接收 `mediaType` 或按扩展名自动识别，写入 `photos.media_type`；相册网格用 `<video>`（静音首帧、metadata 预加载）、灯箱 `<video controls autoPlay>` 播放、时光轴显示视频缩略块。待发布预览同样区分图片/视频。拍照路径仍产出图片。
- **收藏**：`photos.favorite` 布尔列；`PATCH /api/photos/:id { favorite }`（任意一方可收藏/取消，广播 `couple:changed scope=photos`）；相册卡片右上角 ☆/★ 按钮（卡片改为可键盘操作的 div）、灯箱内收藏按钮、工具条「全部 / ★ 收藏」过滤；`GET /api/photos` 返回 `favorite` 与 `mediaType`。
- **幻灯片**：灯箱内「▶ 播放幻灯片 / ⏸ 停止幻灯片」，每 4 秒切换到下一张非视频照片，支持「上一张 / 下一张」，关闭灯箱自动停止。
- 空状态/提示文案随 HTTPS 能力更新（说明应用内取景、视频通话与系统通知需要 HTTPS 地址）。

## 4. Web Push 通知

- 依赖 `web-push@4.0.0`（根 `package.json`）；生成 VAPID 密钥写入 `.env`（不打印、不提交），Compose 的 app 环境变量增加 `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`（默认 `mailto:25894126@qq.com`）；`.env.example` 增加占位。
- `server/push.mjs`：
  - VAPID 初始化失败时降级禁用并打印；订阅保存（`push_subscriptions`，endpoint 冲突 upsert）、删除、按用户发送；发送失败遇 404/410 自动清理订阅；错误只记日志不崩溃。
  - 提醒调度 `initPushScheduler()`（启动 20 秒后一次 + 每 10 分钟）：① 纪念日/生日/周年（当天 9 点后一次；周年要求年数 ≥ 1）；② 时间胶囊解锁（到期后一次）；③ 每日一问（当天无人回答且 9 点后一次）；标记写 `settings` 的 `push_*` 键避免重复发送；全部通过 `notifyBoth` 发给两人。
- 触发点：聊天消息、新照片、新日记、愿望完成 → **对方离线时**推送；服务端用 `isUserOnline`（`online` 映射）判断，在线时由 WebSocket 实时更新。
- 接口：`GET /api/push/public-key`、`POST /api/push/subscribe`、`POST /api/push/unsubscribe`、`POST /api/push/test`（全部登录鉴权）。
- 前端：`web/public/sw.js`（`push` 展示通知：标题/正文/图标/tag，点击聚焦已有窗口或打开 `/`）；`web/src/push.js`（支持性/HTTPS 判断、注册 Service Worker、`Notification.requestPermission` 后再取公钥并订阅、取消订阅、测试发送）；`App.jsx` 顶栏 🔔/🔕 按钮（未订阅→开启并自动发测试通知；已订阅→关闭；HTTP 下提示需要 HTTPS；开启后 SW 已注册）。
- 验证：服务端公钥 87 字符且 `enabled=true`；假 endpoint 订阅/测试发送（`configured=true, failed=1` 符合假订阅预期）/取消；无头 Chrome 经 HTTPS 登录后 `secure=true`、`hasServiceWorker=true`、`hasPushManager=true`、`navigator.serviceWorker.getRegistration('/')` 存在。
- **未验证/限制**：真实浏览器系统通知投递需用户在 HTTPS 页面点 🔔 并允许通知；无头环境没有真实 FCM/APNs 投递通道。iOS Safari 需将站点「添加到主屏幕」后在 PWA 中允许通知（iOS 16.4+）。Android App 的 WebView 不支持 PushManager → 系统通知请使用 HTTPS 浏览器（可添加到主屏）。

## 5. 新增功能与接口

### 5.1 时间胶囊（给未来 / 给 TA 的惊喜信）

- 表 `time_capsules(id, author_id, title, content, photo_url, unlock_at, created_at)`。
- 接口：`GET /api/capsules`（作者始终可见自己的内容；对方在 `unlock_at` 前仅收到标题/倒计时/`locked:true`，`content`/`photoUrl` 为 null）；`POST /api/capsules`（标题 1-60、内容 1-2000、`unlock_at` 需晚于现在至少 1 分钟、可选照片必须是 `/uploads/...`）；`DELETE /api/capsules/:id`（仅作者）。
- 前端：回忆页新分段「💌 时间胶囊」——表单（标题、内容、解锁时间 `datetime-local`、可选照片上传）、卡片列表（封存/已解锁状态、倒计时、作者可见内容与提示、删除自己的）；解锁时后端提醒推送。
- 验证：作者可见内容、对方 `locked=true` 且 `content=null`、非作者删除 403、过去时间 400、广播。

### 5.2 每日一问

- 表 `daily_answers(id, question_date, question_index, user_id, answer, created_at)`，`UNIQUE(question_date, user_id)`；内置 30 道问题，按日期序号轮换（`DAILY_QUESTIONS` 在 `server/extras.mjs`）。
- 接口：`GET /api/daily-question`（今日题目 + 自己的回答 + 对方是否已答；**只有自己已答时才返回对方答案**）；`POST /api/daily-question`（1-300 字，可修改，广播 `couple:changed scope=daily`）；`GET /api/daily-questions/history?limit=1..60`（最近有回答的日期，双方答案、仅自己已答时显示对方答案）。
- 前端：游戏页新增「📝 每日一问」入口 → `DailyQuestion.jsx`（今日问题、回答/修改、对方回答或等待提示、往期列表）；先答者等对方，答案修改后对方刷新可见。
- 验证：未答时对方看不到内容（`partnerAnswer=null`）、修改后对方可见、空答案 400、历史接口、广播。

### 5.3 抽活动卡

- 表 `activity_draws(id, user_id, activity_id, pile, title, favorite, created_at)`；内置 24 张卡：宅家 12 张、出门 12 张（`ACTIVITIES`）。
- 接口：`GET /api/activities`（两堆卡池 + 最近 50 条历史 + 收藏）；`POST /api/activities/draw { pile }`（按用户该堆历史过滤未抽过的卡，抽完一轮后重新洗牌；记录抽卡人与标题；广播）；`PATCH /api/activities/:id { favorite }`（任意一方可收藏）；`DELETE /api/activities/:id`（仅抽卡人）。
- 前端：游戏页新增「🎴 抽活动卡」入口 → `ActivityCards.jsx`（两堆抽卡按钮、抽到卡片大字展示 + 提示 + 收藏/再抽一张、收藏区、历史区）。
- 验证：卡池 12+12、非法 pile 400、抽卡与广播、对方可收藏、非抽卡人删除 404、删除广播。

### 5.4 时光轴

- 前端回忆页新分段「🕰️ 时光轴」：并行拉取照片、日记、愿望、时间胶囊，构建事件流（照片/视频、日记、已完成愿望、已解锁胶囊），按本地日期分组倒序；照片缩略图可点开灯箱；胶囊事件只显示标题，不泄露内容；对未解锁胶囊不生成事件。
- 验证：E2E 中生成照片/视频后 2 条事件、缩略图存在；日记、愿望在 API 层已验证，时光轴依赖同源数据。

### 5.5 爱情树（共同养成）

- 表 `love_tree(id, growth, water_count, last_watered_by, last_watered_at, started_at)`（单行 id=1，启动时 upsert）与 `love_tree_waterings(id, user_id, watered_on, created_at, UNIQUE(watered_on,user_id))`。
- 阶段：种子(0) → 嫩芽(32) → 小树苗(96) → 小树(200) → 大树(400) → 开花结果(700)；每次浇水 +8；每人每天一次；返回 `growth/stage(min,nextAt,nextName)/waterCount/days/waterersToday/wateredByMeToday/step`。
- 接口：`GET /api/love-tree`、`POST /api/love-tree/water`（重复/并发冲突返回 400「今天已经浇过水了，明天再来吧」，唯一约束兜底，广播 `couple:changed scope=tree`）。
- 前端：回忆页新分段「🌳 爱情树」——树苗 emoji 与阶段、成长值进度、下一阶段差多少、总浇水次数、一起照顾天数、今日浇水者、浇水按钮（已浇禁用）。
- 验证：E2E 从 growth 0 起，双方各浇一次后成长值 16、按钮禁用、显示「小明、小红 浇过水」；API 重复浇水 400；清理脚本重置爱情树（曾发现未重置导致增长断言不严谨，见踩坑）。

### 5.6 语音 / 视频通话 + 屏幕共享

- 信令走现有 WebSocket（`server/ws.mjs`）：`call:invite`、`call:accept`、`call:reject`、`call:cancel`、`call:hangup`、`call:offer`、`call:answer`、`call:ice`、`call:screen`。服务端**只转发给房间里的另一方**（`sendToOthers`，不发给发起者及其它设备）；`call:invite` 时若在线人数 < 2 返回 `call:error PARTNER_OFFLINE`。
- 前端：`web/src/callBus.js`（App 收到 `call:*` 后转发的事件总线）+ `web/src/CallOverlay.jsx`（完整状态机：来电/呼叫/连接中/通话中）：
  - `RTCPeerConnection` 使用公共 STUN（`stun:stun.cloudflare.com:3478`、`stun:stun.l.google.com:19302`）；ICE 候选先缓存后回放；`ontrack` 绑定视频/音频；`connectionState=connected` 进入通话中。
  - 媒体：`getUserMedia({audio:true, video: {facingMode:"user",...}})`（视频失败自动退回音频）；静音、关闭/开启摄像头（track.enabled）；屏幕共享 `getDisplayMedia` + `replaceTrack` 替换视频发送轨 + `call:screen` 通知对方显示「对方正在共享屏幕」，停止共享恢复摄像头轨；`ended` 事件自动恢复。
  - 呼叫 45 秒超时自动取消；来电接听/拒绝；忙线自动拒绝；WS 断开自动结束；错误 Toast；HTTPS 未满足时提示使用 HTTPS 地址。
  - App 顶栏新增 📞 按钮 → 通话面板（语音/视频通话、对方在线状态）；`CallOverlay` 全局挂载，任何页签可来电。
- 验证：E2E 通过 HTTPS 域名，两个独立无头 Chrome（fake 摄像头/麦克风、自动授权）完成：小明视频呼叫 → 小红收到来电 → 接听 → 两端 `data-phase=active`、`data-pc=connected` → 截图 → 挂断两端关闭。E2E 未覆盖的点见未完成项。
- 限制：仅 STUN，无 TURN；对称 NAT/部分移动网络可能无法直连（自用局域网/IPv6 通常可连）；屏幕共享需真实浏览器选源；App WebView 通话权限待真机确认（已加 CAMERA 权限，原有 RECORD_AUDIO/INTERNET）。

### 5.7 服务端其他改动

- `server/schema.sql`：新增 `time_capsules`、`daily_answers`、`push_subscriptions`、`activity_draws`、`love_tree`、`love_tree_waterings`；`photos` 增加 `favorite`、`media_type`（`ALTER TABLE ... IF NOT EXISTS`）；`love_tree` 初始化行。
- `server/index.mjs`：注册 `registerExtraRoutes`；启动 `initPushScheduler()`；`/api/export` 增加 `capsules`、`dailyAnswers`、`activityDraws`、`loveTreeWaterings`；上传上限 200 MB。`server/ws.mjs`：离线推送、通话信令转发、`isUserOnline` 导出。`server/memories.mjs`：照片收藏/视频字段、离线推送（照片/日记/愿望完成）、`notifyOfflinePartner`。
- `scripts/reset-test-data.mjs`：truncate 列表加入全部新表；重置爱情树并删除 `settings` 的 `push_%` 标记；清理输出更新。
- 导出、备份、reset 均已覆盖新表。

## 6. 验证记录

### 6.1 UI 端到端（HTTPS 入口，两个独立无头 Chrome，fake 摄像头/麦克风）

脚本：`node scripts/verify-ui-extras.mjs`（默认 `https://couple.ppcat.online`，通过 `--host-resolver-rules` 将域名映射到 Cloudflare 边缘 IP）。干净数据下输出：

- 安全上下文：`secure=true, hasServiceWorker=true, hasPushManager=true, hasMediaDevices=true`。
- 应用内相机已打开（getUserMedia）→ 快门 → 预览 → 发布，相册 1 张。
- 视频上传并显示在相册；收藏过滤、灯箱与幻灯片可用。
- 时光轴 2 条事件，缩略图存在。
- 时间胶囊：小明可见内容、封存状态；小红看到 `locked=true, content=null`（标题「🔒 给明年的我们」）。
- 爱情树：按钮浇水后禁用、成长值 8；小红浇水后成长值 16、显示「小明、小红 浇过水」。
- 抽活动卡：「模仿对方的一天」，收藏成功。
- 每日一问：小明先答等待对方；小红提交后小明页面出现「我也很开心！」。
- 视频通话：calling → incoming → active，两端 `pc=connected`；挂断后浮层消失。

截图（`docs/screenshots/`）：`full-camera.png`（应用内相机）、`full-timeline.png`、`full-capsules.png`、`full-capsule-locked.png`、`full-tree.png`、`full-activity.png`、`full-daily.png`、`full-call-incoming.png`、`full-call.png`。

### 6.2 API + WebSocket（26 项全部通过）

脚本：`TEST_BASE=http://192.168.3.6:8088 node scripts/test-extras-api.mjs`：

- 时间胶囊：过去解锁时间 400；创建 + 广播；对方排除内容；非作者删除 403；删除 + 广播。
- 每日一问：今日题目；修改答案 + 广播；对方看到修改后的答案；空答案 400；历史（双方答案）；今日答案与 UI 数据一致。
- 抽活动卡：卡池 12+12；非法 pile 400；抽卡 + 广播；对方可收藏 + 广播；非抽卡人删除 404；删除 + 广播。
- 爱情树：growth=16、阶段=种子、浇水 2 次、今日两人浇水；重复浇水 400。
- 相册增强：同时存在图片与视频记录（mediaType）；收藏切换 + 广播。
- Web Push：公钥启用（87 字符）；假订阅保存；测试发送 `configured=true, sent=0, failed=1`；取消订阅。
- 导出包含 capsules / dailyAnswers / activityDraws / loveTreeWaterings。

### 6.3 构建、部署与重置

- 前端 `npm run build` 成功：`index-BvrdO3De.js`（gzip 103 KB）、`index-DNowuYXq.css`；`web/public/sw.js` 复制到 `server/public/sw.js`。
- Compose 增 `cloudflared`；部署健康检查全部容器（含 `couple-cloudflared` Healthy）；app 启动日志 `[push] Web Push 已启用`；新路由未登录均 401。
- 清理脚本修复后，重置测试数据（用户/会话/聊天/回忆/Phase 3 数据/上传文件，爱情树归零、`push_*` 标记清除）→ 重启 app → 重新注册小明/小红 → 重跑 UI 与 API 全部通过；爱情树从 0 开始验证。最终测试数据已再次清理（见第 9 节），应用回到首次注册状态。
- APK：`cap sync` 同步最新前端与 Service Worker；`assembleDebug` 成功（8 秒增量），`dist/双人窝-Android-debug.apk` 9.5 MB（9,906,829 字节），sha256 `71ee51a2d221f37aec1b5d1b8f398c8ba995c2f950465eeb911796a7618ea56e`；资产 `index-BvrdO3De.js` + `sw.js`；权限 `CAMERA`（新增）、`INTERNET`、`RECORD_AUDIO`；包名 `com.couplespace.app`、应用名「双人窝」、versionName 1.0。

## 7. 关键决策与踩坑

1. **HTTPS 用新命名隧道而不是复用现有隧道**：为不动现有 `paopaocat`（ppcat.online / assist / studio）与 `zspace-nas` 的路由，单独创建 `couplespace`；`cloudflared tunnel route dns couplespace couple.ppcat.online` 首次因默认 config 把 CNAME 指向了旧 `paopaocat` 隧道，改用 `--overwrite-dns <新隧道 UUID>` 纠正为指向 `b12500a6-...`。隧道凭证不入库，配置与说明入库。
2. **本地 DNS 负缓存**：隧道/记录刚创建时 DSH 容器内解析失败，Cloudflare DoH 已生效；验证改用 `--resolve` 与 Chrome `--host-resolver-rules`。公网/手机按公共 DNS 正常解析。不要把 Cloudflare 边缘 IP 写进代码或 hosts。
3. **web-push 4.0.0 是纯 ESM**：`import webpush from "web-push"` 会报 `does not provide an export named 'default'`，导致 app 启动崩溃（502）；改为命名导入 `{ setVapidDetails, sendNotification }` 后正常。后续要检查新增依赖的模块格式。
4. **清理脚本必须覆盖新表**：`truncate ... users ... cascade` 会级联清理引用 users 的表，但 `love_tree` 是独立单行表，不会被清理，导致「浇水后成长值」断言建立在旧 growth 上且不严谨；修复为显式 truncate 全部新表 + 重置爱情树行 + 删除 settings 的 `push_*` 标记，并重新在干净数据上验证。教训：每加表都同步 `reset-test-data.mjs`、导出与部署指南。
5. **安全上下文是能力开关**：`getUserMedia`、`getDisplayMedia`、Service Worker、Push、Notification 只在 HTTPS（或 localhost）可用。HTTP 入口保留原有体验（系统相机 input capture、无系统通知/通话）；通过 `https://couple.ppcat.online` 访问时启用应用内相机、视频通话与通知订阅。App WebView 中 Push API 不可用，系统通知走 HTTPS 浏览器。
6. **APK 权限**：AndroidManifest 原先只有 INTERNET、RECORD_AUDIO；已加 `CAMERA`（WebView 视频通话 getUserMedia 需要）。iOS `Info.plist` 上轮已有相机、照片库、麦克风、本地网络用途描述，本轮无需新增。原生 WebView 的媒体授权与通话仍需真机验证。
7. **无头测试参数**：Chrome 需要 `--use-fake-ui-for-media-stream`、`--use-fake-device-for-media-stream` 才能在没有真实摄像头的情况下测试应用内相机与视频通话；HTTPS 域名用 `--host-resolver-rules` 绕过本地 DNS；测试使用两个独立浏览器进程。相机/通话截图是假设备的测试画面（绿色/彩条），仅用于验证链路。
8. **屏幕共享未在无头环境执行**：`getDisplayMedia` 需要用户选择共享源，headless 下不可用；代码路径（按钮出现、replaceTrack、call:screen 提示、停止恢复）已实现，需真实浏览器确认。
9. **STUN-only**：为免部署 TURN 服务器与额外带宽，通话仅使用公共 STUN；局域网、IPv6 直连通常可通，复杂 NAT 下可能失败。若后续需要稳定外网通话，可加自建 TURN（coturn）并在 `CallOverlay.jsx` 的 `iceServers` 中配置。
10. **相册视频上传上限**：multer `fileSize` 从 30 MB 提升到 200 MB（磁盘存储，不占内存）；相册仍沿用 `/api/upload`，聊天图片上传逻辑不变。

## 8. 未完成项 / 环境限制（需人工或真机）

1. **Android 真机验证**：`adb devices` 中只有 offline 的模拟器与 `100.66.1.2:5555 offline`；`adb connect 100.66.1.2:5555` 失败（NodeBabyLink 的端口每次变化，`100.66.1.2:*` 的 adb 连接在历史文档中也注明不可用）。无法安装并操作真机。APK 已含相机插件、CAMERA/RECORD_AUDIO/INTERNET 权限；需真机确认：系统相机/相册权限弹窗、返回图片、应用内视频通话权限与画面、原生端体验。
2. **iOS 构建与签名**：当前 Linux 环境没有 macOS/Xcode；`windows-remote-mac-rustdesk.md` 是远程 Mac 的 RustDesk 使用手册，需要一台 Mac 并人工控制，无法在本环境自动完成。iOS 工程已同步 `CapacitorCamera` 依赖与最新前端资产、相机/照片库/麦克风/本地网络用途描述；在 Mac 上 `cd web/ios/App && npx cap sync ios` 后打开 Xcode 配置 Team/Bundle ID 即可构建。
3. **真实系统通知投递**：服务端订阅/发送与提醒调度已验证，前端订阅与 SW 已就绪；需在 HTTPS 浏览器（手机 Chrome/Safari 等）点顶栏 🔔 允许通知后确认系统通知栏收到「测试通知」及后续提醒。iPhone 需先在 Safari「添加到主屏幕」后在 PWA 内允许通知（iOS 16.4+）。
4. **屏幕共享真实设备验证**：代码已实现；需在桌面浏览器通话中点「共享屏幕」确认能选窗口/屏幕、对方看到画面及「对方正在共享屏幕」提示、停止后恢复摄像头。
5. **App 内系统通知**：Android WebView 不支持 Web Push；如需 App 推送，需要接入 FCM（需 Google 服务与项目凭据）与原生插件；本轮未做。
6. **TURN 服务器**：未部署；复杂网络下的通话成功率可能受限。
7. **Cloudflare 隧道媒体带宽**：同步观影/听歌走 HTTPS 域名可能受代理带宽影响，大流量仍建议局域网/IPv6 直连；可在实际使用中观察。
8. **原生相机真机与 APK 的 HTTPS 能力**：APK 当前默认局域网地址；若要在外网用 App 内的应用内相机/通话/系统通知，需要用 `VITE_API_BASE=https://couple.ppcat.online` 重新构建（系统通知在 WebView 中仍不可用）。这一点已写入部署与构建说明。

## 9. 最终状态与使用入口

- 常用入口：
  - HTTPS：`https://couple.ppcat.online`（安全上下文：应用内相机、视频呼叫/屏幕共享、系统通知订阅；经 Cloudflare 隧道）。
  - 局域网：`http://192.168.3.6:8088`（原有功能与降级的系统相机拍照；适合大流量观影）。
  - 公网 IPv6：`http://[240e:326:4e0f:ae00:2697:edff:fe40:26ec]:8088`（大流量直连，保持原样）。
- 新功能位置：**回忆** 页 7 个分段（相册 / 纪念日 / 一起做的事 / 日记 / 时光轴 / 时间胶囊 / 爱情树）；**游戏** 页新增「抽活动卡」「每日一问」；顶栏 📞（语音/视频通话、屏幕共享）与 🔔（系统通知）；相册「全部/★ 收藏」、视频、灯箱幻灯片；聊天「📷」在 HTTPS 下用应用内相机。
- 测试数据清理：最终已清理（用户/会话/聊天/弹幕/回忆/Phase 3 数据/上传文件，爱情树归零、push 标记清除），保留媒体库与已入库下载记录；首次打开为注册页，邀请码仍为 `.env` 中的 `INVITE_CODE`（未改动 `.env` 邀请码）。
- 本轮改动全部提交到本地 git（提交信息见仓库 `git log`）；新文档本身即本周期汇总（一个周期一份）。

## 10. 文件索引

- 后端：`server/push.mjs`（新）、`server/extras.mjs`（新）、`server/ws.mjs`、`server/index.mjs`、`server/schema.sql`、`server/memories.mjs`
- 前端：`web/src/CameraModal.jsx`（新）、`web/src/CallOverlay.jsx`（新）、`web/src/callBus.js`（新）、`web/src/push.js`（新）、`web/public/sw.js`（新）、`web/src/components/ActivityCards.jsx`（新）、`web/src/components/DailyQuestion.jsx`（新）、`web/src/components/Memories.jsx`、`web/src/components/Chat.jsx`、`web/src/components/Games.jsx`、`web/src/App.jsx`、`web/src/styles.css`
- 部署：`docker-compose.yml`（cloudflared 服务、VAPID env、上传限制不变）、`deploy/cloudflared/config.yml`、`deploy/cloudflared/README.md`（凭证不入库）
- 脚本：`scripts/verify-ui-extras.mjs`（新）、`scripts/test-extras-api.mjs`（新）、`scripts/reset-test-data.mjs`
- 产物：`dist/双人窝-Android-debug.apk`（9.5 MB，sha256 `71ee51a2d221f37aec1b5d1b8f398c8ba995c2f950465eeb911796a7618ea56e`）
- 截图：`docs/screenshots/full-camera.png`、`full-timeline.png`、`full-capsules.png`、`full-capsule-locked.png`、`full-tree.png`、`full-activity.png`、`full-daily.png`、`full-call-incoming.png`、`full-call.png`
- 文档：本文件；[社区同类项目调研](</root/办公/couple-space/docs/社区同类项目调研.md>)（附录补充本轮落地）、[开发周期 003](</root/办公/couple-space/docs/开发周期-003-拍照分享与回忆功能.md>)、`README.md`、`docs/架构设计.md`、`docs/极空间部署指南.md`、`docs/Android与iOS构建说明.md`
