# 双人窝（couple-space）

只服务一对情侣的私有「双人空间」：两个人可以一起看电影、听音乐、聊天、玩游戏；服务端跑在极空间 NAS 的容器里，支持 BT / 磁力自动下载电影和音乐，客户端覆盖 Web、Android 和 iOS。

> 当前阶段：**Phase 0 · 可行性验证**。同步观影 + 弹幕 POC 已通过本地自动化与浏览器双端验收；极空间 Compose 部署蓝本已就绪，待按部署指南在 NAS 上实机验证。

## 已拍板的方向

| 维度 | 结论 |
| --- | --- |
| 使用范围 | 两人自用，不做公开 SaaS |
| 客户端 | Web/PWA + Android + iOS（React + Capacitor） |
| 一起看电影 | 支持实时弹幕（按视频时间轴绑定） |
| 内容来源 | 支持 BT、磁力、种子、RSS（不预置索引站，来源由用户提供） |
| 服务端 | 极空间 NAS 容器：Caddy + NestJS core + PostgreSQL + Jellyfin + qBittorrent |
| 远程访问 | 中继视情况可选（端口转发 / VPS frp / 隧道） |

## 当前已完成（Phase 0）

- **同步观影 + 弹幕 POC**：房间权威状态、时钟同步、漂移校正、房主控制、断线重连、弹幕实时广播与历史回放。
- **自动化验收**：`npm run poc:test`（协议全流程）；`node scripts/verify-ui.mjs`（无头 Chrome 双端验收 + 截图）。
- **极空间部署蓝本**：`docker-compose.yml` + `deploy/Caddyfile`，6 个容器一次拉起。
- **文档**：架构设计、极空间部署指南、本周期技术文档。

![房主端截图](docs/screenshots/poc-host.png)

![跟随端截图](docs/screenshots/poc-follower.png)

## 目录结构

```text
couple-space/
├─ docker-compose.yml          # 极空间 Phase 0 部署蓝本
├─ deploy/Caddyfile            # 网关（Phase 0 内网 HTTP）
├─ .env.example                # 环境变量模板（.env 本地生成、不提交）
├─ pocs/sync-danmaku/          # Phase 0 同步观影 + 弹幕 POC
│  ├─ server.mjs               # Node + ws 服务端（内存存储）
│  ├─ public/                  # Web 客户端（原生 HTML/CSS/JS）
│  └─ test/poc.test.mjs        # 自动化测试
├─ scripts/
│  ├─ make-demo-media.sh       # 生成 60 秒测试视频
│  └─ verify-ui.mjs            # 无头 Chrome 双端验收脚本
├─ docs/
│  ├─ 架构设计.md
│  ├─ 极空间部署指南.md
│  ├─ 开发周期-001-Phase0.md
│  └─ screenshots/
├─ media/                      # Jellyfin 媒体库（只读挂载）
└─ downloads/                  # qBittorrent 下载目录
```

## 本地运行 POC

要求 Node.js ≥ 20。

```bash
npm install
npm run poc:media   # 生成测试视频（已存在可跳过）
npm run poc:server  # 启动 http://127.0.0.1:8787
```

浏览器打开 `http://127.0.0.1:8787`，再开一个窗口/设备打开同一地址：先进入的是房主（可控制播放），后进入的是跟随者。两人都能发弹幕。

## 运行验收

```bash
npm run poc:test            # 协议自动化测试
node scripts/verify-ui.mjs  # 双端浏览器验收（需先启动 POC 服务；本机需有 Chrome）
```

## 极空间部署

见 [极空间部署指南](docs/极空间部署指南.md)。部署后按其中的 Phase 0 验收清单逐项验证，并记录外网可达性与带宽结果。

## 文档

- [架构设计](docs/架构设计.md)
- [极空间部署指南（Phase 0）](docs/极空间部署指南.md)
- [开发周期 001 · Phase 0 技术文档](docs/开发周期-001-Phase0.md)

## 下一阶段（Phase 1 · MVP）

邀请配对与登录、双人聊天、Jellyfin 媒体浏览、一起看/听房间（含弹幕）、2 个小游戏、Web/PWA、BT/磁力基础下载与自动入库、备份；Capacitor Android 壳。
