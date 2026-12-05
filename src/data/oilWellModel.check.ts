// 油井稳态、唯一过程、资料索引与提取补遗回归：node --import tsx src/data/oilWellModel.check.ts
import { readFileSync } from 'node:fs';
import type { ManualWorkConfig } from '../types';
import { buildingCards, consumerCards, getEntity, producerCards, producersOf, recipes } from './database';
import { effectiveManualRecipePorts, manualWorkStats } from './manualFabricatorModel';
import {
  OIL_WELL_CRUDE_OIL_ACTIVE_RATE_GS,
  OIL_WELL_ENTITY_ID,
  OIL_WELL_METHANE_ACTIVE_RATE_GS,
  OIL_WELL_METHANE_TEMPERATURE_C,
  OIL_WELL_NAMEPLATE_POWER_W,
  OIL_WELL_PRESSURIZE_SECONDS,
  OIL_WELL_PROCESS_ID,
  OIL_WELL_RELEASE_BASE_SECONDS,
  OIL_WELL_RELEASE_THRESHOLD_FRACTION,
  OIL_WELL_WATER_ACTIVE_RATE_GS,
  oilWellSteadyStats,
} from './oilWellModel';
import { processById, processes, processesConsuming, processesProducing, type ProcPort } from './processes';
import { processPowerProfile } from './powerModel';

