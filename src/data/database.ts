import { decimalSource, isDecimalText, checkedQuantities } from 'rattle-flow-engine';
import { u60IconPath } from './u60IconPaths';
import { U60_RECREATION } from './u60Recreation';
// 数据库统一数据层：加载全部 ONI 数据 + 构建「转换为/用于」关系图 + 查询。
import materialsRaw from './oni/materials.json';
import recipeData from './oni/recipes.json';
import crittersRaw from './oni/critters.json';
import plantsRaw from './oni/plants.json';
import namesRaw from './oni/names.json';
import foodsRaw from './oni/foods.json';
import geysersRaw from './oni/geysers.json';
import equipmentRaw from './oni/equipment.json';
import diseasesRaw from './oni/diseases.json';
import materialClassesRaw from './oni/material-classes.json';
import roomsRaw from './oni/rooms.json';
import duplicantsRaw from './oni/duplicants.json';
import { isLiveCritter, liveMassOf, liveUnitWordOf, liveByEntity, liveById } from './liveCritter';
import {
  FARM_STATION_TOOLS_MATERIAL_ID,
  FARM_STATION_TOOLS_MATERIAL_NAME,
  SPACE_TREE_NECTAR_FEED_ID,
  SPACE_TREE_NECTAR_FEED_NAME,
} from './specialMaterials';
import { HIGH_ENERGY_PARTICLE_ID, HIGH_ENERGY_PARTICLE_NAME } from './radboltModel';
import { catalogCountedItemMassKg } from './itemUnitModel';
import { ITEM_PHASE_ITEM_IDS, itemPrimaryElementSpecs, type ItemPrimaryElementSpec } from './itemPhaseModel';
import { ALGAE_HABITAT_ID, algaeHabitatPorts } from './algaeHabitatModel';
import {
  COMPOST_BUILDING_ID,
  compostInputMaterials,
  compostInputs,
  compostSourceMaterialId,
  compostSteadyStats,
} from './compostModel';
import type { FlowUnit, GeyserConfig, GeyserConfigMode, GeyserRateInputMode } from '../types';
import { divideRational } from '../explain/core/rational';
import { expandCategoryInputPorts } from './materialCategoryModel';
import {
  RESEARCH_POINT_IDS,
  RESEARCH_POINT_MATERIALS,
  researchPointMaterialOf,
} from './researchModel';
import {
  OIL_WELL_ENTITY_ID,
  OIL_WELL_RESERVOIR_ID,
  oilWellSteadyStats,
} from './oilWellModel';
import {
  ELECTROBANK_PROCESS_SPECS,
  electrobankProcessOutputs,
  type ElectrobankProcessSpec,
} from './electrobankModel';
import { roundNumber } from '../utils/numberRounding';
import { isPublicMaterialId } from './materialAvailability';
import { VIRTUAL_RESOURCE_SPECS, virtualResourceOf } from './virtualResources';
import { unstablePhaseChangeDirection } from './phaseChange';
import { naturalCellVolatilizationRatio } from './volatilizationModel';
import { GARNISH_MATERIALS, isGramDisplayMaterial } from './minionGarnishModel';
import { isTestMaterialId } from './testNodes';
import { rocketTravelMaterialOf } from './rocketTravelMaterials.mjs';
import { isRocketTravelMaterialId, rocketEngineIdFromProcessId } from './rocketIdentity';
import { activeLocale, type SupportedLocale } from '../i18n';
import { officialGameName } from '../i18n/game';

const divideSource = checkedQuantities.divideRational;

