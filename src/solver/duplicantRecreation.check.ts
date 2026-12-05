// 复制人娱乐设施普通资源回归：node --import tsx src/solver/duplicantRecreation.check.ts
// 人物输出“XX 使用”事件，设施按每人次消费同名事件；两端只通过普通物质节点求解。
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { powerSummaryForNodes } from '../data/powerModel';
import {
  DUPLICANT_FACILITIES,
  DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER,
  HOT_TUB_BLEACH_KG_PER_SECOND,
  duplicantFacilityPorts,
  duplicantFacilityUseStats,
  processById,
} from '../data/processes';
import { facilityUseMaterialId } from '../data/virtualResources';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

const st = () => useStore.getState();
const KG_CYCLE_TO_GS = 1000 / 600;
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (left: number | undefined, right: number, epsilon = 1e-9) => (
  left != null && Math.abs(left - right) <= epsilon
);
const processData = (nodeId?: string): ProcessNodeData | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? node.data as ProcessNodeData : undefined;
};
const processCount = (nodeId?: string) => processData(nodeId)?.count ?? 0;
const processIds = () => st().nodes.flatMap((node) => (
  node.data.kind === 'process' ? [(node.data as ProcessNodeData).processId] : []
));
const portEdge = (nodeId: string | undefined, materialId: string, direction: 'in' | 'out') => (
  st().edges.find((edge) => {
    const processEnd = direction === 'in' ? edge.target : edge.source;
    const materialEnd = direction === 'in' ? edge.source : edge.target;
    const material = st().nodes.find((node) => node.id === materialEnd);
    return processEnd === nodeId
      && material?.data.kind === 'material'
      && (material.data as { materialId: string }).materialId === materialId;
  })
);
const perProcessAmount = (nodeId: string | undefined, materialId: string, direction: 'in' | 'out') => (
  ((portEdge(nodeId, materialId, direction)?.data as { rate?: number } | undefined)?.rate ?? 0)
  / KG_CYCLE_TO_GS
);
const totalAmount = (nodeId: string | undefined, materialId: string, direction: 'in' | 'out') => (
  perProcessAmount(nodeId, materialId, direction) * processCount(nodeId)
);

check('浓缩咖啡机、汽水机和榨汁机仍注册为普通建筑过程',
  ['b:EspressoMachine#0', 'b:SodaFountain#0', 'b:Juicer#0']
    .every((processId) => processById.get(processId)?.kind === 'building'));

const serviceFacilities = DUPLICANT_FACILITIES.filter((facility) => (
  facilityUseMaterialId(facility.processId) != null
));
check('每种人物设施都按每人次消费 1 次专属使用事件',
  serviceFacilities.every((facility) => {
    const useMaterialId = facilityUseMaterialId(facility.processId)!;
    const input = duplicantFacilityPorts(facility.processId).inputs
      .find((port) => port.materialId === useMaterialId);
    return near((input?.rate ?? 0) / KG_CYCLE_TO_GS, 1);
  }),
  serviceFacilities.map((facility) => ({
    processId: facility.processId,
    useMaterialId: facilityUseMaterialId(facility.processId),
  })));

const manualSoda = duplicantFacilityPorts('b:SodaFountain#0', {
  useMode: 'manual',
  usesPerCycle: 2.25,
  lit: true,
});
check('设施物理端口保存每人次账本，不预乘人物使用频率',
  near((manualSoda.inputs.find((port) => port.materialId === 'Water')?.rate ?? 0) / KG_CYCLE_TO_GS, 5)
  && near((manualSoda.inputs.find((port) => port.materialId === 'CarbonDioxide')?.rate ?? 0) / KG_CYCLE_TO_GS, 1)
  && near((manualSoda.inputs.find((port) => port.materialId === 'SodaFountainUse')?.rate ?? 0) / KG_CYCLE_TO_GS, 1));

const hotTubStats = duplicantFacilityUseStats('b:HotTub#0', {
  useMode: 'manual',
  usesPerCycle: 0.25,
  lit: true,
  occupancy: 4,
});
check('热水浴缸每次物理账本仍遵守光照时长与多人分摊',
  near(
    (hotTubStats?.inputs.find((port) => port.materialId === 'BleachStone')?.rate ?? 0) / KG_CYCLE_TO_GS,
    HOT_TUB_BLEACH_KG_PER_SECOND * (60 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER) / 4,
  )
  && near(
    hotTubStats?.averagePowerWPerUser,
    240 * (60 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER) / 4 * 0.25 / 600,
  ),
  hotTubStats);

st().resetCanvas();
const duplicant = st().addProcessNode('d:standard', { x: 0, y: 0 });
st().setProcessCount(duplicant, 8);
st().setDuplicantConfig(duplicant, {
  services: {
    drinkMode: 'juicer',
    facilityUses: { drink: { mode: 'manual', usesPerCycle: 0.4 } },
  },
});

