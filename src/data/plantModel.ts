// ============================================================================
// 植物种植模型 —— 把一株植物的配置（野生/人工·变异·增速·种子·外壳）算成「每株各端口速率」，
// 供画布节点 ×count(株数) 后喂给线性求解器。机制来自反编译游戏源码 + wiki 校准。
//
//   · 生长：累积「成熟值」；人工 GROWTH_RATE=1/600/s、野生 ×0.25(慢4倍)。最大成熟=cropDuration/600。
//   · 野生 = **不跑浇水/施肥消耗**（消费逻辑挂在 ReplantedStates，仅人工）→ **无输入端口**、只有输出(×0.25)。
//     食肉植物例外：猎物（飞行小动物/路过小动物）即使野生也要吃 → 以 meta.prey 提示（非材料边）。
//   · 变异（辐射亚种，每株至多 1 个）：改 产量×、成熟时间×、施肥×，可加固定副产；且**变异=不育(无种子)**。
//   · 增速：农业站「农夫之触」+100%；授粉 果虫+5%/Grubgrub+50%/拟蛾+25%(三选一，可与农业站叠)。
//     增速只提高**收割频率(产率)**，不改每次产量、不改浇水/施肥消耗(=提高水肥利用率)。
//   · 种子：人工收割概率 0.1+0.033×耕种(Botanist)等级；自然掉落无收获者，只保留基础10%。每次≤1；变异株不育。
//   · 植物外壳(PlantFiber)：有「改良耕种 II」技能时，收割部分植物额外掉 amount kg/次(植物固定值)。
// 主作物 = numProduced/cropDuration_s（个/s 或 kg/s）；目录需求先按每周期规划精度归一，再换回 g/s。
// ============================================================================
import { materials, nameOf, plants } from './database';
import { planningMassRate } from './planningPrecision';
import { specificHeatCapacityOf } from './heatModel';
import { carnivorePreyByEntity, carnivorePreyFor } from './liveCritter';
import { countedItemMassKg } from './itemUnitModel';
import {
  FARM_STATION_TOOLS_MASS_KG,
  FARM_STATION_TOOLS_MATERIAL_ID,
  SPACE_TREE_NECTAR_FEED_ID,
} from './specialMaterials';
import {
  GRUBGRUB_TENDING_ID,
  MIMIKA_TENDING_ID,
  SWEETLE_TENDING_ID,
} from './virtualResources';
import type { PlantConfig } from '../types';
import { cropProducts } from './plantHarvestProducts';

export type { PlantConfig };

const WILD_GROWTH = 0.25; // 野生生长速度倍率（×0.25，慢 4 倍）
const FARM_STATION_BOOST = 1.0; // 农业站「农夫之触」+100% 生长
// 农业站「农夫之触」：每次消耗 1 份/5kg 微肥、基础持续 1 周期；施加者农业属性每级延长 10%。
// 微肥由独立农业站节点使用肥料制作；施加的 15 秒劳动暂不进入稳态物料图。
export const FARM_STATION_FERTILIZER_KG = FARM_STATION_TOOLS_MASS_KG;
export const FARM_STATION_BASE_DURATION_SECONDS = 600;

// 冰霜小麦的稳态水肥账本采用显式周期事实，不从 dump 的近似 g/s 反推分数。
// src/data/oni/wiki/creature-plant-stats.json 的 ColdWheat 声明 Water 20、Dirt 5 kg/cycle。
// 当前游戏 ColdWheatConfig 的单精度声明分别为 0.033333335、0.008333334 kg/s
// （ILSpy 显示为 1f/30f、1f/120f）；这是周期模型校准，并非恢复原作者的精确有理源码。
export const COLD_WHEAT_WATER_KG_PER_CYCLE = 20;
export const COLD_WHEAT_DIRT_KG_PER_CYCLE = 5;

function nonnegativeFinite(value?: number): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

export function farmStationToolsPerCycle(farmingLevel?: number, targets = 1): number {
  return Math.max(0, targets) / (1 + 0.1 * nonnegativeFinite(farmingLevel));
}

export function farmStationToolsRateGs(farmingLevel?: number, targets = 1): number {
  const durationSeconds = FARM_STATION_BASE_DURATION_SECONDS * (1 + 0.1 * nonnegativeFinite(farmingLevel));
  return FARM_STATION_TOOLS_MASS_KG * 1000 * Math.max(0, targets) / durationSeconds;
}

/** 每次收获只进行一次布尔掉种判定，因此概率不得超过 1。 */
export function harvestSeedChance(farmingLevel?: number): number {
  return Math.min(1, 0.1 + 0.033 * nonnegativeFinite(farmingLevel));
}
export const NATURAL_HARVEST_SEED_CHANCE = 0.1;
// 成熟后「等待自然掉落」的时长(秒)：grown 态 oldAge 以 1/s 累积到 maxAge 才自动掉作物并重置。
// 反编译 Growing.maxAge 默认 2400s(=4 周期)；粘胶棕榈使用 12000s，拟芽为自收特例 0s。
export const MAX_AGE_SECONDS = 2400;
export const DEW_PALM_MAX_AGE_SECONDS = 12000;
export const BUTTERFLY_PLANT_MAX_AGE_SECONDS = 0;

// 乔木树(ForestTree)：主干消耗水肥，最多 5 根分枝；每根分枝独立成熟后可收获 300kg 木材。
// 主干第一阶段成熟后才开始长枝，稳态木材产率按持续满枝收割计算；种子不由收获产出。
export const FOREST_TREE_ID = 'ForestTree';
export const FOREST_TREE_MAX_BRANCHES = 5;
export const FOREST_TREE_BRANCH_GROWTH_CYCLES = 4.5;
export const FOREST_TREE_WOOD_KG_PER_BRANCH = 300;
export const FOREST_TREE_NATURAL_DROP_WAIT_CYCLES = 20;
export const isForestTreePlant = (plantId?: string): boolean => plantId === FOREST_TREE_ID;
export const clampForestTreeBranches = (branches?: number): number => Math.max(1, Math.min(FOREST_TREE_MAX_BRANCHES, Math.round(branches ?? FOREST_TREE_MAX_BRANCHES)));

// 漫殖藤主干(VineMother)：主干固定消耗 90kg 水/周期，左右各延伸最多 12 根藤蔓。
// 每根 VineBranch 独立经历 3 周期结果；成熟后若无人收获，再等 4 周期自然掉落。
// VineBranch 可接受农业站和授粉增速，但主干/枝条都没有 MutantPlant，不能发生植物变异。
export const VINE_MOTHER_ID = 'VineMother';
export const VINE_MAX_BRANCHES = 24;
export const VINE_BRANCH_GROWTH_CYCLES = 3;
export const VINE_NATURAL_DROP_WAIT_CYCLES = 4;
export const VINE_FRUIT_KG_PER_BRANCH = 1;
export const VINE_PLANT_FIBER_KG_PER_HARVEST = 6;
export const VINE_SEED_DROP_MULTIPLIER = 1 / 6;
export type VineMode = 'harvest' | 'drop';
export const isVineMotherPlant = (plantId?: string): boolean => plantId === VINE_MOTHER_ID;
export const clampVineBranches = (branches?: number): number => (
  Math.max(0, Math.min(VINE_MAX_BRANCHES, Math.round(branches ?? VINE_MAX_BRANCHES)))
);

// 塔藻(SeaTree)：根固定吃污染水/污染土，最多 8 个枝杈；枝杈成熟后每 3 周期长出 1 只藻蝌蚪。
// 若不收获，成熟藻蝌蚪会等待 OldAge 2400s=4 周期后自然释放；自然释放不触发 HarvestOnly 掉种。
export const SEA_TREE_ID = 'SeaTree';
export const SEA_TREE_MAX_BRANCHES = 8;
export const SEA_TREE_BRANCH_GROWTH_CYCLES = 3;
export const SEA_TREE_RELEASE_WAIT_CYCLES = 4;
export const SEA_FAIRY_MASS_KG = 5;
export const SEA_TREE_SEED_DROP_MULTIPLIER = 0.125;
export type SeaTreeMode = 'harvest' | 'release';
export const isSeaTreePlant = (plantId?: string): boolean => plantId === SEA_TREE_ID;
export const clampSeaTreeBranches = (branches?: number): number => Math.max(1, Math.min(SEA_TREE_MAX_BRANCHES, Math.round(branches ?? SEA_TREE_MAX_BRANCHES)));

// 烟囱珊瑚(OxyCoral)：非收获作物，人工消耗盐水+石灰，在顶部 3 格最高光照 >=2500 lux 时持续产氧。
export const OXY_CORAL_ID = 'OxyCoral';
export const OXY_CORAL_MIN_LUX = 2500;
export const OXY_CORAL_WIDTH = 3;
export const OXY_CORAL_HEIGHT = 2;
export const OXY_CORAL_SALT_WATER_SECONDS_PER_KG = 30; // 20kg/周期
export const OXY_CORAL_LIME_SECONDS_PER_KG = 120;      // 5kg/周期
export const CRITTER_TRAP_HYDROGEN_SECONDS_PER_KG = 24;
export const CRITTER_TRAP_WATER_SECONDS_PER_KG = 60;
export const OXY_CORAL_SALT_WATER_G_S = 1000 / OXY_CORAL_SALT_WATER_SECONDS_PER_KG;
export const OXY_CORAL_LIME_G_S = 1000 / OXY_CORAL_LIME_SECONDS_PER_KG;
export const OXY_CORAL_OXYGEN_G_S = 150;           // 1.5 复制人耗氧 = 90kg/周期
export const OXY_CORAL_WILD_MULTIPLIER = 0.25;
export const isOxyCoralPlant = (plantId?: string): boolean => plantId === OXY_CORAL_ID;
export const normalizeOxyCoralLitFraction = (fraction?: number): number => (
  Number.isFinite(fraction) ? Math.max(0, Math.min(1, Number(fraction))) : 1
);

// 氧齿蕨(Oxyfern)：吸收少量 CO2 并把水高效转为氧气；野生代谢 ×0.25 且不消耗水/泥土。
export const OXYFERN_ID = 'Oxyfern';
export const OXYFERN_WATER_G_S = 19000 / 600;     // 19kg/周期
export const OXYFERN_DIRT_G_S = 4000 / 600;       // 4kg/周期
export const OXYFERN_CO2_G_S = 0.625;             // 0.375kg/周期
export const OXYFERN_OXYGEN_G_S = 31.25;          // 18.75kg/周期，约 3.2 株/复制人
export const OXYFERN_WILD_MULTIPLIER = 0.25;
export const isOxyfernPlant = (plantId?: string): boolean => plantId === OXYFERN_ID;

// 冰息萝卜(Wheezewort)：吸入下方气体并从上方排出低 5°C 的同种气体。物质不净消耗，只删除热量。
export const WHEEZEWORT_ID = 'ColdBreather';
export const DEFAULT_WHEEZEWORT_GAS_ID = 'Oxygen';
export const WHEEZEWORT_VACUUM_ID = 'Vacuum';
/** 冰息萝卜的最高生长温度；环境物质在此温度下必须仍为气体。 */
export const WHEEZEWORT_MAX_GAS_CONDENSATION_C = 95;
const WHEEZEWORT_COMMON_GAS_ORDER = [
  'Oxygen', 'ContaminatedOxygen', 'CarbonDioxide', 'Hydrogen', 'ChlorineGas',
  'Methane', 'SourGas', 'EthanolGas', 'Fallout',
] as const;
const wheezewortCommonGasRank = new Map<string, number>(
  WHEEZEWORT_COMMON_GAS_ORDER.map((id, index) => [id, index]),
);
/**
 * 游戏数据库中在 95°C 仍保持气态的公开元素。
 * lowTemp 是气体凝结为液体的温度（K）；凝结点高于生长上限的气体无法作为冰息萝卜环境。
 */
export const WHEEZEWORT_GAS_OPTIONS = Object.freeze(
  materials
    .filter((material) => material.state === 'Gas'
      && (material.lowTemp == null || material.lowTemp - 273.15 <= WHEEZEWORT_MAX_GAS_CONDENSATION_C))
    .map((material) => material.id as string)
    .sort((left, right) => {
      const leftRank = wheezewortCommonGasRank.get(left);
      const rightRank = wheezewortCommonGasRank.get(right);
      if (leftRank != null || rightRank != null) return (leftRank ?? Number.MAX_SAFE_INTEGER) - (rightRank ?? Number.MAX_SAFE_INTEGER);
      return nameOf(left).localeCompare(nameOf(right), 'zh-CN');
    }),
);
/** 真空是无气体的环境状态，不参与换热；其余选项均为真实气态元素。 */
export const WHEEZEWORT_ENVIRONMENT_OPTIONS = Object.freeze([
  WHEEZEWORT_VACUUM_ID,
  ...WHEEZEWORT_GAS_OPTIONS,
]);
export const WHEEZEWORT_DOMESTIC_GAS_G_S = 1000;
export const WHEEZEWORT_WILD_GAS_G_S = 250;
export const WHEEZEWORT_COOLING_DELTA_C = 5;
export const WHEEZEWORT_PHOSPHORITE_G_S = 4000 / 600;
export const isWheezewortPlant = (plantId?: string): boolean => plantId === WHEEZEWORT_ID;
export const isWheezewortVacuum = (gasId?: string): boolean => gasId === WHEEZEWORT_VACUUM_ID;
export function normalizeWheezewortGasId(gasId?: string): string {
  return WHEEZEWORT_ENVIRONMENT_OPTIONS.includes(gasId ?? '')
    ? gasId!
    : DEFAULT_WHEEZEWORT_GAS_ID;
}
export function wheezewortCoolingKDTUPerS(gasId: string, wild = false): number {
  const normalizedGasId = normalizeWheezewortGasId(gasId);
  if (isWheezewortVacuum(normalizedGasId)) return 0;
  const flowGs = wild ? WHEEZEWORT_WILD_GAS_G_S : WHEEZEWORT_DOMESTIC_GAS_G_S;
  return specificHeatCapacityOf(normalizedGasId) * WHEEZEWORT_COOLING_DELTA_C * flowGs / 1000;
}

