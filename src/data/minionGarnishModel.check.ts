// 餐桌佐料完整回归：node --import tsx src/data/minionGarnishModel.check.ts
import { existsSync } from 'node:fs';
import { foods, flowDisplayValue, flowToGs, flowUnitOf, flowUnitWord, nameOf } from './database';
import { itemPrimaryElementIds } from './itemPhaseModel';
import { library } from './library';
import {
  DEFAULT_BIONIC_CONFIG,
  DEFAULT_DUPLICANT_CONFIG,
  bionicPorts,
  duplicantPorts,
  processById,
  processes,
} from './processes';
import {
  BIONIC_GARNISH_INTERVAL_CYCLES,
  MINION_GARNISH_DEFINITIONS,
  calculatedBionicGarnishUsesPerCycle,
  calculatedStandardGarnishUsesPerCycle,
  minionGarnishStats,
  normalizeMinionGarnishConfig,
} from './minionGarnishModel';
import { calculateBionicBundleForCheck } from '../calculation/providers/bionic';
import { calculateDuplicantBundleForNode } from '../calculation/providers/duplicant';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (left: number | undefined, right: number, epsilon = 1e-9) => (
  left != null && Math.abs(left - right) <= epsilon * Math.max(1, Math.abs(left), Math.abs(right))
);
const perCycleG = (rate: number | undefined) => (rate ?? 0) * 600;
const inputRate = (ports: { inputs: readonly { materialId: string; rate: number }[] }, id: string) => (
  ports.inputs.find((port) => port.materialId === id)?.rate
);

const salt = MINION_GARNISH_DEFINITIONS.find((definition) => definition.kind === 'tableSalt');
const caviar = MINION_GARNISH_DEFINITIONS.find((definition) => definition.kind === 'caviar');
check('反编译常量：食盐 1g/次、优先级0、+1士气1.1周期', !!salt
  && salt.massPerUseG === 1 && salt.priority === 0 && salt.morale === 1
  && salt.standardDurationCycles === 1.1 && salt.messTableStorageG === 5);
check('反编译常量：鱼子酱 200g/次、优先级10、+3士气且压力−10%/周期', !!caviar
  && caviar.massPerUseG === 200 && caviar.priority === 10 && caviar.morale === 3
  && caviar.stressDeltaPerCycle === -10 && caviar.standardDurationCycles === 1
  && caviar.messTableStorageG === 1000 && caviar.dlc === 'DLC5');
check('鱼子酱优先级严格高于食盐且两者仿生效果持续3周期', !!salt && !!caviar
  && caviar.priority > salt.priority && salt.bionicDurationCycles === 3 && caviar.bionicDurationCycles === 3);

check('非法配置安全回退 none/calculated/1', (() => {
  const value = normalizeMinionGarnishConfig({
    kind: 'pepper' as never,
    frequencyMode: 'weekly' as never,
    usesPerCycle: Number.NaN,
  });
  return value.kind === 'none' && value.frequencyMode === 'calculated' && value.usesPerCycle === 1;
})());
check('标准自动频率为 0/0.5/1/1/1，而非直接使用困难热量倍率', [0, 0.5, 1, 1.5, 2]
  .map(calculatedStandardGarnishUsesPerCycle)
  .every((value, index) => near(value, [0, 0.5, 1, 1, 1][index]!)));
check('仿生人自动频率精确按三周期一次计算', BIONIC_GARNISH_INTERVAL_CYCLES === 3
  && near(calculatedBionicGarnishUsesPerCycle(), 1 / 3));

const standard = processById.get('d:standard');
if (!standard) throw new Error('Missing standard duplicant process');
const standardPorts = (
  kind: 'tableSalt' | 'caviar',
  calorieSetting = 'default',
  frequencyMode: 'calculated' | 'manual' = 'calculated',
  usesPerCycle = 1,
) => duplicantPorts(standard, {
  ...DEFAULT_DUPLICANT_CONFIG,
  garnish: { kind, frequencyMode, usesPerCycle },
}, calorieSetting);

check('默认标准复制人仅消耗 1g/周期食盐', near(perCycleG(inputRate(standardPorts('tableSalt'), 'TableSalt')), 1)
  && inputRate(standardPorts('tableSalt'), 'Caviar') == null);
