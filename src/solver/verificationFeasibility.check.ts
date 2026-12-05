// 独立于用户画布的可行性认证回归：线性方程唯一不代表存在非负可行点。
import type { Edge } from '@xyflow/react';
import { TEMPERATURE_HEATING } from '../data/heatModel';
import { TEST_DRIVER_PROCESS_ID, testMaterialIdForNode } from '../data/testNodes';
import { solveGraph, type AppNode } from '../store';
import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from './linsolve';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-12) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
type Determination = {
  determined: boolean;
  indeterminateReason?: string;
  range?: { min: number; max: number };
};
const pendingVerification = (quantity: Determination | undefined) => quantity?.determined === false
  && quantity.indeterminateReason === 'verification-incomplete' && quantity.range == null;
const scaleOf = (result: SolveResult, driver: string) => result.scales.find((scale) => scale.driver === driver);
const edgeOf = (result: SolveResult, driver: string, material: string) => result.edges
  .find((edge) => edge.driver === driver && edge.material === material);
const contradiction = (excess = 5e-7, includeDrain = true): Graph => ({
  drivers: [
    { id: 'Supply', fixedCount: 1, recipes: [{ id: 'supply', rates: { M: 1 } }] },
    { id: 'Demand', fixedCount: 1, recipes: [{ id: 'demand', rates: { M: -(1 + excess) } }] },
    ...(includeDrain ? [{ id: 'Drain', recipes: [{ id: 'drain', rates: { M: -1 } }] }] : []),
  ],
  boundaries: [],
});

for (const excess of [5e-7, 2 ** -50]) for (const reversed of [false, true]) {
  const graph = contradiction(excess);
  if (reversed) graph.drivers.reverse();
  const result = solveMinMax(graph);
  const label = `${excess}缺口${reversed ? '逆序' : '正序'}`;
  check(`${label}认证失败不能因硬方程唯一而发布负连续规模或消费边`,
    result.status === 'underdetermined'
      && result.conflict == null
      && result.verification?.complete === false
      && result.verification.issues.some((issue) => issue.reason === 'primal-infeasible')
      && pendingVerification(scaleOf(result, 'Drain'))
      && pendingVerification(edgeOf(result, 'Drain', 'M')),
    result);
  check(`${label}失败块仍保留直接固定的供需数量，使用源值而非错误特解`,
    ['Supply', 'Demand'].every((driver) => scaleOf(result, driver)?.determined === true
      && scaleOf(result, driver)?.value === 1)
      && edgeOf(result, 'Supply', 'M')?.determined === true
      && edgeOf(result, 'Supply', 'M')?.value === 1
      && edgeOf(result, 'Demand', 'M')?.determined === true
      && edgeOf(result, 'Demand', 'M')?.value === 1 + excess,
    result.scales);
}

const feasible = solveMinMax(contradiction(-5e-7));
check('同样靠近零的真实正规模仍能认证，不能一律抹成零或未知',
  feasible.status === 'determined' && feasible.verification?.complete === true
    && scaleOf(feasible, 'Drain')?.determined === true
    && near(scaleOf(feasible, 'Drain')?.value, 5e-7), feasible);

const externalDeficit = contradiction(5e-7, false);
externalDeficit.boundaries = [{ material: 'M', exportOnly: true, directionOrigin: 'user' }];
const externalResult = solveMinMax(externalDeficit);
check('只出不进边界的微小缺口也不能靠唯一方程发布为确定净进口',
  externalResult.status === 'underdetermined'
    && externalResult.conflict == null
    && externalResult.verification?.complete === false
    && pendingVerification(externalResult.externals.find((entry) => entry.material === 'M')),
  externalResult);

const mixed = contradiction();
mixed.drivers.push(
  { id: 'GoodSupply', fixedCount: 1, recipes: [{ id: 'source', rates: { N: 2 } }] },
  { id: 'GoodDrain', recipes: [{ id: 'drain', rates: { N: -1 } }] },
  // Z 没有消费者，非负守恒直接推出 BridgeZero=0，两个数值块由此分离。
  { id: 'BridgeZero', recipes: [{ id: 'bridge', rates: { M: 1, N: -1, Z: 1 } }] },
);
for (const reversed of [false, true]) {
  const result = solveMinMax({ ...mixed, drivers: reversed ? [...mixed.drivers].reverse() : mixed.drivers });
  check(`${reversed ? '逆序' : '正序'}原硬零和经硬零分离的已认证块保持有效`,
    pendingVerification(scaleOf(result, 'Drain'))
      && scaleOf(result, 'BridgeZero')?.determined === true
      && scaleOf(result, 'BridgeZero')?.value === 0
      && result.edges.filter((edge) => edge.driver === 'BridgeZero')
        .every((edge) => edge.determined && edge.value === 0)
      && scaleOf(result, 'GoodDrain')?.determined === true
      && scaleOf(result, 'GoodDrain')?.value === 2
      && result.verification?.issues.every((issue) => !issue.driverIds.includes('GoodDrain')) === true,
    result);
}