// 糖心树(SpaceTree)：树干吃雪，最多 5 个枝杈；枝杈按光照把树干储液填成花蜜，也可收获木材。
export const SPACE_TREE_ID = 'SpaceTree';
export type SpaceTreeMode = 'nectar' | 'seal' | 'wood';
export const SPACE_TREE_MAX_BRANCHES = 5;
export const SPACE_TREE_MIN_LUX = 300;
export const SPACE_TREE_OPTIMAL_LUX = 10000;
export const SPACE_TREE_SNOW_G_S = 100000 / 600;          // 100kg/周期
export const SPACE_TREE_STORAGE_KG = 20;
export const SPACE_TREE_OPTIMAL_PRODUCTION_SECONDS = 150; // 人工满 5 枝 20kg/150s = 80kg/周期
export const SPACE_TREE_WILD_PRODUCTION_MULTIPLIER = 0.25;
export const SPACE_TREE_BRANCH_GROWTH_CYCLES = 4.5;
export const SPACE_TREE_WOOD_KG_PER_BRANCH = 75;
export const SPACE_TREE_SEAL_KG_PER_CYCLE = 40;
export const isSpaceTreePlant = (plantId?: string): boolean => plantId === SPACE_TREE_ID;
export const clampSpaceTreeBranches = (branches?: number): number => Math.max(1, Math.min(SPACE_TREE_MAX_BRANCHES, Math.round(branches ?? SPACE_TREE_MAX_BRANCHES)));
export const clampSpaceTreeLux = (lux?: number): number => Math.max(0, Math.round(lux ?? SPACE_TREE_OPTIMAL_LUX));
export const spaceTreeLightProductivity = (lux?: number): number => {
  const l = clampSpaceTreeLux(lux);
  return l < SPACE_TREE_MIN_LUX ? 0 : Math.min(l / SPACE_TREE_OPTIMAL_LUX, 1);
};
export const spaceTreeNectarRate = (branches: number, lux: number, wild: boolean): number => {
  const branchFactor = clampSpaceTreeBranches(branches) / SPACE_TREE_MAX_BRANCHES;
  const fullRate = (SPACE_TREE_STORAGE_KG * 1000) / SPACE_TREE_OPTIMAL_PRODUCTION_SECONDS;
  return fullRate * branchFactor * spaceTreeLightProductivity(lux) * (wild ? SPACE_TREE_WILD_PRODUCTION_MULTIPLIER : 1);
};

// 虫果植物：不在贫瘠虫果芽/虫果芽之间自动切换，只做异化虫照料检查。
export const WORM_PLANT_ID = 'WormPlant';
export const SUPER_WORM_PLANT_ID = 'SuperWormPlant';
export const GARDEN_FOOD_PLANT_ID = 'GardenFoodPlant';
export const isWormPlantFamily = (plantId?: string): boolean => plantId === WORM_PLANT_ID || plantId === SUPER_WORM_PLANT_ID;
export const isGardenFoodPlant = (plantId?: string): boolean => plantId === GARDEN_FOOD_PLANT_ID;

export const plantAllowsMutation = (plantId: string): boolean => {
  const p = plants.find((x) => x.id === plantId) as any;
  return !isForestTreePlant(plantId) && !isVineMotherPlant(plantId) && !isSeaTreePlant(plantId) && !isOxyCoralPlant(plantId) && !isOxyfernPlant(plantId) && !isWheezewortPlant(plantId) && p?.allowMutation !== false;
};
export const plantAllowsFarmStation = (plantId: string): boolean => {
  const p = plants.find((x) => x.id === plantId) as any;
  return !isOxyCoralPlant(plantId) && !isOxyfernPlant(plantId) && !isWheezewortPlant(plantId) && p?.allowFarmStation !== false;
};
export const plantAllowsFarmStationForConfig = (plantId: string, config: Pick<PlantConfig, 'spaceTreeMode'>): boolean => (
  plantAllowsFarmStation(plantId)
  && (!isSpaceTreePlant(plantId) || (config.spaceTreeMode ?? 'nectar') === 'wood')
);
export const plantHasActiveFarmStation = (plantId: string, config: PlantConfig): boolean => (
  config.farmStation === true && plantAllowsFarmStationForConfig(plantId, config)
);
export const farmStationTargetCount = (plantId: string, config: PlantConfig): number => {
  if (!plantAllowsFarmStationForConfig(plantId, config)) return 0;
  if (isForestTreePlant(plantId)) return clampForestTreeBranches(config.forestTreeBranches);
  if (isVineMotherPlant(plantId)) return clampVineBranches(config.vineBranches);
  if (isSeaTreePlant(plantId)) return clampSeaTreeBranches(config.seaTreeBranches);
  if (isSpaceTreePlant(plantId)) return clampSpaceTreeBranches(config.spaceTreeBranches);
  return 1;
};
export const plantAllowsPollination = (plantId: string): boolean => !isSeaTreePlant(plantId) && !isOxyCoralPlant(plantId) && !isOxyfernPlant(plantId) && !isWheezewortPlant(plantId) && !isSpaceTreePlant(plantId);
// ── 授粉者（三种，互斥；都是 Maturity multiplier，可与农业站叠）──────────────────────────────
// 增速：甜素甲虫 +5% / 虫果果虫(Grubgrub) +50% / 拟蛾(Mimika) +25%。
// 供给链统一为普通可守恒端口：
//   · 被照料植物每个目标每周期消耗 1 次对应照料；乔木树每根有效分枝算一个目标。
//   · 甜素甲虫/虫果果虫开启照料后各产 8 次/周期·只。
//   · 拟芽可独立选择输出拟蛾或拟种，并可另行开启 10 次拟蛾照料/周期·株；
//     PollinateMonitor 明确排除 ButterflyPlant，因此这些照料只能供给其它植物。
export type PollinatorKey = 'sweetle' | 'grubgrub' | 'mimika';
export interface Pollinator {
  key: PollinatorKey;
  label: string;             // 中文名（游戏内）
  boost: number;             // 增速倍率
  tendingMaterial: string;   // 新计算图中流转的「照料次数」虚拟资源 id
}

// 每只授粉株数 = 照料效果时长 ÷ 单次冷却（稳态下 1 只能同时维持的株数）。反编译校准(ALL.cs)：
//   · 拟蛾(Butterfly)：PollinateMonitor，效果 ButterflyPollinated 600s / SEARCH_COOLDOWN 60s → 10 株。
//   · 甜素甲虫/虫果果虫(Divergent)：CropTendingMonitor，numCropsTendedPerCycle=8 → 冷却=600/8=75s，
//     效果(DivergentCropTended / DivergentCropTendedWorm) 600s → 600/75 = 8 株。两者都 8，仅增速不同(+5%/+50%)。
export const BUTTERFLY_MATERIAL = 'Butterfly';
export const BUTTERFLY_SEED_MATERIAL = 'ButterflyPlantSeed'; // 拟种 = 拟蛾死亡掉落（由「拟蛾死亡」配方产出）

export const POLLINATORS: Record<PollinatorKey, Pollinator> = {
  sweetle:  { key: 'sweetle',  label: '甜素甲虫', boost: 0.05, tendingMaterial: SWEETLE_TENDING_ID },
  grubgrub: { key: 'grubgrub', label: '虫果果虫', boost: 0.5,  tendingMaterial: GRUBGRUB_TENDING_ID },
  mimika:   { key: 'mimika',   label: '拟蛾',     boost: 0.25, tendingMaterial: MIMIKA_TENDING_ID },
};
export const POLLINATOR_KEYS = Object.keys(POLLINATORS) as PollinatorKey[];

/** 授粉行为实际命中的 Growing 目标数；乔木树每根有效分枝都是独立目标。 */
export function plantPollinationTargetCount(plantId: string, config: PlantConfig): number {
  if (isForestTreePlant(plantId)) return clampForestTreeBranches(config.forestTreeBranches);
  if (isVineMotherPlant(plantId)) return clampVineBranches(config.vineBranches);
  return 1;
}
export const plantPollinationTargetUnit = (plantId: string): '株' | '枝' => (
  isForestTreePlant(plantId) || isVineMotherPlant(plantId) ? '枝' : '株'
);
export const DIVERGENT_POLLINATORS: PollinatorKey[] = ['sweetle', 'grubgrub'];
export const hasDivergentTending = (config: Pick<PlantConfig, 'pollination'>): boolean => config.pollination === 'sweetle' || config.pollination === 'grubgrub';
export const plantPollinatorKeys = (plantId: string): PollinatorKey[] => (
  // 反编译 PollinateMonitor.Def.IsHarvestablePlant：拟蛾硬编码跳过所有 ButterflyPlant。
  plantId === SUPER_WORM_PLANT_ID || plantId === 'ButterflyPlant'
    ? DIVERGENT_POLLINATORS
    : POLLINATOR_KEYS
);
export const normalizePlantPollination = (plantId: string, pollination?: PlantConfig['pollination']): PlantConfig['pollination'] => {
  if (!pollination || !plantAllowsPollination(plantId)) return null;
  return plantPollinatorKeys(plantId).includes(pollination) ? pollination : null;
};

const pollinationBoost = (config: PlantConfig): number => (
  config.pollination ? POLLINATORS[config.pollination].boost : 0
);

type PlantGrowthProfile = {
  productiveFraction: number;
  activeGrowthSpeedMul: number;
  effectiveGrowthSpeedMul: number;
};

function plantGrowthProfile(plantId: string, config: PlantConfig, hasFarmStation: boolean): PlantGrowthProfile {
  const required = isGardenFoodPlant(plantId);
  const pollinated = !!config.pollination;
  const productiveFraction = required ? (pollinated ? 1 : 0) : 1;
  const selectedBoost = config.pollination ? POLLINATORS[config.pollination].boost : 0;
  const activeGrowthSpeedMul = 1
    + (hasFarmStation ? FARM_STATION_BOOST : 0)
    + selectedBoost;
  return {
    productiveFraction,
    activeGrowthSpeedMul,
    effectiveGrowthSpeedMul: productiveFraction * activeGrowthSpeedMul,
  };
}

export const DEFAULT_PLANT_CONFIG: PlantConfig = { wild: false, mutation: null };
export const MIMIKA_PLANT_ID = 'ButterflyPlant';
export type MimikaOutput = NonNullable<PlantConfig['mimikaOutput']>;

/** 旧画布没有该字段时按新的完整生命周期模式解释。 */
export function mimikaOutputOf(config: Pick<PlantConfig, 'mimikaOutput'>): MimikaOutput {
  return config.mimikaOutput === 'live' ? 'live' : 'seed';
}

/** 拟芽的产物去向与拟蛾照料相互独立；旧画布未写照料开关时默认开启。 */
export function normalizeMimikaLifecycleConfig(
  plantId: string,
  config: PlantConfig,
): PlantConfig {
  if (plantId !== MIMIKA_PLANT_ID) return config;
  const mimikaOutput = mimikaOutputOf(config);
  return {
    ...config,
    mimikaOutput,
    provideTending: config.provideTending !== false,
  };
}

/**
 * Fill the minimum cross-setting prerequisites required for an executable
 * plant witness. This is shared by provider capabilities, MaterialDetail
 * direct placement, and coverage checks so none of those paths can claim a
 * port that the configured plant cannot actually produce.
 */
export function operationalPlantConfig(
  plantId: string,
  config: PlantConfig = DEFAULT_PLANT_CONFIG,
): PlantConfig {
  const prey = defaultCarnivorePlantPrey(plantId);
  return normalizeMimikaLifecycleConfig(plantId, {
    ...DEFAULT_PLANT_CONFIG,
    ...config,
    ...(prey && !config.prey ? { prey } : {}),
    ...(plantId === 'GardenFoodPlant' && !config.pollination
      ? { pollination: 'mimika' as const }
      : {}),
  });
}

