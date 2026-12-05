# 缺氧计算画布（ONI Canvas）

[English](README.md) · **简体中文**

一个面向《缺氧》（Oxygen Not Included）玩家的可视化计算工具。把资源、建筑、生产链、复制人、动植物、热量和电力放到同一张画布上，通过连线组合系统，并直接查看计算结果与推导过程。

- 在线体验：<https://onicanvas.com/>
- 当前状态：测试版，数据、公式、存档格式和界面都可能发生较大调整
- 反馈入口：网站右上角的「反馈与交流」

> 本项目是玩家独立开发的非官方工具，与 Klei Entertainment 没有关联，也未获得其认可或背书。《缺氧》名称、游戏内容及相关素材的权利归其各自权利人所有。

**参与开发请从 [`main`](https://github.com/jadevo1ce/onicanvas) 开始。** 仓库包含该发布版所需的输入，可直接安装依赖、启动和修改。[贡献指南](CONTRIBUTING.zh-CN.md)给出了模块入口和单项验证命令。

**许可范围**　ONI Canvas 原创软件代码使用 [AGPL-3.0-only](LICENSE)。Klei 的游戏图标、名称、原文、官方本地化，以及截图和数据导出中的游戏资料均不在此协议的授权范围内。[第三方素材声明](THIRD_PARTY_ASSETS.zh-CN.md)

## 部署服务器对应的版本

`main` 的初始快照复现线上应用发布 `20261124-u60-b6fab52`，对应原始源码提交 `b6fab525f642b04c3754f1c14ccc9dbc8c562ebc`。构建用到的游戏原图、教程截图、数据目录和本地化文件均随分支保存。复现环境为 Node.js 24.12.0 和 pnpm 11.5.3。

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/check-production-build.mjs
pnpm start
```

默认服务端口为 8787，健康检查地址为 `/api/health`。构建校验逐项对照线上发布的 1,936 个前端文件和 15 个服务端、依赖及许可文件。另有两份为公开仓库更新的文件（`package.json` 与第三方声明），按公开快照摘要核对。该命令用于复现初始发布，新功能分支的构建产物可以发生变化。新环境的后台登录、邮件、持久数据目录和反向代理按[服务配置说明](docs/feedback-service.md)设置。已有站点切换版本时保留旧客户端资源及存档，流程见[发布与回退](docs/solver-release-runbook.md)。

本分支含第三方游戏原图、文本及 Wiki 衍生数据，公开分发的素材边界见[第三方声明](THIRD_PARTY_ASSETS.zh-CN.md)。服务器密钥、用户反馈和线上分享存档由部署环境管理。

## 可以做什么

- 在无限画布中组合物质、建筑、生产过程和计算边界
- 自动结算生产链的输入、输出、数量与功率
- 点击连线查看数据、公式和完整计算过程
- 处理部分复制人、植物、小动物、温度、热量和电力场景
- 在设置中独立选择流量时间单位（周期 / s）、热量单位（MDTU / kDTU）和温度单位（°C / °F / K），默认周期、MDTU 和 °C；显示与输入同步换算，偏好保存在本机，不改写画布原始单位与计算结果
- 组装《眼冒金星》火箭，计算每周期推进资源、巡航速度、装载航程与等效续航，并检查高度和模块构型
- 用有方向和优先级的运输连接共享资源；同池没有送入端时自动输入，有送入端（含零流量）则只用图内供给，不自动外排；本地固定值、温度和平衡断点独立设置
- 导入、导出 JSON 存档，导出或复制带水印的 PNG
- 生成有时效的画布分享链接
- 提交文字、截图，并自行选择是否附带画布存档的测试反馈

覆盖范围仍在持续扩大。计算结果适合辅助规划，不应替代游戏内验证；发现错误时，欢迎附上最小复现画布。

运输规则与旧图迁移见 [`docs/pool-model.md`](docs/pool-model.md)。共享节点版旧图无法明确推断运输方向时，会保留原图并提示选择送入或取出。

火箭组装步骤、巡航工况和数值示例见[火箭计算说明](docs/rocketry.md)。

## 使用文档

每篇文档都有独立链接，可直接复制浏览器地址分享当前篇目。

- [电脑端快速入门](https://onicanvas.com/#docs/quick-start-desktop)
- [手机端快速入门](https://onicanvas.com/#docs/quick-start-mobile)
- [平衡断点](https://onicanvas.com/#docs/balance-breakpoint)
- [不关心的输入输出](https://onicanvas.com/#docs/ignored-ports)

## 本地运行

使用 Node.js 24.12.0（也可以在仓库目录运行 `nvm use`）和 pnpm 11.5.3。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

默认会启动：

- 前端：`http://localhost:5173`
- 本地 API：`http://localhost:8787`

常用命令：

```bash
pnpm typecheck       # TypeScript 类型检查
pnpm test:server     # 后端测试
pnpm check           # 完整项目检查
pnpm build           # 生产构建
pnpm start           # 托管构建结果和 API
```

生产部署与反馈服务配置见 [`docs/feedback-service.md`](docs/feedback-service.md)。

## 目录说明

```text
src/       前端、画布状态、计算模型与求解器
server/    反馈、短链接和静态站点服务
scripts/   数据生成、检查与维护脚本
mod/       从本地游戏环境导出结构化数据的辅助工具
public/    静态资源与游戏相关图标
showcase/  维护者准备公开展示的画布 JSON
docs/      模型研究、部署与项目治理文档
```

准备 B 站公告或视频中的示例画布时，可将导出的 JSON 放入 [`showcase/`](showcase/README.md)。维护者通过验证与发布脚本生成不自动过期的 `/c/` 展示链接；文件不会自动上传，普通分享规则不变。

## 参与贡献

提交代码前请先阅读 [`CONTRIBUTING.md`](CONTRIBUTING.zh-CN.md)。数据修正最好同时给出：

- 对应游戏版本或 DLC；
- 游戏内复现步骤、截图或可靠来源；
- 受影响的节点、公式和期望结果；
- 能稳定复现问题的最小画布。

贡献采用 DCO 签署，不需要单独签署 CLA。安全问题请按 [`SECURITY.md`](SECURITY.md) 私下报告，不要先公开问题细节。

## 开源许可与素材边界

项目原创软件代码以 **GNU Affero General Public License v3.0 only（AGPL-3.0-only）** 发布，完整条款见 [`LICENSE`](LICENSE)。如果你修改后通过网络向他人提供服务，AGPL 第 13 条通常要求你向这些用户提供相应版本的完整源代码。

项目的 AGPL 授权**不涵盖** 仓库中的《缺氧》图标、名称、游戏文本、运行时导出数据、Wiki 衍生内容及包含这些素材的截图。它们仍受各自权利人的条款约束，详见：

- [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.zh-CN.md)：第三方素材范围与再分发风险
- [`DATA_SOURCES.md`](DATA_SOURCES.md)：数据来源、生成方式与校正要求
- [`NOTICE.md`](NOTICE.md)：软件依赖与版权声明

维护者已向 Klei 询问能否在公开源码仓库分发这些资料，目前仍在等待针对该问题的答复。

## 名称与标识

AGPL 允许复制和修改代码，但不授予「缺氧计算画布」「ONI Canvas」、项目 Logo 或 `onicanvas.com` 的品牌使用权。运营独立分支或镜像服务时，请使用不会造成官方来源混淆的名称和标识，并清楚说明其源自本项目。细则见 [`TRADEMARKS.md`](TRADEMARKS.md)。

## 隐私与安全

- [`PRIVACY.md`](PRIVACY.md)：官方站点会处理哪些数据、保存多久，以及用户可做的选择
- [`SECURITY.md`](SECURITY.md)：漏洞报告方式和支持范围
- [`CHANGELOG.md`](CHANGELOG.md)：面向用户的主要版本变化

Copyright (c) 2026 ONI Canvas contributors.
