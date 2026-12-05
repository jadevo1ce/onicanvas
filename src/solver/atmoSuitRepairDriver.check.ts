// 气压服修复次数驱动回归：node --import tsx src/solver/atmoSuitRepairDriver.check.ts
import {
  driverTransformsConsuming,
  driverTransformsProducing,
  processesConsuming,
} from '../data/processes';
import {
  flowDisplayValue,
  flowToGs,
  flowUnitLabel,
  iconUrl,
  nameOf,
} from '../data/database';
import {
  ATMO_SUIT_REPAIR_ID,
  virtualResourceOf,
} from '../data/virtualResources';
import { useStore } from '../store';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const materialIdOf = (nodeId: string | undefined): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};

const resource = virtualResourceOf(ATMO_SUIT_REPAIR_ID);
check('修复气压服登记为按次结算的虚拟资源',
  resource?.name === '修复气压服'
  && resource.unitWord === '次'
  && resource.iconEntityId === 'Atmo_Suit'
  && nameOf(ATMO_SUIT_REPAIR_ID) === '修复气压服'
  && flowUnitLabel(ATMO_SUIT_REPAIR_ID) === '次/周期'
  && iconUrl(ATMO_SUIT_REPAIR_ID) === '/oni-icons/Atmo_Suit.png',
  resource);

const transform = driverTransformsConsuming('BasicFabric')
  .find((candidate) => candidate.id === 'repair:AtmoSuit');
check('芦苇纤维去处包含修复气压服驱动',
  transform?.target === ATMO_SUIT_REPAIR_ID
  && transform.ratio === 1
  && transform.short === '修复消耗'
  && transform.sub === '1 kg/次'
  && transform.nameOnly === true,
  transform);
check('修复气压服来源能够反向发现同一驱动',
  driverTransformsProducing(ATMO_SUIT_REPAIR_ID)
    .some((candidate) => candidate.id === 'repair:AtmoSuit'));
check('游戏原有完整气压服修复配方仍然保留',
  processesConsuming('BasicFabric')
    .some((process) => process.id === 'cr:SuitFabricator_I_Worn_Atmo_Suit_BasicFabric_O_Atmo_Suit'));

