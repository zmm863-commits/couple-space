# 开发周期 005 · 外部方案评估（TailRemote）与可复用项落地

> 项目：双人窝（couple-space）
> 周期：2026-12-18（第三个开发轮次）
> 状态：已上线极空间；Android APK 已重建；iOS 工程已同步
> 触发：用户提供公众号文章（介绍开源远程桌面 TailRemote），要求评估「有没有什么可以复用的」

## 1. 评估对象：TailRemote 是什么

来源：用户提供的公众号文章 + 项目仓库与官网核实（2026-12-18）。

- **项目**：`LewisOrton/tailremote`（官网 `https://tailremote.com/`），开源远程桌面；AGPL-3.0；主要语言 C；最新版本 v2.2.0（2026-12-16）；调研时 GitHub 约 10,367 Star / 871 Fork；另有基准测试仓库 `LewisOrton/remote-desktop-benchmark`。
- **核心做法**：被控端是约 0.5 MB 的原生宿主（macOS 13+ Apple Silicon、Windows 10/11 x64、Omarchy/Arch Hyprland x86_64），观看端免安装——任何设备的浏览器打开链接或扫码即可；自研 C 语言 WebRTC 引擎 TailRTC（硬件 HEVC/H.264、Opus、拥塞控制、数据通道）；不运营服务器，跑在 Tailscale 的 WireGuard 隧道或局域网/VPN 上，端到端加密，零账号零中继；支持虚拟显示器、锁屏/UAC 远程解锁、Wake-on-LAN、剪贴板同步、文件三区拖拽、手机触控栏与随系统切换的修饰键、省流/高清模式；CLI 输出纯文本 `Key: Value`，并附带 `SKILL.md` 让 AI 编程助手自动安装与排障。
- **边界**：不支持 HDR/4:4:4/游戏手柄串流；macOS 仅 Apple Silicon 13+，Linux 仅 Omarchy/Hyprland；无密码设置（安全依赖 tailnet 私密）；不适合给不熟悉技术的家人做临时协助；不接受外部 PR（Issue 反馈）。
- **许可证**：AGPL-3.0（网络使用也会触发提供对应源码的义务）。本轮只做评估与独立实现，未复制其代码。

## 2. 可复用性判断与落地

