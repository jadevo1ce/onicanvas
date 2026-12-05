import { flowLabel, nameOf, perCycleLabel } from '../data/database';
import {
  manualWorkAttributeLabel,
  manualWorkProfileOf,
  manualWorkUnitLabel,
} from '../data/manualFabricatorModel';
import { formatEnergyKJPerCycle, processPowerProfile } from '../data/powerModel';
import { processById } from '../data/processes';
import { itemMaterialDisplayName } from '../data/itemMaterialDisplay';
import { presentDiagnostic } from '../diagnostics/presentDiagnostic';
import type { AppDiagnostic } from '../diagnostics/types';
import burgerFixture from '../solver/fixtures/incremental-two-burgers.canvas.json';
import { i18n, initializeI18n } from './index';

let failures = 0;

function check(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`✅ ${label}`);
    return;
  }
  failures += 1;
  console.error(`❌ ${label}${detail ? `：${detail}` : ''}`);
}

function materialIdsIn(value: unknown, result = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) materialIdsIn(item, result);
    return result;
  }
  if (value == null || typeof value !== 'object') return result;
  const record = value as Record<string, unknown>;
  if (record.kind === 'material' && typeof record.materialId === 'string') {
    result.add(record.materialId);
  }
  for (const child of Object.values(record)) materialIdsIn(child, result);
  return result;
}

const burgerFixtureEnglishNames: Readonly<Record<string, string>> = {
  Brine: 'Brine',
  BrineIce: 'Brine Ice',
  Burger: 'Frost Burger',
  Carbon: 'Coal',
  ColdWheatBread: 'Frost Bun',
  ColdWheatSeed: 'Sleet Wheat Grain',
  CookedMeat: 'Barbeque',
  DewDrip: 'Dewdrip',
  DinosaurMeat: 'Tough Meat',
  Dirt: 'Dirt',
  EggShell: 'Egg Shell',
  FeatherFabric: 'Feather Fiber',
  ForestTree: 'Arbor Tree',
  HatchVeggieEgg: 'Sage Hatch Egg',
  Lettuce: 'Lettuce',
  Meat: 'Meat',
  Milk: 'Brackene',
  RaptorEgg: 'Rhex Egg',
  Salt: 'Salt',
  SaltWater: 'Salt Water',
  SmokedDinosaurMeat: 'Tender Brisket',
  SquirrelEgg: 'Pip Egg',
  Water: 'Water',
  WoodLog: 'Wood',
};

await initializeI18n();
await i18n.changeLanguage('en');

const machineryProfile = manualWorkProfileOf('RockCrusher');
const compostProfile = manualWorkProfileOf('Compost');
const researchProfile = manualWorkProfileOf('ResearchCenter');
const thermoAquatuner = processById.get('b:LiquidConditioner#heatTransfer');
const oilWell = processById.get('g:OilWell');
const geotunedGeyser = processById.get('g:hot_water');
const thermoAquatunerData = {
  kind: 'process' as const,
  processId: 'b:LiquidConditioner#heatTransfer',
  heatTransfer: { coolantId: 'Water', flowKgS: 10 },
};

const integerDiagnostic: AppDiagnostic = {
  id: 'i18n-integer',
  code: 'solver.integer-infeasible',
  source: 'solver',
  severity: 'error',
  blocking: true,
  subjects: [],
  evidence: [],
  remedies: [],
};

check('英文模式使用官方物质名称', nameOf('ContaminatedOxygen') === 'Polluted Oxygen', nameOf('ContaminatedOxygen'));
const burgerFixtureMaterialIds = [...materialIdsIn(burgerFixture)].sort();
const uncoveredBurgerFixtureIds = burgerFixtureMaterialIds.filter((id) => !(id in burgerFixtureEnglishNames));
const mismatchedBurgerFixtureNames = burgerFixtureMaterialIds
  .filter((id) => burgerFixtureEnglishNames[id] !== nameOf(id))
  .map((id) => `${id}: ${nameOf(id)} != ${burgerFixtureEnglishNames[id]}`);
