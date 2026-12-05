# 参与贡献

[English](CONTRIBUTING.md) · **简体中文**

感谢你愿意帮助缺氧计算画布完善功能、数据和计算模型。项目目前处于测试期，优先接受能够说明游戏依据、复现方式和影响范围的小而清晰的改动。

## 开始之前

- 功能需求、较大的界面调整或模型重构，请先创建 Issue 讨论方向；
- 纯文字、明显错别字或范围很小的修正可以直接提交；
- 安全漏洞不要公开提交，按 [`SECURITY.md`](SECURITY.md) 报告；
- 不要提交密钥、线上反馈、私人画布、构建产物或本地绝对路径；
- 不要新增来源不明、无权再分发的游戏素材、反编译源码或 Wiki 文件。

## 数据与公式修正

数值改动应尽量包含以下证据：

1. 游戏版本、DLC 和相关设置；
2. 游戏内复现步骤或最小画布；
3. 官方游戏数据、运行时行为、官方 Wiki 固定修订，或可重复实测；
4. 当前结果、期望结果和中间计算过程；
5. 能覆盖该规则的自动检查。

不同来源冲突时，优先记录冲突，不要静默挑选一个数字。来源层级与数据生成约定见 [`DATA_SOURCES.md`](DATA_SOURCES.md)。

## 本地开发

从 `main` 创建自己的工作分支。使用 Node.js 24.12.0 和 pnpm 11.5.3。若使用 nvm，可在仓库根目录执行 `nvm install`。开发或运行测试所需的游戏输入已随本版本提供。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

浏览器打开 `http://localhost:5173`，API 默认在 `http://localhost:8787`。新贡献者可以先选与改动相关的入口。

| 改动 | 从哪里开始 | 如何单独验证 |
| --- | --- | --- |
| 按钮、文字和语言选择 | `src/components/`、`src/i18n/locales/` | `pnpm check:i18n` |
| 计算公式 | [计算模型](src/calculation/README.md)、`src/solver/` | 例如 `node --import tsx src/calculation/providers/steamTurbine.check.ts` |
| 反馈、分享与网站服务 | `server/` | `pnpm test:server` |

一个适合熟悉项目的小练习是运行 `node --import tsx src/i18n/locale.check.ts`，然后在 `src/i18n/locale.ts` 里找到处理 `en_GB` 的规则。提交 PR 时选择 `main` 为目标分支。

提交代码前运行：

```bash
pnpm typecheck
pnpm test:server
pnpm check
pnpm build
```

如果改动只涉及文档，可以说明跳过了哪些与代码无关的检查。涉及界面时，请同时验证桌面端与触摸端的主要流程；自动化截图和本地调试产物不要提交。

## 改动原则

- 让计算过程可解释，避免只给出无法追溯来源的最终数字；
- 优先补充现有模型，而不是建立第二套平行实现；
- 存档结构变更必须考虑迁移、失败提示和旧版本行为；
- 后端输入必须限制大小、验证结构，并避免把用户内容当作 HTML 执行；
- 新增网络请求或用户数据处理时，同步更新 [`PRIVACY.md`](PRIVACY.md)；
- 新增第三方依赖或素材时，同步更新 [`NOTICE.md`](NOTICE.md) 或 [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.zh-CN.md)。

## 提交与 Pull Request

建议一个提交只处理一个可以独立解释的问题。Pull Request 请写明：

- 改动目的与用户可见结果；
- 测试方式和结果；
- 数据或素材来源；
- 是否改变存档、隐私、部署或授权边界；
- 界面改动前后的截图（如适用）。

项目使用 [Developer Certificate of Origin 1.1](DCO.txt)。每个提交都应包含签署行：

```text
Signed-off-by: Your Name <your.email@example.com>
```

Git 可以自动添加：

```bash
git commit -s
```

签署表示你有权按相关文件标明的许可提交这些内容。签署信息会随公开 Git 历史长期保存；如果不希望公开私人邮箱，可以先在代码托管平台配置隐私邮箱。

除文件另有明确说明外，贡献以与项目相同的 AGPL-3.0-only 许可进入项目，不要求转让著作权，也不要求签署 CLA。

## 第三方内容

提交者必须确认自己有权提交改动。请特别注意：

- Klei 的图标、游戏文本和其他素材不因出现在本仓库中就变成 AGPL 内容；
- 不接受完整游戏 DLL、原始资源包、反编译源码或从付费内容中复制的大段表达；
- Wiki 的文字许可不当然覆盖页面中的游戏图片；
- 必要的短引用应保留链接、页面修订或获取日期，并控制在说明问题所需范围内。

详见 [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.zh-CN.md)。
