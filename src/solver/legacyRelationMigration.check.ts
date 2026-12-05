// 旧联系边迁移回归：node --import tsx src/solver/legacyRelationMigration.check.ts
// 覆盖 v7 以前的联系边导入，并保证迁移结果完全落到普通资源端口或节点配置。
import { useStore } from '../store';
import {
  DEFAULT_BIONIC_CONFIG,
  DEFAULT_DUPLICANT_CONFIG,
  processById,
} from '../data/processes';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import {
  MIMIKA_TENDING_ID,
  MOSQUITO_BITE_ID,
  SWEETLE_TENDING_ID,
  facilityUseMaterialId,
} from '../data/virtualResources';

const st = () => useStore.getState();
let failures = 0;
function check(name: string, condition: boolean, detail?: unknown) {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
}

const processIdFor = (entityId: string): string => {
  const process = [...processById.values()].find((candidate) => (
    (candidate.kind === 'critter' || candidate.kind === 'plant')
    && candidate.entityId === entityId
  ));
  if (!process) throw new Error(`缺少测试过程：${entityId}`);
  return process.id;
};

const processData = (nodeId: string) => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? node.data : undefined;
};

const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material'
    ? (node.data as { materialId: string }).materialId
    : undefined;
};

const SPECIAL_FLAGS = [
  'pollLink',
  'biteLink',
  'princeLink',
  'dupeFacilityLink',
  'minionFacilityLink',
  'link',
] as const;

const isPlainEdge = (edge: (typeof st extends () => infer S ? S : never)['edges'][number]): boolean => {
  const data = (edge.data ?? {}) as Record<string, unknown>;
  return SPECIAL_FLAGS.every((flag) => !Object.prototype.hasOwnProperty.call(data, flag))
    && data.pending !== true;
};

const bridge = (materialId: string, sourceId: string, targetId: string) => {
  const materialNodes = st().nodes.filter((node) => (
    node.data.kind === 'material'
    && (node.data as { materialId: string }).materialId === materialId
  ));
  return materialNodes.find((materialNode) => (
    st().edges.some((edge) => (
      edge.source === sourceId
      && edge.target === materialNode.id
      && isPlainEdge(edge)
    ))
    && st().edges.some((edge) => (
      edge.source === materialNode.id
      && edge.target === targetId
      && isPlainEdge(edge)
    ))
  ));
};

// 先用当前 store 生成结构合法、配置完整的节点，再把五类新资源端口还原成旧联系边，
// 从而让测试专注于真实 importCanvas 迁移入口而非手写不完整节点。
st().resetCanvas();

const sweetleId = st().addProcessNode(processIdFor('DivergentBeetle'), { x: 0, y: 0 });
st().setCritterConfig(sweetleId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 4,
  foodIds: ['Sulfur'],
});
const sweetleTreeId = st().addProcessNode(processIdFor('ForestTree'), { x: 500, y: 0 });
st().setPlantConfig(sweetleTreeId, { ...DEFAULT_PLANT_CONFIG });

const mosquitoId = st().addProcessNode(processIdFor('Mosquito'), { x: 0, y: 500 });
st().setCritterConfig(mosquitoId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: false,
  fed: false,
  happiness: 0,
});
const hatchId = st().addProcessNode(processIdFor('Hatch'), { x: 500, y: 500 });
st().setCritterConfig(hatchId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 4,
  foodIds: ['Dirt'],
});

const densePuftId = st().addProcessNode(processIdFor('PuftOxylite'), { x: 500, y: 1000 });
st().setCritterConfig(densePuftId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 4,
  foodIds: ['Oxygen'],
  princeNearby: false,
});
const princePuftId = st().addProcessNode(processIdFor('PuftAlpha'), { x: 0, y: 1000 });
st().setCritterConfig(princePuftId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 4,
});