const multiRecipe = contradiction();
multiRecipe.drivers[0] = {
  id: 'Supply', fixedCount: 1,
  recipes: [{ id: 'first', rates: { M: 1 } }, { id: 'second', rates: { M: 1 } }],
};
const multiResult = solveMinMax(multiRecipe);
check('固定多配方总量只保留等系数聚合边，不伪造每条配方的确定规模',
  multiResult.status === 'underdetermined'
    && multiResult.scales.filter((scale) => scale.driver === 'Supply').every(pendingVerification)
    && edgeOf(multiResult, 'Supply', 'M')?.determined === true
    && edgeOf(multiResult, 'Supply', 'M')?.value === 1
    && pendingVerification(scaleOf(multiResult, 'Drain')),
  multiResult);

function canvasFor(graph: Graph): { nodes: AppNode[]; edges: Edge[] } {
  const materials = new Set(graph.drivers.flatMap((driver) => driver.recipes.flatMap((recipe) => Object.keys(recipe.rates))));
  const nodes: AppNode[] = [...materials].map((id) => ({
    id, type: 'material', position: { x: 0, y: 0 },
    data: { kind: 'material', materialId: testMaterialIdForNode(id), testMaterial: { schemaVersion: 1, name: id } },
  }));
  const edges: Edge[] = [];
  for (const driver of graph.drivers) {
    if (driver.recipes.length !== 1) throw new Error('This fixture maps only one-recipe drivers');
    const entries = Object.entries(driver.recipes[0].rates);
    const ports = entries.map(([, rate], index) => ({
      id: `${driver.id}:port:${index}`,
      direction: rate < 0 ? 'input' as const : 'output' as const,
      amount: Math.abs(rate) * 0.6,
    }));
    nodes.push({
      id: driver.id, type: 'process', position: { x: 0, y: 0 },
      data: {
        kind: 'process', processId: TEST_DRIVER_PROCESS_ID,
        ...(driver.fixedCount != null ? { count: driver.fixedCount, pinned: true } : {}),
        testDriver: { schemaVersion: 1, name: driver.id, discrete: driver.discrete ?? false, ports },
      },
    });
    entries.forEach(([material, rate], index) => edges.push({
      id: `${driver.id}:edge:${index}`, type: 'rate',
      source: rate < 0 ? material : driver.id, target: rate < 0 ? driver.id : material,
      data: { testPort: { id: ports[index].id }, rate: Math.abs(rate), continuous: true },
    }));
  }
  return { nodes, edges };
}

const onlineToleranceCanvas = canvasFor(contradiction());
const onlineToleranceResult = solveGraph(onlineToleranceCanvas.nodes, onlineToleranceCanvas.edges);
check('线上数值模式接受容差内残差，并把非负变量的负零尾差归零',
  onlineToleranceResult.conflict == null
    && onlineToleranceResult.solveTrace.status === 'determined'
    && onlineToleranceResult.solveTrace.verification?.complete === true
    && onlineToleranceResult.solveTrace.processes.Drain?.actualScale === 0
    && onlineToleranceResult.solveTrace.edges['Drain:edge:0']?.value === 0,
  onlineToleranceResult.solveTrace);

for (const drainRate of [0.1, 1e-8]) {
  const scaledGraph = contradiction();
  scaledGraph.drivers[2].recipes[0].rates.M = -drainRate;
  const scaledCanvas = canvasFor(scaledGraph);
  const scaledResult = solveGraph(scaledCanvas.nodes, scaledCanvas.edges);
  check(`线上容差按方程残差处理，小系数 ${drainRate} 不能放大成负台数`,
    scaledResult.conflict == null
      && scaledResult.solveTrace.status === 'determined'
      && scaledResult.solveTrace.verification?.complete === true
      && scaledResult.solveTrace.processes.Drain?.actualScale === 0
      && scaledResult.solveTrace.edges['Drain:edge:0']?.value === 0,
    scaledResult.solveTrace);
}

// The tolerated M deficit is coupled through X to an otherwise exact N row.
// Forcing the residual artificial out through X's -1e-8 coefficient used to
// create X=-50 and Y=51; clamping only X then corrupted N by 50 units.
const coupledToleranceGraph: Graph = {
  drivers: [
    { id: 'MSupply', fixedCount: 1, recipes: [{ id: 'm-supply', rates: { M: 1 } }] },
    { id: 'MDemand', fixedCount: 1, recipes: [{ id: 'm-demand', rates: { M: -1.0000005 } }] },
    { id: 'X', recipes: [{ id: 'coupled', rates: { M: -1e-8, N: 1 } }] },
    { id: 'Y', recipes: [{ id: 'n-supply', rates: { N: 1 } }] },
    { id: 'NDemand', fixedCount: 1, recipes: [{ id: 'n-demand', rates: { N: -1 } }] },
  ],
  boundaries: [],
};
for (const reversed of [false, true]) {
  const graph = reversed
    ? { ...coupledToleranceGraph, drivers: [...coupledToleranceGraph.drivers].reverse() }
    : coupledToleranceGraph;
  const canvas = canvasFor(graph);
  const result = solveGraph(canvas.nodes, canvas.edges);
  const balance = (nodeId: string) => result.balance.find((entry) => entry.nodeId === nodeId)?.net;
  check(`线上容差解不能经小系数换基破坏耦合材料账本（${reversed ? '逆序' : '正序'}）`,
    result.conflict == null
      && result.solveTrace.status === 'determined'
      && result.solveTrace.verification?.complete === true
      && near(result.solveTrace.processes.X?.actualScale, 0)
      && near(result.solveTrace.processes.Y?.actualScale, 1)
      && near(result.solveTrace.processes.NDemand?.actualScale, 1)
      // A user pin remains exactly the declared input. The accepted 5e-7 stays
      // local to its own material equation and must not be amplified through X.
      && result.solveTrace.processes.MDemand?.actualScale === 1
      && near(balance('M'), 0, 1e-6)
      && near(balance('N'), 0),
    { trace: result.solveTrace, balance: result.balance });
}