export interface PlantMutation {
  id: string;
  name: string;
  yieldMult: number; // ×每次产量
  maturityMult: number; // ×成熟时间（>1 慢、<1 快；产率 ÷ 它）
  fertilizerMult: number; // ×浇水/施肥消耗
  byproduct?: { materialId: string; amount: number }; // 每次收割固定副产
  note?: string;
}
// 10 种变异（反编译 Db.PlantMutations）；中文名按游戏惯例。非原种皆**不育(无种子)**、且需 250 辐射/周期维持。
// 反编译校准(Database/PlantMutations.cs)。中文名 = 游戏官方译名(原先多处错译,2026-06-29 修)。
//  YieldAmount/Maturity/Fertilizer 均为 multiplier 修正:总值 = 基础 ×(1+Σ修正),故 +1f=×2、-0.25f=×0.75、-0.75f=×0.25(成熟时间↓=增速↑)。
//  注:loadedWithFruit(富饶) 的 HarvestTime ×5 只作用于火箭收割模块、不影响常规种植格,故 maturityMult 保持 1。
export const PLANT_MUTATIONS: PlantMutation[] = [
  { id: 'rottenHeaps', name: '旺盛', yieldMult: 1, maturityMult: 0.25, fertilizerMult: 1.5, byproduct: { materialId: 'RotPile', amount: 4 }, note: '需黑暗·成熟×4快' },
  { id: 'loadedWithFruit', name: '富饶', yieldMult: 2, maturityMult: 1, fertilizerMult: 1.2, note: '需光照' },
  { id: 'extremelyTight', name: '超专化', yieldMult: 2, maturityMult: 1, fertilizerMult: 1 },
  { id: 'moderatelyTight', name: '专化', yieldMult: 1.5, maturityMult: 1, fertilizerMult: 1 },
  { id: 'moderatelyLoose', name: '温和', yieldMult: 0.75, maturityMult: 1, fertilizerMult: 0.5 },
  { id: 'sunnySpeed', name: '绿叶', yieldMult: 1, maturityMult: 0.5, fertilizerMult: 1.25, note: '需光照·成熟×2快' },
  { id: 'slowBurn', name: '野化', yieldMult: 1, maturityMult: 4.5, fertilizerMult: 0.1 },
  { id: 'bonusLice', name: '多虱', yieldMult: 1, maturityMult: 1, fertilizerMult: 1.25, byproduct: { materialId: 'BasicPlantFood', amount: 1 } },
  { id: 'blooms', name: '盛开', yieldMult: 1, maturityMult: 1, fertilizerMult: 1, note: '+装饰，无产量影响' },
  { id: 'heavyFruit', name: '硕果', yieldMult: 1, maturityMult: 1, fertilizerMult: 1.25, note: '果实成熟立即掉落，无产量影响' },
];
export const mutationById = (id?: string | null): PlantMutation | undefined => (id ? PLANT_MUTATIONS.find((m) => m.id === id) : undefined);

export type PlantHarvestMode = NonNullable<PlantConfig['harvestMode']>;
export type PlantHarvestModeAvailability = 'switchable' | 'forced-natural' | 'unsupported';

/**
 * Which harvest modes the actual prefab can enter. Growing's ordinary OldAge
 * path is shared by crop plants, while these bespoke prefabs either expose
 * their own path or deliberately disable automatic harvesting.
 */
export function plantHarvestModeAvailability(
  plantId: string,
  config: Pick<PlantConfig, 'mutation'> = {},
): PlantHarvestModeAvailability {
  if (plantId === MIMIKA_PLANT_ID) return 'forced-natural';
  if (plantId === 'CritterTrapPlant' || plantId === 'Clam' || isSpaceTreePlant(plantId)) return 'unsupported';
  if (plantAllowsMutation(plantId) && config.mutation === 'heavyFruit') return 'forced-natural';
  if (isForestTreePlant(plantId) || isVineMotherPlant(plantId) || isSeaTreePlant(plantId)) return 'switchable';
  const p = plants.find((item) => item.id === plantId) as any;
  return cropProducts(p?.produces).length > 0 && Number(p.produces.cropDuration_s) > 0
    ? 'switchable'
    : 'unsupported';
}

/** New unified field wins; legacy special-plant fields remain readable. */
export function plantHarvestModeOf(plantId: string, config: PlantConfig): PlantHarvestMode {
  const availability = plantHarvestModeAvailability(plantId, config);
  if (availability === 'forced-natural') return 'natural';
  if (availability === 'unsupported') return 'manual';
  if (config.harvestMode === 'natural' || config.harvestMode === 'manual') return config.harvestMode;
  if (isVineMotherPlant(plantId) && config.vineMode === 'drop') return 'natural';
  if (isSeaTreePlant(plantId) && config.seaTreeMode === 'release') return 'natural';
  return 'manual';
}

/** Mature waiting time is real time and is not shortened by growth boosts. */
export function plantNaturalDropWaitCycles(plantId: string, config: PlantConfig): number {
  if (plantHarvestModeOf(plantId, config) !== 'natural') return 0;
  if (plantHarvestModeAvailability(plantId, config) === 'forced-natural') return 0;
  if (isForestTreePlant(plantId)) return FOREST_TREE_NATURAL_DROP_WAIT_CYCLES;
  if (isVineMotherPlant(plantId)) return VINE_NATURAL_DROP_WAIT_CYCLES;
  if (isSeaTreePlant(plantId)) return SEA_TREE_RELEASE_WAIT_CYCLES;
  const p = plants.find((item) => item.id === plantId) as any;
  const seconds = p?.maxAgeSeconds
    ?? (plantId === 'DewPalm' ? DEW_PALM_MAX_AGE_SECONDS : MAX_AGE_SECONDS);
  return Math.max(0, Number(seconds) || 0) / 600;
}

export function spaceTreeLightRequirement(mutationId?: string | null): Readonly<{ minLux: number; requiresDarkness: boolean }> {
  return {
    minLux: SPACE_TREE_MIN_LUX
      + (mutationId === 'loadedWithFruit' ? 200 : mutationId === 'sunnySpeed' ? 1000 : 0),
    requiresDarkness: mutationId === 'rottenHeaps',
  };
}

export function spaceTreeLightSatisfied(lux: number, mutationId?: string | null): boolean {
  const requirement = spaceTreeLightRequirement(mutationId);
  return requirement.requiresDarkness ? clampSpaceTreeLux(lux) === 0 : clampSpaceTreeLux(lux) >= requirement.minLux;
}

export type PlantRateFactSource = 'game-data' | 'current-setting' | 'model-rule';

export type PlantRateFactor = Readonly<{
  label: string;
  value: number;
  source: PlantRateFactSource;
}>;

export type PlantPortCalculation = Readonly<
  | {
      /**
       * Multiple simultaneous mechanisms can feed one physical material
       * output. Keep every component derivation while exposing their sum as
       * the single canvas port.
       */
      kind: 'parallel-sum';
      terms: readonly PlantPortCalculation[];
    }
  | {
      kind: 'harvest-output';
      baseAmountPerHarvestKg: number;
      baseAmountSource: 'game-data' | 'current-setting';
      perHarvestMultiplier: number;
      baseHarvestsPerCycle: number;
      productiveFraction: number;
      baseGrowthMultiplier: number;
      farmStationGrowthBonus: number;
      pollinationGrowthBonus: number;
      wildGrowthMultiplier: number;
      maturityTimeMultiplier: number;
    }
  | {
      kind: 'cultivation-input';
      baseRateGs: number;
      /** 有独立周期事实时保留原始量；否则显式归一目录速率。 */
      baseAmountPerCycleKg?: number;
      baseAmountSource?: PlantRateFactSource;
      rawBaseRateGs?: number;
      fertilizerMultiplier: number;
      productiveFraction: number;
    }
  | {
      kind: 'environment-input';
      baseRateGs: number;
      rawBaseRateGs: number;
      environmentMultiplier: number;
      productiveFraction: number;
    }
  | {
      kind: 'farm-station-input';
      massPerApplicationKg: number;
      baseApplicationsPerCycle: number;
      durationMultiplier: number;
      targetCount?: number;
    }
  | {
      kind: 'pollination-service';
      fullCoverageRate: number;
      /** 原始每周期照料次数；保留来源，不能从已换算的 g/s 反推。 */
      fullCoverageVisitsPerCycle?: number;
      targetCount?: number;
    }
  | {
      kind: 'tending-output';
      visitsPerCycle: number;
    }
  | {
      /** 乔木树每根分枝独立成熟；农业站与授粉加成共同作用于分枝生长频率。 */
      kind: 'branch-harvest-output';
      amountPerBranchKg: number;
      amountLabel: string;
      baseBranchEventsPerCycle: number;
      branchCount: number;
      branchCountLabel: string;
      baseGrowthMultiplier: number;
      farmStationGrowthBonus: number;
      pollinationGrowthBonus: number;
      wildGrowthMultiplier: number;
    }
  | {
      /** A rate stored verbatim in authoritative game data or a named model rule. */
      kind: 'direct-rate';
      rate: number;
      unitId: 'g/second/process' | 'kDTU/second/process';
      factLabel: string;
      source: Extract<PlantRateFactSource, 'game-data' | 'model-rule'>;
    }
  | {
      /** An authoritative base rate multiplied by explicit configuration factors. */
      kind: 'scaled-rate';
      baseRate: number;
      unitId: 'g/second/process' | 'kDTU/second/process';
      baseRateLabel: string;
      baseRateSource: PlantRateFactSource;
      factors: readonly PlantRateFactor[];
    }
  | {
      /** A per-event mass multiplied by the event frequency of one plant. */
      kind: 'event-rate';
      amountPerEventKg: number;
      amountLabel: string;
      amountSource: PlantRateFactSource;
      eventsPerCycle: number;
      frequencyLabel: string;
      frequencySource: PlantRateFactSource;
    }
  | {
      /** Wheezewort heat deletion from gas flow, heat capacity and temperature drop. */
      kind: 'cooling-rate';
      gasFlowGs: number;
      gasLabel: string;
      specificHeatCapacity: number;
      temperatureDropC: number;
    }
>;

export interface PlantPort {
  materialId: string;
  rate: number;
  /**
   * 与端口数值同时产生的推导记录。统一 Provider 只投影这份记录，
   * 不在说明层重新实现植物算法。所有实际端口必须附带原生记录；
   * 留空会触发 Provider 的 native-only 门禁。
   */
  calculation: PlantPortCalculation;
}

function mergeParallelPlantPorts(ports: readonly PlantPort[]): PlantPort[] {
  const merged: PlantPort[] = [];
  const indexByIdentity = new Map<string, number>();
  for (const port of ports) {
    const identity = port.materialId;
    const existingIndex = indexByIdentity.get(identity);
    if (existingIndex == null) {
      indexByIdentity.set(identity, merged.length);
      merged.push(port);
      continue;
    }
    const existing = merged[existingIndex];
    merged[existingIndex] = {
      ...existing,
      rate: existing.rate + port.rate,
      calculation: {
        kind: 'parallel-sum',
        terms: [
          ...(existing.calculation.kind === 'parallel-sum'
            ? existing.calculation.terms
            : [existing.calculation]),
          ...(port.calculation.kind === 'parallel-sum'
            ? port.calculation.terms
            : [port.calculation]),
        ],
      },
    };
  }
  return merged;
}

export interface PlantPorts {
  inputs: PlantPort[];
  outputs: PlantPort[];
  meta: {
    harvestPerCycle: number; // 每周期产出事件次数（人工收割或自然掉落）
    harvestMode?: PlantHarvestMode;
    harvestModeAvailability?: PlantHarvestModeAvailability;
    growthCycles?: number;       // 从重置到成熟的周期数
    harvestWaitCycles?: number;  // 成熟后等待自然掉落的周期数
    harvestCycleCycles?: number; // 生长 + 等待的完整产出周期
    growthSpeedMul: number; // 总增速倍率（农业站 + 授粉）
    cropPerHarvest: number; // 每次收割主作物量（含产量变异）
    sterile: boolean; // 变异不育
    mutationName?: string;
    prey?: string; // 食肉植物猎物（提示用，非材料边）
    carnivore?: string;     // 食肉类型 'flytrap' | 'crittertrap'（有则走活体捕食模型）
    carnivorePrey?: string; // 已选捕食活体实体 id（空=未选）
    digestCycles?: number;  // 消化一只所需周期（露饵花12/捕草30，野生×4）
    wild: boolean;
    output?: 'crop' | 'growth'; // 输出模式
    growthOutput?: number;      // 生长度输出 g/s/株（仅 growth 模式）
    dropRatio?: number;         // 自然掉落比例 R（仅 growth 模式；每 1kg 生长度→R kg 作物）
    cropId?: string;            // 主作物 id（自然掉落目标）
    forestTree?: boolean;       // 乔木树专属模型
    forestTreeBranches?: number;
    forestTreeWoodRate?: number;
    forestTreeBranchCycles?: number;
    vineMother?: boolean;        // 漫殖藤主干专属模型
    vineMode?: VineMode;
    vineBranches?: number;
    vineFruitCycles?: number;
    vineDropWaitCycles?: number;
    vineFruitRate?: number;
    seaTree?: boolean;          // 塔藻专属模型
    seaTreeMode?: SeaTreeMode;
    seaTreeBranches?: number;
    seaTreeFruitCycles?: number;
    seaTreeReleaseWaitCycles?: number;
    seaFairiesPerCycle?: number;
    oxyCoral?: boolean;          // 烟囱珊瑚专属模型
    oxyCoralLit?: boolean;
    oxyCoralLitFraction?: number;
    oxyCoralMinLux?: number;
    oxyCoralOxygenRate?: number; // 当前配置下的产氧 g/s/株
    oxyfern?: boolean;            // 氧齿蕨专属模型
    oxyfernOxygenRate?: number;
    oxyfernCO2Rate?: number;
    wheezewort?: boolean;          // 冰息萝卜专属模型
    wheezewortGasId?: string;
    wheezewortGasFlowGs?: number;
    wheezewortCoolingDeltaC?: number;
    wheezewortCoolingKDTUPerS?: number;
    spaceTree?: boolean;          // 糖心树专属模型
    spaceTreeMode?: SpaceTreeMode;
    spaceTreeBranches?: number;
    spaceTreeLux?: number;
    spaceTreeMinLux?: number;
    spaceTreeRequiresDarkness?: boolean;
    spaceTreeProductivity?: number;
    spaceTreeNectarRate?: number; // 当前配置下的花蜜/直饮容量 g/s/株
    spaceTreeSealsSupported?: number;
    spaceTreeWoodRate?: number;
    wormPlant?: boolean;           // 虫果/贫瘠虫果专属：异化虫照料检查
    divergentTending?: boolean;
    divergentTendingRequired?: boolean;
    divergentTendingMode?: 'spindly' | 'super';
    pollinationRequired?: boolean; // 汗甜玉米专属：必须授粉才生长
    missingRequiredPollination?: boolean;
    pollinationWarning?: string;
    // ── 灌溉液体「多配方」(对标小动物多食物)：同格只能一种液体 → 多液体=互斥可选；多选→桥接拆 per-液体配方分配 ──
    irrigationOptions: string[];                           // 全部可选灌溉液体 element id（UI 配方卡用）
    irrigationPorts: { el: string; inPort: PlantPort }[];  // 选中液体的输入端口（桥接拆 per-液体配方）
    sharedInputs: PlantPort[];                             // 非液体输入（施肥/link）——多灌溉各配方共享
    sharedOutputs: PlantPort[];                            // 全部输出（作物/种子/外壳/副产，不随液体变）
    multiIrrigation: boolean;                              // 选了 ≥2 种灌溉液体
  };
}

