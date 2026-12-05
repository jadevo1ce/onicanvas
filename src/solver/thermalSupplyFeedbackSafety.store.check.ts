// thermalPending Heat 供给回馈安全边界回归：
// pnpm exec tsx src/solver/thermalSupplyFeedbackSafety.store.check.ts
import type { Edge } from '@xyflow/react';
import { flowToGs } from '../data/database';
import { specificHeatCapacityOf } from '../data/heatModel';
import { findNodeDeep, useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData, TestDriverPort } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 0.000001) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const st = () => useStore.getState();
const reset = () => {
  st().resetCanvas();
  st().setAutoSolve(false);
  useStore.setState({ historyPast: [], historyFuture: [] });
};
const materialData = (nodeId: string | undefined): MaterialNodeData | undefined => {
  const data = nodeId ? findNodeDeep(st().nodes, nodeId)?.data : undefined;
  return data?.kind === 'material' ? data as MaterialNodeData : undefined;
};
const processData = (nodeId: string | undefined): ProcessNodeData | undefined => {
  const data = nodeId ? findNodeDeep(st().nodes, nodeId)?.data : undefined;
  return data?.kind === 'process' ? data as ProcessNodeData : undefined;
};
const materialIdOf = (nodeId: string): string | undefined => materialData(nodeId)?.materialId;
const edgeBy = (
  processNodeId: string,
  materialId: string,
  direction: 'input' | 'output',
): Edge | undefined => st().edges.find((edge) => direction === 'input'
  ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
  : edge.source === processNodeId && materialIdOf(edge.target) === materialId);
const portsOf = (processNodeId: string): TestDriverPort[] => (
  processData(processNodeId)?.testDriver?.ports ?? []
);

type TemperatureBranch = {
  processNodeId: string;
  inputNodeId: string;
  outputNodeId: string;
  heatNodeId: string;
  heatEdgeId: string;
};

const addTemperatureBranch = (
  materialId: string,
  processId: 'custom:TemperatureHeating#heat' | 'custom:TemperatureCooling#heat',
  fromC: number,
  toC: number,
  anchoredFlowGs?: number,
): TemperatureBranch => {
  const inputNodeId = st().addMaterialNode(materialId, { x: 0, y: 0 });
  const processNodeId = st().addBareDriver(inputNodeId, processId, 'dest');
  if (!processNodeId) throw new Error(`无法创建温变节点 ${processId}`);
  st().setTemperatureChangeConfig(processNodeId, { materialId });
  const outputNodeId = edgeBy(processNodeId, materialId, 'output')?.target;
  const heatEdge = processId.includes('Heating')
    ? edgeBy(processNodeId, 'Heat', 'input')
    : edgeBy(processNodeId, 'Heat', 'output');
  const heatNodeId = processId.includes('Heating') ? heatEdge?.source : heatEdge?.target;
  if (!outputNodeId || !heatEdge || !heatNodeId) throw new Error(`${processId} 端口不完整`);
  st().setMaterialTemperature(inputNodeId, { mode: 'fixed', valueC: fromC });
  st().setMaterialTemperature(outputNodeId, { mode: 'fixed', valueC: toC });
  if (anchoredFlowGs != null) {
    st().setExternalPort(inputNodeId, { mode: 'pin', value: -anchoredFlowGs });
    st().setExternalPort(outputNodeId, { mode: 'pin', value: anchoredFlowGs });
  }
  return { processNodeId, inputNodeId, outputNodeId, heatNodeId, heatEdgeId: heatEdge.id };
};

const addAdjustableHeatDriver = (
  heatNodeId: string,
  direction: 'producer' | 'consumer',
  amountMDTUPerCycle = 60,
): { processNodeId: string; rateKDTUPerS: number } => {
  const processNodeId = st().addTestDriverNode({ x: 600, y: 0 });
  const keepDirection = direction === 'producer' ? 'output' : 'input';
  const dropDirection = direction === 'producer' ? 'input' : 'output';
  const keepPort = portsOf(processNodeId).find((port) => port.direction === keepDirection);
  const dropPort = portsOf(processNodeId).find((port) => port.direction === dropDirection);
  if (!keepPort || !dropPort) throw new Error('测试驱动缺少默认端口');
  st().setTestDriverPortMaterial(processNodeId, keepPort.id, heatNodeId);
  st().setTestDriverPortAmount(processNodeId, keepPort.id, amountMDTUPerCycle);
  st().removeTestDriverPort(processNodeId, dropPort.id);
  return {
    processNodeId,
    rateKDTUPerS: flowToGs('Heat', amountMDTUPerCycle),
  };
};