for (const { residual, coupling } of [
  { residual: 5e-10, coupling: 1e9 },
  { residual: 2e-15, coupling: 1e12 },
]) {
  const graph: Graph = {
    drivers: [
      { id: 'TinySupply', fixedCount: 1, recipes: [{ id: 'supply', rates: { TinyM: 1 } }] },
      { id: 'TinyDemand', fixedCount: 1, recipes: [{ id: 'demand', rates: { TinyM: -(1 + residual) } }] },
      { id: 'TinyX', recipes: [{ id: 'coupled', rates: { TinyM: -1, TinyN: -coupling } }] },
      { id: 'TinyY', recipes: [{ id: 'repair', rates: { TinyN: 1 } }] },
      { id: 'TinyNDemand', fixedCount: 1, recipes: [{ id: 'n-demand', rates: { TinyN: -1 } }] },
    ],
    boundaries: [],
  };
  const canvas = canvasFor(graph);
  const result = solveGraph(canvas.nodes, canvas.edges);
  const materialBalance = (nodeId: string) => result.balance.find((entry) => entry.nodeId === nodeId)?.net;
  check(`普通零阈值以下 ${residual} 残差也不能被 ${coupling} 倍耦合系数放大`,
    result.conflict == null
      && result.solveTrace.status === 'determined'
      && result.solveTrace.verification?.complete === true
      && Object.values(result.solveTrace.processes)
        .every((process) => process.actualScale == null || process.actualScale >= 0)
      && near(result.solveTrace.processes.TinyX?.actualScale, 0)
      && near(result.solveTrace.processes.TinyY?.actualScale, 1)
      && near(result.solveTrace.processes.TinyNDemand?.actualScale, 1)
      && near(materialBalance('TinyM'), 0, Math.max(1e-12, residual * 2))
      && near(materialBalance('TinyN'), 0),
    { trace: result.solveTrace, balance: result.balance });
}

for (const supply of [1, 2]) {
  const graph = contradiction();
  graph.drivers[0].recipes[0].rates.M = supply;
  graph.drivers[2].discrete = true;
  for (const breakpoint of [false, true]) {
    const result = solveIntMinMax({
      ...graph,
      boundaries: breakpoint ? [{ material: 'M', balanceBreakpoint: true, exportOnly: true }] : [],
    });
    if (supply === 2) {
      check(`${breakpoint ? '合法断点' : '整数余量口'}可排出真实余量时仍能完整认证整数零，不误降级健康方案`,
        result.status === 'determined' && result.verification?.complete === true
          && scaleOf(result, 'Drain')?.determined === true && scaleOf(result, 'Drain')?.value === 0
          && near(result.externals.find((entry) => entry.material === 'M')?.value, -(1 - 5e-7)),
        result);
      continue;
    }
    if (breakpoint && result.status === 'conflict') {
      // 原始固定供需已足以证明矛盾时可直接报告无解；不能以临时整数零作为证据。
      const constraints = result.conflict?.constraints ?? [];
      check('断点的原始固定供需可独立证明缺口，不借助临时整数候选',
        result.conflict?.phase === 'continuous'
          && result.conflict.driverIds.length === 2
          && result.conflict.driverIds.includes('Supply') && result.conflict.driverIds.includes('Demand')
          && constraints.length === 3
          && constraints.filter((constraint) => constraint.kind === 'fixed-process-count')
            .every((constraint) => constraint.origin === 'user')
          && constraints.every((constraint) => constraint.kind !== 'fixed-process-count'
            || constraint.driverId !== 'Drain'), result);
      continue;
    }
    check(`${breakpoint ? '断点' : '普通图'}未认证的整数候选${supply - 1}不能通过临时固定值变成已知数量`,
      result.status === 'underdetermined' && result.verification?.complete === false
        && pendingVerification(scaleOf(result, 'Drain'))
        && pendingVerification(edgeOf(result, 'Drain', 'M'))
        && ['Supply', 'Demand'].every((driver) => scaleOf(result, driver)?.determined === true
          && scaleOf(result, driver)?.value === 1), result);
  }
  const canvas = canvasFor(graph);
  const result = solveGraph(canvas.nodes, canvas.edges, { exactVerification: true });
  const drain = result.nodes.find((node) => node.id === 'Drain')?.data;
  if (supply === 2) {
    check('Store发布已认证的整数零及真实余量，不因被拒绝的整数1丢失可行方案',
      result.conflict == null && result.solveTrace.verification?.complete === true
        && result.solveTrace.processes.Drain?.actualScale === 0
        && result.solveTrace.edges['Drain:edge:0']?.value === 0
        && drain?.kind === 'process' && drain.count === 0
        && near(result.balance.find((entry) => entry.nodeId === 'M')?.net, 1 - 5e-7),
      { trace: result.solveTrace, drain, balance: result.balance });
    continue;
  }
  check(`Store不发布未认证整数候选${supply - 1}的count、运行量或边值`,
    result.conflict == null && result.solveTrace.verification?.complete === false
      && result.solveTrace.processes.Drain?.actualScale == null
      && result.solveTrace.processes.Drain?.indeterminateReason === 'verification-incomplete'
      && result.solveTrace.edges['Drain:edge:0']?.value == null
      && result.solveTrace.edges['Drain:edge:0']?.indeterminateReason === 'verification-incomplete'
      && drain?.kind === 'process' && drain.count == null
      && !result.balance.some((entry) => entry.nodeId === 'M'),
    { trace: result.solveTrace, drain, balance: result.balance });
}

