// Directed transport keeps local materials distinct; only source-only ledgers import.
import { isDeepStrictEqual } from 'node:util';
import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, MaterialNodeData, ProcessNodeData } from './types';
import { TEST_DRIVER_PROCESS_ID } from './data/testNodes';
import { processById } from './data/processes';
import { TEMPERATURE_HEATING } from './data/heatModel';
import {
  normalizeTransportData, pendingTransportNodeIds, transportChannelOf,
  transportPoolKeyOf, transportPriorityOf, transportRoleOf,
} from './transportGraph';
import { storeToLinear } from './calculation/integration/store-bridge';
import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

type AppNode = Node<AppNodeData>;
type Document = { nodes: AppNode[]; edges: Edge[] };
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-7;
const BLUE = '#3f8fd8', RED = '#e85f5c';
const material = (id: string, data: Partial<MaterialNodeData> = {}): AppNode => ({
  id, type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water', ...data },
});
const endpoint = (id: string, role: 'deposit' | 'withdraw', data: Partial<MaterialNodeData> = {}) => (
  material(id, { transport: { channel: BLUE, role }, ...data })
);
type Port = { id: string; material: string; direction: 'input' | 'output'; amount: number };
const addDriver = (document: Document, id: string, ports: Port[], fixedCount?: number, discrete = false) => {
  const data: ProcessNodeData = {
    kind: 'process', processId: TEST_DRIVER_PROCESS_ID,
    testDriver: { schemaVersion: 1, name: id, discrete, ports: ports.map(({ material: _material, ...port }) => port) },
    ...(fixedCount == null ? {} : { pinned: true, count: fixedCount }),
  };
  document.nodes.push({ id, type: 'process', position: { x: 0, y: 0 }, data });
  document.edges.push(...ports.map((port) => ({
    id: `${id}:${port.id}`, source: port.direction === 'input' ? port.material : id,
    target: port.direction === 'input' ? id : port.material, data: { testPort: { id: port.id } },
  })));
};
const project = (document: Document) => storeToLinear(document.nodes, document.edges, { autoSlackOpenEnds: true });
const scaleOf = (result: SolveResult, id: string) => result.scales
  .filter((scale) => scale.driver === id).reduce((sum, scale) => sum + scale.value, 0);

for (const role of ['deposit', 'withdraw'] as const) {
  const legacy: MaterialNodeData = { kind: 'material', materialId: 'Water', externalPort: { mode: 'pool', role, priority: 9, pool: ' 3F8FD8 ' } };
  const migrated = normalizeTransportData(legacy);
  check(`旧${role}保留方向/优先级迁移，不创建平衡断点`, migrated.transport?.channel === BLUE
    && migrated.transport.role === role && migrated.transport.priority === 9
    && migrated.externalPort == null && legacy.externalPort?.mode === 'pool'
    && normalizeTransportData(migrated) === migrated);
}
const newWins = normalizeTransportData({ kind: 'material', materialId: 'Water', transport: { channel: RED },
  externalPort: { mode: 'pool', role: 'withdraw', pool: BLUE, priority: 9 } });
check('独立transport优先，缺方向的共享旧档不能从legacy字段猜方向', newWins.transport?.channel === RED
  && newWins.externalPort == null && transportRoleOf(newWins) == null && transportPriorityOf(newWins) === 5
  && transportPoolKeyOf(newWins) == null);
check('legacy空通道保持默认绿色；非法优先级回到默认5',
  transportChannelOf({ kind: 'material', materialId: 'Water', externalPort: { mode: 'pool', role: 'deposit' } }) === '#58a65c'
    && transportPriorityOf({ kind: 'material', materialId: 'Water', transport: { channel: BLUE, role: 'deposit', priority: NaN } }) === 5);
const pending: Document = { nodes: [material('pending', { transport: { channel: BLUE } }), endpoint('ready', 'withdraw')], edges: [] };
const pendingBefore = structuredClone(pending);
const pendingProjection = project(pending);
check('直接bridge明确返回待配置ID并阻断，不生成部分线性图',
  isDeepStrictEqual(pendingTransportNodeIds(pending.nodes), ['pending'])
    && isDeepStrictEqual(pendingProjection.pendingTransportNodeIds, ['pending'])
    && pendingProjection.graph.drivers.length === 0 && pendingProjection.graph.boundaries.length === 0
    && isDeepStrictEqual(pending, pendingBefore));

