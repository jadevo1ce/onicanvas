// 平衡断点兜底必须保留完整最优面：多个等价外补口不能按 simplex
// 当前顶点随机留一个，真正在全部最优解中都不会输入的无关口仍应关闭。
import type { Edge, Node } from '@xyflow/react';
import { solveGraph } from '../store';
import type { AppNodeData, MaterialExternalPort } from '../types';
import { solveIntMinMax } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { addEmptyUpstreamBranches } from './fixtures/emptyBreakpointUpstream';

let failures = 0;

const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};

const material = (id: string, externalPort: MaterialExternalPort): Node<AppNodeData> => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Water', externalPort },
});

const openMaterial = (id: string): Node<AppNodeData> => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Water' },
});

const integerIsolationMaterial = (
  id: string,
  materialId: string,
  externalPort?: MaterialExternalPort,
): Node<AppNodeData> => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId, ...(externalPort ? { externalPort } : {}) },
});

const driverEdge = (id: string, source: string, target: string): Edge => ({
  id,
  source,
  target,
  type: 'rate',
  data: { driver: { ratio: 1 }, continuous: true },
});

const plantProcess = (id: string): Node<AppNodeData> => ({
  id,
  type: 'process',
  position: { x: 0, y: 0 },
  data: {
    kind: 'process',
    processId: 'p:DewPalm',
    recipeIds: ['p:DewPalm'],
    plant: { wild: false, mutation: null },
  },
});

const processEdge = (id: string, source: string, target: string): Edge => ({
  id,
  source,
  target,
  type: 'rate',
  data: { rate: 1, continuous: true },
});


const nodes = [
  material('A', { mode: 'balance', dir: 'out' }),
  material('B', { mode: 'balance', dir: 'out' }),
  material('P', { mode: 'pin', value: 1 }),
  material('Q', { mode: 'pin', value: 1 }),
  // C 所在分量也有两个硬锚点，会进入候选 relaxed 口集；但其最优面最大输入为 0。
  material('C', { mode: 'balance', dir: 'out' }),
  material('R', { mode: 'pin', value: 0 }),
  material('S', { mode: 'pin', value: 0 }),
];

const edges = [
  driverEdge('a-to-p', 'A', 'P'),
  driverEdge('b-to-p', 'B', 'P'),
  driverEdge('p-to-q', 'P', 'Q'),
  driverEdge('c-to-r', 'C', 'R'),
  driverEdge('r-to-s', 'R', 'S'),
];
addEmptyUpstreamBranches(nodes, edges);

const projectedGraph = storeToLinear(nodes, edges, { autoSlackOpenEnds: true }).graph;
// Explicitly forbid imports for the negative control; the canvas default now
// settles shortages directly, rather than entering a fallback after conflict.
const strictGraph = { ...projectedGraph, boundaries: projectedGraph.boundaries.map(boundary =>
  boundary.minimizeImport ? { ...boundary, exportOnly: true } : boundary) };
const relaxedGraph = {
  ...strictGraph,
  boundaries: strictGraph.boundaries.map((boundary) => (
    ['A', 'B', 'C'].includes(boundary.material)
      ? { ...boundary, exportOnly: undefined, importPriority: 1 }
      : boundary
  )),
};
const strict = solveIntMinMax(strictGraph);
const relaxed = solveIntMinMax(relaxedGraph);
const external = (materialId: string) => relaxed.externals.find((entry) => entry.material === materialId);

check('严格断点图确实不可解，同时放宽 A/B/C 后恢复可解',
  strict.status === 'conflict' && relaxed.status === 'underdetermined',
  { strict: strict.status, relaxed: relaxed.status });
check('A/B 都可在完整最优面上承担 0..2 的外补，不得按当前顶点删除任一口',
  external('A')?.determined === false
  && external('B')?.determined === false
  && (external('A')?.range?.min ?? Infinity) <= 1e-8
  && (external('B')?.range?.min ?? Infinity) <= 1e-8
  && Math.abs((external('A')?.range?.max ?? 0) - 2) <= 1e-8
  && Math.abs((external('B')?.range?.max ?? 0) - 2) <= 1e-8,
  { A: external('A'), B: external('B') });
check('真正无关的 C 在全部最优解中仍为 0',
  Math.abs(external('C')?.range?.max ?? external('C')?.value ?? Infinity) <= 1e-8,
  external('C'));

