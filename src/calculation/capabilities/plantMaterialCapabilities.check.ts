// Plant Provider capability → discovery → atomic placement regression.
import { edgeCalculationEvidenceRef } from '../integration/graphEvidence';
import { processes } from '../../data/processes';
import { SPACE_TREE_NECTAR_FEED_ID } from '../../data/specialMaterials';
import { MIMIKA_TENDING_ID } from '../../data/virtualResources';
import { useStore } from '../../store';
import type { PlantConfig, ProcessNodeData } from '../../types';
import {
  catalogProviderConfig,
  processIdentity,
} from '../providers/processConfig';
import { plantCalculationProvider } from '../providers/plant';
import {
  clearMaterialCapabilityIndexForChecks,
  materialPlacementIntents,
  type MaterialCapabilityDirection,
  type MaterialPlacementIntent,
} from './materialCapabilities';

let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};

const capabilityRows = processes
  .filter((process) => process.calculation.providerId === 'plant')
  .flatMap((process) => (
    plantCalculationProvider.capabilities?.(
      processIdentity(process),
      catalogProviderConfig(process),
    ) ?? []
  ).map((capability) => ({ process, capability })));

const rowsFor = (capabilityId: string) => capabilityRows
  .filter((row) => row.capability.capabilityId === capabilityId);

check('农夫之触公开 29 个可放置植物输入（含漫殖藤）',
  rowsFor('farm-station-tending').length === 29,
  rowsFor('farm-station-tending').map((row) => row.process.entityId));
check('咸蔗和管虫不公开农夫之触能力',
  !rowsFor('farm-station-tending').some((row) => (
    row.process.entityId === 'SaltySticksPlant' || row.process.entityId === 'TubeWorm'
  )),
  rowsFor('farm-station-tending').map((row) => row.process.entityId));
check('糖心树木材模式额外公开 1 个农夫之触能力',
  rowsFor('space-tree-wood-farm-station').length === 1
  && rowsFor('space-tree-wood-farm-station')[0]?.process.entityId === 'SpaceTree',
  rowsFor('space-tree-wood-farm-station').map((row) => row.process.entityId));
check('拟蛾授粉公开 31 个单操作植物输入（排除拟芽，含两种食肉植物与漫殖藤）',
  rowsFor('mimika-pollination').length === 31
  && !rowsFor('mimika-pollination').some((row) => row.process.entityId === 'ButterflyPlant'),
  rowsFor('mimika-pollination').map((row) => row.process.entityId));
const harvestRows = rowsFor('harvest-seeds-and-shells');
const ordinaryHarvestSelectors = harvestRows
  .filter((row) => row.process.entityId !== 'FlyTrapPlant')
  .reduce((sum, row) => sum + row.capability.expose.length, 0);
const flyTrapHarvest = harvestRows.find((row) => row.process.entityId === 'FlyTrapPlant');
check('普通收获配置公开审计口径内的 37 个新增种子/外壳端口',
  ordinaryHarvestSelectors === 37,
  harvestRows.map((row) => ({
    entityId: row.process.entityId,
    materials: row.capability.expose.map((port) => port.materialId),
  })));
check('露饵花复合捕食配置再公开 1 个种子端口',
  harvestRows.reduce((sum, row) => sum + row.capability.expose.length, 0) === 38
  && flyTrapHarvest?.capability.expose.length === 1
  && (flyTrapHarvest.capability.config as { plant?: PlantConfig }).plant?.prey === 'Mosquito',
  flyTrapHarvest);
check('种子与植物外壳总计公开 38 个可执行新增产物端口',
  rowsFor('harvest-seeds-and-shells')
    .reduce((sum, row) => sum + row.capability.expose.length, 0) === 38);
check('糖心树直饮与糖心木材各有一个独立能力',
  rowsFor('space-tree-seal-feeding').length === 1
  && rowsFor('space-tree-wood-production').length === 1);
check('变异副产能力包含糖心树木材枝杈，但不再包含拟芽',
  rowsFor('mutation-rotten-heaps').some((row) => row.process.entityId === 'SpaceTree')
    && rowsFor('mutation-bonus-lice').some((row) => row.process.entityId === 'SpaceTree')
    && !rowsFor('mutation-rotten-heaps').some((row) => row.process.entityId === 'ButterflyPlant')
    && !rowsFor('mutation-bonus-lice').some((row) => row.process.entityId === 'ButterflyPlant'));