const key = (data: Partial<MaterialNodeData>) => transportPoolKeyOf({
  kind: 'material', materialId: 'Water', transport: { channel: BLUE, role: 'deposit' }, ...data,
});
check('方向不改变池身份，通道/物质/主要元素分别隔离',
  key({}) === key({ transport: { channel: ' 3F8FD8 ', role: 'withdraw' } })
    && key({}) !== key({ transport: { channel: RED, role: 'deposit' } })
    && key({}) !== key({ materialId: 'Oxygen' })
    && key({ materialId: 'PowerStationTools', itemMaterial: { primaryElementId: 'Copper', source: 'manual' } })
      !== key({ materialId: 'PowerStationTools', itemMaterial: { primaryElementId: 'Aluminum', source: 'manual' } }));
check('自由通道/物质名含分隔符时池键仍无碰撞',
  key({ materialId: 'test-material:Water', transport: { channel: 'x', role: 'deposit' } })
    !== key({ materialId: 'Water', transport: { channel: 'x:test-material', role: 'withdraw' } })
    && key({ transport: { channel: '\ud800', role: 'deposit' } }) != null);
const isolated: Document = { nodes: [endpoint('a', 'deposit'), endpoint('b', 'withdraw')], edges: [] };
const isolatedGraph = project(isolated).graph;
const pool = key({})!;
check('两端连接为本地→池→本地连续driver，中间池不挂外部变量',
  isolatedGraph.drivers.length === 2 && isolatedGraph.boundaries.length === 0
    && isDeepStrictEqual(isolatedGraph.strictClosedMaterials, [pool])
    && isolatedGraph.drivers[0].id === 'a:pool'
    && isolatedGraph.drivers[0].recipes[0].rates.a === -1
    && isolatedGraph.drivers[0].recipes[0].rates[pool] === 1
    && isolatedGraph.drivers[1].recipes[0].rates.b === 1
    && isolatedGraph.drivers[1].recipes[0].rates[pool] === -1
    && isolatedGraph.drivers.every((driver) => !driver.discrete && driver.fixedCount == null && driver.capCount == null), isolatedGraph);
const isolatedResult = solveMinMax(isolatedGraph);
check('同时有送入和取出的空网络保持闭合，不生成隐式供给或外排',
  isolatedResult.status === 'determined' && isolatedResult.scales.every((scale) => scale.determined && near(scale.value, 0)));
for (const role of ['deposit', 'withdraw'] as const) {
  const one = project({ nodes: [endpoint('alone', role)], edges: [] }).graph;
  const result = solveIntMinMax(one);
  check(`孤立${role}没有需求时流量为零，只有纯取出池允许模型输入`,
    near(scaleOf(result, 'alone:pool'), 0)
      && (role === 'deposit' ? one.boundaries.length === 0
        && one.strictClosedMaterials?.includes(pool) === true
        : one.boundaries.length === 1 && one.boundaries[0].material === pool
          && one.boundaries[0].importOnly === true && one.boundaries[0].balanceBreakpoint == null
          && one.strictClosedMaterials == null));
}

// 3 × 已声明的 1/3 = 1。运输是模型提供的精确 1:1 关系，不能使完整源方程退回
// raw 1/3（略小于真实 1/3），否则严格认证会把同一可行图变成 artificial-residual。
const fractionSource: Graph['drivers'][number] = {
  id: 'fraction-source', fixedCount: 3,
  recipes: [{ id: 'source', rates: { a: 1 / 3 }, exactRates: { a: { numerator: '1', denominator: '3' } } }],
};
const fractionSink = (materialId: string): Graph['drivers'][number] => ({
  id: 'fraction-sink', fixedCount: 1,
  recipes: [{ id: 'sink', rates: { [materialId]: -1 }, exactRates: { [materialId]: { numerator: '-1', denominator: '1' } } }],
});
const directFraction = solveIntMinMax({ drivers: [fractionSource, fractionSink('a')], boundaries: [] });
check('完整来源的1/3产量乘3在普通直连图中完整认证',
  directFraction.status === 'determined' && directFraction.verification?.complete === true);