let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail === '' ? '' : `：${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const rateOf = (ports: readonly ProcPort[], materialId: string) => ports.find((port) => port.materialId === materialId)?.rate;
const cfg = (attributeLevel: number, lit = false): ManualWorkConfig => ({ attributeLevel, lit });

const raw = recipes.find((recipe) => recipe.id === OIL_WELL_ENTITY_ID);
const rawConverter = raw?.converters?.[0];
check('规范化源数据补回 OilWellCap 非 ElementConverter 天然气', raw?.converters?.length === 1
  && near(rawConverter?.outputs?.find((port: any) => port.materialId === 'Methane')?.rate, OIL_WELL_METHANE_ACTIVE_RATE_GS, 0.001)
  && rawConverter?.outputs?.find((port: any) => port.materialId === 'Methane')?.temperatureC === OIL_WELL_METHANE_TEMPERATURE_C,
raw);
const extractor = readFileSync('scripts/extract-recipes.mjs', 'utf8');
check('重跑提取脚本仍会保留油井天然气补遗与300°C',
  extractor.includes("b.id === 'OilWellCap'")
  && extractor.includes("temperatureC: 300")
  && extractor.includes("天然气：33.33克/秒"));

const oilProcesses = processes.filter((process) => process.entityId === OIL_WELL_ENTITY_ID);
const oilWell = processById.get(OIL_WELL_PROCESS_ID);
check('过程目录只暴露一个油井，储油石不再伪造第二个转换过程', oilProcesses.length === 1
  && oilProcesses[0]?.id === OIL_WELL_PROCESS_ID
  && oilWell?.kind === 'building'
  && oilWell.entityId === OIL_WELL_ENTITY_ID, oilProcesses);
check('油井保留建筑计算语义，但放置入口归入间歇泉菜单', oilWell?.kind === 'building'
  && oilWell.paletteKind === 'geyser');
check('油井活动期物料与铭牌数据来自U59反编译', !!oilWell
  && near(rateOf(oilWell.inputs, 'Water'), OIL_WELL_WATER_ACTIVE_RATE_GS)
  && near(rateOf(oilWell.outputs, 'CrudeOil'), OIL_WELL_CRUDE_OIL_ACTIVE_RATE_GS, 0.001)
  && near(rateOf(oilWell.outputs, 'Methane'), OIL_WELL_METHANE_ACTIVE_RATE_GS, 0.001)
  && oilWell.nameplatePowerConsumedW === OIL_WELL_NAMEPLATE_POWER_W,
oilWell);
check('原油只标最低90°C说明，不会被误锁；天然气固定300°C', !!oilWell
  && oilWell.outputs.find((port) => port.materialId === 'CrudeOil')?.temperatureC == null
  && oilWell.outputs.find((port) => port.materialId === 'Methane')?.temperatureC === OIL_WELL_METHANE_TEMPERATURE_C);

const defaultStats = oilWellSteadyStats(1);
const litStats = oilWellSteadyStats(1.15);
check('默认75%阈值使用真实1800秒增压+135秒泄压，长期占空与物料/功率同步折算',
  OIL_WELL_RELEASE_THRESHOLD_FRACTION === 0.75
  && OIL_WELL_PRESSURIZE_SECONDS === 1800
  && OIL_WELL_RELEASE_BASE_SECONDS === 135
  && near(defaultStats.productionDuty, 40 / 43)
  && near(defaultStats.waterRateGs, 1000 * 40 / 43)
  && near(defaultStats.crudeOilRateGs, OIL_WELL_CRUDE_OIL_ACTIVE_RATE_GS * 40 / 43)
  && near(defaultStats.methaneRateGs, OIL_WELL_METHANE_ACTIVE_RATE_GS * 40 / 43)
  && near(defaultStats.averagePowerW, 240 * 40 / 43)
  && near(defaultStats.laborSecondsPerCycle, 18000 / 430));
check('M0有光只缩短泄压停机，不突破活动期瞬时速率',
  near(litStats.productionDuty, 1.15 / (1.15 + 0.075))
  && litStats.waterRateGs > defaultStats.waterRateGs
  && litStats.waterRateGs < OIL_WELL_WATER_ACTIVE_RATE_GS);

if (oilWell) {
  const base = effectiveManualRecipePorts(oilWell, cfg(0));
  const boosted = effectiveManualRecipePorts(oilWell, cfg(10, true));
  const boostedStats = oilWellSteadyStats(2.15);
  check('油井复用通用人工设置：机械每点+10%、光照+15%',
    near(manualWorkStats(oilWell, cfg(10, true)).efficiencyMultiplier, 2.15)
    && near(rateOf(boosted.inputs, 'Water'), boostedStats.waterRateGs)
    && near(rateOf(boosted.outputs, 'CrudeOil'), boostedStats.crudeOilRateGs, 0.001)
    && near(rateOf(boosted.outputs, 'Methane'), boostedStats.methaneRateGs, 0.001)
    && rateOf(boosted.inputs, 'Water')! < OIL_WELL_WATER_ACTIVE_RATE_GS,
  boosted);
  const power = processPowerProfile(oilWell, {
    kind: 'process', processId: OIL_WELL_PROCESS_ID, recipeIds: [OIL_WELL_PROCESS_ID], manualWork: cfg(0),
  });
  check('油井铭牌仍为240W，周期账本按采油占空折算为223.256W',
    power.consumedW === OIL_WELL_NAMEPLATE_POWER_W
    && power.nameplateConsumedW === OIL_WELL_NAMEPLATE_POWER_W
    && near(power.averageConsumedW, defaultStats.averagePowerW)
    && near(power.activeSecondsPerCycle, 600 * defaultStats.productionDuty),
  power);
  check('默认有效端口与纯稳态公式同源',
    near(rateOf(base.inputs, 'Water'), defaultStats.waterRateGs)
    && near(rateOf(base.outputs, 'CrudeOil'), defaultStats.crudeOilRateGs, 0.001));
}

check('原油/天然气来源与水去处都只暴露唯一油井过程',
  processesProducing('CrudeOil').filter((process) => process.id === OIL_WELL_PROCESS_ID).length === 1
  && processesProducing('Methane').filter((process) => process.id === OIL_WELL_PROCESS_ID).length === 1
  && processesConsuming('Water').filter((process) => process.id === OIL_WELL_PROCESS_ID).length === 1);
check('资料页关系卡同样只有一张油井卡，并使用M0长期稳态值', (() => {
  const cards = producerCards('CrudeOil').filter((card) => card.id === OIL_WELL_ENTITY_ID);
  return cards.length === 1
    && cards[0].kind === 'building'
    && cards[0].name === '油井（储油石）'
    && cards[0].outputs.some((port) => port.id === 'CrudeOil' && port.text.includes('1860.47 kg/周期'));
})(), producerCards('CrudeOil'));
check('天然气资料卡保留300°C，卡片与关系引用均能导航到真实OilWellCap实体', (() => {
  const card = producerCards('Methane').find((candidate) => candidate.id === OIL_WELL_ENTITY_ID);
  const refs = producersOf('Methane').filter((candidate) => candidate.id === OIL_WELL_ENTITY_ID);
  return card?.outputs.some((port) => port.id === 'Methane'
    && port.text.includes('18.6 kg/周期') && port.text.includes('@ 300°C')) === true
    && !!getEntity(card.kind, card.id)
    && refs.length === 1 && refs[0].type === 'building' && !!getEntity(refs[0].type, refs[0].id);
})(), { cards: producerCards('Methane'), refs: producersOf('Methane') });
check('油井建筑详情卡也使用同一长期稳态过程，而非活动期满速转换器', (() => {
  if (!raw) return false;
  const cards = buildingCards(raw);
  const waterUses = consumerCards('Water').filter((card) => card.id === OIL_WELL_ENTITY_ID);
  return cards.length === 1
    && cards[0].inputs.some((port) => port.id === 'Water' && port.text.includes('558.14 kg/周期'))
    && waterUses.length === 1;
})(), raw ? buildingCards(raw) : raw);

console.log(failures === 0 ? '\n油井稳态数据 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
