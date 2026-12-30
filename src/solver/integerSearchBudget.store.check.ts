import { useLegacySettlementForSolverCheck } from './fixtures/legacySettlementForCheck';
// 整数搜索预算集成回归：预算耗尽只能进入“计算未完成”，不能发布连续松弛临时值。
import type { Edge } from '@xyflow/react';
import { EMPTY_SOLVER_TRACE, solveGraph, useStore, type AppNode } from '../store';
import type { MaterialExternalPort, MaterialNodeData, ProcessNodeData } from '../types';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';
import { analyzeSolverConflict } from '@engine-test/diagnostics/analyzeSolverConflict';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { addEmptyUpstreamBranches } from './fixtures/emptyBreakpointUpstream';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const processData = (nodeId: string) => st().nodes.find((node) => node.id === nodeId)?.data as ProcessNodeData | undefined;
const materialNode = (materialId: string) => st().nodes.find((node) => (
  node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === materialId
));

useStore.setState({
  nodes: [],
  edges: [],
  balance: [],
  poolBalance: [],
  poolPorts: [],
  solveTrace: EMPTY_SOLVER_TRACE,
  conflict: null,
  diagnostics: [],
  undetermined: [],
  autoSolve: false,
  solveDirty: false,
  solveStatus: 'idle',
  solveIncomplete: null,
  notice: null,
});

// 粘胶棕榈每株产 116.67 g/s PalmWood；固定输出 200 g/s 的连续理想点是 12/7 株，
// 正常整数解应向上取到 2 株。0 节点预算会稳定停在连续根，适合验证泄漏门禁。
const dewPalmId = st().addProcessNode('p:DewPalm', { x: 0, y: 0 });
st().setPlantConfig(dewPalmId, { wild: false, mutation: null });
const palmWood = materialNode('PalmWood')!;
st().setExternalPort(palmWood.id, { mode: 'pin', value: 200 });
const transportMaterialId = st().addMaterialNode('Water', { x: 700, y: 0 });
st().setMaterialTransport(transportMaterialId, { channel: '#3f8fd8', role: 'withdraw' });

const directIncomplete = solveGraph(st().nodes, st().edges, { maxIntegerSearchNodes: 0 });
const directPalm = directIncomplete.nodes.find((node) => node.id === dewPalmId)?.data as ProcessNodeData | undefined;
check('solveGraph 保留明确的预算耗尽元数据',
  directIncomplete.solveIncomplete?.reason === 'integer-node-budget'
  && directIncomplete.solveIncomplete.exploredNodes === 0
  && directIncomplete.solveIncomplete.nodeBudget === 0,
  directIncomplete.solveIncomplete);
check('纯求解结果不发布 12/7 株的连续松弛台数', directPalm?.count == null, directPalm?.count);
check('预算耗尽清空平衡、诊断、欠定与解释侧车',
  directIncomplete.balance.length === 0
  && directIncomplete.poolBalance.length === 0
  && directIncomplete.diagnostics.length === 0
  && directIncomplete.undetermined.length === 0
  && directIncomplete.conflict == null
  && Object.keys(directIncomplete.solveTrace.processes).length === 0
  && Object.keys(directIncomplete.solveTrace.edges).length === 0);
const pendingTransport = directIncomplete.nodes.find((node) => node.id === transportMaterialId)?.data as MaterialNodeData | undefined;
check('运输源配置仍保留，但预算耗尽不发布临时流量或独立管线账本',
  pendingTransport?.transport?.channel === '#3f8fd8' && pendingTransport.externalPort == null
    && directIncomplete.poolPorts.length === 1 && directIncomplete.poolPorts[0].role === 'withdraw'
    && !directIncomplete.poolPorts[0].determined && directIncomplete.poolPorts[0].value === 0
    && directIncomplete.poolBalance.length === 0
    && directIncomplete.balance.length === 0,
  pendingTransport);

