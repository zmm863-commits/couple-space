# 双人小窝（couple-space）

> 曾用名：双人窝（2026-12-18 起 App 名称统一为「双人小窝」，项目代号 couple-space 不变）。

[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-c0392b.svg)](LICENSE)

> **开源仓库**：<https://github.com/zmm863-commits/couple-space> ｜ **最新发布 v1.1.0**：<https://github.com/zmm863-commits/couple-space/releases/latest>（完整 Android APK、`LICENSE`、`SHA256SUMS.txt` 与更新说明在 Release 附件里）

> **最新发布 v1.1.0（周期 019 · 流畅度专项，Web 已上线 + 完整 APK + Release）**：一起看同步在模拟异地 150 ms 单向 WS 延迟下稳态偏差 **149 ms → 84 ms**；聊天乐观发送 **341 ms → 4 ms**；首屏 JS **474.7 KB → 320.9 KB**（tab/回忆子模块按需加载 + 登录后空闲预取）；新增缓冲感知追帧、首载就绪等待、卡顿/中断自愈、流代理客户端断开中止上游。完整 APK 8,570,484 B（sha256 `b4809342…e37b5`，versionName 1.1.0 / versionCode 3）已随 Release 发布；详见 [开发周期 019](</root/办公/couple-space/docs/开发周期-019-流畅度优化.md>)。

只服务一对情侣的私有「双人空间」：两个人可以一起看电影、听音乐、聊天、玩游戏；服务端跑在极空间 NAS 的容器里，支持 BT / 磁力自动下载电影和音乐，客户端覆盖 Web、Android 和 iOS。

> 当前状态：**v1.1.0 已发布（周期 019 · 流畅度专项：一起看同步在模拟异地 150 ms 单向延迟下稳态偏差 149 ms→84 ms，聊天可见延迟 341 ms→4 ms，首屏 JS 474.7 KB→320.9 KB；新增缓冲感知追帧/卡顿自愈/流代理中止；完整 APK 8,570,484 B，sha256 `b4809342…e37b5`，versionName 1.1.0 / versionCode 3；Release 附件 APK/LICENSE/SHA256SUMS.txt）** + **开源发布 v1.0.0（周期 018：公开 GitHub 仓库 + Release（源码 / 完整 APK / LICENSE / 校验文件 / 更新说明）；登录页页脚加入 AGPL-3.0-only「源代码」与「许可证」链接；原生 APK 登录页新增「服务器地址」（可填自部署地址，默认作者实例，构建可用 `VITE_API_BASE` 覆盖）；脱敏仓库中的数据库口令兜底与测试邀请码；完整 APK 重建（8,561,511 B，sha `9bb96963…090f2d3`，versionName 1.1.0 / versionCode 3）并完成原生壳登录页校验）** + **全量测试与修复（周期 017：新增全按钮遍历 33 屏/221 次点击 + 5 个 API/集成测试、15 个 Web UI 验收（含遍历）、真机验收两轮回归；修复重复磁力返回 Conflict、晚加入播放不同步、本地测试时区；完整 APK 重建（9,907,116 B，sha `82cf9092…eafa02`）并真机复测通过；「所有情侣直接使用」的公开发布方案待确认）** + **小窝周报已上线（周期 016：把最近 7 天的点点滴滴自动排成 A4 报纸《小窝周报》，可改头条/主编寄语、点头图换头图，「打印 / 存为 PDF」只输出报纸、A4 单页；完整 APK（9,907,116 B，sha `b1f0ddb6…eac2370`）并真机实测通过）** + **视频同款 1.0 已上线（周期 015：3 个视频模板 / 合成配乐+本地音乐 / 8 秒 720×1280 本机生成 / 发布到相册；完整 APK（9,907,116 B，sha `d95563fb…77e227a`）并真机实测通过）** + **甜窝同款 2.0 已上线（周期 014：12 套模板 / 6 档滤镜 / 自由贴纸添加·拖动·移除 / 「已拍 N 次」/ 作品小窗喜欢+留言 / Web Share；Web + 完整 APK（9,907,116 B，sha `5c885e94…d54ccf2d`）并真机实测通过）** + **「双人小窝」完整 APK 真机验收通过（周期 013，2026-12-19：`dist/双人小窝-Android-debug.apk` 9,907,116 字节；新名 + 同款工坊 + 哄哄急救站 + 观影缓冲协同 + 全部新功能 + AGPL `LICENSE` 内嵌；真机 XT2551-3 实测通过；修复原生 App 登录页无用二维码）** + **App 更名「双人小窝」（周期 012，Web/推送/工程配置已统一）** + **哄哄急救站 · 台阶卡（周期 011，Web/APK 均已上线）** + **Phase 1 MVP + Phase 2 拍照分享与回忆 + Phase 3 全功能 + 手机客户端视觉升级 + 社区手账风主题 + 观影不卡顿与一键简单部署 + **甜窝同款（剪同款模板工坊，女孩主线 1.0）**已上线**（2026-12-18）。本周期新增：回忆页「🎨 同款」——8 套女孩向模板（双向奔赴/蝴蝶结拍立得/甜妹大头贴/恋爱胶卷/情头配对/心动壁纸/纪念日信笺/九宫格）、Canvas 实时合成 1080–1920 高清图，可保存或一键发到我们的相册（TA 立刻能看到）；模板广场 + 作品墙。本周期新增：**观影不卡顿**——双端缓冲协同（任一方卡住时房主自动暂停并按「等 TA 缓冲」提示，双方就绪后自动继续）、缓冲感知追帧（减少 seek 重载）、片源代码率显示与 >8 Mbps 提醒；**一键简单部署**（新主机）——`./scripts/simple-deploy.sh` + `Dockerfile` + `docker-compose.simple.yml`，随机密码/邀请码、只暴露一个端口，不需要手配 `.env`/Jellyfin/qB/隧道。新能力：HTTPS 入口（`https://couple.ppcat.online`）、应用内实时相机、Web Push 系统通知、1v1 语音/视频通话与屏幕共享、抽活动卡、时间胶囊、时光轴、每日一问、相册视频/收藏/幻灯片、爱情树；**手机客户端**：悬浮玻璃 Dock、SVG 线性图标、毛玻璃卡片、全屏相机/通话/灯箱、全新 PWA 图标；**社区手账风**：默认「奶油蜜桃」亮色主题（奶油底/粉橙/衬线标题）、拍立得相册、回忆封面 hero + 双人头像、今日情话、漂浮花瓣粒子，可一键切回「夜幕极光」深色。Android APK 已重建（约 9.5 MB）；iOS 工程已同步。局域网入口仍为 `http://192.168.3.6:8088`。