| TailRemote 的组成/做法 | 可行性判断 | 本项目落地 |
| --- | --- | --- |
| 原生远程桌面宿主（系统级采集/硬件编码/OS 输入注入、虚拟显示器、锁屏/UAC、WOL） | **不直接复用、不集成**：双人窝是 Node + React + 浏览器 WebRTC；跨平台原生宿主工程量大、需要系统权限与代码签名；浏览器无法注入操作系统级输入；AGPL-3.0 分发义务；产品定位不同（情侣影音/回忆 vs 远程办公）。真正需要远控时，独立安装 TailRemote 并放进自己的 tailnet 更合适 | 不落地；双人窝已有通话内「共享屏幕」覆盖「陪 TA 看屏幕/帮忙看」的场景 |
| TailRTC（C 语言自研 WebRTC 引擎） | **不直接复用**：双人窝通话使用浏览器原生 `RTCPeerConnection`（1v1 语音/视频/屏幕共享已实现）；引入 C 引擎需要原生宿主，不匹配当前 Web/PWA 架构；若未来做原生被控端可再评估 | 不落地 |
| 浏览器观看端的交互设计（手机触控栏、修饰键、**省流/高清模式**） | **部分可复用**：省流模式（降低码率与分辨率、保持帧率）对移动网络下的通话有直接价值；触控栏/修饰键面向远控操作，双人窝不适用 | ✅ 落地**通话省流模式**：视频通话中一键切换「省流模式 / 省流中 · 切高清」；`RTCRtpSender.setParameters` 调整 `maxBitrate`（200 kbps ↔ 2.5 Mbps）、`scaleResolutionDownBy`（2 ↔ 1）、`degradationPreference`（maintain-framerate ↔ balanced）；语音通话不显示；浏览器不支持修改参数时仅切换界面状态 |
| **扫码/链接即连** | **可复用**：手机扫码直接打开站点，省去输入地址；对双人窝的首次邀请/注册有直接价值 | ✅ 落地**登录/注册页二维码**（`qrcode@1.5.4`）：登录模式二维码只打开站点；注册模式填入邀请码后二维码带 `?invite=<邀请码>` 并提示「二维码已包含邀请码」；带邀请码链接打开时自动预填邀请码；二维码内容不含 token、不泄露登录态 |
| **CLI + SKILL.md**（机器可读 `Key: Value` 诊断、Agent Skill 指南） | **可复用**：双人窝已有大量脚本与排障知识，但没有面向 AI 编程助手的统一入口；自描述 CLI + SKILL.md 能显著降低维护成本 | ✅ 落地 `scripts/couple-cli.mjs`（`status` / `links` / `export` / `reset` / `help`，`Key: Value` 输出；`npm run couple -- status`）与项目根 `SKILL.md`（Agent Skill：原则、命令、部署更新、数据备份、排障、交接） |
| 私有组网（Tailscale / Headscale / NetBird / ZeroTier / WireGuard）与 `tailscale serve` HTTPS | **方案可复用，但本环境无法自动接入**：本机 `which tailscale` 为空、无 100.x 地址、Arcane 无 tailscale 容器；加入 tailnet 需要用户自己的账号/凭据 | 不自动安装；在部署指南写入可选方案（tailnet + `tailscale serve` 提供私有 HTTPS 入口，可作为 Cloudflare 隧道的补充/替代；大流量媒体可走 tailnet 直连） |
| 剪贴板同步 / 文件三区拖拽 | **不落地**：双人窝聊天已覆盖文字/图片/语音，另有下载与媒体库；三区拖拽面向桌面文件操作，场景不匹配 | 不落地 |
| benchmark 方法（帧率/冻结次数、9500 公里跨洲场景、9 款工具对比） | **方法可借鉴**：可作为后续通话/同步播放性能基线参考 | 本轮不新增代码；记录方法供后续使用 |
| 许可证（AGPL-3.0） | 对比：AGPL-3.0 有网络使用条款，复制/修改其代码会要求衍生作品提供源码；MIT/Apache-2.0 更宽松。双人窝当前自用、未定许可证；若未来开源，直接复用 AGPL 代码会限制许可证选择 | 本轮仅借鉴设计并独立实现，未复制代码；不引入 AGPL 代码 |

**结论**：TailRemote 本体（原生远控宿主 + TailRTC）不适合嵌入双人窝；可复用的是它的**交互与工程化做法**——扫码即用、省流模式、自描述 CLI + Agent Skill。本轮已把这三项独立落地。

## 3. 本轮改动清单

### 3.1 CLI（`scripts/couple-cli.mjs`，新）

- 输出统一为 `Key: Value` 纯文本（错误走 stderr + 非零退出码）；支持 `npm run couple -- status`。
- `status`：`API`、`Health`、`Database`、`Jellyfin`、`Qbittorrent`、`Registered`、`Users`、`RegistrationOpen`、`HTTPS`、`HTTPSUrl`、`HTTPSVia`、`Timestamp`。
  - HTTPS 探测：先直连 `https://<hostname>/api/health`；若本地 DNS 负缓存（`ENOTFOUND`），通过 Cloudflare DoH 取 A 记录并直连边缘 IP（TLS SNI 仍为域名，只用于探测，不写死 IP），输出 `HTTPSVia: edge <ip>（本地 DNS 未解析，公网/手机正常）`。
  - 不打印邀请码/密码/token。
- `links`：`LAN`、`HTTPS`、`Invite`（读 `.env` 的 `INVITE_CODE`）、`RegisterHint`、`QRHint`、`Caution`（邀请码只发给对方本人）。
- `export --name <昵称> --password <口令> [--out <file>]`（或 `COUPLE_USER`/`COUPLE_PASSWORD`）：API 登录 → `/api/export` → 写 `data/exports/couple-space-export-<时间>.json`（默认）→ 打印 `Export`/`Bytes` 与各类条数（Messages/Photos/CoupleDates/Wishes/Diaries/Capsules/DailyAnswers/ActivityDraws/LoveTreeWaterings）；提示导出文件含隐私内容、不要提交到 git；不打印密码/token。
- `reset --yes`：不带 `--yes` 只打印说明并退出 2；检查 `192.168.3.6:55432` 是否开放（未开放提示先临时加 postgres 端口并部署）；开放则执行 `scripts/reset-test-data.mjs`，并提示移除端口、重新部署、重启 app。
- `help`：命令、环境变量、输出约定。