/** 该植物选中的灌溉液体（多选 irrigationEls 过滤到合法项且保留顺序；缺省取首条）。单灌溉=[那一种]；无灌溉=[]。对标 critterFoodIds。 */
export function plantIrrigationEls(config: PlantConfig, plantId: string): string[] {
  const all = (((plants.find((x) => x.id === plantId) as any)?.irrigation || []) as { element: string }[]).map((i) => i.element);
  if (!all.length) return [];
  const sel = (config.irrigationEls ?? []).filter((e) => all.includes(e));
  return sel.length ? sel : [all[0]];
}

/** 核心：算一株植物在给定配置下的全部端口速率 + 展示派生量。 */
// 食肉植物端口（活体捕食模型，对标霸王鹦）：选定活体猎物(prey)→ 消化 digestCyc 周期 → 产物。
//  露饵花:活体飞行类 → 琥珀 264kg/只·12周期(野生×4),无水肥。捕草:活体陆地类 → 植物肉 10kg/只·30周期 + 人工污水16.7g/s入 + 氢气41.7g/s出(消化中常量)。
//  猎物输入按活体计数质量(只/周期×每只质量×1000/600 g/s)。未选猎物 → 空 I/O(面板显选择器)。
const KG_CYC_TO_GS = 1000 / 600;
export const TENDING_VISITS_PER_TARGET_CYCLE = 1;
export const MIMIKA_TENDING_VISITS_PER_CYCLE = 10;

/** 新照料资源的需求：开启后每个目标每周期完整消耗 1 次。 */
export function pollinatorTendingRateForPlant(
  plantId: string,
  config: PlantConfig,
): number {
  return TENDING_VISITS_PER_TARGET_CYCLE
    * plantPollinationTargetCount(plantId, config)
    * KG_CYC_TO_GS;
}

function addPollinationTendingInput(
  inputs: PlantPort[],
  plantId: string,
  config: PlantConfig,
): void {
  if (!config.pollination) return;
  const targetCount = plantPollinationTargetCount(plantId, config);
  inputs.push({
    materialId: POLLINATORS[config.pollination].tendingMaterial,
    rate: TENDING_VISITS_PER_TARGET_CYCLE * targetCount * KG_CYC_TO_GS,
    calculation: {
      kind: 'pollination-service',
      fullCoverageRate: TENDING_VISITS_PER_TARGET_CYCLE * KG_CYC_TO_GS,
      fullCoverageVisitsPerCycle: TENDING_VISITS_PER_TARGET_CYCLE,
      targetCount,
    },
  });
}

function directRateCalculation(
  rate: number,
  factLabel: string,
  source: 'game-data' | 'model-rule' = 'game-data',
  unitId: 'g/second/process' | 'kDTU/second/process' = 'g/second/process',
): Extract<PlantPortCalculation, { kind: 'direct-rate' }> {
  return { kind: 'direct-rate', rate, unitId, factLabel, source };
}

function cultivationInputPort(
  plantId: string,
  materialId: string,
  rawBaseRateGs: number,
  fertilizerMultiplier: number,
  productiveFraction: number,
): PlantPort {
  const baseAmountPerCycleKg = plantId === 'ColdWheat'
    ? materialId === 'Water' ? COLD_WHEAT_WATER_KG_PER_CYCLE
      : materialId === 'Dirt' ? COLD_WHEAT_DIRT_KG_PER_CYCLE : undefined
    : undefined;
  const baseRateGs = baseAmountPerCycleKg == null
    ? planningMassRate(rawBaseRateGs).rateGs : baseAmountPerCycleKg * KG_CYC_TO_GS;
  return {
    materialId,
    rate: baseRateGs * fertilizerMultiplier * productiveFraction,
    calculation: {
      kind: 'cultivation-input',
      baseRateGs,
      ...(baseAmountPerCycleKg == null ? { rawBaseRateGs } : { baseAmountPerCycleKg, baseAmountSource: 'model-rule' as const }),
      fertilizerMultiplier,
      productiveFraction,
    },
  };
}

function scaledRateCalculation(
  baseRate: number,
  baseRateLabel: string,
  factors: readonly PlantRateFactor[],
  baseRateSource: PlantRateFactSource = 'game-data',
  unitId: 'g/second/process' | 'kDTU/second/process' = 'g/second/process',
): Extract<PlantPortCalculation, { kind: 'scaled-rate' }> {
  return { kind: 'scaled-rate', baseRate, unitId, baseRateLabel, baseRateSource, factors };
}

function eventRateCalculation(
  amountPerEventKg: number,
  amountLabel: string,
  eventsPerCycle: number,
  frequencyLabel: string,
  amountSource: PlantRateFactSource = 'game-data',
  frequencySource: PlantRateFactSource = 'current-setting',
): Extract<PlantPortCalculation, { kind: 'event-rate' }> {
  return {
    kind: 'event-rate',
    amountPerEventKg,
    amountLabel,
    amountSource,
    eventsPerCycle,
    frequencyLabel,
    frequencySource,
  };
}

function farmStationCalculation(
  config: PlantConfig,
  targetCount = 1,
): Extract<PlantPortCalculation, { kind: 'farm-station-input' }> {
  const durationSeconds = FARM_STATION_BASE_DURATION_SECONDS * (1 + 0.1 * nonnegativeFinite(config.farmStationFarmingLevel));
  return {
    kind: 'farm-station-input',
    massPerApplicationKg: FARM_STATION_TOOLS_MASS_KG,
    baseApplicationsPerCycle: 1,
    durationMultiplier: durationSeconds / FARM_STATION_BASE_DURATION_SECONDS,
    targetCount,
  };
}

function branchHarvestCalculation(
  amountPerBranchKg: number,
  amountLabel: string,
  branchCount: number,
  branchCountLabel: string,
  baseGrowthCycles: number,
  farmStationGrowthBonus: number,
  pollinationGrowthBonus: number,
  wildGrowthMultiplier: number,
): Extract<PlantPortCalculation, { kind: 'branch-harvest-output' }> {
  return {
    kind: 'branch-harvest-output',
    amountPerBranchKg,
    amountLabel,
    baseBranchEventsPerCycle: baseGrowthCycles > 0 ? 1 / baseGrowthCycles : 0,
    branchCount,
    branchCountLabel,
    baseGrowthMultiplier: 1,
    farmStationGrowthBonus,
    pollinationGrowthBonus,
    wildGrowthMultiplier,
  };
}

function carnivorePlantPorts(p: any, config: PlantConfig): PlantPorts {
  const carnivore = p.carnivore as 'flytrap' | 'crittertrap';
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  // 农业站+授粉 = Maturity 增速(消化更快)。变异只对保留 MutantPlant 的植物生效；
  // 土星动物捕草在 prefab 初始化时明确销毁该组件，因此旧画布残留的变异配置也必须在模型层忽略。
  const mut = plantAllowsMutation(p.id) ? mutationById(config.mutation) : undefined;
  const yieldMul = mut?.yieldMult ?? 1;
  const maturityMul = mut?.maturityMult ?? 1;
  const sterile = !!mut;
  const hasFarmStation = plantHasActiveFarmStation(p.id, config);
  const growthSpeedMul = 1 + (hasFarmStation ? FARM_STATION_BOOST : 0) + pollinationBoost(config);
  // 消化周期 = 基础(露饵花12/捕草30) × 野生(×4) × 变异成熟系数 ÷ 增速(农业站+授粉)。
  const digestCyc = (carnivore === 'flytrap' ? 12 : 30) * (config.wild ? 4 : 1) * maturityMul / growthSpeedMul;
  const harvestMode = plantHarvestModeOf(p.id, config);
  const harvestWaitCycles = carnivore === 'flytrap' ? plantNaturalDropWaitCycles(p.id, config) : 0;
  const harvestCycleCycles = digestCyc + harvestWaitCycles;
  const prey = carnivorePreyByEntity(carnivore, config.prey);
  const cropId = p.produces?.cropId as string | undefined;
  const cropKgPerDigest = (p.produces?.numProduced ?? 0) * (countedItemMassKg(cropId) ?? 1);
  if (prey && digestCyc > 0) {
    const digestionEventsPerCycle = harvestCycleCycles > 0 ? 1 / harvestCycleCycles : 0;
    inputs.push({
      materialId: prey.liveId,
      rate: digestionEventsPerCycle * prey.massKg * KG_CYC_TO_GS,
      calculation: eventRateCalculation(
        prey.massKg,
        '每只猎物的账本质量',
        digestionEventsPerCycle,
        '当前消化频率',
      ),
    }); // 1只/digestCyc(活体计数质量口径)
    if (carnivore === 'flytrap') {
      outputs.push({
        materialId: 'Amber',
        rate: cropKgPerDigest * yieldMul * digestionEventsPerCycle * KG_CYC_TO_GS,
        calculation: eventRateCalculation(
          cropKgPerDigest * yieldMul,
          '每次消化的琥珀产量',
          digestionEventsPerCycle,
          '当前消化频率',
          yieldMul === 1 ? 'game-data' : 'current-setting',
        ),
      });
      // 露饵花收获掉种(seedOnHarvest)+ 非变异 + 考虑种子:概率/digestCyc
      if (config.considerSeeds && p.seedOnHarvest && p.seedId && !sterile) {
        const chance = harvestMode === 'natural'
          ? NATURAL_HARVEST_SEED_CHANCE
          : harvestSeedChance(config.farmingLevel);
        outputs.push({
          materialId: p.seedId,
          rate: chance * digestionEventsPerCycle * KG_CYC_TO_GS,
          calculation: eventRateCalculation(
            chance,
            harvestMode === 'natural' ? '每次自然掉落的基础种子期望数量' : '每次人工收获的种子期望数量',
            digestionEventsPerCycle,
            '当前消化频率',
            'current-setting',
          ),
        });
      }
    } else {
      outputs.push({
        materialId: 'PlantMeat',
        rate: (cropKgPerDigest * yieldMul / digestCyc) * KG_CYC_TO_GS,
        calculation: eventRateCalculation(
          cropKgPerDigest * yieldMul,
          '每次消化的植物肉产量',
          digestionEventsPerCycle,
          '当前消化频率',
          yieldMul === 1 ? 'game-data' : 'current-setting',
        ),
      });
      outputs.push({
        materialId: 'Hydrogen',
        rate: 1000 / CRITTER_TRAP_HYDROGEN_SECONDS_PER_KG,
        calculation: directRateCalculation(1000 / CRITTER_TRAP_HYDROGEN_SECONDS_PER_KG, '消化期间的氢气产率', 'game-data'),
      });  // 25kg/周期 = 41.67 g/s(消化中常量,不随增速变)
      if (!config.wild) {
        inputs.push({
          materialId: 'DirtyWater',
          rate: 1000 / CRITTER_TRAP_WATER_SECONDS_PER_KG,
          calculation: directRateCalculation(1000 / CRITTER_TRAP_WATER_SECONDS_PER_KG, '人工种植消化期间的污染水需求', 'game-data'),
        }); // 人工 10kg/周期 = 16.67 g/s；野生不进入 ReplantedStates，不灌溉。
      }
    }
    if (mut?.byproduct) outputs.push({
      materialId: mut.byproduct.materialId,
      rate: mut.byproduct.amount * digestionEventsPerCycle * KG_CYC_TO_GS,
      calculation: eventRateCalculation(
        mut.byproduct.amount,
        '每次消化的变异副产量',
        digestionEventsPerCycle,
        '当前消化频率',
        'current-setting',
      ),
    }); // 变异副产
    // 农业站肥料：5kg/次，施加者农业属性延长持续时间；劳动容量另行建模。
    if (hasFarmStation) inputs.push({
      materialId: FARM_STATION_TOOLS_MATERIAL_ID,
      rate: farmStationToolsRateGs(config.farmStationFarmingLevel),
      calculation: farmStationCalculation(config),
    });
    addPollinationTendingInput(inputs, p.id, config);
  }
  return {
    inputs, outputs,
    meta: {
      harvestPerCycle: prey && harvestCycleCycles > 0 ? 1 / harvestCycleCycles : 0,
      harvestMode,
      harvestModeAvailability: plantHarvestModeAvailability(p.id, config),
      growthCycles: digestCyc,
      harvestWaitCycles,
      harvestCycleCycles,
      growthSpeedMul,
      cropPerHarvest: cropKgPerDigest * yieldMul, sterile, mutationName: mut?.name, wild: !!config.wild,
      carnivore, carnivorePrey: prey?.entityId, digestCycles: digestCyc, cropId: carnivore === 'flytrap' ? 'Amber' : 'PlantMeat',
      irrigationOptions: [], irrigationPorts: [], sharedInputs: inputs, sharedOutputs: outputs, multiIrrigation: false,
    },
  };
}

