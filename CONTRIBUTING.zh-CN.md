# 参与贡献

[English](CONTRIBUTING.md) · **简体中文**

感谢你愿意帮助缺氧计算画布（ONI Canvas）完善功能、数据与计算模型！请从 `main` 分支开始，欢迎范围清晰、附带游戏依据、复现步骤与自动检查的小步改动。

在本仓库及社区空间中的所有交流与协作均需遵守[行为准则](CODE_OF_CONDUCT.zh-CN.md)。

## 开始之前

- 功能需求、较大的界面调整或求解器/模型重构，请先创建 [GitHub Issue](https://github.com/jadevo1ce/onicanvas/issues) 或在 [Discussions](https://github.com/jadevo1ce/onicanvas/discussions) 讨论方向；
- 纯文字、错别字或影响范围很小的明确修复可以直接提交 Pull Request；
- **安全漏洞请勿公开提交**，请按 [`SECURITY.zh-CN.md`](SECURITY.zh-CN.md) 私下报告；
- 不要提交密钥、线上反馈、私人画布、构建产物或本机绝对路径（`pnpm check:repo-hygiene` 与 CI 会自动拦截）；
- 不要新增来源不明、无权再分发的游戏素材、游戏 DLL、反编译源码或大段复制的 Wiki 文件。

## 本地开发

在 GitHub 上 Fork 本仓库并克隆到本地，从 `main` 创建你的工作分支。

- **推荐环境：** Node.js `24.12.0`（若使用 nvm，可在仓库根目录通过 [`.nvmrc`](.nvmrc) 运行 `nvm install` / `nvm use`）和 pnpm `11.5.3`
- **最低要求：** Node.js `>= 20`、pnpm `>= 10`（见 [`package.json`](package.json)）

当前 `main` 分支已随版本附带开发与测试所需的游戏数据和素材，克隆后可直接启动：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

浏览器打开 `http://localhost:5173`，本地 API 默认监听 `http://localhost:8787`。

> **新手热身练习：** 运行 `node --import tsx src/i18n/locale.check.ts`，然后在 `src/i18n/locale.ts` 中找到处理 `en_GB` 的规则。

### 按任务快速定位代码与文档

| 改动领域 | 从哪里开始 | 针对性单项验证 |
| --- | --- | --- |
| 界面按钮、文案与中英文翻译 | `src/components/`、`src/i18n/locales/` | `pnpm check:i18n` |
| 计算公式与内核接入 | [计算 Provider](src/calculation/README.md)、[建图和求解](docs/flow-engine.zh-CN.md) | 运行 `pnpm example:electrolyzer` 和涉及的回归用例 |
| 可解释公式与证据链路 | [`src/explain/README.md`](src/explain/README.md) | `node --import tsx src/explain/playerCalculationDocument.check.ts` |
| 存档格式、版本隔离与迁移 | [`src/persistence/README.md`](src/persistence/README.md) | `node --import tsx src/persistence/canvasDocument.check.ts` |
| 有向运输池与平衡断点 | [`docs/pool-model.zh-CN.md`](docs/pool-model.zh-CN.md)、`src/transportGraph.ts` | `node --import tsx src/transportGraph.check.ts` |
| 《眼冒金星》火箭计算 | [`docs/rocketry.zh-CN.md`](docs/rocketry.zh-CN.md)、`src/data/` | `node --import tsx src/solver/rocket.store.check.ts` |
| 反馈、分享与站点托管服务 | `server/`、[`docs/feedback-service.zh-CN.md`](docs/feedback-service.zh-CN.md) | `pnpm test:server` |
| 本地游戏数据导出模组 | [`mod/README.zh-CN.md`](mod/README.zh-CN.md) | 本地执行 `dotnet build` |
| 官方 `/c/` 展示画布 | [`showcase/README.zh-CN.md`](showcase/README.zh-CN.md) | `pnpm exec tsx scripts/prepare-showcases.ts` |

## 验证改动

GitHub Actions（`.github/workflows/checks.yml`）会在推送和向 `main` 提 PR 时自动运行 `pnpm test:server`、`pnpm build` 与 `pnpm check`。提交代码前请在本地运行：

```sh
pnpm typecheck
pnpm test:server
pnpm check
pnpm build
```

- `pnpm check` 包含 TypeScript 类型检查、双语审计（`pnpm check:i18n`）、公开仓库卫生检查（`pnpm check:repo-hygiene`）和全部 `*.check.ts` 回归测试。
- 如果改动仅涉及文档，运行 `pnpm check:repo-hygiene` 并核对改动链接，同时在 PR 中说明跳过了哪些代码检查。
- 如果改动涉及计算公式、Provider 端口或指标，请在同一次 PR 中刷新覆盖基线：

```sh
pnpm coverage:baseline
```

- 涉及界面改动时，请同时验证桌面端与触摸端的主要流程；自动化截图与本地调试产物请勿提交入库。

## 数据与公式修正

数值或机制改动应尽量附带可核验的证据：

1. **游戏版本与 DLC：** 公开构建号、启用的 DLC 与相关设置；
2. **复现材料：** 游戏内复现步骤或最小复现画布；
3. **权威来源：** 官方游戏运行时数据、可重复实测或官方 Wiki 固定修订；
4. **计算对比：** 当前结果、期望结果及中间计算过程；
5. **自动检查：** 能覆盖该规则的 `.check.ts` 断言。

不同来源存在冲突时，请明确记录冲突，不要静默挑选其中一个数字。来源层级与数据生成约定见 [`DATA_SOURCES.zh-CN.md`](DATA_SOURCES.zh-CN.md)。

## 开发原则

- **让计算过程可解释：** 避免只输出无法追溯来源的裸数字或黑盒常量；
- **优先扩展单一权威模型：** 补充现有 Provider / 模型，而不是建立第二套平行实现；
- **保持中英文界面一致：** 同步更新 `src/i18n/locales/zh-CN/` 与 `src/i18n/locales/en/`，并通过 `pnpm check:i18n`；
- **保护用户存档：** 存档结构变更必须兼顾迁移、清晰错误提示和旧版本行为；
- **严格校验后端输入：** 限制请求体大小、校验数据结构，并避免将用户内容当作 HTML 执行；
- **同步更新治理文档：**
  - 新增网络请求或用户数据处理时，同步更新 [`PRIVACY.md`](PRIVACY.md) 与 [`PRIVACY.zh-CN.md`](PRIVACY.zh-CN.md)；
  - 新增第三方依赖或素材时，同步更新 [`NOTICE.md`](NOTICE.md) / [`NOTICE.zh-CN.md`](NOTICE.zh-CN.md) 或 [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.md) / [`THIRD_PARTY_ASSETS.zh-CN.md`](THIRD_PARTY_ASSETS.zh-CN.md)。

## 提交规范、Pull Request 与 DCO

PR 请以 `main` 为目标分支，建议每个提交只处理一个可独立解释的问题。Pull Request 请写明：

- 改动目的与用户可见结果；
- 测试方式与检查结果；
- 数据或公式来源；
- 是否改变存档格式、部署、隐私或授权边界；
- 界面改动前后的对比截图（请直接粘贴在 PR 描述中，不要提交临时捕获产物）。

### 开发者原创声明（DCO）

项目使用 [Developer Certificate of Origin 1.1](DCO.txt)。每个提交都应包含签署行：

```text
Signed-off-by: Your Name <your.email@example.com>
```

使用 Git 的 `-s` 参数可自动添加：

```sh
git commit -s -m "说明本次改动"
```

签署信息会保存在公开 Git 历史中，可在 GitHub 配置隐私邮箱。著作权归各贡献者所有，无需另签 CLA。画布原创贡献默认采用 **`AGPL-3.0-only`**。通用求解器改动请提交到[独立内核仓库](https://github.com/jadevo1ce/rattle-flow-engine)，该仓库的原创代码采用 MIT。上游代码保留原条款。

## 第三方内容

Klei 游戏素材不在项目软件许可范围内。请确保仅提交自己有权贡献的内容，并为新增的第三方素材或依赖记录来源与授权条款；不要在 PR 中提交游戏 DLL、原始资源包、反编译源码或整段搬运的游戏/Wiki 文本。

详见 [`THIRD_PARTY_ASSETS.zh-CN.md`](THIRD_PARTY_ASSETS.zh-CN.md) 与 [`NOTICE.zh-CN.md`](NOTICE.zh-CN.md)。
