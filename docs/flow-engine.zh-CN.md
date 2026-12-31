# ONI Canvas 如何接入 Rattle Flow Engine

[English](flow-engine.md) · [计算内核](https://github.com/jadevo1ce/rattle-flow-engine) · [运行示例](../src/examples/electrolyzer.check.ts) · [原 TypeScript 分支](https://github.com/jadevo1ce/onicanvas/tree/typescript)

ONI Canvas 是 [Rattle Flow Engine](https://github.com/jadevo1ce/rattle-flow-engine) 的完整应用示例。画布知道水、氧气、电解器和游戏内的单位。内核只需要工序、物料、系数和边界条件。两个水节点即使属于同一种物质，也可以有各自的账本。传给内核的标识来自画布节点，物质种类只用于选配方和显示。

## 直接在画布中试用

打开[电解器存档](examples/electrolyzer.canvas.json)，在 GitHub 选择 **Download raw file**。先导出正在编辑的画布，再用「打开」导入下载的文件。开启自动计算即可看到结果。把单位设为 kg/周期，点击水节点，将供给量从 600 改为 300，观察电解器利用率和两种气体的产量。

| 每周期供水 | 氧气产量 | 氢气产量 | 电解器 | 平均功耗 |
| ---: | ---: | ---: | --- | ---: |
| 600 kg | 532.8 kg | 67.2 kg | 1 台，满负荷 | 120 W |
| 300 kg | 266.4 kg | 33.6 kg | 1 台，利用率 50% | 60 W |

一个周期是 600 秒。半负荷时求解得到的连续规模是 0.5，画布显示的建造数量仍是 1 台。下面的程序会分别检查这两种工况，并重新导入这份存档核对初始值。

## 用一台电解器走完计算流程

在仓库根目录使用 Node 24.12.0、pnpm 11.5.3 运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm example:electrolyzer
```

[示例程序](../src/examples/electrolyzer.check.ts)在独立进程中创建一个氧气节点，为它选择电解器作为来源。画布据此加入水和氢气节点。示例关闭编辑时的自动求解，方便单独观察建图和求解。运行它不会访问浏览器中保存的画布。

| 物料 | 每台配方净速率（克/秒） | 内核边界回执（克/秒） | 展示给用户 |
| --- | ---: | ---: | --- |
| 水 | −1000 | +1000 | 输入 1000 |
| 氧气 | +888 | −888 | 输出 888 |
| 氢气 | +112 | −112 | 输出 112 |

配方看工序，产出为正。边界看整张图，外界补入为正。界面把固定值 `-1000` 解释成提供 1,000 克/秒的水，适配层据此建立输入上限、方向和优先使用条件。这个例子恰好用完供水。一旦下游无法接收全部供给，画布还要说明未利用的部分。

示例在同一张图上把水的固定值改成 `-500` 再算一次。此时设备连续运行规模为 0.5，氧气和氢气分别为 444 和 56 克/秒。两次计算都核对设备规模、流量是否确定、质量守恒和三个精确分数。

## 从画布到结果

1. [配方与证据](../src/calculation/README.md)根据用户设置、原始配方和单位建立每个端口的速率，保留精确输入的来源。
2. [建图适配器](../src/calculation/integration/store-bridge.ts)的 `storeToLinear` 将节点和连线翻译成工序、配方及边界。它区分拓扑问题、物料平衡断点、全部处理与普通余量，不会把断点当成物理断线。
3. [求解 Worker](../src/calculation/worker/solveGraph.worker.ts)负责隔离一次画布会话的运行时。[应用入口](../src/store.ts)中的 `solveGraph` 用公开包的 `solve` 处理流量，并通过 `solveProperties` 处理属性关系。显示单位和游戏规则留在应用中。
4. 先看求解状态，再看冲突和暂不可用的分量。预算耗尽或缺少证据只能说明本次未完成。结果中每项还要检查 `determined`。精确回执以返回的测量对象为键，复制数据前应先读取。只有互不依赖的分量可以独立展示。

## 自动核验和性能复测

直接使用 `solve(graph)`，需要时再传入预算与运行时。版本 1 保留旧布尔字段 `exactVerification`，两个取值都执行相同的核验。建模时请保留配方与固定值的原始数量。显示值可能抹掉跨越整数边界的微小差别。

运行 `node --import tsx scripts/benchmark-flow.mjs 5` 可预热一轮，再对每个场景采样五次。命令后可追加 `arbor water crop twin` 等名称以缩小范围。[复测脚本](../scripts/benchmark-flow.mjs) 按正式 Worker 的方式启动内核，分别测量首次计算、改量和原样重算，不计读文件、界面渲染和线程通信时间。请同时比较完成状态、核验结果和搜索开销。蔗糖样例特意修改固定服务次数，可能出现约束冲突。摘要用于检查同一画布原样重算时的结果一致性。跨版本比较请保持夹具与导入顺序一致，自动补齐的端口编号可能随导入次序变化。

页面和模块 Worker 共用一份内核文件和一份数据文件，各自保留独立的运行状态。构建时核对安装包指纹并检查共用文件逐字节一致。

## 切换分支与存档

两个版本都使用 v18 画布文件。同一网站下，TypeScript 版写入 `oni-canvas-v22`。`main` 首次启动时可以读取旧副本，之后把改动写入 `oni-canvas-v23`。两边的编辑不会自动合并。切换前请导出要保留的画布，在另一版本备份现有画布后再导入。

## 维护依赖

`main` 使用[公开发行包](https://github.com/jadevo1ce/rattle-flow-engine/releases/tag/v0.6.3)。[依赖声明](../package.json)锁定下载地址，[锁文件](../pnpm-lock.yaml)校验压缩包，[构建配置](../vite.config.ts)再按[发行指纹](../vendor/rattle-flow-engine.json)检查本地入口与许可。网页和 Worker 使用同一份包，运行时不再下载求解程序。

升级时在项目根目录运行 `pnpm add`，参数使用新版本的 GitHub Release 压缩包地址。将相应 Git 标签的 `release.json` 复制为 `vendor/rattle-flow-engine.json`。在新目录冻结安装，运行 `pnpm example:electrolyzer`、`pnpm check`、`pnpm test:server` 和 `pnpm build`。检查构建产物中的 `dist/licenses/`，连同网页和 Worker 一起分发。

`src/solver/` 保留画布回归、测试数据与 HiGHS 对照工具。少数白盒测试通过 `@engine-test/` 检查已安装包随附的源码。产品构建会拒绝把这些模块或 HiGHS 打进应用。通用算法和证明在[独立仓库](https://github.com/jadevo1ce/rattle-flow-engine)维护，历史 TypeScript 实现见 [typescript](https://github.com/jadevo1ce/onicanvas/tree/typescript)。
