# 依赖与版权声明

[English](NOTICE.md) · **简体中文**

Copyright (c) 2026 ONI Canvas contributors.

ONI Canvas 画布应用采用 GNU Affero General Public License version 3 only（`AGPL-3.0-only`）许可。完整条款见 [`LICENSE`](LICENSE)。

软件代码中引用了游戏标识与模型参数，本仓库同时附带应用运行所需的游戏图像、文本、导出数据与截图，其权利仍归各自权利人所有，不在 AGPL 授权范围内。详见 [`THIRD_PARTY_ASSETS.zh-CN.md`](THIRD_PARTY_ASSETS.zh-CN.md) 与 [`DATA_SOURCES.zh-CN.md`](DATA_SOURCES.zh-CN.md)。

## 直接 JavaScript 依赖

项目当前使用以下直接依赖，均以其各自原始许可证与版权声明为准：

| 包名 | 用途 | 许可证 |
| --- | --- | --- |
| [`rattle-flow-engine`](https://github.com/jadevo1ce/rattle-flow-engine) | 计算内核 | 原创代码采用 MIT，上游组件保留 Apache-2.0 等条款 |
| `@xyflow/react` | 画布图编辑界面 | MIT |
| `highs` / HiGHS | 仅用于隔离的求解器对照测试（WebAssembly） | MIT；[随包声明](public/licenses/highs.txt) |
| `html-to-image` | PNG 导出与剪贴板图像渲染 | MIT |
| `i18next`、`react-i18next` | 国际化运行时与 React 绑定 | MIT |
| `nodemailer` | 可选反馈邮件通知 | MIT-0 |
| `react`、`react-dom` | 前端 UI 运行时 | MIT |
| `zustand` | 应用状态管理 | MIT |
| `@tailwindcss/vite`、`tailwindcss` | CSS 样式工具链 | MIT |
| `@vitejs/plugin-react`、`vite` | 前端构建工具链 | MIT |
| `exceljs` | 本地数据表格工具 | MIT |
| `js-yaml` | YAML 解析与生成 | MIT |
| `sharp` | 本地图像处理 | Apache-2.0 |
| `tsx` | TypeScript 脚本运行器 | MIT |
| `typescript` | TypeScript 编译器 | Apache-2.0 |

类型声明包（`@types/*`）由各自作者独立授权，主要采用 MIT 许可。传递依赖可能采用 MIT、ISC、BSD、Apache-2.0、MPL-2.0、LGPL-3.0-or-later、CC-BY-4.0 或其他许可证。可通过锁文件生成当前已安装依赖的完整许可清单：

```sh
pnpm licenses list
```

分发构建产物时，请保留实际包含版本所要求的全部版权与许可声明。权威版本清单以 `package.json` 与 `pnpm-lock.yaml` 为准；本摘要不能替代上游许可证原文。

## Rattle 计算内核

[独立计算内核](https://github.com/jadevo1ce/rattle-flow-engine)的原创代码采用 [MIT](https://github.com/jadevo1ce/rattle-flow-engine/blob/v0.6.2/LICENSE)。内核包附有授权全文、[模块导出表修改说明](https://github.com/jadevo1ce/rattle-flow-engine/blob/v0.6.2/NOTICE.md)、Apache-2.0 许可和上游声明。分发网页和 Worker 时请一并保留 `dist/licenses/` 中对应版本的文本。该授权不覆盖画布和游戏素材。