const expectedTemperatureHeat = (
  materialId: string,
  flowGs: number,
  fromC: number,
  toC: number,
) => (flowGs / 1000) * specificHeatCapacityOf(materialId) * (fromC - toC);

const thermalConflictReasons = (): string[] => st().diagnostics.flatMap((diagnostic) => (
  diagnostic.code === 'thermal.equation-conflict'
    ? diagnostic.evidence.flatMap((evidence) => (
        evidence.kind === 'thermal-equation' ? [evidence.reason] : []
      ))
    : []
));

// ---------------------------------------------------------------------------
// 1) 一本 Heat 账上任一 thermalPending 支路未完成时，不得只取已解分支
//    的供热量启动消费者；补齐后再按全部供给量反解规模。
// ---------------------------------------------------------------------------
reset();
const completeSupply = addTemperatureBranch(
  'Oxygen',
  'custom:TemperatureCooling#heat',
  100,
  20,
  1000,
);
const incompleteSupplyA = addTemperatureBranch(
  'Oxygen',
  'custom:TemperatureCooling#heat',
  60,
  20,
  1000,
);
const incompleteSupplyB = addTemperatureBranch(
  'Oxygen',
  'custom:TemperatureCooling#heat',
  80,
  20,
  1000,
);
const variableA = st().createTemperatureVariable(incompleteSupplyA.outputNodeId, 'supply-x');
const variableB = st().createTemperatureVariable(incompleteSupplyB.outputNodeId, 'supply-y');
if (!variableA || !variableB) throw new Error('无法创建供给安全回归变量');
st().mergeMaterialNodes(completeSupply.heatNodeId, incompleteSupplyA.heatNodeId);
st().mergeMaterialNodes(completeSupply.heatNodeId, incompleteSupplyB.heatNodeId);
const partialConsumer = addAdjustableHeatDriver(completeSupply.heatNodeId, 'consumer');
st().calculateNow();

check('部分供给夹具包含三条 thermalPending 支路，且两条固定流支路的温度仍待求',
  (st().edges.find((edge) => edge.id === completeSupply.heatEdgeId)?.data as { thermalPending?: boolean } | undefined)?.thermalPending === true
    && (st().edges.find((edge) => edge.id === incompleteSupplyA.heatEdgeId)?.data as { thermalPending?: boolean } | undefined)?.thermalPending === true
    && (st().edges.find((edge) => edge.id === incompleteSupplyB.heatEdgeId)?.data as { thermalPending?: boolean } | undefined)?.thermalPending === true
    && materialData(incompleteSupplyA.outputNodeId)?.temperature?.mode === 'variable'
    && materialData(incompleteSupplyB.outputNodeId)?.temperature?.mode === 'variable',
  {
    completeEdge: st().edges.find((edge) => edge.id === completeSupply.heatEdgeId)?.data,
    incompleteEdgeA: st().edges.find((edge) => edge.id === incompleteSupplyA.heatEdgeId)?.data,
    incompleteEdgeB: st().edges.find((edge) => edge.id === incompleteSupplyB.heatEdgeId)?.data,
    incompleteOutputA: materialData(incompleteSupplyA.outputNodeId),
    incompleteOutputB: materialData(incompleteSupplyB.outputNodeId),
  });
check('同一 Heat 尚有未完成 thermalPending 支路时保持待求而非伪造冲突',
  st().conflict == null,
  { conflict: st().conflict, reasons: thermalConflictReasons() });
check('未完整供给账本不会先启动可调热消费者',
  !(processData(partialConsumer.processNodeId)?.count! > 0),
  processData(partialConsumer.processNodeId));

st().setMaterialTemperature(incompleteSupplyA.outputNodeId, { mode: 'fixed', valueC: 20 });
st().setMaterialTemperature(incompleteSupplyB.outputNodeId, { mode: 'fixed', valueC: 20 });
st().calculateNow();
const expectedCompleteSupply = expectedTemperatureHeat('Oxygen', 1000, 100, 20);
const expectedSecondSupply = expectedTemperatureHeat('Oxygen', 1000, 60, 20);
const expectedThirdSupply = expectedTemperatureHeat('Oxygen', 1000, 80, 20);
const expectedConsumerCount = (
  expectedCompleteSupply + expectedSecondSupply + expectedThirdSupply
) / partialConsumer.rateKDTUPerS;
check('补齐全部 thermalPending 支路后可正常启动消费者',
  st().conflict == null && (processData(partialConsumer.processNodeId)?.count ?? 0) > 0,
  { conflict: st().conflict, consumer: processData(partialConsumer.processNodeId) });
