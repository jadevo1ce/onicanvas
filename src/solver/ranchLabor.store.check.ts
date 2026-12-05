import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 畜牧劳动/修剪站电力集成回归：node --import tsx src/solver/ranchLabor.store.check.ts
import {
  powerContributionForProcessNode,
  processPowerIsActive,
  processPowerProfile,
  powerSummaryForNodes,
} from '../data/powerModel';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { ranchLaborStats, SHEARING_STATION_NAMEPLATE_POWER_W } from '../data/ranchLaborModel';
import { processById } from '../data/processes';
import { processAnnotations } from '../annotations/processAnnotations';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail: unknown = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail === '' ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-8): boolean => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const processData = (nodeId: string): ProcessNodeData => {
  const data = st().nodes.find((node) => node.id === nodeId)?.data;
  if (data?.kind !== 'process') throw new Error(`missing process node ${nodeId}`);
  return data as ProcessNodeData;
};

st().resetCanvas();
const glossy = [...processById.values()].find((proc) => proc.kind === 'critter' && proc.entityId === 'DreckoPlastic');
if (!glossy) throw new Error('missing DreckoPlastic process');
const nodeId = st().addProcessNode(glossy.id, { x: 0, y: 0 });
if (!nodeId) throw new Error('failed to add DreckoPlastic node');
const config = {
  ...DEFAULT_CRITTER_CONFIG,
  fed: true,
  shear: true,
  rancherHusbandry: 10,
};
st().setCritterConfig(nodeId, config);
st().setProcessCount(nodeId, 24);

const data = processData(nodeId);
const emptyRecipeData = { ...data, recipeIds: [] };
check('普通小动物即使 recipeIds 为空仍参与电力账本',
  processPowerIsActive(glossy, emptyRecipeData), emptyRecipeData.recipeIds);

const perCritterLabor = ranchLaborStats(glossy.entityId, config, 1);
const profile = processPowerProfile(glossy, data);
check('修剪站单只平均功率按实际剪毛工作秒折算',
  near(profile.consumedW, perCritterLabor.shearingAveragePowerW)
  && profile.nameplateConsumedW === SHEARING_STATION_NAMEPLATE_POWER_W
  && near(profile.activeSecondsPerCycle, perCritterLabor.shearing.workSecondsPerCycle),
  { profile, perCritterLabor });

const power = powerSummaryForNodes(st().nodes, st().solveTrace.processes);
const expectedAverageW = perCritterLabor.shearingAveragePowerW * 24;
check('固定24只的周期电账乘实际小动物数，不乘向上取整站台数',
  power.unknownCount === 0
  && near(power.consumedW, expectedAverageW)
  && near(power.consumedKJPerCycle, expectedAverageW * 0.6),
  { power, expectedAverageW });

const saved = st().exportCanvas();
st().resetCanvas();
st().importCanvas(saved);
const restored = st().nodes.find((node) => node.data.kind === 'process'
  && (node.data as ProcessNodeData).processId === glossy.id)?.data as ProcessNodeData | undefined;
check('畜牧属性随画布导出/导入保留', restored?.critter?.rancherHusbandry === 10, restored?.critter);
const restoredPower = powerSummaryForNodes(st().nodes, st().solveTrace.processes);
check('导入后修剪站周期电量保持一致',
  near(restoredPower.consumedW, expectedAverageW)
  && near(restoredPower.consumedKJPerCycle, expectedAverageW * 0.6),
  restoredPower);