const cachedNodes = st().nodes.map((node) => {
  if (node.id === dewPalmId && node.data.kind === 'process') return {
    ...node,
    data: {
      ...node.data,
      count: 7,
      pinned: false,
      temperatureChange: {
        fromCMode: 'fromHeat' as const,
        fromC: 123,
        toCMode: 'manual' as const,
        toC: 20,
      },
      transition: {
        fromCMode: 'manual' as const,
        fromC: 10,
        phaseCMode: 'fromHeat' as const,
        phaseC: 99,
      },
    },
  };
  if (node.id === transportMaterialId && node.data.kind === 'material') return {
    ...node,
    data: {
      ...node.data,
      temperature: { mode: 'solve' as const, valueC: 123, heatSide: 'output' as const, editedAt: 1 },
    },
  };
  return node;
});
const cachedIncomplete = solveGraph(cachedNodes, st().edges, { maxIntegerSearchNodes: 0 });
const cachedProcess = cachedIncomplete.nodes.find((node) => node.id === dewPalmId)?.data as ProcessNodeData | undefined;
const cachedMaterial = cachedIncomplete.nodes.find((node) => node.id === transportMaterialId)?.data as MaterialNodeData | undefined;
check('未完成会清除全部节点级求解缓存，同时保留用户温度意图和已知端',
  cachedProcess?.count == null
  && cachedProcess?.temperatureChange?.fromC == null
  && cachedProcess?.temperatureChange?.toC === 20
  && cachedProcess?.transition?.fromC === 10
  && cachedProcess?.transition?.phaseC == null
  && cachedMaterial?.temperature?.mode === 'solve'
  && cachedMaterial.temperature.valueC == null
  && cachedMaterial.temperature.editedAt === 1,
  { cachedProcess, cachedMaterial });

const invalidPinnedNodes = st().nodes.map((node) => (
  node.id === dewPalmId && node.data.kind === 'process'
    ? { ...node, data: { ...node.data, count: 0, pinned: true } }
    : node
));
const invalidPinnedIncomplete = solveGraph(invalidPinnedNodes, st().edges, { maxIntegerSearchNodes: 0 });
const invalidPinnedProcess = invalidPinnedIncomplete.nodes.find((node) => node.id === dewPalmId)?.data as ProcessNodeData | undefined;
check('预算耗尽不会把旧存档中的无效钉死 0 当成用户结果显示',
  invalidPinnedProcess?.count == null && invalidPinnedProcess?.pinned === false,
  invalidPinnedProcess);

const invalidSapTreeId = 'proc_budget_invalid_sap_tree';
const invalidSapTreeNode: AppNode = {
  id: invalidSapTreeId,
  type: 'process',
  position: { x: 900, y: 0 },
  data: {
    kind: 'process',
    processId: 'p:SapTree',
    recipeIds: ['p:SapTree'],
    count: 0,
    pinned: true,
    mode: 'cap',
  },
};
const invalidSapTreeIncomplete = solveGraph(
  [...st().nodes, invalidSapTreeNode],
  st().edges,
  { maxIntegerSearchNodes: 0 },
);
const normalizedSapTree = invalidSapTreeIncomplete.nodes.find((node) => node.id === invalidSapTreeId)?.data as ProcessNodeData | undefined;
check('预算耗尽仍会把固定为一棵的试验体 52B 旧坏值规范回 1',
  normalizedSapTree?.count === 1
  && normalizedSapTree.pinned === true
  && normalizedSapTree.mode === undefined
  && normalizedSapTree.recipeIds?.length === 1
  && normalizedSapTree.recipeIds[0] === 'p:SapTree',
  normalizedSapTree);

st().calculateNow({ maxIntegerSearchNodes: 0 });
check('Store 把预算耗尽提交为待求而不是普通欠定/冲突',
  st().solveDirty
  && st().solveStatus === 'idle'
  && st().solveIncomplete?.reason === 'integer-node-budget'
  && st().conflict == null
  && st().undetermined.length === 0);
check('Store 不写回临时台数、平衡或 trace 数值',
  processData(dewPalmId)?.count == null
  && st().balance.length === 0
  && st().poolBalance.length === 0
  && Object.keys(st().solveTrace.processes).length === 0);
check('用户固定值与未完成提示被保留',
  (materialNode('PalmWood')?.data as MaterialNodeData | undefined)?.externalPort?.mode === 'pin'
  && st().notice?.includes('本次计算未完成') === true);

st().setExternalPort(materialNode('PalmWood')!.id, { mode: 'pin', value: 201 });
check('未完成后修改配置会清除旧输入的状态与提示',
  st().solveDirty && st().solveIncomplete == null && st().notice == null);
st().calculateNow({ maxIntegerSearchNodes: 0 });

