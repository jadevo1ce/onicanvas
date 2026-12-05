// 多主要材料物品：配方锁定、手动锁定、相变防串线、物流隔离与旧图回填。
import { itemMaterialDisplayName } from '../data/itemMaterialDisplay';
import { isMultiPrimaryElementItem, itemPrimaryElementIds } from '../data/itemPhaseModel';
import {
  POWER_STATION_TOOLS_MATERIAL_ID,
  powerControlStationProcessId,
} from '../data/generatorTuneModel';
import { DEFAULT_BIONIC_CONFIG } from '../data/processes';
import { CANVAS_FILE_VERSION } from '../persistence/canvasDocument';
import { useStore } from '../store';
import { transportPoolKeyOf } from '../transportGraph';
import type { MaterialNodeData } from '../types';

let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail === '' ? '' : `：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};
const st = () => useStore.getState();
const reset = () => useStore.setState({
  nodes: [], edges: [], moduleLabels: {}, balance: [], poolBalance: [], poolPorts: [],
  conflict: null, undetermined: [], previewGroup: null, inspectedEdge: null, notice: null,
});
const materialData = (nodeId: string | undefined) => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data as MaterialNodeData : undefined;
};
const processOutputMaterial = (processNodeId: string, materialId: string) => {
  const edge = st().edges.find((candidate) => (
    candidate.source === processNodeId && materialData(candidate.target)?.materialId === materialId
  ));
  return edge ? st().nodes.find((candidate) => candidate.id === edge.target) : undefined;
};
const setupLockedChipWithConsumer = () => {
  reset();
  const stationId = st().addProcessNode(powerControlStationProcessId('Aluminum'), { x: 0, y: 0 });
  const stationChip = processOutputMaterial(stationId, POWER_STATION_TOOLS_MATERIAL_ID)!;
  const generatorId = st().addProcessNode('b:HydrogenGenerator#0', { x: 700, y: 0 });
  st().setGeneratorTuneConfig(generatorId, { enabled: true, tunerMachinery: 0 });
  const generatorChipEdge = st().edges.find((edge) => (
    edge.target === generatorId && materialData(edge.source)?.materialId === POWER_STATION_TOOLS_MATERIAL_ID
  ))!;
  st().mergeMaterialNodes(stationChip.id, generatorChipEdge.source);
  return {
    stationId,
    generatorId,
    chipId: stationChip.id,
    producerEdgeId: st().edges.find((edge) => edge.source === stationId && edge.target === stationChip.id)!.id,
    consumerEdgeId: st().edges.find((edge) => edge.source === stationChip.id && edge.target === generatorId)!.id,
  };
};

const expectedMultiItems = [
  'Atmo_Suit',
  'DisposableElectrobank_RawMetal',
  POWER_STATION_TOOLS_MATERIAL_ID,
  'Worn_Atmo_Suit',
].sort();
const actualMultiItems = [
  'Atmo_Suit', 'DisposableElectrobank_RawMetal', 'DisposableElectrobank_UraniumOre',
  POWER_STATION_TOOLS_MATERIAL_ID, 'Worn_Atmo_Suit', 'Electrobank', 'EmptyElectrobank',
].filter(isMultiPrimaryElementItem).sort();
check('多主要材料物品清单精确包含芯片、金属移动电源与两种气压服状态',
  JSON.stringify(actualMultiItems) === JSON.stringify(expectedMultiItems), actualMultiItems);
check('金属移动电源有 7 种可锁定矿物', itemPrimaryElementIds('DisposableElectrobank_RawMetal').length === 7);

// 电控站配置决定芯片 PrimaryElement；输出名称必须立即显示材料后缀。
reset();
const stationId = st().addProcessNode(powerControlStationProcessId('Aluminum'), { x: 0, y: 0 });
const aluminumChip = processOutputMaterial(stationId, POWER_STATION_TOOLS_MATERIAL_ID);
const aluminumChipData = aluminumChip?.data.kind === 'material' ? aluminumChip.data as MaterialNodeData : undefined;
check('电控站铝配方把上游芯片锁定为铝', aluminumChipData?.itemMaterial?.primaryElementId === 'Aluminum'
  && aluminumChipData.itemMaterial.source === 'recipe', aluminumChipData?.itemMaterial);
check('画布名称显示微芯片（铝）', aluminumChipData != null
  && itemMaterialDisplayName(aluminumChipData.materialId, aluminumChipData.itemMaterial) === '微芯片（铝）');
const rejectedCopperProducer = aluminumChip
  ? st().addBareDriver(aluminumChip.id, powerControlStationProcessId('Copper'), 'source')
  : undefined;
check('已锁定铝的芯片端拒绝连接铜配方上游', rejectedCopperProducer == null
  && st().notice?.includes('不能连接铜配方') === true, st().notice);

const nodeCountBeforeWrongTransition = st().nodes.length;
const rejectedCopperTransition = aluminumChip
  ? st().addBareDriver(aluminumChip.id, 't:PowerStationTools>MoltenCopper', 'dest')
  : undefined;
check('铝芯片拒绝接入铜芯片熔化节点', rejectedCopperTransition == null
  && st().nodes.length === nodeCountBeforeWrongTransition
  && st().notice?.includes('不能使用铜的相变') === true, st().notice);
const aluminumTransition = aluminumChip
  ? st().addBareDriver(aluminumChip.id, 't:PowerStationTools>MoltenAluminum', 'dest')
  : undefined;
check('铝芯片只允许添加铝熔化节点', !!aluminumTransition
  && st().edges.some((edge) => edge.source === aluminumChip?.id && edge.target === aluminumTransition));

// 剪刀拆分后，只有仍直接连接产出过程的一侧保留 upstream provenance。
let splitCase = setupLockedChipWithConsumer();
st().splitEdge(splitCase.consumerEdgeId);
const detachedConsumerEdge = st().edges.find((edge) => edge.target === splitCase.generatorId)!;
check('剪下游边后，消费侧保留铝但改为可编辑的手动锁定',
  detachedConsumerEdge.source !== splitCase.chipId
  && materialData(detachedConsumerEdge.source)?.itemMaterial?.primaryElementId === 'Aluminum'
  && materialData(detachedConsumerEdge.source)?.itemMaterial?.source === 'manual'
  && materialData(splitCase.chipId)?.itemMaterial?.source === 'recipe');

splitCase = setupLockedChipWithConsumer();
st().splitEdge(splitCase.producerEdgeId);
const detachedProducerEdge = st().edges.find((edge) => edge.source === splitCase.stationId)!;
check('剪上游边后，只有电控站侧继续显示由上游配方锁定',
  detachedProducerEdge.target !== splitCase.chipId
  && materialData(detachedProducerEdge.target)?.itemMaterial?.source === 'recipe'
  && materialData(splitCase.chipId)?.itemMaterial?.primaryElementId === 'Aluminum'
  && materialData(splitCase.chipId)?.itemMaterial?.source === 'manual');

// 目录中新建的多材料物品保持未锁定；选择以后才允许相变，清除选择会移除不再合法的相变。
reset();
const manualChipId = st().addMaterialNode(POWER_STATION_TOOLS_MATERIAL_ID, { x: 0, y: 0 });
const rejectedUnsetTransition = st().addBareDriver(manualChipId, 't:PowerStationTools>MoltenAluminum', 'dest');
check('未锁定芯片不能直接添加任何材料相变', rejectedUnsetTransition == null && st().notice?.includes('请先') === true);
st().setItemMaterial(manualChipId, 'Aluminum');
const manualTransition = st().addBareDriver(manualChipId, 't:PowerStationTools>MoltenAluminum', 'dest');
check('手动锁定铝后可添加对应相变', !!manualTransition
  && materialData(manualChipId)?.itemMaterial?.source === 'manual');
st().setItemMaterial(manualChipId, null);
check('清除材料会移除已连接相变并恢复未锁定状态', !st().nodes.some((node) => node.id === manualTransition)
  && materialData(manualChipId)?.materialId === POWER_STATION_TOOLS_MATERIAL_ID
  && materialData(manualChipId)?.itemMaterial == null);

// 折叠边界在根图与子图共享 id；材料选择必须同步两份，且清理相变不能删掉公开端口。
st().setItemMaterial(manualChipId, 'Aluminum');
const foldedTransition = st().addBareDriver(manualChipId, 't:PowerStationTools>MoltenAluminum', 'dest');
useStore.setState({
  nodes: st().nodes.map((node) => ({ ...node, selected: node.id === manualChipId || node.id === foldedTransition })),
});
const groupId = st().foldSelection('芯片相变');
st().setItemMaterial(manualChipId, null);
const foldedGroup = st().nodes.find((node) => node.id === groupId);
const foldedSubgraph = foldedGroup?.data.kind === 'group' ? foldedGroup.data.subgraph : undefined;
const foldedChip = foldedSubgraph?.nodes.find((node) => node.id === manualChipId);
check('折叠边界清除材料时同步根图与子图并保留公开芯片端',
  materialData(manualChipId)?.itemMaterial == null
  && foldedChip?.data.kind === 'material'
  && (foldedChip.data as MaterialNodeData).itemMaterial == null
  && !foldedSubgraph?.nodes.some((node) => node.id === foldedTransition));

// 仿生人直接生成分支不是精炼金属配方，必须保留 Creature，且不会冒出伪熔化节点。
reset();
const bionicId = st().addProcessNode('d:bionic', { x: 0, y: 0 });
st().setBionicConfig(bionicId, { ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 150 });
const bionicChip = processOutputMaterial(bionicId, POWER_STATION_TOOLS_MATERIAL_ID);
const bionicChipData = bionicChip?.data.kind === 'material' ? bionicChip.data as MaterialNodeData : undefined;
check('仿生人自产芯片锁定为直接生成的遗传生物软泥', bionicChipData?.itemMaterial?.primaryElementId === 'Creature'
  && bionicChipData.itemMaterial.source === 'prefab', bionicChipData?.itemMaterial);

// 同色物流频道也要按物品材料拆账，不能把铝芯片送入端和铜芯片取出端视为同库存。
reset();
useStore.setState({
  nodes: [
    { id: 'mat_pool_al', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: POWER_STATION_TOOLS_MATERIAL_ID, itemMaterial: { primaryElementId: 'Aluminum', source: 'manual' }, externalPort: { mode: 'pool', pool: '#e85f5c', role: 'deposit' } } },
    { id: 'mat_pool_cu', type: 'material', position: { x: 200, y: 0 }, data: { kind: 'material', materialId: POWER_STATION_TOOLS_MATERIAL_ID, itemMaterial: { primaryElementId: 'Copper', source: 'manual' }, externalPort: { mode: 'pool', pool: '#e85f5c', role: 'withdraw' } } },
  ],
  edges: [],
});
st().solve();
const aluminumKey = transportPoolKeyOf(st().nodes.find((node) => node.id === 'mat_pool_al')!.data as MaterialNodeData);
const copperKey = transportPoolKeyOf(st().nodes.find((node) => node.id === 'mat_pool_cu')!.data as MaterialNodeData);
check('同频道铝/铜芯片使用独立虚拟池，运输不混合主要材料',
  aluminumKey != null && copperKey != null && aluminumKey !== copperKey
  && st().poolPorts.length === 2 && st().poolBalance.every((entry) => Math.abs(entry.net) < 1e-8));

st().setItemMaterial('mat_pool_cu', 'Aluminum');
st().setItemMaterial('mat_pool_al', 'Copper');
check('编辑同通道同物料端点的主要材料只修改本节点',
  (st().nodes.find((node) => node.id === 'mat_pool_al')?.data as MaterialNodeData).itemMaterial?.primaryElementId === 'Copper'
  && (st().nodes.find((node) => node.id === 'mat_pool_cu')?.data as MaterialNodeData).itemMaterial?.primaryElementId === 'Aluminum');

check('新画布导出使用当前文件版本', JSON.parse(st().exportCanvas()).version === CANVAS_FILE_VERSION);

console.log(failures === 0 ? '\n多主要材料物品 store/solver 回归 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
