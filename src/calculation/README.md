# 统一计算 Provider

计算 Provider 是过程数值的统一证据与规范系数来源。业务模型在一次求值中返回
`ProcessCalculationBundle`；画布端口直接投影 Bundle，求解器会按稳定端口拓扑
自动替换为 Bundle recipe，解释面板只读取同一份证据。

领域函数可以作为差分 oracle 和特殊拓扑生成器，但它们不得被解释层自动标成
原生证据。只有 Provider 声明了与真实拓扑相同的 recipe 拆分后，求解器才会采用
其系数；同一拓扑出现多个不同系数时会拒绝猜测。

## 强制约束

- 动态端口不能返回裸 `number`；必须使用 `CalculatedQuantity`。
- `ExplainedPort.playerValue` 是玩家审查的单位量，`solverCoefficient` 是求解器标准系数；二者之间的换算也必须有证据。
- 固定游戏数据可以使用 `direct`；任何派生、条件、取整或单位换算必须使用 `formula`。
- 暂未补齐的推导只能由 `partial / tracked-debt` Provider 使用 `unexplained`，并填写原因、负责人和截止阶段。
- 每个端口使用稳定 `portKey`，不能只依靠材料 ID 和方向猜测身份。
- Trace、Bundle、边标签和求解结果均为运行时数据，不进入画布存档。
- Provider 必须声明 `manifest`；`native-only` 运行时不得产生 `unexplained`，部分迁移必须精确列出允许的债务原因码。
- 边上的玩家数值与求解系数分离；所有设备流量通过 `projectPlayerFlowValue` 统一投影为“每周期·每台/株/只”。
- 画布只持久化 `{providerId, providerVersion, portKey}` 等稳定引用，不得持久化数值或 Trace。
- `normalize` 必须幂等；运行时会再次归一化并比较指纹，避免场景与实际配置产生不同语义。
- `display.unitId` 必须与 `playerValue` 同维度，单位标签不能掩盖量纲错误。
- `static-recipe` 只能接受显式审查白名单；新增过程如果没有领域 Provider，会在目录构建时失败。

## 数据流

目录中的植物水肥、环境气体需求统一使用 `data/planningPrecision.ts` 的规划精度：
原始 g/s → kg/周期 → **7 位有效数字** → g/s，再应用变异、野生和生长占比倍率。
这是显式的规划模型取整，单次相对变化约不超过 0.00005%，不声称恢复游戏源码的精确值。
原始 JSON 不修改；公式保留原始事实、单位转换、取整和后续倍率，玩家值、边与求解系数共用此结果。
已有明确周期事实（如冰霜小麦水肥）继续使用该事实，不重复取整。

此规则不适用于用户固定量/容量、整数数量、热学参数，也不用于事后抹平求解残差。
其他领域的显式配方和周期公式保持现有精度，不对其最终 g/s 系数统一截断；后续接入新的
近似目录流量时，应在对应 Provider 的源数据入口显式使用相同规则并保留公式证据。
精确认证检查的是这套声明过精度的模型；物料方向、缺料和容量约束仍须成立。
来源重放仅对公式中的显式 `round` 做有理数取整，半步临界处若与浮点求值不一致则拒绝认证，
不会把显示保留两位小数当成模型精度。

```text
Process + config + graph context
              ↓
      CalculationProvider
              ↓
   ProcessCalculationBundle
      ├─ visiblePorts → 画布
      ├─ recipes      → 求解器
      ├─ metrics      → 节点指标
      └─ evidence     → 边审查/Markdown/CI
```

## 接入方式

1. 先为过程绑定明确 Provider ID。
2. 在业务模型中用 `CalculationSession` 产生事实与公式 Trace。
3. 让端口函数从同一 Bundle 解包，并与权威领域模型进行差分测试。
4. `projectDesiredPortRatesFromProvider` 自动把画布端口切到 Bundle；Provider 声明
   `recipes` 后，`projectProcessNodeProviderRecipes` 自动把同拓扑求解系数切到 Bundle。
5. 特殊多路径的 recipe 拆分全部进入 Provider 后，删除重复拓扑生成器和不再需要的差分 oracle。

目录过程不得注册通用兼容 Provider。新增过程缺少明确 Provider、场景或证据时，
目录构建与覆盖检查会直接失败；不会用目录中的裸数值自动生成看似可用的解释。

目录覆盖检查必须遍历 Provider 声明的代表场景，而不是只检查当前画布上已经存在的边。

## Provider 作者契约

1. `normalize` 产生可冻结、可指纹的领域配置，不读取 UI 组件状态。
2. `evaluate` 只调用领域的权威计算记录，不复制一份只用于说明的算法。
3. 每个真实端口都必须进入 `visiblePorts`；新端口既不能静默丢弃，也不能用目录常量伪造公式。
4. 游戏静态事实用 `direct`；算术、条件、单位换算与舍入用 `formula`；图求解结果用 `solver`；尚未迁移才能用 `unexplained`。
5. `playerValue` 使用玩家语义单位，`solverCoefficient` 使用求解器标准单位；两者的关系必须可回放。
6. `scenarios` 至少覆盖当前配置、所有条件分支、零值/边界值以及特殊机制。
7. 专项 `.check.ts` 必须对所有目录过程和代表场景逐端口对拍旧权威模型，并检查玩家文档不泄漏代码字段。
8. 新增 `unexplained` 必须同时修改 manifest allowlist 和覆盖基线，使代码审查能直接看到债务增加。

## Manifest 与门禁

- `native / native-only`：只允许原生 `formula` / `direct` / `solver`，任何隐藏 `unexplained` 都使整次求值失败。
- `partial / tracked-debt`：每项债务必须匹配 manifest 中的精确原因码、负责人和到期阶段。

`catalogCoverage.check.ts` 遍历整个目录和 Provider 场景，以
`provider/process/scenario/port/value-role` 作为端口稳定键；未直接挂在端口上的公开
`Bundle.metrics` 则使用独立的 `$metric` 键，避免同一端口证据被重复计数。门禁还会遍历
`allEvidence()` 中的全部原生证据，保证内部中间公式不会绕过玩家文档和代码变量泄漏检查。

精确基线位于 `providers/catalogCoverageBaseline.json`。它按 Provider 记录版本、证据指纹、
端口/指标数量、证据种类、覆盖等级和 manifest，并用全局指纹锁定每个稳定 subject；公式变更、
端口或指标消失、Provider 版本/manifest 变化及新增债务都必须显式刷新：

```bash
pnpm coverage:baseline
```

刷新命令会先执行除“与旧基线相等”之外的全部目录门禁，只有这些检查通过才会写入新基线。
基线变化应与对应公式或端口改动在同一次代码审查中提交。