function forestTreePlantPorts(p: any, config: PlantConfig): PlantPorts {
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  const branches = clampForestTreeBranches(config.forestTreeBranches);
  const wildMul = config.wild ? WILD_GROWTH : 1;
  const hasFarmStation = plantHasActiveFarmStation(p.id, config);
  const farmStationGrowthBonus = hasFarmStation ? FARM_STATION_BOOST : 0;
  const pollinationGrowthBonus = pollinationBoost(config);
  const growthSpeedMul = 1 + farmStationGrowthBonus + pollinationGrowthBonus;
  const branchCycles = FOREST_TREE_BRANCH_GROWTH_CYCLES / (wildMul * growthSpeedMul);
  const harvestMode = plantHarvestModeOf(p.id, config);
  const harvestWaitCycles = plantNaturalDropWaitCycles(p.id, config);
  const harvestCycleCycles = branchCycles + harvestWaitCycles;
  const branchEventsPerCycle = harvestCycleCycles > 0 ? branches / harvestCycleCycles : 0;
  const woodRate = branchEventsPerCycle * FOREST_TREE_WOOD_KG_PER_BRANCH * KG_CYC_TO_GS;
  const growthRate = branches * (FOREST_TREE_BRANCH_GROWTH_CYCLES / branchCycles) * KG_CYC_TO_GS;

  if (!config.wild) {
    for (const x of (p.irrigation || []) as { element: string; rate_g_s: number }[]) {
      if (x.rate_g_s > 0) inputs.push(cultivationInputPort(p.id, x.element, x.rate_g_s, 1, 1));
    }
    for (const x of (p.fertilization || []) as { element: string; rate_g_s: number }[]) {
      if (x.rate_g_s > 0) inputs.push(cultivationInputPort(p.id, x.element, x.rate_g_s, 1, 1));
    }
  }
  if (hasFarmStation) inputs.push({
    materialId: FARM_STATION_TOOLS_MATERIAL_ID,
    rate: farmStationToolsRateGs(config.farmStationFarmingLevel, branches),
    calculation: farmStationCalculation(config, branches),
  });
  addPollinationTendingInput(inputs, p.id, config);
  if (config.output === 'growth') {
    outputs.push({
      materialId: FOREST_TREE_ID,
      rate: growthRate,
      calculation: branchHarvestCalculation(
        FOREST_TREE_BRANCH_GROWTH_CYCLES,
        '每根分枝完整成熟的生长度账本量',
        branches,
        '当前有效分枝数',
        FOREST_TREE_BRANCH_GROWTH_CYCLES,
        farmStationGrowthBonus,
        pollinationGrowthBonus,
        wildMul,
      ),
    });
  } else if (woodRate > 0) {
    outputs.push({
      materialId: 'WoodLog',
      rate: woodRate,
      calculation: harvestMode === 'manual'
        ? branchHarvestCalculation(
          FOREST_TREE_WOOD_KG_PER_BRANCH,
          '每根分枝的木材收获量',
          branches,
          '当前有效分枝数',
          FOREST_TREE_BRANCH_GROWTH_CYCLES,
          farmStationGrowthBonus,
          pollinationGrowthBonus,
          wildMul,
        )
        : eventRateCalculation(
          FOREST_TREE_WOOD_KG_PER_BRANCH,
          '每根分枝自然掉落的木材质量',
          branchEventsPerCycle,
          `当前 ${branches} 根分枝的成熟加等待掉落频率`,
        ),
    });
  }

  const irrigationPorts = inputs
    .filter((port) => (p.irrigation || []).some((x: { element: string }) => x.element === port.materialId))
    .map((inPort) => ({ el: inPort.materialId, inPort }));

  const mergedOutputs = mergeParallelPlantPorts(outputs);
  return {
    inputs,
    outputs: mergedOutputs,
    meta: {
      harvestPerCycle: config.output === 'growth' ? branches / branchCycles : branchEventsPerCycle,
      harvestMode,
      harvestModeAvailability: plantHarvestModeAvailability(p.id, config),
      growthCycles: branchCycles,
      harvestWaitCycles,
      harvestCycleCycles,
      growthSpeedMul,
      cropPerHarvest: FOREST_TREE_WOOD_KG_PER_BRANCH,
      sterile: false,
      wild: !!config.wild,
      output: config.output === 'growth' ? 'growth' : 'crop',
      growthOutput: config.output === 'growth' ? growthRate : 0,
      dropRatio: config.output === 'growth' ? naturalDropRatio(FOREST_TREE_ID, config) : 0,
      cropId: 'WoodLog',
      forestTree: true,
      forestTreeBranches: branches,
      forestTreeWoodRate: woodRate,
      forestTreeBranchCycles: branchCycles,
      irrigationOptions: ((p.irrigation || []) as { element: string }[]).map((i) => i.element),
      irrigationPorts,
      sharedInputs: inputs.filter((port) => !irrigationPorts.some((ip) => ip.inPort === port)),
      sharedOutputs: mergedOutputs,
      multiIrrigation: false,
    },
  };
}

function vineMotherPlantPorts(p: any, config: PlantConfig): PlantPorts {
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  const branches = clampVineBranches(config.vineBranches);
  const harvestMode = plantHarvestModeOf(p.id, config);
  const mode: VineMode = harvestMode === 'natural' ? 'drop' : 'harvest';
  const wildMul = config.wild ? WILD_GROWTH : 1;
  const hasFarmStation = plantHasActiveFarmStation(p.id, config);
  const farmStationGrowthBonus = hasFarmStation ? FARM_STATION_BOOST : 0;
  const pollinationGrowthBonus = pollinationBoost(config);
  const growthSpeedMul = 1 + farmStationGrowthBonus + pollinationGrowthBonus;
  const fruitCycles = VINE_BRANCH_GROWTH_CYCLES / (wildMul * growthSpeedMul);
  const dropWaitCycles = mode === 'drop' ? VINE_NATURAL_DROP_WAIT_CYCLES : 0;
  const periodCycles = fruitCycles + dropWaitCycles;
  const branchEventsPerCycle = periodCycles > 0 ? branches / periodCycles : 0;
  const fruitRate = branchEventsPerCycle * VINE_FRUIT_KG_PER_BRANCH * KG_CYC_TO_GS;

  // 灌溉挂在主干上：人工主干固定 150g/s=90kg/周期，不随藤蔓数和生长增速变化。
  if (!config.wild) {
    for (const x of (p.irrigation || []) as { element: string; rate_g_s: number }[]) {
      if (x.rate_g_s > 0) inputs.push(cultivationInputPort(p.id, x.element, x.rate_g_s, 1, 1));
    }
  }

  // 农夫之触与授粉均命中每根藤蔓；没有藤蔓时不创建零速率服务端口。
  if (hasFarmStation && branches > 0) inputs.push({
    materialId: FARM_STATION_TOOLS_MATERIAL_ID,
    rate: farmStationToolsRateGs(config.farmStationFarmingLevel, branches),
    calculation: farmStationCalculation(config, branches),
  });
  if (branches > 0) addPollinationTendingInput(inputs, p.id, config);

  if (fruitRate > 0) {
    outputs.push({
      materialId: 'VineFruit',
      rate: fruitRate,
      calculation: mode === 'harvest'
        ? branchHarvestCalculation(
          VINE_FRUIT_KG_PER_BRANCH,
          '每根藤蔓每次收获的漫花果质量',
          branches,
          '当前有效藤蔓数',
          VINE_BRANCH_GROWTH_CYCLES,
          farmStationGrowthBonus,
          pollinationGrowthBonus,
          wildMul,
        )
        : eventRateCalculation(
          VINE_FRUIT_KG_PER_BRANCH,
          '每根藤蔓自然掉落的漫花果质量',
          branchEventsPerCycle,
          `当前 ${branches} 根藤蔓的成熟加等待掉落频率`,
        ),
    });
  }

  // 自然掉落仍走 CropPicked，因此保留基础 10% 掉种判定；没有收获者，不享受耕种等级，也不产植物外壳。
  if (branchEventsPerCycle > 0) {
    if (config.considerSeeds && p.seedId) {
      const chance = (mode === 'drop' ? NATURAL_HARVEST_SEED_CHANCE : harvestSeedChance(config.farmingLevel))
        * VINE_SEED_DROP_MULTIPLIER;
      outputs.push({
        materialId: p.seedId,
        rate: branchEventsPerCycle * chance * KG_CYC_TO_GS,
        calculation: mode === 'harvest'
          ? branchHarvestCalculation(
            chance,
            '每根藤蔓每次收获的主干种子期望数量',
            branches,
            '当前有效藤蔓数',
            VINE_BRANCH_GROWTH_CYCLES,
            farmStationGrowthBonus,
            pollinationGrowthBonus,
            wildMul,
          )
          : eventRateCalculation(
            chance,
            '每根藤蔓自然掉落时的主干种子期望数量',
            branchEventsPerCycle,
            `当前 ${branches} 根藤蔓的自然掉落频率`,
            'current-setting',
          ),
      });
    }
    if (mode === 'harvest' && config.considerShell) {
      outputs.push({
        materialId: 'PlantFiber',
        rate: branchEventsPerCycle * VINE_PLANT_FIBER_KG_PER_HARVEST * KG_CYC_TO_GS,
        calculation: branchHarvestCalculation(
          VINE_PLANT_FIBER_KG_PER_HARVEST,
          '改良耕种 II 每根藤蔓每次收获的植物外壳质量',
          branches,
          '当前有效藤蔓数',
          VINE_BRANCH_GROWTH_CYCLES,
          farmStationGrowthBonus,
          pollinationGrowthBonus,
          wildMul,
        ),
      });
    }
  }

  const irrigationPorts = inputs
    .filter((port) => (p.irrigation || []).some((x: { element: string }) => x.element === port.materialId))
    .map((inPort) => ({ el: inPort.materialId, inPort }));
  const mergedOutputs = mergeParallelPlantPorts(outputs);
  return {
    inputs,
    outputs: mergedOutputs,
    meta: {
      harvestPerCycle: branchEventsPerCycle,
      harvestMode,
      harvestModeAvailability: plantHarvestModeAvailability(p.id, config),
      growthCycles: fruitCycles,
      harvestWaitCycles: dropWaitCycles,
      harvestCycleCycles: periodCycles,
      growthSpeedMul,
      cropPerHarvest: VINE_FRUIT_KG_PER_BRANCH,
      sterile: false,
      wild: !!config.wild,
      output: 'crop',
      cropId: 'VineFruit',
      vineMother: true,
      vineMode: mode,
      vineBranches: branches,
      vineFruitCycles: fruitCycles,
      vineDropWaitCycles: dropWaitCycles,
      vineFruitRate: fruitRate,
      irrigationOptions: ((p.irrigation || []) as { element: string }[]).map((item) => item.element),
      irrigationPorts,
      sharedInputs: inputs.filter((port) => !irrigationPorts.some((item) => item.inPort === port)),
      sharedOutputs: mergedOutputs,
      multiIrrigation: false,
    },
  };
}

function seaTreePlantPorts(p: any, config: PlantConfig): PlantPorts {
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  const branches = clampSeaTreeBranches(config.seaTreeBranches ?? p.maxBranches);
  const harvestMode = plantHarvestModeOf(p.id, config);
  const mode: SeaTreeMode = harvestMode === 'natural' ? 'release' : 'harvest';
  const wildMul = config.wild ? WILD_GROWTH : 1;
  const hasFarmStation = plantHasActiveFarmStation(p.id, config);
  const growthSpeedMul = 1 + (hasFarmStation ? FARM_STATION_BOOST : 0);
  const fruitCycles = SEA_TREE_BRANCH_GROWTH_CYCLES / (wildMul * growthSpeedMul);
  const releaseWait = mode === 'release' ? SEA_TREE_RELEASE_WAIT_CYCLES : 0;
  const periodCycles = fruitCycles + releaseWait;
  const seaFairiesPerCycle = periodCycles > 0 ? branches / periodCycles : 0;

  if (!config.wild) {
    const irrigation = (p.irrigation || []) as { element: string; rate_g_s: number }[];
    const fertilization = (p.fertilization || []) as { element: string; rate_g_s: number }[];
    for (const x of irrigation) if (x.rate_g_s > 0) inputs.push(cultivationInputPort(p.id, x.element, x.rate_g_s, 1, 1));
    for (const x of fertilization) if (x.rate_g_s > 0) inputs.push(cultivationInputPort(p.id, x.element, x.rate_g_s, 1, 1));
  }
  // 枝杈逐个施加农夫之触；野生株不吃自身水肥，但农业站微肥不能免费。
  if (hasFarmStation) inputs.push({
    materialId: FARM_STATION_TOOLS_MATERIAL_ID,
    rate: farmStationToolsRateGs(config.farmStationFarmingLevel, branches),
    calculation: farmStationCalculation(config, branches),
  });

  if (seaFairiesPerCycle > 0) {
    outputs.push({
      materialId: 'SeaFairy',
      rate: seaFairiesPerCycle * SEA_FAIRY_MASS_KG * KG_CYC_TO_GS,
      calculation: eventRateCalculation(
        SEA_FAIRY_MASS_KG,
        '每只藻蝌蚪的账本质量',
        seaFairiesPerCycle,
        mode === 'harvest' ? '全部枝杈的收获频率' : '全部枝杈的自然释放频率',
      ),
    });
    if (mode === 'harvest' && config.considerSeeds && p.seedId) {
      const chance = harvestSeedChance(config.farmingLevel) * SEA_TREE_SEED_DROP_MULTIPLIER;
      outputs.push({
        materialId: p.seedId,
        rate: seaFairiesPerCycle * chance * KG_CYC_TO_GS,
        calculation: eventRateCalculation(
          chance,
          '每次收获的种子账本量',
          seaFairiesPerCycle,
          '全部枝杈的收获频率',
          'current-setting',
        ),
      });
    }
  }

  const irrigationPorts = inputs
    .filter((port) => (p.irrigation || []).some((x: { element: string }) => x.element === port.materialId))
    .map((inPort) => ({ el: inPort.materialId, inPort }));

  const mergedOutputs = mergeParallelPlantPorts(outputs);
  return {
    inputs,
    outputs: mergedOutputs,
    meta: {
      harvestPerCycle: seaFairiesPerCycle,
      harvestMode,
      harvestModeAvailability: plantHarvestModeAvailability(p.id, config),
      growthCycles: fruitCycles,
      harvestWaitCycles: releaseWait,
      harvestCycleCycles: periodCycles,
      growthSpeedMul,
      cropPerHarvest: 1,
      sterile: false,
      wild: !!config.wild,
      output: 'crop',
      cropId: 'SeaFairy',
      seaTree: true,
      seaTreeMode: mode,
      seaTreeBranches: branches,
      seaTreeFruitCycles: fruitCycles,
      seaTreeReleaseWaitCycles: releaseWait,
      seaFairiesPerCycle,
      irrigationOptions: ((p.irrigation || []) as { element: string }[]).map((i) => i.element),
      irrigationPorts,
      sharedInputs: inputs.filter((port) => !irrigationPorts.some((ip) => ip.inPort === port)),
      sharedOutputs: mergedOutputs,
      multiIrrigation: false,
    },
  };
}