st().calculateNow({ maxIntegerSearchNodes: 512 });
check('预算足够后恢复完整整数结果并清除未完成状态',
  !st().solveDirty
  && st().solveIncomplete == null
  && processData(dewPalmId)?.count === 2
  && st().balance.length > 0
  && st().solveTrace.processes[dewPalmId]?.determined === true
  && st().notice == null,
  { count: processData(dewPalmId)?.count, incomplete: st().solveIncomplete });

// 已有完整解后修改当前输入，再次耗尽时，旧整数缓存也不能冒充新输入的结果。
st().setExternalPort(materialNode('PalmWood')!.id, { mode: 'pin', value: 210 });
check('修改后旧结果先进入待求，并清除上一输入的未完成提示',
  st().solveDirty && processData(dewPalmId)?.count === 2 && st().notice == null);
st().calculateNow({ maxIntegerSearchNodes: 0 });
check('新一轮未完成会失效旧的未钉台数，同时保留新固定需求',
  processData(dewPalmId)?.count == null
  && ((materialNode('PalmWood')?.data as MaterialNodeData | undefined)?.externalPort as { value?: number } | undefined)?.value === 210);
st().calculateNow({ maxIntegerSearchNodes: 512 });
check('再次足额计算可从待求状态恢复', !st().solveDirty && processData(dewPalmId)?.count === 2);

// 原图连续阶段因用户方向约束冲突；放开受阻产物后会得到离散驱动 1.2 的根松弛。
// 反事实预算为 0 时，这个“没算完”不能验证“放开方向即可修复”。
const counterfactualGraph: Graph = {
  drivers: [{
    id: 'Discrete',
    discrete: true,
    recipes: [{ id: 'Discrete:r', rates: { Product: 1, BlockedByDirection: 1 } }],
  }],
  boundaries: [
    { material: 'Product', minExport: 1.2, exportOnly: true },
    { material: 'BlockedByDirection', importOnly: true, directionOrigin: 'user' },
  ],
};
const originalConflict = solveIntMinMax(counterfactualGraph, { maxSearchNodes: 0 });
const incompleteDiagnostics = analyzeSolverConflict(counterfactualGraph, originalConflict, {
  canvasMaterialIds: new Set(['Product', 'BlockedByDirection']),
  canvasProcessIds: new Set(['Discrete']),
  maxIntegerSearchNodes: 0,
});
const verifiedDiagnostics = analyzeSolverConflict(counterfactualGraph, originalConflict, {
  canvasMaterialIds: new Set(['Product', 'BlockedByDirection']),
  canvasProcessIds: new Set(['Discrete']),
  maxIntegerSearchNodes: 512,
});
const hasRelaxDirection = (diagnostics: typeof incompleteDiagnostics) => diagnostics.some((diagnostic) => (
  diagnostic.remedies.some((remedy) => remedy.action.kind === 'relax-boundary-direction')
));
check('反事实整数搜索未完成时不生成伪验证修复建议',
  originalConflict.status === 'conflict' && !hasRelaxDirection(incompleteDiagnostics),
  { originalConflict, incompleteDiagnostics });
check('相同反事实完整求解后仍能生成真实方向修复建议', hasRelaxDirection(verifiedDiagnostics), { originalConflict, verifiedDiagnostics });

const fixedBoundaryGraph: Graph = {
  drivers: [{
    id: 'DiscreteFixedTargets',
    discrete: true,
    recipes: [{ id: 'DiscreteFixedTargets:r', rates: { Feed: -1, Product: 2 } }],
  }],
  boundaries: [
    { material: 'Feed', maxImport: 1, importOnly: true },
    { material: 'Product', minExport: 3, exportOnly: true },
  ],
};
const fixedBoundaryConflict = solveIntMinMax(fixedBoundaryGraph);
const fixedBoundaryIncompleteDiagnostics = analyzeSolverConflict(fixedBoundaryGraph, fixedBoundaryConflict, {
  canvasMaterialIds: new Set(['Feed', 'Product']),
  canvasProcessIds: new Set(['DiscreteFixedTargets']),
  maxIntegerSearchNodes: 0,
});
const fixedBoundaryVerifiedDiagnostics = analyzeSolverConflict(fixedBoundaryGraph, fixedBoundaryConflict, {
  canvasMaterialIds: new Set(['Feed', 'Product']),
  canvasProcessIds: new Set(['DiscreteFixedTargets']),
  maxIntegerSearchNodes: 512,
});
const releaseBoundaryRemedies = (diagnostics: typeof fixedBoundaryIncompleteDiagnostics) => diagnostics.flatMap((diagnostic) => (
  diagnostic.remedies.filter((remedy) => remedy.action.kind === 'release-boundary-pin')
));
check('双固定边界的反事实未完成时也不会把 undefined 当作已验证',
  fixedBoundaryConflict.status === 'conflict'
  && releaseBoundaryRemedies(fixedBoundaryIncompleteDiagnostics).length === 0,
  fixedBoundaryIncompleteDiagnostics);