## 功能

- **一起看 / 一起听**：房主选片/选歌并控制播放、暂停、进度；跟随端自动同步（缓冲中不硬跳；>3.5s 且就绪才对齐，150ms–3.5s 用 ±12%~18% 微变速追帧），断线重连恢复；电影支持实时弹幕（按视频时间轴绑定、历史回放、多颜色、限流）；媒体列表显示码率，>8 Mbps 提示外网易卡。
- **观影不卡顿**：双端 `player:buffer` 缓冲协同——任一方 waiting/stalled 时房主自动暂停（350ms 防抖）、双方页面显示「等 TA 缓冲一下… / 缓冲中… 准备好会自动继续」，全员就绪 700ms 后自动继续；心跳 1.5s/6s 超时防幽灵等待，手动播放/暂停/拖动优先。大流量建议走局域网/直连入口（简单部署即 HTTP 直连），少走 Cloudflare 隧道；高码率（>8 Mbps）片源外网尽量换 1080p ≤8 Mbps 的 H.264/AAC MP4。Jellyfin HLS/转码自适应列为下一步（未启用）。
- **聊天**：文字、图片、语音消息；实时广播、历史记录、未读提示；支持拍照后直接发送。
- **拍照分享与回忆**：共享相册（拍照/从相册选、写一句话、实时同步、灯箱大图、保存原图、删除自己的照片）；在一起天数与纪念日倒计时（生日/自定义纪念日）；「一起做的事」愿望清单（完成打勾并记录完成人）；情侣日记/心情（emoji + 文字，双方可见）。
- **相册增强**：视频上传/播放（从相册选，最大 200 MB）；收藏（★ / 收藏过滤）与灯箱内幻灯片播放、上一张/下一张；HTTPS 下「拍照」使用应用内实时相机（前后摄像头切换、镜像自拍）。
- **通话与屏幕共享**：顶栏 📞 发起 1v1 语音/视频通话（WebRTC 点对点）、接听/拒绝/取消/挂断、静音、关闭摄像头、共享屏幕；来电浮层在任何页签都会出现；视频通话中可切换「省流模式」（降低码率与分辨率，适合移动网络，可随时切回高清）；需要 HTTPS。
- **系统通知**：顶栏 🔔 开启 Web Push（HTTPS 浏览器）：对方离线时的新聊天/照片/日记/愿望完成推送；纪念日/生日/周年、时间胶囊解锁、每日一问的定时提醒；点击通知回到应用。
- **🧸 哄哄急救站（台阶卡，周期 011）**：她生气了 → 聊天页横幅进入「哄哄急救站」→ 选原因（7 种）/语气（认真诚恳·软萌撒娇·直男少字）→ 自动生成三段式认错信（可手改，切选项不覆盖已改内容）+ 8 种补偿券（奶茶/超长抱抱/大餐/陪看/家务/心愿/逛街/认真检讨，或自定义）→ 实时预览「台阶卡」（信纸+胶带+章+补偿券票根）→ 递给她；她在在线时自动亮卡（离线则下次打开自动亮出+离线推送），可「收下这张补偿券」、回一句话，并选「😤 哼，再哄哄我 / 😌 勉强原谅你 / 💗 好啦，不气了」，还能随时改主意；他即时收到反馈 toast；全部进「台阶记录」持久化（新表 `soothe_cards` + 3 个接口 + WS `soothe:new/update`；无新依赖/环境变量）。原则：不逼她马上原谅、不自动轰炸、不油腻。
- **🎬 视频同款 1.0（周期 015）**：回忆页 →「🎨 同款」→ 切「🎬 视频同款」：3 个视频模板——💓 心动卡点（5 图 · 8s 鼓点卡点/弹跳贴纸/白闪）、🎞️ 恋爱电影（4 图 · 8s 黑边慢推镜/字幕/八音盒）、🎂 生日快乐（3 图 · 8s 彩带泡泡/生日祝福）；选照片、改标题/字幕；**配乐**：3 首项目内 WebAudio 自写合成曲（无版权）+ 可选本地音乐；「▶ 预览 8 秒」边看边听；「🎬 生成视频」在本机用 Canvas 动画 + MediaRecorder 录出 **720×1280 · 8 秒 · 约 2 MB** 视频（WebM，支持时 MP4），带封面帧；可 **保存视频** 或 **发到我们的相册**（相册/作品墙/作品小窗支持视频播放，可喜欢/留言）。无需服务端转码、无新依赖/接口。
- **📰 小窝周报（周期 016）**：回忆页 →「📰 周报」→ 自动把最近 7 天的点点滴滴排成 A4 报纸《小窝周报》（第 N 期 · 在一起第 N 天 · 日期 · 区间；中英报头 + 双线 + 栏线 + 纸纹）：**头版** 可改大标题 + 自动导语（照片/视频/同款作品/聊天/日记/一起做的事/台阶卡数量成句）+ 关键词标签 + **本期头图**（默认本周最新照片，可从本周照片/同款作品里点选换图）；**本周瞬间** 拍立得照片墙（最多 4 张）+ 本周宜忌；**一起做的事**（本周完成 ✓）+ **还想和你做的事**（未完成愿望）+ **下周预告**（7 天内纪念日，含「就是今天」）；**本周甜话**（自动选：本周日记 → 台阶卡 → 聊天 → 编辑部私藏情话，标注出处）+ **数字里的一周**（6 格：照片/视频/聊天/日记/一起做的事/台阶卡）+ 本期题注；**本周小事记**（本周日记摘录，最多 3 条）；**主编寄语**（可改）+ 编辑部落款。顶部「🖨️ 打印 / 存为 PDF」：周报用 portal 渲染到 body，打印时隐藏整个 App（只输出报纸），A4 纵向单页、页脚贴底、纸色/纸纹可打印；「放大查看 / 适合屏幕」切换，手机默认缩放整张预览。样例 PDF：[docs/周报样例-2026-12-19.pdf](</root/办公/couple-space/docs/周报样例-2026-12-19.pdf>)（1 页 A4）。
- **甜窝同款 2.0 · 模板工坊（女孩主线 1.0→2.0，周期 010/014）**：回忆页 →「🎨 同款」。**12 套模板**：💗双向奔赴、🎀蝴蝶结拍立得、🧸甜妹大头贴、🎞️恋爱胶卷、👩‍❤️‍👨情头配对、🖼️心动壁纸（1080×1920）、💌纪念日信笺、🍓九宫格甜妹、🧳旅行小记、👗今日 OOTD、🎂生日小卡、📒手账便签；5 套配色 + 8 枚贴纸；**6 档照片滤镜**（原图/奶油/胶片/粉黛/冷白/黑白，只作用照片）；**自由贴纸**（把选中的 emoji 贴到画面上，最多 8 枚，可在预览上拖动、可移除）；标题/情话可改、照片从相册选或上传新图；实时预览、保存 PNG、**发到我们的相册**；模板卡 **「已拍 N 次」**（两人累计）；发布后进「我们的同款作品」墙，作品卡角标 `❤/💬`，点开**作品小窗**可「喜欢」和「留言」；支持 Web Share 分享图片。纯前端 Canvas 自绘模板（系统字体+emoji）+ 3 张新表/7 个接口（喜欢、留言、模板使用次数），无第三方素材/字体/新依赖。
- **外观与主题（社区手账风）**：默认「奶油蜜桃」亮色主题（奶油纸底 + 玫瑰粉/蜜桃橙/薰衣草、白玻璃卡 + 暖边暖影、衬线大标题）；回忆页最近照片做封面 hero + 双人头像 + 大天数 + 今日情话（本地 15 句按日轮换）；相册默认**拍立得**（白框 + 米色胶带 + 轻微旋转 + 衬线图注），可一键切网格（记住选择）；8 片漂浮爱心/花瓣粒子（降动效关闭）；纪念日当天彩带；顶栏 🌙/☀️ 一键切换「夜幕极光」深色（`couple_theme` 记住）；全屏通话/相机/灯箱保持深色沉浸。
- **更多玩法**：抽活动卡（宅家/出门两堆共 24 张，抽卡不重复、收藏、历史）；每日一问（30 题库按日轮换，先答后见对方答案、历史记录）；时间胶囊（给未来/给 TA 的惊喜信，解锁前对方看不到内容，到期提醒）；时光轴（照片/视频、日记、完成的愿望、已解锁胶囊按日聚合）；爱情树（双方每日浇水成长）。入口在「回忆」页与「游戏」页。
- **扫码打开**：登录/注册页底部有二维码；注册模式填入邀请码后二维码自动带上 `?invite=`，对方扫码打开后邀请码自动预填。
- **AI 助手 / 命令行**：`node scripts/couple-cli.mjs status|links|export|reset|help`（Key: Value 输出，`npm run couple -- status`）；项目根 `SKILL.md` 是给 AI 编程助手/DSH 使用的 Agent Skill（部署、备份、排障、交接）。
- **游戏**：五子棋（15×15 服务端权威状态机）、默契问答（8 题、双方提交后揭晓计分）。
- **媒体库**：Jellyfin 承载电影与音乐；应用内浏览、海报、流媒体代理（支持 Range 拖动）。
- **下载与自动入库**：支持磁力链接、`.torrent` 文件、RSS 自动下载规则；qBittorrent 下载完成后自动硬链接入库到媒体库并触发 Jellyfin 扫描。
- **移动端**：Web/PWA（双主题：默认奶油蜜桃手账风 / 夜幕极光，悬浮玻璃 Dock、SVG 线性图标、毛玻璃卡片、全屏通话/相机/灯箱、拍立得相册、PNG 主屏图标 + standalone 安全区适配）；Capacitor Android APK；Capacitor iOS 工程。
- **自托管**：Caddy 唯一入口、PostgreSQL、每日自动备份、Jellyfin、qBittorrent 全部跑在极空间容器里。

