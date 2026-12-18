# cloudflared（couple.ppcat.online）

- 隧道名：`couplespace`，隧道 ID：`b12500a6-ed5f-4087-b0ec-d66a37bc544a`
- 域名：`couple.ppcat.online`（Cloudflare 代理 CNAME → 本隧道）
- 来源站：`http://caddy:80`（Compose 的 couple 网络内）
- `docker-compose.yml` 的 `cloudflared` 服务挂载本目录的 `config.yml` 与隧道凭证 JSON。

凭证文件 `b12500a6-...json` **不提交到 git**（已在 `.gitignore` 忽略）。在新机器部署时：

```bash
cloudflared tunnel create couplespace            # 新机器会生成新 ID；按需替换 config.yml 与 compose 中的 ID
cloudflared tunnel route dns couplespace couple.ppcat.online
# 把生成的 ~/.cloudflared/<ID>.json 复制到本目录
cloudflared tunnel run couplespace               # 可先用本机二进制验证
```

如果已有本项目原凭证文件，直接放到本目录即可。