const original = solveGraph(nodes, edges);
const reversed = solveGraph([...nodes].reverse(), [...edges].reverse());
const sortedUndetermined = (result: typeof original) => [...result.undetermined].sort();
const hasArbitraryFallbackBalance = (result: typeof original) => result.balance.some((entry) => (
  ['A', 'B'].includes(entry.nodeId) && entry.net < -1e-8
));

check('画布兜底保留 A/B 等价外补面，不伪造唯一确定断点',
  original.solveTrace.status === 'underdetermined'
  && original.undetermined.includes('A')
  && original.undetermined.includes('B')
  && !original.undetermined.includes('C')
  && !hasArbitraryFallbackBalance(original),
  { status: original.solveTrace.status, balance: original.balance, undetermined: original.undetermined });
check('反转节点和边顺序后仍保留同一欠定面',
  reversed.solveTrace.status === 'underdetermined'
  && JSON.stringify(sortedUndetermined(original)) === JSON.stringify(sortedUndetermined(reversed))
  && !hasArbitraryFallbackBalance(reversed),
  { original: sortedUndetermined(original), reversed: sortedUndetermined(reversed), balance: reversed.balance });

// 纯连续分量的 range 已经能证明某口在完整最优面上不会输入。
// B 虽与必需外补的 A 连通，但只是可选的下游输出支路，不应被保守放宽。
const continuousUniqueNodes = [
  material('unique-A', { mode: 'balance', dir: 'out' }),
  material('unique-P', { mode: 'pin', value: 1 }),
  material('unique-Q', { mode: 'pin', value: 1 }),
  material('unique-B', { mode: 'balance', dir: 'out' }),
];
const continuousUniqueEdges = [
  driverEdge('unique-a-to-p', 'unique-A', 'unique-P'),
  driverEdge('unique-p-to-q', 'unique-P', 'unique-Q'),
  driverEdge('unique-p-to-b', 'unique-P', 'unique-B'),
];
addEmptyUpstreamBranches(continuousUniqueNodes, continuousUniqueEdges);
const continuousUnique = solveGraph(continuousUniqueNodes, continuousUniqueEdges);
const continuousUniqueReversed = solveGraph(
  [...continuousUniqueNodes].reverse(),
  [...continuousUniqueEdges].reverse(),
);
const preservesContinuousUniqueFallback = (result: typeof continuousUnique) => {
  const input = result.balance.find((entry) => entry.nodeId === 'unique-A')?.net;
  return result.solveTrace.status === 'determined'
    && Math.abs((input ?? Infinity) + 2) <= 1e-8
    && !result.undetermined.includes('unique-B')
    && !result.balance.some((entry) => entry.nodeId === 'unique-B' && entry.net < -1e-8);
};

check('纯连续同分量中 range.max=0 的 B 仍恢复只输出',
  preservesContinuousUniqueFallback(continuousUnique),
  { status: continuousUnique.solveTrace.status, balance: continuousUnique.balance, undetermined: continuousUnique.undetermined });
check('纯连续唯一外补路径反序后仍保持确定',
  preservesContinuousUniqueFallback(continuousUniqueReversed),
  { status: continuousUniqueReversed.solveTrace.status, balance: continuousUniqueReversed.balance, undetermined: continuousUniqueReversed.undetermined });

// 组件里存在未固定离散过程，不代表每个同组件断点都可能成为整数替代路线。
// B 是 P 的终端输出支路，没有任何 material→consumer→硬锚路径，不能反向输入
// 满足 DewPalm；唯一可能兜底的是它的硫输入 A。
const discreteUniqueNodes = [
  integerIsolationMaterial('discrete-unique-A', 'Sulfur', { mode: 'balance', dir: 'out' }),
  plantProcess('discrete-unique-plant'),
  integerIsolationMaterial('discrete-unique-P', 'PalmWood', { mode: 'pin', value: 0 }),
  integerIsolationMaterial('discrete-unique-Q', 'PalmWood', { mode: 'pin', value: 100 }),
  integerIsolationMaterial('discrete-unique-B', 'PalmWood', { mode: 'balance', dir: 'out' }),
];

const discreteUniqueEdges = [
  processEdge('discrete-unique-a-to-plant', 'discrete-unique-A', 'discrete-unique-plant'),
  processEdge('discrete-unique-plant-to-p', 'discrete-unique-plant', 'discrete-unique-P'),
  driverEdge('discrete-unique-p-to-q', 'discrete-unique-P', 'discrete-unique-Q'),
  driverEdge('discrete-unique-p-to-b', 'discrete-unique-P', 'discrete-unique-B'),
];
addEmptyUpstreamBranches(discreteUniqueNodes, discreteUniqueEdges);

