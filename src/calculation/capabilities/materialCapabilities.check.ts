// Provider capability → material discovery → atomic placement regression.
import { edgeCalculationEvidenceRef } from '../integration/graphEvidence';
import { useStore } from '../../store';
import type { PlantConfig, ProcessNodeData } from '../../types';
import { critters, foods } from '../../data/database';
import { isRanchable } from '../../data/critterModel';
import { processes } from '../../data/processes';
import { SPACE_RACER_TURBO, U60_RECREATION, U60_RECREATION_KINDS } from '../../data/u60Recreation';
import { facilityUseMaterialId } from '../../data/virtualResources';
import { critterCalculationProvider } from '../providers/critter';
import { catalogProviderConfig, processIdentity } from '../providers/processConfig';
import {
  clearMaterialCapabilityIndexForChecks,
  materialCapabilityPortMatchesItemMaterial,
  materialPlacementIntents,
  type MaterialPlacementIntent,
} from './materialCapabilities';

let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};

clearMaterialCapabilityIndexForChecks();
const rotten = materialPlacementIntents('RotPile', 'output');
const rottenEntities = new Set(rotten.map((intent) => intent.process.entityId));
check('旺盛变异的腐烂物来源由 capability 索引发现', rotten.length === 29 && rottenEntities.size === 29, {
  intents: rotten.length,
  entities: rottenEntities.size,
});

const plantConfig = (entityId: string): Readonly<PlantConfig> | undefined => (
  (rotten.find((intent) => intent.process.entityId === entityId)?.providerConfig as { plant?: PlantConfig } | undefined)?.plant
);
check('露饵花旺盛见证配置同时选择猎物', plantConfig('FlyTrapPlant')?.prey === 'Mosquito', plantConfig('FlyTrapPlant'));
check('土星动物捕草没有 MutantPlant，不进入旺盛变异腐烂物来源', !rottenEntities.has('CritterTrapPlant'));
check('汗甜玉米旺盛见证配置同时启用授粉', plantConfig('GardenFoodPlant')?.pollination === 'mimika', plantConfig('GardenFoodPlant'));
check('不允许变异的特殊植物不进入腐烂物来源', ![
  'ForestTree',
  'SeaTree',
  'ButterflyPlant',
  'ColdBreather',
  'OxyFern',
].some((entityId) => rottenEntities.has(entityId)));
check('糖心树保留 MutantPlant，进入旺盛变异腐烂物来源', rottenEntities.has('SpaceTree'));

const edibleFoods = (foods as { id: string; calories?: number }[])
  .filter((food) => typeof food.calories === 'number' && food.calories > 0);
const duplicantFoodIntentOf = (foodId: string) => materialPlacementIntents(foodId, 'input')
  .find((intent) => intent.providerId === 'duplicant' && intent.capabilityId === `food:${foodId}`);
check('全部真实食物的去处都包含复制人食物',
  edibleFoods.every((food) => duplicantFoodIntentOf(food.id)?.label === '复制人食物'),
  edibleFoods.filter((food) => !duplicantFoodIntentOf(food.id)).map((food) => food.id));

