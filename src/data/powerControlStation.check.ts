// 电控站/潮汐涡轮机数据回归：node --import tsx src/data/powerControlStation.check.ts
import { transitionsTo } from './database';
import {
  POWER_CONTROL_STATION_BASE_CRAFT_SECONDS,
  POWER_CONTROL_STATION_ENTITY_ID,
  POWER_CONTROL_STATION_REFINED_METAL_IDS,
  POWER_STATION_TOOL_MASS_KG,
  POWER_STATION_TOOLS_MATERIAL_ID,
  REEF_GENERATOR_AVERAGE_POWER_W,
  REEF_GENERATOR_PEAK_POWER_W,
  powerControlStationProcessId,
  powerControlStationStats,
} from './generatorTuneModel';
import { catalogCountedItemMassKg } from './itemUnitModel';
import { itemPrimaryElementSpecs } from './itemPhaseModel';
import { REEF_GENERATOR_PROCESS_ID, processById, processesProducing } from './processes';
import { defaultTransitionTemperatureC, transitionThermalMaterialId } from './heatModel';

let fails = 0;
const check = (name: string, cond: boolean, extra: unknown = '') => {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${String(extra)}` : ''}`);
};
const near = (a: number | undefined, b: number, tolerance = 1e-9): boolean =>
  typeof a === 'number' && Math.abs(a - b) <= tolerance;
const rateOf = (ports: readonly { materialId: string; rate: number }[], materialId: string): number | undefined =>
  ports.find((port) => port.materialId === materialId)?.rate;

const expectedMetals = [
  'Aluminum', 'Cobalt', 'Copper', 'DepletedUranium', 'Gold',
  'Iridium', 'Iron', 'Lead', 'Nickel', 'Niobium', 'SolidMercury',
  'Steel', 'TempConductorSolid', 'Tungsten', 'Zinc',
];
check('当前 U59 固态 RefinedMetal 精确为 15 种',
  JSON.stringify(POWER_CONTROL_STATION_REFINED_METAL_IDS) === JSON.stringify(expectedMetals),
  POWER_CONTROL_STATION_REFINED_METAL_IDS.join(','));
check('新材料与 Wiki 旧白名单冲突项已纳入',
  ['Steel', 'Niobium', 'TempConductorSolid', 'Zinc'].every((id) => POWER_CONTROL_STATION_REFINED_METAL_IDS.includes(id)));

const base = powerControlStationStats({ makerMachinery: 0, makerLit: false });
const expectedRateGs = POWER_STATION_TOOL_MASS_KG * 1000 / POWER_CONTROL_STATION_BASE_CRAFT_SECONDS;
check('默认 M0 无光制作时间为 160s，输入输出同为 31.25g/s',
  base.craftSeconds === 160 && near(base.inputRateGs, expectedRateGs) && near(base.outputRateGs, expectedRateGs));
check('微芯片 UnitMass 为 5kg/枚', catalogCountedItemMassKg(POWER_STATION_TOOLS_MATERIAL_ID) === 5);

const stationProcesses = POWER_CONTROL_STATION_REFINED_METAL_IDS
  .map((materialId) => processById.get(powerControlStationProcessId(materialId)));
check('电控站 15 种配方全部注册并共享同一 entityId',
  stationProcesses.length === 15
  && stationProcesses.every((process) => process?.entityId === POWER_CONTROL_STATION_ENTITY_ID));
check('电控站每条配方严格 5kg 同质量转换为 1 枚芯片',
  stationProcesses.every((process, index) => !!process
    && process.inputs.length === 1
    && near(rateOf(process.inputs, POWER_CONTROL_STATION_REFINED_METAL_IDS[index]), expectedRateGs)
    && process.outputs.length === 1
    && near(rateOf(process.outputs, POWER_STATION_TOOLS_MATERIAL_ID), expectedRateGs)));
check('电控站无运行耗电元数据', stationProcesses.every((process) =>
  process?.powerConsumed == null && process?.powerGenerated == null));
check('微芯片物质详情可发现全部电控站来源',
  POWER_CONTROL_STATION_REFINED_METAL_IDS.every((materialId) =>
    processesProducing(POWER_STATION_TOOLS_MATERIAL_ID)
      .some((process) => process.id === powerControlStationProcessId(materialId))));

const chipSpecs = itemPrimaryElementSpecs(POWER_STATION_TOOLS_MATERIAL_ID);
const inheritedChipSpecs = chipSpecs.filter((spec) => spec.source === 'recipe-inherited');
check('电控站芯片登记 15 种 recipe-inherited 主要元素',
  inheritedChipSpecs.length === 15
  && POWER_CONTROL_STATION_REFINED_METAL_IDS.every((materialId) => inheritedChipSpecs.some((spec) =>
    spec.primaryElementId === materialId && spec.recipeId === powerControlStationProcessId(materialId))));
check('仿生人直接产出的芯片保留 Creature 默认组成',
  chipSpecs.some((spec) => spec.primaryElementId === 'Creature' && spec.source === 'prefab'));

const chipTransitions = transitionsTo(POWER_STATION_TOOLS_MATERIAL_ID);
check('15 种精炼金属芯片都可发现对应相变',
  POWER_CONTROL_STATION_REFINED_METAL_IDS.every((materialId) => chipTransitions.some((transition) =>
    transition.primaryElementId === materialId && transition.itemCompositionSource === 'recipe-inherited')));
check('固态汞芯片会在 -38.85°C 熔化为汞', (() => {
  const mercury = chipTransitions.find((transition) => transition.primaryElementId === 'SolidMercury');
  return mercury?.toId === 'Mercury' && near((mercury.temp ?? 0) - 273.15, -38.85, 0.001);
})());
check('铌与导热质同为熔融铌目标时仍保留两条独立相变过程',
  processById.has('t:PowerStationTools>MoltenNiobium@Niobium')
  && processById.has('t:PowerStationTools>MoltenNiobium@TempConductorSolid'));
check('铌/导热质芯片的热属性与触发温度不会因同目标串线',
  transitionThermalMaterialId('t:PowerStationTools>MoltenNiobium@Niobium') === 'Niobium'
  && transitionThermalMaterialId('t:PowerStationTools>MoltenNiobium@TempConductorSolid') === 'TempConductorSolid'
  && near(defaultTransitionTemperatureC('t:PowerStationTools>MoltenNiobium@Niobium'), 2479.85, 0.001)
  && near(defaultTransitionTemperatureC('t:PowerStationTools>MoltenNiobium@TempConductorSolid'), 2679.85, 0.001));

const reef = processById.get(REEF_GENERATOR_PROCESS_ID);
check('潮汐涡轮机专用过程不伪造液体端口', !!reef && reef.inputs.length === 0 && reef.outputs.length === 0);
check('潮汐涡轮机默认长期平均 225W，说明保留峰值 300W',
  reef?.powerGenerated === REEF_GENERATOR_AVERAGE_POWER_W
  && reef.note?.includes(`${REEF_GENERATOR_PEAK_POWER_W}W`) === true);
check('旧的潮汐泉发电过程未重复注册', !processById.has('g:SmallReefGeyser'));

console.log(fails === 0 ? '\n电控站/潮汐涡轮机 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
