// 同一物质的进出边必须分别使用 gross；净系数只用于守恒和最终净结算。
// 使用真实霸王鹦、双配方液泵与现有测试驱动工厂，不注入测试专用配方。
import type { Edge } from '@xyflow/react';
import { canvasMaterialFlowSummary } from '../components/balanceSummary';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { flowDisplayValue, flowLabel, flowUnitLabel } from '../data/database';
import { fluidPumpProcessId } from '../data/fluidPumpModel';
import { solveGraph, useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { solveIntMinMax } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-7) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const processData = (id: string) => state().nodes.find((node) => node.id === id)!.data as ProcessNodeData;
const materialId = (material: string) => state().nodes.find((node) => (
  node.data.kind === 'material' && node.data.materialId === material
))!.id;
const materialEdge = (process: string, material: string, direction: 'input' | 'output') => state().edges.find((edge) => (
  direction === 'input'
    ? edge.source === material && edge.target === process
    : edge.source === process && edge.target === material
))!;
const displayOf = (edge: Edge) => edge.data as { label?: string; undetermined?: boolean } | undefined;

state().resetCanvas();
state().setAutoSolve(false);
const raptor = state().addProcessNode('c:Raptor:DinosaurMeat', { x: 0, y: 0 });
state().setCritterConfig(raptor, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 10,
  replenish: 'egg',
  cullAtCycles: 5.5,
  foodIds: ['DinosaurMeat', 'Meat'],
  fractional: true,
});
// 实际生命周期配方在 30.3 只、5.5 周期屠宰时恰好吃 3 g/s 恐龙肉、产 5 g/s。
state().setProcessCount(raptor, 30.3);
const dinosaurMeat = materialId('DinosaurMeat');
state().setExternalPort(dinosaurMeat, { mode: 'balance', dir: 'out' });
state().calculateNow();

const input = materialEdge(raptor, dinosaurMeat, 'input');
const output = materialEdge(raptor, dinosaurMeat, 'output');
const raptorTrace = state().solveTrace.processes[raptor];
check('真实多食谱霸王鹦确定运行 30.3 只，进入多配方发布路径',
  state().conflict == null
    && state().solveTrace.status === 'determined'
    && raptorTrace?.determined === true
    && near(raptorTrace.actualScale, 30.3)
    && raptorTrace.recipes.length === 2
    && raptorTrace.recipes.every((recipe) => recipe.determined),
  raptorTrace);
check('同材输入边 trace 是 3，输出边是 5，不能两侧复用净值 2',
  near(state().solveTrace.edges[input.id]?.value, 3)
    && near(state().solveTrace.edges[output.id]?.value, 5)
    && [input, output].every((edge) => state().solveTrace.edges[edge.id]?.determined
      && state().solveTrace.edges[edge.id]?.basis === 'recipe-sum'),
  { input: state().solveTrace.edges[input.id], output: state().solveTrace.edges[output.id] });
check('同材两侧连线分别显示 1.8 和 3 kg/周期，不显示净值或欠定标记',
  displayOf(input)?.label === flowLabel('DinosaurMeat', 3)
    && displayOf(output)?.label === flowLabel('DinosaurMeat', 5)
    && displayOf(input)?.undetermined === false
    && displayOf(output)?.undetermined === false,
  { input: input.data, output: output.data });
const raptorBalance = state().balance.find((entry) => entry.nodeId === dinosaurMeat);
check('断点账本以实际生产 5 减实际消费 3 得到净盈余 2',
  near(raptorBalance?.net, 2) && near(raptorBalance?.flow, 5) && raptorBalance?.hasProducer === true,
  raptorBalance);
const raptorSummary = canvasMaterialFlowSummary(state().nodes, state().balance)
  .filter((entry) => entry.materialId === 'DinosaurMeat');
check('顶部物质收支只汇总净输出 2，不把断点 gross 输入算作外部补入',
  raptorSummary.length === 1 && near(raptorSummary[0].net, 2),
  raptorSummary);

const reversedRaptor = solveGraph([...state().nodes].reverse(), [...state().edges].reverse());
check('节点和连线顺序反转仍按连线方向发布 3/5 和净额 2',
  reversedRaptor.conflict == null
    && near(reversedRaptor.solveTrace.edges[input.id]?.value, 3)
    && near(reversedRaptor.solveTrace.edges[output.id]?.value, 5)
    && near(reversedRaptor.balance.find((entry) => entry.nodeId === dinosaurMeat)?.net, 2),
  reversedRaptor.solveTrace.edges);
state().calculateNow();
check('重新计算不会把 gross 当成新系数累加，仍保留用户固定规模',
  near(state().solveTrace.edges[input.id]?.value, 3)
    && near(state().solveTrace.edges[output.id]?.value, 5)
    && near(state().balance.find((entry) => entry.nodeId === dinosaurMeat)?.net, 2)
    && near(processData(raptor).count, 30.3)
    && processData(raptor).pinned === true);