const transportedFraction: Graph = {
  ...isolatedGraph,
  drivers: [fractionSource, ...isolatedGraph.drivers, fractionSink('b')],
};
for (const reversed of [false, true]) {
  const result = solveIntMinMax({ ...transportedFraction,
    drivers: reversed ? [...transportedFraction.drivers].reverse() : transportedFraction.drivers,
  });
  check(`${reversed ? '逆序' : '正序'}通过真实bridge的运输driver后仍完整认证，两个端点各转运1且无外补或外排`,
    result.status === 'determined' && result.verification?.complete === true
      && result.scales.every((scale) => scale.determined)
      && near(scaleOf(result, 'fraction-source'), 3) && near(scaleOf(result, 'fraction-sink'), 1)
      && near(scaleOf(result, 'a:pool'), 1) && near(scaleOf(result, 'b:pool'), 1)
      && result.externals.length === 0,
    result);
}
const unprovenFraction = solveIntMinMax({
  ...transportedFraction,
  drivers: transportedFraction.drivers.map((driver) => driver.id.endsWith(':pool')
    ? { ...driver, recipes: driver.recipes.map((recipe) => ({ ...recipe, exactRates: undefined })) }
    : driver),
});
check('去掉来源证明的反例仍不能认证，修复不靠放宽容差或猜测raw系数',
  unprovenFraction.status === 'underdetermined' && unprovenFraction.verification?.complete === false,
  unprovenFraction);

const independent: Document = { nodes: [
  endpoint('a', 'deposit', { transport: { channel: BLUE, role: 'deposit', priority: 9 },
    externalPort: { mode: 'pin', value: -10 }, temperature: { mode: 'fixed', valueC: 20 } }),
  endpoint('b', 'withdraw', { transport: { channel: BLUE, role: 'withdraw', priority: 1 },
    externalPort: { mode: 'pin', value: 7 }, temperature: { mode: 'fixed', valueC: 30 } }),
], edges: [] };
const independentBefore = structuredClone(independent);
const independentGraph = project(independent).graph;
check('同通道本地固定值与温度不广播、冲突或合并', independentGraph.boundaries.length === 2
  && independentGraph.boundaries.some((boundary) => boundary.material === 'a' && boundary.maxImport === 10)
  && independentGraph.boundaries.some((boundary) => boundary.material === 'b' && boundary.minExport === 7)
  && isDeepStrictEqual(independent, independentBefore));
check('送入与取出优先级同时作用于本地侧和池侧',
  independentGraph.drivers[0].edgePriority?.a === 9 && independentGraph.drivers[0].edgePriority?.[pool] === 9
    && independentGraph.drivers[1].edgePriority?.b === 1 && independentGraph.drivers[1].edgePriority?.[pool] === 1);
const breakpoint = project({ nodes: [endpoint('a', 'deposit', { externalPort: { mode: 'balance' } }),
  endpoint('b', 'withdraw', { externalPort: { mode: 'balance', dir: 'out' } })], edges: [] }).graph;
check('只有运输一侧的端点按跟随连接计算，不启用保存的断点',
  breakpoint.boundaries.every(boundary => !boundary.balanceBreakpoint)
    && breakpoint.drivers[0].recipes[0].rates.a === -1
    && breakpoint.drivers[1].recipes[0].rates.b === 1
    && breakpoint.boundaries.every(boundary => boundary.material !== pool));

const linked: Document = { nodes: [endpoint('a', 'deposit'), endpoint('b', 'withdraw'), material('product', { materialId: 'Diamond' })], edges: [] };
addDriver(linked, 'source', [{ id: 'out', material: 'a', direction: 'output', amount: 600 }], 1);
addDriver(linked, 'consumer', [{ id: 'in', material: 'b', direction: 'input', amount: 120 },
  { id: 'out', material: 'product', direction: 'output', amount: 120 }], undefined, true);