const candidateBudgetGraph = contradiction();
candidateBudgetGraph.drivers[0].recipes[0].rates.M = 2;
candidateBudgetGraph.drivers[2].discrete = true;
candidateBudgetGraph.boundaries = [{ material: 'M', balanceBreakpoint: true, exportOnly: true }];
for (const nodeBudget of [1, 2, 3]) {
  const result = solveIntMinMax(candidateBudgetGraph, { maxSearchNodes: nodeBudget });
  check(`拒绝伪整数候选时耗尽${nodeBudget}节点预算仍为未完成，不把未搜索完的零方案报冲突`,
    result.status === 'underdetermined' && result.conflict == null
      && result.integerSearch?.complete === false
      && result.integerSearch.exploredNodes === nodeBudget
      && result.integerSearch.reason === 'node-budget'
      && result.scales.every((scale) => !scale.determined), result);
}

const boundedCandidate = solveMinMax(contradiction(), {
  driverBounds: new Map([['Drain', { max: 0 }]]),
});
check('搜索分支的零上限也不能在认证失败时冒充原始硬零',
  boundedCandidate.verification?.complete === false
    && pendingVerification(scaleOf(boundedCandidate, 'Drain'))
    && pendingVerification(edgeOf(boundedCandidate, 'Drain', 'M')), boundedCandidate);

for (const includeDrain of [true, false]) {
  const graph = contradiction(5e-7, includeDrain);
  const core = solveMinMax(graph);
  check(`${includeDrain ? '含连续过程' : '只有两个固定源'}的失败验证关联无外部口的材料账本`,
    core.status === 'underdetermined'
      && core.verification?.complete === false
      && core.verification.issues.some((issue) => issue.materialIds.includes('M')),
    core.verification);
  const canvas = canvasFor(graph);
  const result = solveGraph(canvas.nodes, canvas.edges, { exactVerification: true });
  const trace = result.solveTrace;
  check(`${includeDrain ? '含连续过程' : '只有两个固定源'}时Store保留源count，但不发布未验证材料余额`,
    result.conflict == null && result.solveIncomplete == null
      && trace.status === 'underdetermined' && trace.verification?.complete === false
      && ['Supply', 'Demand'].every((driver) => trace.processes[driver]?.determined === true
        && trace.processes[driver]?.actualScale === 1)
      && trace.nodeReasons?.M === 'verification-incomplete'
      && result.undetermined.includes('M')
      && !result.balance.some((entry) => entry.nodeId === 'M'),
    { trace, balance: result.balance, undetermined: result.undetermined });
  if (includeDrain) {
    const drain = result.nodes.find((node) => node.id === 'Drain')?.data;
    check('Store既不发布负连续规模，也不把消费边取绝对值后伪装成正流量',
      trace.processes.Drain?.determined === false
        && trace.processes.Drain?.actualScale == null
        && trace.processes.Drain?.indeterminateReason === 'verification-incomplete'
        && trace.edges['Drain:edge:0']?.determined === false
        && trace.edges['Drain:edge:0']?.value == null
        && trace.edges['Drain:edge:0']?.range == null
        && drain?.kind === 'process' && drain.count == null,
      { process: trace.processes.Drain, edge: trace.edges['Drain:edge:0'], drain });
  }
}

// A tableau entry of -1e-12 used to be skipped during pivot elimination.  The
// multiplier looked negligible by itself, but the new basic value was about
// 10,000, so the stale term corrupted the M0 ledger by 10 units and the result
// was still published as determined.  Exercise both driver orders and both the
// production numeric path and the opt-in exact-verification test path.
const highDynamicPivotGraph: Graph = {
  drivers: [
    { id: 'X0', recipes: [{ id: 'x0', rates: { M0: 1e9, M1: 1e-4 } }] },
    { id: 'X1', recipes: [{ id: 'x1', rates: { M0: -1e-3, M1: 1e-2 } }] },
    { id: 'F0', fixedCount: 1, recipes: [{ id: 'f0', rates: { M0: -25 } }] },
    { id: 'F1', fixedCount: 1, recipes: [{ id: 'f1', rates: { M1: -100 } }] },
  ],
  boundaries: [],
};
for (const reversed of [false, true]) for (const exactVerification of [false, true]) {
  const graph = reversed
    ? { ...highDynamicPivotGraph, drivers: [...highDynamicPivotGraph.drivers].reverse() }
    : highDynamicPivotGraph;
  const canvas = canvasFor(graph);
  const result = solveGraph(canvas.nodes, canvas.edges, { exactVerification });
  const x0 = result.solveTrace.processes.X0?.actualScale;
  const x1 = result.solveTrace.processes.X1?.actualScale;
  const f0 = result.solveTrace.processes.F0?.actualScale;
  const f1 = result.solveTrace.processes.F1?.actualScale;
  const m0 = x0 == null || x1 == null || f0 == null ? undefined : 1e9 * x0 - 1e-3 * x1 - 25 * f0;
  const m1 = x0 == null || x1 == null || f1 == null ? undefined : 1e-4 * x0 + 1e-2 * x1 - 100 * f1;
  check(`高动态消元保持原材料账本（${reversed ? '逆序' : '正序'}，${exactVerification ? '精确审查' : '线上数值'}）`,
    result.conflict == null
      && result.solveTrace.status === 'determined'
      && result.solveTrace.verification?.complete === true
      && near(x0, 3.5e-8, 1e-15)
      && near(x1, 10_000, 1e-6)
      && near(m0, 0, 1e-7)
      && near(m1, 0, 1e-7),
    { trace: result.solveTrace, ledger: { M0: m0, M1: m1 } });
}