const discreteUnique = solveGraph(discreteUniqueNodes, discreteUniqueEdges);
const discreteUniqueReversed = solveGraph([...discreteUniqueNodes].reverse(), [...discreteUniqueEdges].reverse());
const preservesDiscreteUniqueFallback = (result: typeof discreteUnique) => {
  const plant = result.solveTrace.processes['discrete-unique-plant'];
  const input = result.balance.find((entry) => entry.nodeId === 'discrete-unique-A')?.net;
  return result.solveTrace.status === 'determined'
    && result.undetermined.length === 0
    && plant?.determined === true
    && Math.abs((plant.actualScale ?? Infinity) - 1) <= 1e-8
    && (input ?? 0) < -1e-8
    && !result.balance.some((entry) => entry.nodeId === 'discrete-unique-B');
};

check('离散组件中无下游硬锚路径的 B 不会伪装成替代输入断点',
  preservesDiscreteUniqueFallback(discreteUnique),
  { status: discreteUnique.solveTrace.status, balance: discreteUnique.balance, undetermined: discreteUnique.undetermined });
check('反序后离散组件仍只有 A 是确定的兜底输入',
  preservesDiscreteUniqueFallback(discreteUniqueReversed),
  { status: discreteUniqueReversed.solveTrace.status, balance: discreteUniqueReversed.balance, undetermined: discreteUniqueReversed.undetermined });

// 两个独立离散驱动分别从 A/B 取料，任一株粘胶棕榈都能满足同一份 PalmWood 需求。
// 连续根恰好落在某个整数顶点时，仍必须保留另一个等价整数候选可使用的断点。
const discreteNodes: Node<AppNodeData>[] = [
  { ...material('discrete-A', { mode: 'balance', dir: 'out' }), data: { kind: 'material' as const, materialId: 'Sulfur', externalPort: { mode: 'balance' as const, dir: 'out' as const } } },
  { ...material('discrete-B', { mode: 'balance', dir: 'out' }), data: { kind: 'material' as const, materialId: 'Sulfur', externalPort: { mode: 'balance' as const, dir: 'out' as const } } },
  plantProcess('discrete-plant-A'),
  plantProcess('discrete-plant-B'),
  { ...material('discrete-P', { mode: 'pin', value: 0 }), data: { kind: 'material' as const, materialId: 'PalmWood', externalPort: { mode: 'pin' as const, value: 0 } } },
  { ...material('discrete-Q', { mode: 'pin', value: 100 }), data: { kind: 'material' as const, materialId: 'PalmWood', externalPort: { mode: 'pin' as const, value: 100 } } },
  material('discrete-C', { mode: 'balance', dir: 'out' }),
  material('discrete-R', { mode: 'pin', value: 0 }),
  material('discrete-S', { mode: 'pin', value: 0 }),
];

const discreteEdges = [
  processEdge('discrete-a-to-plant', 'discrete-A', 'discrete-plant-A'),
  processEdge('discrete-plant-a-to-p', 'discrete-plant-A', 'discrete-P'),
  processEdge('discrete-b-to-plant', 'discrete-B', 'discrete-plant-B'),
  processEdge('discrete-plant-b-to-p', 'discrete-plant-B', 'discrete-P'),
  driverEdge('discrete-p-to-q', 'discrete-P', 'discrete-Q'),
  driverEdge('discrete-c-to-r', 'discrete-C', 'discrete-R'),
  driverEdge('discrete-r-to-s', 'discrete-R', 'discrete-S'),
];
addEmptyUpstreamBranches(discreteNodes, discreteEdges);

const discreteOriginal = solveGraph(discreteNodes, discreteEdges);
const discreteReversed = solveGraph([...discreteNodes].reverse(), [...discreteEdges].reverse());
const preservesDiscreteFallbackFace = (result: typeof discreteOriginal) => (
  result.solveTrace.status === 'underdetermined'
  && result.undetermined.includes('discrete-A')
  && result.undetermined.includes('discrete-B')
  && !result.undetermined.includes('discrete-C')
  && !result.balance.some((entry) => (
    ['discrete-A', 'discrete-B'].includes(entry.nodeId) && entry.net < -1e-8
  ))
);

check('独立离散候选保留 A/B 等价外补面，不发布任意 balance',
  preservesDiscreteFallbackFace(discreteOriginal),
  { status: discreteOriginal.solveTrace.status, balance: discreteOriginal.balance, undetermined: discreteOriginal.undetermined });