const linkedBefore = structuredClone(linked);
const linkedGraph = project(linked).graph;
const linkedSolved = solveIntMinMax(linkedGraph);
check('整数搜索通过运输守恒得到5台消费，不删真实节点或重复物理产耗',
  linkedSolved.status === 'determined' && near(scaleOf(linkedSolved, 'consumer'), 5)
    && near(scaleOf(linkedSolved, 'a:pool'), 1000) && near(scaleOf(linkedSolved, 'b:pool'), 1000)
    && linkedSolved.externals.every((external) => external.material !== pool)
    && isDeepStrictEqual(linked, linkedBefore), linkedSolved);
check('重复桥接不再次生成运输副本或改变来源数据', isDeepStrictEqual(linkedGraph, project(linked).graph));
const sourceLess = structuredClone(linked);
sourceLess.nodes = sourceLess.nodes.filter((node) => node.id !== 'source').map((node) => node.id === 'consumer'
  ? { ...node, data: { ...node.data, pinned: true, count: 5 } as ProcessNodeData } : node);
sourceLess.edges = sourceLess.edges.filter((edge) => edge.source !== 'source');
const sourceLessGraph = project(sourceLess).graph;
const sourceLessSolved = solveIntMinMax(sourceLessGraph);
check('仍有送入端点但无供给时严格冲突，运输不制造隐藏外补', sourceLessSolved.status === 'conflict'
  && sourceLessGraph.boundaries.every((boundary) => !['a', 'b', pool].includes(boundary.material)), sourceLessSolved);

// A source pool is inferred from the absence of *endpoints*, never from an
// insufficient or zero solved deposit. Its input is shared by all withdrawals.
const withdrawalSource: Document = {
  nodes: sourceLess.nodes.filter((node) => node.id !== 'a'), edges: [...sourceLess.edges],
};
const sourcePoolGraph = project(withdrawalSource).graph;
const sourcePoolResult = solveIntMinMax(sourcePoolGraph);
check('只有取出端点的池作为普通源头可解，仅在池上创建一个模型输入且不是断点',
  sourcePoolResult.status === 'determined' && sourcePoolResult.verification?.complete === true
    && near(sourcePoolResult.externals.find((external) => external.material === pool)?.value, 1000)
    && sourcePoolGraph.boundaries.filter((boundary) => boundary.material === pool).length === 1
    && sourcePoolGraph.boundaries.find((boundary) => boundary.material === pool)?.importOnly === true
    && sourcePoolGraph.boundaries.find((boundary) => boundary.material === pool)?.directionOrigin === 'model'
    && sourcePoolGraph.boundaries.every((boundary) => !boundary.balanceBreakpoint && boundary.material !== 'b')
    && sourcePoolGraph.strictClosedMaterials == null, sourcePoolResult);
const noInferenceGraph = storeToLinear(withdrawalSource.nodes, withdrawalSource.edges).graph;
check('纯bridge未启用autoSlackOpenEnds时纯取出池仍严格闭合',
  noInferenceGraph.boundaries.every((boundary) => boundary.material !== pool)
    && noInferenceGraph.strictClosedMaterials?.includes(pool) === true
    && solveIntMinMax(noInferenceGraph).status === 'conflict');
const sharedSource = structuredClone(withdrawalSource);
sharedSource.nodes.push(endpoint('b2', 'withdraw'));
addDriver(sharedSource, 'consumer2', [{ id: 'in', material: 'b2', direction: 'input', amount: 120 },
  { id: 'out', material: 'product', direction: 'output', amount: 120 }], 2);
const sharedSourceGraph = project(sharedSource).graph;
const sharedSourceResult = solveIntMinMax(sharedSourceGraph);
check('多个取出端点共享同一个输入口，输入按实际总需求1400计量一次',
  sharedSourceResult.status === 'determined'
    && sharedSourceGraph.boundaries.filter((boundary) => boundary.material === pool).length === 1
    && near(sharedSourceResult.externals.find((external) => external.material === pool)?.value, 1400)
    && near(scaleOf(sharedSourceResult, 'b:pool'), 1000)
    && near(scaleOf(sharedSourceResult, 'b2:pool'), 400), sharedSourceResult);
