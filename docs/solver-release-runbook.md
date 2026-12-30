# 求解器优化发布与回退

> 这份记录适用于缓存 v19 的历史版本。当前 `main` 的内核依赖和缓存迁移见[接入与存档说明](flow-engine.zh-CN.md)。请勿用下方的历史版本号或清单发布当前分支。

本轮在已发布的计算器基础上整理平衡断点／全部处理说明、放大查看，并统一末端节点按跟随连接处理。
当前文件版本为 18、浏览器缓存版本为 19，使用独立键 `oni-canvas-v19`，个人系统模板为 schema 7。
数量关联实验已暂停，仅保留在实验分支；不能为降低版本号而丢弃实验缓存或个人模板。
包含历史格式迁移，不能沿用“只更换文档、无需迁移”的发布假设。
发布使用已验证源码对应的构建产物，不在切换时重新构建。

## 本轮基线

2026-11-04 只读核对的线上程序为 `20261103-remove-ignored-0d94c5e`，源码为 `0d94c5e`，
文件 v17、缓存 v18、个人系统 schema 6。它包含 `f452cc8` 的单位显示设置和 `0d94c5e` 的菜单调整；
准备新包时必须保留这些已上线变更，不能直接拿更早的 `d5c4639` 工作分支覆盖线上。
实际部署前仍须重新检查 `current`、源码与资源清单；现场若变化，重新确定基线及回退目标。

## 存档升级与回退前提

- 升级时保留历史文件和分享快照；默认处理方式与退休的运行上限会按当前规则迁移，不能要求跨规则的所有旧计算值不变。
- 首次升级只读取旧存档，完成校验和迁移后写入新版自己的键，不删除或覆盖旧键。已有新版副本时始终以它为准；旧标签页继续编辑只改变旧副本。新旧编辑分别保留，不自动合并，也不把新版处理规则倒译成旧版。
- 只在启动时检查版本不足以保护存档。旧标签页继续写 `oni-canvas-v18`，新版只写 `oni-canvas-v19`；不得让仍打开的旧页面覆盖新版副本。回退后读取旧副本，重新升级恢复新版副本。
- **回退使用本次线上完整包派生的兼容包。** 保留原始线上包不动，另建回退目录，保留版本隔离和未来缓存保护，加入 v17/v18 普通分享上传兼容及暂停实验拒绝规则，再合并新旧资源。这样回退期间仍打开的新页面可以保存和分享，历史快照不被改写。旧前端不能读取 v18 文件时应明确提示版本不支持，不能降级字段后继续计算。
- `20261102-calculator-protected-rollback` 和 [`rollback-compatibility.patch`](research/calculator-optimization/rollback-compatibility.patch) 是上次针对 10 月旧站点的历史产物，不是本次回退目标；不要重新套用到 `0d94c5e`。
- 遇到历史遗留的“新格式写在旧键”时，兼容回退包保留原始字节并进入内存空画布。正常的分键升级则打开旧版自己的画布；重新升级恢复新版副本。存储空间不足时保留旧原文，提示当前编辑只能在内存中保留并应导出。
- 演练“旧版保存 → 新版改量/处理方式 → 旧标签页继续编辑 → 兼容包回退 → 新版恢复”，核对两份存档、个人系统、计算结果及同版本内的往返。服务端分享快照放在共用的隔离数据目录，验证切换不改变任何已保存的快照。

历史演练：2026-10-31 在服务器隔离端口验证过上一轮升级与回退，详见[记录](research/calculator-optimization/results/live-rollback-validation.json)。该记录不能替代本轮新基线、v18/v19 存档和版本化文档的验证。

## 发布前

1. 验证发布包的 SHA-256、源码提交和 `release-manifest.json`。构建资源清单必须匹配。
2. 在新的 `/opt/oni-canvas/releases/<版本>` 目录解包，在该目录执行
   `pnpm install --prod --frozen-lockfile`。使用 Node 20 或更高版本；不要上传本机的 `node_modules`。
3. 记录 `readlink -f /opt/oni-canvas/current` 的完整结果，保留该目录作为原始基线；按上节准备并验证带缓存保护的回退包，记录其完整目录作为本次回退目标。
   不覆盖原始目录，不修改 `/etc/oni-canvas.env`，不把反馈、分享或展示数据放进版本目录。
4. 使用既有备份流程备份 `/var/lib/oni-canvas/feedback` 及环境中另行配置的数据目录。
   这次回退只切换程序，不还原持久化数据，避免覆盖发布期间新写入的用户内容。