check('双固定边界在足额求解后仍提供真实释放方案',
  releaseBoundaryRemedies(fixedBoundaryVerifiedDiagnostics).length > 0,
  fixedBoundaryVerifiedDiagnostics);

// Heat 反推的完整解会把 Water 输出端口重建成 Steam。之后只修改 Heat 输入并让同图中的
// 离散搜索耗尽时，待求结果必须按当前源配置恢复 Water 端口，不能发布上一轮 Steam 拓扑。
st().resetCanvas();
const thermalMaterialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const thermalEdgeBy = (processId: string, materialId: string, direction: 'in' | 'out') => st().edges.find((edge) => (
  direction === 'in'
    ? edge.target === processId && thermalMaterialIdOf(edge.source) === materialId
    : edge.source === processId && thermalMaterialIdOf(edge.target) === materialId
));
const thermalWaterInput = st().addMaterialNode('Water', { x: 0, y: 0 });
st().setMaterialTemperature(thermalWaterInput, { mode: 'fixed', valueC: 20 });
const thermalProcess = st().addBareDriver(thermalWaterInput, 'custom:TemperatureChange#heat', 'dest');
if (!thermalProcess) throw new Error('failed to add inverse temperature process');
st().setTemperatureChangeConfig(thermalProcess, {
  materialId: 'Water',
  fromC: 20,
  toCMode: 'fromHeat',
  heatSide: 'input',
});
const thermalHeatInput = thermalEdgeBy(thermalProcess, 'Heat', 'in')?.source;
if (!thermalHeatInput) throw new Error('failed to create inverse Heat input');
st().setExternalPort(thermalWaterInput, { mode: 'pin', value: -1000 });
st().setProcessCount(thermalProcess, 1000);
st().setExternalPort(thermalHeatInput, { mode: 'pin', value: -600 });

const thermalDewPalm = st().addProcessNode('p:DewPalm', { x: 700, y: 0 });
st().setPlantConfig(thermalDewPalm, { wild: false, mutation: null });
const thermalPalmWood = materialNode('PalmWood');
if (!thermalPalmWood) throw new Error('failed to create thermal regression integer target');
st().setExternalPort(thermalPalmWood.id, { mode: 'pin', value: 200 });
st().calculateNow({ maxIntegerSearchNodes: 512 });
check('热量回归基线的完整解会把 Water 输出重建为 Steam',
  !!thermalEdgeBy(thermalProcess, 'Steam', 'out')
  && !thermalEdgeBy(thermalProcess, 'Water', 'out')
  && processData(thermalDewPalm)?.count === 2,
  { conflict: st().conflict, incomplete: st().solveIncomplete });

st().setExternalPort(thermalHeatInput, { mode: 'pin', value: -100 });
st().calculateNow({ maxIntegerSearchNodes: 0 });
const pendingThermalConfig = processData(thermalProcess)?.temperatureChange;
const pendingThermalWaterOutput = thermalEdgeBy(thermalProcess, 'Water', 'out')?.target;
const pendingThermalWaterData = pendingThermalWaterOutput
  ? st().nodes.find((node) => node.id === pendingThermalWaterOutput)?.data as MaterialNodeData | undefined
  : undefined;
check('整数搜索耗尽会恢复当前待求 Water 拓扑，不残留上一轮 Steam 端口',
  st().solveIncomplete?.reason === 'integer-node-budget'
  && !!pendingThermalWaterOutput
  && !thermalEdgeBy(thermalProcess, 'Steam', 'out')
  && !thermalEdgeBy(thermalProcess, 'Salt', 'out'),
  {
    outputs: st().edges
      .filter((edge) => edge.source === thermalProcess)
      .map((edge) => thermalMaterialIdOf(edge.target)),
    incomplete: st().solveIncomplete,
  });