/* eslint-disable @typescript-eslint/no-explicit-any */
const syntheticMaterials = [
  ...GARNISH_MATERIALS,
  { id: HIGH_ENERGY_PARTICLE_ID, name: HIGH_ENERGY_PARTICLE_NAME, nameEn: 'Radbolt', category: 'other', unit: 'count' },
  { id: FARM_STATION_TOOLS_MATERIAL_ID, name: FARM_STATION_TOOLS_MATERIAL_NAME, nameEn: 'Micronutrient Fertilizer', category: 'other', unit: 'count' },
  ...RESEARCH_POINT_MATERIALS,
  ...VIRTUAL_RESOURCE_SPECS.map(({ id, name, nameEn }) => ({
    id,
    name,
    nameEn,
    category: 'other',
    unit: 'count',
  })),
];
export const materials = [
  ...(materialsRaw as any[]).filter((material) => isPublicMaterialId(material.id)),
  ...syntheticMaterials.filter((m) => isPublicMaterialId(m.id)
    && !(materialsRaw as any[]).some((raw) => raw.id === m.id)),
] as any[];
export const recipes = recipeData.recipes as any[];
export const complexRecipes = ((recipeData as any).complexRecipes as any[]) || [];
// 蚋虱(Mosquito)：DLC5、不可牧养、dump 被过滤 → 这里按反编译值手补(MosquitoConfig/Tuning)。
//  无食谱(不吃)、无死亡掉落、靠叮咬复制人/小动物繁殖；叮咬按普通次数资源结算。
//  寿命10/幼体5/成年5/繁殖4.5/蛋 MosquitoEgg(1kg,壳比0.5→0.5kg石灰)/孵化2/占地TIER1(4格)/装饰惩罚。
const MOSQUITO_EXTRA = {
  id: 'Mosquito', name: '蚋虱', nameEn: 'Mosquito', species: 'MOSQUITO', desc: '', descEn: '', animName: 'mosquito',
  lifespanCycles: 10, maxAgeCycles: 10, babyGrowthCycles: 5, adultCycles: 5, growthTimeCycles: 0,
  fertileCycles: 4.5, reproduction: 'Mosquito Egg, 2 cycle incubation',
  eggId: 'MosquitoEgg', eggMassKg: 1, eggShellRatio: 0.5, incubationCycles: 2,
  eggChances: [{ egg: 'MosquitoEgg', weight: 1 }],
  diet: [], drops: [], output: null, shear: null,
  spaceTiles: 4, spaceRequired: 4, decorVal: -10, decorRange: 1,
  calorieLossPerSec: 0, caloriesPerCycle: 0, maxCaloriesKcal: 0, maxPoopKG: 0, minCaloriesBeforePooping: 0,
  unfedDepleteCycles: null, unfedSurvivalTameCycles: null,
  tempLivableC: null, tempComfortC: [5, 65], tempLethalC: [0, 75], lightNeeded: false, atmosphere: null,
  ranchable: false, // 不可牧养 → 永远野生(面板强制野生、隐藏喂食/梳理)
};
const BEE_DESC = '辐射蜂是一种有敌意的小动物，在放射性环境中生长。它们会为辐射蜂巢收集铀矿以产生浓缩铀。';
const BEE_EXTRA = {
  id: 'Bee', name: '辐射蜂', nameEn: 'Beeta', species: 'BEETA', desc: BEE_DESC, descEn: '', animName: 'bee_build_kanim',
  lifespanCycles: 5, maxAgeCycles: 5, babyGrowthCycles: 2, adultCycles: 5, growthTimeCycles: 0,
  fertileCycles: 0, reproduction: '', eggId: '', eggMassKg: 0, eggShellRatio: 0, incubationCycles: 0, eggChances: [],
  diet: [], drops: [{ id: 'NuclearWaste', amount: 1 }], output: null, shear: null,
  spaceTiles: 4, spaceRequired: 4, decorVal: 30, decorRange: 5,
  calorieLossPerSec: 0, caloriesPerCycle: 0, maxCaloriesKcal: 0, maxPoopKG: 0, minCaloriesBeforePooping: 0,
  unfedDepleteCycles: null, unfedSurvivalTameCycles: null,
  tempLivableC: null, tempComfortC: null, tempLethalC: null, lightNeeded: false, atmosphere: null,
  ranchable: false,
};
const BEE_BABY_EXTRA = {
  ...BEE_EXTRA,
  id: 'BeeBaby', name: '辐射蜂幼虫', nameEn: 'Beetiny', desc: '辐射蜂的幼虫阶段，通常在蜂巢附近成长为辐射蜂。', animName: 'baby_blarva_kanim',
  lifespanCycles: 2, maxAgeCycles: 2, babyGrowthCycles: 2, adultCycles: 0, decorVal: 15, decorRange: 3,
};
const BEE_HIVE_EXTRA = {
  id: 'BeeHive', name: '辐射蜂巢', nameEn: 'Beeta Hive', species: 'BEETA', desc: '由辐射蜂制成的巢。当被辐射蜂使用时，将铀矿转化为浓缩铀。', descEn: '', animName: 'beehive_kanim',
  lifespanCycles: 0, maxAgeCycles: 0, babyGrowthCycles: 0, adultCycles: 0, growthTimeCycles: 0,
  fertileCycles: 0, reproduction: '', eggId: '', eggMassKg: 0, eggShellRatio: 0, incubationCycles: 0, eggChances: [],
  diet: [], drops: [{ id: 'NuclearWaste', amount: 5 }], output: null, shear: null,
  spaceTiles: 0, spaceRequired: 0, decorVal: 5, decorRange: 1,
  calorieLossPerSec: 0, caloriesPerCycle: 0, maxCaloriesKcal: 0, maxPoopKG: 0, minCaloriesBeforePooping: 0,
  unfedDepleteCycles: null, unfedSurvivalTameCycles: null,
  tempLivableC: null, tempComfortC: null, tempLethalC: null, lightNeeded: false, atmosphere: null,
  ranchable: false,
};
const GLOM_EXTRA = {
  id: 'Glom', name: '疫病章鱼', nameEn: 'Morb', species: 'GLOM', desc: '疫病章鱼会周期性喷出带菌的污染氧。', descEn: '', animName: 'glom_kanim',
  lifespanCycles: 0, maxAgeCycles: 0, babyGrowthCycles: 0, adultCycles: 0, growthTimeCycles: 0,
  fertileCycles: 0, reproduction: '', eggId: '', eggMassKg: 0, eggShellRatio: 0, incubationCycles: 0, eggChances: [],
  diet: [], drops: [{ id: 'ContaminatedOxygen', amount: 3 }], output: null, shear: null,
  spaceTiles: 0, spaceRequired: 0, decorVal: 10, decorRange: 1,
  calorieLossPerSec: 0, caloriesPerCycle: 0, maxCaloriesKcal: 0, maxPoopKG: 0, minCaloriesBeforePooping: 0,
  unfedDepleteCycles: null, unfedSurvivalTameCycles: null,
  tempLivableC: '30 to 100', tempComfortC: [30, 100], tempLethalC: [0, 200], lightNeeded: false, atmosphere: null,
  ranchable: false,
};
const EXTRA_CRITTERS = [MOSQUITO_EXTRA, BEE_EXTRA, BEE_BABY_EXTRA, BEE_HIVE_EXTRA, GLOM_EXTRA];
export const critters = [
  ...(crittersRaw as any[]),
  ...EXTRA_CRITTERS.filter((extra) => !(crittersRaw as any[]).some((c) => c.id === extra.id)),
] as any[];
const OXY_CORAL_EXTRA = {
  id: 'OxyCoral',
  name: '烟囱珊瑚',
  nameEn: 'Flue Coral',
  species: 'OXYCORAL',
  desc: '烟囱珊瑚是一种水生生物，使用光照产出氧气。由于体积较大，只能种在宽液培砖中。',
  descEn: 'Flue Corals are aquatic organisms that use Light to produce Oxygen. Due to their size, they can only be planted in a Wide Hydroponic Farm.',
  animName: 'thalassaire_coral_kanim',
  lifespanCycles: null,
  tempLivableC: '25 to 45',
  reproduction: null,
  decor: 15,
  decorRange: 2,
  spaceTiles: null,
  growthTimeCycles: null,
  lightNeeded: '>=2500 lux',
  atmosphere: 'Water, Salt Water, Polluted Water, Brine, Polluted Brine',
  seedId: 'OxyCoralSeed',
  irrigation: [{ element: 'SaltWater', rate_g_s: 1000 / 30, store: false }],
  fertilization: [{ element: 'Lime', rate_g_s: 1000 / 120, store: false }],
  gasConsumption: null,
  produces: null,
  seedOnHarvest: false,
  allowMutation: false,
  allowPollination: false,
  special: 'oxyCoral',
};
const OXYFERN_EXTRA = {
  id: 'Oxyfern',
  name: '氧齿蕨',
  nameEn: 'Oxyfern',
  species: 'OXYFERN',
  desc: '氧齿蕨会吸收二氧化碳并释放氧气。',
  descEn: 'Oxyferns absorb Carbon Dioxide and exude breathable Oxygen.',
  animName: 'oxyfern_kanim',
  lifespanCycles: null,
  tempLivableC: '0 to 40',
  reproduction: null,
  decor: 15,
  decorRange: 2,
  spaceTiles: null,
  growthTimeCycles: null,
  lightNeeded: null,
  atmosphere: 'Carbon Dioxide, Oxygen, Polluted Oxygen; pressure 0.025 kg to 10 kg',
  seedId: 'OxyfernSeed',
  irrigation: [{ element: 'Water', rate_g_s: 19000 / 600, store: false }],
  fertilization: [{ element: 'Dirt', rate_g_s: 4000 / 600, store: false }],
  gasConsumption: [{ element: 'CarbonDioxide', rate_g_s: 0.625 }],
  produces: null,
  seedOnHarvest: false,
  allowMutation: false,
  allowPollination: false,
  special: 'oxyfern',
};
const WHEEZEWORT_EXTRA = {
  id: 'ColdBreather',
  name: '冰息萝卜',
  nameEn: 'Wheezewort',
  species: 'COLDBREATHER',
  desc: '冰息萝卜会吸入周围气体并将其降温后排出，删除环境热量。',
  descEn: 'Wheezeworts absorb nearby gas and expel it colder, deleting heat from the environment.',
  animName: 'coldbreather_kanim',
  lifespanCycles: null,
  tempLivableC: '-60 to 95',
  reproduction: null,
  decor: 15,
  decorRange: 2,
  spaceTiles: null,
  growthTimeCycles: null,
  lightNeeded: null,
  atmosphere: 'Any non-vacuum gas',
  seedId: 'ColdBreatherSeed',
  irrigation: [],
  fertilization: [{ element: 'Phosphorite', rate_g_s: 4000 / 600, store: false }],
  gasConsumption: null,
  produces: null,
  seedOnHarvest: false,
  allowMutation: false,
  allowFarmStation: false,
  allowPollination: false,
  special: 'wheezewort',
};
// 漫殖藤主干(VineMother)不是普通 Crop：主干生成最多 24 根隐藏 VineBranch，
// 每根藤蔓独立产漫花果/植物外壳/种子，因此通用 prefab dump 不会把它导入 plants.json。
// 这里登记主干的可检索资料；实际枝条稳态由 plantModel 的专属模型计算。
const VINE_MOTHER_EXTRA = {
  id: 'VineMother',
  name: '漫殖藤主干',
  nameEn: 'Ovagro Node',
  species: 'VINEMOTHER',
  desc: '单个漫殖藤主干可在用水量不变的情况下维持多条产出漫花果的漫殖藤。',
  descEn: 'An Ovagro Node supports multiple fruiting vines without increasing its Water requirement.',
  animName: 'vine_mother_kanim',
  lifespanCycles: null,
  tempLivableC: '0 to 105',
  tempComfortC: '25 to 45',
  reproduction: null,
  decor: 15,
  decorRange: 2,
  spaceTiles: null,
  growthTimeCycles: 3,
  lightNeeded: null,
  atmosphere: 'Oxygen / Polluted Oxygen / Carbon Dioxide; pressure ignored',
  seedId: 'VineMotherSeed',
  irrigation: [{ element: 'Water', rate_g_s: 150, store: false }],
  fertilization: [],
  gasConsumption: null,
  produces: {
    cropId: 'VineFruit',
    numProduced: 1,
    cropDuration_s: 1800,
    renewable: true,
  },
  seedOnHarvest: true,
  seedDropChanceMultiplier: 1 / 6,
  plantFiberKg: 6,
  maxBranches: 24,
  allowMutation: false,
  special: 'vineMother',
};
const EXTRA_PLANTS = [OXY_CORAL_EXTRA, OXYFERN_EXTRA, WHEEZEWORT_EXTRA, VINE_MOTHER_EXTRA];
const PLANT_OVERRIDES: Record<string, any> = {
  BlueGrass: {
    // Decompiled BlueGrassConfig/BlueGrass:
    // ElementConsumer CarbonDioxide 0.002 kg/s when replanted, 0.0005 kg/s wild.
    gasConsumption: [{ element: 'CarbonDioxide', rate_g_s: 2, wildRate_g_s: 0.5, store: false }],
  },
  Dinofern: {
    // Decompiled DinofernConfig/Dinofern:
    // ElementConsumer ChlorineGas 0.09 kg/s when replanted, 0.0225 kg/s wild.
    gasConsumption: [{ element: 'ChlorineGas', rate_g_s: 90, wildRate_g_s: 22.5, store: false }],
    allowMutation: false,
    allowFarmStation: false,
  },
  FilterPlant: {
    // Deprecated Hydrocactus, but it is still in our plant library:
    // decompiled FilterPlantConfig consumes Oxygen 1/120 kg/s regardless of wild/replanted state.
    gasConsumption: [{ element: 'Oxygen', rate_g_s: 1000 / 120, wildRate_g_s: 1000 / 120, store: false }],
  },
  SaltPlant: {
    // Decompiled SaltPlantConfig/SaltPlant:
    // ElementConsumer ChlorineGas 0.006 kg/s; no replanted-rate adjustment.
    gasConsumption: [{ element: 'ChlorineGas', rate_g_s: 6, wildRate_g_s: 6, store: false }],
  },
};
export const plants = [
  ...(plantsRaw as any[]).map((p) => ({ ...p, ...(PLANT_OVERRIDES[p.id] ?? {}) })),
  ...EXTRA_PLANTS.filter((extra) => !(plantsRaw as any[]).some((p) => p.id === extra.id)),
] as any[];
export const visiblePlants = plants.filter((p) => !p.hidden);
/** 游戏 FoodInfo 全集：包含拟种、硬肉等不可直接食用但会腐烂的 0 kcal 原料。 */
export const foodInfos = foodsRaw as any[];
/** 可直接供复制人/试验体 52B 食用的正热量食物。 */
export const foods = foodInfos.filter((food) => typeof food.calories === 'number' && food.calories > 0);
export const geysers = geysersRaw as any[];
export const equipment = equipmentRaw as any[];
export const diseases = diseasesRaw as any[];
export const materialClasses = (materialClassesRaw as any[])
  .map((materialClass) => ({
    ...materialClass,
    materials: (materialClass.materials ?? []).filter((material: { id: string }) => isPublicMaterialId(material.id)),
  }))
  .filter((materialClass) => materialClass.materials.length > 0);
export const rooms = roomsRaw as any[];
export const duplicants = duplicantsRaw as any[];

export type EntityType = 'element' | 'building' | 'critter' | 'plant' | 'food' | 'geyser' | 'equipment' | 'disease' | 'materialClass' | 'room' | 'duplicant';