function oxyCoralPlantPorts(p: any, config: PlantConfig): PlantPorts {
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  const wild = !!config.wild;
  const lit = config.oxyCoralLit !== false;
  const litFraction = lit ? normalizeOxyCoralLitFraction(config.oxyCoralLitFraction) : 0;
  const oxygenRate = OXY_CORAL_OXYGEN_G_S * (wild ? OXY_CORAL_WILD_MULTIPLIER : 1) * litFraction;

  if (!wild) {
    inputs.push({
      materialId: 'SaltWater',
      rate: OXY_CORAL_SALT_WATER_G_S,
      calculation: directRateCalculation(OXY_CORAL_SALT_WATER_G_S, '烟囱珊瑚盐水需求'),
    });
    inputs.push({
      materialId: 'Lime',
      rate: OXY_CORAL_LIME_G_S,
      calculation: directRateCalculation(OXY_CORAL_LIME_G_S, '烟囱珊瑚石灰需求'),
    });
  }
  if (oxygenRate > 0) outputs.push({
    materialId: 'Oxygen',
    rate: oxygenRate,
    calculation: scaledRateCalculation(
      OXY_CORAL_OXYGEN_G_S,
      '人工培育且光照充足时的氧气产率',
      [
        { label: '当前培育方式的代谢倍率', value: wild ? OXY_CORAL_WILD_MULTIPLIER : 1, source: 'current-setting' },
        { label: '平均光照充足占比', value: litFraction, source: 'current-setting' },
      ],
    ),
  });

  const irrigationPorts = inputs
    .filter((port) => port.materialId === 'SaltWater')
    .map((inPort) => ({ el: inPort.materialId, inPort }));

  return {
    inputs,
    outputs,
    meta: {
      harvestPerCycle: 0,
      growthSpeedMul: 1,
      cropPerHarvest: 0,
      sterile: false,
      wild,
      output: 'crop',
      cropId: 'Oxygen',
      oxyCoral: true,
      oxyCoralLit: lit,
      oxyCoralLitFraction: litFraction,
      oxyCoralMinLux: OXY_CORAL_MIN_LUX,
      oxyCoralOxygenRate: oxygenRate,
      irrigationOptions: wild ? [] : ['SaltWater'],
      irrigationPorts,
      sharedInputs: inputs.filter((port) => port.materialId !== 'SaltWater'),
      sharedOutputs: outputs,
      multiIrrigation: false,
    },
  };
}

function oxyfernPlantPorts(p: any, config: PlantConfig): PlantPorts {
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  const wild = !!config.wild;
  const metabolism = wild ? OXYFERN_WILD_MULTIPLIER : 1;
  const co2Rate = OXYFERN_CO2_G_S * metabolism;
  const oxygenRate = OXYFERN_OXYGEN_G_S * metabolism;

  inputs.push({
    materialId: 'CarbonDioxide',
    rate: co2Rate,
    calculation: scaledRateCalculation(
      OXYFERN_CO2_G_S,
      '人工培育时的二氧化碳吸收率',
      [{ label: '当前培育方式的代谢倍率', value: metabolism, source: 'current-setting' }],
    ),
  });
  if (!wild) {
    inputs.push({
      materialId: 'Water',
      rate: OXYFERN_WATER_G_S,
      calculation: directRateCalculation(OXYFERN_WATER_G_S, '氧齿蕨灌溉需求'),
    });
    inputs.push({
      materialId: 'Dirt',
      rate: OXYFERN_DIRT_G_S,
      calculation: directRateCalculation(OXYFERN_DIRT_G_S, '氧齿蕨泥土需求'),
    });
  }
  outputs.push({
    materialId: 'Oxygen',
    rate: oxygenRate,
    calculation: scaledRateCalculation(
      OXYFERN_OXYGEN_G_S,
      '人工培育时的氧气产率',
      [{ label: '当前培育方式的代谢倍率', value: metabolism, source: 'current-setting' }],
    ),
  });

  const irrigationPorts = inputs
    .filter((port) => port.materialId === 'Water')
    .map((inPort) => ({ el: inPort.materialId, inPort }));

  return {
    inputs,
    outputs,
    meta: {
      harvestPerCycle: 0,
      growthSpeedMul: metabolism,
      cropPerHarvest: 0,
      sterile: false,
      wild,
      output: 'crop',
      cropId: 'Oxygen',
      oxyfern: true,
      oxyfernOxygenRate: oxygenRate,
      oxyfernCO2Rate: co2Rate,
      irrigationOptions: wild ? [] : ['Water'],
      irrigationPorts,
      sharedInputs: inputs.filter((port) => port.materialId !== 'Water'),
      sharedOutputs: outputs,
      multiIrrigation: false,
    },
  };
}

function wheezewortPlantPorts(p: any, config: PlantConfig): PlantPorts {
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  const wild = !!config.wild;
  const heatEnabled = config.heatMode !== 'ignore';
  const gasId = normalizeWheezewortGasId(config.wheezewortGasId);
  const vacuum = isWheezewortVacuum(gasId);
  const gasFlowGs = vacuum ? 0 : wild ? WHEEZEWORT_WILD_GAS_G_S : WHEEZEWORT_DOMESTIC_GAS_G_S;
  const coolingKDTUPerS = wheezewortCoolingKDTUPerS(gasId, wild);

  if (!wild) {
    const fertilization = (p.fertilization || []) as { element: string; rate_g_s: number }[];
    const phosphorite = fertilization.find((x) => x.element === 'Phosphorite');
    const phosphoriteRate = phosphorite?.rate_g_s ?? WHEEZEWORT_PHOSPHORITE_G_S;
    inputs.push(cultivationInputPort(p.id, 'Phosphorite', phosphoriteRate, 1, 1));
  }
  if (heatEnabled && coolingKDTUPerS > 0) inputs.push({
    materialId: 'Heat',
    rate: coolingKDTUPerS,
    calculation: {
      kind: 'cooling-rate',
      gasFlowGs,
      gasLabel: `${nameOf(normalizeWheezewortGasId(gasId))}环境气体流量`,
      specificHeatCapacity: specificHeatCapacityOf(gasId),
      temperatureDropC: WHEEZEWORT_COOLING_DELTA_C,
    },
  });

  return {
    inputs,
    outputs,
    meta: {
      harvestPerCycle: 0,
      growthSpeedMul: wild ? WILD_GROWTH : 1,
      cropPerHarvest: 0,
      sterile: false,
      wild,
      output: 'crop',
      cropId: 'Heat',
      wheezewort: true,
      wheezewortGasId: gasId,
      wheezewortGasFlowGs: gasFlowGs,
      wheezewortCoolingDeltaC: WHEEZEWORT_COOLING_DELTA_C,
      wheezewortCoolingKDTUPerS: coolingKDTUPerS,
      irrigationOptions: [],
      irrigationPorts: [],
      sharedInputs: inputs,
      sharedOutputs: outputs,
      multiIrrigation: false,
    },
  };
}

function spaceTreePlantPorts(p: any, config: PlantConfig): PlantPorts {
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  const branches = clampSpaceTreeBranches(config.spaceTreeBranches);
  const lux = clampSpaceTreeLux(config.spaceTreeLux);
  const wild = !!config.wild;
  const mode: SpaceTreeMode = config.spaceTreeMode ?? 'nectar';
  // SpaceTreeConfig and SpaceTreeBranchConfig both add MutantPlant. The trunk
  // mutation is copied to every spawned branch, so fertilizer modifiers apply
  // to the trunk's Snow while yield/maturity/bonus-crop modifiers apply to
  // branch Wood harvests. Custom nectar storage production is not a Crop
  // harvest and therefore does not receive crop yield or bonus-crop effects.
  const mut = mutationById(config.mutation);
  const yieldMul = mut?.yieldMult ?? 1;
  const maturityMul = mut?.maturityMult ?? 1;
  const fertilizerMul = mut?.fertilizerMult ?? 1;
  const sterile = !!mut;
  const hasFarmStation = plantHasActiveFarmStation(p.id, config);
  const growthSpeedMul = 1 + (hasFarmStation ? FARM_STATION_BOOST : 0);
  // Branch base threshold is 300 lux. Plant mutations add to MinLightLux;
  // rottenHeaps instead flips IlluminationVulnerable to require exact darkness.
  const { minLux, requiresDarkness } = spaceTreeLightRequirement(mut?.id);
  const lightSatisfied = spaceTreeLightSatisfied(lux, mut?.id);
  // 木材只受 300 lux 启停门槛控制；花蜜/直饮才使用 0..10000 lux 的连续生产力。
  const productivity = mode === 'wood'
    ? (lightSatisfied ? 1 : 0)
    : (lightSatisfied ? spaceTreeLightProductivity(lux) : 0);
  const nectarRate = lightSatisfied ? spaceTreeNectarRate(branches, lux, wild) : 0;
  const branchCycles = (SPACE_TREE_BRANCH_GROWTH_CYCLES * maturityMul)
    / ((wild ? WILD_GROWTH : 1) * growthSpeedMul);
  // 低于 300 lux 枝杈停止；达到门槛后木材成熟不再乘 lux/10000，光照比例只控制花蜜。
  const woodActive = lightSatisfied;
  const woodKgPerBranch = SPACE_TREE_WOOD_KG_PER_BRANCH * yieldMul;
  const woodRate = woodActive
    ? branches * (woodKgPerBranch / branchCycles) * KG_CYC_TO_GS
    : 0;

  if (!wild) inputs.push({
    materialId: 'Snow',
    rate: SPACE_TREE_SNOW_G_S * fertilizerMul,
    calculation: {
      kind: 'cultivation-input',
      baseRateGs: SPACE_TREE_SNOW_G_S,
      fertilizerMultiplier: fertilizerMul,
      productiveFraction: 1,
    },
  });
  if (hasFarmStation) inputs.push({
    materialId: FARM_STATION_TOOLS_MATERIAL_ID,
    rate: farmStationToolsRateGs(config.farmStationFarmingLevel, branches),
    calculation: farmStationCalculation(config, branches),
  });
  if (mode === 'wood') {
    if (woodRate > 0) outputs.push({
      materialId: 'WoodLog',
      rate: woodRate,
      calculation: eventRateCalculation(
        woodKgPerBranch,
        mut ? '每根枝杈应用变异后的糖心木材收获量' : '每根枝杈的糖心木材收获量',
        branches / branchCycles,
        '全部枝杈的收获频率',
        mut ? 'current-setting' : 'game-data',
      ),
    });
    if (mut?.byproduct) outputs.push({
      materialId: mut.byproduct.materialId,
      rate: mut.byproduct.amount * (branches / branchCycles) * KG_CYC_TO_GS,
      calculation: eventRateCalculation(
        mut.byproduct.amount,
        `每根枝杈收获的${nameOf(mut.byproduct.materialId)}副产量`,
        branches / branchCycles,
        '全部枝杈的收获频率',
      ),
    });
  } else if (nectarRate > 0) {
    outputs.push({
      materialId: mode === 'seal' ? SPACE_TREE_NECTAR_FEED_ID : 'SugarWater',
      rate: nectarRate,
      calculation: scaledRateCalculation(
        (SPACE_TREE_STORAGE_KG * 1000) / SPACE_TREE_OPTIMAL_PRODUCTION_SECONDS,
        '满枝满光时的花蜜产率',
        [
          { label: '有效枝杈比例', value: branches / SPACE_TREE_MAX_BRANCHES, source: 'current-setting' },
          { label: '当前光照生产力', value: spaceTreeLightProductivity(lux), source: 'current-setting' },
          { label: '当前培育方式的生产倍率', value: wild ? SPACE_TREE_WILD_PRODUCTION_MULTIPLIER : 1, source: 'current-setting' },
        ],
      ),
    });
  }

  return {
    inputs,
    outputs,
    meta: {
      harvestPerCycle: mode === 'wood' && woodActive && branchCycles > 0 ? branches / branchCycles : 0,
      growthSpeedMul,
      cropPerHarvest: mode === 'wood' ? woodKgPerBranch : SPACE_TREE_STORAGE_KG,
      sterile,
      mutationName: mut?.name,
      wild,
      output: 'crop',
      cropId: mode === 'wood' ? 'WoodLog' : mode === 'seal' ? SPACE_TREE_NECTAR_FEED_ID : 'SugarWater',
      spaceTree: true,
      spaceTreeMode: mode,
      spaceTreeBranches: branches,
      spaceTreeLux: lux,
      spaceTreeMinLux: minLux,
      spaceTreeRequiresDarkness: requiresDarkness,
      spaceTreeProductivity: productivity,
      spaceTreeNectarRate: nectarRate,
      spaceTreeSealsSupported: (nectarRate * 600 / 1000) / SPACE_TREE_SEAL_KG_PER_CYCLE,
      spaceTreeWoodRate: woodRate,
      irrigationOptions: [],
      irrigationPorts: [],
      sharedInputs: inputs,
      sharedOutputs: outputs,
      multiIrrigation: false,
    },
  };
}

