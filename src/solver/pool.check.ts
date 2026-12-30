// 有向运输：有送入端时守恒；没有送入端时虚拟池作为自动输入源。
import type { Edge } from '@xyflow/react';
import { TEST_DRIVER_PROCESS_ID } from '../data/testNodes';
import { flowToGs } from '../data/database';
import { flowToGsWithSource } from '../data/flowSource';
import { canvasMaterialFlowSummary } from '../components/balanceSummary';
import { transportPoolKeyOf } from '../transportGraph';
import { solveGraph, useStore, type AppNode } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

type Document = { nodes: AppNode[]; edges: Edge[] };
const st = () => useStore.getState();
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-7;
const BLUE = '#3f8fd8', RED = '#e85f5c';
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const mat = (id: string, materialId = 'Water'): AppNode => ({
  id, type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId },
});
const dataOf = (id: string) => st().nodes.find((node) => node.id === id)?.data as MaterialNodeData | undefined;
const countOf = (id: string) => (st().nodes.find((node) => node.id === id)?.data as ProcessNodeData | undefined)?.count;
const portOf = (id: string) => st().poolPorts.find((entry) => entry.matNodeId === id);
const summaryOf = (materialId: string) => canvasMaterialFlowSummary(st().nodes, st().balance, st().poolBalance)
  .find((entry) => entry.materialId === materialId)?.net;
type Port = { id: string; material: string; direction: 'input' | 'output'; amount: number };
const addDriver = (document: Document, id: string, ports: Port[], count?: number, discrete = false) => {
  document.nodes.push({ id, type: 'process', position: { x: 300, y: 0 }, data: {
    kind: 'process', processId: TEST_DRIVER_PROCESS_ID,
    ...(count == null ? {} : { pinned: true, count }),
    testDriver: { schemaVersion: 1, name: id, discrete,
      ports: ports.map(({ material: _material, ...port }) => port) },
  } });
  document.edges.push(...ports.map((port) => ({
    id: `${id}:${port.id}`, type: 'rate',
    source: port.direction === 'input' ? port.material : id,
    target: port.direction === 'input' ? id : port.material,
    data: { testPort: { id: port.id }, continuous: true,
      rate: flowToGs((document.nodes.find((node) => node.id === port.material)?.data as MaterialNodeData).materialId, port.amount) },
  })));
};
const chain = (): Document => {
  const document: Document = { nodes: [mat('water-a'), mat('water-b'), mat('product', 'Diamond')], edges: [] };
  addDriver(document, 'source', [{ id: 'out', material: 'water-a', direction: 'output', amount: 600 }], 1);
  addDriver(document, 'consumer', [{ id: 'in', material: 'water-b', direction: 'input', amount: 120 },
    { id: 'out', material: 'product', direction: 'output', amount: 120 }], undefined, true);
  return document;
};
const load = (document: Document) => {
  st().resetCanvas();
  st().setAutoSolve(false);
  useStore.setState({ ...structuredClone(document), historyPast: [], historyFuture: [], notice: null });
};
const connect = (id: string, role: 'deposit' | 'withdraw', priority = 5, channel = BLUE) =>
  st().setMaterialTransport(id, { channel, role, priority });
const join = () => {
  connect('water-a', 'deposit');
  connect('water-b', 'withdraw');
  st().calculateNow();
};
const strictlyClosed = () => {
  const { graph } = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true });
  return graph.strictClosedMaterials?.filter(material => material.startsWith('pool:')).length === 1
    && graph.boundaries.every((entry) => !entry.material.startsWith('pool:'));
};

load(chain());
join();
check('送入→虚拟池→取出在整数求解前连接资源，消费者为5',
  st().conflict == null && st().solveTrace.status === 'determined'
  && st().solveTrace.verification?.complete === true && near(countOf('consumer'), 5), st().solveTrace);
check('两端物质保持独立，没有默认平衡断点或池外部开口', strictlyClosed()
  && ['water-a', 'water-b'].every((id) => dataOf(id)?.externalPort == null)
  && storeToLinear(st().nodes, st().edges).graph.drivers.filter((driver) => driver.id.endsWith(':pool')).length === 2);
