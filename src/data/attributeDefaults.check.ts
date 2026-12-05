// 复制人工作属性统一默认值回归：node --import tsx src/data/attributeDefaults.check.ts
import {
  DEFAULT_WORKER_ATTRIBUTE_LEVEL,
  MAX_WORKER_ATTRIBUTE_LEVEL,
} from './attributeDefaults';
import { DEFAULT_CRITTER_CONFIG } from './critterModel';
import {
  DEFAULT_GENERATOR_TUNE_CONFIG,
  DEFAULT_POWER_CONTROL_STATION_CONFIG,
  normalizeGeneratorTuneConfig,
  normalizePowerControlStationConfig,
} from './generatorTuneModel';
import {
  DEFAULT_FARM_STATION_CONFIG,
  normalizeFarmStationConfig,
} from './farmStationModel';
import { normalizeManualWorkConfig } from './manualFabricatorModel';
import { normalizeRancherHusbandry } from './ranchLaborModel';
import { normalizeResearchWorkConfig } from './researchModel';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};

check('属性最大值为 40，统一默认值取一半 20',
  MAX_WORKER_ATTRIBUTE_LEVEL === 40
  && DEFAULT_WORKER_ATTRIBUTE_LEVEL === MAX_WORKER_ATTRIBUTE_LEVEL / 2
  && DEFAULT_WORKER_ATTRIBUTE_LEVEL === 20);

const defaults = {
  manualMachinery: normalizeManualWorkConfig('RockCrusher').attributeLevel,
  manualCooking: normalizeManualWorkConfig('CookingStation').attributeLevel,
  researchScience: normalizeResearchWorkConfig().attributeLevel,
  ranchHusbandry: normalizeRancherHusbandry(),
  critterHusbandry: DEFAULT_CRITTER_CONFIG.rancherHusbandry,
  tuneMachinery: normalizeGeneratorTuneConfig().tunerMachinery,
  tuneConfigMachinery: DEFAULT_GENERATOR_TUNE_CONFIG.tunerMachinery,
  powerStationMachinery: normalizePowerControlStationConfig().makerMachinery,
  powerStationConfigMachinery: DEFAULT_POWER_CONTROL_STATION_CONFIG.makerMachinery,
  farmStationMachinery: normalizeFarmStationConfig().makerMachinery,
  farmStationConfigMachinery: DEFAULT_FARM_STATION_CONFIG.makerMachinery,
};
check('全部工作属性入口缺省为 20',
  Object.values(defaults).every((value) => value === DEFAULT_WORKER_ATTRIBUTE_LEVEL), defaults);

const explicitZeros = [
  normalizeManualWorkConfig('RockCrusher', { attributeLevel: 0 }).attributeLevel,
  normalizeResearchWorkConfig({ attributeLevel: 0 }).attributeLevel,
  normalizeRancherHusbandry(0),
  normalizeGeneratorTuneConfig({ tunerMachinery: 0 }).tunerMachinery,
  normalizePowerControlStationConfig({ makerMachinery: 0 }).makerMachinery,
  normalizeFarmStationConfig({ makerMachinery: 0 }).makerMachinery,
];
check('用户明确填写 0 时仍保持 0', explicitZeros.every((value) => value === 0), explicitZeros);

console.log(failures === 0 ? '\n工作属性默认值检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