// A recovered Phase-1 basis can expose a small negative artificial tail. The
// online path must continue toward the real feasible basis instead of baking
// that tail into the RHS: doing so changed a user-fixed driver from 1 and made
// the answer depend on driver order.
const recoveredPhaseOneGraph: Graph = {
  drivers: [
    { id: 'X', recipes: [{ id: 'x', rates: { M0: -7e7, M1: 6e5 } }] },
    { id: 'Y', recipes: [{ id: 'y', rates: { M0: -1e8, M1: 1e-7 } }] },
    { id: 'F0', fixedCount: 1, recipes: [{ id: 'f0', rates: { M0: 7_001_000_000 } }] },
    { id: 'F1', fixedCount: 1, recipes: [{ id: 'f1', rates: { M1: -60_000_000.00000001 } }] },
  ],
  boundaries: [],
};
for (const reversed of [false, true]) {
  const graph = reversed
    ? { ...recoveredPhaseOneGraph, drivers: [...recoveredPhaseOneGraph.drivers].reverse() }
    : recoveredPhaseOneGraph;
  const canvas = canvasFor(graph);
  const result = solveGraph(canvas.nodes, canvas.edges, { exactVerification: false });
  const x = result.solveTrace.processes.X?.actualScale;
  const y = result.solveTrace.processes.Y?.actualScale;
  const f0 = result.solveTrace.processes.F0?.actualScale;
  const f1 = result.solveTrace.processes.F1?.actualScale;
  const m0 = x == null || y == null || f0 == null ? undefined : -7e7 * x - 1e8 * y + 7_001_000_000 * f0;
  const m1 = x == null || y == null || f1 == null ? undefined : 6e5 * x + 1e-7 * y - 60_000_000.00000001 * f1;
  check(`Phase-1 基恢复不改写固定值（${reversed ? '逆序' : '正序'}）`,
    result.conflict == null
      && result.solveTrace.status === 'determined'
      && result.solveTrace.verification?.complete === true
      && near(x, 100, 1e-9)
      && near(y, 0.01, 1e-9)
      && f0 === 1
      && f1 === 1
      && near(m0, 0, 5e-6)
      && near(m1, 0, 1e-6),
    { trace: result.solveTrace, ledger: { M0: m0, M1: m1 } });
}

// A feasible high-dynamic system once chose a numerically infeasible Phase-1
// basis, then materialized its negative artificial value into F2's fixed-count
// row. Cover independent row and driver permutations: declared pins stay exact,
// and the remaining source equations are solved to their local arithmetic scale.
const fixedPinStressA = [
  [-8e6, -1e-6, -2e8, 8e5],
  [3e-6, -5e-5, -0.02, 1e6],
  [-1e-8, -3e-7, -0.02, 9e5],
  [7e4, -1e4, 6, -1e6],
];
const fixedPinStressTruth = [300, 30, 700, 0.2];
const fixedPinStressB = fixedPinStressA.map((row) => row.reduce(
  (sum, coefficient, column) => sum + coefficient * fixedPinStressTruth[column],
  0,
));
for (const reverseRows of [false, true]) for (const reverseDrivers of [false, true]) {
  const rowOrder = reverseRows ? [3, 2, 1, 0] : [0, 1, 2, 3];
  const variableDrivers: Graph['drivers'] = fixedPinStressTruth.map((_, column) => ({
    id: `StressX${column}`,
    recipes: [{
      id: `stress-x${column}`,
      rates: Object.fromEntries(rowOrder.map((row) => [`StressM${row}`, fixedPinStressA[row][column]])),
    }],
  }));
  const fixedDrivers: Graph['drivers'] = rowOrder.map((row) => ({
    id: `StressF${row}`,
    fixedCount: 1,
    recipes: [{ id: `stress-f${row}`, rates: { [`StressM${row}`]: -fixedPinStressB[row] } }],
  }));
  const drivers = [...variableDrivers, ...fixedDrivers];
  const result = solveMinMax({
    drivers: reverseDrivers ? drivers.reverse() : drivers,
    boundaries: [],
  }, { exactVerification: false });
  const values = new Map(result.scales.map((scale) => [scale.driver, scale.value]));
  const equationsHold = fixedPinStressA.every((row, rowIndex) => {
    const terms = row.map((coefficient, column) => coefficient * (values.get(`StressX${column}`) ?? NaN));
    terms.push(-fixedPinStressB[rowIndex] * (values.get(`StressF${rowIndex}`) ?? NaN));
    const residual = terms.reduce((sum, term) => sum + term, 0);
    const magnitude = terms.reduce((sum, term) => sum + Math.abs(term), 0);
    return Math.abs(residual) <= 1e-6
      + 64 * Number.EPSILON * (terms.length + 1) * magnitude;
  });
  check(`高动态固定输入不被Phase-1改写（${reverseRows ? '逆行' : '正行'}，${reverseDrivers ? '逆列' : '正列'}）`,
    result.status === 'determined'
      && result.verification?.complete === true
      && fixedPinStressTruth.every((expected, column) => near(
        values.get(`StressX${column}`), expected, 1e-6 * Math.max(1, expected),
      ))
      && fixedPinStressB.every((_, row) => values.get(`StressF${row}`) === 1)
      && equationsHold,
    result);
}