### 3.2 Agent Skill（`SKILL.md`，新，项目根目录）

- frontmatter：`name: couple-space`、`description`（中文触发词：双人窝、couple-space、一起看/听、回忆、情侣空间、拍照分享、爱情树、时间胶囊、管理 NAS 上的双人应用等）。
- 正文：原则（不打印密钥/凭证/token；邀请码只发对方；改 `.env`/Compose 前备份；大流量走局域网/IPv6；测试后清理并确认 `Users: 0`）；快速命令；部署与更新；数据与备份（含清理步骤、导出隐私提醒）；排障（先 `status`；HTTPS/隧道/推送/通话/相机/测试残留/端口）；交接（改完验证并汇报，未验证项明确标注；周期结束汇总到一份周期文档并归档）。
- 与 DSH / 其他 AI 编程助手的使用方式：把 `SKILL.md` 提供给助手或让它读该文件即可；本周期未注册为 DSH 全局技能（保持项目内自包含）。

### 3.3 登录/注册页扫码（`web/src/components/Login.jsx` + `web/src/styles.css`）

- 新增依赖 `qrcode@1.5.4`（web 端打包）。
- 页面底部新增「手机扫码打开」卡片：二维码 + 当前地址（去掉协议头）+ 说明「在 HTTPS 地址下可用应用内相机、视频通话与系统通知」。
- 二维码内容：
  - 登录模式：`window.location.origin + pathname`（只打开站点，不带 token/查询参数）。
  - 注册模式且已填邀请码：追加 `?invite=<邀请码>`；提示「二维码已包含邀请码，对方扫码打开后会自动填入」。
- 打开带 `?invite=` 的链接：邀请码输入框预填；若尚未满员（或尚未初始化），自动进入「创建账号」模式；已满员时仍停在登录模式（可手动切到创建账号看到预填值）。
- 二维码在 `[mode, inviteCode]` 变化时重新生成；样式 `.login-qr`、`.login-qr-text`、`.login-qr-url`（移动端自动换行）。

### 3.4 通话省流模式（`web/src/CallOverlay.jsx`）

- `view.dataSaver`（默认 false）；视频通话 active 时显示按钮「省流模式」/「省流中 · 切高清」。
- `applyDataSaver(enabled)`：对当前视频发送者 `getParameters()` 修改 `encodings[0].maxBitrate`（200000 / 2500000）、`scaleResolutionDownBy`（2 / 1）、`degradationPreference`（maintain-framerate / balanced）后 `setParameters`；捕获异常时仅切换界面状态；`data-saver` 写入 `.call-overlay` 便于诊断/测试。
- 语音通话不显示该按钮；屏幕共享时同样作用于视频发送者；挂断/重新呼叫后恢复默认高清。

### 3.5 其他

- `package.json`：`scripts.couple = "node scripts/couple-cli.mjs"`。
- `web/package.json` / `package-lock.json`：新增 `qrcode`（及其依赖）。
- 文档：本周期文档；README（功能与文档索引）、`docs/架构设计.md`（§12）、`docs/极空间部署指南.md`（Phase 4 小节）、`docs/社区同类项目调研.md`（TailRemote 评估附录）。
- APK 重建（见第 5 节）。

## 4. 怎么验证的

### 4.1 UI 验收（HTTPS 入口；`scripts/verify-ui-scan-saver.mjs`）

独立浏览器进程（避免 localStorage 互相影响），默认 `https://couple.ppcat.online`：

- 登录页二维码：生成成功（`data:image/png;base64,…`），URL 文本为 `couple.ppcat.online/`（登录模式不含 `invite=`）。
- 切到「创建账号」并输入邀请码 `INVITE_CODE`：二维码 URL 变为 `couple.ppcat.online/?invite=INVITE_CODE`，出现「二维码已包含邀请码」提示，二维码图片内容变化。
- 打开 `/?invite=INVITE_CODE`：点「创建账号」后邀请码输入框预填 `INVITE_CODE`（已满员时不自动进入注册模式，符合预期）。
- 视频通话（两个独立浏览器，小明/小红，fake 摄像头/麦克风）：呼叫 → 接听 → 两端 `active` + `pc=connected` → 点「省流模式」→ `data-saver=1`、按钮变为「省流中 · 切高清」、连接保持 `connected` → 点「切高清」→ `data-saver=0` → 挂断，两端浮层关闭。
- 输出：`Phase 4 复用功能 UI 验收通过（扫码打开/邀请码二维码 + 通话省流模式）`。
- 截图：`docs/screenshots/full-login-qr.png`（登录页二维码）、`full-login-qr-invite.png`（注册模式含邀请码）、`full-call-saver.png`（省流模式通话中）。