const juicerId = st().addProcessNode('b:Juicer#0', { x: 0, y: 1500 });
st().setDuplicantFacilityConfig(juicerId, {});
const duplicantId = st().addProcessNode('d:standard', { x: 500, y: 1500 });
st().setDuplicantConfig(duplicantId, {
  ...DEFAULT_DUPLICANT_CONFIG,
  wasteMode: 'outhouse',
  services: {
    ...DEFAULT_DUPLICANT_CONFIG.services,
    drinkMode: 'juicer',
  },
});
const outhouseId = st().addProcessNode('b:Outhouse#0', { x: 0, y: 1750 });
st().setDuplicantFacilityConfig(outhouseId, {});

const washSinkId = st().addProcessNode('b:WashSink#0', { x: 0, y: 2000 });
st().setDuplicantFacilityConfig(washSinkId, {});
const bionicId = st().addProcessNode('d:bionic', { x: 500, y: 2000 });
st().setBionicConfig(bionicId, {
  ...DEFAULT_BIONIC_CONFIG,
  services: {
    ...DEFAULT_BIONIC_CONFIG.services,
    washMode: 'sink',
  },
});

const mimikaBudId = st().addProcessNode(processIdFor('ButterflyPlant'), { x: 0, y: 2500 });
st().setPlantConfig(mimikaBudId, {
  ...DEFAULT_PLANT_CONFIG,
  mimikaOutput: 'live',
  provideTending: false,
});
const mimikaTreeId = st().addProcessNode(processIdFor('ForestTree'), { x: 500, y: 2500 });
st().setPlantConfig(mimikaTreeId, { ...DEFAULT_PLANT_CONFIG });
const staleSelfPollinatedBudId = st().addProcessNode(processIdFor('ButterflyPlant'), { x: 1000, y: 2500 });
st().setPlantConfig(staleSelfPollinatedBudId, { ...DEFAULT_PLANT_CONFIG });

type SavedNode = {
  id: string;
  data: Record<string, unknown>;
};
type SavedEdge = {
  id: string;
  source: string;
  target: string;
  type?: string;
  animated?: boolean;
  data?: Record<string, unknown>;
};
type SavedDocument = {
  nodes: SavedNode[];
  edges: SavedEdge[];
  [key: string]: unknown;
};

const legacy = JSON.parse(st().exportCanvas()) as SavedDocument;
const staleSelfPollinatedBud = legacy.nodes.find((node) => node.id === staleSelfPollinatedBudId);
if (!staleSelfPollinatedBud?.data.plant || typeof staleSelfPollinatedBud.data.plant !== 'object') {
  throw new Error('旧拟芽自授粉迁移夹具缺少植物配置');
}
(staleSelfPollinatedBud.data.plant as Record<string, unknown>).pollination = 'mimika';
const legacyWashSinkNode = legacy.nodes.find((node) => node.id === washSinkId);
if (!legacyWashSinkNode) throw new Error('旧仿生人设施迁移夹具缺少洗手池节点');
const legacyWashSinkRuntime = legacyWashSinkNode.data.duplicantFacility;
const legacyWashSinkRuntimeData = legacyWashSinkRuntime
  && typeof legacyWashSinkRuntime === 'object'
  && !Array.isArray(legacyWashSinkRuntime)
  ? { ...(legacyWashSinkRuntime as Record<string, unknown>) }
  : {};
delete legacyWashSinkRuntimeData.serviceScaleVersion;
legacyWashSinkNode.data.duplicantFacility = legacyWashSinkRuntimeData;
legacyWashSinkNode.data.count = 4;
legacyWashSinkNode.data.pinned = true;

