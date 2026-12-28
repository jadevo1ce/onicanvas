import { edgeCalculationEvidenceRef } from '../integration/graphEvidence';
import { builtInCalculationProviders } from '../providers/registry';
import { catalogProviderConfig, processIdentity } from '../providers/processConfig';
import { processes } from '../../data/processes';
import { foods } from '../../data/database';
import { ATMO_SUIT_REPAIR_ID } from '../../data/virtualResources';
import { useStore } from '../../store';
import type { ProcessNodeData } from '../../types';
import {
  materialPlacementIntents,
  type MaterialPlacementIntent,
} from './materialCapabilities';
import { registeredMaterialPlacementProviderIds } from './materialPlacementAdapters';

let failures = 0;
const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
};

const registered = new Set(registeredMaterialPlacementProviderIds());
check('动态 Provider 放置适配器全部注册',
  ['critter', 'plant', 'sap-tree', 'bionic', 'duplicant', 'duplicant-facility', 'geyser', 'ice-machine', 'research-reactor', 'static-recipe', 'steam-turbine']
    .every((providerId) => registered.has(providerId)),
  [...registered]);

function declaredExposes(providerId: string): number {
  return processes
    .filter((process) => process.canvasMode !== 'driver' && process.calculation.providerId === providerId)
    .flatMap((process) => {
      const provider = builtInCalculationProviders.get(providerId);
      return provider.capabilities?.(processIdentity(process), catalogProviderConfig(process)) ?? [];
    })
    .reduce((sum, capability) => sum + capability.expose.length, 0);
}

check('试验体52B 暴露默认汉堡之外的 66 种食物', declaredExposes('sap-tree') === 66, declaredExposes('sap-tree'));
check('仿生人暴露动态端口、设施、蚋虱叮咬、两种餐桌佐料和涡轮骑行呕吐',
  declaredExposes('bionic') === 27, declaredExposes('bionic'));
const edibleFoodCount = (foods as { calories?: number }[])
  .filter((food) => typeof food.calories === 'number' && food.calories > 0).length;
check('复制人暴露全部真实食物、药物、设施、蚋虱叮咬、气压服修复、梦境日志、污染氧、胃肠胀气、餐桌佐料和涡轮骑行呕吐',
  declaredExposes('duplicant') === edibleFoodCount + 32, {
    food: edibleFoodCount,
    total: declaredExposes('duplicant'),
  });
check('研究性反应堆水冷却暴露 Water 与 Steam', declaredExposes('research-reactor') === 2, declaredExposes('research-reactor'));
check('制冰、制雪各有水输入、固体输出和排热输出', declaredExposes('ice-machine') === 6, declaredExposes('ice-machine'));
check('间歇泉地质调谐暴露 41 个真实可达实体端口', declaredExposes('geyser') === 41, declaredExposes('geyser'));

function intentFor(
  materialId: string,
  direction: 'input' | 'output',
  providerId: string,
): MaterialPlacementIntent {
  const intent = materialPlacementIntents(materialId, direction)
    .find((candidate) => candidate.providerId === providerId);
  if (!intent) throw new Error(`Missing ${providerId} intent for ${direction}/${materialId}`);
  return intent;
}

function place(
  materialId: string,
  direction: 'input' | 'output',
  providerId: string,
): Readonly<{ intent: MaterialPlacementIntent; data: ProcessNodeData | undefined; edgeOk: boolean }> {
  const state = () => useStore.getState();
  state().resetCanvas();
  const materialNodeId = state().addMaterialNode(materialId, { x: 0, y: 0 });
  const intent = intentFor(materialId, direction, providerId);
  const processNodeId = state().addMaterialPlacementIntent(materialNodeId, intent);
  const data = state().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
  const edge = state().edges.find((candidate) => (
    direction === 'output'
      ? candidate.source === processNodeId && candidate.target === materialNodeId
      : candidate.source === materialNodeId && candidate.target === processNodeId
  ));
  const evidence = edge ? edgeCalculationEvidenceRef(edge) : undefined;
  return {
    intent,
    data,
    edgeOk: !!edge
      && !(edge.data as { pending?: boolean } | undefined)?.pending
      && evidence?.providerId === providerId
      && evidence.portKey === intent.anchor.portKey,
  };
}

const sap = place('BasicPlantFood', 'input', 'sap-tree');
check('米虱可原子放置并配置试验体52B',
  sap.data?.sapTree?.foodIds?.join(',') === 'BasicPlantFood' && sap.edgeOk,
  sap.data);

const bionic = place('DisposableElectrobank_RawMetal', 'input', 'bionic');
check('金属移动电源可原子放置并配置仿生人',
  bionic.data?.bionic?.battery === 'metal' && bionic.edgeOk,
  bionic.data);