// 名称索引（合成物：电力/热量/食物 + 仿生人移动电源/齿轮膏，均非游戏元素，手动登记）
const nameIndex: Record<string, string> = {
  Power: '电力', Heat: '热量', Food: '食物',
  SapTree: '试验体52B',
  OxyCoral: '烟囱珊瑚', OxyCoralSeed: '烟囱珊瑚种子',
  Oxyfern: '氧齿蕨', OxyfernSeed: '氧齿蕨种子',
  ColdBreather: '冰息萝卜', ColdBreatherSeed: '冰息萝卜种子',
  Electrobank: '复用移动电源', EmptyElectrobank: '空的复用移动电源',
  DisposableElectrobank_RawMetal: '金属移动电源', DisposableElectrobank_UraniumOre: '铀矿移动电源',
  LubricationStick: '齿轮膏', TallowLubricationStick: '动物油脂齿轮膏',
  [HIGH_ENERGY_PARTICLE_ID]: HIGH_ENERGY_PARTICLE_NAME,
};
const englishNameIndex: Record<string, string> = {
  Power: 'Power', Heat: 'Heat', Food: 'Food',
  SapTree: 'Experiment 52B',
  OxyCoral: 'Oxyfern Coral', OxyCoralSeed: 'Oxyfern Coral Seed',
  Oxyfern: 'Oxyfern', OxyfernSeed: 'Oxyfern Seed',
  ColdBreather: 'Wheezewort', ColdBreatherSeed: 'Wheezewort Seed',
  Electrobank: 'Reusable Eco Power Bank', EmptyElectrobank: 'Empty Reusable Eco Power Bank',
  DisposableElectrobank_RawMetal: 'Metal Power Bank', DisposableElectrobank_UraniumOre: 'Uranium Ore Power Bank',
  LubricationStick: 'Gear Balm', TallowLubricationStick: 'Tallow Gear Balm',
  [HIGH_ENERGY_PARTICLE_ID]: 'Radbolt',
  [FARM_STATION_TOOLS_MATERIAL_ID]: 'Micronutrient Fertilizer',
  [SPACE_TREE_NECTAR_FEED_ID]: 'Bonbon Tree Direct Feeding',
};
for (const m of materials) nameIndex[m.id] = m.name;
for (const m of (recipeData.extraMaterials as any[]) || []) nameIndex[m.id] = m.name;
for (const m of compostInputMaterials) nameIndex[m.id] = m.name;
for (const r of recipes) nameIndex[r.id] = r.name;
for (const c of critters) nameIndex[c.id] = c.name;
for (const p of plants) nameIndex[p.id] = p.name;
for (const f of foods) nameIndex[f.id] = f.name;
for (const g of geysers) nameIndex[g.id] = g.name;
for (const e of equipment) nameIndex[e.id] = e.name;
for (const m of materialClasses) nameIndex[m.id] = m.name;
for (const r of rooms) nameIndex[r.id] = r.name;
for (const collection of [materials, (recipeData.extraMaterials as any[]) || [], recipes, critters, plants, foods, geysers, equipment, materialClasses, rooms, diseasesRaw as any[], duplicantsRaw as any[]]) {
  for (const entry of collection as any[]) {
    if (entry?.id && entry?.nameEn) englishNameIndex[entry.id] = entry.nameEn;
  }
}
for (const spec of RESEARCH_POINT_MATERIALS) englishNameIndex[spec.id] = spec.nameEn;
for (const spec of VIRTUAL_RESOURCE_SPECS) englishNameIndex[spec.id] = spec.nameEn;
// Story-trait facilities are not recipe fabricators, so they are absent from the
// generated recipe-name domain even though Klei ships official building names.
englishNameIndex.FossilDig = 'Ancient Specimen';
englishNameIndex.GeothermalController = 'Geothermal Heat Pump';
englishNameIndex.GeothermalControllerEntity = 'Geothermal Heat Pump';
// 综合名称表（食物/物品/标签…），按规范化 id 兜底
const extraNames = namesRaw as Record<string, string>;
const normId = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const nameOf = (id: string): string => {
  if (!id) return '';
  const english = activeLocale() === 'en';
  const travel = rocketTravelMaterialOf(id);
  if (travel) return english ? travel.nameEn : travel.name;
  const rocketEngineId = rocketEngineIdFromProcessId(id);
  if (rocketEngineId) return nameOf(rocketEngineId);
  if (isTestMaterialId(id)) return english ? 'Test Material' : '测试物质';
  const virtualResource = virtualResourceOf(id);
  if (virtualResource) return english ? virtualResource.nameEn : virtualResource.name;
  if (id === 'Butterfly') return english ? 'Mimika' : '拟蛾';
  const live = liveById(id);
  if (live) {
    const liveName = officialGameName(live.entityId, { domain: 'critters' })
      ?? englishNameIndex[live.entityId]
      ?? live.name;
    return english ? `Live ${liveName}` : `活体${live.name}`;
  }
  if (id === SPACE_TREE_NECTAR_FEED_ID) return english ? englishNameIndex[id] : SPACE_TREE_NECTAR_FEED_NAME;
  if (Object.values(U60_RECREATION).some((spec) => spec.entityId === id)) return officialGameName(id) ?? id;
  if (english) return officialGameName(id) ?? englishNameIndex[id] ?? id;
  return nameIndex[id] || extraNames[normId(id)] || id;
};
export const iconUrl = (id: string): string => {
  if (isRocketTravelMaterialId(id)) return '/oni-icons/ui/starmap/hex.png';
  const rocketEngineId = rocketEngineIdFromProcessId(id);
  if (rocketEngineId) return `/oni-icons/${rocketEngineId}.png`;
  const virtualResource = virtualResourceOf(id);
  if (virtualResource) return u60IconPath(virtualResource.iconEntityId) ?? `/oni-icons/${virtualResource.iconEntityId}.png`;
  const researchPoint = researchPointMaterialOf(id);
  if (researchPoint) return `/oni-icons/${researchPoint.iconAssetId}.png`;
  // “糖心树直饮”是海豹直接从树内花蜜储量取食的计算抽象，不是独立掉落物；
  // 复用糖心树本体图标，避免画布物质节点回退成纯文字。
  if (id === SPACE_TREE_NECTAR_FEED_ID) return '/oni-icons/SpaceTree.png';
  if (id === 'LiveGlom') return '/oni-icons/Glom.png';
  if (id === 'LiveBeeHive') return '/oni-icons/BeeHive.png';
  return u60IconPath(id) ?? `/oni-icons/${compostSourceMaterialId(id)}.png`;
};

export interface Ref {
  type: EntityType;
  id: string;
  name: string;
}
const ref = (type: EntityType, id: string): Ref => ({ type, id, name: nameOf(id) });
const dedupe = (arr: Ref[]): Ref[] => {
  const seen = new Set<string>();
  return arr.filter((r) => (seen.has(r.type + r.id) ? false : seen.add(r.type + r.id)));
};

// 元素状态（对齐游戏内 codex：固体/液体/气体/其他）
const materialById: Record<string, any> = {};
for (const m of materials) materialById[m.id] = m;

// 幼体折叠（游戏 codex 把幼体与成体并入一条）：id 以 Baby 结尾且存在对应成体
const critterIds = new Set(critters.map((c) => c.id));
export const isBabyCritter = (c: any): boolean => /Baby$/.test(c.id) && critterIds.has(c.id.replace(/Baby$/, ''));
export const critterBabyId = (adultId: string): string | null => (critterIds.has(adultId + 'Baby') ? adultId + 'Baby' : null);
export const stateLabel = (state: string): string =>
  (({ Solid: '固体', Liquid: '液体', Gas: '气体' }) as Record<string, string>)[state] || '其他';
export const elementStates = ['固体', '液体', '气体', '其他'];

// 子分类（数据库列表上方的子筛选）：元素按状态，建筑按 build 菜单分类
const BUILD_ORDER = ['氧气', '电力', '精炼', '水管', '食物', '医疗', '通风', '家具', '运输', '站台', '辐射', '装饰', '信号', '基地', '火箭', '实用', '其他'];
export const subCategoryOf = (type: EntityType, it: any): string | null => {
  if (type === 'element') return stateLabel(it.state);
  if (type === 'building') return it.buildCategory || '其他';
  return null;
};
export function subCategories(type: EntityType, items: any[]): string[] {
  if (type === 'element') return elementStates;
  if (type === 'building') {
    const present = new Set(items.map((it) => it.buildCategory || '其他'));
    const list = BUILD_ORDER.filter((c) => present.has(c));
    return list.length > 1 ? list : []; // re-dump 前全是「其他」→不显示子筛选
  }
  return [];
}

// 相变（游戏内 codex「转换为 / 转换于」）：over=true 温度高于(升温熔化/沸腾)，false 温度低于(降温凝固/冷凝)
export interface Transition {
  fromId: string;
  toId: string; // 主产物
  secondaryId?: string; // 副产物（如 盐水→浓盐水 + 冰）
  secondaryFraction?: number; // 副产物质量占比(0~1)，主产物占 1−此值；质量守恒
  temp: number | null; // 开尔文
  over: boolean;
  kind: 'phase' | 'sublimate';
  /** UnitMass 物品相变时，热属性与相变规则来自其 PrimaryElement。 */
  primaryElementId?: string;
  itemSource?: boolean;
  itemCompositionSource?: 'prefab' | 'recipe-inherited' | 'state-inherited';
  /** Explicit ratios for item destruction that also releases stored child prefabs. */
  outputRates?: readonly { materialId: string; rate: number }[];
  itemStoredContents?: boolean;
}
type ItemTransitionSource = Pick<ItemPrimaryElementSpec, 'primaryElementId' | 'source' | 'releasedContent'>;
const explicitItemOutputs = (
  toId: string,
  secondaryId: string | undefined,
  secondaryFraction: number,
  item?: ItemTransitionSource,
): Pick<Transition, 'outputRates' | 'itemStoredContents'> => {
  if (!item?.releasedContent) return {};
  return {
    outputRates: [
      { materialId: toId, rate: 1 - secondaryFraction },
      ...(secondaryId && secondaryFraction > 0 ? [{ materialId: secondaryId, rate: secondaryFraction }] : []),
      { materialId: item.releasedContent.materialId, rate: item.releasedContent.massKg },
    ],
    itemStoredContents: true,
  };
};
const highTrans = (m: any, fromId = m.id, item?: ItemTransitionSource): Transition => {
  const secondaryId = m.highTempTransitionOreId || undefined;
  const secondaryFraction = secondaryId ? (m.highTempTransitionOreMassConversion ?? 0) : 0;
  return {
    fromId, toId: m.highTempTransitionTarget, secondaryId, secondaryFraction,
    temp: m.highTemp ?? null, over: true, kind: 'phase',
    ...(item ? { primaryElementId: item.primaryElementId, itemSource: true, itemCompositionSource: item.source } : {}),
    ...explicitItemOutputs(m.highTempTransitionTarget, secondaryId, secondaryFraction, item),
  };
};
const lowTrans = (m: any, fromId = m.id, item?: ItemTransitionSource): Transition => {
  const secondaryId = m.lowTempTransitionOreId || undefined;
  const secondaryFraction = secondaryId ? (m.lowTempTransitionOreMassConversion ?? 0) : 0;
  return {
    fromId, toId: m.lowTempTransitionTarget, secondaryId, secondaryFraction,
    temp: m.lowTemp ?? null, over: false, kind: 'phase',
    ...(item ? { primaryElementId: item.primaryElementId, itemSource: true, itemCompositionSource: item.source } : {}),
    ...explicitItemOutputs(m.lowTempTransitionTarget, secondaryId, secondaryFraction, item),
  };
};
const sublimateTrans = (m: any): Transition => {
  const ratio = naturalCellVolatilizationRatio(m.id, m.sublimateId) ?? m.sublimateEfficiency ?? 1;
  return {
    fromId: m.id,
    toId: m.sublimateId,
    temp: null,
    over: true,
    kind: 'sublimate',
    outputRates: [{ materialId: m.sublimateId, rate: ratio }],
  };
};
const itemTransitionsTo = (id: string): Transition[] => itemPrimaryElementSpecs(id).flatMap((spec) => {
  const primary = materialById[spec.primaryElementId];
  if (!primary) return [];
  const item = { primaryElementId: spec.primaryElementId, source: spec.source, releasedContent: spec.releasedContent };
  const out: Transition[] = [];
  // Creature 等占位元素把高温目标设为自身；这不是相变，也不会销毁所承载的 UnitMass prefab。
  if (primary.highTempTransitionTarget && primary.highTempTransitionTarget !== primary.id) out.push(highTrans(primary, id, item));
  if (primary.lowTempTransitionTarget && primary.lowTempTransitionTarget !== primary.id) out.push(lowTrans(primary, id, item));
  return out;
});
// 本元素自身的相变（转换为）
export function transitionsTo(id: string): Transition[] {
  if (!isPublicMaterialId(id)) return [];
  const m = materialById[id];
  const out: Transition[] = [];
  if (m?.highTempTransitionTarget && isPublicMaterialId(m.highTempTransitionTarget)) out.push(highTrans(m));
  if (m?.lowTempTransitionTarget && isPublicMaterialId(m.lowTempTransitionTarget)) out.push(lowTrans(m));
  if (m?.sublimateId && isPublicMaterialId(m.sublimateId)) {
    out.push(sublimateTrans(m));
  }
  out.push(...itemTransitionsTo(id).filter((transition) => (
    isPublicMaterialId(transition.toId)
    && (!transition.secondaryId || isPublicMaterialId(transition.secondaryId))
    && (transition.outputRates ?? []).every((output) => isPublicMaterialId(output.materialId))
  )));
  return out;
}
// 别的元素相变产出本元素（转换于）：主产物或副产物命中均算
export function transitionsFrom(id: string): Transition[] {
  if (!isPublicMaterialId(id)) return [];
  const out: Transition[] = [];
  for (const m of materials) {
    if (m.id === id) continue;
    if (m.highTempTransitionTarget === id || m.highTempTransitionOreId === id) out.push(highTrans(m));
    if (m.lowTempTransitionTarget === id || m.lowTempTransitionOreId === id) out.push(lowTrans(m));
    if (m.sublimateId === id) out.push(sublimateTrans(m));
  }
  for (const itemId of ITEM_PHASE_ITEM_IDS) {
    if (itemId === id) continue;
    for (const transition of itemTransitionsTo(itemId)) {
      if (transition.toId === id || transition.secondaryId === id || transition.outputRates?.some((output) => output.materialId === id)) out.push(transition);
    }
  }
  return out;
}