const state = () => useStore.getState();
// Opening the use-event material panel compiles both sides, then places them
// with real evidence-bearing edges. Space Racer permits bionic riders as well.
for (const kind of U60_RECREATION_KINDS) {
  const facility = U60_RECREATION[kind];
  const materialId = facilityUseMaterialId(facility.processId)!;
  const sources = materialPlacementIntents(materialId, 'output');
  const source = sources.find((intent) => intent.process.id === 'd:standard');
  const sink = materialPlacementIntents(materialId, 'input').find((intent) => intent.process.id === facility.processId);
  state().resetCanvas();
  const material = state().addMaterialNode(materialId, { x: 0, y: 0 });
  const duplicant = source && state().addMaterialPlacementIntent(material, source);
  const building = sink && state().addMaterialPlacementIntent(material, sink);
  const data = state().nodes.find((node) => node.id === duplicant)?.data as ProcessNodeData | undefined;
  const sourceEdge = state().edges.find((edge) => edge.source === duplicant && edge.target === material);
  const sinkEdge = state().edges.find((edge) => edge.source === material && edge.target === building);
  check(`U60 ${kind} discovers and places the eligible duplicants and matching facility`,
    sources.length === (kind === 'spaceRacer' ? 2 : 1) && source?.capabilityId === `facility:${facility.processId}`
    && JSON.stringify(data?.duplicant?.services?.u60Recreation) === JSON.stringify({ [kind]: true })
    && !!sourceEdge && edgeCalculationEvidenceRef(sourceEdge)?.portKey === source?.anchor.portKey
    && !!sinkEdge && edgeCalculationEvidenceRef(sinkEdge)?.portKey === sink?.anchor.portKey);
}
const turboSources = materialPlacementIntents(SPACE_RACER_TURBO.materialId, 'output');
const turboSinks = materialPlacementIntents(SPACE_RACER_TURBO.materialId, 'input');
check('涡轮事件只发现两种复制人与涡轮太空过山车',
  turboSources.map((intent) => intent.process.id).sort().join(',') === 'd:bionic,d:standard'
  && turboSinks.length === 1 && turboSinks[0]?.capabilityId === 'facility-use-input:turbo');
for (const rider of turboSources) {
  state().resetCanvas();
  const material = state().addMaterialNode(SPACE_RACER_TURBO.materialId, { x: 0, y: 0 });
  const duplicant = state().addMaterialPlacementIntent(material, rider);
  const building = turboSinks[0] && state().addMaterialPlacementIntent(material, turboSinks[0]);
  const data = state().nodes.find((node) => node.id === building)?.data as ProcessNodeData | undefined;
  const sourceEdge = state().edges.find((edge) => edge.source === duplicant && edge.target === material);
  check(`涡轮事件原子放置 ${rider.process.id} 与涡轮设施`,
    !!sourceEdge && edgeCalculationEvidenceRef(sourceEdge)?.portKey === rider.anchor.portKey
    && data?.duplicantFacility?.spaceRacerTurbo === true
    && state().edges.some((edge) => edge.source === material && edge.target === building));
}

state().resetCanvas();
const quicheNodeId = state().addMaterialNode('Quiche', { x: 0, y: 0 });
const quicheDuplicantIntent = duplicantFoodIntentOf('Quiche');
const quicheDuplicantId = quicheDuplicantIntent
  ? state().addMaterialPlacementIntent(quicheNodeId, quicheDuplicantIntent)
  : undefined;