const zeroDeposit = structuredClone(sharedSource);
zeroDeposit.nodes.push(endpoint('zero-deposit', 'deposit'));
const zeroDepositGraph = project(zeroDeposit).graph;
check('加入实际供给必为零的送入端点就关闭模型输入，不根据解的流量补缺',
  zeroDepositGraph.boundaries.every((boundary) => boundary.material !== pool)
    && zeroDepositGraph.strictClosedMaterials?.includes(pool) === true
    && solveIntMinMax(zeroDepositGraph).status === 'conflict');
const reopenedGraph = project({ ...zeroDeposit,
  nodes: zeroDeposit.nodes.filter((node) => node.id !== 'zero-deposit'),
}).graph;
check('移除最后一个送入端点会重新推断同一个源头输入，不留下闭合约束',
  isDeepStrictEqual(reopenedGraph, sharedSourceGraph)
    && solveIntMinMax(reopenedGraph).status === 'determined');
const insufficient = structuredClone(linked);
insufficient.nodes = insufficient.nodes.map((node) => node.id === 'consumer'
  ? { ...node, data: { ...node.data, pinned: true, count: 6 } as ProcessNodeData } : node);
const insufficientGraph = project(insufficient).graph;
check('已有送入1000但需求1200的正常两端池仍冲突，不能追加200自动输入',
  insufficientGraph.boundaries.every((boundary) => boundary.material !== pool)
    && insufficientGraph.strictClosedMaterials?.includes(pool) === true
    && solveIntMinMax(insufficientGraph).status === 'conflict');
for (const [label, data] of [
  ['颜色', { transport: { channel: RED, role: 'deposit' } }],
  ['物质', { materialId: 'Oxygen' }],
] as const) {
  const differentPool = project({ ...withdrawalSource,
    nodes: [...withdrawalSource.nodes, endpoint('other-deposit', 'deposit', data)],
  }).graph;
  check(`另一个${label}池的送入端点不会关闭当前源头池输入`,
    differentPool.boundaries.some((boundary) => boundary.material === pool && boundary.importOnly)
      && differentPool.strictClosedMaterials?.length === 1
      && !differentPool.strictClosedMaterials.includes(pool)
      && solveIntMinMax(differentPool).status === 'determined');
}
const copperBinding = { primaryElementId: 'Copper', source: 'manual' as const };
const aluminumBinding = { primaryElementId: 'Aluminum', source: 'manual' as const };
const copperKey = key({ materialId: 'PowerStationTools', itemMaterial: copperBinding })!;
const aluminumKey = key({ materialId: 'PowerStationTools', itemMaterial: aluminumBinding })!;
const variants = project({ nodes: [
  endpoint('copper-withdraw', 'withdraw', { materialId: 'PowerStationTools', itemMaterial: copperBinding,
    externalPort: { mode: 'pin', value: 1 } }),
  endpoint('aluminum-deposit', 'deposit', { materialId: 'PowerStationTools', itemMaterial: aluminumBinding }),
], edges: [] }).graph;
const variantResult = solveIntMinMax(variants);
check('主要元素不同的同名物品分别判源头，铝送入不阻止铜池自动输入',
  variantResult.status === 'determined'
    && near(variantResult.externals.find((external) => external.material === copperKey)?.value, 1)
    && variants.strictClosedMaterials?.includes(aluminumKey) === true
    && variants.boundaries.every((boundary) => boundary.material !== aluminumKey), variantResult);