// ── 间歇泉时间/端口（按配置算 每个·g/s）：快速拖条 or 直接填写游戏分析面板数据 + 地质调谐 tuners(0-5,叠加) ──
const GEYSER_SEC_PER_CYCLE = 600;
const avgRange = (a: unknown, b: unknown, fallback = 1): number => {
  const aa = Number(a);
  const bb = Number(b);
  if (Number.isFinite(aa) && Number.isFinite(bb)) return (aa + bb) / 2;
  if (Number.isFinite(aa)) return aa;
  if (Number.isFinite(bb)) return bb;
  return fallback;
};
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const clampRange = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const finiteOr = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const positiveOr = (value: unknown, fallback: number): number => Math.max(0.0001, finiteOr(value, fallback));
const roundGeyser = (v: number, digits = 4): number => Math.round(v * 10 ** digits) / 10 ** digits;
export const geyserIterationFraction = (g: any): number => clamp01(avgRange(g?.iterPctMin, g?.iterPctMax, 1));
export const geyserYearActiveFraction = (g: any): number => {
  if (Number.isFinite(g?.yearPctMin) || Number.isFinite(g?.yearPctMax)) {
    return clamp01(avgRange(g?.yearPctMin, g?.yearPctMax, 1));
  }
  return clamp01(Number.isFinite(g?.activePct) ? Number(g.activePct) / 100 : 1);
};
export const geyserEruptionFraction = (g: any): number => clamp01(geyserYearActiveFraction(g) * geyserIterationFraction(g));
export const geyserAverageActiveSecondsPerCycle = (g: any): number => GEYSER_SEC_PER_CYCLE * geyserYearActiveFraction(g);
export const geyserAverageEruptionSecondsPerCycle = (g: any): number => GEYSER_SEC_PER_CYCLE * geyserEruptionFraction(g);
export const geyserTypicalIterationSeconds = (g: any): number => avgRange(g?.iterLenMin, g?.iterLenMax, GEYSER_SEC_PER_CYCLE);
export const geyserTypicalYearCycles = (g: any): number => avgRange(g?.yearLenMin, g?.yearLenMax, GEYSER_SEC_PER_CYCLE) / GEYSER_SEC_PER_CYCLE;
export const geyserActiveAvgMinGs = (g: any): number => ((g?.rateMin ?? 0) * 1000) / GEYSER_SEC_PER_CYCLE;
export const geyserActiveAvgMaxGs = (g: any): number => ((g?.rateMax ?? g?.rateMin ?? 0) * 1000) / GEYSER_SEC_PER_CYCLE;

export interface GeyserDerived {
  config: GeyserConfig;
  mode: GeyserConfigMode;
  rateInputMode: GeyserRateInputMode;
  baseAverageRateGs: number;
  activeAvgGs: number;
  peakRateGs: number;
  rateKgPerCycle: number;
  eruptionPct: number;
  yearPct: number;
  eruptionFraction: number;
  eruptionPeriodSec: number;
  eruptionDurationSec: number;
  activePeriodCycles: number;
  activeDurationCycles: number;
}

function defaultGeyserConfig(g: any): Required<Pick<GeyserConfig,
  'mode' | 'tuners' | 'activeAvgGs' | 'eruptionPct' | 'yearPct' | 'gameRateMode' | 'gamePeakRateGs' | 'gameAverageRateGs' | 'eruptionPeriodSec' | 'eruptionDurationSec' | 'activePeriodCycles' | 'activeDurationCycles'
>> {
  const eruptionPct = geyserIterationFraction(g);
  const yearPct = geyserYearActiveFraction(g);
  const eruptionPeriodSec = geyserTypicalIterationSeconds(g);
  const activePeriodCycles = geyserTypicalYearCycles(g);
  const activeAvgGs = g?.id === 'oil_drip' && Number.isFinite(g?.avgRate) && yearPct > 0
    // Wiki fields are rounded independently (209.2 active / 125.5 overall).
    // Derive the internal quick-mode default from the canonical overall rate
    // so the calculator port stays exactly 125.50 g/s without rewriting the
    // source field that was audited against the structured module.
    ? Number(g.avgRate) / yearPct
    : finiteOr(g?.activeAvg, (geyserActiveAvgMinGs(g) + geyserActiveAvgMaxGs(g)) / 2);
  return {
    mode: 'quick',
    tuners: 0,
    activeAvgGs,
    eruptionPct,
    yearPct,
    gameRateMode: 'peak',
    gamePeakRateGs: finiteOr(g?.peakRate, 0),
    gameAverageRateGs: finiteOr(g?.avgRate, 0),
    eruptionPeriodSec,
    eruptionDurationSec: eruptionPeriodSec * eruptionPct,
    activePeriodCycles,
    activeDurationCycles: activePeriodCycles * yearPct,
  };
}

/** Archival evidence is independent of the arithmetic backend and its
 * fraction limit. A derived, edited or clamped peak has no such evidence. */
export function validatedGeyserPeakInput(cfg?: GeyserConfig | null): GeyserConfig['gamePeakInput'] {
  if (!cfg) return;
  const { gamePeakInput: input, gamePeakRateGs: peak } = cfg;
  if (cfg.mode !== 'game' || cfg.gameRateMode !== 'peak' || input?.schemaVersion !== 1
    || (input.rawTime !== 's' && input.rawTime !== 'cycle')
    || !isDecimalText(input.rawDisplayValue)
    || peak == null || !Number.isFinite(peak) || peak <= 0) return;
  const rawDisplayValue = input.rawDisplayValue.trim();
  const seconds = input.rawTime === 'cycle' ? GEYSER_SEC_PER_CYCLE : 1;
  if (Number(rawDisplayValue) / seconds !== peak) return;
  return { schemaVersion: 1, rawDisplayValue, rawTime: input.rawTime };
}

export function replayGeyserPeakInput(cfg: GeyserConfig, solving = false) {
  const input = validatedGeyserPeakInput(cfg);
  if (!input) return;
  const raw = decimalSource(input.rawDisplayValue, solving);
  const divide = solving ? divideSource : divideRational;
  const rate = raw && input.rawTime === 'cycle'
    ? divide(raw, { numerator: String(GEYSER_SEC_PER_CYCLE), denominator: '1' }) : raw;
  if (rate) return { rate, input };
}

export function normalizeGeyserConfig(g: any, cfg: GeyserConfig = {}): GeyserConfig {
  const d = defaultGeyserConfig(g);
  const mode: GeyserConfigMode = cfg.mode ?? 'quick';
  const tuners = Math.max(0, Math.min(GEYSER_MAX_TUNERS, Math.round(finiteOr(cfg.tuners, d.tuners))));
  if (mode === 'game') {
    const rateMode: GeyserRateInputMode = cfg.gameRateMode ?? d.gameRateMode;
    const peak = validatedGeyserPeakInput(cfg);
    const eruptionPeriodSec = positiveOr(cfg.eruptionPeriodSec, d.eruptionPeriodSec);
    const eruptionDurationSec = clampRange(finiteOr(cfg.eruptionDurationSec, d.eruptionDurationSec), 0, eruptionPeriodSec);
    const activePeriodCycles = positiveOr(cfg.activePeriodCycles, d.activePeriodCycles);
    const activeDurationCycles = clampRange(finiteOr(cfg.activeDurationCycles, d.activeDurationCycles), 0, activePeriodCycles);
    const gameAverageRateGs = clampRange(
      finiteOr(cfg.gameAverageRateGs, d.gameAverageRateGs),
      finiteOr(g?.avgMin, 0),
      finiteOr(g?.avgMax, Number.POSITIVE_INFINITY),
    );
    return {
      mode,
      tuners,
      gameRateMode: rateMode,
      gamePeakRateGs: Math.max(0, finiteOr(cfg.gamePeakRateGs, d.gamePeakRateGs)),
      ...(peak ? { gamePeakInput: peak } : {}),
      gameAverageRateGs,
      eruptionPeriodSec: roundGeyser(eruptionPeriodSec, 2),
      eruptionDurationSec: roundGeyser(eruptionDurationSec, 2),
      activePeriodCycles: roundGeyser(activePeriodCycles, 3),
      activeDurationCycles: roundGeyser(activeDurationCycles, 3),
    };
  }
  const activeAvgGs = clampRange(
    finiteOr(cfg.activeAvgGs, d.activeAvgGs),
    geyserActiveAvgMinGs(g),
    geyserActiveAvgMaxGs(g),
  );
  const eruptionPct = clampRange(
    finiteOr(cfg.eruptionPct, d.eruptionPct),
    Number.isFinite(g?.iterPctMin) ? g.iterPctMin : 0,
    Number.isFinite(g?.iterPctMax) ? g.iterPctMax : 1,
  );
  const yearPct = clampRange(
    finiteOr(cfg.yearPct, d.yearPct),
    Number.isFinite(g?.yearPctMin) ? g.yearPctMin : 0,
    Number.isFinite(g?.yearPctMax) ? g.yearPctMax : 1,
  );
  return {
    mode,
    tuners,
    // 渗油裂缝的内部快速模式默认值为 125.5/0.6；保留精度避免回到 125.52g/s。
    activeAvgGs: roundGeyser(activeAvgGs, g?.id === 'oil_drip' ? 6 : 2),
    eruptionPct: roundGeyser(eruptionPct, 6),
    yearPct: roundGeyser(yearPct, 6),
  };
}

