# SPDX-License-Identifier: AGPL-3.0-only
# 双人小窝 app 服务镜像（仅用于简洁部署：node + 已构建的 server/public）
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    TZ=Asia/Shanghai

# 依赖（根 package-lock 已提交；仅装运行时依赖）
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# 服务端与已构建前端（server/public 随仓库/构建产物提供）
COPY server ./server
COPY LICENSE ./LICENSE
# 分发镜像随附 AGPL 许可全文（与仓库 LICENSE 一致）
COPY web/public/LICENSE ./server/public/LICENSE

EXPOSE 3000
CMD ["node", "server/index.mjs"]