check('恢复后的热量反推配置与物质温度保持待求而非旧解',
  pendingThermalConfig?.toCMode === 'fromHeat'
  && pendingThermalConfig.toC == null
  && pendingThermalWaterData?.temperature?.mode === 'solve'
  && pendingThermalWaterData.temperature.valueC == null,
  { pendingThermalConfig, temperature: pendingThermalWaterData?.temperature });

// 同一场景折叠后还要跨越两层图维护动态边界：旧 Steam 边界应被清理，新 Water 边界
// 应从子图晋升到顶层，并保留有效的折叠视觉边。
st().setExternalPort(thermalHeatInput, { mode: 'pin', value: -600 });
st().calculateNow({ maxIntegerSearchNodes: 512 });
const foldedSteamOutput = thermalEdgeBy(thermalProcess, 'Steam', 'out')?.target;
const thermalSelection = new Set([
  thermalWaterInput,
  thermalHeatInput,
  thermalProcess,
  ...(foldedSteamOutput ? [foldedSteamOutput] : []),
]);
useStore.setState({
  nodes: st().nodes.map((node) => ({ ...node, selected: thermalSelection.has(node.id) })),
});
const thermalGroupId = st().foldSelection('热量预算回归');
st().setExternalPort(thermalHeatInput, { mode: 'pin', value: -100 });
st().calculateNow({ maxIntegerSearchNodes: 0 });
const thermalGroup = thermalGroupId ? st().nodes.find((node) => node.id === thermalGroupId) : undefined;
const thermalSubgraph = thermalGroup?.data.kind === 'group' ? thermalGroup.data.subgraph : undefined;
const foldedOutputEdges = thermalSubgraph?.edges.filter((edge) => edge.source === thermalProcess) ?? [];
const foldedMaterialId = (nodeId: string) => {
  const node = thermalSubgraph?.nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const foldedWaterOutput = foldedOutputEdges.find((edge) => foldedMaterialId(edge.target) === 'Water')?.target;
const topNodeIds = new Set(st().nodes.map((node) => node.id));
const subNodeIds = new Set(thermalSubgraph?.nodes.map((node) => node.id) ?? []);
check('折叠图预算耗尽时同步替换动态相态边界',
  !!thermalGroupId
  && !!foldedWaterOutput
  && foldedOutputEdges.every((edge) => !['Steam', 'Salt'].includes(foldedMaterialId(edge.target) ?? ''))
  && thermalSubgraph?.boundaryNodeIds.includes(foldedWaterOutput) === true
  && (!foldedSteamOutput || !thermalSubgraph?.boundaryNodeIds.includes(foldedSteamOutput))
  && st().nodes.some((node) => node.id === foldedWaterOutput && node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === 'Water')
  && st().edges.some((edge) => edge.source === thermalGroupId && edge.target === foldedWaterOutput
    && (edge.data as { fold?: boolean } | undefined)?.fold === true),
  {
    oldSteam: foldedSteamOutput,
    newWater: foldedWaterOutput,
    boundaryNodeIds: thermalSubgraph?.boundaryNodeIds,
    topEdges: st().edges,
  });
check('折叠图动态边界替换后不存在悬空边',
  st().edges.every((edge) => topNodeIds.has(edge.source) && topNodeIds.has(edge.target))
  && (thermalSubgraph?.edges.every((edge) => subNodeIds.has(edge.source) && subNodeIds.has(edge.target)) ?? false));

// 平衡断点默认只输出：严格图会先确认冲突；同一分量存在两个硬锚点后，才允许把 Sulfur
// 作为最终兜底输入。预算耗尽发生在这次 relaxed 整数搜索中时，同样只能返回待求。
st().resetCanvas();
const fallbackPalm = st().addProcessNode('p:DewPalm', { x: 0, y: 0 });
st().setPlantConfig(fallbackPalm, {
  wild: false,
  mutation: null,
  considerSeeds: true,
  farmingLevel: 30,
});
const fallbackSulfur = materialNode('Sulfur');
const fallbackPalmWood = materialNode('PalmWood');
const fallbackSeed = materialNode('DewPalmSeed');
if (!fallbackSulfur || !fallbackPalmWood || !fallbackSeed) throw new Error('failed to build balance fallback graph');
st().setExternalPort(fallbackSulfur.id, { mode: 'balance', dir: 'out' });
st().setExternalPort(fallbackPalmWood.id, { mode: 'pin', value: 200 });
st().setExternalPort(fallbackSeed.id, { mode: 'pin', value: 0.1 });
const fallbackNodes = [...st().nodes], fallbackEdges = [...st().edges];
addEmptyUpstreamBranches(fallbackNodes, fallbackEdges);
useStore.setState({ nodes: fallbackNodes, edges: fallbackEdges });
// Keep the legacy stock domain, but explicitly close imports for the negative
// control. The actual canvas now uses one shortage-settlement integer search.
useLegacySettlementForSolverCheck();
const fallbackLinearGraph = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
const fallbackStrict = solveIntMinMax({ ...fallbackLinearGraph,
  boundaries: fallbackLinearGraph.boundaries.map(boundary =>
    boundary.minimizeImport ? { ...boundary, exportOnly: true } : boundary),
}, { maxSearchNodes: 0 });
const fallbackRelaxedGraph: Graph = {
  ...fallbackLinearGraph,
  boundaries: fallbackLinearGraph.boundaries.map((boundary) => (
    boundary.material === fallbackSulfur.id
      ? { ...boundary, exportOnly: undefined, importPriority: boundary.importPriority ?? 1 }
      : boundary
  )),
};
const fallbackRelaxed = solveIntMinMax(fallbackRelaxedGraph, { maxSearchNodes: 0 });
const fallbackIncomplete = solveGraph(st().nodes, st().edges, { maxIntegerSearchNodes: 0 });
check('显式禁止外补时冲突，允许结算缺口后仍受整数预算限制',
  fallbackStrict.status === 'conflict'
  && fallbackStrict.integerSearch == null
  && fallbackRelaxed.status !== 'conflict'
  && fallbackRelaxed.integerSearch?.complete === false,
  { fallbackStrict, fallbackRelaxed });
check('平衡断点 relaxed 搜索耗尽也不发布临时外补或小数台数',
  fallbackIncomplete.solveIncomplete?.reason === 'integer-node-budget'
  && (fallbackIncomplete.nodes.find((node) => node.id === fallbackPalm)?.data as ProcessNodeData | undefined)?.count == null
  && fallbackIncomplete.balance.length === 0
  && fallbackIncomplete.conflict == null,
  fallbackIncomplete);
const fallbackComplete = solveGraph(st().nodes, st().edges, { maxIntegerSearchNodes: 512 });
check('同一平衡断点图在足额预算下仍可最终兜底外补并完成整数解',
  fallbackComplete.solveIncomplete == null
  && fallbackComplete.conflict == null
  && (fallbackComplete.nodes.find((node) => node.id === fallbackPalm)?.data as ProcessNodeData | undefined)?.count === 2
  && (fallbackComplete.balance.find((entry) => entry.nodeId === fallbackSulfur.id)?.net ?? 0) < 0,
  { count: (fallbackComplete.nodes.find((node) => node.id === fallbackPalm)?.data as ProcessNodeData | undefined)?.count,
    balance: fallbackComplete.balance });

// 两个互不相连的分量都只能在放宽“只输出”平衡断点后完成整数取整。
// 分量探针必须共享一次 solveGraph 的整数节点预算；若第二个分量尚未证明，整图不能
// 发布第一个分量的局部结果，且元数据应报告本轮累计消耗而不是最后一个探针的局部消耗。
const sharedProbeMaterial = (
  id: string,
  materialId: string,
  externalPort: MaterialExternalPort,
): AppNode => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId, externalPort },
});
const sharedProbePlant = (id: string): AppNode => ({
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
const sharedProbeDriverEdge = (id: string, source: string, target: string): Edge => ({
  id,
  source,
  target,
  type: 'rate',
  data: { driver: { ratio: 1 }, continuous: true },
});
const sharedProbeProcessEdge = (id: string, source: string, target: string): Edge => ({
  id,
  source,
  target,
  type: 'rate',
  data: { rate: 1, continuous: true },
});
const makeSharedProbeComponent = (prefix: string, sulfurSupply: number, palmWoodDemand: number) => {
  const ids = {
    supply: `${prefix}supply`,
    fallback: `${prefix}fallback`,
    plant: `${prefix}plant`,
    product: `${prefix}product`,
  };
  return {
    ids,
    nodes: [
      sharedProbeMaterial(ids.supply, 'Sulfur', { mode: 'pin', value: -sulfurSupply }),
      sharedProbeMaterial(ids.fallback, 'Sulfur', { mode: 'balance', dir: 'out' }),
      sharedProbePlant(ids.plant),
      sharedProbeMaterial(ids.product, 'PalmWood', { mode: 'pin', value: palmWoodDemand }),
    ],
    edges: [
      sharedProbeDriverEdge(`${prefix}supply-to-fallback`, ids.supply, ids.fallback),
      sharedProbeProcessEdge(`${prefix}fallback-to-plant`, ids.fallback, ids.plant),
      sharedProbeProcessEdge(`${prefix}plant-to-product`, ids.plant, ids.product),
    ],
  };
};

// 先从同一投影读取实际植物速率，避免测试把目录中的速率常量抄死。
const sharedProbeTemplate = makeSharedProbeComponent('shared-probe-template-', 1, 1);
const sharedProbeTemplateGraph = storeToLinear(
  sharedProbeTemplate.nodes,
  sharedProbeTemplate.edges,
  { autoSlackOpenEnds: true },
).graph;
const sharedProbeRecipe = sharedProbeTemplateGraph.drivers
  .find((driver) => driver.id === sharedProbeTemplate.ids.plant)
  ?.recipes[0];
const sulfurPerPlant = -(sharedProbeRecipe?.rates[sharedProbeTemplate.ids.fallback] ?? 0);
const palmWoodPerPlant = sharedProbeRecipe?.rates[sharedProbeTemplate.ids.product] ?? 0;
if (!(sulfurPerPlant > 0) || !(palmWoodPerPlant > 0)) {
  throw new Error('failed to derive DewPalm rates for shared component probe budget regression');
}

const sharedProbeA = makeSharedProbeComponent(
  'shared-probe-a-',
  sulfurPerPlant * 1.5,
  palmWoodPerPlant * 1.5,
);
const sharedProbeB = makeSharedProbeComponent(
  'shared-probe-b-',
  sulfurPerPlant * 1.5,
  palmWoodPerPlant * 1.5,
);
const sharedProbeNodes = [...sharedProbeA.nodes, ...sharedProbeB.nodes];
const sharedProbeEdges = [...sharedProbeA.edges, ...sharedProbeB.edges];
const sharedProbeStrictGraph = storeToLinear(
  sharedProbeNodes,
  sharedProbeEdges,
  { autoSlackOpenEnds: true },
).graph;

for (const nodeBudget of [3, 4, 5]) {
  const strict = solveIntMinMax({ ...sharedProbeStrictGraph,
    boundaries: sharedProbeStrictGraph.boundaries.map(boundary =>
      boundary.minimizeImport ? { ...boundary, exportOnly: true } : boundary),
  }, { maxSearchNodes: nodeBudget });
  const result = solveGraph(sharedProbeNodes, sharedProbeEdges, { maxIntegerSearchNodes: nodeBudget });
  const processCounts = [sharedProbeA.ids.plant, sharedProbeB.ids.plant].map((id) => {
    const node = result.nodes.find((candidate) => candidate.id === id);
    return node?.data.kind === 'process' ? node.data.count : undefined;
  });
  check(`双整数冲突分量在 ${nodeBudget} 节点内已完整证明严格图不可行`,
    strict.status === 'conflict' && strict.integerSearch?.complete === true,
    { status: strict.status, integerSearch: strict.integerSearch });
  check(`双整数冲突分量共享 ${nodeBudget} 节点预算并报告累计消耗`,
    result.solveIncomplete?.reason === 'integer-node-budget'
    && result.solveIncomplete.exploredNodes === nodeBudget
    && result.solveIncomplete.nodeBudget === nodeBudget,
    result.solveIncomplete);
  check(`双整数冲突分量预算 ${nodeBudget} 耗尽时不发布局部结果`,
    processCounts.every((count) => count == null)
    && result.balance.length === 0
    && result.poolBalance.length === 0
    && result.diagnostics.length === 0
    && result.undetermined.length === 0
    && result.conflict == null
    && Object.keys(result.solveTrace.processes).length === 0
    && Object.keys(result.solveTrace.edges).length === 0,
    {
      processCounts,
      balance: result.balance,
      poolBalance: result.poolBalance,
      diagnostics: result.diagnostics,
      undetermined: result.undetermined,
      conflict: result.conflict,
      solveTrace: result.solveTrace,
    });
}

// 显式相变的 Heat 待求边也会被完整求解回填总热量。若随后失去热量锚点并在另一分量
// 耗尽整数预算，不能只清温度而把旧总热量标签留在导出数据中。
st().resetCanvas();
const transitionWater = st().addMaterialNode('Water', { x: 0, y: 0 });
const transitionProcess = st().addBareDriver(transitionWater, 't:Water>Steam', 'dest');
if (!transitionProcess) throw new Error('failed to add pending transition process');
st().addRecipeToProcess(transitionProcess, 't:Water>Steam');
st().setTransitionConfig(transitionProcess, {
  heatMode: 'normal',
  fromC: 95,
  phaseC: 165,
  phaseCMode: 'fromHeat',
});
const transitionMaterialIdOf = (nodes: AppNode[], nodeId: string) => {
  const node = nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const transitionHeatEdge = st().edges.find((edge) => (
  edge.target === transitionProcess && transitionMaterialIdOf(st().nodes, edge.source) === 'Heat'
));
const transitionSteamOutput = st().edges.find((edge) => (
  edge.source === transitionProcess && transitionMaterialIdOf(st().nodes, edge.target) === 'Steam'
))?.target;
if (!transitionHeatEdge || !transitionSteamOutput) throw new Error('failed to build pending transition ports');
useStore.setState({
  nodes: st().nodes.map((node) => (
    node.id === transitionSteamOutput && node.data.kind === 'material'
      ? {
          ...node,
          data: {
            ...node.data,
            temperature: {
              mode: 'solve' as const,
              valueC: 165,
              heatSide: 'input' as const,
              editedAt: 2,
            },
          },
        }
      : node
  )),
  edges: st().edges.map((edge) => (
    edge.id === transitionHeatEdge.id
      ? { ...edge, data: { ...(edge.data as object), label: '175.52 MDTU/周期', thermalPending: true } }
      : edge
  )),
});
const transitionPalm = st().addProcessNode('p:DewPalm', { x: 700, y: 0 });
st().setPlantConfig(transitionPalm, { wild: false, mutation: null });
const transitionPalmWood = materialNode('PalmWood');
if (!transitionPalmWood) throw new Error('failed to add transition integer target');
st().setExternalPort(transitionPalmWood.id, { mode: 'pin', value: 200 });
const transitionIncomplete = solveGraph(st().nodes, st().edges, { maxIntegerSearchNodes: 0 });
const transitionComplete = solveGraph(st().nodes, st().edges, { maxIntegerSearchNodes: 512 });
const heatEdgeDataOf = (result: typeof transitionIncomplete) => result.edges.find((edge) => (
  edge.target === transitionProcess
  && transitionMaterialIdOf(result.nodes, edge.source) === 'Heat'
))?.data as { label?: string; thermalPending?: boolean } | undefined;
const incompleteTransitionData = transitionIncomplete.nodes.find((node) => node.id === transitionProcess)?.data as ProcessNodeData | undefined;
const incompleteSteamData = transitionIncomplete.nodes.find((node) => node.id === transitionSteamOutput)?.data as MaterialNodeData | undefined;
check('预算耗尽会把显式相变 Heat 边的旧总热量恢复为待求',
  transitionIncomplete.solveIncomplete?.reason === 'integer-node-budget'
  && heatEdgeDataOf(transitionIncomplete)?.label === '待求'
  && heatEdgeDataOf(transitionIncomplete)?.thermalPending === true
  && heatEdgeDataOf(transitionIncomplete)?.label === heatEdgeDataOf(transitionComplete)?.label,
  { incomplete: heatEdgeDataOf(transitionIncomplete), complete: heatEdgeDataOf(transitionComplete) });
check('显式相变待求投影同时清除旧相变温度缓存',
  incompleteTransitionData?.transition?.phaseCMode === 'fromHeat'
  && incompleteTransitionData.transition.phaseC == null
  && incompleteSteamData?.temperature?.mode === 'solve'
  && incompleteSteamData.temperature.valueC == null,
  { transition: incompleteTransitionData?.transition, steamTemperature: incompleteSteamData?.temperature });

console.log(failures === 0
  ? '\n整数搜索预算集成回归全部通过 ✅'
  : `\n整数搜索预算集成回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