export function deriveGeyserStats(g: any, cfg: GeyserConfig = {}): GeyserDerived {
  const config = normalizeGeyserConfig(g, cfg);
  const mode = config.mode ?? 'quick';
  if (mode === 'game') {
    const rateInputMode = config.gameRateMode ?? 'peak';
    const eruptionPeriodSec = positiveOr(config.eruptionPeriodSec, geyserTypicalIterationSeconds(g));
    const eruptionDurationSec = clampRange(finiteOr(config.eruptionDurationSec, eruptionPeriodSec * geyserIterationFraction(g)), 0, eruptionPeriodSec);
    const activePeriodCycles = positiveOr(config.activePeriodCycles, geyserTypicalYearCycles(g));
    const activeDurationCycles = clampRange(finiteOr(config.activeDurationCycles, activePeriodCycles * geyserYearActiveFraction(g)), 0, activePeriodCycles);
    const eruptionPct = clamp01(eruptionDurationSec / eruptionPeriodSec);
    const yearPct = clamp01(activeDurationCycles / activePeriodCycles);
    const eruptionFraction = eruptionPct * yearPct;
    const averageInput = Math.max(0, finiteOr(config.gameAverageRateGs, g?.avgRate ?? 0));
    const peakInput = Math.max(0, finiteOr(config.gamePeakRateGs, g?.peakRate ?? 0));
    const baseAverageRateGs = rateInputMode === 'average' ? averageInput : peakInput * eruptionFraction;
    const peakRateGs = rateInputMode === 'average'
      ? (eruptionFraction > 0 ? baseAverageRateGs / eruptionFraction : 0)
      : peakInput;
    const activeAvgGs = peakRateGs * eruptionPct;
    return {
      config,
      mode,
      rateInputMode,
      baseAverageRateGs,
      activeAvgGs,
      peakRateGs,
      rateKgPerCycle: activeAvgGs * GEYSER_SEC_PER_CYCLE / 1000,
      eruptionPct,
      yearPct,
      eruptionFraction,
      eruptionPeriodSec,
      eruptionDurationSec,
      activePeriodCycles,
      activeDurationCycles,
    };
  }
  const eruptionPct = clamp01(finiteOr(config.eruptionPct, geyserIterationFraction(g)));
  const yearPct = clamp01(finiteOr(config.yearPct, geyserYearActiveFraction(g)));
  const activeAvgGs = Math.max(0, finiteOr(config.activeAvgGs, g?.activeAvg ?? 0));
  const eruptionPeriodSec = geyserTypicalIterationSeconds(g);
  const activePeriodCycles = geyserTypicalYearCycles(g);
  const peakRateGs = eruptionPct > 0 ? activeAvgGs / eruptionPct : 0;
  return {
    config,
    mode,
    rateInputMode: 'peak',
    baseAverageRateGs: activeAvgGs * yearPct,
    activeAvgGs,
    peakRateGs,
    rateKgPerCycle: activeAvgGs * GEYSER_SEC_PER_CYCLE / 1000,
    eruptionPct,
    yearPct,
    eruptionFraction: eruptionPct * yearPct,
    eruptionPeriodSec,
    eruptionDurationSec: eruptionPeriodSec * eruptionPct,
    activePeriodCycles,
    activeDurationCycles: activePeriodCycles * yearPct,
  };
}

//  GeoTuner:每台 +20% massPerCycle(叠加 ×(1+0.2N))、+tuneTempC°C 温度(叠加)。
//  调谐料只在间歇泉实际喷发时消耗；本模型输出流量是含休眠的平均值,所以调谐料也按 年活跃占比×喷发占比 摊到平均。
//  温度叠加越过 highTemp+3K → 产物相变(级联:产物继续沸则再转,副产矿按转化比累加)。
export const GEYSER_BOOST_PER_TUNER = 0.2;
export const GEYSER_MAX_TUNERS = 5;
export interface GeyserPorts {
  inputs: { materialId: string; rate: number }[];
  outputs: { materialId: string; rate: number; temperatureC?: number }[];
  meta: {
    tuners: number;
    boost: number;
    tunedTempC: number;
    phaseChanged: boolean;
    tunerEruptionPct: number;
    tunerActiveKgPerCycle: number;
    tunerAvgKgPerCycle: number;
    stats: GeyserDerived;
    baseAverageRateGs: number;
    tunedAverageRateGs: number;
    activeAvgGs: number;
    peakRateGs: number;
    rateKgPerCycle: number;
    eruptionPct: number;
    yearPct: number;
    eruptionFraction: number;
    eruptionPeriodSec: number;
    eruptionDurationSec: number;
    activePeriodCycles: number;
    activeDurationCycles: number;
  };
}
export const geyserTunerEruptionFraction = (g: any, cfg: GeyserConfig = {}): number => deriveGeyserStats(g, cfg).eruptionFraction;
export function geyserPorts(g: any, cfg: GeyserConfig = {}): GeyserPorts {
  const stats = deriveGeyserStats(g, cfg);
  const N = g?.fixedRate || !g?.tuneMat ? 0 : Math.max(0, Math.min(GEYSER_MAX_TUNERS, Math.round(stats.config.tuners ?? 0)));
  const boost = 1 + GEYSER_BOOST_PER_TUNER * N;
  let rate = stats.baseAverageRateGs * boost; // g/s·个(含调谐增产)
  const tunedTempK = (g.tempC + 273.15) + (g.tuneTempC ?? 0) * N;
  const explicitOutputs = Array.isArray(g?.outputs) ? g.outputs : [];
  const explicitInputs = Array.isArray(g?.inputs) ? g.inputs : [];
  if (explicitOutputs.length > 0) {
    const outputs = explicitOutputs
      .map((p: any) => ({
        materialId: String(p.materialId ?? p.element ?? ''),
        rate: Math.max(0, finiteOr(p.rate, 0)) * boost,
        ...(Number.isFinite(p.temperatureC) ? { temperatureC: Number(p.temperatureC) } : {}),
      }))
      .filter((p: any) => p.materialId);
    const baseInputs = explicitInputs
      .map((p: any) => ({ materialId: String(p.materialId ?? p.element ?? ''), rate: Math.max(0, finiteOr(p.rate, 0)) }))
      .filter((p: any) => p.materialId);
    const tunerEruptionPct = stats.eruptionFraction;
    const tunerActiveKgPerCycle = (g.tuneQtyKg ?? 0) * N;
    const tunerAvgKgPerCycle = tunerActiveKgPerCycle * tunerEruptionPct;
    const tunerInputs = N > 0 && g.tuneMat ? [{ materialId: g.tuneMat, rate: (tunerAvgKgPerCycle * 1000) / 600 }] : [];
    return {
      inputs: [...baseInputs, ...tunerInputs],
      outputs,
      meta: {
        tuners: N,
        boost,
        tunedTempC: Math.round((tunedTempK - 273.15) * 10) / 10,
        phaseChanged: false,
        tunerEruptionPct,
        tunerActiveKgPerCycle,
        tunerAvgKgPerCycle,
        stats,
        baseAverageRateGs: stats.baseAverageRateGs,
        tunedAverageRateGs: stats.baseAverageRateGs * boost,
        activeAvgGs: stats.activeAvgGs,
        peakRateGs: stats.peakRateGs,
        rateKgPerCycle: stats.rateKgPerCycle,
        eruptionPct: stats.eruptionPct,
        yearPct: stats.yearPct,
        eruptionFraction: stats.eruptionFraction,
        eruptionPeriodSec: stats.eruptionPeriodSec,
        eruptionDurationSec: stats.eruptionDurationSec,
        activePeriodCycles: stats.activePeriodCycles,
        activeDurationCycles: stats.activeDurationCycles,
      },
    };
  }
  // 相变级联:温度严格越过 highTemp+3K 才转化(主产物继续，副产矿按 OreMassConversion 拆出)。
  let mat: string = g.element;
  const byproducts: { materialId: string; rate: number }[] = [];
  const seen = new Set<string>();
  let phaseChanged = false;
  while (N > 0 && !seen.has(mat)) {
    seen.add(mat);
    const e = materialById[mat];
    if (unstablePhaseChangeDirection(e, tunedTempK) !== 'high') break;
    const frac = e.highTempTransitionOreId ? (e.highTempTransitionOreMassConversion ?? 0) : 0;
    if (frac > 0 && e.highTempTransitionOreId) byproducts.push({ materialId: e.highTempTransitionOreId, rate: rate * frac });
    rate *= 1 - frac;
    mat = e.highTempTransitionTarget;
    phaseChanged = true;
  }
  const outputs = [{ materialId: mat, rate }, ...byproducts];
  const tunerEruptionPct = stats.eruptionFraction;
  const tunerActiveKgPerCycle = (g.tuneQtyKg ?? 0) * N;
  const tunerAvgKgPerCycle = tunerActiveKgPerCycle * tunerEruptionPct;
  const inputs = N > 0 && g.tuneMat ? [{ materialId: g.tuneMat, rate: (tunerAvgKgPerCycle * 1000) / 600 }] : [];
  return {
    inputs,
    outputs,
    meta: {
      tuners: N,
      boost,
      tunedTempC: Math.round((tunedTempK - 273.15) * 10) / 10,
      phaseChanged,
      tunerEruptionPct,
      tunerActiveKgPerCycle,
      tunerAvgKgPerCycle,
      stats,
      baseAverageRateGs: stats.baseAverageRateGs,
      tunedAverageRateGs: stats.baseAverageRateGs * boost,
      activeAvgGs: stats.activeAvgGs,
      peakRateGs: stats.peakRateGs,
      rateKgPerCycle: stats.rateKgPerCycle,
      eruptionPct: stats.eruptionPct,
      yearPct: stats.yearPct,
      eruptionFraction: stats.eruptionFraction,
      eruptionPeriodSec: stats.eruptionPeriodSec,
      eruptionDurationSec: stats.eruptionDurationSec,
      activePeriodCycles: stats.activePeriodCycles,
      activeDurationCycles: stats.activeDurationCycles,
    },
  };
}