// A tiny drift in a fixed-count row can be amplified by a large material rate
// into a visible ledger imbalance after the UI correctly republishes the user's
// declared count.  Scale fixed-count equations for the numeric solve, while
// still publishing the original user value exactly.
const amplifiedFixedPinA = [
  [0.05955179997178189, 0.000058993979794490986, -2568633.5656935642, -1.1384130455039943e-8, -2.3191842827690366e-6],
  [0.00013678433135121175, -2.817339084875242, 2.4736456698462086, -1.4282327634756598e-5, 0.2965031337763052],
  [-267.26797125808815, -357217.4662651409, -18614282.515221633, 81.95131806467839, -0.16102918789769277],
  [-0.0011278209121829484, 13.707686290625826, 14388.24509400768, 4.108857869863501e-9, -1.6119989385189131e-9],
];
const amplifiedFixedPinB = [
  -921925790.7487631,
  1136.8492518810415,
  -6680980980.419949,
  5164183.2399610225,
];
for (const reverseRows of [false, true]) for (const reverseDrivers of [false, true]) {
  const rowOrder = reverseRows ? [3, 2, 1, 0] : [0, 1, 2, 3];
  const variables: Graph['drivers'] = amplifiedFixedPinA[0].map((_, column) => ({
    id: `AmplifiedX${column}`,
    recipes: [{
      id: `amplified-x${column}`,
      rates: Object.fromEntries(rowOrder.map((row) => [
        `AmplifiedM${row}`,
        amplifiedFixedPinA[row][column],
      ])),
    }],
  }));
  const fixed: Graph['drivers'] = rowOrder.map((row) => ({
    id: `AmplifiedF${row}`,
    fixedCount: 1,
    recipes: [{ id: `amplified-f${row}`, rates: { [`AmplifiedM${row}`]: -amplifiedFixedPinB[row] } }],
  }));
  const drivers = [...variables, ...fixed];
  const result = solveMinMax({
    drivers: reverseDrivers ? drivers.reverse() : drivers,
    boundaries: [],
  }, { exactVerification: false });
  const values = new Map(result.scales.map((scale) => [scale.driver, scale.value]));
  const residuals = amplifiedFixedPinA.map((row, rowIndex) => {
    const terms = row.map((coefficient, column) => (
      coefficient * (values.get(`AmplifiedX${column}`) ?? NaN)
    ));
    terms.push(-amplifiedFixedPinB[rowIndex] * (values.get(`AmplifiedF${rowIndex}`) ?? NaN));
    return {
      residual: terms.reduce((sum, term) => sum + term, 0),
      magnitude: terms.reduce((sum, term) => sum + Math.abs(term), 0),
      termCount: terms.length,
    };
  });
  check(`固定数值微小漂移不被大速率放大（${reverseRows ? '逆行' : '正行'}，${reverseDrivers ? '逆列' : '正列'}）`,
    result.status === 'determined'
      && result.verification?.complete === true
      && amplifiedFixedPinB.every((_, row) => values.get(`AmplifiedF${row}`) === 1)
      && residuals.every(({ residual, magnitude, termCount }) => (
        Math.abs(residual) <= 1e-6 + 8 * Number.EPSILON * (termCount + 1) * magnitude
      )),
    { result, residuals });
}

const hugeFiniteFixedCount = solveMinMax({
  drivers: [{
    id: 'HugeFiniteCount',
    fixedCount: 1e300,
    recipes: [
      { id: 'blocked-high-rate', rates: { Closed: 1e9 } },
      { id: 'idle', rates: {} },
    ],
  }],
  boundaries: [],
}, { exactVerification: false });
check('固定数值行缩放不得把有限用户输入变成 Infinity',
  hugeFiniteFixedCount.status === 'determined'
    && hugeFiniteFixedCount.verification?.complete === true
    && hugeFiniteFixedCount.scales.find((scale) => scale.recipe === 'blocked-high-rate')?.value === 0
    && hugeFiniteFixedCount.scales.find((scale) => scale.recipe === 'idle')?.value === 1e300,
  hugeFiniteFixedCount);

