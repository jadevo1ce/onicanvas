// 复制人气压服磨损与修复需求回归：
// node --import tsx src/solver/duplicantAtmoSuitRepair.check.ts
import { calculateDuplicantBundleForCheck } from '../calculation/providers/duplicant';
import {
  ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE,
  ATMO_SUIT_SUSTAINABILITY_TRAINING_MULTIPLIER,
  atmoSuitWearStats,
} from '../data/atmoSuitWearModel';
import { flowDisplayValue } from '../data/database';
import {
  DRIVER_TRANSFORMS,
  duplicantPorts,
  processById,
} from '../data/processes';
import { ATMO_SUIT_REPAIR_ID } from '../data/virtualResources';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

const st = () => useStore.getState();
const KG_CYCLE_TO_GS = 1000 / 600;
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (left: number | undefined, right: number, epsilon = 1e-9) => (
  left != null && Math.abs(left - right) <= epsilon
);
const materialIdOf = (nodeId: string | undefined): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
const materialNodes = (materialId: string) => st().nodes.filter((node) => (
  node.data.kind === 'material' && node.data.materialId === materialId
));
const processData = (nodeId: string): ProcessNodeData | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? node.data as ProcessNodeData : undefined;
};

check('反编译常量记录默认每完整穿戴周期损失 10% 耐久、持久性训练再乘 75%',
  ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE === 0.1
  && ATMO_SUIT_SUSTAINABILITY_TRAINING_MULTIPLIER === 0.75);

const halfCycle = atmoSuitWearStats({
  atmoSuitWearPercent: 50,
  atmoSuitDurabilitySetting: 'default',
});
check('默认耐久下平均穿戴 50% 对应 5% 耐久/周期和 0.05 次修复/周期',
  near(halfCycle.durabilityLossPerCycle, 0.05)
  && near(halfCycle.repairsPerCycle, 0.05)
  && near(halfCycle.averageCyclesPerRepair, 20),
  halfCycle);

const trained = atmoSuitWearStats({
  atmoSuitWearPercent: 50,
  atmoSuitDurabilitySetting: 'default',
  atmoSuitSustainabilityTraining: true,
});
check('太空服持久性训练使同一穿戴时间的修复需求降低 25%',
  near(trained.repairsPerCycle, 0.0375),
  trained);
check('五档游戏耐久难度倍率逐一进入磨损公式',
  near(atmoSuitWearStats({ atmoSuitWearPercent: 100, atmoSuitDurabilitySetting: 'indestructible' }).repairsPerCycle, 0)
  && near(atmoSuitWearStats({ atmoSuitWearPercent: 100, atmoSuitDurabilitySetting: 'reinforced' }).repairsPerCycle, 0.05)
  && near(atmoSuitWearStats({ atmoSuitWearPercent: 100, atmoSuitDurabilitySetting: 'default' }).repairsPerCycle, 0.1)
  && near(atmoSuitWearStats({ atmoSuitWearPercent: 100, atmoSuitDurabilitySetting: 'flimsy' }).repairsPerCycle, 0.15)
  && near(atmoSuitWearStats({ atmoSuitWearPercent: 100, atmoSuitDurabilitySetting: 'threadbare' }).repairsPerCycle, 0.2));

const duplicantProcess = processById.get('d:standard');
if (!duplicantProcess) throw new Error('Missing standard duplicant process');
const ports = duplicantPorts(duplicantProcess, {
  atmoSuitWearPercent: 50,
  atmoSuitDurabilitySetting: 'default',
});
const repairPort = ports.inputs.find((port) => port.materialId === ATMO_SUIT_REPAIR_ID);
check('复制人把修复气压服作为输入需求而不是输出供给',
  near((repairPort?.rate ?? 0) / KG_CYCLE_TO_GS, 0.05)
  && !ports.outputs.some((port) => port.materialId === ATMO_SUIT_REPAIR_ID),
  { inputs: ports.inputs, outputs: ports.outputs });