const quicheDuplicantData = state().nodes.find((node) => node.id === quicheDuplicantId)?.data as ProcessNodeData | undefined;
const quicheDuplicantEdge = state().edges.find((edge) => (
  edge.source === quicheNodeId && edge.target === quicheDuplicantId
));
check('复制人食物 intent 原子创建真实食物直连且不生成 Food 代理节点',
  !!quicheDuplicantIntent
  && quicheDuplicantData?.processId === 'd:standard'
  && JSON.stringify(quicheDuplicantData.foodIds) === JSON.stringify(['Quiche'])
  && !!quicheDuplicantEdge
  && !(quicheDuplicantEdge.data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(quicheDuplicantEdge)?.portKey === quicheDuplicantIntent.anchor.portKey
  && !state().nodes.some((node) => node.data.kind === 'material'
    && (node.data as { materialId?: string }).materialId === 'Food'),
  { intent: quicheDuplicantIntent, data: quicheDuplicantData });

const eggInputs = materialPlacementIntents('DreckoEgg', 'input');
const eggOutputs = materialPlacementIntents('DreckoEgg', 'output');
check('毛鳞壁虎蛋可以选择郁闷养殖作为去处',
  eggInputs.length > 0 && eggInputs.every((intent) => intent.capabilityId === 'glum-ranch-egg-input'));
check('毛鳞壁虎蛋可以选择正常养殖作为来源',
  eggOutputs.some((intent) => intent.capabilityId === 'normal-ranch-egg-output'));
check('正常/郁闷养殖蛋 capability 使用净蛋 portKey',
  eggInputs.every((intent) => intent.anchor.portKey.includes('self-net'))
  && eggOutputs
    .filter((intent) => intent.capabilityId === 'normal-ranch-egg-output')
    .every((intent) => intent.anchor.portKey.includes('self-net')));
check('贵族飞鱼蛋由无贵族邻近的正常飞鱼养殖产出',
  materialPlacementIntents('PuftAlphaEgg', 'output')
    .some((intent) => intent.capabilityId === 'normal-ranch-puft-alpha-egg-output'));
const ranchableEggIds = [...new Set(
  critters
    .filter((critter) => critter.eggId && isRanchable(critter.id))
    .map((critter) => critter.eggId!),
)];
check('全部 52 种可养殖蛋都有真实正常养殖来源',
  ranchableEggIds.every((eggId) => materialPlacementIntents(eggId, 'output')
    .some((intent) => intent.capabilityId.startsWith('normal-ranch-'))),
  ranchableEggIds.filter((eggId) => !materialPlacementIntents(eggId, 'output')
    .some((intent) => intent.capabilityId.startsWith('normal-ranch-'))));
check('郁闷帕库鱼正好自持一枚换代蛋，不伪造外部蛋输入',
  materialPlacementIntents('PacuEgg', 'input').length === 0);

const critterCapabilityDeclarations = processes
  .filter((process) => process.calculation.providerId === 'critter')
  .flatMap((process) => (critterCalculationProvider.capabilities?.(
    processIdentity(process),
    catalogProviderConfig(process),
  ) ?? []).flatMap((capability) => capability.expose.map((selector) => ({
    process,
    capability,
    selector,
  }))));
const uniqueCritterCapabilityPorts = (capabilityId: string): Set<string> => new Set(
  critterCapabilityDeclarations
    .filter(({ capability }) => capability.capabilityId === capabilityId)
    .map(({ process, selector }) => `${process.entityId}:${selector.direction}:${selector.materialId}`),
);
const liveHarvestPorts = uniqueCritterCapabilityPorts('live-harvest');
check('U60 树鼠鱼新增唯一活体取出端口',
  liveHarvestPorts.has('SquirrelAquatic:output:LiveSquirrelAquatic')
  && [...liveHarvestPorts].filter((key) => key.startsWith('SquirrelAquatic:')).length === 1,
  [...liveHarvestPorts].filter((key) => key.startsWith('SquirrelAquatic:')));
check('活体取出保留 45 个旧物种端口并新增树鼠鱼',
  liveHarvestPorts.size === 46
  && [...liveHarvestPorts].filter((key) => !key.startsWith('SquirrelAquatic:')).length === 45,
  liveHarvestPorts.size);
check('考虑变种补齐 60 个去重变种端口',
  uniqueCritterCapabilityPorts('consider-morphs').size === 60,
  uniqueCritterCapabilityPorts('consider-morphs').size);
check('大嘴鱼净化补齐污水输入与清水输出',
  uniqueCritterCapabilityPorts('pacu-cleaner-purification').size === 2,
  [...uniqueCritterCapabilityPorts('pacu-cleaner-purification')]);
check('辐射蜂巢补齐幼虫与成蜂两个活体输出',
  uniqueCritterCapabilityPorts('bee-hive-live-baby').size
    + uniqueCritterCapabilityPorts('bee-hive-live-adult').size === 2);
check('飞鱼贵族邻接没有被伪装成单节点 capability',
  critterCapabilityDeclarations.every(({ capability }) => !capability.capabilityId.includes('prince')));
check('蛋物质能力不再使用外部蛋循环',
  critterCapabilityDeclarations.every(({ capability }) => !capability.capabilityId.startsWith('external-egg-')));

let everyCritterSelectorCompiled = true;
let missingCritterSelector: unknown;
for (const declaration of critterCapabilityDeclarations) {
  const intents = materialPlacementIntents(
    declaration.selector.materialId,
    declaration.selector.direction,
  );
  const compiled = intents.some((intent) => (
    intent.process.id === declaration.process.id
    && intent.capabilityId === declaration.capability.capabilityId
    && intent.anchor.materialId === declaration.selector.materialId
    && intent.anchor.direction === declaration.selector.direction
  ));
  if (compiled) continue;
  everyCritterSelectorCompiled = false;
  missingCritterSelector = {
    processId: declaration.process.id,
    capabilityId: declaration.capability.capabilityId,
    selector: declaration.selector,
  };
  break;
}
check('全部小动物 capability selector 均唯一命中并成功编译',
  everyCritterSelectorCompiled,
  missingCritterSelector);

state().resetCanvas();
const eggNodeId = state().addMaterialNode('DreckoEgg', { x: 0, y: 0 });
const eggIntent = eggInputs[0];
const ranchNodeId = state().addMaterialPlacementIntent(eggNodeId, eggIntent);
const ranchData = state().nodes.find((node) => node.id === ranchNodeId)?.data as ProcessNodeData | undefined;
const replacementEdge = state().edges.find((edge) => edge.source === eggNodeId && edge.target === ranchNodeId);
check('蛋去处 intent 原子写入驯化、不喂食、不梳理的郁闷养殖配置',
  ranchData?.critter?.tame === true
  && ranchData.critter.fed === false
  && ranchData.critter.happiness === -1
  && ranchData.critter.happyMods?.groomed === false
  && ranchData.critter.eggSelfLoop === true,
  ranchData);
check('郁闷养殖 intent 复用锚点且清除 pending',
  !!replacementEdge && !(replacementEdge.data as { pending?: boolean } | undefined)?.pending);
check('郁闷养殖蛋边绑定同一条 Provider 证据',
  edgeCalculationEvidenceRef(replacementEdge!)?.portKey === eggIntent.anchor.portKey,
  edgeCalculationEvidenceRef(replacementEdge!));

state().resetCanvas();
const surplusEggNodeId = state().addMaterialNode('DreckoEgg', { x: 0, y: 0 });
const normalRanchIntent = eggOutputs
  .find((intent) => intent.process.entityId === 'Drecko'
    && intent.capabilityId === 'normal-ranch-egg-output')!;
const normalRanchNodeId = state().addMaterialPlacementIntent(surplusEggNodeId, normalRanchIntent);
const normalRanchData = state().nodes.find((node) => node.id === normalRanchNodeId)?.data as ProcessNodeData | undefined;
const surplusEggEdge = state().edges.find((edge) => (
  edge.source === normalRanchNodeId && edge.target === surplusEggNodeId
));
check('蛋来源 intent 原子写入驯化、喂食、梳理的正常养殖配置',
  normalRanchData?.critter?.tame === true
  && normalRanchData.critter.fed === true
  && normalRanchData.critter.happiness === 4
  && normalRanchData.critter.happyMods?.groomed === true
  && normalRanchData.critter.eggSelfLoop === true,
  normalRanchData);
check('正常养殖蛋边绑定同一条 Provider 证据',
  edgeCalculationEvidenceRef(surplusEggEdge!)?.portKey === normalRanchIntent.anchor.portKey,
  edgeCalculationEvidenceRef(surplusEggEdge!));

state().resetCanvas();
const liveNodeId = state().addMaterialNode('LiveHatch', { x: 0, y: 0 });
const liveIntent = materialPlacementIntents('LiveHatch', 'output')
  .find((intent) => intent.process.entityId === 'Hatch')!;
const liveRanchNodeId = state().addMaterialPlacementIntent(liveNodeId, liveIntent);
const liveRanchData = state().nodes.find((node) => node.id === liveRanchNodeId)?.data as ProcessNodeData | undefined;
const liveEdge = state().edges.find((edge) => edge.source === liveRanchNodeId && edge.target === liveNodeId);
check('活体取出 intent 原子写入死亡产物配置',
  liveRanchData?.critter?.deathProduct === 'live',
  liveRanchData);
check('活体取出锚点直接生成真实证据边',
  !!liveEdge
  && !(liveEdge.data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(liveEdge)?.portKey === liveIntent.anchor.portKey);

state().resetCanvas();
const morphNodeId = state().addMaterialNode('HatchHardEgg', { x: 0, y: 0 });
const morphIntent = materialPlacementIntents('HatchHardEgg', 'output')
  .find((intent) => intent.process.entityId === 'Hatch' && intent.capabilityId === 'consider-morphs')!;
const morphRanchNodeId = state().addMaterialPlacementIntent(morphNodeId, morphIntent);
const morphRanchData = state().nodes.find((node) => node.id === morphRanchNodeId)?.data as ProcessNodeData | undefined;
const morphEdge = state().edges.find((edge) => edge.source === morphRanchNodeId && edge.target === morphNodeId);
check('变种蛋 intent 原子写入驯化与考虑变种配置',
  morphRanchData?.critter?.considerMorphs === true && morphRanchData.critter.tame === true,
  morphRanchData);
check('变种蛋锚点直接生成 morph 证据边',
  !!morphEdge
  && !(morphEdge.data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(morphEdge)?.portKey === morphIntent.anchor.portKey);

state().resetCanvas();
const dirtyWaterNodeId = state().addMaterialNode('DirtyWater', { x: 0, y: 0 });
const purificationIntent = materialPlacementIntents('DirtyWater', 'input')
  .find((intent) => intent.process.entityId === 'PacuCleaner')!;
const cleanerNodeId = state().addMaterialPlacementIntent(dirtyWaterNodeId, purificationIntent);
const cleanerData = state().nodes.find((node) => node.id === cleanerNodeId)?.data as ProcessNodeData | undefined;
const dirtyWaterEdge = state().edges.find((edge) => edge.source === dirtyWaterNodeId && edge.target === cleanerNodeId);
check('大嘴鱼净化 intent 原子启用净化配置',
  cleanerData?.critter?.pacuCleanerPurificationEnabled === true,
  cleanerData);
check('污水锚点直接生成净化输入证据边',
  !!dirtyWaterEdge
  && !(dirtyWaterEdge.data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(dirtyWaterEdge)?.portKey === purificationIntent.anchor.portKey);

state().resetCanvas();
const beeNodeId = state().addMaterialNode('LiveBee', { x: 0, y: 0 });
const beeIntent = materialPlacementIntents('LiveBee', 'output')[0];
const hiveNodeId = state().addMaterialPlacementIntent(beeNodeId, beeIntent);
const hiveData = state().nodes.find((node) => node.id === hiveNodeId)?.data as ProcessNodeData | undefined;
const beeEdge = state().edges.find((edge) => edge.source === hiveNodeId && edge.target === beeNodeId);
check('蜂巢成蜂 intent 原子写入活体成蜂模式',
  hiveData?.critter?.beeHiveMode === 'live' && hiveData.critter.beeHiveOutput === 'adult',
  hiveData);
check('蜂巢活体锚点直接生成真实证据边',
  !!beeEdge
  && !(beeEdge.data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(beeEdge)?.portKey === beeIntent.anchor.portKey);

state().resetCanvas();
const rotNodeId = state().addMaterialNode('RotPile', { x: 0, y: 0 });
const rotIntent = rotten.find((intent) => intent.process.entityId === 'PrickleFlower')!;
const plantNodeId = state().addMaterialPlacementIntent(rotNodeId, rotIntent);
const placedPlant = state().nodes.find((node) => node.id === plantNodeId)?.data as ProcessNodeData | undefined;
const rotEdge = state().edges.find((edge) => edge.source === plantNodeId && edge.target === rotNodeId);
check('腐烂物 intent 原子写入旺盛变异', placedPlant?.plant?.mutation === 'rottenHeaps', placedPlant);
check('腐烂物 intent 复用锚点且绑定 capability portKey',
  !!rotEdge
  && !(rotEdge.data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(rotEdge)?.portKey === rotIntent.anchor.portKey);

state().resetCanvas();
const mealLiceIntent = materialPlacementIntents('BasicPlantFood', 'output')
  .find((intent) => (
    intent.process.entityId === 'BasicSingleHarvestPlant'
    && intent.capabilityId === 'mutation-bonus-lice'
  ));
const mealLiceOutputs = mealLiceIntent?.outputs
  .filter((port) => port.materialId === 'BasicPlantFood' && port.direction === 'output') ?? [];
check('米虱木多虱变异把同材质主产物与变异副产物聚合为唯一端口',
  !!mealLiceIntent
  && mealLiceOutputs.length === 1
  && mealLiceIntent.anchor.portKey === mealLiceOutputs[0].portKey
  && Math.abs((mealLiceOutputs[0].rate ?? 0) - (10 / 9)) < 1e-9,
  { anchor: mealLiceIntent?.anchor, outputs: mealLiceOutputs });
const mealLiceMaterialNodeId = state().addMaterialNode('BasicPlantFood', { x: 0, y: 0 });
const mealLicePlantNodeId = mealLiceIntent
  ? state().addMaterialPlacementIntent(mealLiceMaterialNodeId, mealLiceIntent)
  : undefined;
const mealLiceEdges = state().edges.filter((edge) => (
  edge.source === mealLicePlantNodeId && edge.target === mealLiceMaterialNodeId
));
check('米虱木多虱变异聚合端口可原子落图且绑定同一条公式证据',
  !!mealLicePlantNodeId
  && mealLiceEdges.length === 1
  && !(mealLiceEdges[0].data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(mealLiceEdges[0])?.portKey === mealLiceIntent?.anchor.portKey,
  {
    processNodeId: mealLicePlantNodeId,
    edges: mealLiceEdges.map((edge) => ({
      pending: (edge.data as { pending?: boolean } | undefined)?.pending,
      evidence: edgeCalculationEvidenceRef(edge),
    })),
  });

const microchipIntent = materialPlacementIntents('PowerStationTools', 'output')
  .find((intent) => (
    intent.providerId === 'bionic'
    && intent.capabilityId === 'microchip-production'
  ));
check('仿生人自产芯片 capability 锚点保留 Creature 主要材料身份',
  microchipIntent?.anchor.itemMaterial?.primaryElementId === 'Creature'
  && microchipIntent.anchor.itemMaterial.source === 'prefab',
  microchipIntent?.anchor);
check('capability 主要材料兼容检查拒绝 Aluminum 锁定并接受 Creature',
  !!microchipIntent
  && !materialCapabilityPortMatchesItemMaterial(microchipIntent.anchor, {
    primaryElementId: 'Aluminum',
    source: 'manual',
  })
  && materialCapabilityPortMatchesItemMaterial(microchipIntent.anchor, {
    primaryElementId: 'Creature',
    source: 'manual',
  }),
  microchipIntent?.anchor);
state().resetCanvas();
const aluminumToolsNodeId = state().addMaterialNode('PowerStationTools', { x: 0, y: 0 });
state().setItemMaterial(aluminumToolsNodeId, 'Aluminum');
const aluminumBefore = {
  nodes: JSON.stringify(state().nodes),
  edges: JSON.stringify(state().edges),
};
const rejectedMicrochip = microchipIntent
  ? state().addMaterialPlacementIntent(aluminumToolsNodeId, microchipIntent)
  : undefined;
check('Store 二次预检拒绝把 Creature 芯片来源放到 Aluminum 锁定节点',
  rejectedMicrochip == null
  && JSON.stringify(state().nodes) === aluminumBefore.nodes
  && JSON.stringify(state().edges) === aluminumBefore.edges,
  {
    result: rejectedMicrochip,
    notice: state().notice,
  });

state().resetCanvas();
const rollbackAnchor = state().addMaterialNode('RotPile', { x: 0, y: 0 });
const beforeNodes = state().nodes.length;
const beforeEdges = state().edges.length;
const staleIntent: MaterialPlacementIntent = Object.freeze({
  ...rotIntent,
  intentId: `${rotIntent.intentId}:stale`,
  anchor: Object.freeze({ ...rotIntent.anchor, portKey: 'plant/output/RotPile/material/stale' }),
});
const rejected = state().addMaterialPlacementIntent(rollbackAnchor, staleIntent);
check('端口证据不一致时整次放置回滚',
  rejected == null && state().nodes.length === beforeNodes && state().edges.length === beforeEdges,
  { nodes: state().nodes.length, edges: state().edges.length, notice: state().notice });

state().resetCanvas();
const stableRotAnchor = state().addMaterialNode('RotPile', { x: 0, y: 0 });
const stablePlantNodeId = state().addMaterialPlacementIntent(stableRotAnchor, rotIntent);
const stableEdge = state().edges.find((edge) => (
  edge.source === stablePlantNodeId && edge.target === stableRotAnchor
));
const malformedAnchor = state().addMaterialNode('RotPile', { x: 500, y: 0 });
if (stableEdge) state().inspectEdge({ edgeId: stableEdge.id });
useStore.setState({ historyPast: [], historyFuture: [] });
const malformedBefore = {
  nodes: JSON.stringify(state().nodes),
  edges: JSON.stringify(state().edges),
  moduleLabels: JSON.stringify(state().moduleLabels),
  historyPast: JSON.stringify(state().historyPast),
  historyFuture: JSON.stringify(state().historyFuture),
  inspectedEdge: JSON.stringify(state().inspectedEdge),
};
const malformedIntent: MaterialPlacementIntent = Object.freeze({
  ...rotIntent,
  intentId: `${rotIntent.intentId}:malformed-irrigation`,
  providerConfig: Object.freeze({
    plant: Object.freeze({
      irrigationEls: 42,
    }),
  }),
});
let malformedResult: string | undefined;
let malformedThrew: unknown;
try {
  malformedResult = state().addMaterialPlacementIntent(malformedAnchor, malformedIntent);
} catch (error) {
  malformedThrew = error;
}
const malformedAfter = {
  nodes: JSON.stringify(state().nodes),
  edges: JSON.stringify(state().edges),
  moduleLabels: JSON.stringify(state().moduleLabels),
  historyPast: JSON.stringify(state().historyPast),
  historyFuture: JSON.stringify(state().historyFuture),
  inspectedEdge: JSON.stringify(state().inspectedEdge),
};
check('畸形植物 providerConfig 不抛异常且整次放置零副作用',
  malformedThrew == null
  && malformedResult == null
  && JSON.stringify(malformedAfter) === JSON.stringify(malformedBefore)
  && state().edges.every((edge) => !(edge.data as { pending?: boolean } | undefined)?.pending),
  {
    error: malformedThrew instanceof Error ? malformedThrew.message : malformedThrew,
    result: malformedResult,
    before: malformedBefore,
    after: malformedAfter,
    notice: state().notice,
  });

console.log(failures === 0
  ? '\n物质 Placement Capability：全部通过 ✅'
  : `\n物质 Placement Capability：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