// Row scaling is a preconditioner, not a user constraint. In this feasible
// high-dynamic system, one fully scaled fixed-count equation used to leave a
// Phase-1 artificial variable basic and manufacture a continuous conflict.
const conditionedCountFallbackA = [
  [-1.839280433892219e-8, 1.475438461671687e-7, -1.9117136695581433e-7, 8.645368249036967, -0.31213988426093536, -22.35322816957171],
  [-4088080.338491475, 6.485870526710304e-9, 21312923.2809773, 1.0106208205633682e-9, 0.6223190313795228, -2.167146239527267e-8],
  [0.00001767257694358039, -5.949773434322944e-7, -2.3089951617834015e-9, -6.892569072403554e-9, -215155095.97511777, -0.000001055950633784122],
  [-16.176430510092842, -2.845079257921894, -3591265.0968934204, -1.078257035094514, 8352.107285732944, -0.000007523001278434894],
];
const conditionedCountFallbackB = [
  -1922.2312444548415,
  -959862.4565871103,
  -369065832.56792706,
  -296.4403261780289,
];
for (const reversed of [false, true]) {
  const variables: Graph['drivers'] = conditionedCountFallbackA[0].map((_, column) => ({
    id: `ConditionedX${column}`,
    recipes: [{
      id: `conditioned-x${column}`,
      rates: Object.fromEntries(conditionedCountFallbackA.map((row, rowIndex) => [
        `ConditionedM${rowIndex}`,
        row[column],
      ])),
    }],
  }));
  const fixed: Graph['drivers'] = conditionedCountFallbackB.map((rhs, row) => ({
    id: `ConditionedF${row}`,
    fixedCount: 1,
    recipes: [{ id: `conditioned-f${row}`, rates: { [`ConditionedM${row}`]: -rhs } }],
  }));
  const drivers = [...variables, ...fixed];
  const result = solveMinMax({ drivers: reversed ? drivers.reverse() : drivers, boundaries: [] }, {
    exactVerification: false,
  });
  const values = new Map(result.scales.map((scale) => [scale.driver, scale.value]));
  const residuals = conditionedCountFallbackA.map((row, rowIndex) => {
    const terms = row.map((coefficient, column) => (
      coefficient * (values.get(`ConditionedX${column}`) ?? Number.NaN)
    ));
    terms.push(-conditionedCountFallbackB[rowIndex] * (values.get(`ConditionedF${rowIndex}`) ?? Number.NaN));
    return terms.reduce((sum, term) => sum + term, 0);
  });
  check(`固定数值条件缩放失败自动回原方程（${reversed ? '逆序' : '正序'}）`,
    result.status === 'determined'
      && result.verification?.complete === true
      && variables.every((driver) => Number.isFinite(values.get(driver.id)))
      && fixed.every((driver) => values.get(driver.id) === 1)
      && residuals.every((residual) => Number.isFinite(residual) && Math.abs(residual) <= 1e-5),
    { result, residuals });
}

// Secondary range optimization is display metadata. In numeric production mode
// its failure must stay conservative without erasing a finite, balanced primary
// answer that the user cannot repair. This high-dynamic graph previously did so
// only after driver reversal.
const numericRangeFallbackA = [
  [-1.1176061107018525e-8, -99695165.12086034, -2375.1543526428877, -35685.60914735272],
  [-437148539.9015537, 0.000001223585862089305, 91549080.84717065, 0.00036724506846881724],
];
const numericRangeFallbackB = [-158014912.5823763, -23442971356.629295];
for (const reversed of [false, true]) {
  const variables: Graph['drivers'] = numericRangeFallbackA[0].map((_, column) => ({
    id: `RangeX${column}`,
    recipes: [{
      id: `range-x${column}`,
      rates: {
        RangeM0: numericRangeFallbackA[0][column],
        RangeM1: numericRangeFallbackA[1][column],
      },
    }],
  }));
  const fixed: Graph['drivers'] = numericRangeFallbackB.map((rhs, row) => ({
    id: `RangeF${row}`,
    fixedCount: 1,
    recipes: [{ id: `range-f${row}`, rates: { [`RangeM${row}`]: -rhs } }],
  }));
  const drivers = [...variables, ...fixed];
  const result = solveMinMax({ drivers: reversed ? drivers.reverse() : drivers, boundaries: [] }, {
    exactVerification: false,
  });
  const values = new Map(result.scales.map((scale) => [scale.driver, scale.value]));
  const ledgers = numericRangeFallbackA.map((row, rowIndex) => row.reduce(
    (sum, coefficient, column) => sum + coefficient * (values.get(`RangeX${column}`) ?? NaN),
    -numericRangeFallbackB[rowIndex] * (values.get(`RangeF${rowIndex}`) ?? NaN),
  ));
  check(`线上 range 求解失败不隐藏主解（${reversed ? '逆序' : '正序'}）`,
    result.verification?.complete === true
      && result.verification.issues.length === 0
      && variables.every((driver) => {
        const scale = result.scales.find((entry) => entry.driver === driver.id);
        return scale != null && Number.isFinite(scale.value)
          && scale.indeterminateReason !== 'verification-incomplete';
      })
      && (!reversed || result.scales.some((scale) => (
        scale.indeterminateReason === 'numeric-range-unavailable'
      )))
      && fixed.every((driver) => values.get(driver.id) === 1)
      && ledgers.every((residual) => Number.isFinite(residual) && Math.abs(residual) <= 1e-5),
    { result, ledgers });
  const canvas = canvasFor({ drivers, boundaries: [] });
  const published = solveGraph(canvas.nodes, canvas.edges, { exactVerification: false });
  check(`Store 仍发布 range 失败时的有限台数与边值（${reversed ? '逆序' : '正序'}）`,
    published.conflict == null
      && published.solveTrace.verification?.complete === true
      && variables.every((driver) => {
        const process = published.solveTrace.processes[driver.id];
        return process != null && Number.isFinite(process.actualScale)
          && process.indeterminateReason !== 'verification-incomplete'
          && process.recipes.length === 1;
      })
      && (!reversed || variables.some((driver) => (
        published.solveTrace.processes[driver.id]?.indeterminateReason === 'numeric-range-unavailable'
      )))
      && variables.every((driver) => [0, 1].every((port) => {
        const edge = published.solveTrace.edges[`${driver.id}:edge:${port}`];
        return edge != null && Number.isFinite(edge.value)
          && edge.indeterminateReason !== 'verification-incomplete';
      }))
      && published.balance.length === 2,
    published.solveTrace);
}