// 转换关系图：谁产出 / 谁消耗某元素（建筑🏭 + 小动物🐾 + 植物🌿）
const geyserOutputDefs = (g: any): { materialId: string; rate: number; temperatureC?: number }[] =>
  Array.isArray(g?.outputs)
    ? g.outputs.map((p: any) => ({
      materialId: p.materialId ?? p.element,
      rate: finiteOr(p.rate, 0),
      ...(Number.isFinite(p.temperatureC) ? { temperatureC: Number(p.temperatureC) } : {}),
    })).filter((p: any) => p.materialId)
    : g?.element
    ? [{
      materialId: g.element,
      rate: finiteOr(g.avgRate, 0),
      ...(Number.isFinite(g.tempC) ? { temperatureC: Number(g.tempC) } : {}),
    }]
    : [];
const geyserInputDefs = (g: any): { materialId: string; rate: number }[] =>
  Array.isArray(g?.inputs)
    ? g.inputs.map((p: any) => ({ materialId: p.materialId ?? p.element, rate: finiteOr(p.rate, 0) })).filter((p: any) => p.materialId)
    : [];
export function producersOf(el: string): Ref[] {
  const out: Ref[] = [];
  for (const spec of ELECTROBANK_PROCESS_SPECS) {
    if (electrobankProcessOutputs(spec).some((output) => output.materialId === el)) out.push(ref('building', spec.entityId));
  }
  for (const r of recipes) {
    if (r.id === OIL_WELL_ENTITY_ID) continue;
    const outputs = [
      ...((r.outputs || []) as any[]),
      ...((r.converters || []) as any[]).flatMap((conv) => conv.outputs || []),
    ];
    if (outputs.some((p: any) => p.materialId === el)) out.push(ref('building', r.id));
  }
  for (const c of critters) if ((c.diet || []).some((d: any) => d.producedElement === el)) out.push(ref('critter', c.id));
  if (el === 'EnrichedUranium' && critters.some((c) => c.id === 'BeeHive')) out.push(ref('critter', 'BeeHive'));
  for (const p of visiblePlants) if (p.produces && p.produces.cropId === el) out.push(ref('plant', p.id));
  if (el === 'Oxygen' && visiblePlants.some((p) => p.id === 'OxyCoral')) out.push(ref('plant', 'OxyCoral'));
  if (el === 'Oxygen' && visiblePlants.some((p) => p.id === 'Oxyfern')) out.push(ref('plant', 'Oxyfern'));
  for (const g of geysers) if (geyserOutputDefs(g).some((p) => p.materialId === el)) {
    out.push(g.id === OIL_WELL_RESERVOIR_ID
      ? ref('building', OIL_WELL_ENTITY_ID)
      : ref('geyser', g.id));
  }
  return dedupe(out);
}
export function consumersOf(el: string): Ref[] {
  const out: Ref[] = [];
  for (const spec of ELECTROBANK_PROCESS_SPECS) {
    if (spec.inputMaterialId === el) out.push(ref('building', spec.entityId));
  }
  for (const r of recipes) {
    if (r.id === OIL_WELL_ENTITY_ID) continue;
    const inputs = [
      ...((r.inputs || []) as any[]),
      ...((r.converters || []) as any[]).flatMap((conv) =>
        expandCategoryInputPorts((conv.inputs || []) as any[]).flatMap((variant) => variant.ports),
      ),
    ];
    if (inputs.some((p: any) => p.materialId === el)) out.push(ref('building', r.id));
  }
  for (const c of critters) if ((c.diet || []).some((d: any) => (d.consumes || []).includes(el))) out.push(ref('critter', c.id));
  if (el === 'UraniumOre' && critters.some((c) => c.id === 'BeeHive')) out.push(ref('critter', 'BeeHive'));
  for (const p of visiblePlants)
    if ((p.irrigation || []).some((x: any) => x.element === el) || (p.fertilization || []).some((x: any) => x.element === el) || (p.gasConsumption || []).some((x: any) => x.element === el))
      out.push(ref('plant', p.id));
  if (el === 'Heat' && visiblePlants.some((p) => p.id === 'ColdBreather')) out.push(ref('plant', 'ColdBreather'));
  for (const g of geysers) if (geyserInputDefs(g).some((p) => p.materialId === el)) {
    out.push(g.id === OIL_WELL_RESERVOIR_ID
      ? ref('building', OIL_WELL_ENTITY_ID)
      : ref('geyser', g.id));
  }
  return dedupe(out);
}

// 配方卡片（游戏 codex「生产源/应用」那种：输入→实体→输出，带速率）
export interface IOPort {
  id: string;
  text: string; // 已格式化的速率，如「500千克/周期」
}
export interface RecipeCard {
  kind: EntityType;
  id: string;
  name: string;
  inputs: IOPort[];
  outputs: IOPort[];
  power?: number; // 耗电 W
  powerGenerated?: number; // 发电 W
}
const fmtKg = (kg: number): string => `${Math.round(kg * 100) / 100}千克/周期`;
const convPorts = (arr: any[]): IOPort[] =>
  (arr || []).filter((p) => p.materialId !== 'Power').map((p) => ({
    id: p.materialId,
    text: `${fmtKg(perCycle(p.rate))}${Number.isFinite(p.temperatureC) ? ` @ ${Number(p.temperatureC)}°C` : ''}`,
  }));