const removedUseMaterialIds = new Set([
  facilityUseMaterialId('b:Juicer#0'),
  facilityUseMaterialId('b:Outhouse#0'),
  facilityUseMaterialId('b:WashSink#0'),
].filter((id): id is string => !!id));
const removedUseNodeIds = new Set(legacy.nodes.flatMap((node) => (
  node.data.kind === 'material'
  && typeof node.data.materialId === 'string'
  && removedUseMaterialIds.has(node.data.materialId)
    ? [node.id]
    : []
)));
legacy.nodes = legacy.nodes.filter((node) => !removedUseNodeIds.has(node.id));
legacy.edges = legacy.edges.filter((edge) => (
  !removedUseNodeIds.has(edge.source) && !removedUseNodeIds.has(edge.target)
));

const butterflyNode = legacy.nodes.find((node) => (
  node.data.kind === 'material'
  && node.data.materialId === 'Butterfly'
  && legacy.edges.some((edge) => edge.source === mimikaBudId && edge.target === node.id)
));
if (!butterflyNode) throw new Error('旧拟蛾联系边夹具缺少 Butterfly 物质节点');

const oldEdge = (
  id: string,
  source: string,
  target: string,
  data: Record<string, unknown>,
): SavedEdge => ({
  id,
  source,
  target,
  type: 'rate',
  animated: false,
  data,
});

legacy.edges.push(
  oldEdge('legacy_poll_link', sweetleId, sweetleTreeId, {
    pollLink: true,
    link: true,
    pollKey: 'sweetle',
  }),
  oldEdge('legacy_bite_link', mosquitoId, hatchId, {
    biteLink: true,
    link: true,
  }),
  oldEdge('legacy_prince_link', princePuftId, densePuftId, {
    princeLink: true,
    link: true,
  }),
  oldEdge('legacy_dupe_facility_link', juicerId, duplicantId, {
    dupeFacilityLink: true,
    facilityKind: 'drink',
    link: true,
  }),
  oldEdge('legacy_dupe_waste_link', outhouseId, duplicantId, {
    dupeFacilityLink: true,
    facilityKind: 'waste',
    link: true,
  }),
  oldEdge('legacy_minion_facility_link', washSinkId, bionicId, {
    minionFacilityLink: true,
    facilityKind: 'wash',
    link: true,
  }),
  oldEdge('legacy_butterfly_link', butterflyNode.id, mimikaTreeId, {
    link: true,
  }),
);

st().resetCanvas();
st().importCanvas(JSON.stringify(legacy));

check('pollLink 迁为 SweetleTending 普通资源桥',
  !!bridge(SWEETLE_TENDING_ID, sweetleId, sweetleTreeId));
check('pollLink 同步提供端与授粉目标配置',
  processData(sweetleId)?.critter?.provideTending === true
  && processData(sweetleTreeId)?.plant?.pollination === 'sweetle'
  && processData(sweetleTreeId)?.plant?.pollinationCoverage == null);

check('biteLink 迁为 MosquitoBite 普通资源桥',
  !!bridge(MOSQUITO_BITE_ID, mosquitoId, hatchId));
check('biteLink 同步两端配置并清除旧瞬态占比',
  processData(mosquitoId)?.critter?.provideBites === true
  && processData(hatchId)?.critter?.receiveBites === true
  && processData(mosquitoId)?.critter?.biteBreedBoost == null
  && processData(hatchId)?.critter?.biteHappyDelta == null);

check('princeLink 只迁为 princeNearby 开关',
  processData(densePuftId)?.critter?.princeNearby === true);

const juicerUseId = facilityUseMaterialId('b:Juicer#0')!;
const outhouseUseId = facilityUseMaterialId('b:Outhouse#0')!;
const washSinkUseId = facilityUseMaterialId('b:WashSink#0')!;
check('dupeFacilityLink 迁为 JuicerUse 普通资源桥',
  !!bridge(juicerUseId, duplicantId, juicerId));
check('旧厕所联系边迁为 OuthouseUse 普通资源桥并保留厕所节点',
  !!bridge(outhouseUseId, duplicantId, outhouseId)
  && processData(outhouseId)?.processId === 'b:Outhouse#0');