const bionicCaviar = place('Caviar', 'input', 'bionic');
check('鱼子酱可原子放置并配置仿生人餐桌换电佐料',
  bionicCaviar.data?.bionic?.garnish?.kind === 'caviar' && bionicCaviar.edgeOk,
  bionicCaviar.data);

const duplicant = place('BasicBooster', 'input', 'duplicant');
check('维生素可原子放置并配置普通复制人',
  duplicant.data?.duplicant?.services?.medicines?.BasicBooster?.enabled === true && duplicant.edgeOk,
  duplicant.data);

const duplicantSalt = place('TableSalt', 'input', 'duplicant');
check('食盐可原子放置并配置标准复制人餐桌佐料',
  duplicantSalt.data?.duplicant?.garnish?.kind === 'tableSalt' && duplicantSalt.edgeOk,
  duplicantSalt.data);

const suitedDuplicant = place(ATMO_SUIT_REPAIR_ID, 'input', 'duplicant');
check('修复气压服可原子放置并配置普通复制人满周期穿戴',
  suitedDuplicant.data?.duplicant?.atmoSuitWearPercent === 100
  && suitedDuplicant.data.duplicant.atmoSuitDurabilitySetting === 'default'
  && suitedDuplicant.edgeOk,
  suitedDuplicant.data);

const dreamingDuplicant = place('DreamJournal', 'output', 'duplicant');
check('梦境日志可原子放置并配置普通复制人默认 21 格睡衣做梦',
  dreamingDuplicant.data?.duplicant?.pajamaDreaming?.enabled === true
  && dreamingDuplicant.data.duplicant.pajamaDreaming.sleepBlocksPerCycle === 21
  && dreamingDuplicant.edgeOk,
  dreamingDuplicant.data);

const flatulentDuplicant = place('Methane', 'output', 'duplicant');
check('天然气可原子放置一名固定人数且启用胃肠胀气的复制人，并生成真实证据边',
  flatulentDuplicant.data?.pinned === true
  && flatulentDuplicant.data.count === 1
  && flatulentDuplicant.data.duplicant?.traitCounts?.Flatulence === 1
  && flatulentDuplicant.edgeOk,
  flatulentDuplicant.data);
check('胃肠胀气候选明确固定一人且不覆盖既有人口配置',
  flatulentDuplicant.intent.capabilityId === 'trait:Flatulence'
  && flatulentDuplicant.intent.visibility === 'advanced'
  && !flatulentDuplicant.intent.supportsExistingTarget);
const flatulenceRate = useStore.getState().edges.find((edge) => (
  edgeCalculationEvidenceRef(edge)?.portKey === flatulentDuplicant.intent.anchor.portKey
))?.data?.rate;
check('胃肠胀气候选真实连线按每33秒100克天然气计算',
  typeof flatulenceRate === 'number' && Math.abs(flatulenceRate - 100 / 33) < 1e-12,
  flatulenceRate);
for (const fixedPopulation of [0, -1, 1.5, Number.NaN]) {
  const state = () => useStore.getState();
  state().resetCanvas();
  const anchor = state().addMaterialNode('Methane', { x: 0, y: 0 });
  const before = state().exportCanvas();
  const result = state().addMaterialPlacementIntent(anchor, {
    ...flatulentDuplicant.intent,
    providerConfig: { ...flatulentDuplicant.intent.providerConfig as Record<string, unknown>, fixedPopulation },
  });
  check('无效固定人数候选会完整回滚画布', result === undefined && state().exportCanvas() === before, fixedPopulation);
}

const reactor = place('Steam', 'output', 'research-reactor');
check('蒸汽可原子放置水冷却研究反应堆',
  reactor.data?.researchReactor?.mode === 'coolant' && reactor.edgeOk,
  reactor.data);

const iceMachine = place('Snow', 'output', 'ice-machine');
check('雪可原子放置并配置制冰机的产雪模式',
  iceMachine.data?.iceMachine?.outputMaterialId === 'Snow' && iceMachine.edgeOk,
  iceMachine.data);

const roomHeat = place('Heat', 'output', 'ice-machine');
check('可从热量来源添加制冰机，耗热设备中不出现制冰机',
  roomHeat.edgeOk && !materialPlacementIntents('Heat', 'input').some(intent => intent.process.calculation.providerId === 'ice-machine'));

const geyser = place('BleachStone', 'input', 'geyser');
check('漂白石可原子放置一台调谐仪配置的间歇泉',
  (geyser.data?.geyser?.tuners ?? 0) === 1 && geyser.edgeOk,
  geyser.data);

console.log(failures === 0
  ? '\n物质 Placement Provider 适配：全部通过 ✅'
  : `\n物质 Placement Provider 适配：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