check('端点显示各自有向流量，虚拟池净额为零',
  portOf('water-a')?.role === 'deposit' && portOf('water-b')?.role === 'withdraw'
  && [portOf('water-a'), portOf('water-b')].every((entry) => entry?.determined && near(entry.value, 1000))
  && st().poolBalance.length === 1 && near(st().poolBalance[0].net, 0));
check('内部运输不会重复汇总成外部输入或输出', near(summaryOf('Water'), 0)
  && near(summaryOf('Diamond'), 1000)
  && st().balance.filter((entry) => entry.materialId === 'Water').every((entry) => near(entry.net, 0)));

st().setExternalPort('water-b', { mode: 'balance' });
st().calculateNow();
check('单个取出节点可同时设置平衡断点，不广播到送入节点',
  dataOf('water-b')?.externalPort?.mode === 'balance' && dataOf('water-a')?.externalPort == null
  && dataOf('water-b')?.transport?.role === 'withdraw' && near(countOf('consumer'), 5)
  && storeToLinear(st().nodes, st().edges).graph.boundaries.filter((entry) => entry.balanceBreakpoint).length === 1);
st().setMaterialTransport('water-b', null);
check('关闭运输只删除运输连接，保留同节点平衡断点',
  dataOf('water-b')?.transport == null && dataOf('water-b')?.externalPort?.mode === 'balance'
  && dataOf('water-a')?.transport?.role === 'deposit');
connect('water-b', 'withdraw', 8);
st().setExternalPort('water-b', null);
check('取消平衡断点保留运输方向和优先级', dataOf('water-b')?.externalPort == null
  && dataOf('water-b')?.transport?.role === 'withdraw' && dataOf('water-b')?.transport?.priority === 8);
st().setMaterialTemperature('water-a', { mode: 'fixed', valueC: 20 });
st().setMaterialTemperature('water-b', { mode: 'fixed', valueC: 40 });
st().setExternalPort('water-a', { mode: 'pin', value: 200 });
st().setExternalPort('water-b', { mode: 'pin', value: 100 });
check('同通道各端温度和固定值分别保留，不因不同而拒绝关联',
  dataOf('water-a')?.temperature?.valueC === 20 && dataOf('water-b')?.temperature?.valueC === 40
  && dataOf('water-a')?.externalPort?.mode === 'pin' && dataOf('water-b')?.externalPort?.mode === 'pin'
  && storeToLinear(st().nodes, st().edges).graph.boundaries.filter((entry) => entry.minExport != null).length === 2);
connect('water-b', 'withdraw', 8, RED);
check('改色只移动该端点到另一池，其他端点配置不变',
  transportPoolKeyOf(dataOf('water-a')!) !== transportPoolKeyOf(dataOf('water-b')!)
  && dataOf('water-a')?.transport?.channel === BLUE && dataOf('water-b')?.transport?.priority === 8);

load(chain());
join();
st().setProcessCount('consumer', 6);
st().calculateNow();
check('固定送入1000但取出需求1200，无显式断点时不能从池子外补',
  st().solveTrace.status === 'conflict' && st().conflict != null && strictlyClosed()
  && st().poolBalance.every((entry) => !entry.determined || near(entry.net, 0)));
st().setExternalPort('water-b', { mode: 'balance' });
st().calculateNow();
check('确实无解时只由显式端点断点补200，池子仍封闭守恒',
  st().conflict == null && st().solveTrace.verification?.complete === true
  && near(summaryOf('Water'), -200) && strictlyClosed()
  && near(portOf('water-a')?.value, 1000) && near(portOf('water-b')?.value, 1000)
  && near(st().poolBalance[0]?.net, 0), { summary: summaryOf('Water'), ports: st().poolPorts, conflict: st().conflict });

const alternatives: Document = { nodes: [mat('water-a'), mat('water-b'), mat('water-c'),
  mat('raw-a', 'SaltWater'), mat('raw-b', 'Brine'), mat('product', 'Diamond')], edges: [] };
addDriver(alternatives, 'left', [{ id: 'in', material: 'raw-a', direction: 'input', amount: 600 },
  { id: 'out', material: 'water-a', direction: 'output', amount: 600 }]);