// If inter-region planning has to use a feasible numeric representative
// because only its secondary range LP failed, preserve the recommendation and
// mark its certainty conservatively instead of turning the whole graph into a
// verification failure that Store would erase.
const numericBreakpointFallback = solveMinMax({
  drivers: [
    { id: 'KnownSource', fixedCount: 1, recipes: [{ id: 'known-source', rates: { Shared: 1 } }] },
    { id: 'PlannedConsumer', recipes: [{ id: 'planned-consumer', rates: { Shared: -1, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'Shared', balanceBreakpoint: true },
    { material: 'Product', minExport: 1 },
  ],
  breakpointSupplies: [],
  breakpointSupplyNumericFallbacks: [{
    id: 'numeric-fallback-fixture',
    material: 'Shared',
    regionId: 'source-region',
    regionDriverIds: ['KnownSource'],
    producerDriverIds: ['KnownSource'],
    recipients: [{ regionId: 'consumer-region', regionDriverIds: ['PlannedConsumer'], consumerDriverIds: ['PlannedConsumer'] }],
  }],
}, { exactVerification: false });
check('断点供给范围失败保留可行推荐值，只降低确定性而不转成验证拒答',
  numericBreakpointFallback.status === 'underdetermined'
    && numericBreakpointFallback.verification?.complete === true
    && scaleOf(numericBreakpointFallback, 'KnownSource')?.determined === true
    && scaleOf(numericBreakpointFallback, 'KnownSource')?.value === 1
    && scaleOf(numericBreakpointFallback, 'PlannedConsumer')?.value === 1
    && scaleOf(numericBreakpointFallback, 'PlannedConsumer')?.indeterminateReason === 'numeric-range-unavailable'
    && edgeOf(numericBreakpointFallback, 'PlannedConsumer', 'Product')?.value === 1
    && edgeOf(numericBreakpointFallback, 'PlannedConsumer', 'Product')?.indeterminateReason === 'numeric-range-unavailable',
  numericBreakpointFallback);

// 无效守恒不能退回温变节点的“每单位 1 g/s”预览速率，再用 Heat=0 解出假温度。
const thermalCanvas = canvasFor(contradiction(5e-7, false));
thermalCanvas.nodes = thermalCanvas.nodes.map((node) => node.id === 'M' ? {
  ...node,
  data: { kind: 'material', materialId: 'Water', temperature: { mode: 'fixed', valueC: 20 } },
} : node);
thermalCanvas.nodes.push(
  {
    id: 'Heating', type: 'process', position: { x: 0, y: 0 },
    data: { kind: 'process', processId: TEMPERATURE_HEATING.processId, temperatureChange: { materialId: 'Water' } },
  },
  {
    id: 'HotWater', type: 'material', position: { x: 0, y: 0 },
    data: {
      kind: 'material', materialId: 'Water',
      temperature: { mode: 'variable', variableId: 'temperature-x', variableName: 'x' },
    },
  },
  {
    id: 'H', type: 'material', position: { x: 0, y: 0 },
    data: { kind: 'material', materialId: 'Heat', externalPort: { mode: 'pin', value: 0 } },
  },
);
thermalCanvas.edges.push(
  { id: 'Heating:in', type: 'rate', source: 'M', target: 'Heating', data: { rate: 1, continuous: true } },
  { id: 'Heating:out', type: 'rate', source: 'Heating', target: 'HotWater', data: { rate: 1, continuous: true } },
  {
    id: 'Heating:heat', type: 'rate', source: 'H', target: 'Heating',
    data: { rate: 0, continuous: true, thermalPending: true },
  },
);
const thermalResult = solveGraph(thermalCanvas.nodes, thermalCanvas.edges, { exactVerification: true });
const hotWater = thermalResult.nodes.find((node) => node.id === 'HotWater')?.data;
check('认证失败的实际流量不会退回每单位速率，伪造已解热流或输出温度',
  thermalResult.conflict == null
    && thermalResult.solveTrace.processes.Heating?.indeterminateReason === 'verification-incomplete'
    && thermalResult.solveTrace.processes.Heating.actualScale == null
    && thermalResult.solveTrace.edges['Heating:heat']?.determined === false
    && thermalResult.solveTrace.edges['Heating:heat'].value == null
    && hotWater?.kind === 'material' && hotWater.temperature?.valueC == null
    && !thermalResult.balance.some((entry) => entry.nodeId === 'H'),
  { trace: thermalResult.solveTrace, hotWater, balance: thermalResult.balance });

if (failures > 0) throw new Error(`${failures} verification feasibility checks failed`);
console.log('\n可行性认证与数量发布回归全部通过 ✅');