check('默认标准复制人仅消耗 200g/周期鱼子酱', near(perCycleG(inputRate(standardPorts('caviar'), 'Caviar')), 200)
  && inputRate(standardPorts('caviar'), 'TableSalt') == null);
check('节食档佐料减半，困难与极难仍为一次餐桌进餐', near(perCycleG(inputRate(standardPorts('tableSalt', 'diet'), 'TableSalt')), 0.5)
  && near(perCycleG(inputRate(standardPorts('tableSalt', 'ravenous'), 'TableSalt')), 1)
  && near(perCycleG(inputRate(standardPorts('caviar', 'bottomless'), 'Caviar')), 200));
check('无胃者即使手动填写也不触发标准进餐佐料', inputRate(standardPorts('caviar', 'noStomach', 'manual', 2), 'Caviar') == null);
check('手动 1.75 次/周期严格按事件质量换算', near(perCycleG(inputRate(standardPorts('tableSalt', 'default', 'manual', 1.75), 'TableSalt')), 1.75));

const bionicPortsFor = (kind: 'tableSalt' | 'caviar', power: string) => bionicPorts({
  ...DEFAULT_BIONIC_CONFIG,
  power,
  garnish: { kind, frequencyMode: 'calculated' },
});
check('仿生人佐料固定每三周期一次，不误乘连续耗电倍率', near(perCycleG(inputRate(bionicPortsFor('caviar', 'analog'), 'Caviar')), 200 / 3)
  && near(perCycleG(inputRate(bionicPortsFor('caviar', 'default'), 'Caviar')), 200 / 3)
  && near(perCycleG(inputRate(bionicPortsFor('caviar', 'vampire'), 'Caviar')), 200 / 3));
check('仿生人与标准复制人都只生成当前选中佐料', inputRate(bionicPortsFor('tableSalt', 'default'), 'Caviar') == null
  && inputRate(bionicPortsFor('caviar', 'default'), 'TableSalt') == null);

const saltStats = minionGarnishStats({ config: { kind: 'tableSalt' }, model: 'standard', calorieMultiplier: 0.5 });
const caviarBionicStats = minionGarnishStats({ config: { kind: 'caviar' }, model: 'bionic' });
check('效果覆盖率保留离散事件语义摘要', near(saltStats.effectCoverage, 0.55)
  && near(caviarBionicStats.effectCoverage, 1));

check('材料目录登记两种佐料且鱼子酱不进入主食目录', library.materials.TableSalt?.category === 'other'
  && library.materials.Caviar?.category === 'other'
  && nameOf('Caviar') === '鱼子酱'
  && !(foods as { id: string }[]).some((food) => food.id === 'Caviar'));
check('食盐和鱼子酱统一以 g/周期显示并可逆', flowUnitOf('TableSalt') === 'g'
  && flowUnitWord('Caviar') === 'g'
  && flowDisplayValue('TableSalt', 1 / 600) === 1
  && flowDisplayValue('Caviar', 200 / 600) === 200
  && near(flowToGs('TableSalt', 1), 1 / 600));
check('两种佐料保留 prefab 主要元素身份', itemPrimaryElementIds('TableSalt').includes('Salt')
  && itemPrimaryElementIds('Caviar').includes('Creature'));
check('鱼子酱图标已进入公开资源', existsSync('public/oni-icons/Caviar.png'));

const fishMilkSeparator = processes.find((process) => process.entityId === 'MilkFatSeparator'
  && process.inputs.some((port) => port.materialId === 'FishMilk'));
const fishOutputs = Object.fromEntries((fishMilkSeparator?.outputs ?? []).map((port) => [port.materialId, port.rate]));
check('牛奶脱脂机卵浆支路补齐 810粘蛋白+90鱼子酱+100二氧化碳', fishMilkSeparator?.inputs[0]?.rate === 1000
  && fishOutputs.Mucus === 810 && fishOutputs.Caviar === 90 && fishOutputs.CarbonDioxide === 100, fishOutputs);
check('卵浆支路质量守恒 1000g/s', near(Object.values(fishOutputs).reduce((sum, rate) => sum + rate, 0), 1000));