function basePlantPorts(plantId: string, config: PlantConfig): PlantPorts {
  const normalizedPollination = normalizePlantPollination(plantId, config.pollination);
  if (normalizedPollination !== (config.pollination ?? null)) {
    return plantPorts(plantId, { ...config, pollination: normalizedPollination });
  }
  const p = plants.find((x) => x.id === plantId) as any;
  const inputs: PlantPort[] = [];
  const outputs: PlantPort[] = [];
  if (!p) return { inputs, outputs, meta: { harvestPerCycle: 0, growthSpeedMul: 1, cropPerHarvest: 0, sterile: false, wild: !!config.wild, irrigationOptions: [], irrigationPorts: [], sharedInputs: [], sharedOutputs: [], multiIrrigation: false } };
  if (isForestTreePlant(plantId)) return forestTreePlantPorts(p, config);
  if (isVineMotherPlant(plantId)) return vineMotherPlantPorts(p, config);
  if (isOxyCoralPlant(plantId)) return oxyCoralPlantPorts(p, config);
  if (isOxyfernPlant(plantId)) return oxyfernPlantPorts(p, config);
  if (isWheezewortPlant(plantId)) return wheezewortPlantPorts(p, config);
  if (isSeaTreePlant(plantId)) return seaTreePlantPorts(p, config);
  if (isSpaceTreePlant(plantId)) return spaceTreePlantPorts(p, config);
  if (p.carnivore === 'flytrap' || p.carnivore === 'crittertrap') return carnivorePlantPorts(p, config); // 食肉植物走活体捕食模型

  const mut = plantAllowsMutation(plantId) ? mutationById(config.mutation) : undefined;
  const yieldMul = mut?.yieldMult ?? 1;
  const maturityMul = mut?.maturityMult ?? 1;
  const fertMul = mut?.fertilizerMult ?? 1;
  const sterile = !!mut; // 仅游戏实际允许且识别出的变异才是不育株；旧画布的无效配置必须忽略。
  const wildMul = config.wild ? WILD_GROWTH : 1;
  const hasFarmStation = plantHasActiveFarmStation(plantId, config);
  const growthProfile = plantGrowthProfile(plantId, config, hasFarmStation);
  const growthSpeedMul = growthProfile.effectiveGrowthSpeedMul;

  const wormPlant = isWormPlantFamily(plantId);
  const divergentTending = hasDivergentTending(config);
  const pollinationRequired = isGardenFoodPlant(plantId);
  const blockedByMissingPollination = pollinationRequired && !config.pollination;
  const blockedNoGrowth = blockedByMissingPollination;
  const prod = blockedNoGrowth ? undefined : p.produces;
  const dur = prod?.cropDuration_s ?? 0;
  const isGrowth = config.output === 'growth';
  // 成熟用时受生长增益影响；OldAge 等待是成熟后的真实时间，不受农业站、授粉或野生倍率影响。
  const manualHarvestFreq = dur > 0 ? (growthSpeedMul * wildMul) / (dur * maturityMul) : 0;
  const growthCycles = manualHarvestFreq > 0 ? 1 / (manualHarvestFreq * 600) : 0;
  const harvestMode = plantHarvestModeOf(plantId, config);
  const harvestWaitCycles = isGrowth ? 0 : plantNaturalDropWaitCycles(plantId, config);
  const harvestCycleCycles = growthCycles + harvestWaitCycles;
  const harvestPerCycle = harvestCycleCycles > 0 ? 1 / harvestCycleCycles : 0;
  const harvestFreq = harvestPerCycle / 600;
  // 「每次收割量(单位≈kg)」→ g/s：× 收割频率 × 1000（全 app 统一 g/s，沿用「1 单位≈1kg」近似）
  const toGs = (perHarvest: number) => perHarvest * harvestFreq * 1000;
  const toGrowthGs = (perMaturity: number) => perMaturity * manualHarvestFreq * 1000;

  const products = cropProducts(prod);
  const primaryCropId = products[0]?.cropId;
  // Legacy metadata describes the first material, not a sum of unlike units.
  const cropPerHarvest = products.filter((product) => product.cropId === primaryCropId)
    .reduce((sum, product) => sum + product.numProduced * yieldMul, 0);
  const mimikaOutput = plantId === MIMIKA_PLANT_ID ? mimikaOutputOf(config) : undefined;
  const mimikaSeedLifecycle = !isGrowth && mimikaOutput === 'seed';
  const cropMaterialId = mimikaSeedLifecycle ? BUTTERFLY_SEED_MATERIAL : primaryCropId;
  // 满成熟度(成熟度单位，=cropDuration周期数)；每周期长 1 成熟度(GROWTH_RATE 1/600/s)×增速÷成熟变异，1 成熟度≡1kg(吃法 ratio=1)。
  const maxMaturity = dur > 0 ? dur / 600 : 0;
  if (isGrowth) {
    // 生长度模式：输出「植物食物材料」(=plantId)给小动物吃，速率=成熟度增长率 = 满成熟度×收割频率 = (增速×野生÷成熟变异)×(1000/600) g/s。
    //  禁用收获 → 无作物/种子/外壳/副产；未被吃尽的余量经「自然掉落」驱动边(plantId→作物, 比例 naturalDropRatio)转作物。
    if (maxMaturity > 0 && manualHarvestFreq > 0) outputs.push({
      materialId: p.id,
      rate: toGrowthGs(maxMaturity),
      calculation: {
        kind: 'harvest-output',
        baseAmountPerHarvestKg: maxMaturity,
        baseAmountSource: 'game-data',
        perHarvestMultiplier: 1,
        baseHarvestsPerCycle: dur > 0 ? 600 / dur : 0,
        productiveFraction: growthProfile.productiveFraction,
        baseGrowthMultiplier: 1,
        farmStationGrowthBonus: hasFarmStation ? FARM_STATION_BOOST : 0,
        pollinationGrowthBonus: growthProfile.activeGrowthSpeedMul - 1 - (hasFarmStation ? FARM_STATION_BOOST : 0),
        wildGrowthMultiplier: wildMul,
        maturityTimeMultiplier: maturityMul,
      },
    });
  } else {
    // U60 Crop harvests every native product with the same YieldFactor.
    // Keep repeated materials as separate calculation terms until port merging.
    for (const product of products) {
      if (harvestFreq <= 0) continue;
      const basePhysicalKg = product.numProduced * (countedItemMassKg(product.cropId) ?? 1);
      const cropPhysicalKgPerHarvest = basePhysicalKg * yieldMul;
      outputs.push({
        materialId: mimikaSeedLifecycle && product.cropId === BUTTERFLY_MATERIAL
          ? BUTTERFLY_SEED_MATERIAL : product.cropId,
        rate: toGs(cropPhysicalKgPerHarvest),
        calculation: harvestMode === 'natural'
          ? eventRateCalculation(
            cropPhysicalKgPerHarvest,
            '每次自然掉落的作物质量',
            harvestPerCycle,
            '成熟加 OldAge 等待后的自然掉落频率',
            yieldMul === 1 ? 'game-data' : 'current-setting',
          )
          : {
            kind: 'harvest-output',
            baseAmountPerHarvestKg: basePhysicalKg,
            baseAmountSource: 'game-data',
            perHarvestMultiplier: yieldMul,
            baseHarvestsPerCycle: dur > 0 ? 600 / dur : 0,
            productiveFraction: growthProfile.productiveFraction,
            baseGrowthMultiplier: 1,
            farmStationGrowthBonus: hasFarmStation ? FARM_STATION_BOOST : 0,
            pollinationGrowthBonus: growthProfile.activeGrowthSpeedMul - 1 - (hasFarmStation ? FARM_STATION_BOOST : 0),
            wildGrowthMultiplier: wildMul,
            maturityTimeMultiplier: maturityMul,
          },
      });
    }
    if (plantId === MIMIKA_PLANT_ID && config.provideTending !== false) {
      const tendingRate = MIMIKA_TENDING_VISITS_PER_CYCLE * KG_CYC_TO_GS;
      outputs.push({
        materialId: MIMIKA_TENDING_ID,
        rate: tendingRate,
        calculation: {
          kind: 'tending-output',
          visitsPerCycle: MIMIKA_TENDING_VISITS_PER_CYCLE,
        },
      });
    }
    // ② BonusCrop is a separate once-per-harvest event, not one event per native product.
    // Its fixed amount (Exuberant RotPile 4) does not receive YieldFactor.
    if (mut?.byproduct && harvestFreq > 0) {
      outputs.push({
        materialId: mut.byproduct.materialId,
        rate: toGs(mut.byproduct.amount),
        calculation: harvestMode === 'natural'
          ? eventRateCalculation(
            mut.byproduct.amount,
            '每次自然掉落触发的变异副产量',
            harvestPerCycle,
            '成熟加 OldAge 等待后的自然掉落频率',
          )
          : {
            kind: 'harvest-output',
            baseAmountPerHarvestKg: mut.byproduct.amount,
            baseAmountSource: 'game-data',
            perHarvestMultiplier: 1,
            baseHarvestsPerCycle: dur > 0 ? 600 / dur : 0,
            productiveFraction: growthProfile.productiveFraction,
            baseGrowthMultiplier: 1,
            farmStationGrowthBonus: hasFarmStation ? FARM_STATION_BOOST : 0,
            pollinationGrowthBonus: growthProfile.activeGrowthSpeedMul - 1 - (hasFarmStation ? FARM_STATION_BOOST : 0),
            wildGrowthMultiplier: wildMul,
            maturityTimeMultiplier: maturityMul,
          },
      });
    }
    // ③ 种子（收割掉种的植物 + 非变异）：概率 0.1 + 0.033×耕种等级，每次 ≤1
    // 冰霜小麦/小吃芽这类作物本身就是种子的植物，主作物已代表种子，不再额外加概率掉种。
    if (config.considerSeeds && p.seedOnHarvest && p.seedId && !products.some((product) => product.cropId === p.seedId) && !sterile && harvestFreq > 0) {
      const chance = harvestMode === 'natural'
        ? NATURAL_HARVEST_SEED_CHANCE
        : harvestSeedChance(config.farmingLevel);
      outputs.push({
        materialId: p.seedId,
        rate: toGs(chance),
        calculation: harvestMode === 'natural'
          ? eventRateCalculation(
            chance,
            '每次自然掉落的基础种子期望数量',
            harvestPerCycle,
            '成熟加 OldAge 等待后的自然掉落频率',
            'current-setting',
          )
          : {
            kind: 'harvest-output',
            baseAmountPerHarvestKg: chance,
            baseAmountSource: 'current-setting',
            perHarvestMultiplier: 1,
            baseHarvestsPerCycle: dur > 0 ? 600 / dur : 0,
            productiveFraction: growthProfile.productiveFraction,
            baseGrowthMultiplier: 1,
            farmStationGrowthBonus: hasFarmStation ? FARM_STATION_BOOST : 0,
            pollinationGrowthBonus: growthProfile.activeGrowthSpeedMul - 1 - (hasFarmStation ? FARM_STATION_BOOST : 0),
            wildGrowthMultiplier: wildMul,
            maturityTimeMultiplier: maturityMul,
          },
      });
    }
    // ④ 植物外壳 PlantFiber（需「改良耕种 II」；仅部分植物，固定 amount kg/次）
    if (harvestMode === 'manual' && config.considerShell && p.plantFiberKg && harvestFreq > 0) {
      outputs.push({
        materialId: 'PlantFiber',
        rate: toGs(p.plantFiberKg),
        calculation: {
          kind: 'harvest-output',
          baseAmountPerHarvestKg: p.plantFiberKg,
          baseAmountSource: 'game-data',
          perHarvestMultiplier: 1,
          baseHarvestsPerCycle: dur > 0 ? 600 / dur : 0,
          productiveFraction: growthProfile.productiveFraction,
          baseGrowthMultiplier: 1,
          farmStationGrowthBonus: hasFarmStation ? FARM_STATION_BOOST : 0,
          pollinationGrowthBonus: growthProfile.activeGrowthSpeedMul - 1 - (hasFarmStation ? FARM_STATION_BOOST : 0),
          wildGrowthMultiplier: wildMul,
          maturityTimeMultiplier: maturityMul,
        },
      });
    }
  }

  // 输入：灌溉(浇水) + 施肥 × 施肥变异；**野生砍掉**（消费仅人工有）。食肉植物猎物=非材料 → meta.prey 提示。
  //  灌溉多液体(如管虫:污染浓盐水/浓盐水)= 互斥可选(同格只一种液体)→ 选中的每种各一条「配方」端口,
  //  桥接按 Σ规模=总株 在它们间分配(总灌溉量不变);施肥(硫)=共享,不随液体变。
  const irrigationList = (p.irrigation || []) as { element: string; rate_g_s: number }[];
  const irrigationPorts: { el: string; inPort: PlantPort }[] = [];
  const productiveFraction = growthProfile.productiveFraction;
  if (!config.wild && !blockedNoGrowth && productiveFraction > 0) {
    for (const el of plantIrrigationEls(config, plantId)) {
      const x = irrigationList.find((i) => i.element === el);
      if (x && x.rate_g_s > 0) {
        const inPort = cultivationInputPort(plantId, el, x.rate_g_s, fertMul, productiveFraction);
        inputs.push(inPort);
        irrigationPorts.push({ el, inPort });
      }
    }
    for (const x of (p.fertilization || []) as { element: string; rate_g_s: number }[]) {
      if (x.rate_g_s > 0) inputs.push(cultivationInputPort(plantId, x.element, x.rate_g_s, fertMul, productiveFraction));
    }
  }
  // 农夫之触是独立施加的 buff：野生株及暂未授粉株也不能免费获得；劳动时间仍不进入本轮物料账。
  if (hasFarmStation) {
    const durationSeconds = FARM_STATION_BASE_DURATION_SECONDS * (1 + 0.1 * nonnegativeFinite(config.farmStationFarmingLevel));
    inputs.push({
      materialId: FARM_STATION_TOOLS_MATERIAL_ID,
      rate: farmStationToolsRateGs(config.farmStationFarmingLevel),
      calculation: {
        kind: 'farm-station-input',
        massPerApplicationKg: FARM_STATION_TOOLS_MASS_KG,
        baseApplicationsPerCycle: 1,
        durationMultiplier: durationSeconds / FARM_STATION_BASE_DURATION_SECONDS,
      },
    });
  }
  for (const x of (p.gasConsumption || []) as { element: string; rate_g_s: number; wildRate_g_s?: number }[]) {
    const rawBaseRateGs = config.wild ? x.wildRate_g_s ?? x.rate_g_s : x.rate_g_s;
    const environmentMultiplier = config.wild && x.wildRate_g_s == null ? wildMul : 1;
    const baseRate = planningMassRate(rawBaseRateGs).rateGs * environmentMultiplier;
    const rate = baseRate * productiveFraction;
    if (rate > 0 && !blockedNoGrowth) inputs.push({
      materialId: x.element,
      rate,
      calculation: {
        kind: 'environment-input',
        baseRateGs: baseRate,
        rawBaseRateGs,
        environmentMultiplier,
        productiveFraction,
      },
    });
  }
  // 授粉照料与其它输入一样走普通物质节点；不再生成特殊联系边。
  addPollinationTendingInput(inputs, plantId, config);
  const prey = p.carnivore === 'flytrap' ? '飞行小动物（蚋虱等）' : p.carnivore === 'crittertrap' ? '路过的小动物' : undefined;

  // 共享端口(剔除液体配方专属输入) → store-bridge 多灌溉拆 per-液体配方:shared + 单液体端口,Σscale=总株。
  const irrInSet = new Set<PlantPort>(irrigationPorts.map((f) => f.inPort));
  const sharedInputs = inputs.filter((p2) => !irrInSet.has(p2));
  const mergedOutputs = mergeParallelPlantPorts(outputs);

  return {
    inputs,
    outputs: mergedOutputs,
    meta: {
      harvestPerCycle: isGrowth ? manualHarvestFreq * 600 : harvestPerCycle,
      harvestMode,
      harvestModeAvailability: plantHarvestModeAvailability(plantId, config),
      growthCycles,
      harvestWaitCycles,
      harvestCycleCycles,
      growthSpeedMul, cropPerHarvest, sterile, mutationName: mut?.name, prey, wild: !!config.wild,
      output: isGrowth ? 'growth' : 'crop',
      growthOutput: isGrowth && maxMaturity > 0 ? toGrowthGs(maxMaturity) : 0, // 生长度输出 g/s/株
      dropRatio: isGrowth ? naturalDropRatio(plantId, config) : 0,        // 自然掉落驱动边比例(每 1kg 生长度 → R kg 作物)
      cropId: cropMaterialId,
      irrigationOptions: irrigationList.map((i) => i.element),
      irrigationPorts,
      sharedInputs,
      sharedOutputs: mergedOutputs,
      multiIrrigation: irrigationPorts.length > 1,
      ...(wormPlant ? {
        wormPlant: true,
        divergentTending,
        divergentTendingRequired: plantId === SUPER_WORM_PLANT_ID,
        divergentTendingMode: plantId === SUPER_WORM_PLANT_ID ? 'super' : 'spindly',
        pollinationWarning: plantId === SUPER_WORM_PLANT_ID && !divergentTending
          ? '虫果芽机制上需要甜素甲虫或虫果果虫照料；当前未选择异化虫照料。'
          : plantId === WORM_PLANT_ID && divergentTending
            ? '贫瘠虫果芽被异化虫照料后会转为虫果芽；模型不自动切换，请改用虫果芽节点建模虫果。'
            : undefined,
      } : {}),
      ...(pollinationRequired ? {
        pollinationRequired: true,
        missingRequiredPollination: blockedByMissingPollination,
        pollinationWarning: blockedByMissingPollination
          ? '汗甜玉米秆必须由拟蛾、甜素甲虫或虫果果虫授粉后才会生长。'
          : undefined,
      } : {}),
    },
  };
}