check('反转离散驱动和边界顺序后仍保留 A/B 等价外补面',
  preservesDiscreteFallbackFace(discreteReversed),
  { status: discreteReversed.solveTrace.status, balance: discreteReversed.balance, undetermined: discreteReversed.undetermined });

// 固定 A 一株后，最小外补预算已全部用于它；再启动 B 会新增不必要的进口。
// 连续外包络能证明 B 不能进口，故应完整确定，而不是沿用旧保守歧义标记。
const fixedDiscreteNodes = discreteNodes.map((node) => node.id === 'discrete-plant-A'
  ? { ...node, data: { ...node.data, pinned: true, count: 1 } }
  : node);
const fixedDiscreteOriginal = solveGraph(fixedDiscreteNodes, discreteEdges);
const fixedDiscreteReversed = solveGraph([...fixedDiscreteNodes].reverse(), [...discreteEdges].reverse());
const preservesPinnedDriver = (result: typeof fixedDiscreteOriginal) => {
  const trace = result.solveTrace.processes['discrete-plant-A'];
  const node = result.nodes.find((candidate) => candidate.id === 'discrete-plant-A');
  const count = node?.data.kind === 'process' ? node.data.count : undefined;
  return result.solveTrace.status === 'determined'
    && !result.undetermined.includes('discrete-A')
    && !result.undetermined.includes('discrete-B')
    && !result.undetermined.includes('discrete-plant-A')
    && count === 1
    && trace?.actualScale === 1
    && trace.determined
    && trace.recipes.every((recipe) => recipe.determined);
};

check('固定一株后不为另一条路线新增外补，用户固定量仍确定',
  preservesPinnedDriver(fixedDiscreteOriginal),
  { trace: fixedDiscreteOriginal.solveTrace.processes['discrete-plant-A'], undetermined: fixedDiscreteOriginal.undetermined });
check('反序后用户硬钉台数仍保持确定',
  preservesPinnedDriver(fixedDiscreteReversed),
  { trace: fixedDiscreteReversed.solveTrace.processes['discrete-plant-A'], undetermined: fixedDiscreteReversed.undetermined });

const transportMaterial = (
  id: string,
  role: 'deposit' | 'withdraw',
  channel = '#3f8fd8',
  priority = 5,
): Node<AppNodeData> => ({
  ...openMaterial(id),
  data: { kind: 'material', materialId: 'Water', transport: { channel, role, priority } },
});
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) <= 1e-8;
const sortedPoolState = (result: ReturnType<typeof solveGraph>) => JSON.stringify({
  ports: [...result.poolPorts].sort((left, right) => left.matNodeId.localeCompare(right.matNodeId)),
  balances: [...result.poolBalance].sort((left, right) => left.poolNodeId.localeCompare(right.poolNodeId)),
});

// 两组均只有取出端的运输池各有一个自动输入口，共同满足总需求 2。
// 来源完全等价时每组都可承担 0..2；不能把当前顶点选中的来源伪装成唯一答案。
const poolNodes = [
  transportMaterial('pool-withdraw-blue', 'withdraw'),
  transportMaterial('pool-withdraw-red', 'withdraw', '#e85f5c'),
  material('pool-P', { mode: 'pin', value: 1 }),
  material('pool-Q', { mode: 'pin', value: 1 }),
];

const poolEdges = [
  driverEdge('pool-blue-to-p', 'pool-withdraw-blue', 'pool-P'),
  driverEdge('pool-red-to-p', 'pool-withdraw-red', 'pool-P'),
  driverEdge('pool-p-to-q', 'pool-P', 'pool-Q'),
];

const poolOriginal = solveGraph(poolNodes, poolEdges);
const poolReversed = solveGraph([...poolNodes].reverse(), [...poolEdges].reverse());
const poolGraph = storeToLinear(poolNodes, poolEdges, { autoSlackOpenEnds: true }).graph;
const poolCore = solveIntMinMax(poolGraph);
const poolGraphReversed = storeToLinear(
  [...poolNodes].reverse(), [...poolEdges].reverse(), { autoSlackOpenEnds: true },
).graph;
const poolCoreReversed = solveIntMinMax(poolGraphReversed);
const ordinarySources = solveGraph(poolNodes.map((node) => node.data.kind === 'material' && node.data.transport
  ? { ...node, data: { ...node.data, transport: undefined } } : node), poolEdges);