5. 发布新程序前，先将新旧版本的不可变资源和随附许可证合并到两个版本的 `dist/assets`、`dist/licenses`，并双向保留 `dist/docs/static-ui/releases/<内容指纹>/` 的文档快照。
   旧页面可能在取消后重建旧 Worker；回退后，已打开的新页面也可能重建新 Worker。

以下命令中的两个目录必须替换为现场记录的真实路径；`PREVIOUS` 必须是已验证的保护回退包：

```sh
node scripts/prepare-release-assets.mjs /opt/oni-canvas/releases/PREVIOUS /opt/oni-canvas/releases/CANDIDATE --check
node scripts/prepare-release-assets.mjs /opt/oni-canvas/releases/PREVIOUS /opt/oni-canvas/releases/CANDIDATE
```

该操作只添加缺失的资源、许可证和版本化文档，不改首页或固定地址文档、服务端、配置或数据；同名资源内容不一致时立即拒绝。
新增列表中的路径相对于 `dist/`。会随版本改变的资源应由构建打包或生成内容指纹，不能在公共固定地址替换内容；两枚断点端口 SVG 已随页面打包，保留旧公开地址给旧页使用。
文档快照位于旧服务端允许 iframe 的 `/docs/static-ui/` 范围内，快照里的图片、样式和下载例图同属版本目录。不能仅给固定 `/docs/` 地址加查询参数，也不能把新版内容覆盖到旧版同名文档上。
不要清理旧资源，也不要覆盖带内容指纹的文件。合并后再运行检查应显示两个新增列表均为空。

## 切换与验收

在 Linux 服务器上执行。若已有 `current.next`，先检查其来源，不覆盖不明的临时指针。

```sh
sudo ln -s /opt/oni-canvas/releases/CANDIDATE /opt/oni-canvas/current.next
sudo mv -T /opt/oni-canvas/current.next /opt/oni-canvas/current
sudo systemctl restart oni-canvas
sudo systemctl is-active --quiet oni-canvas
node /opt/oni-canvas/current/scripts/verify-release.mjs /opt/oni-canvas/current http://127.0.0.1:8787
node /opt/oni-canvas/current/scripts/verify-release.mjs /opt/oni-canvas/current https://onicanvas.com
```

先验源站，再验公网/CDN；验证器检查健康接口、首页、`/c/burger` 的 HTML、所有构建资源的
完整内容、JavaScript/Wasm 类型、缓存头、随附许可证和版本化文档，防止缺失 Worker 或文档被 HTML 回退的 HTTP 200 掩盖。
HTML 应重新验证缓存，API 不缓存；若 CDN 返回旧 HTML，只刷新 HTML 路径，保留不可变资源。

最后用真实浏览器直接打开 `/c/burger`，确认冷求解为确定解且没有冲突/未完成状态；
修改人数、撤销重做、取消重启各一次，并检查普通刷新、强制刷新及发布前已经打开的页面。
旧页面、新页面分别新建分享，核对服务器保存的实际版本；在升级和回退两个方向中打开文档、放大例图、下载例图，并核对主题／语言切换和返回行为。
此处是部署后的验收，本地检查不能替代公网/CDN 验收。

## 立即回退

若健康检查失败、资源内容不匹配、Worker 报错，或同输入的完整求解结果与验证基准不同，
停止扩大使用并切回发布前记录的目录。性能需在相同设备和输入上比较，不能以不同设备的
单次耗时判定回归。

```sh
sudo ln -s /opt/oni-canvas/releases/PREVIOUS /opt/oni-canvas/current.next
sudo mv -T /opt/oni-canvas/current.next /opt/oni-canvas/current
sudo systemctl restart oni-canvas
sudo systemctl is-active --quiet oni-canvas
node /opt/oni-canvas/releases/CANDIDATE/scripts/verify-release.mjs /opt/oni-canvas/current http://127.0.0.1:8787
node /opt/oni-canvas/releases/CANDIDATE/scripts/verify-release.mjs /opt/oni-canvas/current https://onicanvas.com
```

保留两个版本的资源合集，随后重做浏览器验收。回退不删除用户存档、反馈或展示历史。
回退目标必须带更高版本缓存保护、v17/v18 分享兼容、Wasm 响应类型和文档快照资源；原始线上包作为源码和资源基线保留。
准备包与本地演练不代表已上线。实际发布时仍须在备份后切换，并执行源站、公网/CDN 和浏览器验收；已核对的线上包若发生变化，必须重新确定基线。