state().resetCanvas();
state().setAutoSolve(false);
const pump = state().addProcessNode(fluidPumpProcessId('LiquidPump', 'Water'), { x: 0, y: 0 });
for (const fluid of ['Water', 'DirtyWater']) {
  state().addRecipeToProcess(pump, fluidPumpProcessId('LiquidPump', fluid));
}
state().setProcessCount(pump, 1);

// 将各液体的泵前/泵后库存分别合并；水与污水仍然是两个独立断点。
const liquidNodes = new Map<string, string>();
for (const fluid of ['Water', 'DirtyWater']) {
  const nodes = state().nodes.filter((node) => node.data.kind === 'material' && node.data.materialId === fluid);
  const target = nodes[0].id;
  for (const node of nodes.slice(1)) state().mergeMaterialNodes(target, node.id);
  state().setExternalPort(target, { mode: 'balance', dir: 'out' });
  liquidNodes.set(fluid, target);
}
const water = liquidNodes.get('Water')!;

// 独立、固定的 2 g/s 水源使水净盈余恒为 2。泵已有固定总量，外区供给
// 不能再规定其中至少 2 g/s 必须选水配方；两种配方保留完整分配范围。
const source = state().addTestDriverNode({ x: 0, y: 500 });
const sourceConfig = processData(source).testDriver!;
for (const port of sourceConfig.ports.filter((port) => port.direction === 'input')) {
  state().removeTestDriverPort(source, port.id);
}
const sourceOutput = sourceConfig.ports.find((port) => port.direction === 'output')!;
state().setTestDriverPortMaterial(source, sourceOutput.id, water);
state().setTestDriverPortAmount(source, sourceOutput.id, 1.2); // kg/周期 → 2 g/s
state().setProcessCount(source, 1);

const projection = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
const core = solveIntMinMax(projection.graph);
const waterExternal = core.externals.find((external) => external.material === water);
const pumpWater = core.edges.find((edge) => edge.driver === pump && edge.material === water);
check('独立核心求解确认：液泵总量固定 1、水净盈余确定 2，但泵两侧各自欠定',
  projection.topologyIssues.length === 0
    && projection.graph.drivers.find((driver) => driver.id === pump)?.fixedCount === 1
    && core.status === 'underdetermined'
    && waterExternal?.determined === true
    && near(waterExternal.value, -2)
    && pumpWater?.determined === true
    && near(pumpWater.value, 0)
    && pumpWater.materialFlow?.input.determined === false
    && pumpWater.materialFlow?.output.determined === false,
  { waterExternal, pumpWater });
state().calculateNow();

const pumpEdges = [...liquidNodes.values()].flatMap((nodeId) => [
  materialEdge(pump, nodeId, 'input'), materialEdge(pump, nodeId, 'output'),
]);
const expectedRange = (_edge: Edge) => ({ min: 0, max: 10000 });
check('泵已有固定总量，四条边保留完整配方分配范围，不叠加外区利用目标',
  state().conflict == null
    && state().solveTrace.status === 'underdetermined'
    && near(state().solveTrace.processes[pump]?.actualScale, 1)
    && pumpEdges.every((edge) => {
      const trace = state().solveTrace.edges[edge.id];
      const range = expectedRange(edge);
      return trace?.determined === false && trace.basis === 'recipe-sum'
        && near(trace.range?.min, range.min) && near(trace.range?.max, range.max);
    }),
  state().solveTrace);
check('两侧连线均显示流量范围和欠定标记，不发布代表解的零或满流量',
  pumpEdges.every((edge) => {
    const range = expectedRange(edge);
    const label = `${flowDisplayValue('Water', range.min)}–${flowDisplayValue('Water', range.max)} ${flowUnitLabel('Water')}`;
    return displayOf(edge)?.undetermined === true && displayOf(edge)?.label === label;
  }),
  pumpEdges.map((edge) => edge.data));
check('受欠定 gross 影响的物质不发布虚假确定账本，也不把缺失净额默认成 0',
  [pump, ...liquidNodes.values()].every((id) => state().undetermined.includes(id))
    && [...liquidNodes.values()].every((id) => !state().balance.some((entry) => entry.nodeId === id))
    && canvasMaterialFlowSummary(state().nodes, state().balance)
      .every((entry) => entry.materialId !== 'Water' && entry.materialId !== 'DirtyWater'),
  { balance: state().balance, undetermined: state().undetermined });
const sourceEdge = materialEdge(source, water, 'output');
check('欠定泵不连带扣留独立固定水源，仍解释为确定输出 2',
  state().solveTrace.processes[source]?.determined === true
    && state().solveTrace.edges[sourceEdge.id]?.determined === true
    && near(state().solveTrace.edges[sourceEdge.id]?.value, 2)
    && displayOf(sourceEdge)?.undetermined === false,
  state().solveTrace.edges[sourceEdge.id]);

state().resetCanvas();
if (failures > 0) process.exit(1);
console.log('\n平衡断点同材双向流量 Store 检查全部通过 ✅');