const preservesWithdrawOnlySourceChoices = (
  result: typeof poolOriginal, core: typeof poolCore, graph: typeof poolGraph,
) => {
  const sources = graph.boundaries.filter((boundary) => boundary.material.startsWith('pool:'));
  const inputs = core.externals.filter((entry) => sources.some((source) => source.material === entry.material));
  const routes = ['pool-blue-to-p', 'pool-red-to-p']
    .map((id) => core.scales.find((scale) => scale.driver === `${id}:driver`));
  const fixedRoute = core.scales.find((scale) => scale.driver === 'pool-p-to-q:driver');
  return ordinarySources.solveTrace.status === 'underdetermined'
    && ordinarySources.conflict == null
    && core.status === 'underdetermined' && core.verification?.complete === true
    && (graph.strictClosedMaterials?.length ?? 0) === 0
    && sources.length === 2 && sources.every((source) => source.importOnly === true
      && source.directionOrigin === 'model' && !source.balanceBreakpoint && !source.exportOnly)
    && graph.boundaries.length === 4
    && inputs.length === 2 && inputs.every((input) => !input.determined
      && input.indeterminateReason === 'multiple-solutions'
      && near(input.range?.min, 0) && near(input.range?.max, 2))
    && near(inputs.reduce((sum, input) => sum + input.value, 0), 2)
    && routes.every((route) => route && !route.determined && near(route.range?.min, 0) && near(route.range?.max, 2))
    && fixedRoute?.determined === true && near(fixedRoute.value, 1)
    && result.solveTrace.status === 'underdetermined'
    && result.conflict == null && result.solveIncomplete == null
    && result.solveTrace.verification?.complete === true
    && result.poolPorts.length === 2
    && result.poolPorts.every((port) => port.role === 'withdraw' && !port.determined
      && port.indeterminateReason === 'multiple-solutions' && near(port.value, 0)
      && port.range?.min === 0 && port.range.max === 2)
    && result.poolBalance.length === 2
    && result.poolBalance.every((pool) => !pool.determined
      && near(pool.deposited, 0) && near(pool.withdrawn, 0) && near(pool.net, 0)
      && pool.autoInput?.determined === false && near(pool.autoInput.value, 0)
      && pool.autoInput.indeterminateReason === 'multiple-solutions')
    && !result.balance.some((entry) => entry.nodeId.startsWith('pool-withdraw') && entry.net < -1e-8);
};

check('无送入端的两组池自动输入，等价来源各保留0..2的真实欠定范围',
  preservesWithdrawOnlySourceChoices(poolOriginal, poolCore, poolGraph),
  { status: poolOriginal.solveTrace.status, core: poolCore, poolBalance: poolOriginal.poolBalance, poolPorts: poolOriginal.poolPorts });
check('反转节点和边后自动来源最优面不变，不发布任意选中的输入量',
  preservesWithdrawOnlySourceChoices(poolReversed, poolCoreReversed, poolGraphReversed)
  && sortedPoolState(poolOriginal) === sortedPoolState(poolReversed),
  { status: poolReversed.solveTrace.status, core: poolCoreReversed, poolBalance: poolReversed.poolBalance, poolPorts: poolReversed.poolPorts });

// 送入 2、两条等价取出路径共同消费 2：送入量确定，各取出量为 0..2。
// 池不允许外排；聚合尚未逐口确定时不能把确定送入的“部分和 +2”显示成净额。
const mixedPoolNodes = [
  material('mixed-pool-supply', { mode: 'pin', value: -2 }),
  transportMaterial('mixed-pool-deposit', 'deposit'),
  transportMaterial('mixed-pool-withdraw-a', 'withdraw'),
  transportMaterial('mixed-pool-withdraw-b', 'withdraw'),
  material('mixed-pool-P', { mode: 'pin', value: 1 }),
  material('mixed-pool-Q', { mode: 'pin', value: 1 }),
];

const mixedPoolEdges = [
  driverEdge('mixed-pool-supply-to-deposit', 'mixed-pool-supply', 'mixed-pool-deposit'),
  driverEdge('mixed-pool-withdraw-a-to-p', 'mixed-pool-withdraw-a', 'mixed-pool-P'),
  driverEdge('mixed-pool-withdraw-b-to-p', 'mixed-pool-withdraw-b', 'mixed-pool-P'),
  driverEdge('mixed-pool-p-to-q', 'mixed-pool-P', 'mixed-pool-Q'),
];

