// 整数联合路由回归：下游取整改变需求后，必须重新比较完整来源优先级，
// 不能为了贴近连续理想台数而留下本可由图内生产消除的外部输入。
import { solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;

const near = (actual: number | undefined, expected: number, tolerance = 1e-8) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

const check = (label: string, condition: boolean, detail: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};

const scaleOf = (result: SolveResult, driverId: string) => result.scales
  .filter((scale) => scale.driver === driverId)
  .reduce((sum, scale) => sum + scale.value, 0);

const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material)?.value ?? 0;

const snapshot = (result: SolveResult, drivers: string[], materials: string[]) => ({
  status: result.status,
  scales: Object.fromEntries(drivers.map((driver) => [driver, scaleOf(result, driver)])),
  externals: Object.fromEntries(materials.map((material) => [material, externalOf(result, material)])),
  integerSearch: result.integerSearch,
});

// 连续理想为 Upstream=0.72、Downstream=1.2。Downstream 向上取整到 2 后需要 1.2 M；
// 图内 Upstream 应同步变为 2，而不是保持更接近 0.72 的 1 台并从低优先边界补 0.2 M。
const upstreamRevisitGraph: Graph = {
  drivers: [
    {
      id: 'Upstream',
      discrete: true,
      recipes: [{ id: 'Upstream:r', rates: { Feed: -1, M: 1 } }],
      edgePriority: { M: 5 },
    },
    {
      id: 'Downstream',
      discrete: true,
      recipes: [{ id: 'Downstream:r', rates: { M: -0.6, Product: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Feed' },
    { material: 'M', importPriority: 1, exportPriority: 1 },
    { material: 'Product', minExport: 1.2 },
  ],
};

const upstreamRevisit = solveIntMinMax(upstreamRevisitGraph);
check(
  '下游取整后回访上游：Upstream=2、Downstream=2、M 不外补',
  upstreamRevisit.status !== 'conflict'
    && near(scaleOf(upstreamRevisit, 'Upstream'), 2)
    && near(scaleOf(upstreamRevisit, 'Downstream'), 2)
    && externalOf(upstreamRevisit, 'M') <= 1e-8,
  snapshot(upstreamRevisit, ['Upstream', 'Downstream'], ['M', 'Product']),
);

// 两条离散链同时向上取整时，继续运行 CoupledUse 虽能吃掉 SideFlow，却会制造新的
// Phosphorite 缺口。来源优先级必须先阻止这次外补，再把 SideFlow 作为整数余量输出。
const coupledRoutingGraph: Graph = {
  drivers: [
    {
      id: 'LocalPhosphorite',
      fixedCount: 3,
      recipes: [{ id: 'LocalPhosphorite:r', rates: { Raw: -1, Phosphorite: 1 } }],
      edgePriority: { Phosphorite: 5 },
    },
    {
      id: 'Fish',
      discrete: true,
      recipes: [{ id: 'Fish:r', rates: { Phosphorite: -1, FishOut: 1 } }],
    },
    {
      id: 'RoundedSide',
      discrete: true,
      recipes: [{ id: 'RoundedSide:r', rates: { SideFlow: 1, SideOut: 1 } }],
    },
    {
      id: 'CoupledUse',
      recipes: [{ id: 'CoupledUse:r', rates: { SideFlow: -1, Phosphorite: -1, CoupledOut: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Raw' },
    { material: 'Phosphorite', importPriority: 1, exportPriority: 1 },
    { material: 'FishOut', minExport: 2.2 },
    { material: 'SideOut', minExport: 0.8 },
    { material: 'CoupledOut' },
  ],
};

const coupledRouting = solveIntMinMax(coupledRoutingGraph);
check(
  '联合路由先避免磷矿外补，再输出 SideFlow 取整余量',
  coupledRouting.status !== 'conflict'
    && near(scaleOf(coupledRouting, 'Fish'), 3)
    && near(scaleOf(coupledRouting, 'RoundedSide'), 1)
    && near(scaleOf(coupledRouting, 'CoupledUse'), 0)
    && externalOf(coupledRouting, 'Phosphorite') <= 1e-8
    && near(externalOf(coupledRouting, 'SideFlow'), -1),
  snapshot(
    coupledRouting,
    ['LocalPhosphorite', 'Fish', 'RoundedSide', 'CoupledUse'],
    ['Phosphorite', 'SideFlow'],
  ),
);

// 显式低优先输入对照：固定消费者需要 2.2 LocalM 时，应先运行三台本地
// 生产者并排出 0.8 余量。新自动源使用普通优先级，另在下方验证真实默认行为。
const withdrawOnlyMaterial = 'pool:blue:LocalM';
const withdrawOnlyGraph: Graph = {
  drivers: [
    {
      id: 'LocalProducer',
      discrete: true,
      recipes: [{ id: 'LocalProducer:r', rates: { Feed: -1, LocalM: 1 } }],
      edgePriority: { LocalM: 5 },
    },
    {
      id: 'WithdrawOnly',
      recipes: [{ id: 'WithdrawOnly:r', rates: { [withdrawOnlyMaterial]: -1, LocalM: 1 }, exactRates: {
        [withdrawOnlyMaterial]: { numerator: '-1', denominator: '1' },
        LocalM: { numerator: '1', denominator: '1' },
      } }],
      edgePriority: { [withdrawOnlyMaterial]: 5, LocalM: 5 },
    },
    {
      id: 'LocalUse',
      fixedCount: 2.2,
      recipes: [{ id: 'LocalUse:r', rates: { LocalM: -1, UsedLocalM: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Feed' },
    { material: withdrawOnlyMaterial, importOnly: true, directionOrigin: 'model', importPriority: 1 },
    { material: 'UsedLocalM' },
  ],
};

const withdrawOnly = solveIntMinMax(withdrawOnlyGraph);
check(
  '显式低优先输入仍服从来源排序：本地产者=3、取出=0、余量=0.8',
  withdrawOnly.status === 'determined' && withdrawOnly.verification?.complete === true
    && near(scaleOf(withdrawOnly, 'LocalProducer'), 3)
    && near(scaleOf(withdrawOnly, 'WithdrawOnly'), 0)
    && near(externalOf(withdrawOnly, withdrawOnlyMaterial), 0)
    && near(externalOf(withdrawOnly, 'LocalM'), -0.8),
  snapshot(withdrawOnly, ['LocalProducer', 'WithdrawOnly'], [withdrawOnlyMaterial, 'LocalM']),
);

// The bridge's withdraw-only source has ordinary priority, not an implicit
// low-priority breakpoint. With equal source priorities, 2.2 can be imported
// directly without running an unnecessary integer producer.
const automaticWithdrawGraph: Graph = {
  ...withdrawOnlyGraph,
  boundaries: withdrawOnlyGraph.boundaries.map((boundary) => boundary.material === withdrawOnlyMaterial
    ? { material: withdrawOnlyMaterial, importOnly: true, directionOrigin: 'model' } : boundary),
};
const automaticWithdraw = solveIntMinMax(automaticWithdrawGraph);
const automaticWithdrawReversed = solveIntMinMax({
  ...automaticWithdrawGraph,
  drivers: [...automaticWithdrawGraph.drivers].reverse(),
  boundaries: [...automaticWithdrawGraph.boundaries].reverse(),
});
const usesAutomaticSource = (result: SolveResult) => result.status === 'determined'
  && result.verification?.complete === true && result.integerSearch?.complete === true
  && near(scaleOf(result, 'LocalProducer'), 0) && near(scaleOf(result, 'WithdrawOnly'), 2.2)
  && near(scaleOf(result, 'LocalUse'), 2.2) && near(externalOf(result, withdrawOnlyMaterial), 2.2)
  && near(externalOf(result, 'Feed'), 0) && near(externalOf(result, 'LocalM'), 0);
check('仅取出池的普通自动源按需求输入2.2，不暗设低优先断点强迫本地取整',
  usesAutomaticSource(automaticWithdraw),
  snapshot(automaticWithdraw, ['LocalProducer', 'WithdrawOnly'], [withdrawOnlyMaterial, 'LocalM']));
check('反转遍历顺序后自动输入与整数方案保持一致', usesAutomaticSource(automaticWithdrawReversed),
  snapshot(automaticWithdrawReversed, ['LocalProducer', 'WithdrawOnly'], [withdrawOnlyMaterial, 'LocalM']));

const preferredLocal = solveIntMinMax({
  ...automaticWithdrawGraph,
  drivers: automaticWithdrawGraph.drivers.map((driver) => driver.id === 'LocalProducer'
    ? { ...driver, edgePriority: { LocalM: 9 } } : driver),
});
check('真实本地来源优先级升到9后仍先产3，自动输入不会绕过来源排序',
  preferredLocal.status === 'determined' && preferredLocal.verification?.complete === true
  && near(scaleOf(preferredLocal, 'LocalProducer'), 3) && near(scaleOf(preferredLocal, 'WithdrawOnly'), 0)
  && near(externalOf(preferredLocal, withdrawOnlyMaterial), 0) && near(externalOf(preferredLocal, 'LocalM'), -0.8),
  snapshot(preferredLocal, ['LocalProducer', 'WithdrawOnly'], [withdrawOnlyMaterial, 'LocalM']));

console.log(failures === 0
  ? '\n整数联合路由回归全部通过 ✅'
  : `\n整数联合路由回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