addDriver(alternatives, 'right', [{ id: 'in', material: 'raw-b', direction: 'input', amount: 600 },
  { id: 'out', material: 'water-b', direction: 'output', amount: 600 }]);
addDriver(alternatives, 'consumer', [{ id: 'in', material: 'water-c', direction: 'input', amount: 600 },
  { id: 'out', material: 'product', direction: 'output', amount: 600 }], 1);
load(alternatives);
connect('water-a', 'deposit');
connect('water-b', 'deposit');
connect('water-c', 'withdraw');
st().calculateNow();
check('同优先级等价来源仍如实欠定，不按节点ID选路', st().conflict == null
  && st().solveTrace.status === 'underdetermined' && st().undetermined.includes('left') && st().undetermined.includes('right'));
connect('water-a', 'deposit', 9);
connect('water-b', 'deposit', 1);
st().calculateNow();
check('送入优先级9优先于1，来源选择进入实际求解', st().conflict == null
  && near(countOf('left'), 1) && near(countOf('right'), 0)
  && near(portOf('water-a')?.value, 1000) && near(portOf('water-b')?.value, 0));
connect('water-a', 'deposit', 1);
connect('water-b', 'deposit', 9);
st().calculateNow();
check('交换送入优先级会反转来源，不遗留旧计算缓存', st().conflict == null
  && near(countOf('left'), 0) && near(countOf('right'), 1));

const sinks = chain();
(sinks.nodes.find((node) => node.id === 'consumer')!.data as ProcessNodeData).testDriver!.discrete = false;
sinks.nodes.push(mat('water-c'), mat('product-c', 'Salt'));
addDriver(sinks, 'consumer-c', [{ id: 'in', material: 'water-c', direction: 'input', amount: 120 },
  { id: 'out', material: 'product-c', direction: 'output', amount: 120 }]);
load(sinks);
connect('water-a', 'deposit');
connect('water-b', 'withdraw', 9);
connect('water-c', 'withdraw', 1);
st().calculateNow();
check('取出优先级9优先于1，余量不在池中外排', st().conflict == null
  && near(countOf('consumer'), 5) && near(countOf('consumer-c'), 0) && near(st().poolBalance[0]?.net, 0));
connect('water-b', 'withdraw', 1);
connect('water-c', 'withdraw', 9);
st().calculateNow();
check('交换取出优先级会反转去处', st().conflict == null
  && near(countOf('consumer'), 0) && near(countOf('consumer-c'), 5));

load(chain());
st().setExternalPort('water-a', { mode: 'balance' });
st().setExternalPort('water-a', { mode: 'pool', role: 'deposit', pool: BLUE, priority: 9 });
st().setExternalPort('water-b', { mode: 'pool', role: 'withdraw', pool: BLUE, priority: 1 });
check('旧action兼容保留方向和优先级，不覆盖已有独立断点',
  dataOf('water-a')?.externalPort?.mode === 'balance' && dataOf('water-b')?.externalPort == null
  && dataOf('water-a')?.transport?.priority === 9 && dataOf('water-b')?.transport?.role === 'withdraw');
st().mergeMaterialNodes('water-a', 'water-b');
check('不同方向的两端不能静默合并丢失运输配置', !!dataOf('water-a') && !!dataOf('water-b'));
st().addDestProcess('water-b', 'b:Electrolyzer#0');
st().splitEdge('consumer:in', 'source');
const splitId = st().edges.find((edge) => edge.id === 'consumer:in')?.source;
check('剪刀断开实边，新节点不偷偷继承运输或断点', splitId != null && splitId !== 'water-b'
  && dataOf(splitId)?.transport == null && dataOf(splitId)?.externalPort == null);

load(chain());
st().setMaterialTransport('water-a', { channel: BLUE });
connect('water-b', 'withdraw');
const pending = solveGraph(st().nodes, st().edges);
check('旧共享档缺方向时不猜连接，保留图并给出明确诊断',
  pending.diagnostics.some((entry) => entry.code === 'topology.transport-direction-required')
  && pending.nodes.length === st().nodes.length && pending.edges.length === st().edges.length
  && pending.balance.length === 0 && storeToLinear(st().nodes, st().edges).pendingTransportNodeIds.includes('water-a'));