for (const { process, capability } of capabilityRows) {
  const config = plantCalculationProvider.normalize(capability.config);
  const bundle = plantCalculationProvider.evaluate({
    identity: processIdentity(process),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: capability.activeRecipeIds ?? [process.id],
    ...(capability.graphContext ? { graphContext: capability.graphContext } : {}),
  });
  for (const selector of capability.expose) {
    const matches = bundle.visiblePorts.filter((port) => (
      port.direction === selector.direction
      && port.materialId === selector.materialId
      && (selector.portKey == null || port.portKey === selector.portKey)
    ));
    check(`${process.entityName} · ${capability.label}：selector 唯一命中可执行端口`,
      matches.length === 1,
      { selector, matches: matches.map((port) => port.portKey) });
  }
}

clearMaterialCapabilityIndexForChecks();
const plantIntents = (
  materialId: string,
  direction: MaterialCapabilityDirection,
  capabilityId: string,
) => materialPlacementIntents(materialId, direction)
  .filter((intent) => intent.providerId === 'plant' && intent.capabilityId === capabilityId);

check('微肥物质页能发现全部农夫之触植物',
  plantIntents('FarmStationTools', 'input', 'farm-station-tending').length === 29);
check('微肥物质页额外发现糖心树木材模式农夫之触',
  plantIntents('FarmStationTools', 'input', 'space-tree-wood-farm-station')
    .some((intent) => intent.process.entityId === 'SpaceTree'));
check('拟蛾照料物质页能发现全部单操作授粉植物（含食肉植物）',
  plantIntents(MIMIKA_TENDING_ID, 'input', 'mimika-pollination').length === 31
  && !plantIntents(MIMIKA_TENDING_ID, 'input', 'mimika-pollination')
    .some((intent) => intent.process.entityId === 'ButterflyPlant'));
check('拟蛾物质页能发现露饵花捕食配置',
  plantIntents('Butterfly', 'input', 'carnivore-prey-Butterfly')
    .some((intent) => intent.process.entityId === 'FlyTrapPlant'));
check('糖心树直饮物质页能发现糖心树',
  plantIntents(SPACE_TREE_NECTAR_FEED_ID, 'output', 'space-tree-seal-feeding')
    .some((intent) => intent.process.entityId === 'SpaceTree'));
check('木材物质页能发现糖心树木材模式',
  plantIntents('WoodLog', 'output', 'space-tree-wood-production')
    .some((intent) => intent.process.entityId === 'SpaceTree'));
check('种子物质页能发现对应收割设置',
  plantIntents('PrickleFlowerSeed', 'output', 'harvest-seeds-and-shells')
    .some((intent) => intent.process.entityId === 'PrickleFlower'));
check('露饵花种子物质页能发现带蚋虱猎物的复合收割设置',
  plantIntents('FlyTrapPlantSeed', 'output', 'harvest-seeds-and-shells')
    .some((intent) => (
      intent.process.entityId === 'FlyTrapPlant'
      && (intent.providerConfig as { plant?: PlantConfig }).plant?.prey === 'Mosquito'
    )));
check('植物外壳物质页能发现 11 种对应植物（含漫殖藤）',
  plantIntents('PlantFiber', 'output', 'harvest-seeds-and-shells').length === 11);

const state = () => useStore.getState();

function place(
  materialId: string,
  direction: MaterialCapabilityDirection,
  capabilityId: string,
  entityId: string,
): Readonly<{
  intent: MaterialPlacementIntent;
  processNodeId: string | undefined;
  processData: ProcessNodeData | undefined;
}> {
  state().resetCanvas();
  const materialNodeId = state().addMaterialNode(materialId, { x: 0, y: 0 });
  const intent = plantIntents(materialId, direction, capabilityId)
    .find((candidate) => candidate.process.entityId === entityId);
  if (!intent) throw new Error(`Missing ${entityId}/${capabilityId} placement intent`);
  const processNodeId = state().addMaterialPlacementIntent(materialNodeId, intent);
  const processData = state().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
  const edge = state().edges.find((candidate) => (
    direction === 'output'
      ? candidate.source === processNodeId && candidate.target === materialNodeId
      : candidate.source === materialNodeId && candidate.target === processNodeId
  ));
  check(`${entityId} · ${capabilityId}：原子放置生成真实锚点边`,
    !!processNodeId
    && !!edge
    && !(edge.data as { pending?: boolean } | undefined)?.pending
    && edgeCalculationEvidenceRef(edge)?.portKey === intent.anchor.portKey,
    { processNodeId, edge: edge?.data, evidence: edge && edgeCalculationEvidenceRef(edge) });
  return Object.freeze({ intent, processNodeId, processData });
}

