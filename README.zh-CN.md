# 缺氧计算画布（ONI Canvas）

[English](README.md) · **简体中文**

[![在线体验](https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E4%BD%93%E9%AA%8C-onicanvas.com-0ea5e9?style=flat-square)](https://onicanvas.com/)
[![开源许可: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-blue?style=flat-square)](LICENSE)
[![界面语言](https://img.shields.io/badge/%E7%95%8C%E9%9D%A2-English_%7C_%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-10b981?style=flat-square)](https://onicanvas.com/)
[![发布快照](https://img.shields.io/badge/%E5%BF%AB%E7%85%A7-20261124--u60--b6fab52-64748b?style=flat-square)](CHANGELOG.zh-CN.md)

**缺氧计算画布（ONI Canvas）** 是一个面向《缺氧》（*Oxygen Not Included*）玩家的开源可视化生产链计算工具。在无限画布上自由组合建筑、物质、复制人、植物、小动物、热力连接与火箭，即可自动求解全链路的物质、热量与电力收支——点击任意一条连线，还能直接查看背后的完整公式与推导过程。

- **在线体验：** <https://onicanvas.com/> *（支持简体中文与英文界面）*
- **当前状态：** 公开测试版，游戏数据、公式、存档格式与界面仍在持续迭代
- **参与开发：** 直接从 [`main`](https://github.com/jadevo1ce/onicanvas) 开始，仓库已随本发布版附带开发与测试所需的游戏数据及素材
- **反馈与交流：** 网站右上角「反馈与交流」、[GitHub Issues](https://github.com/jadevo1ce/onicanvas/issues) 或 [GitHub Discussions](https://github.com/jadevo1ce/onicanvas/discussions)

> 本项目是玩家独立开发的非官方开源工具，与 Klei Entertainment 没有关联，也未获得其认可或背书。《缺氧》名称、游戏内容及相关素材的权利归其各自权利人所有。

## 在线示例

点击下方链接可直接打开官方示例画布（访客的所有编辑均只保存在本地副本中）：

| 示例画布 | 展示场景 | 在线打开 |
| --- | --- | --- |
| **霸王鹦养殖** | 小动物养殖、闭环物料循环与平衡断点 | [onicanvas.com/c/raptor](https://onicanvas.com/c/raptor) |
| **五调谐火山** | 地质调谐、热交换、蒸汽涡轮与发电结算 | [onicanvas.com/c/volcano](https://onicanvas.com/c/volcano) |
| **原油裂化** | 多级石化/酸气裂化链路与热力平衡 | [onicanvas.com/c/oil](https://onicanvas.com/c/oil) |
| **汉堡星舰** | 端到端食物生产链与《眼冒金星》火箭组合 | [onicanvas.com/c/burger](https://onicanvas.com/c/burger) |

## 核心功能

- **可视化画布与全链路求解：** 在无限画布中组合物质、建筑与生产过程，设置供需边界或固定数量，自动计算整条生产链的流量、建筑台数与功率。
- **可解释计算过程：** 点击任意连线即可查看实时公式链路、单位换算、游戏原始事实与求解约束，告别黑盒数字。
- **丰富的《缺氧》机制建模：** 支持复制人、植物、小动物、人力/维护、温度、热量传递与电力等常见游戏交互。
- **灵活单位切换：** 独立切换流量时间单位（周期 / 秒）、热量单位（MDTU / kDTU）和温度单位（°C / °F / K）；偏好保存在本机，不改写画布原始数据。
- **《眼冒金星》火箭计算：** 组装火箭构型、校验高度与模块规则，并计算每周期推进资源、巡航速度、装载航程与等效续航。详见[火箭计算说明](docs/rocketry.zh-CN.md)。
- **有向运输池与平衡断点：** 通过带方向（送入 / 取出）和优先级的运输频道跨区域共享物料，并支持在节点上独立配置固定边界和平衡断点。详见[运输与迁移说明](docs/pool-model.zh-CN.md)。
- **可折叠复用子系统：** 将复杂子图折叠为可复用的自定义系统，并对外暴露清晰的公共接口。
- **导入导出与分享：** 支持导入/导出 JSON 存档、导出或复制带水印的 PNG、生成有时效的分享链接，以及在站内提交附带截图与可选画布存档的反馈。

> 计算结果适合辅助规划，不应替代游戏内实测验证。如果发现某条公式或数值有误，欢迎附上最小复现画布帮助我们快速排查。

## 使用文档

站内每篇使用文档都有独立链接，可直接复制地址分享：

- [电脑端快速入门](https://onicanvas.com/#docs/quick-start-desktop)
- [手机端快速入门](https://onicanvas.com/#docs/quick-start-mobile)
- [平衡断点](https://onicanvas.com/#docs/balance-breakpoint)
- [不关心的输入输出](https://onicanvas.com/#docs/ignored-ports)

## 技术栈与架构亮点

- **前端框架：** React 19、TypeScript、Tailwind CSS v4、Zustand 与 `@xyflow/react`（React Flow）
- **求解与可解释引擎：** Web Worker 异步运行的图守恒与整数台数求解器，支持 [HiGHS](https://highs.dev/) WebAssembly 稀疏线性规划加速，以及统一数据源的计算证据链路（`src/calculation/`、`src/explain/`）
- **双语国际化：** 基于 `i18next` / `react-i18next` 的完整简体中文与英文界面，配套自动化语言包覆盖审计
- **轻量服务端：** 无额外重型框架的 Node.js 服务（`server/`），提供静态托管、`/s/` 临时分享、`/c/` 展示画布与可选站内反馈服务

## 本地运行

推荐使用 Node.js `24.12.0`（可在仓库根目录通过 [`.nvmrc`](.nvmrc) 运行 `nvm use`）和 pnpm `11.5.3`（[`package.json`](package.json) 最低要求：Node `>= 20`、pnpm `>= 10`）。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 默认同时启动：

- 前端（Vite）：`http://localhost:5173`
- 本地 API 服务：`http://localhost:8787`

### 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 同时启动前端开发服务器与本地 API |
| `pnpm typecheck` | 运行 TypeScript 类型检查 |
| `pnpm test:server` | 运行后端单元测试与集成测试 |
| `pnpm check:i18n` | 审计中英文语言包一致性与运行时可见文本 |
| `pnpm check:repo-hygiene` | 运行公开仓库卫生检查 |
| `pnpm check` | 运行类型检查、国际化审计、仓库卫生及全部 `*.check.ts` 回归 |
| `pnpm build` | 构建生产前端产物 |
| `pnpm start` | 启动生产托管与 API 服务 |

## 部署服务器对应的版本

`main` 的初始快照复现线上生产发布 `20261124-u60-b6fab52`（原始源码提交 `b6fab525f642b04c3754f1c14ccc9dbc8c562ebc`），包含该版本使用的游戏图标、教程资源、数据目录与本地化文件。

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/check-production-build.mjs
pnpm start
```

- 生产服务默认监听端口 `8787`，健康检查地址为 `GET /api/health`。
- `scripts/check-production-build.mjs` 会对照 [`release/production.json`](release/production.json) 逐项校验全部 1,936 个前端构建产物、13 个服务端/依赖/许可文件，以及 2 个公开仓库元数据文件（`package.json` 与 `THIRD_PARTY_ASSETS.md`）。该命令用于复现基线版本，功能分支的构建产物可以发生变化。
- 新环境的后台登录、邮件通知、持久化目录、反向代理与 CDN 配置见 [`docs/feedback-service.zh-CN.md`](docs/feedback-service.zh-CN.md)。
- 已有站点升级版本时保留旧客户端资源与存档的切换/回退流程见 [`docs/solver-release-runbook.md`](docs/solver-release-runbook.md)。

## 目录说明

```text
src/        前端界面、画布状态、计算 Provider、可解释框架与求解器
server/     静态托管、临时分享链接、展示画布与反馈 API
scripts/    数据提取、自动化检查、国际化审计与发布校验脚本
mod/        从本地游戏安装导出结构化数据的《缺氧》辅助模组
public/     静态资源、交互教程与游戏图标
showcase/   维护者整理的 `/c/` 官方展示画布 JSON
docs/       计算模型说明、部署指南与发布回退手册
deploy/     参考 Nginx 与 systemd 部署配置
release/    生产快照哈希清单与 Tailwind 样式候选清单
```

## 参与贡献与社区

欢迎任何形式的参与——无论是提交 Bug、核对游戏公式、润色中英文翻译，还是提交求解器与前端代码。

- 提交代码前请阅读 [`CONTRIBUTING.zh-CN.md`](CONTRIBUTING.zh-CN.md)。
- 参与讨论与协作请遵守 [`CODE_OF_CONDUCT.zh-CN.md`](CODE_OF_CONDUCT.zh-CN.md)。
- 提交采用 [Developer Certificate of Origin（DCO 1.1）](DCO.txt) 签署（使用 `git commit -s`），无需额外签署 CLA。

### 社区与反馈渠道

- **站内反馈：** <https://onicanvas.com/> 右上角「反馈与交流」
- **GitHub：** [Issues](https://github.com/jadevo1ce/onicanvas/issues)（Bug 报告、数据纠错、功能建议）· [Discussions](https://github.com/jadevo1ce/onicanvas/discussions)（问答与画布交流）
- **B 站：** [开发者专栏](https://www.bilibili.com/read/readlist/rl1087225) · [反馈置顶动态](https://www.bilibili.com/opus/1242656410972454920)

## 开源许可、素材边界与品牌说明

### 软件许可

本项目原创软件代码以 **GNU Affero General Public License v3.0 only（`AGPL-3.0-only`）** 发布。如果你修改软件并通过网络向他人提供服务，AGPL 第 13 条通常要求你向这些用户提供对应版本的完整源代码。完整条款见 [`LICENSE`](LICENSE)。

### 第三方游戏素材与数据

《缺氧》图标、名称、游戏文本、官方本地化、运行时导出数据、Wiki 衍生内容及包含这些素材的截图仍受各自权利人条款约束，**不在**本项目的 AGPL 授权范围内。维护者已就公开仓库中分发这些素材向 Klei Entertainment 询问，目前仍在等待实质性回复。

- [`THIRD_PARTY_ASSETS.zh-CN.md`](THIRD_PARTY_ASSETS.zh-CN.md)：第三方素材范围、来源记录与待确认授权说明
- [`DATA_SOURCES.zh-CN.md`](DATA_SOURCES.zh-CN.md)：数据来源层级、生成方式与校正要求
- [`NOTICE.zh-CN.md`](NOTICE.zh-CN.md)：直接软件依赖与版权声明

### 名称与标识

AGPL 允许复制、修改和再分发代码，但不授予 **「缺氧计算画布」**、**「ONI Canvas」**、项目 Logo 或 `onicanvas.com` 的品牌使用权。若公开运营独立分支或镜像服务，请使用能清晰区分来源的名称与标识，并注明源自本项目。细则见 [`TRADEMARKS.zh-CN.md`](TRADEMARKS.zh-CN.md)。

## 隐私、安全与更新日志

- [`PRIVACY.zh-CN.md`](PRIVACY.zh-CN.md)：官方站点的数据处理、保留周期与用户选择
- [`SECURITY.zh-CN.md`](SECURITY.zh-CN.md)：支持范围与私下报告安全漏洞的方式
- [`CHANGELOG.zh-CN.md`](CHANGELOG.zh-CN.md)：面向用户的主要变化与快照记录

---

Copyright (c) 2026 ONI Canvas contributors.