const depositOnly: Document = { nodes: [endpoint('deposit-only', 'deposit')], edges: [] };
addDriver(depositOnly, 'deposit-source', [{ id: 'out', material: 'deposit-only', direction: 'output', amount: 600 }], 1);
const depositOnlyGraph = project(depositOnly).graph;
const depositOnlyResult = solveIntMinMax(depositOnlyGraph);
check('只有送入的池仍不自动外排；真实过程盈余留在本地可见余量口',
  depositOnlyResult.status === 'determined' && near(scaleOf(depositOnlyResult, 'deposit-only:pool'), 0)
    && depositOnlyGraph.strictClosedMaterials?.includes(pool) === true
    && depositOnlyResult.externals.every((external) => external.material !== pool)
    && near(depositOnlyResult.externals.find((external) => external.material === 'deposit-only')?.value, -1000));

sourceLess.nodes[0] = endpoint('a', 'deposit', { externalPort: { mode: 'balance', dir: 'in' } });
check('只有运输去处的端点断点不额外授予外补', solveIntMinMax(project(sourceLess).graph).status === 'conflict');
sourceLess.nodes[0] = endpoint('a', 'deposit', { externalPort: { mode: 'pin', value: -1000 } });
const supplied = solveIntMinMax(project(sourceLess).graph);
check('显式本地输入仍可合法供给运输网络，池自身保持闭合', supplied.status === 'determined'
  && near(supplied.externals.find((external) => external.material === 'a')?.value, 1000)
  && supplied.externals.every((external) => external.material !== pool), supplied);

const duplicates: Document = { nodes: [endpoint('a', 'deposit'), endpoint('b', 'deposit')], edges: [] };
addDriver(duplicates, 'producer', [{ id: 'out', material: 'a', direction: 'output', amount: 600 }], 1);
duplicates.edges.push({ ...duplicates.edges[0], id: 'copy', target: 'b' });
check('相同通道不能把重复真实端口静默去重，拓扑歧义仍阻断',
  project(duplicates).topologyIssues.length > 0 && project(duplicates).graph.drivers.length === 0);
const differentPorts: Document = { nodes: [endpoint('a', 'deposit'), endpoint('b', 'deposit')], edges: [] };
addDriver(differentPorts, 'producer', [{ id: 'out-a', material: 'a', direction: 'output', amount: 600 },
  { id: 'out-b', material: 'b', direction: 'output', amount: 1200 }], 1);
const twoRates = project(differentPorts).graph.drivers[0].recipes[0].rates;
check('不同真实端口仍各自计量，不因同通道而累加为一个节点', twoRates.a === 1000 && twoRates.b === 2000);
const cycle: Document = { nodes: [endpoint('a', 'withdraw'), endpoint('b', 'deposit')], edges: [] };
addDriver(cycle, 'recycle', [{ id: 'in', material: 'a', direction: 'input', amount: 600 },
  { id: 'out', material: 'b', direction: 'output', amount: 600 }], 1);
const cycleGraph = project(cycle).graph;
const cycleResult = solveIntMinMax(cycleGraph);
check('同一配方经运输形成真实回路时保留三个driver，固定循环吞吐不被净额抹去',
  cycleGraph.drivers.length === 3 && cycleGraph.boundaries.length === 0
    && cycleResult.status === 'determined' && near(scaleOf(cycleResult, 'a:pool'), 1000)
    && near(scaleOf(cycleResult, 'b:pool'), 1000), cycleResult);
const gross: Document = { nodes: [material('a', { externalPort: { mode: 'balance' } })], edges: [] };
addDriver(gross, 'recycle', [{ id: 'in', material: 'a', direction: 'input', amount: 1.8 },
  { id: 'out', material: 'a', direction: 'output', amount: 3 }], 1);
const grossGraph = project(gross).graph;
check('普通同材进出配方gross保持，未带运输不出现额外元数据', grossGraph.strictClosedMaterials == null
  && grossGraph.drivers.length === 1 && near(grossGraph.drivers[0].recipes[0].materialFlows?.a.input, 3)
  && near(grossGraph.drivers[0].recipes[0].materialFlows?.a.output, 5));

const electrolyzer = [...processById.values()].find((process) => process.entityId === 'Electrolyzer')!;
if (!electrolyzer) throw new Error('Missing public electrolyzer recipe');
const native: Document = { nodes: [{ id: 'native', type: 'process', position: { x: 0, y: 0 },
  data: { kind: 'process', processId: electrolyzer.id, recipeIds: [electrolyzer.id], pinned: true, count: 1 } }], edges: [] };