const juicerUseEdge = portEdge(duplicant, 'JuicerUse', 'out');
const juicerUseNodeId = juicerUseEdge?.target;
check('人物选择榨汁机后出现普通 JuicerUse 输出，频率归人物端所有',
  near(perProcessAmount(duplicant, 'JuicerUse', 'out'), 0.4),
  perProcessAmount(duplicant, 'JuicerUse', 'out'));
check('人物选择设施不会自动生成设施过程',
  !processIds().includes('b:Juicer#0'),
  processIds());

const juicerIntent = materialPlacementIntents('JuicerUse', 'input')
  .find((intent) => intent.process.id === 'b:Juicer#0');
check('JuicerUse 去向能力指向 duplicant-facility 的设施输入',
  juicerIntent?.providerId === 'duplicant-facility'
  && juicerIntent.capabilityId === 'facility-use-input'
  && juicerIntent.anchor.direction === 'input',
  juicerIntent);

const juicer = juicerUseNodeId && juicerIntent
  ? st().addMaterialPlacementIntent(juicerUseNodeId, juicerIntent)
  : undefined;
check('从 JuicerUse 去向能力放置设施时复用同一个普通物质节点',
  !!juicer
  && portEdge(juicer, 'JuicerUse', 'in')?.source === juicerUseNodeId
  && processData(juicer)?.duplicantFacility?.serviceScaleVersion === 2,
  processData(juicer));
check('8 人 × 0.4 次使用事件驱动 3.2 榨汁机人次/周期',
  near(processCount(juicer), 3.2),
  processCount(juicer));
check('设施普通去向按总人次缩放四项固定材料',
  near(totalAmount(juicer, 'Water', 'in'), 3.2)
  && near(totalAmount(juicer, 'Mushroom', 'in'), 0.4)
  && near(totalAmount(juicer, 'PrickleFruit', 'in'), 1.2)
  && near(totalAmount(juicer, 'BasicPlantFood', 'in'), 8 / 3), {
  water: totalAmount(juicer, 'Water', 'in'),
  mushroom: totalAmount(juicer, 'Mushroom', 'in'),
  prickleFruit: totalAmount(juicer, 'PrickleFruit', 'in'),
  basicPlantFood: totalAmount(juicer, 'BasicPlantFood', 'in'),
});

const darkInputs = ['Water', 'Mushroom', 'PrickleFruit', 'BasicPlantFood']
  .map((materialId) => perProcessAmount(juicer, materialId, 'in'));
if (juicer) st().setDuplicantFacilityConfig(juicer, { lit: true });
const litInputs = ['Water', 'Mushroom', 'PrickleFruit', 'BasicPlantFood']
  .map((materialId) => perProcessAmount(juicer, materialId, 'in'));
const juicerNode = st().nodes.find((node) => node.id === juicer);
const juicerPower = powerSummaryForNodes(juicerNode ? [juicerNode] : [], st().solveTrace.processes);
check('设施 runtime 只记录设备运行条件并重建物理端口',
  processData(juicer)?.duplicantFacility?.lit === true
  && processData(juicer)?.duplicantFacility?.serviceScaleVersion === 2
  && litInputs.every((amount, index) => near(amount, darkInputs[index] ?? 0)),
  { runtime: processData(juicer)?.duplicantFacility, darkInputs, litInputs });
check('榨汁机有光功耗按设施自身 runtime 与求解人次计算',
  near(
    juicerPower.consumedW,
    3.2 * 120 * (15 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER) / 600,
  )
  && juicerPower.unknownCount === 0,
  juicerPower);

st().setDuplicantConfig(duplicant, { services: { drinkMode: 'soda' } });
check('人物切换设施只替换普通使用事件，不删除独立放置的旧设施',
  portEdge(duplicant, 'JuicerUse', 'out') == null
  && near(perProcessAmount(duplicant, 'SodaFountainUse', 'out'), 1)
  && processIds().includes('b:Juicer#0')
  && !processIds().includes('b:SodaFountain#0'),
  processIds());

const hotTub = st().addProcessNode('b:HotTub#0', { x: 900, y: 420 });
st().setDuplicantFacilityConfig(hotTub, { lit: true, occupancy: 4 });
st().setProcessCount(hotTub, 2);
const hotTubNode = st().nodes.find((node) => node.id === hotTub);
const hotTubPower = powerSummaryForNodes(hotTubNode ? [hotTubNode] : [], st().solveTrace.processes);
check('手动放置的热水浴缸由自身 runtime 驱动漂白石与使用输入端口',
  near(perProcessAmount(hotTub, 'HotTubUse', 'in'), 1)
  && near(
    perProcessAmount(hotTub, 'BleachStone', 'in'),
    HOT_TUB_BLEACH_KG_PER_SECOND * (60 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER) / 4,
  )
  && processData(hotTub)?.duplicantFacility?.occupancy === 4,
  processData(hotTub));
check('热水浴缸功耗按 2 总人次、光照与 4 人分摊计算',
  near(
    hotTubPower.consumedW,
    2 * 240 * (60 / DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER) / 4 / 600,
  ),
  hotTubPower);

console.log(failures === 0 ? '\n复制人娱乐设施普通资源检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