const mixedPoolOriginal = solveGraph(mixedPoolNodes, mixedPoolEdges);
const mixedPoolReversed = solveGraph([...mixedPoolNodes].reverse(), [...mixedPoolEdges].reverse());
const mixedCore = solveIntMinMax(storeToLinear(mixedPoolNodes, mixedPoolEdges, { autoSlackOpenEnds: true }).graph);
const mixedCoreReversed = solveIntMinMax(storeToLinear(
  [...mixedPoolNodes].reverse(), [...mixedPoolEdges].reverse(), { autoSlackOpenEnds: true },
).graph);
const suppressesPartialPoolAggregate = (result: typeof mixedPoolOriginal, core: typeof mixedCore) => {
  const supply = core.scales.find((scale) => scale.driver === 'mixed-pool-supply-to-deposit:driver');
  const routes = ['mixed-pool-withdraw-a-to-p', 'mixed-pool-withdraw-b-to-p']
    .map((id) => core.scales.find((scale) => scale.driver === `${id}:driver`));
  const deposit = result.poolPorts.find((port) => port.matNodeId === 'mixed-pool-deposit');
  const withdrawals = result.poolPorts.filter((port) => port.role === 'withdraw');
  const aggregate = result.poolBalance[0];
  return result.solveTrace.status === 'underdetermined'
    && result.conflict == null && result.solveIncomplete == null
    && result.solveTrace.verification?.complete === true
    && core.verification?.complete === true
    && supply?.determined === true
    && near(supply.value, 2)
    && routes.every((route) => route && !route.determined && near(route.range?.min, 0) && near(route.range?.max, 2))
    && core.externals.every((entry) => !entry.material.startsWith('pool:'))
    && result.poolPorts.length === 3 && deposit?.role === 'deposit' && deposit.determined && near(deposit.value, 2)
    && withdrawals.length === 2 && withdrawals.every((port) => !port.determined && near(port.value, 0)
      && port.range?.min === 0 && port.range.max === 2)
    && deposit.range === undefined
    && result.poolBalance.length === 1 && !aggregate.determined
    && near(aggregate.deposited, 0) && near(aggregate.withdrawn, 0) && near(aggregate.net, 0)
    && result.balance.filter((entry) => entry.nodeId.startsWith('mixed-pool-deposit') || entry.nodeId.startsWith('mixed-pool-withdraw'))
      .every((entry) => Math.abs(entry.net) <= 1e-8);
};

check('同池混合确定/欠定端口时不把确定部分和伪装成管线净额',
  suppressesPartialPoolAggregate(mixedPoolOriginal, mixedCore),
  { status: mixedPoolOriginal.solveTrace.status, core: mixedCore, poolPorts: mixedPoolOriginal.poolPorts, poolBalance: mixedPoolOriginal.poolBalance });
check('反转同池端口顺序后仍清空欠定聚合的部分和',
  suppressesPartialPoolAggregate(mixedPoolReversed, mixedCoreReversed)
  && sortedPoolState(mixedPoolOriginal) === sortedPoolState(mixedPoolReversed),
  { status: mixedPoolReversed.solveTrace.status, core: mixedCoreReversed, poolPorts: mixedPoolReversed.poolPorts, poolBalance: mixedPoolReversed.poolBalance });

const hasStrictHealthyPool = (result: ReturnType<typeof solveGraph>, prefix: string) => {
  const aggregate = result.poolBalance[0];
  return result.poolBalance.length === 1 && aggregate.determined
    && near(aggregate.deposited, 2) && near(aggregate.withdrawn, 2) && near(aggregate.net, 0)
    && result.poolPorts.length === 2
    && (['deposit', 'withdraw'] as const).every((role) => {
      const port = result.poolPorts.find((candidate) => candidate.matNodeId === `${prefix}-${role}`);
      const local = result.balance.find((entry) => entry.nodeId === `${prefix}-${role}`);
      return port?.role === role && port.determined && near(port.value, 2)
        && local != null && near(local.flow, 2) && near(local.net, 0);
    })
    && near(result.balance.find((entry) => entry.nodeId === `${prefix}-raw`)?.net, -2);
};

// 一个分量需要断点兜底，不得顺带放宽另一个本来严格可解的健康分量。
// 蓝色运输池必须保持内部闭合，即使 deposit priority=1 也不能绕过实际供给。若误开池外补，
// 求解器会因路径更短而跳过 Raw→deposit，故本例能观测跨组件误放宽。
const isolatedComponentNodes = [
  material('isolated-conflict-A', { mode: 'balance', dir: 'out' }),
  material('isolated-conflict-P', { mode: 'pin', value: 1 }),
  material('isolated-conflict-Q', { mode: 'pin', value: 1 }),
  openMaterial('isolated-pool-raw'),
  transportMaterial('isolated-pool-deposit', 'deposit', '#3f8fd8', 1),
  transportMaterial('isolated-pool-withdraw', 'withdraw'),
  material('isolated-pool-R', { mode: 'pin', value: 1 }),
  material('isolated-pool-S', { mode: 'pin', value: 1 }),
];

