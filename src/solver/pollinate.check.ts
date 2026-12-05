import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 授粉普通虚拟资源链 store 集成回归：
// node --import tsx src/solver/pollinate.check.ts
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { processById } from '../data/processes';
import {
  GRUBGRUB_TENDING_ID,
  MIMIKA_TENDING_ID,
  SWEETLE_TENDING_ID,
} from '../data/virtualResources';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, actual?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `  得到 ${JSON.stringify(actual)}`}`);
};
const countOf = (nodeId: string): number | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? (node.data as ProcessNodeData).count : undefined;
};
const entityOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process'
    ? processById.get((node.data as ProcessNodeData).processId)?.entityId
    : undefined;
};
const visitsPerCycle = (rate: number | undefined): number => (rate ?? 0) * 0.6;
const materialNode = (materialId: string, edgeFilter?: (nodeId: string) => boolean) => st().nodes.find((node) => (
  node.data.kind === 'material'
  && (node.data as MaterialNodeData).materialId === materialId
  && (!edgeFilter || edgeFilter(node.id))
));
const inputMaterialNode = (processNodeId: string, materialId: string) => materialNode(
  materialId,
  (nodeId) => st().edges.some((edge) => edge.source === nodeId && edge.target === processNodeId),
);
const outputMaterialNode = (processNodeId: string, materialId: string) => materialNode(
  materialId,
  (nodeId) => st().edges.some((edge) => edge.source === processNodeId && edge.target === nodeId),
);
const edgeRate = (source: string, target: string): number | undefined => (
  st().edges.find((edge) => edge.source === source && edge.target === target)?.data as { rate?: number } | undefined
)?.rate;
const hasLegacyRelationEdge = () => st().edges.some((edge) => {
  const data = edge.data as Record<string, unknown> | undefined;
  return !!(data?.link || data?.pollLink || data?.biteLink || data?.princeLink
    || data?.dupeFacilityLink || data?.minionFacilityLink);
});
const addTendingCritter = (
  critterId: 'DivergentBeetle' | 'DivergentWorm',
  tendingMaterialId: string,
  consumerMaterialNodeId: string,
): string => {
  const process = [...processById.values()].find((candidate) => (
    candidate.kind === 'critter' && candidate.entityId === critterId
  ));
  if (!process) throw new Error(`缺少 ${critterId} 养殖过程`);
  const nodeId = st().addProcessNode(process.id, { x: -600, y: 0 });
  st().setCritterConfig(nodeId, {
    ...DEFAULT_CRITTER_CONFIG,
    foodIds: ['Sulfur'],
    provideTending: true,
  });
  const providerMaterial = outputMaterialNode(nodeId, tendingMaterialId);
  if (!providerMaterial) throw new Error(`${critterId} 未生成 ${tendingMaterialId} 输出`);
  st().mergeMaterialNodes(consumerMaterialNodeId, providerMaterial.id);
  return nodeId;
};

for (const [key, critterId, tendingMaterialId] of [
  ['sweetle', 'DivergentBeetle', SWEETLE_TENDING_ID],
  ['grubgrub', 'DivergentWorm', GRUBGRUB_TENDING_ID],
] as const) {
  console.log(`\n— ${key} 普通照料资源链 —`);
  st().resetCanvas();
  const plantProcess = [...processById.values()].find((process) => (
    process.kind === 'plant' && process.entityId === 'PrickleFlower'
  ))!;
  const plantId = st().addProcessNode(plantProcess.id, { x: 0, y: 0 });
  st().setPlantConfig(plantId, { wild: false, mutation: null, pollination: key });
  st().setProcessCount(plantId, 16);

  const tendingNode = inputMaterialNode(plantId, tendingMaterialId);
  const demandRate = tendingNode ? edgeRate(tendingNode.id, plantId) : undefined;
  check('植物通过普通虚拟资源节点消耗照料', !!tendingNode, tendingNode);
  check('普通植物每株每周期消耗1次照料', visitsPerCycle(demandRate) === 1, demandRate);
  if (tendingNode) st().setExternalPort(tendingNode.id, { mode: 'balance' });
  const balancedTendingNode = st().nodes.find((node) => node.id === tendingNode?.id);
  check('照料资源可直接使用普通自动平衡边界',
    balancedTendingNode?.data.kind === 'material'
      && (balancedTendingNode.data as MaterialNodeData).externalPort?.mode === 'balance',
    balancedTendingNode?.data);

  const critterNodeId = addTendingCritter(critterId, tendingMaterialId, tendingNode!.id);
  check('养殖节点通过同一资源节点输出照料', entityOf(critterNodeId) === critterId, entityOf(critterNodeId));
  check('每只每周期输出8次照料',
    visitsPerCycle(edgeRate(critterNodeId, tendingNode!.id)) === 8,
    edgeRate(critterNodeId, tendingNode!.id));
  check('16株需求反推2只照料动物', countOf(critterNodeId) === 2, countOf(critterNodeId));

  st().setProcessCount(plantId, 32);
  check('32株需求反推4只照料动物', countOf(critterNodeId) === 4, countOf(critterNodeId));

  st().setProcessCount(critterNodeId, 2);
  const plantConfig = (st().nodes.find((node) => node.id === plantId)?.data as ProcessNodeData | undefined)?.plant;
  const balance = st().balance.find((row) => row.nodeId === tendingNode!.id);
  check('固定2只时缺少的16次由普通平衡输入补足',
    visitsPerCycle(balance?.net) === -16,
    balance);
  check('资源缺口不再回写部分覆盖率', plantConfig?.pollinationCoverage == null, plantConfig);
  check('普通平衡输入不会制造求解冲突', st().conflict == null, st().conflict);
  check('全图不生成任何旧联系边标记', !hasLegacyRelationEdge());
}

console.log('\n— 乔木树按枝消耗拟蛾照料 —');
st().resetCanvas();
const forestProcess = [...processById.values()].find((process) => (
  process.kind === 'plant' && process.entityId === 'ForestTree'
))!;
const forestId = st().addProcessNode(forestProcess.id, { x: 0, y: 0 });
st().setPlantConfig(forestId, {
  wild: false,
  mutation: null,
  forestTreeBranches: 5,
  pollination: 'mimika',
});
st().setProcessCount(forestId, 4);
const mimikaTendingNode = inputMaterialNode(forestId, MIMIKA_TENDING_ID)!;
st().setExternalPort(mimikaTendingNode.id, { mode: 'balance' });
check('乔木树每棵5枝消耗5次拟蛾照料',
  visitsPerCycle(edgeRate(mimikaTendingNode.id, forestId)) === 5,
  edgeRate(mimikaTendingNode.id, forestId));

st().addSourceProcess(mimikaTendingNode.id, 'p:ButterflyPlant');
const mimikaBudId = st().nodes.find((node) => (
  node.data.kind === 'process' && (node.data as ProcessNodeData).processId === 'p:ButterflyPlant'
))?.id;
if (!mimikaBudId) throw new Error('没有创建拟芽来源');
st().setPlantConfig(mimikaBudId, { wild: false, mutation: null });
check('拟芽完整生命周期每株输出10次拟蛾照料',
  visitsPerCycle(edgeRate(mimikaBudId, mimikaTendingNode.id)) === 10,
  edgeRate(mimikaBudId, mimikaTendingNode.id));
check('4棵×5枝共20次需求反推2株拟芽', countOf(mimikaBudId) === 2, countOf(mimikaBudId));

st().setProcessCount(mimikaBudId, 1);
const mimikaBalance = st().balance.find((row) => row.nodeId === mimikaTendingNode.id);
const forestConfig = (st().nodes.find((node) => node.id === forestId)?.data as ProcessNodeData | undefined)?.plant;
const woodNode = outputMaterialNode(forestId, 'WoodLog');
check('固定1株拟芽时其余10次由平衡输入补足',
  visitsPerCycle(mimikaBalance?.net) === -10,
  mimikaBalance);
check('乔木树保持完整拟蛾加成，不产生部分覆盖字段',
  forestConfig?.pollinationCoverage == null
    && Math.abs(visitsPerCycle(woodNode ? edgeRate(forestId, woodNode.id) : undefined) - (5 * 300 / 4.5 * 1.25)) < 1e-6,
  forestConfig);
check('拟蛾链不生成旧联系边标记', !hasLegacyRelationEdge());

console.log('\n— 乔木树按枝消耗虫果果虫照料 —');
st().resetCanvas();
const ranchForestId = st().addProcessNode(forestProcess.id, { x: 0, y: 0 });
st().setPlantConfig(ranchForestId, {
  wild: false,
  mutation: null,
  forestTreeBranches: 5,
  pollination: 'grubgrub',
});
st().setProcessCount(ranchForestId, 4);
const grubTendingNode = inputMaterialNode(ranchForestId, GRUBGRUB_TENDING_ID)!;
st().setExternalPort(grubTendingNode.id, { mode: 'balance' });
const grubNodeId = addTendingCritter('DivergentWorm', GRUBGRUB_TENDING_ID, grubTendingNode.id);
const grubBalance = st().balance.find((row) => row.nodeId === grubTendingNode.id);
check('4棵×5枝共20次需求，8次/只的动物整数求解为3只', countOf(grubNodeId) === 3, countOf(grubNodeId));
check('3只输出24次，普通平衡口吸收剩余4次',
  Math.abs(visitsPerCycle(grubBalance?.net) - 4) < 1e-6,
  grubBalance);
check('虫果果虫链不生成旧联系边标记', !hasLegacyRelationEdge());

console.log(`\n${failures === 0 ? '🎉 授粉普通资源链全部通过' : `❌ ${failures} 处失败`}`);
process.exit(failures === 0 ? 0 : 1);