// ★ 每个转化器单独成一卡（绝不跨转化器合并）—— 脱盐器 = 3 卡
function convCard(r: any, conv: any): RecipeCard {
  return { kind: 'building', id: r.id, name: r.name, inputs: convPorts(conv.inputs), outputs: convPorts(conv.outputs), power: r.powerConsumed || 0, powerGenerated: r.powerGenerated || 0 };
}
function expandedConvCards(r: any, conv: any): RecipeCard[] {
  return expandCategoryInputPorts((conv.inputs || []) as any[]).map((variant) => {
    const card = convCard(r, { ...conv, inputs: variant.ports });
    return variant.assignments.length > 0
      ? { ...card, name: `${r.name}（${variant.assignments.map((assignment) => nameOf(assignment.materialId)).join(' + ')}）` }
      : card;
  });
}
function algaeHabitatCard(r: any): RecipeCard {
  // 资料库展示完整的并发流：按默认无光产氧；环境 CO₂ 是可选吸收能力，
  // 因此仍列为输入供“应用”检索，但不能再拆成一张独立容量配方。
  const ports = algaeHabitatPorts({ lit: false, ambientCO2: true });
  const cardPort = (p: { materialId: string; rate: number }): IOPort => ({
    id: p.materialId,
    text: `${fmtKg(perCycle(p.rate))}${p.materialId === 'CarbonDioxide' ? '（环境可选）' : ''}`,
  });
  return {
    kind: 'building',
    id: ALGAE_HABITAT_ID,
    name: `${r.name}（无光）`,
    inputs: ports.inputs.map(cardPort),
    outputs: ports.outputs.map(cardPort),
    power: r.powerConsumed || 0,
    powerGenerated: r.powerGenerated || 0,
  };
}
function compostCards(): RecipeCard[] {
  const steady = compostSteadyStats(1);
  return compostInputs.map((input) => ({
    kind: 'building' as const,
    id: COMPOST_BUILDING_ID,
    name: `${nameOf(COMPOST_BUILDING_ID)}（${input.name}）`,
    inputs: [{ id: input.materialId, text: flowLabel(input.materialId, steady.inputRateGs) }],
    outputs: [{ id: 'Dirt', text: flowLabel('Dirt', steady.outputRateGs) }],
  }));
}
function electrobankCard(spec: ElectrobankProcessSpec): RecipeCard {
  return {
    kind: 'building',
    id: spec.entityId,
    name: spec.name,
    inputs: [{ id: spec.inputMaterialId, text: flowLabel(spec.inputMaterialId, spec.inputRateGs) }],
    outputs: electrobankProcessOutputs(spec).map((output) => ({
      id: output.materialId,
      text: flowLabel(output.materialId, output.rate),
    })),
    power: spec.powerConsumedW || undefined,
    powerGenerated: spec.powerGeneratedW || undefined,
  };
}
export function buildingCards(r: any): RecipeCard[] {
  if (r.id === OIL_WELL_ENTITY_ID) {
    const reservoir = geysers.find((g) => g.id === OIL_WELL_RESERVOIR_ID);
    return reservoir ? [geyserCard(reservoir)] : [];
  }
  if (r.id === COMPOST_BUILDING_ID) return compostCards();
  if (r.id === ALGAE_HABITAT_ID) return [algaeHabitatCard(r)];
  const electrobankSpecs = ELECTROBANK_PROCESS_SPECS.filter((spec) => spec.entityId === r.id);
  if (electrobankSpecs.length > 0) return electrobankSpecs.map(electrobankCard);
  return (r.converters || []).flatMap((conv: any) => expandedConvCards(r, conv));
}
function critterCards(c: any): RecipeCard[] {
  return critterFoodTable(c)
    .filter((row) => row.food) // 跳过无食物的
    .map((row) => ({
      kind: 'critter' as const,
      id: c.id,
      name: c.name,
      inputs: [{ id: row.food, text: fmtKg(row.eatKg) }],
      // 有些小动物(萤火虫)吃东西但不产物质（发光），产物为空时不显示输出
      outputs: row.product ? [{ id: row.product, text: fmtKg(row.produceKg) }] : [],
    }));
}
function plantCard(p: any): RecipeCard {
  const inputs: IOPort[] = [...(p.irrigation || []), ...(p.fertilization || []), ...(p.gasConsumption || [])].map((x: any) => ({ id: x.element, text: fmtKg(perCycle(x.rate_g_s)) }));
  const outputs: IOPort[] = [];
  if (p.id === 'OxyCoral') {
    outputs.push({ id: 'Oxygen', text: fmtKg(90) });
  }
  if (p.id === 'Oxyfern') {
    inputs.push({ id: 'CarbonDioxide', text: fmtKg(0.625 * 600 / 1000) });
    outputs.push({ id: 'Oxygen', text: fmtKg(31.25 * 600 / 1000) });
  }
  if (p.id === 'ColdBreather') {
    inputs.push({ id: 'Heat', text: flowLabel('Heat', 5.025) });
  }
  if (p.id === 'VineMother') {
    outputs.push({ id: 'VineFruit', text: '×8/周期（24枝）' });
  } else if (p.produces) {
    const perCyc = p.produces.cropDuration_s ? p.produces.numProduced / (p.produces.cropDuration_s / 600) : p.produces.numProduced;
    const text = flowUnitOf(p.produces.cropId) === 'count'
      ? flowLabel(p.produces.cropId, flowToGs(p.produces.cropId, perCyc))
      : `×${Math.round(perCyc * 100) / 100}/周期`;
    outputs.push({ id: p.produces.cropId, text });
  }
  return { kind: 'plant', id: p.id, name: p.name, inputs, outputs };
}
function geyserCard(g: any): RecipeCard {
  const oilWell = g.id === OIL_WELL_RESERVOIR_ID;
  const steady = oilWell ? oilWellSteadyStats(1) : undefined;
  const rateOf = (p: { materialId: string; rate: number }): number => {
    if (!steady) return p.rate;
    if (p.materialId === 'Water') return steady.waterRateGs;
    if (p.materialId === 'CrudeOil') return steady.crudeOilRateGs;
    if (p.materialId === 'Methane') return steady.methaneRateGs;
    return p.rate * steady.productionDuty;
  };
  const port = (p: { materialId: string; rate: number; temperatureC?: number }): IOPort => ({
    id: p.materialId,
    text: `${flowLabel(p.materialId, rateOf(p))}${Number.isFinite(p.temperatureC) ? ` @ ${Number(p.temperatureC)}°C` : ''}`,
  });
  return {
    kind: oilWell ? 'building' : 'geyser',
    id: oilWell ? OIL_WELL_ENTITY_ID : g.id,
    name: oilWell ? '油井（储油石）' : g.name,
    inputs: geyserInputDefs(g).map(port),
    outputs: geyserOutputDefs(g).map(port),
    ...(oilWell ? { power: 240 } : {}),
  };
}
// ComplexRecipe（玩家选配方）：普通物质 amount 表示 kg；UnitMass 物品表示件数。
function complexCard(r: any): RecipeCard {
  const port = (arr: any[]): IOPort[] => (arr || []).map((p) => ({
    id: p.materialId,
    text: catalogCountedItemMassKg(p.materialId) != null ? `${p.amountKg}个` : `${p.amountKg}千克`,
  }));
  const inputs = port(r.ingredients);
  if (r.consumedHEP > 0) inputs.push({ id: HIGH_ENERGY_PARTICLE_ID, text: `${r.consumedHEP}个` });
  return { kind: 'building', id: r.fabricator, name: r.fabricatorName || nameOf(r.fabricator), inputs, outputs: port(r.results) };
}
// 产出 el 的全部来源（建筑/小动物/植物），每个是完整配方卡
export function producerCards(el: string): RecipeCard[] {
  const out: RecipeCard[] = ELECTROBANK_PROCESS_SPECS
    .filter((spec) => electrobankProcessOutputs(spec).some((output) => output.materialId === el))
    .map(electrobankCard);
  // 每个转化器单独判断（脱盐器的盐水→水、浓盐水→水 各成一卡）
  for (const r of recipes) {
    if (r.id === OIL_WELL_ENTITY_ID) continue;
    if (r.id === ALGAE_HABITAT_ID) {
      const card = algaeHabitatCard(r);
      if (card.outputs.some((port) => port.id === el)) out.push(card);
      continue;
    }
    if (r.id === COMPOST_BUILDING_ID) {
      if (el === 'Dirt') out.push(...compostCards());
      continue;
    }
    for (const conv of r.converters || []) if ((conv.outputs || []).some((p: any) => p.materialId === el)) out.push(...expandedConvCards(r, conv));
  }
  for (const r of complexRecipes) if (r.fabricator && (r.results || []).some((p: any) => p.materialId === el)) out.push(complexCard(r));
  for (const c of critters) { if (isBabyCritter(c)) continue; for (const card of critterCards(c)) if (card.outputs.some((o) => o.id === el)) out.push(card); }
  for (const p of visiblePlants) if (p.produces && p.produces.cropId === el) out.push(plantCard(p));
  if (el === 'Oxygen') {
    const oxy = visiblePlants.find((p) => p.id === 'OxyCoral');
    if (oxy) out.push(plantCard(oxy));
    const oxyfern = visiblePlants.find((p) => p.id === 'Oxyfern');
    if (oxyfern) out.push(plantCard(oxyfern));
  }
  for (const g of geysers) if (geyserOutputDefs(g).some((p) => p.materialId === el)) out.push(geyserCard(g));
  return out;
}
// 消耗 el 的全部去向（应用）
export function consumerCards(el: string): RecipeCard[] {
  const out: RecipeCard[] = ELECTROBANK_PROCESS_SPECS
    .filter((spec) => spec.inputMaterialId === el)
    .map(electrobankCard);
  for (const r of recipes) {
    if (r.id === OIL_WELL_ENTITY_ID) continue;
    if (r.id === ALGAE_HABITAT_ID) {
      const card = algaeHabitatCard(r);
      if (card.inputs.some((port) => port.id === el)) out.push(card);
      continue;
    }
    if (r.id === COMPOST_BUILDING_ID) {
      out.push(...compostCards().filter((card) => card.inputs.some((p) => p.id === el)));
      continue;
    }
    for (const conv of r.converters || []) {
      for (const card of expandedConvCards(r, conv)) if (card.inputs.some((p) => p.id === el)) out.push(card);
    }
  }
  for (const r of complexRecipes) {
    if (r.fabricator && ((r.ingredients || []).some((p: any) => p.materialId === el)
      || (el === HIGH_ENERGY_PARTICLE_ID && r.consumedHEP > 0))) out.push(complexCard(r));
  }
  for (const c of critters) { if (isBabyCritter(c)) continue; for (const card of critterCards(c)) if (card.inputs.some((i) => i.id === el)) out.push(card); }
  for (const p of visiblePlants)
    if ((p.irrigation || []).some((x: any) => x.element === el) || (p.fertilization || []).some((x: any) => x.element === el) || (p.gasConsumption || []).some((x: any) => x.element === el)) out.push(plantCard(p));
  if (el === 'Heat') {
    const wheezewort = visiblePlants.find((p) => p.id === 'ColdBreather');
    if (wheezewort) out.push(plantCard(wheezewort));
  }
  for (const g of geysers) if (geyserInputDefs(g).some((p) => p.materialId === el)) out.push(geyserCard(g));
  return out;
}

// 分类（数据库左栏）
export interface Category {
  type: EntityType;
  label: string;
  items: any[];
}
const allCategories: Category[] = [
  { type: 'element', label: '元素', items: materials },
  { type: 'building', label: '建筑', items: recipes },
  { type: 'critter', label: '小动物', items: critters.filter((c) => !isBabyCritter(c)) }, // 幼体折叠进成体
  { type: 'plant', label: '植物', items: visiblePlants },
  { type: 'food', label: '食物', items: foods },
  { type: 'geyser', label: '间歇泉', items: geysers },
  { type: 'equipment', label: '装备', items: equipment },
  { type: 'disease', label: '疾病', items: diseases },
  { type: 'materialClass', label: '建造材料', items: materialClasses },
  { type: 'room', label: '房间', items: rooms },
  { type: 'duplicant', label: '复制人', items: duplicants },
];
// 只显示有数据的分类（dump 前新分类为空）
export const categories: Category[] = allCategories.filter((c) => c.items.length > 0);

const indexById: Record<string, any> = {};
for (const cat of categories) for (const it of cat.items) indexById[cat.type + ':' + it.id] = it;
// 幼体不进列表但仍可被 getEntity 解析（防御性）
for (const c of critters) if (!indexById['critter:' + c.id]) indexById['critter:' + c.id] = c;
// 隐藏植物不进列表，但旧图/调试仍可解析实体。
for (const p of plants) if (!indexById['plant:' + p.id]) indexById['plant:' + p.id] = p;
export const getEntity = (type: EntityType, id: string): any => indexById[type + ':' + id];

export interface CritterFoodCalculation {
  food: string;
  product: string;
  baseCaloriesPerCycleKcal: number;
  foodCaloriesPerKgKcal: number;
  unroundedEatKg: number;
  eatKg: number;
  conversionRate: number;
  unroundedProduceKg: number;
  produceKg: number;
}

// 小动物食谱的同源计算记录。unrounded* 保留游戏公式原值，eatKg / produceKg
// 则忠实记录当前模型的两位小数策略（产量使用已舍入的进食量），便于解释层明确披露差异。
export function critterFoodCalculations(c: any): CritterFoodCalculation[] {
  const loss = c.calorieLossPerSec;
  if (!loss) return [];
  const rows: CritterFoodCalculation[] = [];
  for (const d of c.diet || []) {
    if (!d.caloriesPerKg) continue;
    const baseCaloriesPerCycleKcal = (-loss * 600) / 1000;
    const foodCaloriesPerKgKcal = d.caloriesPerKg / 1000;
    const unroundedEatKg = (-loss / d.caloriesPerKg) * 600;
    const eatKg = Math.round(unroundedEatKg * 100) / 100;
    const conversionRate = d.producedConversionRate || 0;
    const unroundedProduceKg = unroundedEatKg * conversionRate;
    const produceKg = Math.round(eatKg * conversionRate * 100) / 100;
    const calculationFor = (food: string): CritterFoodCalculation => ({
      food,
      product: d.producedElement,
      baseCaloriesPerCycleKcal,
      foodCaloriesPerKgKcal,
      unroundedEatKg,
      eatKg,
      conversionRate,
      unroundedProduceKg,
      produceKg,
    });
    // 吃活体小动物的食谱(霸王鹦/颚鱼)：consumes 含小动物 id → 映射成「活体X」物质(去重成体、跳过幼体/非可吃)。
    const isPrey = (d.consumes || []).some((f: string) => liveByEntity(f));
    for (const food of d.consumes || []) {
      if (isPrey) {
        const live = liveByEntity(food);
        if (!live || rows.some((r) => r.food === live.liveId)) continue; // 只留数据明确可吃的阶段、去重
        rows.push(calculationFor(live.liveId));
      } else {
        const mappedFood = (c.id === 'Seal' || c.id === 'SealBaby') && food === 'SpaceTree' ? SPACE_TREE_NECTAR_FEED_ID : food;
        rows.push(calculationFor(mappedFood));
      }
    }
  }
  return rows;
}

// 兼容现有模型接口；数值直接投影自结构化计算记录，避免解释与运行结果各算一遍。
export function critterFoodTable(c: any): { food: string; eatKg: number; product: string; produceKg: number }[] {
  return critterFoodCalculations(c).map(({ food, eatKg, product, produceKg }) => ({
    food,
    eatKg,
    product,
    produceKg,
  }));
}

// 内部速率一律 g/s。旧接口不传 materialId 时按「千克/周期」展示；传 materialId 时走统一物质单位。
export const perCycle = (gs: number): number => Math.round(gs * 0.6 * 100) / 100; // g/s → 千克/周期(数值)
export const perCycleLabel = (gs: number, materialId?: string): string => materialId
  ? flowLabel(materialId, gs)
  : `${perCycle(gs)} ${activeLocale() === 'en' ? 'kg/cycle' : '千克/周期'}`;