check('消费者规模按三条已完成支路的总供热量求解',
  near(processData(partialConsumer.processNodeId)?.count, expectedConsumerCount),
  {
    actual: processData(partialConsumer.processNodeId)?.count,
    expected: expectedConsumerCount,
    suppliedHeat: expectedCompleteSupply + expectedSecondSupply + expectedThirdSupply,
  });

// ---------------------------------------------------------------------------
// 2) 其他 Heat 账本启动 supply feedback 时，不得丢掉已存在的变量矛盾。
// ---------------------------------------------------------------------------
reset();
const independentSupply = addTemperatureBranch(
  'Oxygen',
  'custom:TemperatureCooling#heat',
  100,
  20,
  1000,
);
addAdjustableHeatDriver(independentSupply.heatNodeId, 'consumer');

const warm = addTemperatureBranch(
  'Water',
  'custom:TemperatureHeating#heat',
  20,
  20,
  1000,
);
const variableId = st().createTemperatureVariable(warm.outputNodeId, 'x-supply-safety');
if (!variableId) throw new Error('无法创建冲突测试变量');
st().setExternalPort(warm.heatNodeId, { mode: 'pin', value: 0 });

const cool = addTemperatureBranch(
  'Water',
  'custom:TemperatureCooling#heat',
  30,
  30,
  1000,
);
st().assignTemperatureVariable(cool.outputNodeId, variableId);
st().setExternalPort(cool.heatNodeId, { mode: 'pin', value: 0 });
st().calculateNow();

check('supply feedback 不会绕过独立热账中的 variable-conflict',
  st().conflict != null && thermalConflictReasons().includes('variable-conflict'),
  { conflict: st().conflict, reasons: thermalConflictReasons(), diagnostics: st().diagnostics });
check('冲突变量仍保持未解，不会在供给回馈递归中任取一值',
  materialData(warm.outputNodeId)?.temperature?.valueC == null
    && materialData(cool.outputNodeId)?.temperature?.valueC == null,
  {
    warm: materialData(warm.outputNodeId)?.temperature,
    cool: materialData(cool.outputNodeId)?.temperature,
  });

// ---------------------------------------------------------------------------
// 3) 同一 Heat 同时有已算出的吸热需求和 pending 放热供给时，回馈必须
//    只投影一份净热量，不能先净额抵扣、又额外注入一遍供给。
// ---------------------------------------------------------------------------
reset();
const derivedDemand = addTemperatureBranch(
  'Water',
  'custom:TemperatureHeating#heat',
  20,
  100,
  1000,
);
const pendingSupply = addTemperatureBranch(
  'Oxygen',
  'custom:TemperatureCooling#heat',
  80,
  20,
  1000,
);
st().mergeMaterialNodes(derivedDemand.heatNodeId, pendingSupply.heatNodeId);
st().setExternalPort(derivedDemand.heatNodeId, { mode: 'balance', dir: 'out' });
const residualProducer = addAdjustableHeatDriver(derivedDemand.heatNodeId, 'producer');
const residualConsumer = addAdjustableHeatDriver(derivedDemand.heatNodeId, 'consumer');
st().calculateNow();

const grossDemand = -expectedTemperatureHeat('Water', 1000, 20, 100);
const grossSupply = expectedTemperatureHeat('Oxygen', 1000, 80, 20);
const expectedResidualProducerCount = (grossDemand - grossSupply) / residualProducer.rateKDTUPerS;
check('同一 Heat 的吸热与放热使用净额一次回馈',
  st().conflict == null
    && near(processData(residualProducer.processNodeId)?.count, expectedResidualProducerCount),
  {
    conflict: st().conflict,
    actualProducer: processData(residualProducer.processNodeId)?.count,
    expectedProducer: expectedResidualProducerCount,
    grossDemand,
    grossSupply,
    diagnostics: st().diagnostics,
  });
check('净热量仍为需求时，可调消费者保持为 0',
  !(processData(residualConsumer.processNodeId)?.count! > 0),
  processData(residualConsumer.processNodeId));

if (failures) process.exit(1);
console.log('\nthermalPending Heat 供给回馈安全边界回归全部通过 ✅');