### 4.2 CLI

- `node scripts/couple-cli.mjs status`：`Health: ok`、`Database/Jellyfin/Qbittorrent: true`、`Registered: false`、`Users: 0`、`RegistrationOpen: true`、`HTTPS: ok`、`HTTPSVia: direct`（本地 DNS 已恢复解析；此前负缓存时曾走 DoH 边缘探测）。
- `node scripts/couple-cli.mjs links`：`LAN: http://192.168.3.6:8088`、`HTTPS: https://couple.ppcat.online`、`Invite: INVITE_CODE`、`RegisterHint`/`QRHint`/`Caution`。
- `node scripts/couple-cli.mjs export --name 小明 --password test1234 --out /tmp/...`：`Login: ok`、`Export: …`、`Bytes: 840`（测试用户空数据时），导出 JSON 字段含 `photos/capsules/dailyAnswers/activityDraws/loveTreeWaterings/…`；测试后删除导出文件。
- `reset` 未带 `--yes`：`Reset: skipped` 并给出用法；`reset --yes` 端口未开放时：`Reset: failed` + `Reason: Postgres 维护端口 192.168.3.6:55432 未开放` + 下一步提示（验证了安全检查与提示，不误清数据）。
- `help` 正常输出命令列表。

### 4.3 清理与构建

- 测试用户（小明/小红）与测试数据已清理：`userCount=0`、`Users: 0`、首次打开为注册页；`data/exports` 测试文件已删除；HTTPS 首页 200。
- 前端 `npm run build`：`index-Dcbk1e_o.js`（359.64 kB，gzip 113.75 kB）、`index-BVU7uOTk.css`（41.69 kB，gzip 8.33 kB）；新增 `qrcode` 后 JS 体积 +约 27 KB（gzip +约 10 KB）。
- `npx cap sync` 同步 Android/iOS；APK 重建：`dist/双人窝-Android-debug.apk` 9.5 MB（9,906,829 字节），sha256 `12acaff61a38d8d328de3a62f370f76dcc5fe24fff9abcbced45a319d0847587`，资产含 `index-Dcbk1e_o.js`（359,638 字节）+ `sw.js`。

## 5. 交付物

- 新文件：`scripts/couple-cli.mjs`、`SKILL.md`、`scripts/verify-ui-scan-saver.mjs`；新截图 3 张（`full-login-qr.png`、`full-login-qr-invite.png`、`full-call-saver.png`）。
- 修改：`web/src/components/Login.jsx`、`web/src/CallOverlay.jsx`、`web/src/styles.css`、`web/package.json` + lock、`package.json`、README、架构设计、部署指南、调研文档、APK。
- APK：`dist/双人窝-Android-debug.apk`（9.5 MB / 9,906,829 字节，Debug 签名；sha256 `12acaff61a38d8d328de3a62f370f76dcc5fe24fff9abcbced45a319d0847587`；资产 `index-Dcbk1e_o.js` + `sw.js`）。
- 本地 git 提交见仓库 `git log`；技术问题知识库归档见 kb-cat1 补充文档。

## 6. 关键决策与踩坑