const isolatedComponentEdges = [
  driverEdge('isolated-conflict-a-to-p', 'isolated-conflict-A', 'isolated-conflict-P'),
  driverEdge('isolated-conflict-p-to-q', 'isolated-conflict-P', 'isolated-conflict-Q'),
  driverEdge('isolated-pool-raw-to-deposit', 'isolated-pool-raw', 'isolated-pool-deposit'),
  driverEdge('isolated-pool-withdraw-to-r', 'isolated-pool-withdraw', 'isolated-pool-R'),
  driverEdge('isolated-pool-r-to-s', 'isolated-pool-R', 'isolated-pool-S'),
];
addEmptyUpstreamBranches(isolatedComponentNodes, isolatedComponentEdges);

const isolatedComponentOriginal = solveGraph(isolatedComponentNodes, isolatedComponentEdges);
const isolatedComponentReversed = solveGraph(
  [...isolatedComponentNodes].reverse(),
  [...isolatedComponentEdges].reverse(),
);
const preservesStrictHealthyPoolComponent = (result: typeof isolatedComponentOriginal) => {
  const fallbackInput = result.balance.find((entry) => entry.nodeId === 'isolated-conflict-A')?.net;
  return result.solveTrace.status === 'determined'
    && result.conflict == null && result.solveIncomplete == null
    && result.solveTrace.verification?.complete === true
    && result.undetermined.length === 0
    && Math.abs((fallbackInput ?? Infinity) + 2) <= 1e-8
    && hasStrictHealthyPool(result, 'isolated-pool');
};

check('A 分量兜底时独立健康蓝池仍由 Raw→deposit 内部满足',
  preservesStrictHealthyPoolComponent(isolatedComponentOriginal),
  {
    status: isolatedComponentOriginal.solveTrace.status,
    balance: isolatedComponentOriginal.balance,
    poolBalance: isolatedComponentOriginal.poolBalance,
  });
check('反转全部节点和边后仍不放宽独立健康蓝池',
  preservesStrictHealthyPoolComponent(isolatedComponentReversed)
  && sortedPoolState(isolatedComponentOriginal) === sortedPoolState(isolatedComponentReversed),
  {
    status: isolatedComponentReversed.solveTrace.status,
    balance: isolatedComponentReversed.balance,
    poolBalance: isolatedComponentReversed.poolBalance,
  });

// 整数不可行的组件也必须局部识别。DewPalm 连续规模恰为 1.5 株：U 只够
// 连续用量，取整到 2 株后必须从 A 断点补差；旁边独立蓝池仍应走 Raw→deposit，
// 不能因整数冲突证据较粗而被一起开放外补。
const integerIsolationSkeleton = [
  integerIsolationMaterial('integer-isolated-U', 'Sulfur', { mode: 'pin', value: -1 }),
  integerIsolationMaterial('integer-isolated-A', 'Sulfur', { mode: 'balance', dir: 'out' }),
  plantProcess('integer-isolated-plant'),
  integerIsolationMaterial('integer-isolated-P', 'PalmWood', { mode: 'pin', value: 1 }),
  openMaterial('integer-isolated-pool-raw'),
  transportMaterial('integer-isolated-pool-deposit', 'deposit', '#3f8fd8', 1),
  transportMaterial('integer-isolated-pool-withdraw', 'withdraw'),
  material('integer-isolated-pool-R', { mode: 'pin', value: 1 }),
  material('integer-isolated-pool-S', { mode: 'pin', value: 1 }),
];

const integerIsolationEdges = [
  driverEdge('integer-isolated-u-to-a', 'integer-isolated-U', 'integer-isolated-A'),
  processEdge('integer-isolated-a-to-plant', 'integer-isolated-A', 'integer-isolated-plant'),
  processEdge('integer-isolated-plant-to-p', 'integer-isolated-plant', 'integer-isolated-P'),
  driverEdge('integer-isolated-pool-raw-to-deposit', 'integer-isolated-pool-raw', 'integer-isolated-pool-deposit'),
  driverEdge('integer-isolated-pool-withdraw-to-r', 'integer-isolated-pool-withdraw', 'integer-isolated-pool-R'),
  driverEdge('integer-isolated-pool-r-to-s', 'integer-isolated-pool-R', 'integer-isolated-pool-S'),
];