## 一键部署（新主机，3 步）

```bash
# 1) 把这个仓库放到一台装了 Docker + Compose v2 的机器（NAS / 小主机 / 云主机；全新目录）
# 2) 一条命令：生成随机密码/邀请码 → 构建 app 镜像 → 启动 postgres/jellyfin/qbittorrent/app/db-backup → 等健康检查
./scripts/simple-deploy.sh
# 3) 打开它打印的 http://<IP>:8088，用打印的邀请码注册两位成员；电影放 ./media/movies（应用内刷新媒体库）
```

- 只暴露一个应用端口（默认 8088）和 qB 管理端口（默认 8081）；Jellyfin 自动向导/建库/API key 不用手工配；无 Caddy/Cloudflare 隧道（局域网直连=看片不卡；HTTPS/相机/通话/系统通知为可选进阶，见部署指南）。
- qBittorrent 首次需要进 `http://<IP>:8081` 用日志里的临时密码登录并改成脚本打印的 `QB_PASSWORD`（下载页加磁力前一次即可）；系统通知 VAPID 留空不影响使用。
- 脚本防呆：不覆盖已有生产 `.env`/`data`（检测到会要求换新目录）；支持 `--port N`、`--dry-run`、`--stop`。极空间上的现有部署仍用根目录 `docker-compose.yml`（未改动）。
- 说明：一键部署已做语法/干跑/防呆验证，本机无 Docker 未实际起栈；首次在目标机器上的耗时与细节见部署指南。

## 下载与安装（Release）