connect('water-a', 'deposit');
st().calculateNow();
check('补选方向后可以完成计算', st().conflict == null && near(countOf('consumer'), 5));
// This round-trip case explicitly requires transferring and consuming the fixed inflow.
st().setMaterialSurplusPolicy('water-a', 'all');
st().setMaterialSurplusPolicy('water-b', 'all');
st().calculateNow();
const saved = st().exportCanvas();
st().importCanvas(saved);
st().calculateNow();
check('有向版本导出重开保留方向、守恒与整数结果', st().conflict == null && strictlyClosed()
  && near(countOf('consumer'), 5) && dataOf('water-a')?.transport?.role === 'deposit'
  && dataOf('water-b')?.transport?.role === 'withdraw');

const sourceOnly = (): Document => {
  const document: Document = { nodes: [mat('water-b'), mat('product', 'Diamond')], edges: [] };
  addDriver(document, 'consumer', [
    { id: 'in', material: 'water-b', direction: 'input', amount: 120 },
    { id: 'out', material: 'product', direction: 'output', amount: 120 },
  ], undefined, true);
  (document.nodes.find((node) => node.id === 'product')!.data as MaterialNodeData).externalPort = { mode: 'pin', value: 1000 };
  return document;
};
load(sourceOnly());
connect('water-b', 'withdraw', 9);
st().calculateNow();
check('没有送入端时池自动输入，整数消费者能按需求算出5台',
  st().conflict == null && st().solveTrace.status === 'determined'
  && st().solveTrace.verification?.complete === true && near(countOf('consumer'), 5)
  && dataOf('water-b')?.externalPort == null && portOf('water-b')?.determined === true
  && near(portOf('water-b')?.value, 1000), st().solveTrace);
check('自动输入只在池记一次，端点内部转运不重复进入顶部输入',
  st().poolBalance.length === 1 && st().poolBalance[0].autoInput?.determined === true
  && near(st().poolBalance[0].autoInput?.value, 1000)
  && near(st().balance.find((entry) => entry.nodeId === 'water-b')?.net, 0)
  && near(summaryOf('Water'), -1000) && near(summaryOf('Diamond'), 1000),
  { pools: st().poolBalance, summary: summaryOf('Water') });
st().setMaterialTransport('water-b', null);
st().calculateNow();
check('无送入池与普通开放源头得到相同实际规模和外部输入',
  st().conflict == null && near(countOf('consumer'), 5) && near(summaryOf('Water'), -1000)
  && st().poolBalance.length === 0);
// 本项只检查固定源与自动源的账本分摊；使用连续消费者，不引入整数搜索的供给舍入缓冲。
const localSupply = sourceOnly();
(localSupply.nodes.find((node) => node.id === 'consumer')!.data as ProcessNodeData).testDriver!.discrete = false;
load(localSupply);
connect('water-b', 'withdraw', 9);
const transportSupply = flowToGsWithSource('Water', -240);
st().setExternalPort('water-b', { mode: 'pin', value: transportSupply.value, source: transportSupply.source });
st().calculateNow();
check('端点显式供给先使用400，池只自动输入剩余600且汇总不重算固定值',
  st().conflict == null && near(countOf('consumer'), 5)
  && near(st().poolBalance[0]?.autoInput?.value, 600) && near(summaryOf('Water'), -1000),
  { pool: st().poolBalance, summary: summaryOf('Water') });
st().setExternalPort('water-b', null);
const emptyDeposit = st().addMaterialNode('Water', { x: 600, y: 0 });
connect(emptyDeposit, 'deposit');
st().calculateNow();
check('即使送入端没有生产者、流量为零，也关闭自动源并报告真实缺口',
  st().solveTrace.status === 'conflict' && st().conflict != null && strictlyClosed()
  && st().poolBalance.every((pool) => pool.autoInput == null)
  && !canvasMaterialFlowSummary(st().nodes, st().balance, st().poolBalance).some((entry) => entry.net < 0),
  { trace: st().solveTrace.status, pools: st().poolBalance });