check('minionFacilityLink 迁为 WashSinkUse 普通资源桥',
  !!bridge(washSinkUseId, bionicId, washSinkId));
check('设施选择配置在迁移后保持正确',
  processData(duplicantId)?.duplicant?.services?.drinkMode === 'juicer'
  && processData(bionicId)?.bionic?.services?.washMode === 'sink');
check('只有设施联系边的人物不会误启用蚋虱叮咬',
  processData(duplicantId)?.duplicant?.services?.receiveBites !== true
  && processData(bionicId)?.bionic?.services?.receiveBites !== true);
check('旧仿生人设施固定规模被释放并升级为人次模型',
  processData(washSinkId)?.pinned === false
  && processData(washSinkId)?.count !== 4
  && processData(washSinkId)?.duplicantFacility?.serviceScaleVersion === 2, {
  count: processData(washSinkId)?.count,
  pinned: processData(washSinkId)?.pinned,
  serviceScaleVersion: processData(washSinkId)?.duplicantFacility?.serviceScaleVersion,
});

check('旧 Butterfly data.link 迁为 MimikaTending 普通资源桥',
  !!bridge(MIMIKA_TENDING_ID, mimikaBudId, mimikaTreeId));
check('旧拟蛾生产与授粉配置保留拟蛾输出并独立开启照料',
  processData(mimikaBudId)?.plant?.mimikaOutput === 'live'
  && processData(mimikaBudId)?.plant?.provideTending === true
  && processData(mimikaTreeId)?.plant?.pollination === 'mimika'
  && processData(mimikaTreeId)?.plant?.pollinationCoverage == null);
check('旧画布中的拟芽自授粉配置会被清除',
  processData(staleSelfPollinatedBudId)?.plant?.pollination == null
  && !st().edges.some((edge) => (
    edge.target === staleSelfPollinatedBudId
    && materialIdOf(edge.source) === MIMIKA_TENDING_ID
  )),
  processData(staleSelfPollinatedBudId)?.plant);

const flaggedEdges = st().edges.filter((edge) => {
  const data = (edge.data ?? {}) as Record<string, unknown>;
  return SPECIAL_FLAGS.some((flag) => Object.prototype.hasOwnProperty.call(data, flag));
});
check('导入后所有特殊联系 flag 都已消失', flaggedEdges.length === 0,
  flaggedEdges.map((edge) => ({ id: edge.id, data: edge.data })));
check('迁移后没有残留 pending 边',
  !st().edges.some((edge) => (edge.data as { pending?: boolean } | undefined)?.pending));

// 迁移后的当前格式再次通过同一个导入入口，不得新增节点、边或改写拓扑。
const firstImport = st().exportCanvas();
const firstCounts = { nodes: st().nodes.length, edges: st().edges.length };
st().importCanvas(firstImport);
const secondImport = st().exportCanvas();
check('迁移结果再次导入完全幂等',
  secondImport === firstImport
  && st().nodes.length === firstCounts.nodes
  && st().edges.length === firstCounts.edges, {
  firstCounts,
  secondCounts: { nodes: st().nodes.length, edges: st().edges.length },
});
check('二次导入后五类普通资源桥仍各自唯一且无特殊 flag',
  !!bridge(SWEETLE_TENDING_ID, sweetleId, sweetleTreeId)
  && !!bridge(MOSQUITO_BITE_ID, mosquitoId, hatchId)
  && !!bridge(juicerUseId, duplicantId, juicerId)
  && !!bridge(washSinkUseId, bionicId, washSinkId)
  && !!bridge(MIMIKA_TENDING_ID, mimikaBudId, mimikaTreeId)
  && !st().edges.some((edge) => {
    const data = (edge.data ?? {}) as Record<string, unknown>;
    return SPECIAL_FLAGS.some((flag) => Object.prototype.hasOwnProperty.call(data, flag));
  }));

console.log(failures === 0
  ? '\n旧联系边迁移 全部通过 ✅'
  : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