const integerIsolationRecipe = storeToLinear(
  integerIsolationSkeleton,
  integerIsolationEdges,
  { autoSlackOpenEnds: true },
).graph.drivers.find((driver) => driver.id === 'integer-isolated-plant')?.recipes[0];
const sulfurPerPlant = -(integerIsolationRecipe?.rates['integer-isolated-A'] ?? 0);
const woodPerPlant = integerIsolationRecipe?.rates['integer-isolated-P'] ?? 0;
const integerIsolationNodes = integerIsolationSkeleton.map((node): Node<AppNodeData> => {
  if (node.id === 'integer-isolated-U' && node.data.kind === 'material') {
    return { ...node, data: { ...node.data, externalPort: { mode: 'pin', value: -(sulfurPerPlant * 1.5) } } };
  }
  if (node.id === 'integer-isolated-P' && node.data.kind === 'material') {
    return { ...node, data: { ...node.data, externalPort: { mode: 'pin', value: woodPerPlant * 1.5 } } };
  }
  return node;
});

const integerIsolationProjection = storeToLinear(
  integerIsolationNodes,
  integerIsolationEdges,
  { autoSlackOpenEnds: true },
).graph;
const integerIsolationStrict = solveIntMinMax({ ...integerIsolationProjection,
  boundaries: integerIsolationProjection.boundaries.map(boundary =>
    boundary.minimizeImport ? { ...boundary, exportOnly: true } : boundary),
});
const integerIsolationOriginal = solveGraph(integerIsolationNodes, integerIsolationEdges);
const integerIsolationReversed = solveGraph(
  [...integerIsolationNodes].reverse(),
  [...integerIsolationEdges].reverse(),
);
const preservesStrictPoolBesideIntegerFallback = (result: typeof integerIsolationOriginal) => {
  const plant = result.solveTrace.processes['integer-isolated-plant'];
  const fallbackInput = result.balance.find((entry) => entry.nodeId === 'integer-isolated-A')?.net;
  const supplyAdjustment = result.balance.find((entry) => entry.nodeId === 'integer-isolated-U')?.net;
  return sulfurPerPlant > 0
    && woodPerPlant > 0
    && result.solveTrace.status === 'determined'
    && result.conflict == null && result.undetermined.length === 0
    && result.solveIncomplete == null
    && result.solveTrace.verification?.complete === true
    && plant?.determined === true
    && Math.abs((plant.actualScale ?? Infinity) - 2) <= 1e-8
    // 固定供给节点的 net 已扣除用户供给值；两处新增外补之和必须恰好补齐半株。
    && fallbackInput != null && fallbackInput < -1e-8 && supplyAdjustment != null
    && near(fallbackInput + supplyAdjustment, -0.5 * sulfurPerPlant)
    && hasStrictHealthyPool(result, 'integer-isolated-pool');
};

check('fixture 的严格图先在 integer-rounding 阶段不可行',
  integerIsolationStrict.status === 'conflict'
    && integerIsolationStrict.conflict?.phase === 'integer-rounding',
  { status: integerIsolationStrict.status, conflict: integerIsolationStrict.conflict });
check('整数 A 断点兜底时独立健康蓝池仍由 Raw→deposit 内部满足',
  preservesStrictPoolBesideIntegerFallback(integerIsolationOriginal),
  {
    status: integerIsolationOriginal.solveTrace.status,
    verification: integerIsolationOriginal.solveTrace.verification,
    undetermined: integerIsolationOriginal.undetermined,
    balance: integerIsolationOriginal.balance,
    poolPorts: integerIsolationOriginal.poolPorts,
    sulfurPerPlant,
    poolBalance: integerIsolationOriginal.poolBalance,
    plant: integerIsolationOriginal.solveTrace.processes['integer-isolated-plant'],
  });
check('反序后整数冲突仍不会放宽独立健康蓝池',
  preservesStrictPoolBesideIntegerFallback(integerIsolationReversed)
  && sortedPoolState(integerIsolationOriginal) === sortedPoolState(integerIsolationReversed),
  {
    status: integerIsolationReversed.solveTrace.status,
    verification: integerIsolationReversed.solveTrace.verification,
    undetermined: integerIsolationReversed.undetermined,
    balance: integerIsolationReversed.balance,
    poolPorts: integerIsolationReversed.poolPorts,
    sulfurPerPlant,
    poolBalance: integerIsolationReversed.poolBalance,
    plant: integerIsolationReversed.solveTrace.processes['integer-isolated-plant'],
  });

console.log(failures === 0
  ? '\n平衡断点兜底最优面回归全部通过 ✅'
  : `\n平衡断点兜底最优面回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