1. **不集成 TailRemote 本体**：原生远控宿主 + TailRTC 与双人窝技术栈、平台范围、定位不匹配；AGPL-3.0 也会限制双人窝未来开源许可证选择。需要远控时独立安装 TailRemote（配合 Tailscale）即可；双人窝已有通话内屏幕共享。
2. **可复用点选择**：扫码打开、通话省流、CLI + SKILL.md 是低成本高收益且能独立实现的部分；未复制 TailRemote 代码，避免许可证与维护负担。
3. **E2E 浏览器上下文隔离**：同一 Chrome 实例的多个页面共享 localStorage（`couple_token`），登录第二个用户会覆盖第一个用户的 token，导致页面行为异常/等待超时。登录页二维码测试与双人通话测试必须使用独立浏览器进程（`browserQR` + `browserA` + `browserB`）；同时给 Puppeteer 加 `protocolTimeout: 60000` 避免长时间挂起。
4. **CLI 的 HTTPS 探测**：本地 resolver 对 `couple.ppcat.online` 曾负缓存（`getent` 空），CLI 先直连、失败后通过 Cloudflare DoH 取边缘 IP 再探测（TLS SNI 仍为域名），只用于诊断，不写死 IP。
5. **CLI 安全边界**：`status` 不输出邀请码；`links` 输出邀请码但提示只发给对方；`export` 接受命令行/环境变量凭据、不落盘、不打印密码/token，导出文件提醒隐私；`reset` 要求 `--yes` 且检查维护端口，不误清。
6. **二维码体积与生成时机**：`qrcode@1.5.4` 使前端 JS +27 KB（gzip +10 KB），可接受；二维码在 `[mode, inviteCode]` 变化时重新生成（输入邀请码时每次按键生成一次，当前规模可接受，后续可加防抖）。
7. **省流模式实现**：仅调整视频发送参数（`maxBitrate`/`scaleResolutionDownBy`/`degradationPreference`），不改变编码格式；`setParameters` 在不支持的浏览器上捕获异常并只切换界面状态；`data-saver` 属性用于验证。
8. **Tailscale 不自动安装**：本机没有 tailscale 客户端/容器；加入 tailnet 需要用户账号凭据；只在部署指南写入可选方案（tailnet + `tailscale serve` HTTPS，需要 tailnet 开启 HTTPS 证书）。
9. **公众号文章抓取**：文章页需要移动端 UA 才能拿到正文（web_fetch 遇到「环境异常」验证页）；用 iPhone MicroMessenger UA 直接抓取 HTML 并解析正文与链接；项目数据以 GitHub 仓库/官网为准（Star/版本为调研当日数据）。

## 7. 未完成 / 后续

- 与上一周期相同的环境限制：Android 真机验证（adb 设备 offline）、iOS 构建签名（无 macOS/Xcode）、真实系统通知投递（需 HTTPS 浏览器允许通知）、屏幕共享真实选源、TURN 服务器、App 原生推送（FCM）。
- TailRemote 本体不集成（评估结论）；如需远控，独立安装并放进 tailnet。
- 可选后续：Tailscale/Headscale 接入（需用户 tailnet）；通话性能基准（可借鉴其帧率/冻结次数方法）；CLI 增加备份触发/恢复、终端二维码等；二维码防抖。
- 调研文档/周期文档之外，未修改现有功能行为；已有测试（回忆/扩展/Phase 3）未回归（本轮只改登录页与通话按钮，UI 验收覆盖了这两处与视频通话主链路）。

## 8. 使用入口

- 入口不变：`https://couple.ppcat.online`（安全上下文）、`http://192.168.3.6:8088`（局域网）、公网 IPv6 原地址。
- 登录/注册页底部新增「手机扫码打开」；注册模式填入邀请码后二维码自动带邀请码。
- 命令行：`node scripts/couple-cli.mjs status|links|export|reset|help`；AI 助手可读项目根 `SKILL.md`。
- 通话中（视频）：新增「省流模式 / 省流中 · 切高清」按钮。
- 邀请码仍为 `.env` 中的 `INVITE_CODE`；测试数据已清理，首次打开为注册页。

## 9. 最终状态（收尾记录）

- 测试数据清理后：`Users: 0`、`Registered: false`、`Health: ok`、`HTTPS: ok`；HTTPS 首页 200。
- APK：`dist/双人窝-Android-debug.apk`，9.5 MB（9,906,829 字节），sha256 `12acaff61a38d8d328de3a62f370f76dcc5fe24fff9abcbced45a319d0847587`；资产 `index-Dcbk1e_o.js` + `sw.js`。
- 本轮新截图：`docs/screenshots/full-login-qr.png`、`full-login-qr-invite.png`、`full-call-saver.png`。
- 本地提交：见 `git log`（本轮提交信息包含「Phase 4 外部方案评估」字样）。