check('冰霜汉堡增量夹具物质 ID 全部纳入官方英文展示审计', uncoveredBurgerFixtureIds.length === 0, uncoveredBurgerFixtureIds.join(', '));
check('冰霜汉堡增量夹具不显示内部物质 ID', mismatchedBurgerFixtureNames.length === 0, mismatchedBurgerFixtureNames.join('; '));
check('英文模式覆盖故事特质建筑', nameOf('FossilDig') === 'Ancient Specimen', nameOf('FossilDig'));
check('英文模式覆盖地热热泵实体', nameOf('GeothermalControllerEntity') === 'Geothermal Heat Pump', nameOf('GeothermalControllerEntity'));
check('英文模式使用 cycle 流量单位', flowLabel('Water', 1000 / 600) === '1 kg/cycle', flowLabel('Water', 1000 / 600));
check('英文模式翻译每驱动后缀', flowLabel('Water', 1000 / 600, ' · 每份驱动') === '1 kg/cycle · per driver', flowLabel('Water', 1000 / 600, ' · 每份驱动'));
check('英文模式翻译默认质量流量', perCycleLabel(1000 / 600) === '1 kg/cycle', perCycleLabel(1000 / 600));
check('英文模式翻译周期电量单位', formatEnergyKJPerCycle(1200) === '1.2 MJ/cycle', formatEnergyKJPerCycle(1200));
check('英文模式使用 ONI 官方工作属性名', !!machineryProfile && manualWorkAttributeLabel(machineryProfile) === 'Machinery', machineryProfile && manualWorkAttributeLabel(machineryProfile));
check('英文模式翻译特殊工作单位', !!compostProfile && !!researchProfile
  && manualWorkUnitLabel(compostProfile) === 'compost flip'
  && manualWorkUnitLabel(researchProfile) === 'research point');
const thermoAquatunerDetailEn = thermoAquatuner
  ? processPowerProfile(thermoAquatuner, thermoAquatunerData).detail
  : undefined;
check('英文模式翻译动态功率说明并使用官方建筑名', thermoAquatunerDetailEn === 'Cycle-average power at the current flow rate; nameplate draw while the Thermo Aquatuner is running: 1.2 kW', thermoAquatunerDetailEn);
const oilWellDetailEn = oilWell ? processPowerProfile(oilWell).detail : undefined;
check('英文模式的油井说明使用官方物质名', oilWellDetailEn?.includes('extracting Crude Oil') === true, oilWellDetailEn);
const geotunerDetailEn = geotunedGeyser
  ? processPowerProfile(geotunedGeyser, {
      kind: 'process', processId: geotunedGeyser.id, recipeIds: [geotunedGeyser.id],
      geyser: { mode: 'quick', tuners: 2, eruptionPct: 0.5, yearPct: 0.6 },
    }).detail
  : undefined;
check('英文模式的地质调谐仪说明正确复数化', geotunerDetailEn?.startsWith('2 Geotuners each draw 120 W') === true, geotunerDetailEn);
check('英文模式翻译植物生长度名称', itemMaterialDisplayName('ColdWheat') === 'Sleet Wheat Growth', itemMaterialDisplayName('ColdWheat'));
check('英文模式翻译结构化诊断', presentDiagnostic(integerDiagnostic, []).title === 'Whole Counts Cannot Meet Current Supply and Demand', presentDiagnostic(integerDiagnostic, []).title);

await i18n.changeLanguage('zh-CN');

check('中文模式保留官方中文物质名称', nameOf('ContaminatedOxygen') === '污染氧', nameOf('ContaminatedOxygen'));
check('中文模式不改动夹具的持久化 ID 与原中文名', nameOf('HatchVeggieEgg') === '草质哈奇蛋', nameOf('HatchVeggieEgg'));
check('中文模式保留故事特质建筑名称', nameOf('FossilDig') === '远古标本', nameOf('FossilDig'));
check('中文模式保持原流量单位', flowLabel('Water', 1000 / 600) === '1 kg/周期', flowLabel('Water', 1000 / 600));
check('中文模式保持周期电量单位', formatEnergyKJPerCycle(1200) === '1.2 MJ/周期', formatEnergyKJPerCycle(1200));
check('中文模式保持工作属性与特殊单位', !!machineryProfile && !!compostProfile
  && manualWorkAttributeLabel(machineryProfile) === '机械'
  && manualWorkUnitLabel(compostProfile) === '次翻堆');
const thermoAquatunerDetailZhCN = thermoAquatuner
  ? processPowerProfile(thermoAquatuner, thermoAquatunerData).detail
  : undefined;
check('中文模式保持原动态功率说明', thermoAquatunerDetailZhCN === '按当前流量折算的周期平均功率；设备运行时铭牌 1.2 kW', thermoAquatunerDetailZhCN);
const geotunerDetailZhCN = geotunedGeyser
  ? processPowerProfile(geotunedGeyser, {
      kind: 'process', processId: geotunedGeyser.id, recipeIds: [geotunedGeyser.id],
      geyser: { mode: 'quick', tuners: 2, eruptionPct: 0.5, yearPct: 0.6 },
    }).detail
  : undefined;
check('中文模式保持地质调谐仪说明', geotunerDetailZhCN?.startsWith('2 台地质调谐仪') === true, geotunerDetailZhCN);
check('中文模式保持植物生长度名称', itemMaterialDisplayName('ColdWheat') === '冰霜小麦生长度', itemMaterialDisplayName('ColdWheat'));
check('中文模式保持结构化诊断', presentDiagnostic(integerDiagnostic, []).title === '整数数量无法满足当前供需', presentDiagnostic(integerDiagnostic, []).title);

if (failures > 0) process.exitCode = 1;
else console.log('\n多语言动态名称与单位检查全部通过 ✅');