- **Android 完整 APK**：从 [最新 Release](https://github.com/zmm863-commits/couple-space/releases/latest) 下载 `couple-space-v1.1.0-android.apk`（Debug 签名，约 8.6 MB；内嵌 `LICENSE` 与 AGPL 源代码链接，versionName 1.0.0 / versionCode 2）。首次打开在登录页「**服务器地址**」填写你自己的实例地址（默认是作者实例 `https://couple.ppcat.online`，仅用于演示）；然后用你的实例邀请码注册/登录。应用内相机、视频通话等需要 HTTPS 地址；局域网 HTTP 地址可正常使用大部分功能。
- **Web / PWA（推荐自部署使用）**：部署好你自己的实例后，用手机/电脑浏览器打开 `http(s)://你的地址`，可「添加到主屏幕」，不需要 APK。
- **自己部署一套（每对情侣独立数据）**：见下面「一键部署」；源码即本仓库（AGPL-3.0-only），更新说明见 [Release](https://github.com/zmm863-commits/couple-space/releases)。
- 构建变量（可选）：`VITE_SOURCE_URL` 覆盖登录页「源代码」链接（自部署/再分发时请指向你的对应源码地址）；`VITE_API_BASE` 覆盖 APK 默认服务器地址。
- 校验：`SHA256SUMS.txt` 在 Release 附件里；APK sha256：`b4809342754f5d6108ddb0af530d078f3fab4531e68dc2f7e12e655ee21e37b5`。

## 访问与首次使用（作者自托管实例）

> 下面以作者自托管实例为例（仅一对情侣）；你自己部署后请换成 `scripts/simple-deploy.sh` 打印的地址与邀请码。

- HTTPS 入口（推荐；应用内相机、视频通话、系统通知需要 HTTPS）：`https://couple.ppcat.online`（Cloudflare 命名隧道 `couplespace`，`cloudflared` 服务常驻，配置与说明见 `deploy/cloudflared/`，隧道凭证不入库）
- 内网入口：`http://192.168.3.6:8088`（原有功能；大流量观影推荐）
- 公网 IPv6 入口（动态地址）：`http://[<NAS公网IPv6地址>]:8088`
- 邀请码：部署文件 `.env` 的 `INVITE_CODE`（当前 `<见 .env 的 INVITE_CODE>`）
- 本地网络若暂时解析不了 `couple.ppcat.online`（本地 DNS 负缓存），用手机/外网访问或等待缓存过期；公网 DNS 记录正常。
- 首次打开为注册页：两人用同一个邀请码分别注册（满两位成员后关闭注册）。
- 邀请码、Jellyfin 管理员密码、qBittorrent 密码都在部署目录的 `.env` 中（不要提交到版本库）。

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

![应用内相机（HTTPS 下的实时取景）](</root/办公/couple-space/docs/screenshots/full-camera.png>)

![视频通话与屏幕共享](</root/办公/couple-space/docs/screenshots/full-call.png>)

![爱情树](</root/办公/couple-space/docs/screenshots/full-tree.png>)

![每日一问](</root/办公/couple-space/docs/screenshots/full-daily.png>)

![默契问答](</root/办公/couple-space/docs/screenshots/full-quiz.png>)

![下载与 RSS](</root/办公/couple-space/docs/screenshots/full-downloads.png>)

### 手机客户端

默认「奶油蜜桃」主题（顶栏 🌙 可切回夜幕极光）；截图为 390×844 手机视口的实际渲染。

![手机端：登录（奶油蜜桃主题）](</root/办公/couple-space/docs/screenshots/theme-sweet-login.png>)

![奶油蜜桃 · 回忆：封面 hero + 双人头像 + 今日情话](</root/办公/couple-space/docs/screenshots/theme-sweet-memories.png>)

![拍立得相册（默认视图，可一键切网格）](</root/办公/couple-space/docs/screenshots/theme-sweet-polaroid.png>)

![手机端：登录](</root/办公/couple-space/docs/screenshots/mobile-login.png>)

![手机端：播放器（一起看 / 一起听）](</root/办公/couple-space/docs/screenshots/mobile-cinema.png>)

![手机端：聊天](</root/办公/couple-space/docs/screenshots/mobile-chat.png>)

![手机端：游戏与更多玩法](</root/办公/couple-space/docs/screenshots/mobile-games.png>)

![手机端：相册](</root/办公/couple-space/docs/screenshots/mobile-memories-photos.png>)

![手机端：应用内相机（全屏取景）](</root/办公/couple-space/docs/screenshots/mobile-camera.png>)

![手机端：视频通话（全屏）](</root/办公/couple-space/docs/screenshots/mobile-call.png>)

![桌面端 · 奶油蜜桃回忆页（1440×900）](</root/办公/couple-space/docs/screenshots/theme-sweet-desktop-memories.png>)

### 真机实测（Android · 双人小窝 APK，XT2551-3 / 192.168.3.7:36969）

![真机 · 视频同款生成结果（720×1280 / 约 1.95 MB WEBM，带封面帧）](</root/办公/couple-space/docs/screenshots/device-video.png>)

![真机 · 同款 2.0（胶片滤镜 + 自由贴纸，竖屏）](</root/办公/couple-space/docs/screenshots/device-studio.png>)

![真机 · 作品小窗（已喜欢 + 留言）](</root/办公/couple-space/docs/screenshots/device-work.png>)

![真机 · 登录页（双人小窝，无 localhost 二维码）](</root/办公/couple-space/docs/screenshots/device-login.png>)

![真机 · 首页顶栏「双人小窝」+ 已连接](</root/办公/couple-space/docs/screenshots/device-home.png>)

![真机 · 同款工坊「双向奔赴」Canvas 实测（1080×1440，~0.2s 渲染）](</root/办公/couple-space/docs/screenshots/device-studio.png>)

![真机 · 哄哄急救站写台阶卡](</root/办公/couple-space/docs/screenshots/device-soothe.png>)

### App 名称：双人小窝

![登录页 · 双人小窝](</root/办公/couple-space/docs/screenshots/brand-login.png>)

![手机端 · 双人小窝（更名后的顶栏）](</root/办公/couple-space/docs/screenshots/brand-app.png>)

![桌面端 · 双人小窝](</root/办公/couple-space/docs/screenshots/brand-desktop.png>)

### 哄哄急救站 · 台阶卡（她生气了怎么哄）

![聊天页入口 · 她生气了？先别讲道理](</root/办公/couple-space/docs/screenshots/soothe-banner.png>)

![写台阶卡 · 认错信 + 补偿券 + 实时预览](</root/办公/couple-space/docs/screenshots/soothe-compose.png>)

![她收到的台阶卡（收券/回一句/三档回应）](</root/办公/couple-space/docs/screenshots/soothe-reveal.png>)

![她的回应：勉强原谅你 + 已收下券](</root/办公/couple-space/docs/screenshots/soothe-reacted.png>)

![桌面 · 哄哄急救站写卡与预览](</root/办公/couple-space/docs/screenshots/soothe-desktop.png>)

### 视频同款 1.0（周期 015）

![视频同款 · 模板广场（心动卡点 / 恋爱电影 / 生日快乐）](</root/办公/couple-space/docs/screenshots/video-mall.png>)

![视频同款 · 心动卡点编辑器（静态首帧 / 预览 / 生成）](</root/办公/couple-space/docs/screenshots/video-editor.png>)

![视频同款 · 生成结果（8 秒 · 1.94 MB · WEBM，封面帧可见）](</root/办公/couple-space/docs/screenshots/video-done.png>)

![作品小窗 · 视频作品可播放](</root/办公/couple-space/docs/screenshots/video-work.png>)

### 小窝周报（周期 016）

![小窝周报 · 打印版 A4 单页（头版 + 三栏 + 本周小事记 + 主编寄语，栏线与页脚贴底）](</root/办公/couple-space/docs/screenshots/weekly-print.png>)

![小窝周报 · 手机预览（可改头条/寄语、点头图换图，默认缩放整张 A4）](</root/办公/couple-space/docs/screenshots/weekly-mobile.png>)

![小窝周报 · 桌面预览（794px 报纸居中）](</root/办公/couple-space/docs/screenshots/weekly-desktop.png>)

![真机 · 小窝周报（XT2551-3 Android WebView）](</root/办公/couple-space/docs/screenshots/device-weekly.png>)

样例 PDF：[docs/周报样例-2026-12-19.pdf](</root/办公/couple-space/docs/周报样例-2026-12-19.pdf>)（由无头 Chrome 以真实打印样式导出，A4 纵向 1 页，约 0.67 MB；周期 017 复跑重导出后 674,293 B）

### 甜窝同款 2.0 新玩法（周期 014）

![滤镜 + 自由贴纸（双向奔赴，胶片调色）](</root/办公/couple-space/docs/screenshots/studio2-filter-extra.png>)

![作品小窗 · 已喜欢 + 留言](</root/办公/couple-space/docs/screenshots/studio2-work.png>)

![新模板 · 旅行小记](</root/办公/couple-space/docs/screenshots/studio2-travel.png>)

![新模板 · 今日 OOTD](</root/办公/couple-space/docs/screenshots/studio2-ootd.png>)

### 甜窝同款 · 剪同款模板工坊（女孩主线 1.0）

![甜窝同款 · 模板广场（手机）](</root/办公/couple-space/docs/screenshots/studio-square.png>)

![拍同款编辑器 · 双向奔赴（实时预览）](</root/办公/couple-space/docs/screenshots/studio-editor.png>)

![心动壁纸 · 生成预览](</root/办公/couple-space/docs/screenshots/studio-wallpaper.png>)

![甜妹大头贴 · 生成预览](</root/办公/couple-space/docs/screenshots/studio-purikura.png>)

## 技术栈

| 层 | 实现 |
| --- | --- |
| 前端 | React 19 + Vite 7 + 原生 CSS（双主题：奶油蜜桃手账亮色 / 夜幕极光深色；移动端悬浮 Dock / 毛玻璃 / 极光背景 / 全屏浮层 / 拍立得相册 / 衬线标题 / 漂浮粒子；PWA PNG 图标 / manifest / Service Worker Web Push）；Capacitor 8（Android / iOS，含 `@capacitor/camera` 原生相机）；WebRTC（1v1 语音/视频通话与屏幕共享）；`qrcode`（登录页扫码） |
| 后端 | Node.js 22（ESM）+ Express 5 + `ws` + `pg` + `web-push`（VAPID）；模块化目录 `server/` |
| 数据库 | PostgreSQL 16（会话、聊天、弹幕、房间状态、下载任务、RSS 规则、游戏状态） |
| 媒体 | Jellyfin（媒体库/扫描/流媒体）；应用代理视频/音频流与海报 |
| 下载 | qBittorrent 5.3（磁力/种子/RSS）；完成后硬链接入库 + Jellyfin 刷新 |
| 入口 | Caddy 2（局域网入口，反代 app:3000）；Cloudflare 命名隧道 `couplespace`（`https://couple.ppcat.online`，`cloudflared` 服务） |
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

# 可选构建变量（web 构建时）：VITE_SOURCE_URL=你的源码地址（登录页「源代码」链接）；VITE_API_BASE=原生 APK 默认服务器地址

# 自动化测试（需先启动本地后端）
node scripts/test-api.mjs          # 23 项 API + WebSocket 集成测试
node scripts/test-import.mjs       # 种子完成 → 自动入库 → Jellyfin 扫描
TEST_BASE=http://127.0.0.1:3100 node scripts/verify-ui-full.mjs
TEST_BASE=http://127.0.0.1:3100 node scripts/verify-ui-music-quiz.mjs
node scripts/test-memories-api.mjs         # 回忆模块 17 项 API + 广播测试
TEST_BASE=http://127.0.0.1:3100 node scripts/verify-ui-memories.mjs
node scripts/test-extras-api.mjs           # Phase 3 26 项 API + 广播测试
node scripts/verify-ui-extras.mjs          # Phase 3 全功能 UI 验收（默认走 HTTPS 入口，使用假摄像头/麦克风；需本地后端已含新表）
node scripts/verify-ui-scan-saver.mjs      # 登录页二维码/邀请码链接 + 通话省流模式 UI 验收（HTTPS 入口）
node scripts/seed-demo.mjs                 # 生成演示数据（仅用于外观验收/截图/体验；用完 reset-test-data 清理）
node scripts/verify-ui-mobile.mjs          # 手机端布局验收（390×844@2x，21 张截图）+ 桌面回归
node scripts/test-buffer-sync.mjs          # 观影缓冲协同验收（房主页面 + 观众 WS：自动暂停等待/恢复/提示）
node scripts/test-smoothness.mjs --out docs/流畅度报告.json --latency 100 --mbps 5 --ws-latency 150   # 流畅度基准（周期 019）：首屏 JS/FCP、双端同步偏差/硬跳、聊天发送延迟、房主主线程；可调参数模拟弱网
node scripts/verify-ui-studio.mjs          # 甜窝同款 1.0 回归：模板广场/编辑器预览/选图/发布到相册/12 模板渲染/桌面（9 张截图）
node scripts/verify-ui-studio2.mjs         # 甜窝同款 2.0：滤镜/自由贴纸添加-拖动-移除/已拍 N 次/发布/作品小窗喜欢+留言/新模板（4 张截图）
node scripts/verify-ui-video.mjs           # 视频同款 1.0：视频模板广场/配乐切换/8 秒预览/生成 720×1280 视频/发布到相册/作品墙视频（4 张截图）
node scripts/verify-ui-weekly.mjs           # 小窝周报（周期 016，需先 seed）：回忆→周报（9 分段）→ 报纸排版/改头条寄语/换头图 → 打印只输出报纸 A4 单页 → 样例 PDF 1 页 → 关闭回相册/桌面三栏（4 张截图 + 1 份 PDF）
node scripts/verify-ui-all-buttons.mjs       # 全按钮/全功能遍历（周期 017，需先 seed；默认 BASE=http://127.0.0.1:3100）：33 个页面/浮层/流程逐个点击全部按钮并校验响应（登录/顶栏/一起看/一起听/聊天文字+图片+语音/相册+相机+灯箱/同款编辑器+作品小窗/周报/纪念日/愿望/日记/胶囊/爱情树/哄哄/下载+RSS/游戏/通话/退出），报告写入 docs/全按钮覆盖报告.json
node scripts/verify-native-login.mjs         # 原生壳登录页校验（周期 018，需先 seed）：headless 模拟 Capacitor（androidBridge）：服务器地址默认 https://couple.ppcat.online、非法拦截、切换局域网地址并保存、恢复 HTTPS 登录、AGPL 源代码/许可证链接
node scripts/verify-release.mjs             # 开源发布校验（周期 018）：仓库跟踪文件脱敏 / APK 内嵌 LICENSE+源码链接+服务器地址 / 线上登录页链接与 /LICENSE / GitHub 仓库公开、许可证识别、Release 附件与本地 APK 一致（发布前用 SKIP_GITHUB=1）
node scripts/verify-ui-soothe.mjs          # 哄哄急救站验收：小明写台阶卡→小红收券/三档回应→小明实时反馈/改主意/持久化/桌面（双账户；7 张截图）
node scripts/verify-brand-name.mjs         # 更名验收：页面标题/manifest/sw/登录页/应用内顶栏/桌面（需 seed 登录；3 张截图）
node scripts/verify-android-device.mjs     # 真机验收（需真机：adb connect + install 最新 APK + 启动 + adb forward tcp:9223 + seed；通过 WebView DevTools 测登录/连接/同款 Canvas/发布作品/视频同款/哄哄/小窝周报，adb 实屏截图 7 张）
node scripts/verify-ui-theme.mjs           # 主题验收：默认奶油蜜桃/衬线/粒子/拍立得切换/深色切换与持久化/桌面（20 张 theme-*.png）
node scripts/verify-ui-desktop.mjs         # 桌面端回归（6 个 tab、无溢出、无页面错误）
node scripts/couple-cli.mjs status         # 命令行诊断（Key: Value）：Health/Users/HTTPS 等
node scripts/couple-cli.mjs links          # 入口链接与邀请码（仅发给对方本人）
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
- 本周期（019）完整记录：[开发周期 019 · 各功能流畅度优化（时钟同步 / 缓冲感知追帧 / 卡顿自愈 / 乐观聊天 / 代码分割）](</root/办公/couple-space/docs/开发周期-019-流畅度优化.md>)
- 上一个周期：[开发周期 018 · 开源发布 v1.0.0（公开仓库 / Release / 登录页 AGPL 链接 / APK 服务器地址 / 脱敏）](</root/办公/couple-space/docs/开发周期-018-开源发布.md>)
- 上一个周期：[开发周期 017 · 全量测试（逐按钮/逐功能）+ 缺陷修复 + 公开使用评估](</root/办公/couple-space/docs/开发周期-017-全量测试与修复.md>)
- 上一个周期：[开发周期 016 · 小窝周报（近 7 天 → A4 报纸 / 可改头条·寄语·头图 / 一键打印·存 PDF）](</root/办公/couple-space/docs/开发周期-016-小窝周报.md>)
- 上一个周期：[开发周期 015 · 视频同款 1.0（3 视频模板 / 合成配乐 / 本机生成 720×1280 视频 / 发布到相册）](</root/办公/couple-space/docs/开发周期-015-视频同款.md>)
- 上一个周期：[开发周期 014 · 甜窝同款 2.0（12 模板 / 6 滤镜 / 自由贴纸 / 已拍次数 / 喜欢与留言 / Web Share）](</root/办公/couple-space/docs/开发周期-014-甜窝同款2.0.md>)
- 上一个周期：[开发周期 013 · 「双人小窝」完整 APK 重建 + 真机验收](</root/办公/couple-space/docs/开发周期-013-APK完整重建与真机验收.md>)
- 上一个周期：[开发周期 012 · App 更名「双人小窝」](</root/办公/couple-space/docs/开发周期-012-更名双人小窝.md>)、[开发周期 011 · 哄哄急救站（台阶卡）](</root/办公/couple-space/docs/开发周期-011-哄哄急救站·台阶卡.md>)、[开发周期 010 · 甜窝同款 · 剪同款模板工坊（女孩主线 1.0）](</root/办公/couple-space/docs/开发周期-010-甜窝同款·剪同款模板工坊.md>)、[开发周期 009 · 观影不卡顿与一键简单部署](</root/办公/couple-space/docs/开发周期-009-观影不卡顿与一键简单部署.md>)、[开发周期 008 · 开源许可证 AGPL-3.0-only](</root/办公/couple-space/docs/开发周期-008-开源许可证AGPL-3.0.md>)、[开源许可与合规](</root/办公/couple-space/docs/开源许可与合规.md>)、[开发周期 007 · 奶油手账主题与拍立得相册](</root/办公/couple-space/docs/开发周期-007-奶油手账主题与拍立得相册.md>)、[社区漂亮界面调研（2026-12）](</root/办公/couple-space/docs/社区漂亮界面调研-2026-12.md>)、[开发周期 006 · 手机客户端视觉升级](</root/办公/couple-space/docs/开发周期-006-手机客户端视觉升级.md>)、[开发周期 005 · 外部方案评估（TailRemote）与可复用项落地](</root/办公/couple-space/docs/开发周期-005-TailRemote可复用评估与落地.md>)、[开发周期 004 · Phase 3 全功能](</root/办公/couple-space/docs/开发周期-004-Phase3全功能.md>)
- 更早周期：[开发周期 003 · 拍照分享与回忆功能](</root/办公/couple-space/docs/开发周期-003-拍照分享与回忆功能.md>)、[开发周期 002 · Phase 1](</root/办公/couple-space/docs/开发周期-002-Phase1.md>)、[开发周期 001 · Phase 0](</root/办公/couple-space/docs/开发周期-001-Phase0.md>)
- 社区同类项目调研：[社区同类项目调研](</root/办公/couple-space/docs/社区同类项目调研.md>)
- HTTPS 隧道配置与凭证重建说明：[deploy/cloudflared/README.md](</root/办公/couple-space/deploy/cloudflared/README.md>)

## 开源许可证（AGPL-3.0-only）

本项目以 **GNU Affero General Public License v3.0 only（SPDX：`AGPL-3.0-only`）** 发布——OSI 认可的开源许可证中 copyleft 最强、约束最严的一种（锁定 3.0 版本，不启用 “or-later”）。完整条款见 [LICENSE](</root/办公/couple-space/LICENSE>)；Web 部署后亦可通过 `/LICENSE` 访问（`web/public/LICENSE`）。

- 修改、复制、分发本项目及其衍生作品，必须以 AGPL-3.0-only 或兼容的更强 copyleft 条款提供完整对应源代码，并保留许可与版权声明。
- **网络交互同样触发义务**（AGPL 第 13 条）：修改本程序并通过网络向用户提供服务（包括自托管 Web / API 实例）时，必须向这些用户提供获取对应源代码的显著方式（如页面源码链接）。
- 不得附加额外法律条款或技术措施限制用户行使 AGPL 授予的权利；衍生作品不得改为闭源或更宽松的许可证。
- AGPL **允许商业使用**，但商业使用同样必须履行上述开源义务（它不是“禁止商用”的许可证；若要限制商业/云厂商使用，需改用 SSPL、BSL 等非 OSI 开源许可——本项目不采用）。
- 本程序按“现状”提供、不附带任何担保（详见 LICENSE 第 15–17 条）。版权归 2026 zmm863-commits 及贡献者所有。
- 分发 APK / 安装包或公开部署实例时，请随附或显著提供 LICENSE 与对应源代码；本仓库即对应源代码：<https://github.com/zmm863-commits/couple-space>。登录页页脚已展示「AGPL-3.0-only · 源代码」与「许可证」链接（构建变量 `VITE_SOURCE_URL` 可指向你的对应源码地址）；完整 APK 内嵌 `LICENSE`（`assets/public/LICENSE`）与同一源码链接；GitHub Release 附件含 `LICENSE` 与校验文件。落地记录见[开源许可与合规](</root/办公/couple-space/docs/开源许可与合规.md>)。

## 已知限制

- **流畅度（周期 019）**：一起看新增 min-RTT 滚动校时（每 5 s；连接/回前台连发 3 次）、缓冲感知追帧（±12%、150 ms 死区；落后且前方缓冲 <2.5 s 不加速；硬跳 >3 s 且已就绪/非缓冲/缓冲 >0.8 s）、新片未就绪上报等待、15 s 缓冲看门狗与 `onError` 自动重载并回到房间进度（30 s 内最多 3 次）、回到前台立即重对齐；流代理在客户端断开时中止 Jellyfin 上游；聊天为乐观发送（12 s 未确认可点重发）；WebSocket 重连为指数退避+抖动，`online`/回前台立即重连。Web 端按需加载 5 个 tab/浮层 + 3 个回忆子模块，登录后空闲预取；登录页 `qrcode` 动态加载。**未做**：Jellyfin HLS/多码率转码（仍 `static=true` 直接播放，高码率片源外网/走隧道仍可能卡 —— 优先局域网 `http://192.168.3.6:8088` 直连，或选 1080p ≤8 Mbps 的 H.264/AAC 片源）；WebRTC TURN/通话质量；图片压缩/缩略图与聊天历史分页；**APK 未在本轮重建、v1.1.0 Release 未发布（待确认）**；主线程/样式重算指标在无头环境波动大，未做同机 A/B 结论。
- **App 名称/APK（周期 012→013）**：名称统一为「双人小窝」；**完整 APK 已于周期 013 重建并真机验收**：`dist/双人小窝-Android-debug.apk`（9,907,116 字节，sha256 `fc05de37409ca81f0203149df915d95625fdb8be45a3edc7b5a7f43a6578ce9e`，application-label「双人小窝」，内嵌 `index-DRVHKUHW.js` 与 AGPL `LICENSE`）；旧 `dist/双人窝-Android-debug.apk` 已删除；历史文档与旧截图保留当时名称；已安装 PWA 快捷方式可能需重加；项目代号 `couple-space`/包名/域名/数据库不变。
- **哄哄急救站（周期 011）**：台阶卡为两人站内信（Web + 离线推送）；APK（周期 013）已包含此界面并通过真机实测；补偿券是两人的情感约定，不是真实支付；道歉信/文案为项目内本地模板（不调用 AI）；「举牌认错照」/保存成图片/多轮台阶暂未做。
- **视频同款 1.0（周期 015）**：8 秒 / 3 模板 / 单段；视频由本机浏览器 MediaRecorder 生成（需新版 Chrome/Edge/Safari；不支持时会明确报错；微信内置浏览器/旧 WebView 可能不支持）；生成期间需保持页面在前台约 8–10 秒；优先 WebM（Android/Chrome 可播），iOS Safari 的 MP4 回退未在真机验证；无服务端转码/缩略图（作品首帧靠 `#t=0.1`，结果视频靠本地 poster）；作品小窗对方新留言需重开/刷新；模板使用次数只记账不展示；视频模板不参与图片「12 模板」。
- **v1.1.0 发布（周期 019）**：完整 APK 8,570,484 B（sha256 `b4809342…e37b5`，versionName 1.1.0 / versionCode 3）随 v1.1.0 Release 发布；本环境真机离线（adb 仅离线模拟器），未做真机安装复测，原生壳登录页以 headless 校验替代；Web 侧全量回归通过。
- **开源发布（周期 018）**：公开仓库 <https://github.com/zmm863-commits/couple-space>、tag `v1.0.0` 与 Release（附件：`couple-space-v1.0.0-android.apk`、`LICENSE`、`SHA256SUMS.txt`）；登录页页脚展示「AGPL-3.0-only · 源代码」与「许可证」；APK 登录页可改「服务器地址」，默认指向作者实例 `https://couple.ppcat.online`。**仍是单对情侣单实例**，不提供公开多租户注册；作者实例域名/内网 IP 出现在历史文档中；`deploy/cloudflared/` 的隧道凭证 JSON 不入库（`.gitignore`），自部署不需要 Cloudflare 隧道（可选进阶）；APK 为 Debug 签名，上架应用商店需自行改正式签名；iOS 未打包。
- **全量测试与公开发布（周期 017）**：`verify-ui-all-buttons.mjs` 为遍历式真实点击（每次点击前重置到基准态），视频同款编辑器生成/发布等重流程由 `verify-ui-video.mjs` 覆盖、哄哄收卡方回应由 `verify-ui-soothe.mjs` 覆盖；真机按钮覆盖见 `verify-android-device.mjs`。**多小窝/多租户仍未实现**：当前单实例=一对情侣（第三人注册被拒、24 张表无 couple_id、WS/推送/影音共享单例）——要让所有情侣直接注册使用需按周期 017 文档 §1.4 方案 A 做多小窝改造并确认公开范围（含影音/下载是否公开、隐私与备案）；方案 B 为开源自部署发布（需公开仓库与 Release）。本轮未对外开放注册/未发布。
- **小窝周报（周期 016）**：汇总窗口为「最近 7 天」滚动（本地自然日，含今天，非固定自然周）；只读汇总现有数据，不新增表/接口；头版大标题/主编寄语/头图只在本次预览生效（关闭或刷新不保存、不写服务端）；单页 A4 排版、板块有上限（头图 1 + 照片墙 4、一起做的事 5、想做的事 4、下周预告 3、小事记 3、甜话 1、数字 6 格），超出截断；无服务端 PDF/长图导出，「打印 / 存为 PDF」走浏览器打印面板（移动端为系统打印服务）；纸色/纸纹依赖浏览器「背景图形」与 `print-color-adjust: exact`，黑白打印仍可读；字体用设备宋体族；手机预览默认缩小整张 A4，看细节点「放大查看」；不含往期归档/定时出刊推送/发给 TA。
- **甜窝同款 2.0（周期 010→014）**：含 12 套模板 / 6 档滤镜 / 自由贴纸 / 模板使用次数 / 作品喜欢+留言 / Web Share；**不含视频剪同款**（卡点模板+BGM+文字动画，待做）、不含公开社区/关注；滤镜依赖 Canvas 2D `ctx.filter`（不支持的旧 WebView 会自动退回原图效果）；自由贴纸仅 emoji（不缩放/旋转），无文字涂鸦；喜欢一人一票、留言无删除/编辑，作品小窗打开期间对方新留言需重开/刷新才见；导出 1080–1920 PNG 约 0.8–2 MB；`#同款` 仍是相册普通照片（可删/可收藏）；APK 周期 014 已重建并真机实测通过（sha `5c885e94…`）。
- **观影与部署（周期 009）**：缓冲协同/追帧/码率提示已上线 Web 并通过双端脚本验收（`scripts/test-buffer-sync.mjs`）；APK（周期 013）已包含缓冲协同/追帧/码率提示，真机实测通过；Jellyfin HLS/多码率转码未启用，高码率片源外网/走隧道仍可能卡——局域网 `http://192.168.3.6:8088` 直连或选 1080p ≤8 Mbps 片源；HTTPS 入口留给相机/通话/通知，大流量视频尽量不走隧道。一键部署（`Dockerfile` + `docker-compose.simple.yml` + `scripts/simple-deploy.sh`）只做了语法/干跑/防呆验证，本机无 Docker 未实际起栈（首次真实部署待目标机器确认；qB 首启需手改一次密码；VAPID 留空时系统通知不可用）。**曾出现 couple-* 容器全部 Paused 约 3 小时**（HTTPS 530 error 1033 / 内网超时），已 unpause 恢复；复现时先查容器状态（原因未查明）。
- Android 真机安装与原生相机/通话/通知的真机验证尚未完成（本环境 adb 设备离线，`100.66.1.2:5555` 无法连接）；iOS 未在 Linux 上编译签名，需在 Mac + Xcode 中构建。
- **相机与 HTTPS**：原生 App 用 `@capacitor/camera` 与系统相机；Web 端只有在 HTTPS（`https://couple.ppcat.online`）下启用应用内实时取景（`getUserMedia`，可切换前后摄像头），HTTP 局域网入口保留 `<input capture>` 调起系统相机/选文件。相册「从相册选」支持图片或视频。
- **系统通知（Web Push）**：真实投递需在 HTTPS 浏览器中允许通知并用顶栏 🔔 订阅；iOS 需把站点「添加到主屏幕」后在 PWA 中允许通知（iOS 16.4+）。Android App 的 WebView 不支持 Web Push；App 内系统通知需另做 FCM 原生推送（未做）。
- **通话**：仅使用公共 STUN，未部署 TURN；复杂 NAT/部分移动网络可能无法直连。屏幕共享需在真实桌面浏览器中选共享源（自动化只验证了视频通话的 WebRTC 连通与界面）。通话与屏幕共享都需要 HTTPS。
- **媒体流**：经 Cloudflare 隧道的 HTTPS 入口可能受带宽/服务条款影响；一起看/听等大流量仍建议用局域网或公网 IPv6 直连。HTTPS 入口主要用于安全上下文能力与远程访问。
- **手机端视觉 / 双主题**：在无头 Chrome（390×844 @2x 与桌面 1440×900）验证布局、主题切换与持久化；iOS Safari / 独立 PWA 的安全区、中文衬线字体回退、emoji 渲染、亮色状态栏与 Android WebView 观感需真机确认；平板/横屏/720–960px 小窗口未专门优化。浅色主题下全屏通话/相机/灯箱保持深色（有意）；五子棋/默契问答等游戏内部页未逐一做浅色重排；今日情话为前端本地 15 句按日轮换、不可自定义；拍立得对照片做方形裁切（可切网格或灯箱看原图）。
- Android APK 约 9.5 MB（含相机插件与 `CAMERA/RECORD_AUDIO/INTERNET` 权限，Debug 签名）；当前 APK 默认指向局域网地址，外网使用需用 `VITE_API_BASE=https://couple.ppcat.online` 重新构建（应用内相机/通话可用；系统通知在 WebView 中不可用）。
- 测试数据已清理；首次打开为注册页，邀请码见 `.env` 的 `INVITE_CODE`。
- 推送通知（Web Push / APNs）尚未实现。
- 媒体播放优先浏览器可直出的格式（H.264/AAC MP4、MP3）；其他编码依赖 Jellyfin 转码（当前流代理为直出）。
- 默认不是端到端加密：NAS 管理员/数据库拥有者理论上可读聊天与弹幕。
- 极空间管理界面（5055）、Arcane（3552）等既有服务当前可能对公网 IPv6 可达，建议自行收紧。