for (const [direction, ports] of [['input', electrolyzer.inputs], ['output', electrolyzer.outputs]] as const) for (const port of ports) {
  const id = `${direction}:${port.materialId}`;
  native.nodes.push(material(id, { materialId: port.materialId }));
  native.edges.push({ id: `edge:${id}`, source: direction === 'input' ? id : 'native',
    target: direction === 'input' ? 'native' : id, data: { rate: port.rate } });
}
const nativeRecipe = project(native).graph.drivers.find((driver) => driver.id === 'native')!.recipes[0];
native.nodes = native.nodes.map((node) => node.data.kind === 'material'
  ? { ...node, data: { ...node.data, transport: { channel: BLUE, role: 'deposit' as const } } } : node);
const transportedNativeRecipe = project(native).graph.drivers.find((driver) => driver.id === 'native')!.recipes[0];
check('运输只加独立转运，不改原生配方rates或完整源公式证明', nativeRecipe.exactRates != null
  && isDeepStrictEqual(nativeRecipe, transportedNativeRecipe));

const heatNodes = [endpoint('heat-a', 'deposit', { materialId: 'Heat' }), endpoint('heat-b', 'withdraw', { materialId: 'Heat' })];
const demands = new Map([['heat-a', 2], ['heat-b', 3]]), supplies = new Map([['heat-a', 4], ['heat-b', 1]]);
const thermal = storeToLinear(heatNodes, [], { fixedMaterialDemands: demands, fixedMaterialSupplies: supplies }).graph;
check('运输两地的确定热贡献保持独立，不重复相加或丢失任何一处',
  thermal.drivers.find((driver) => driver.id === 'thermal-demand:heat-a')?.recipes[0].rates['heat-a'] === -2
    && thermal.drivers.find((driver) => driver.id === 'thermal-demand:heat-b')?.recipes[0].rates['heat-b'] === -3
    && thermal.drivers.find((driver) => driver.id === 'thermal-supply:heat-a')?.recipes[0].rates['heat-a'] === 4
    && thermal.drivers.find((driver) => driver.id === 'thermal-supply:heat-b')?.recipes[0].rates['heat-b'] === 1
    && thermal.drivers.length === 6);
const heating: Document = { nodes: [...heatNodes, material('cold'), material('hot'),
  { id: 'heater', type: 'process', position: { x: 0, y: 0 }, data: {
    kind: 'process', processId: TEMPERATURE_HEATING.processId,
    temperatureChange: { materialId: 'Water', fromC: 20, toC: 80, fromCMode: 'manual', toCMode: 'manual' },
  } },
], edges: [
  { id: 'heater-in', source: 'cold', target: 'heater' }, { id: 'heater-out', source: 'heater', target: 'hot' },
  { id: 'heater-heat', source: 'heat-b', target: 'heater' },
] };
const heatingGraph = (values?: ReadonlyMap<string, number>) => storeToLinear(heating.nodes, heating.edges,
  { fixedMaterialDemands: values }).graph;
const nativeHeating = heatingGraph(), zeroHeating = heatingGraph(new Map([['heat-b', 0]]));
check('Heat运输仍纳入原温变过程；合法本地零需求能屏蔽旧热系数',
  (nativeHeating.drivers.find((driver) => driver.id === 'heater')?.recipes[0].rates['heat-b'] ?? 0) < 0
    && zeroHeating.drivers.find((driver) => driver.id === 'heater')?.recipes[0].rates['heat-b'] == null
    && zeroHeating.drivers.every((driver) => !driver.id.startsWith('thermal-demand:')));
for (const invalid of [-1, NaN, Infinity]) {
  check(`非法本地热需求${String(invalid)}不删除旧Heat约束`,
    isDeepStrictEqual(heatingGraph(new Map([['heat-b', invalid]])), nativeHeating));
}
if (failures) throw new Error(`${failures} directed transport graph checks failed`);
console.log('\n有向运输核心桥接检查全部通过 ✅');