const bundle = calculateDuplicantBundleForCheck(duplicantProcess, {
  atmoSuitWearPercent: 50,
  atmoSuitDurabilitySetting: 'default',
});
const explainedPort = bundle.visiblePorts.find((port) => (
  port.direction === 'input' && port.materialId === ATMO_SUIT_REPAIR_ID
));
const document = explainedPort
  ? bundle.evidence.projectFormula(explainedPort.solverCoefficient.evidenceKey)
  : undefined;
check('复制人 Provider 原生公式解释穿戴占比、基础磨损、难度和技能倍率',
  explainedPort?.playerValue.display.kind === 'quantity'
  && near(explainedPort.playerValue.display.value, 0.05)
  && !!document
  && document.facts.some((fact) => fact.label.includes('平均穿戴气压服时间占比'))
  && document.facts.some((fact) => fact.label.includes('基础耐久损失'))
  && document.facts.some((fact) => fact.label.includes('耐久难度倍率'))
  && document.facts.some((fact) => fact.label.includes('持久性训练倍率')),
  document);

st().resetCanvas();
const duplicantId = st().addProcessNode('d:standard', { x: 500, y: 0 });
st().setProcessCount(duplicantId, 8);
st().setDuplicantConfig(duplicantId, {
  atmoSuitWearPercent: 50,
  atmoSuitDurabilitySetting: 'default',
});
const repairInputEdge = st().edges.find((edge) => (
  edge.target === duplicantId && materialIdOf(edge.source) === ATMO_SUIT_REPAIR_ID
));
const repairDemandNodeId = repairInputEdge?.source;
check('画布为 8 名复制人创建普通修复需求输入节点',
  !!repairDemandNodeId
  && near(((repairInputEdge?.data as { rate?: number } | undefined)?.rate ?? 0) / KG_CYCLE_TO_GS, 0.05)
  && processData(duplicantId)?.duplicant?.atmoSuitWearPercent === 50,
  { repairInputEdge, duplicant: processData(duplicantId)?.duplicant });

const fiberNodeId = st().addMaterialNode('BasicFabric', { x: -500, y: 0 });
const repairTransform = DRIVER_TRANSFORMS.find((transform) => transform.id === 'repair:AtmoSuit');
if (repairTransform) st().addDriverEdge(fiberNodeId, repairTransform);
const suppliedRepairNode = materialNodes(ATMO_SUIT_REPAIR_ID)
  .find((node) => node.id !== repairDemandNodeId);
if (repairDemandNodeId && suppliedRepairNode) {
  st().mergeMaterialNodes(repairDemandNodeId, suppliedRepairNode.id);
}
const fiberBalance = st().balance.find((entry) => entry.nodeId === fiberNodeId);
const repairBalance = st().balance.find((entry) => entry.nodeId === repairDemandNodeId);
check('芦苇纤维修复驱动与复制人需求合并后按 8×0.05 反推 0.4kg/周期',
  repairTransform != null
  && materialNodes(ATMO_SUIT_REPAIR_ID).length === 1
  && st().solveTrace.status === 'determined'
  && near(Math.abs(flowDisplayValue('BasicFabric', fiberBalance?.flow ?? 0)), 0.4)
  && near(repairBalance?.net, 0),
  { status: st().solveTrace.status, fiberBalance, repairBalance });

st().setDuplicantConfig(duplicantId, {
  atmoSuitWearPercent: 0,
  atmoSuitDurabilitySetting: 'default',
});
check('关闭气压服需求后复制人输入边被移除且其它独立修复链保留',
  !st().edges.some((edge) => edge.target === duplicantId && materialIdOf(edge.source) === ATMO_SUIT_REPAIR_ID)
  && st().edges.some((edge) => (
    (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === 'repair:AtmoSuit'
  )));

console.log(failures === 0
  ? '\n复制人气压服磨损与修复需求全部通过 ✅'
  : `\n复制人气压服磨损与修复需求 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