const farm = place('FarmStationTools', 'input', 'farm-station-tending', 'PrickleFlower');
check('农夫之触放置写入农业站见证配置',
  farm.processData?.plant?.farmStation === true
  && farm.processData.plant.farmStationFarmingLevel === 5,
  farm.processData?.plant);

const spaceTreeFarm = place(
  'FarmStationTools',
  'input',
  'space-tree-wood-farm-station',
  'SpaceTree',
);
check('糖心树农夫之触放置原子写入木材模式与照料配置',
  spaceTreeFarm.processData?.plant?.spaceTreeMode === 'wood'
  && spaceTreeFarm.processData.plant.spaceTreeBranches === 5
  && spaceTreeFarm.processData.plant.spaceTreeLux === 300
  && spaceTreeFarm.processData.plant.farmStation === true
  && spaceTreeFarm.processData.plant.farmStationFarmingLevel === 5,
  spaceTreeFarm.processData?.plant);

const pollination = place(MIMIKA_TENDING_ID, 'input', 'mimika-pollination', 'ForestTree');
check('拟蛾照料放置写入完整授粉见证配置',
  pollination.processData?.plant?.pollination === 'mimika'
  && pollination.processData.plant.pollinationCoverage == null,
  pollination.processData?.plant);

const butterflyPrey = place('Butterfly', 'input', 'carnivore-prey-Butterfly', 'FlyTrapPlant');
check('拟蛾输入原子放置露饵花捕食配置',
  butterflyPrey.processData?.plant?.prey === 'Butterfly',
  butterflyPrey.processData?.plant);

for (const [entityId, prey] of [
  ['FlyTrapPlant', 'Mosquito'],
  ['CritterTrapPlant', 'Hatch'],
] as const) {
  const carnivorePollination = place(MIMIKA_TENDING_ID, 'input', 'mimika-pollination', entityId);
  check(`${entityId} 拟蛾照料放置同时写入默认猎物与完整授粉`,
    carnivorePollination.processData?.plant?.prey === prey
    && carnivorePollination.processData.plant.pollination === 'mimika'
    && carnivorePollination.processData.plant.pollinationCoverage == null,
    carnivorePollination.processData?.plant);
}

const harvest = place('PrickleFlowerSeed', 'output', 'harvest-seeds-and-shells', 'PrickleFlower');
check('种子放置同时写入收割等级与外壳设置',
  harvest.processData?.plant?.considerSeeds === true
  && harvest.processData.plant.farmingLevel === 10
  && harvest.processData.plant.considerShell === true,
  harvest.processData?.plant);

const flyTrapHarvestPlacement = place(
  'FlyTrapPlantSeed',
  'output',
  'harvest-seeds-and-shells',
  'FlyTrapPlant',
);
check('露饵花种子放置同时写入蚋虱猎物与收割设置',
  flyTrapHarvestPlacement.processData?.plant?.prey === 'Mosquito'
  && flyTrapHarvestPlacement.processData.plant.considerSeeds === true
  && flyTrapHarvestPlacement.processData.plant.farmingLevel === 10,
  flyTrapHarvestPlacement.processData?.plant);

const seal = place(SPACE_TREE_NECTAR_FEED_ID, 'output', 'space-tree-seal-feeding', 'SpaceTree');
check('糖心树直饮放置写入满枝满光直饮模式',
  seal.processData?.plant?.spaceTreeMode === 'seal'
  && seal.processData.plant.spaceTreeBranches === 5
  && seal.processData.plant.spaceTreeLux === 10000,
  seal.processData?.plant);

const wood = place('WoodLog', 'output', 'space-tree-wood-production', 'SpaceTree');
check('糖心木材放置写入木材模式并关闭农夫之触',
  wood.processData?.plant?.spaceTreeMode === 'wood'
  && wood.processData.plant.farmStation === false,
  wood.processData?.plant);

console.log(failures === 0
  ? '\n植物 Placement Capability：全部通过 ✅'
  : `\n植物 Placement Capability：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
