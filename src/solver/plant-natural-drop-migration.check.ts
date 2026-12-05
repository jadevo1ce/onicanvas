import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 普通照料资源与自然掉落刷新回归：
// node --import tsx src/solver/plant-natural-drop-migration.check.ts
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { naturalDropRatio } from '../data/plantModel';
import { DRIVER_TRANSFORMS, processById } from '../data/processes';
import { SWEETLE_TENDING_ID } from '../data/virtualResources';
import { useStore } from '../store';
import type { MaterialNodeData, PlantConfig, ProcessNodeData } from '../types';

let failures = 0;
const near = (actual: number | undefined, expected: number, tolerance = 1e-9): boolean => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const check = (label: string, condition: boolean, actual?: unknown): void => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `  得到 ${JSON.stringify(actual)}`}`);
  if (!condition) failures++;
};
const st = () => useStore.getState();
const reset = () => useStore.setState({
  nodes: [], edges: [], moduleLabels: {}, balance: [], poolBalance: [], poolPorts: [], conflict: null, undetermined: [],
});
const materialNode = (materialId: string, direction: 'input' | 'output', processNodeId: string) => st().nodes.find((node) => (
  node.data.kind === 'material'
  && (node.data as MaterialNodeData).materialId === materialId
  && st().edges.some((edge) => direction === 'input'
    ? edge.source === node.id && edge.target === processNodeId
    : edge.source === processNodeId && edge.target === node.id)
));
const ratioOf = (plantId: string): number | undefined => st().edges.flatMap((edge) => {
  const driver = (edge.data as { driver?: { naturalDrop?: { plantId?: string }; ratio?: number } } | undefined)?.driver;
  return driver?.naturalDrop?.plantId === plantId ? [driver.ratio] : [];
})[0];

console.log('\n— 照料供给变化不会回写部分覆盖率 —');
reset();
const plantNodeId = st().addProcessNode('p:BasicFabricPlant', { x: 0, y: 0 });
const baseConfig: PlantConfig = { wild: false, output: 'growth', pollination: 'sweetle' };
st().setPlantConfig(plantNodeId, baseConfig);
st().setProcessCount(plantNodeId, 16);

const growthNode = materialNode('BasicFabricPlant', 'output', plantNodeId);
const tendingNode = materialNode(SWEETLE_TENDING_ID, 'input', plantNodeId);
if (tendingNode) st().setExternalPort(tendingNode.id, { mode: 'balance' });
const transform = DRIVER_TRANSFORMS.find((candidate) => candidate.id === 'drop:BasicFabricPlant');
check('植物同时生成生长度输出和普通甜素照料输入', !!growthNode && !!tendingNode, {
  growthNode: growthNode?.id,
  tendingNode: tendingNode?.id,
});
check('普通植物照料端口为1次/周期·株',
  !!tendingNode && near(
    ((st().edges.find((edge) => edge.source === tendingNode.id && edge.target === plantNodeId)?.data as { rate?: number } | undefined)?.rate ?? 0) * 0.6,
    1,
  ));
if (growthNode && transform) st().addDriverEdge(growthNode.id, transform);
const initialRatio = ratioOf('BasicFabricPlant');
check('满授粉配置的自然掉落转换使用完整加成比例',
  near(initialRatio, naturalDropRatio('BasicFabricPlant', baseConfig)),
  initialRatio);

const ranchProcess = [...processById.values()].find((process) => (
  process.kind === 'critter' && process.entityId === 'DivergentBeetle'
));
if (!ranchProcess || !tendingNode) throw new Error('缺少甜素甲虫照料来源测试数据');
const ranchNodeId = st().addProcessNode(ranchProcess.id, { x: -600, y: 0 });
st().setCritterConfig(ranchNodeId, {
  ...DEFAULT_CRITTER_CONFIG,
  foodIds: ['Sulfur'],
  provideTending: true,
});
const ranchTendingNode = materialNode(SWEETLE_TENDING_ID, 'output', ranchNodeId);
if (!ranchTendingNode) throw new Error('甜素甲虫没有生成照料输出');
st().mergeMaterialNodes(tendingNode.id, ranchTendingNode.id);
check('16株照料需求反推2只甜素甲虫',
  (st().nodes.find((node) => node.id === ranchNodeId)?.data as ProcessNodeData | undefined)?.count === 2,
  st().nodes.find((node) => node.id === ranchNodeId)?.data);

st().setProcessCount(ranchNodeId, 1);
const updatedPlant = st().nodes.find((node) => node.id === plantNodeId);
const updatedConfig = updatedPlant?.data.kind === 'process' ? (updatedPlant.data as ProcessNodeData).plant : undefined;
const shortage = st().balance.find((row) => row.nodeId === tendingNode.id);
const updatedRatio = ratioOf('BasicFabricPlant');
check('供给不足时不再派生或回写 pollinationCoverage', updatedConfig?.pollinationCoverage == null, updatedConfig);
check('缺少的8次照料由普通平衡输入补足',
  near((shortage?.net ?? 0) * 0.6, -8),
  shortage);
check('照料来源数量变化不会改变已经选择的完整授粉加成',
  near(updatedRatio, initialRatio ?? Number.NaN),
  { initialRatio, updatedRatio });
check('自然掉落边仍与当前植物完整配置公式一致',
  !!updatedConfig && near(updatedRatio, naturalDropRatio('BasicFabricPlant', updatedConfig)),
  {
    actual: updatedRatio,
    expected: updatedConfig ? naturalDropRatio('BasicFabricPlant', updatedConfig) : undefined,
  });
check('普通资源缺口不制造求解冲突', st().conflict == null, st().conflict);

console.log('\n— 收获方式切换会原子刷新植物端口 —');
reset();
const harvestPlantId = st().addProcessNode('p:PrickleFlower', { x: 0, y: 0 });
st().setPlantConfig(harvestPlantId, {
  wild: false,
  harvestMode: 'manual',
  considerSeeds: true,
  farmingLevel: 30,
  considerShell: true,
});
const manualWater = materialNode('Water', 'input', harvestPlantId);
check('人工收割配置生成植物外壳端口', !!materialNode('PlantFiber', 'output', harvestPlantId));
st().setPlantConfig(harvestPlantId, {
  wild: false,
  harvestMode: 'natural',
  considerSeeds: true,
  farmingLevel: 30,
  considerShell: true,
});
const naturalPlant = st().nodes.find((node) => node.id === harvestPlantId);
const naturalConfig = naturalPlant?.data.kind === 'process'
  ? (naturalPlant.data as ProcessNodeData).plant
  : undefined;
check('切换自然掉落会持久化统一字段并移除人工外壳端口',
  naturalConfig?.harvestMode === 'natural'
    && !materialNode('PlantFiber', 'output', harvestPlantId),
  naturalConfig);
check('自然掉落切换不会改变每株持续水肥输入',
  !!manualWater && !!materialNode('Water', 'input', harvestPlantId));

reset();
const legacyVineId = st().addProcessNode('p:VineMother', { x: 0, y: 0 });
st().setPlantConfig(legacyVineId, { wild: false, vineMode: 'drop', vineBranches: 12 });
const legacyVine = st().nodes.find((node) => node.id === legacyVineId);
const legacyVineConfig = legacyVine?.data.kind === 'process'
  ? (legacyVine.data as ProcessNodeData).plant
  : undefined;
check('旧漫殖藤自然掉落字段会镜像到统一收获方式',
  legacyVineConfig?.harvestMode === 'natural' && legacyVineConfig.vineMode === 'drop',
  legacyVineConfig);

if (failures > 0) {
  console.error(`\n❌ ${failures} 项普通照料/自然掉落回归失败`);
  process.exit(1);
}
console.log('\n🎉 普通照料/自然掉落回归全部通过');