const standardBundle = calculateDuplicantBundleForNode(standard, {
  duplicant: { ...DEFAULT_DUPLICANT_CONFIG, garnish: { kind: 'tableSalt', frequencyMode: 'calculated' } },
  calorieSetting: 'default',
  foodIds: ['Burger'],
});
const standardSaltPort = standardBundle.visiblePorts.find((port) => port.materialId === 'TableSalt');
const standardSaltEvidence = standardSaltPort
  ? standardBundle.evidence.evidence(standardSaltPort.solverCoefficient.evidenceKey)
  : undefined;
check('标准 Provider 以原生公式解释公共佐料端口', standardSaltPort?.playerValue.display.kind === 'quantity'
  && standardSaltPort.playerValue.display.value === 1
  && standardSaltEvidence?.kind === 'formula'
  && standardBundle.recipes.every((recipe) => recipe.ports.some((port) => port.materialId === 'TableSalt')));

const bionicBundle = calculateBionicBundleForCheck({
  ...DEFAULT_BIONIC_CONFIG,
  power: 'vampire',
  garnish: { kind: 'caviar', frequencyMode: 'calculated' },
});
const bionicCaviarPort = bionicBundle.visiblePorts.find((port) => port.materialId === 'Caviar');
check('仿生 Provider 以三周期日程公式解释鱼子酱端口', bionicCaviarPort?.playerValue.display.kind === 'quantity'
  && bionicCaviarPort.playerValue.exact.kind === 'quantity'
  && near(bionicCaviarPort.playerValue.exact.value, 200 / 3)
  && bionicBundle.evidence.evidence(bionicCaviarPort.solverCoefficient.evidenceKey).kind === 'formula');

const state = () => useStore.getState();
const inputMaterialsOf = (processNodeId: string) => state().edges.flatMap((edge) => {
  if (edge.target !== processNodeId) return [];
  const source = state().nodes.find((node) => node.id === edge.source);
  return source?.data.kind === 'material' ? [(source.data as { materialId: string }).materialId] : [];
});
const inputEdgeRate = (processNodeId: string, materialId: string): number | undefined => {
  const materialNodeIds = new Set(state().nodes.flatMap((node) => (
    node.data.kind === 'material' && (node.data as { materialId: string }).materialId === materialId ? [node.id] : []
  )));
  const edge = state().edges.find((candidate) => candidate.target === processNodeId && materialNodeIds.has(candidate.source));
  return (edge?.data as { rate?: number } | undefined)?.rate;
};
state().resetCanvas();
const standardNode = state().addProcessNode('d:standard', { x: 0, y: 0 });
state().setDuplicantConfig(standardNode, { garnish: { kind: 'tableSalt', frequencyMode: 'calculated' } });
check('Store 选择食盐后新增且只新增对应佐料输入边', inputMaterialsOf(standardNode).includes('TableSalt')
  && !inputMaterialsOf(standardNode).includes('Caviar'));
state().setDuplicantConfig(standardNode, { garnish: { kind: 'caviar', frequencyMode: 'calculated' } });
check('Store 从食盐切到鱼子酱会互斥对账端口', inputMaterialsOf(standardNode).includes('Caviar')
  && !inputMaterialsOf(standardNode).includes('TableSalt'));
state().setDuplicantCalories(standardNode, 'diet');
check('饥饿设置变化同步重算现有鱼子酱边', near(perCycleG(inputEdgeRate(standardNode, 'Caviar')), 100));
state().setDuplicantConfig(standardNode, { garnish: { kind: 'none' } });
check('关闭佐料后清理两种佐料边', !inputMaterialsOf(standardNode).includes('Caviar')
  && !inputMaterialsOf(standardNode).includes('TableSalt'));

const stored = state().nodes.find((node) => node.id === standardNode)?.data as ProcessNodeData | undefined;
check('Store 将缺省字段归一为稳定 none 配置', stored?.duplicant?.garnish?.kind === 'none'
  && stored.duplicant.garnish.frequencyMode === 'calculated');

state().resetCanvas();
const bionicNode = state().addProcessNode('d:bionic', { x: 0, y: 0 });
state().setBionicConfig(bionicNode, {
  ...DEFAULT_BIONIC_CONFIG,
  power: 'vampire',
  garnish: { kind: 'caviar', frequencyMode: 'calculated' },
});
check('Store 中仿生人佐料边也保留精确的三周期平均量', near(
  perCycleG(inputEdgeRate(bionicNode, 'Caviar')),
  200 / 3,
));

if (failures > 0) process.exit(1);
console.log('\n餐桌佐料完整回归全部通过 ✅');