const glassDeer = [...processById.values()].find((proc) => proc.kind === 'critter' && proc.entityId === 'GlassDeer');
if (!glassDeer) throw new Error('missing GlassDeer process');
const glassNodeId = st().addProcessNode(glassDeer.id, { x: 500, y: 0 });
if (!glassNodeId) throw new Error('failed to add GlassDeer node');
const glassConfig = {
  ...DEFAULT_CRITTER_CONFIG,
  fed: true,
  shear: true,
  foodIds: ['Katairite', 'PrickleFruit'],
  rancherHusbandry: 0,
};
st().setCritterConfig(glassNodeId, glassConfig);
st().setProcessCount(glassNodeId, 5_000);
const glassData = processData(glassNodeId);
const glassSolved = {
  actualScale: 5_000,
  determined: true,
  recipes: [
    { key: `${glassNodeId}:critter:Katairite`, value: 1_000, determined: true },
    { key: `${glassNodeId}:critter:PrickleFruit`, value: 4_000, determined: true },
  ],
};
const glassLabor = ranchLaborStats('GlassDeer', glassConfig, 1_000);
const glassPower = powerContributionForProcessNode(glassDeer, glassData, glassSolved);
check('多食物专属剪毛电量只乘实际深渊晶石分支，不乘动物总数',
  glassPower?.status === 'exact'
  && glassPower.scale === 1_000
  && near(glassPower.averageConsumedW, glassLabor.shearingAveragePowerW),
  { glassPower, glassLabor });

const glassAnnotations = processAnnotations(glassData, glassDeer, glassSolved);
const glassShearingIcon = glassAnnotations.visuals.find((item) => (
  item.kind === 'icon' && item.id === 'critter.facility.ShearingStation'
));
check('多食物专属修剪站座数只按实际深渊晶石分支计算',
  glassShearingIcon?.kind === 'icon'
  && glassShearingIcon.value === `×${glassLabor.shearing.stationCount}`,
  { glassShearingIcon, stationCount: glassLabor.shearing.stationCount });

const unresolvedRecipes = {
  ...glassSolved,
  recipes: glassSolved.recipes.map((row) => ({ ...row, determined: false })),
};
const unresolvedPower = powerContributionForProcessNode(glassDeer, glassData, unresolvedRecipes);
const unresolvedIcon = processAnnotations(glassData, glassDeer, unresolvedRecipes).visuals.find((item) => (
  item.kind === 'icon' && item.id === 'critter.facility.ShearingStation'
));
const unresolvedStatus = processAnnotations(glassData, glassDeer, unresolvedRecipes).statuses.find((item) => (
  item.id === 'critter.condition.shear-required-food'
));
check('专属食物分支欠定时不伪造修剪电量或站台乘数',
  unresolvedPower?.status === 'unknown'
  && unresolvedIcon?.kind === 'icon'
  && unresolvedIcon.value == null
  && unresolvedStatus?.label === '剪毛食物：深渊晶石（分配待求）'
  && unresolvedStatus.tone === 'neutral',
  { unresolvedPower, unresolvedIcon, unresolvedStatus });

const zeroRequiredBranch = {
  ...glassSolved,
  recipes: [
    { key: `${glassNodeId}:critter:Katairite`, value: 0, determined: true },
    { key: `${glassNodeId}:critter:PrickleFruit`, value: 5_000, determined: true },
  ],
};
const zeroBranchPower = powerContributionForProcessNode(glassDeer, glassData, zeroRequiredBranch);
const zeroBranchAnnotations = processAnnotations(glassData, glassDeer, zeroRequiredBranch);
check('专属食物分支确定为0时电量严格为0并隐藏修剪站',
  zeroBranchPower?.status === 'exact'
  && zeroBranchPower.scale === 0
  && zeroBranchPower.averageConsumedW === 0
  && !zeroBranchAnnotations.visuals.some((item) => (
    item.kind === 'icon' && item.id === 'critter.facility.ShearingStation'
  )),
  { zeroBranchPower, visuals: zeroBranchAnnotations.visuals });
check('专属食物分支确定为0时显示红色停止标签', zeroBranchAnnotations.statuses.some((item) => (
  item.id === 'critter.condition.shear-required-food'
  && item.label === '剪毛停止：未实际食用深渊晶石'
  && item.tone === 'negative'
)));

if (failures) process.exit(1);
console.log('\n畜牧劳动/修剪站电力集成全部通过 ✅');