st().resetCanvas();
const fiberNodeId = st().addMaterialNode('BasicFabric', { x: 0, y: 0 });
if (transform) st().addDriverEdge(fiberNodeId, transform);
const repairEdge = st().edges.find((edge) => (
  edge.source === fiberNodeId
  && (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === 'repair:AtmoSuit'
));
const repairNodeId = repairEdge?.target;
const driverData = (repairEdge?.data as {
  label?: string;
  driver?: { short?: string; sub?: string; nameOnly?: boolean };
} | undefined)?.driver;
check('添加驱动后生成“芦苇纤维 → 修复气压服”且不创建过程节点',
  materialIdOf(repairNodeId) === ATMO_SUIT_REPAIR_ID
  && st().nodes.every((node) => node.data.kind !== 'process'),
  { repairEdge, targetMaterialId: materialIdOf(repairNodeId) });
check('驱动边主行显示修复消耗、次行显示每次 1 kg',
  (repairEdge?.data as { label?: string } | undefined)?.label === '修复消耗'
  && driverData?.short === '修复消耗'
  && driverData.sub === '1 kg/次'
  && driverData.nameOnly === true,
  repairEdge?.data);

st().setExternalPort(fiberNodeId, { mode: 'pin', value: -flowToGs('BasicFabric', 3) });
// The default all-processing choice is dormant on a terminal output. Like any
// other open output, repair capacity can be driven by the explicit fiber supply.
check('修复次数作为输出端时按跟随连接，3 kg 纤维供给推动 3 次修复能力',
  st().solveTrace.status === 'determined'
  && Math.abs(flowDisplayValue('BasicFabric', st().balance.find((entry) => entry.nodeId === fiberNodeId)?.externalInput ?? 0) - 3) < 1e-9
  && Math.abs(flowDisplayValue(ATMO_SUIT_REPAIR_ID, st().balance.find((entry) => entry.nodeId === repairNodeId)?.flow ?? 0) - 3) < 1e-9,
  st().balance);
if (repairNodeId) st().setExternalPort(repairNodeId, { mode: 'pin', value: flowToGs(ATMO_SUIT_REPAIR_ID, 3) });
const fiberBalance = st().balance.find((entry) => entry.nodeId === fiberNodeId);
const repairBalance = st().balance.find((entry) => entry.nodeId === repairNodeId);
check('3 kg/周期芦苇纤维折算为 3 次/周期气压服修复',
  st().solveTrace.status === 'determined'
  && flowDisplayValue('BasicFabric', fiberBalance?.flow ?? 0) === 3
  && flowDisplayValue(ATMO_SUIT_REPAIR_ID, repairBalance?.flow ?? 0) === 3,
  { status: st().solveTrace.status, fiberBalance, repairBalance });

if (transform) st().addDriverEdge(fiberNodeId, transform);
check('重复添加不会生成重复修复驱动',
  st().edges.filter((edge) => (
    (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === 'repair:AtmoSuit'
  )).length === 1);

const featherTransform = driverTransformsConsuming('FeatherFabric')
  .find((candidate) => candidate.target === ATMO_SUIT_REPAIR_ID);
check('羽毛纤维去处与修复气压服来源均包含羽毛修复驱动',
  featherTransform?.ratio === 1
  && featherTransform.short === '修复消耗'
  && featherTransform.sub === '1 kg/次'
  && featherTransform.nameOnly === true
  && driverTransformsProducing(ATMO_SUIT_REPAIR_ID)
    .some((candidate) => candidate.id === featherTransform.id),
  featherTransform);
check('游戏完整配方也按每次修复消耗 1 kg 羽毛纤维',
  processesConsuming('FeatherFabric').some((process) => (
    process.id === 'cr:SuitFabricator_I_Worn_Atmo_Suit_FeatherFabric_O_Atmo_Suit'
    && process.inputs.some((input) => input.materialId === 'FeatherFabric'
      && input.rate * (process.batchSeconds ?? 0) / 1000 === 1)
  )));

for (const anchorSide of ['source', 'dest'] as const) {
  st().resetCanvas();
  const anchorId = st().addMaterialNode(
    anchorSide === 'source' ? ATMO_SUIT_REPAIR_ID : 'FeatherFabric',
    { x: 0, y: 0 },
  );
  if (featherTransform) st().addDriverEdge(anchorId, featherTransform, anchorSide);
  const featherEdge = st().edges.find((edge) => (
    (edge.data as { driver?: { transformId?: string } } | undefined)?.driver?.transformId === featherTransform?.id
  ));
  check(`从${anchorSide === 'source' ? '修复次数来源' : '羽毛纤维去处'}落图为羽毛纤维修复驱动`,
    !!featherEdge
    && materialIdOf(featherEdge.source) === 'FeatherFabric'
    && materialIdOf(featherEdge.target) === ATMO_SUIT_REPAIR_ID
    && st().nodes.every((node) => node.data.kind !== 'process'),
    featherEdge);
  if (!featherEdge) continue;

  st().setExternalPort(featherEdge.target, { mode: 'pin', value: flowToGs(ATMO_SUIT_REPAIR_ID, 3) });
  const featherBalance = st().balance.find((entry) => entry.nodeId === featherEdge.source);
  check('3 次/周期修复需求反推 3 kg/周期羽毛纤维',
    st().solveTrace.status === 'determined'
    && Math.abs(flowDisplayValue('FeatherFabric', featherBalance?.flow ?? 0) - 3) < 1e-9,
    { status: st().solveTrace.status, featherBalance });

  if (featherTransform) st().addDriverEdge(anchorId, featherTransform, anchorSide);
  check('重复选择羽毛纤维修复不会生成重复驱动', st().edges.length === 1);

  const savedCanvas = st().exportCanvas();
  st().resetCanvas();
  st().importCanvas(savedCanvas);
  const restoredFeatherBalance = st().balance.find((entry) => entry.nodeId === featherEdge.source);
  check('羽毛纤维修复存档恢复后保留驱动与换算结果',
    st().edges.length === 1
    && (st().edges[0].data as { driver?: { transformId?: string } }).driver?.transformId === featherTransform?.id
    && st().solveTrace.status === 'determined'
    && Math.abs(flowDisplayValue('FeatherFabric', restoredFeatherBalance?.flow ?? 0) - 3) < 1e-9);
}

console.log(failures === 0
  ? '\n气压服修复次数驱动全部通过 ✅'
  : `\n气压服修复次数驱动 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