export const cycleToGs = (kgPerCycle: number): number => kgPerCycle / 0.6;          // 千克/周期 → g/s(存储用,可编辑值反算)

// ── 统一流量单位（边/端口/面板/边界共用，按「输入输出物质」的类别决定）──────────────────────
//  固/液/气 = kg；蛋·种子(不可分割) = 个；食物 = kcal；植物生长度材料(=植物 id) = % 生长度；电力 = kJ/周期；热量 = MDTU/周期。
//  全 app 内部一律 g/s 存储；下面只管「显示/输入」的单位换算。
// 仿生人计件物（移动电源/齿轮膏）：单件质量按 1（count = perCycle 数值），与蛋(按单蛋质量)区分。
const _countItemIds: Record<string, true> = {
  Electrobank: true, EmptyElectrobank: true,
  DisposableElectrobank_RawMetal: true, DisposableElectrobank_UraniumOre: true,
  LubricationStick: true, TallowLubricationStick: true,
  Butterfly: true,
  [HIGH_ENERGY_PARTICLE_ID]: true,
};
for (const id of RESEARCH_POINT_IDS) _countItemIds[id] = true;
const _foodCalById: Record<string, number> = {};
for (const f of foods) _foodCalById[f.id] = f.calories;                                     // 食物 id → kcal/kg
/** 食物的游戏热量密度（kcal/kg）；非食物返回 undefined。 */
export function foodCaloriesPerKgOf(materialId?: string): number | undefined {
  if (!materialId) return undefined;
  const calories = _foodCalById[materialId];
  return calories > 0 ? calories : undefined;
}
const _plantById: Record<string, any> = {};
for (const p of plants) _plantById[p.id] = p;                                               // 植物 id → 植物(取 cropDuration 算满成熟度)
const _r1 = (n: number) => roundNumber(n, 1);
const _r2 = (n: number) => roundNumber(n, 2);
const _r4 = (n: number) => roundNumber(n, 4);

function plantGrowthMaxMaturity(materialId?: string): number {
  const dur = materialId ? _plantById[materialId]?.produces?.cropDuration_s ?? 0 : 0;
  return dur > 0 ? dur / 600 : 0;
}

// 植物生长度材料(=有标准成熟周期的植物 id)：按「% 生长度」显示（满成熟度=100%）。
export const isPlantGrowthMaterial = (materialId?: string): boolean => plantGrowthMaxMaturity(materialId) > 0;

// flowUnitOf = 物质「显示单位」(质量/数/热量/电力/生长度)。
export type { FlowUnit } from '../types';
/** 该物质显示单位。固/液/气=kg（佐料例外用 g）；蛋/种子=个；食物=kcal；电力=kJ/周期；热量=MDTU/周期；标准植物生长度=% 生长度。 */
export function flowUnitOf(materialId?: string): FlowUnit {
  if (!materialId) return 'kg';
  if (isRocketTravelMaterialId(materialId)) return 'distance';
  if (isTestMaterialId(materialId)) return 'count';
  if (virtualResourceOf(materialId)) return 'count';
  if (materialId === 'Power') return 'power';
  if (materialId === 'Heat') return 'heat';
  if (materialId === 'Food') return 'kcal';                                      // 合成「食物」卡路里池(复制人吃)
  if (isGramDisplayMaterial(materialId)) return 'g';                             // 餐桌佐料是质量物，但单次用量不足 1kg
  if (isPlantGrowthMaterial(materialId)) return 'growth';                        // 植物生长度(满成熟度=100%)
  if (catalogCountedItemMassKg(materialId) != null) return 'count';              // UnitMass 物品 / 蛋按真实质量计件
  if (materialId in _countItemIds) return 'count';                               // 仿生人移动电源/齿轮膏(计件)
  if (materialId.endsWith('Seed')) return 'count';                               // 种子(不可分割)
  if (isLiveCritter(materialId)) return 'count';                                 // 活体小动物(计件「只/条」,内部质量=计数质量)
  if (materialId in _foodCalById) return 'kcal';                                 // 食物
  return 'kg';                                                                   // 固/液/气/特殊植物生物量
}
/** g/s → 显示数值（该物质单位下的数）。kg/g→千克或克/周期；count→个/只；kcal→kg×卡/kg；power→kJ/周期；heat→MDTU/周期；growth→% 生长度/周期。 */
export function flowDisplayValue(materialId: string | undefined, gs: number): number {
  const kg = gs * 0.6; // 不预先四舍五入(否则高热量食物的小质量会被抹零)；各分支自己 round 输出
  switch (flowUnitOf(materialId)) {
    case 'distance': return _r2(gs * 600); // Native distance rate is hex/s, with no mass encoding.
    case 'power': return _r2(gs * 0.6); // 内部为 W(J/s)；展示为 kJ/周期：W ×600s ÷1000
    case 'heat': return _r2(gs * 0.6); // 内部为 kDTU/s；展示为 MDTU/周期：kDTU/s ×600s ÷1000
    case 'growth': {
      const max = plantGrowthMaxMaturity(materialId);
      return max > 0 ? _r1((kg / max) * 100) : 0;
    }
    case 'g': return _r2(gs * 600);
    case 'count': {
      const value = kg / (catalogCountedItemMassKg(materialId) ?? (isLiveCritter(materialId) ? liveMassOf(materialId!) : 1));
      // 针胆与原子能移动电源都有低频离散事件；保留四位避免 1/150 被显示成 0.01。
      return materialId === 'Urchin' || materialId === 'SelfChargingElectrobank' ? _r4(value) : _r2(value);
    }
    // 「食物」池本身已是卡路里(perCycle 即 kcal/周期)；真食物=质量×卡/kg。
    case 'kcal': return materialId === 'Food' ? Math.round(kg) : Math.round(kg * (_foodCalById[materialId!] ?? 0));
    default: return _r2(kg);
  }
}
/** 显示数值 → g/s（边界节点等可编辑处反算）。flowDisplayValue 的逆。 */
export function flowToGs(materialId: string | undefined, displayVal: number): number {
  switch (flowUnitOf(materialId)) {
    case 'distance': return displayVal / 600;
    case 'power': return displayVal / 0.6;
    case 'heat': return displayVal / 0.6;
    case 'growth': return cycleToGs((displayVal / 100) * plantGrowthMaxMaturity(materialId));
    case 'g': return displayVal / 600;
    case 'count': return cycleToGs(displayVal * (catalogCountedItemMassKg(materialId) ?? (isLiveCritter(materialId) ? liveMassOf(materialId!) : 1)));
    case 'kcal': {
      if (materialId === 'Food') return cycleToGs(displayVal);             // 食物池：kcal → 内部(perCycle=kcal)
      const cal = _foodCalById[materialId!] ?? 0; return cal > 0 ? cycleToGs(displayVal / cal) : 0;
    }
    default: return cycleToGs(displayVal);
  }
}
/** 单位词（不含「/周期」）：kg→'kg'，活体小动物→'只/条'，其它 count→'个'，kcal→'kcal'，power→'kJ'，heat→'MDTU'。 */
export function flowUnitWordForLocale(
  materialId: string | undefined,
  locale: SupportedLocale,
): string {
  const english = locale === 'en';
  if (isRocketTravelMaterialId(materialId)) return english ? 'hex' : '星图格';
  if (isTestMaterialId(materialId)) return english ? 'batches' : '份';
  const virtualResource = virtualResourceOf(materialId);
  if (virtualResource) return english ? 'uses' : virtualResource.unitWord;
  const researchPoint = researchPointMaterialOf(materialId);
  if (researchPoint) return english ? 'points' : researchPoint.unitWord;
  if (isLiveCritter(materialId)) return english ? 'critters' : liveUnitWordOf(materialId!);             // 活体小动物计件「只/条」
  if (materialId === 'SeaFairy') return english ? 'critters' : '只';
  const u = flowUnitOf(materialId);
  return u === 'count' ? (english ? 'items' : '个')
    : u === 'kcal' ? 'kcal'
      : u === 'power' ? 'kJ'
        : u === 'heat' ? 'MDTU'
      : u === 'growth' ? (english ? '% growth' : '% 生长度')
            : u === 'g' ? 'g' : 'kg';
}
export function flowUnitWord(materialId?: string): string {
  return flowUnitWordForLocale(materialId, activeLocale());
}
export function flowUnitLabelForLocale(
  materialId: string | undefined,
  locale: SupportedLocale,
): string {
  return `${flowUnitWordForLocale(materialId, locale)}/${locale === 'en' ? 'cycle' : '周期'}`;
}
export function flowUnitLabel(materialId?: string): string {
  return flowUnitLabelForLocale(materialId, activeLocale());
}

function localizedPerSuffix(perSuffix: string): string {
  if (activeLocale() !== 'en' || !perSuffix) return perSuffix;
  switch (perSuffix.replace(/\s+/g, '')) {
    case '·台': return ' · per unit';
    case '·只': return ' · per critter';
    case '·株': return ' · per plant';
    case '·棵': return ' · per tree';
    case '·人': return ' · per Duplicant';
    case '·艘': return ' · per rocket';
    case '·每份驱动': return ' · per driver';
    default: return perSuffix;
  }
}
/** 完整展示串：「X kg/周期{suf}」/「X 个/周期{suf}」/「X kcal/周期{suf}」/「X kJ/周期」/「X MDTU/周期」。 */
export function flowLabel(materialId: string | undefined, gs: number, perSuffix = ''): string {
  const cycle = activeLocale() === 'en' ? 'cycle' : '周期';
  const suffix = localizedPerSuffix(perSuffix);
  if (flowUnitOf(materialId) === 'power') return `${flowDisplayValue(materialId, gs)} kJ/${cycle}`;
  if (flowUnitOf(materialId) === 'heat') return `${flowDisplayValue(materialId, gs)} MDTU/${cycle}${suffix}`;
  if (flowUnitOf(materialId) === 'growth') return `${flowDisplayValue(materialId, gs)}${activeLocale() === 'en' ? '% growth' : '% 生长度'}/${cycle}${suffix}`;
  return `${flowDisplayValue(materialId, gs)} ${flowUnitWord(materialId)}/${cycle}${suffix}`;
}
/** 生长度 % 标签：每株/每只每周期长满成熟度的百分之几。gs = 该边每株/每只的 g/s。 */
export function growthPctLabel(plantId: string, gs: number, perSuffix = ''): string {
  const max = plantGrowthMaxMaturity(plantId);
  const pct = max > 0 ? _r1(((gs * 0.6) / max) * 100) : 0;
  return `${pct}${activeLocale() === 'en' ? '% growth/cycle' : '% 生长度/周期'}${localizedPerSuffix(perSuffix)}`;
}