st().setMaterialTransport(emptyDeposit, null);
st().calculateNow();
check('取消最后一个送入端立即恢复自动源，不复用旧的封闭池缓存',
  st().conflict == null && near(countOf('consumer'), 5)
  && st().poolBalance[0]?.autoInput?.determined === true && near(summaryOf('Water'), -1000));

const multipleWithdrawals = sourceOnly();
multipleWithdrawals.nodes.push(mat('water-c'), mat('product-c', 'Salt'));
(multipleWithdrawals.nodes.find((node) => node.id === 'product-c')!.data as MaterialNodeData).externalPort = { mode: 'pin', value: 400 };
addDriver(multipleWithdrawals, 'consumer-c', [
  { id: 'in', material: 'water-c', direction: 'input', amount: 120 },
  { id: 'out', material: 'product-c', direction: 'output', amount: 120 },
]);
load(multipleWithdrawals);
connect('water-b', 'withdraw');
connect('water-c', 'withdraw');
st().calculateNow();
check('同池两个取出端合用唯一自动源，总输入1000+400只汇总一次',
  st().conflict == null && st().poolBalance.length === 1 && st().poolPorts.length === 2
  && near(st().poolBalance[0].autoInput?.value, 1400)
  && near(portOf('water-b')?.value, 1000) && near(portOf('water-c')?.value, 400)
  && near(summaryOf('Water'), -1400), st().poolBalance);
const automaticallySourcedArchive = st().exportCanvas();
check('自动输入是求解派生边界，不在存档中插入虚构节点或平衡断点',
  JSON.parse(automaticallySourcedArchive).nodes.every((node: AppNode) => !node.id.startsWith('pool:'))
  && ['water-b', 'water-c'].every((id) => dataOf(id)?.externalPort == null));
st().importCanvas(automaticallySourcedArchive);
st().calculateNow();
check('无送入端的图保存重开后重新推导自动源并保留相同总输入',
  st().solveTrace.verification?.complete === true && near(summaryOf('Water'), -1400)
  && dataOf('water-b')?.transport?.role === 'withdraw' && dataOf('water-c')?.transport?.role === 'withdraw');
st().setProcessCount('consumer', 7);
check('手动模式修改需求后不发布上一次自动输入',
  st().solveDirty && st().poolBalance.length === 0
  && !canvasMaterialFlowSummary(st().nodes, st().balance, st().poolBalance).some((entry) => entry.materialId === 'Water'));
st().calculateNow();
check('重新计算按新需求发布1800输入，没有沿用旧值1400',
  st().conflict == null && near(summaryOf('Water'), -1800));

const routedInput: Document = { nodes: [mat('water-a'), mat('water-b'), mat('water-shared'), mat('product', 'Diamond')], edges: [] };
for (const suffix of ['a', 'b']) addDriver(routedInput, `route-${suffix}`, [
  { id: 'in', material: `water-${suffix}`, direction: 'input', amount: 600 },
  { id: 'out', material: 'water-shared', direction: 'output', amount: 600 },
]);
addDriver(routedInput, 'consumer', [
  { id: 'in', material: 'water-shared', direction: 'input', amount: 600 },
  { id: 'out', material: 'product', direction: 'output', amount: 600 },
], 1);
load(routedInput);
connect('water-a', 'withdraw');
connect('water-b', 'withdraw');
st().calculateNow();
check('等价取出路线各自欠定时，已认证的自动总输入仍可显示',
  st().conflict == null && st().solveTrace.status === 'underdetermined'
  && st().solveTrace.verification?.complete === true
  && st().poolPorts.length === 2 && st().poolPorts.every((port) => !port.determined)
  && st().poolBalance[0]?.determined === false && st().poolBalance[0].autoInput?.determined === true
  && near(st().poolBalance[0].autoInput?.value, 1000) && near(summaryOf('Water'), -1000),
  { status: st().solveTrace.status, pools: st().poolBalance, ports: st().poolPorts, summary: summaryOf('Water') });
st().resetCanvas();
st().setAutoSolve(true);
if (failures) throw new Error(`${failures} directed transport store checks failed`);
console.log('\n有向运输 store 回归全部通过 ✅');
