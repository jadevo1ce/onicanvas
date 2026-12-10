# 部署与测试版反馈服务

[English](feedback-service.md) · **简体中文**

站内「反馈与交流」入口位于画布右上角。用户可以提交问题描述、最多 3 张图片，并自行选择是否附带当前画布存档（存档默认不上传）。

## 本地开发

```sh
pnpm dev
```

该命令会同时启动：

- Vite 前端：`http://localhost:5173`
- 反馈与分享 API：`http://localhost:8787`

Vite 会将 `/api/*` 代理到本地 API。开发反馈默认写入 `data/feedback/`，该目录已加入 `.gitignore`。

## 生产启动

```sh
pnpm install --frozen-lockfile
pnpm build
PORT=8080 FEEDBACK_DATA_DIR=/data/feedback pnpm start
```

生产服务是一个轻量 Node.js 进程，同时托管构建后的前端与 `/api/*` 接口（反馈、`/s/` 分享与 `/c/` 展示画布）。部署时请为 `FEEDBACK_DATA_DIR` 配置持久化磁盘；若容器文件系统会随发布重建，不应使用默认目录。

### 环境变量

- `PORT`：监听端口，默认 `8787`
- `HOST`：监听地址，默认 `0.0.0.0`
- `FEEDBACK_DATA_DIR`：反馈、分享与展示数据的持久化目录，默认 `<项目>/data/feedback`
- `FEEDBACK_ADMIN_USERNAME`、`FEEDBACK_ADMIN_PASSWORD`：反馈后台的 HTTP Basic 登录凭据；两项均配置后才启用后台
- `FEEDBACK_SMTP_HOST`、`FEEDBACK_SMTP_PORT`、`FEEDBACK_SMTP_USER`、`FEEDBACK_SMTP_PASSWORD`：可选 SMTP 配置
- `FEEDBACK_NOTIFY_FROM`、`FEEDBACK_NOTIFY_TO`：可选通知邮件的发件人与收件人
- `FEEDBACK_ADMIN_BASE_URL`：邮件中反馈详情链接的站点地址，例如 `https://onicanvas.com`
- `CDN_TRUST_TOKEN`：可选，用于校验 CDN 透传真实 IP 的共享令牌（见下文）

生产环境示例见 [`deploy/oni-canvas.env.example`](../deploy/oni-canvas.env.example)。真实环境文件建议放于 `/etc/oni-canvas.env`，归属 `root:root` 且权限 `0600`，不得提交到仓库。

健康检查地址为 `GET /api/health`。

### 反向代理、systemd 与 CDN

仓库中的 [`deploy/`](../deploy/) 提供单机部署所用的 systemd 与 Nginx 参考配置。应用仅监听 `127.0.0.1:8787`，公网请求由 Nginx 转发；反馈限流仅在请求来自本机反向代理时读取 `X-Forwarded-For`，Nginx 会覆盖访客自行提供的该请求头，避免伪造限流来源。

接入阿里云 CDN 后，CDN 通过 `Ali-Cdn-Real-Ip` 传递客户端地址，并额外发送 `X-Oni-Cdn-Verify`。服务器在 `/etc/oni-canvas.env` 中配置相同的 `CDN_TRUST_TOKEN` 后才会信任 CDN 地址；未匹配令牌时回退到 Nginx 看到的直接连接地址。

静态缓存策略按资源用途区分：

- `assets/`（带哈希的构建产物）：1 年不可变缓存
- `oni-icons/`：缓存 30 天
- `favicon.svg`：缓存 1 天
- HTML 页面：不缓存
- `/api/*`、`/feedback-admin*`、`/api/admin/feedback/*`：CDN 与代理必须配置 **0 秒缓存 / 不缓存**，确保健康检查、提交与后台访问始终回源。

## 反馈后台

配置后台用户名与密码后，可访问 `/feedback-admin/`。后台目前为只读模式，支持：

- 按时间倒序查看最近 500 条反馈；
- 查看问题描述和基础浏览器环境；
- 预览附件图片；
- 下载用户主动附带的画布 JSON。

后台页面、图片与 JSON 均返回 `Cache-Control: no-store`，并要求每次请求携带 HTTP Basic 凭据。同一来源在 15 分钟内连续认证失败 20 次后会被临时限流。Nginx 配置也会明确禁止这些路径被代理缓存。

后台内容全部按纯文本转义。上传图片只接受通过文件魔数校验的 PNG、JPEG、WebP 和 GIF，画布下载使用固定文件名，避免用户输入成为可执行页面内容。

## 邮件通知

SMTP 配置完整时，新反馈写入成功后会创建持久化的 `notification.json` 通知任务。后台进程每 30 秒检查待发送任务：发送成功后记录 `sent` 状态；失败则按指数退避重试，最长间隔 1 小时。邮件发送失败不会影响用户提交反馈。

通知邮件只包含反馈编号、文字、附件数量和受保护后台的详情链接，不直接附加图片或画布存档。阿里云 ECS 推荐使用 DirectMail 的 SSL 465 端口。

## 存储结构

```text
data/feedback/
  2026-07/
    20260721…-xxxxxxxx/
      feedback.json
      image-1.png
      image-2.webp
      canvas.json
      notification.json
```

`feedback.json` 保存描述、提交时间、附件清单和基础浏览器环境。服务不主动记录账号、邮箱或 IP。图片与画布仅在用户主动提交时写入，画布只在用户勾选后上传。

## 当前边界

- 这是适合早期小规模测试的文件存储方案，后台目前只读，不提供搜索、状态流转或删除。
- 单进程内置内存频率限制；多实例部署时应在网关层统一限流。
- 运维侧需要定期备份数据目录，并限制该目录仅对应用账号与授权人员可访问。
- 测试规模扩大后，可保持前端接口不变，将 `storeFeedback` 替换为对象存储与数据库。