export type PlantCalculationRecord = Readonly<{
  plantId: string;
  config: Readonly<PlantConfig>;
  ports: PlantPorts;
}>;

/**
 * Provider-facing immutable snapshot of the same calculation used by the canvas.
 * It deliberately calls `plantPorts` instead of reimplementing any numeric rule.
 */
export function plantPorts(plantId: string, config: PlantConfig): PlantPorts {
  return basePlantPorts(plantId, config);
}

export function plantCalculationRecord(plantId: string, config: PlantConfig): PlantCalculationRecord {
  const normalizedConfig = normalizeMimikaLifecycleConfig(plantId, {
    ...DEFAULT_PLANT_CONFIG,
    ...config,
    pollination: normalizePlantPollination(plantId, config.pollination),
    ...(config.irrigationEls ? { irrigationEls: Object.freeze([...config.irrigationEls]) as string[] } : {}),
  });
  const ports = plantPorts(plantId, normalizedConfig);
  for (const port of [...ports.inputs, ...ports.outputs]) {
    if (port.calculation?.kind === 'scaled-rate') {
      port.calculation.factors.forEach(Object.freeze);
      Object.freeze(port.calculation.factors);
    }
    if (port.calculation?.kind === 'parallel-sum') {
      port.calculation.terms.forEach((term) => {
        if (term.kind === 'scaled-rate') {
          term.factors.forEach(Object.freeze);
          Object.freeze(term.factors);
        }
        Object.freeze(term);
      });
      Object.freeze(port.calculation.terms);
    }
    if (port.calculation) Object.freeze(port.calculation);
    Object.freeze(port);
  }
  ports.meta.irrigationPorts.forEach(Object.freeze);
  Object.freeze(ports.meta.irrigationOptions);
  Object.freeze(ports.meta.irrigationPorts);
  Object.freeze(ports.meta.sharedInputs);
  Object.freeze(ports.meta.sharedOutputs);
  Object.freeze(ports.meta);
  Object.freeze(ports.inputs);
  Object.freeze(ports.outputs);
  Object.freeze(ports);
  return Object.freeze({
    plantId,
    config: Object.freeze(normalizedConfig),
    ports,
  });
}

/** 自然掉落驱动边比例 R：每 1 单位「生长度材料(plantId)」自然掉落产出多少作物。
 *  R = 600 × numProduced × yield ÷ (cropDuration + g × maxAge)，g = 增速×野生÷成熟变异。
 *  含「等待惩罚」：成熟后须空转 maxAge 才掉，故掉落吞吐 = 收割吞吐 × growTime/(growTime+maxAge)。
 *  与稳态机制精确一致（10株芦苇+1树鼠 → 1.6 作物/周期，模型=机制）。 */
/** 植物满成熟度（成熟度单位 = cropDuration 周期数；满=100%）。生长度输出边/预览转百分比用。 */
export function plantMaxMaturity(plantId: string): number {
  const dur = (plants.find((x) => x.id === plantId) as any)?.produces?.cropDuration_s ?? 0;
  return dur > 0 ? dur / 600 : 0;
}
/** 生长度百分比：每株每周期长满成熟度的百分之几（=每株每周期生长度 kg≡成熟度 ÷ 满成熟度 ×100）。芦苇常态 50%/周期·株。 */
export function growthPctPerCycle(plantId: string, ratePerCycleKg: number): number {
  const max = plantMaxMaturity(plantId);
  return max > 0 ? (ratePerCycleKg / max) * 100 : 0;
}

// U59 Growing.shouldGrowOld=false：这些专用植物不进入通用“成熟后等待→自动掉作物”状态机。
const PLANTS_WITHOUT_NATURAL_CROP_DROP = new Set(['CritterTrapPlant', 'Clam', 'SpaceTree', VINE_MOTHER_ID]);
export function plantSupportsNaturalCropDrop(plantId: string): boolean {
  return !PLANTS_WITHOUT_NATURAL_CROP_DROP.has(plantId);
}

export function naturalDropRatio(plantId: string, config: PlantConfig): number {
  if (!plantSupportsNaturalCropDrop(plantId)) return 0;
  if (isForestTreePlant(plantId)) {
    const normalizedPollination = normalizePlantPollination(plantId, config.pollination);
    const normalizedConfig = normalizedPollination === (config.pollination ?? null)
      ? config
      : { ...config, pollination: normalizedPollination };
    const wildMul = normalizedConfig.wild ? WILD_GROWTH : 1;
    const growthSpeedMul = 1
      + (plantHasActiveFarmStation(plantId, normalizedConfig) ? FARM_STATION_BOOST : 0)
      + pollinationBoost(normalizedConfig);
    const branchCycles = FOREST_TREE_BRANCH_GROWTH_CYCLES / (wildMul * growthSpeedMul);
    return (FOREST_TREE_WOOD_KG_PER_BRANCH * branchCycles)
      / (FOREST_TREE_BRANCH_GROWTH_CYCLES * (branchCycles + FOREST_TREE_NATURAL_DROP_WAIT_CYCLES));
  }
  const normalizedPollination = normalizePlantPollination(plantId, config.pollination);
  const normalizedConfig = normalizedPollination === (config.pollination ?? null) ? config : { ...config, pollination: normalizedPollination };
  if (isGardenFoodPlant(plantId) && !normalizedConfig.pollination) return 0;
  const p = plants.find((x) => x.id === plantId) as any;
  const prod = p?.produces;
  const dur = prod?.cropDuration_s ?? 0;
  const products = cropProducts(prod);
  const primaryCropId = products[0]?.cropId;
  const numProduced = products.filter((product) => product.cropId === primaryCropId)
    .reduce((sum, product) => sum + product.numProduced, 0);
  if (!primaryCropId || dur <= 0 || numProduced <= 0) return 0;
  const mut = mutationById(normalizedConfig.mutation);
  const yieldMul = mut?.yieldMult ?? 1;
  const maturityMul = mut?.maturityMult ?? 1;
  const wildMul = normalizedConfig.wild ? WILD_GROWTH : 1;
  const hasFarmStation = plantHasActiveFarmStation(plantId, normalizedConfig);
  // 汗甜玉米只支持未授粉停产或完整授粉；授粉后直接使用完整增速。
  const growthSpeedMul = plantGrowthProfile(plantId, normalizedConfig, hasFarmStation).activeGrowthSpeedMul;
  const g = (growthSpeedMul * wildMul) / maturityMul; // 生长倍率(成熟度/周期)
  const maxAge = mut?.id === 'heavyFruit'
    ? 0
    : (p.maxAgeSeconds
      ?? (plantId === 'DewPalm'
        ? DEW_PALM_MAX_AGE_SECONDS
        : plantId === 'ButterflyPlant'
          ? BUTTERFLY_PLANT_MAX_AGE_SECONDS
          : MAX_AGE_SECONDS)) as number;
  const cropPhysicalKg = numProduced * yieldMul * (countedItemMassKg(primaryCropId) ?? 1);
  return (600 * cropPhysicalKg) / (dur + g * maxAge);
}

/** 该植物是否有「植物外壳」可收（决定面板是否显示该开关）。 */
export function plantHasShell(plantId: string): boolean {
  const p = plants.find((x) => x.id === plantId) as any;
  return !!p?.plantFiberKg;
}
/** 该植物是否食肉（猎物输入，野生也需要）。 */
export function plantCarnivore(plantId: string): string | undefined {
  const p = plants.find((x) => x.id === plantId) as any;
  return p?.carnivore;
}

/** 从物质节点进入食肉植物时，把活体物质 id 还原为节点配置使用的猎物实体 id。 */
export function carnivorePlantPreyForMaterial(plantId: string, materialId: string): string | undefined {
  const carnivore = plantCarnivore(plantId);
  return carnivorePreyFor(carnivore).find((prey) => prey.liveId === materialId)?.entityId;
}

/** 非猎物端口（植物肉、氢气、污水）进入时使用的稳定默认猎物。 */
export function defaultCarnivorePlantPrey(plantId: string): string | undefined {
  const carnivore = plantCarnivore(plantId);
  if (carnivore === 'flytrap') return 'Mosquito';
  if (carnivore === 'crittertrap') return 'Hatch';
  return undefined;
}
