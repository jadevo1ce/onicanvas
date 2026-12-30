import { isDeepStrictEqual } from 'node:util';
import type { Edge } from '@xyflow/react';
import { canvasMaterialFlowSummary } from '../components/balanceSummary';
import { TEST_DRIVER_PROCESS_ID } from '../data/testNodes';
import { compileSystemGraph } from '../systems/systemGraph';
import { findNodeDeep, useStore, type AppNode } from '../store';
import { transportPoolKeyOf } from '../transportGraph';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const st = () => useStore.getState();
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) throw new Error(`${label}${detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  console.log(`✅ ${label}`);
};
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-7;
const BLUE = '#3f8fd8';
const nodes: AppNode[] = ['inside-water', 'outside-water', 'local-product', 'product'].map((id) => ({
  id, type: 'material', position: { x: 0, y: 0 }, data: {
    kind: 'material', materialId: id.includes('water') ? 'Water' : id === 'local-product' ? 'Salt' : 'Diamond',
    ...(id.includes('water') ? { transport: { channel: BLUE, role: id === 'inside-water' ? 'deposit' as const : 'withdraw' as const } } : {}),
  },
}));
const edges: Edge[] = [];
const driver = (id: string, ports: Array<{ material: string; direction: 'input' | 'output'; amount: number }>, count?: number) => {
  nodes.push({ id, type: 'process', position: { x: 300, y: 0 }, data: {
    kind: 'process', processId: TEST_DRIVER_PROCESS_ID,
    ...(count == null ? {} : { pinned: true, count }),
    testDriver: { schemaVersion: 1, name: id, discrete: id === 'outside-consumer',
      ports: ports.map(({ material, ...port }, index) => ({ ...port, id: `${id}:${index}` })) },
  } });
  edges.push(...ports.map((port, index) => ({
    id: `${id}:${index}`, type: 'rate',
    source: port.direction === 'input' ? port.material : id,
    target: port.direction === 'input' ? id : port.material,
    data: { testPort: { id: `${id}:${index}` }, rate: port.amount / 0.6, continuous: true },
  })));
};
// An internal source sends its remainder through a closed pool to a distant consumer.
driver('source', [{ material: 'inside-water', direction: 'output', amount: 3 }], 1);
driver('local-consumer', [{ material: 'inside-water', direction: 'input', amount: 0.6 },
  { material: 'local-product', direction: 'output', amount: 0.6 }], 1);
driver('outside-consumer', [{ material: 'outside-water', direction: 'input', amount: 0.6 },
  { material: 'product', direction: 'output', amount: 0.6 }]);
st().resetCanvas();
st().setAutoSolve(false);
useStore.setState({ nodes, edges });
st().calculateNow();
const data = (id: string) => findNodeDeep(st().nodes, id)?.data as MaterialNodeData | undefined;
const count = (id: string) => (findNodeDeep(st().nodes, id)?.data as ProcessNodeData | undefined)?.count;
const summary = () => canvasMaterialFlowSummary(st().nodes, st().balance, st().poolBalance)
  .map((entry) => [entry.materialId, entry.net]).sort();
const compiledLinear = () => {
  const flat = compileSystemGraph(st().sourceGraph);
  return storeToLinear(flat.nodes, flat.edges, { autoSlackOpenEnds: true }).graph;
};
const baseline = summary();
check('有向运输连接系统内外，整数消费者为4', st().solveTrace.status === 'determined' && near(count('outside-consumer'), 4));
useStore.setState({ nodes: st().nodes.map((node) => ({
  ...node, selected: ['source', 'local-consumer', 'inside-water', 'local-product'].includes(node.id),
})) });
const groupId = st().foldSelection('Directed transport system');
st().calculateNow();
check('既产又耗的送入端点可真实归属系统内部', !!groupId && !st().nodes.some((node) => node.id === 'inside-water')
  && data('inside-water')?.transport?.channel === BLUE);
check('系统内外有向运输不受折叠视图影响', st().solveTrace.status === 'determined'
  && near(count('outside-consumer'), 4) && isDeepStrictEqual(summary(), baseline));

// The deposit belongs to the folded system. Open-end detection must use the
// complete source graph, not just the visible top-level withdraw endpoint.
// A demand of 5 exceeds the available transfer of 5 source - 1 local use = 4.
const foldedSource = st().exportCanvas();
st().setExternalPort('product', { mode: 'pin', value: 5 });
st().calculateNow();
const poolMaterial = transportPoolKeyOf(data('outside-water')!)!;
const closedBefore = compiledLinear();
check('折叠系统内仍有送入端时严格闭合，不因外侧需求超过供给而自动补入',
  st().solveTrace.status === 'conflict' && st().conflict != null && st().solveIncomplete == null
  && !st().nodes.some((node) => node.id === 'inside-water')
  && closedBefore.strictClosedMaterials?.includes(poolMaterial) === true
  && !closedBefore.boundaries.some((boundary) => boundary.material === poolMaterial)
  && st().poolBalance.every((entry) => entry.autoInput == null),
  { status: st().solveTrace.status, boundaries: closedBefore.boundaries, pools: st().poolBalance });

st().setMaterialTransport('inside-water', null);
st().calculateNow();
const opened = compiledLinear();
const automaticBoundary = opened.boundaries.filter((boundary) => boundary.material === poolMaterial);
const automaticPool = st().poolBalance.find((entry) => entry.poolNodeId === `channel:${BLUE}`);
const withoutPoolInput = canvasMaterialFlowSummary(st().nodes, st().balance)
  .find((entry) => entry.materialId === 'Water')?.net;
const withPoolInput = canvasMaterialFlowSummary(st().nodes, st().balance, st().poolBalance)
  .find((entry) => entry.materialId === 'Water')?.net;
const repeatedPoolInput = canvasMaterialFlowSummary(st().nodes, st().balance, [...st().poolBalance, ...st().poolBalance])
  .find((entry) => entry.materialId === 'Water')?.net;
check('移除系统内最后一个送入端后池自动输入5，整数消费者完成且不新增本地断点',
  st().solveTrace.status === 'determined' && st().solveTrace.verification?.complete === true
  && st().conflict == null && st().solveIncomplete == null && near(count('outside-consumer'), 5)
  && !opened.strictClosedMaterials?.includes(poolMaterial)
  && automaticBoundary.length === 1 && automaticBoundary[0].importOnly === true
  && automaticBoundary[0].directionOrigin === 'model' && !automaticBoundary[0].balanceBreakpoint
  && data('inside-water')?.transport == null && data('inside-water')?.externalPort == null
  && data('outside-water')?.externalPort == null
  && automaticPool?.autoInput?.determined === true && near(automaticPool.autoInput.value, 5)
  && automaticPool.determined && near(automaticPool.deposited, 0)
  && near(automaticPool.withdrawn, 5) && near(automaticPool.net, -5)
  && st().poolPorts.length === 1 && st().poolPorts[0].role === 'withdraw'
  && st().poolPorts[0].determined && near(st().poolPorts[0].value, 5),
  { status: st().solveTrace.status, count: count('outside-consumer'), boundaries: opened.boundaries, pool: automaticPool });
check('跨系统汇总只计一次已认证自动输入，内部取出量不重复算外部消耗',
  near(withoutPoolInput, 4) && near(withPoolInput, -1) && near(repeatedPoolInput, -1)
  && near(st().balance.find((entry) => entry.nodeId === 'outside-water')?.net, 0),
  { withoutPoolInput, withPoolInput, repeatedPoolInput, balances: st().balance });

st().setMaterialTransport('inside-water', { channel: BLUE, role: 'deposit' });
st().calculateNow();
const closedAgain = compiledLinear();
check('重新添加系统内送入端立即关闭自动源，同一过量需求重新报告冲突',
  st().solveTrace.status === 'conflict' && st().conflict != null && st().solveIncomplete == null
  && closedAgain.strictClosedMaterials?.includes(poolMaterial) === true
  && !closedAgain.boundaries.some((boundary) => boundary.material === poolMaterial)
  && st().poolBalance.every((entry) => entry.autoInput == null),
  { status: st().solveTrace.status, boundaries: closedAgain.boundaries, pools: st().poolBalance });
st().setExternalPort('product', null);
st().calculateNow();
check('恢复池内可满足的需求后重新认证，旧自动输入不会从缓存残留',
  st().solveTrace.status === 'determined' && st().solveTrace.verification?.complete === true
  && st().conflict == null && near(count('outside-consumer'), 4)
  && st().poolBalance.length === 1 && st().poolBalance[0].autoInput == null
  && st().poolBalance[0].determined && near(st().poolBalance[0].net, 0)
  && near(st().poolBalance[0].deposited, 4) && near(st().poolBalance[0].withdrawn, 4));

// Restore the same folded source before testing independent local settings.
st().importCanvas(foldedSource);
st().calculateNow();

// Retain the intended use of the fixed inlet through the two local pools.
st().setMaterialSurplusPolicy('inside-water', 'all');
st().setMaterialSurplusPolicy('outside-water', 'all');
st().setExternalPort('outside-water', { mode: 'balance' });
st().calculateNow();
check('断点与全部处理互斥，本地模式与运输池独立', data('inside-water')?.externalPort == null
  && data('outside-water')?.externalPort?.mode === 'balance'
  && near(count('outside-consumer'), 4) && (() => {
    const flat = compileSystemGraph(st().sourceGraph);
    const graph = storeToLinear(flat.nodes, flat.edges).graph;
    return graph.boundaries.find(boundary => boundary.material === 'outside-water')?.balanceBreakpoint === true
      && data('outside-water')?.settlement === 'breakpoint'
      && graph.mustProcessMaterials?.includes('inside-water') === true
      && graph.strictClosedMaterials?.includes(poolMaterial) === true;
  })());
st().setExternalPort('inside-water', { mode: 'pin', value: 1 });
// A fixed output is a minimum demand; anchor the product too so the consumer
// must keep running instead of legitimately sending all spare water outside.
st().setExternalPort('product', { mode: 'pin', value: 3 });
st().setMaterialTemperature('inside-water', { mode: 'fixed', valueC: 22 });
st().calculateNow();
check('内部固定值和温度不会覆盖外侧断点，结算按本地节点计', data('outside-water')?.externalPort?.mode === 'balance'
  && data('outside-water')?.temperature?.mode !== 'fixed' && near(count('outside-consumer'), 3)
  && near(canvasMaterialFlowSummary(st().nodes, st().balance).find((entry) => entry.materialId === 'Water')?.net, 1),
  { inside: data('inside-water'), outside: data('outside-water'), count: count('outside-consumer'), summary: summary(), conflict: st().conflict, trace: st().solveTrace });
const configured = summary();
const saved = st().exportCanvas();
st().importCanvas(saved);
st().calculateNow();
check('有向运输随系统保存重开后本地配置、整数值与汇总不变', st().solveTrace.verification?.complete === true
  && near(count('outside-consumer'), 3) && isDeepStrictEqual(summary(), configured)
  && data('inside-water')?.temperature?.valueC === 22 && data('outside-water')?.transport?.channel === BLUE);

st().unfoldGroup(groupId!);
st().calculateNow();
check('展开系统保留真实连线和运输身份，结果不变', st().nodes.some((node) => node.id === 'inside-water')
  && near(count('outside-consumer'), 3) && isDeepStrictEqual(summary(), configured)
  && st().edges.some((edge) => edge.source === 'outside-water' && edge.target === 'outside-consumer'));
st().resetCanvas();
st().setAutoSolve(true);
console.log('\n跨系统有向运输回归全部通过 ✅');
