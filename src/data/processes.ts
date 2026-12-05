import { u60IconPath } from './u60IconPaths';
import { U60_RECREATION, U60_RECREATION_KINDS, u60RecreationByProcessId, SPACE_RACER_TURBO, TRAMPOLINE_RUBBER_KG_PER_USE, type U60RecreationKind } from './u60Recreation';
import { DATA_MINER_ID, DATA_MINER_PROCESS_ID, dataMinerPorts } from './dataMinerModel';
import { duplicantBreathingStats } from './duplicantBreathingModel';
import {
  FETCH_DRONE_ID, FETCH_DRONE_ENERGY_PROCESS_ID, SWEEPY_DOCK_ID, SWEEPY_ENERGY_PROCESS_ID,
  SWEEPY_CHARGING_POWER_W, isRobotEnergyProcess, robotEnergyStats,
} from './robotEnergyModel';
import { ROCKET_ENGINES } from './rocketCatalog';
import { rocketProviderIdForEngine } from './rocketEngineModels';
import { rocketProcessId } from './rocketIdentity';
// 转化过程库（引擎核心）：把建筑转化器/小动物食谱/植物生长/间歇泉/温度相变
// 统一成「Process」——有输入、输出、种类。来源=输出含某物质的过程；去处=输入含某物质的过程。
import {
  recipes, complexRecipes, critters, visiblePlants, geysers, materials, duplicants, foods, foodInfos,
  nameOf, critterFoodTable, transitionsTo, isBabyCritter, geyserPorts, foodCaloriesPerKgOf, type EntityType,
} from './database';
import { duplicantTraitStats, duplicantGarnishCalorieMultiplier } from './duplicantTraitsModel';
import type {
  BionicConfig,
  DuplicantAdjustableFacilityKind,
  DuplicantConfig,
  DuplicantDrinkMode,
  DuplicantFacilityRuntimeConfig,
  DuplicantHotTubMode,
  DuplicantSaunaMode,
  DuplicantShowerMode,
  DuplicantWasteMode,
  DuplicantWashMode,
  DuplicantWaterCoolerMode,
  ItemMaterialBinding,
  MinionModel,
  MinionServicesConfig,
} from '../types';
import { BEETA_HIVE_LIVE, BEETA_LIVE, EGG_LIVE, GLOM_LIVE, MOO_LIVE } from './liveCritter';
import { planningMassRate } from './planningPrecision';
import {
  METAL_REFINERY,
  THERMO_REGULATOR,
  heatTransferNodePorts,
  isThermalConditionerEntityId,
  liquidTepidizerStats,
  metalRefineryCoolantHeatKDTUPerS,
  steamTurbineNodePorts,
  isTemperatureChangeProcessId,
  TEMPERATURE_CHANGE,
  TEMPERATURE_COOLING,
  TEMPERATURE_HEATING,
} from './heatModel';
import { DEFAULT_SAP_TREE_CONFIG, SAP_TREE_ID, SAP_TREE_NAME, SAP_TREE_PROCESS_ID, sapTreePorts } from './sapTreeModel';
import {
  COMPOST_BUILDING_ID,
  COMPOST_FLIP_BASE_SECONDS,
  COMPOST_INPUT_RATE_GS,
  COMPOST_OUTPUT_RATE_GS,
  COMPOST_OUTPUT_TEMP_C,
  compostInputs,
} from './compostModel';
import {
  FOOD_DEHYDRATOR_ENTITY_ID,
  isStagedFoodDehydratorRecipe,
  SMOKER_ENTITY_ID,
  STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX,
} from './smokerModel';
import {
  DEFAULT_RADBOLT_GENERATOR_CONFIG,
  DIAMOND_PRESS_ID,
  DIAMOND_PRESS_POWER_W,
  DIAMOND_PRESS_PROCESS_ID,
  DIAMOND_PRESS_RECIPE_ID,
  HIGH_ENERGY_PARTICLE_ID,
  radboltCountToInternalRate,
  MANUAL_RADBOLT_ACTIVE_RADIATION_RADS_PER_CYCLE,
  MANUAL_RADBOLT_ACTIVE_RADIATION_RADIUS_CELLS,
  MANUAL_RADBOLT_GENERATOR_ID,
  RADBOLT_GENERATOR_ID,
  RADBOLT_GENERATOR_PROCESS_ID,
  diamondPressPorts,
  manualRadboltParticlePort,
  manualRadboltRecipeSpec,
  radboltGeneratorPorts,
} from './radboltModel';
import {
  DEFAULT_PLANT_CONFIG,
  FOREST_TREE_BRANCH_GROWTH_CYCLES, FOREST_TREE_ID, FOREST_TREE_MAX_BRANCHES, FOREST_TREE_WOOD_KG_PER_BRANCH,
  VINE_BRANCH_GROWTH_CYCLES, VINE_FRUIT_KG_PER_BRANCH, VINE_MAX_BRANCHES, VINE_MOTHER_ID,
  OXY_CORAL_ID, OXY_CORAL_OXYGEN_G_S,
  OXYFERN_CO2_G_S, OXYFERN_ID, OXYFERN_OXYGEN_G_S,
  SEA_FAIRY_MASS_KG,
  WHEEZEWORT_ID,
  carnivorePlantPreyForMaterial,
  defaultCarnivorePlantPrey,
  naturalDropRatio,
  plantCalculationRecord,
  plantSupportsNaturalCropDrop,
  wheezewortCoolingKDTUPerS,
} from './plantModel';
import {
  DEFAULT_CRITTER_CONFIG,
  GLOM_ID,
  GLOM_POLLUTED_OXYGEN_KG_PER_CYCLE,
  computeHappiness,
  critterPorts,
  type CritterConfig,
  type CritterPorts,
} from './critterModel';
import { SPACE_TREE_NECTAR_FEED_ID } from './specialMaterials';
import { supportsCritterEggChances } from './critterEggChances';
import { physicalKgForCatalogAmount } from './itemUnitModel';
import {
  DEFAULT_PAJAMA_DREAMING_CONFIG,
  DREAM_JOURNAL_ID,
  pajamaDreamJournalStats,
} from './duplicantDreamJournalModel';
import {
  ITEM_PHASE_ITEM_IDS,
  itemMaterialSourceOfSpec,
  recipeItemMaterialBinding,
} from './itemPhaseModel';
import {
  categoryVariantProcessId,
  expandCategoryInputPorts,
} from './materialCategoryModel';
import {
  ALGAE_HABITAT_ID,
  ALGAE_HABITAT_PROCESS_ID,
  algaeHabitatPorts,
} from './algaeHabitatModel';
import {
  DEFAULT_ICE_MACHINE_NODE_CONFIG,
  ICE_MACHINE_ID,
  ICE_MACHINE_POWER_W,
  ICE_MACHINE_PROCESS_ID,
  iceMachineNodePorts,
} from './iceMachineModel';
import {
  DEFAULT_RESEARCH_REACTOR_NODE_CONFIG,
  RESEARCH_REACTOR_ID,
  RESEARCH_REACTOR_PROCESS_ID,
  researchReactorNodePorts,
} from './researchReactorModel';
import {
  DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG,
  GEOTHERMAL_HEAT_PUMP_ID,
  GEOTHERMAL_HEAT_PUMP_PROCESS_ID,
  geothermalHeatPumpNodePorts,
} from './geothermalHeatPumpModel';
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
import {
  FARM_STATION_BASE_CRAFT_SECONDS,
  FARM_STATION_ENTITY_ID,
  FARM_STATION_PROCESS_ID,
  farmStationPorts,
} from './farmStationModel';
import { FARM_STATION_TOOLS_MASS_KG, FARM_STATION_TOOLS_MATERIAL_ID } from './specialMaterials';
import {
  RESEARCH_FACILITIES,
  isResearchFacilityEntityId,
} from './researchModel';
import {
  FERTILIZER_MAKER_ENTITY_ID,
  FERTILIZER_MAKER_METHANE_RATE_GS,
  FERTILIZER_MAKER_METHANE_TEMPERATURE_C,
} from './fertilizerMakerModel';
import {
  OIL_WELL_CRUDE_OIL_ACTIVE_RATE_GS,
  OIL_WELL_ENTITY_ID,
  OIL_WELL_METHANE_ACTIVE_RATE_GS,
  OIL_WELL_METHANE_TEMPERATURE_C,
  OIL_WELL_NAMEPLATE_POWER_W,
  OIL_WELL_PROCESS_ID,
  OIL_WELL_RELEASE_BASE_SECONDS,
  OIL_WELL_RESERVOIR_ID,
  OIL_WELL_WATER_ACTIVE_RATE_GS,
} from './oilWellModel';
import {
  ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT,
  ELECTROBANK_EXPLOSION_PROCESS_SPECS,
  ELECTROBANK_PROCESS_SPECS,
  electrobankProcessOutputs,
} from './electrobankModel';
import {
  MANUAL_GENERATOR_ID,
  MANUAL_GENERATOR_POWER_W,
  MANUAL_GENERATOR_PROCESS_ID,
} from './manualGeneratorModel';
import { STATIC_RECIPE_PROCESS_ID_SET } from '../calculation/providers/staticRecipeCatalog';
import type { ProcessCalculationBinding } from '../calculation/providers/ids';
import type { BuiltInCalculationProviderId } from '../calculation/providers/ids';
import {
  MINION_SHARED_FACILITY_KINDS,
  minionMedicinePorts,
  minionRecreationUsesPerCycle,
  minionServicesFromBionic,
  minionServicesFromDuplicant,
  minionWashUsesPerCycle,
} from './minionServicesModel';
import { isPublicMaterialId } from './materialAvailability';
import {
  ATMO_SUIT_REPAIR_ID,
  MOSQUITO_BITE_ID,
  facilityUseMaterialId,
} from './virtualResources';
import { atmoSuitWearStats } from './atmoSuitWearModel';
import {
  DEFAULT_MINION_GARNISH_CONFIG,
  minionGarnishStats,
} from './minionGarnishModel';
import {
  FULL_VOLATILIZATION_SPECS,
  volatilizationFormLabel,
} from './volatilizationModel';
import {
  FLUID_PUMP_PROCESS_SPECS,
  fluidPumpSpecForProcessId,
} from './fluidPumpModel';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type ProcessKind = 'building' | 'critter' | 'plant' | 'geyser' | 'transition' | 'duplicant' | 'custom' | 'rocket';
export type ProcessScaleBasis = 'service-visits-per-cycle';

export interface ProcPort {
  materialId: string;
  rate: number; // g/s（每台/只/株/个）；相变为 0（温度驱动，按需）
  /** 同名 UnitMass 物品的主要元素身份；普通元素/固定物品无需填写。 */
  itemMaterial?: ItemMaterialBinding;
  /** 游戏明确指定的固定产出温度；仅输出端口使用。 */
  temperatureC?: number;
  /** batch=每批固定量折算的速率，会随人工工作速度变化；active=工作时固定秒率，不乘人工效率。 */
  rateBasis?: 'batch' | 'active';
}
export interface ProcessDraft {
  id: string; // b:净水器#0 / c:Hatch:Sand / p:小麦 / g:hot_water / t:Ice>Water
  kind: ProcessKind;
  name: string; // 过程显示名（含配方，如「霸王鹦·吃硬肉」）
  entityName: string; // 实体显示名（按实体分组用，如「霸王鹦」「脱水机」）
  entityId: string; // 关联实体 id（图标 + 跳转）
  entityType: EntityType;
  /** 建造菜单归类覆盖；过程本身仍按 kind 选择节点配置面板。 */
  paletteKind?: Extract<ProcessKind, 'building' | 'critter' | 'plant' | 'geyser' | 'duplicant' | 'rocket'>;
  inputs: ProcPort[];
  outputs: ProcPort[];
  unitLabel: string; // 台/只/株/个/（相变空）
  /** 节点规模的物理语义；服务设施按总人次/周期连续缩放，不表示建筑台数。 */
  scaleBasis?: ProcessScaleBasis;
  continuous: boolean; // 是否连续速率（相变=false）
  /** ComplexRecipe 的单批基础工作时间；仅人工批次效率/凭证使用。 */
  batchSeconds?: number;
  /** 纯展示/汇总用电力，不作为计算图物质端口。 */
  powerConsumed?: number;
  powerGenerated?: number;
  /** 单个设备的基础铭牌值；可在周期运行时间尚未建模时独立展示。 */
  nameplatePowerConsumedW?: number;
  nameplatePowerGeneratedW?: number;
  note?: string; // 相变温度 / 间歇泉活跃%
  foodKcalPerCycle?: number; // 复制人：每人每周期所需卡路里（用于选食物换算质量流）
  iconSrc?: string; // 自定义图标 URL（相变用温度计图标，而非源物质图标）
  /** 画布拓扑：默认显示过程节点；driver 表示资料库中以物质→物质驱动边落图。 */
  canvasMode?: 'node' | 'driver';
}

/** Every exported process has one explicit calculation Provider. */
export interface Process extends ProcessDraft {
  calculation: ProcessCalculationBinding;
}

export const isServiceVisitProcess = (
  process?: Pick<ProcessDraft, 'scaleBasis'>,
): boolean => process?.scaleBasis === 'service-visits-per-cycle';

/** 节点规模的展示单位。端口的 unitLabel 仍保留“人次”，表示每人次系数。 */
export const processScaleUnitLabel = (
  process?: Pick<ProcessDraft, 'scaleBasis' | 'unitLabel'>,
): string => isServiceVisitProcess(process) ? '人次/周期' : process?.unitLabel ?? '';

export const KIND_LABEL: Record<ProcessKind, string> = {
  rocket: '火箭', building: '建筑', critter: '小动物', plant: '植物', geyser: '间歇泉', transition: '温度相变', duplicant: '复制人', custom: '特殊转化',
};
export const KIND_EMOJI: Record<ProcessKind, string> = {
  rocket: '🚀', building: '🏭', critter: '🐾', plant: '🌿', geyser: '🌋', transition: '🌡️', duplicant: '👤', custom: '⚙️',
};

export const GOURMET_COOKING_STATION_ID = 'GourmetCookingStation';
export const SMOKER_ID = SMOKER_ENTITY_ID;
export const RUBBER_MAKER_ID = 'RubberMaker';

const KG_CYCLE_TO_GS = 1000 / 600; // kg/周期 → g/s
const MASSIVE_HEAT_SINK_ID = 'MassiveHeatSink';
const BEE_HIVE_URANIUM_GS = 10 * KG_CYCLE_TO_GS;
const BEE_HIVE_ENRICHED_GS = 9 * KG_CYCLE_TO_GS;
const GLOM_POLLUTED_OXYGEN_GS = GLOM_POLLUTED_OXYGEN_KG_PER_CYCLE * KG_CYCLE_TO_GS;
const noPower = (p: any) => p.materialId !== 'Power';
const port = (p: any): ProcPort => ({
  materialId: p.materialId,
  rate: p.rate,
  ...(Number.isFinite(p.temperatureC) ? { temperatureC: Number(p.temperatureC) } : {}),
});
const gourmetCookingStationConverter = recipes
  .find((recipe) => recipe.id === GOURMET_COOKING_STATION_ID)
  ?.converters?.[0];
if (!gourmetCookingStationConverter) {
  throw new Error(`${GOURMET_COOKING_STATION_ID} is missing its active gas converter`);
}
const gourmetCookingStationActiveInputs: ProcPort[] = (gourmetCookingStationConverter.inputs ?? [])
  .filter(noPower)
  .map((entry: unknown) => ({ ...port(entry), rateBasis: 'active' as const }));
const gourmetCookingStationActiveOutputs: ProcPort[] = (gourmetCookingStationConverter.outputs ?? [])
  .filter(noPower)
  .map((entry: unknown) => ({ ...port(entry), rateBasis: 'active' as const }));
const smokerConverter = recipes
  .find((recipe) => recipe.id === SMOKER_ID)
  ?.converters?.[0];
if (!smokerConverter) {
  throw new Error(`${SMOKER_ID} is missing its active carbon-dioxide converter`);
}
const smokerActiveInputs: ProcPort[] = (smokerConverter.inputs ?? [])
  .filter(noPower)
  .map((entry: unknown) => ({ ...port(entry), rateBasis: 'active' as const }));
const smokerActiveOutputs: ProcPort[] = (smokerConverter.outputs ?? [])
  .filter(noPower)
  .map((entry: unknown) => ({ ...port(entry), rateBasis: 'active' as const }));
const dehydratorConverter = recipes.find((recipe) => recipe.id === FOOD_DEHYDRATOR_ENTITY_ID)?.converters?.[0];
if (!dehydratorConverter) throw new Error('FoodDehydrator is missing its active fuel converter');
const dehydratorActiveInputs: ProcPort[] = (dehydratorConverter.inputs ?? [])
  .filter(noPower).map((entry: unknown) => ({ ...port(entry), rateBasis: 'active' as const }));
const dehydratorActiveOutputs: ProcPort[] = (dehydratorConverter.outputs ?? [])
  .filter(noPower).map((entry: unknown) => ({ ...port(entry), rateBasis: 'active' as const }));
const rubberMakerConverter = recipes
  .find((recipe) => recipe.id === RUBBER_MAKER_ID)
  ?.converters?.[0];
if (!rubberMakerConverter) {
  throw new Error(`${RUBBER_MAKER_ID} is missing its active carbon-dioxide emitter`);
}
const rubberMakerActiveOutputs: ProcPort[] = (rubberMakerConverter.outputs ?? [])
  .filter(noPower)
  .map((entry: unknown) => ({ ...port(entry), rateBasis: 'active' as const }));
const powerMeta = (r: { powerConsumed?: number; powerGenerated?: number }) => ({
  powerConsumed: r.powerConsumed || undefined,
  powerGenerated: r.powerGenerated || undefined,
  nameplatePowerConsumedW: r.powerConsumed || undefined,
  nameplatePowerGeneratedW: r.powerGenerated || undefined,
});
const buildingNameplateConsumedW = new Map<string, number>();
for (const recipe of recipes) {
  const watts = Number(recipe.powerConsumed ?? 0);
  if (Number.isFinite(watts) && watts > (buildingNameplateConsumedW.get(recipe.id) ?? 0)) {
    buildingNameplateConsumedW.set(recipe.id, watts);
  }
}
const rateFmt = (materialId: string, rate: number) => {
  if (materialId === 'Power') return `${Math.round(rate * 10) / 10} W`;
  if (materialId === 'Heat') return `${Math.round(rate * 10) / 10} kDTU/s`;
  return rate >= 1000 ? `${Math.round(rate / 10) / 100} kg/s` : `${Math.round(rate * 10) / 10} g/s`;
};
const BUILDING_SCALE_GEYSER_ENTITY_IDS = new Set(['geyser/UnderwaterVent']);
export const usesBuildingScale = (proc?: Pick<Process, 'kind' | 'entityId'>): boolean =>
  !!proc && (proc.kind === 'building' || BUILDING_SCALE_GEYSER_ENTITY_IDS.has(proc.entityId));
const DUPLICANT_FACILITY_BUILDING_IDS = new Set([
  'Outhouse', 'FlushToilet', 'WallToilet', 'WashBasin', 'WashSink', 'HandSanitizer',
  'Shower', 'DecontaminationShower',
  'WaterCooler', 'EspressoMachine', 'SodaFountain', 'Juicer', 'Sauna', 'HotTub',
  ...Object.values(U60_RECREATION).map((spec) => spec.entityId),
]);

const all: ProcessDraft[] = ROCKET_ENGINES.map((engine) => ({
  id: rocketProcessId(engine.id), kind: 'rocket',
  name: engine.name, entityName: engine.name, entityId: engine.id, entityType: 'building',
  inputs: [], outputs: [], unitLabel: '艘', continuous: true,
}));

// ① 建筑：每个转化器一个过程（脱盐器 = 3 个过程）
for (const r of recipes) {
  // 厕所/洗手/淋浴建筑的反编译转换器是「每次使用」的量；下面 ⑥ 会用同一建筑 id（b:<Building>#0）
  // 补成按人供应或按人次使用的过程，避免再生成一套临时设施配方。
  if (DUPLICANT_FACILITY_BUILDING_IDS.has(r.id)) continue;
  // 储油石本体只是附着基底，OilWellCap 才是实际生产建筑。二者在下方合并成唯一
  // 规范过程 g:OilWell，避免 b:OilWellCap#0 与自然设施卡重复计算同一口井。
  if (r.id === OIL_WELL_ENTITY_ID) continue;
  // 燃气灶、熏炉和硫化器的活跃转换器/排放器仅在真实配方运行时启用，不是独立可选过程。
  // 下方 ComplexRecipe 注册会把这些游戏数据端口附加到每条实际配方。
  if (r.id === GOURMET_COOKING_STATION_ID || r.id === SMOKER_ID || r.id === RUBBER_MAKER_ID) continue;
  if (r.id === COMPOST_BUILDING_ID) {
    for (const input of compostInputs) {
      all.push({
        id: `b:${COMPOST_BUILDING_ID}:${input.materialId}`,
        kind: 'building',
        name: `${r.name}（${input.name}）`,
        entityName: r.name,
        entityId: r.id,
        entityType: 'building',
        inputs: [{ materialId: input.materialId, rate: COMPOST_INPUT_RATE_GS }],
        outputs: [{ materialId: 'Dirt', rate: COMPOST_OUTPUT_RATE_GS }],
        unitLabel: '台',
        continuous: true,
        batchSeconds: COMPOST_FLIP_BASE_SECONDS,
        ...powerMeta(r),
        note: `${input.name} → 泥土；持续供料时转换 600 秒后翻堆，输出最低温度 ${COMPOST_OUTPUT_TEMP_C}°C。`,
      });
    }
    continue;
  }
  if (r.id === ALGAE_HABITAT_ID) {
    // 藻类箱的三个反编译 converter 是同一台建筑同时运行的组件，而不是三条互斥配方。
    // 静态目录登记可选 CO₂ 端口，保证物质详情能发现它；运行节点由专用配置动态决定是否接入 CO₂。
    const ports = algaeHabitatPorts({ ambientCO2: true });
    all.push({
      id: ALGAE_HABITAT_PROCESS_ID,
      kind: 'building',
      name: r.name,
      entityName: r.name,
      entityId: r.id,
      entityType: 'building',
      inputs: ports.inputs,
      outputs: ports.outputs,
      unitLabel: '台',
      continuous: true,
      ...powerMeta(r),
      note: '藻类和水在同一台建筑内同步产氧并生成污染水；光照只使氧气 +10%，环境二氧化碳吸收可选且不门控主转换。',
    });
    continue;
  }
  // 研究点不是 ElementConverter 的元素输出；四类设施在下方按“每点工作”补成
  // 完整输入→研究点过程。跳过原始 converter 可保留旧过程 ID，同时避免登记无输出半配方。
  if (isResearchFacilityEntityId(r.id)) continue;
  (r.converters || []).forEach((conv: any, i: number) => {
    const baseInputs = (conv.inputs || []).filter(noPower).map(port);
    const outputs = (conv.outputs || []).filter(noPower).map(port);
    const buildingHeatKDTUPerS = Number(r.selfHeat_kW ?? 0) + Number(r.exhaustHeat_kW ?? 0);
    if (r.id === MASSIVE_HEAT_SINK_ID && buildingHeatKDTUPerS < 0) baseInputs.push({ materialId: 'Heat', rate: -buildingHeatKDTUPerS });
    if (!baseInputs.length && !outputs.length) return;
    const multi = (r.converters || []).length > 1;
    const baseProcessId = `b:${r.id}#${i}`;
    const variants = expandCategoryInputPorts<ProcPort>(baseInputs);

    for (const variant of variants) {
      const id = categoryVariantProcessId(baseProcessId, variant.assignments);
      const labelMaterial = variant.assignments[0]?.materialId ?? outputs[0]?.materialId ?? variant.ports[0]?.materialId;
      all.push({
        id,
        kind: 'building',
        name: (multi || variant.assignments.length > 0) && labelMaterial ? `${r.name}（${nameOf(labelMaterial)}）` : r.name,
        entityName: r.name, entityId: r.id, entityType: 'building',
        inputs: variant.ports, outputs, unitLabel: '台', continuous: true,
        ...powerMeta(r),
        ...(r.id === FERTILIZER_MAKER_ENTITY_ID ? {
          note: `天然气由与主转换同步启停的排放器产生：${FERTILIZER_MAKER_METHANE_RATE_GS} g/s，固定 ${FERTILIZER_MAKER_METHANE_TEMPERATURE_C}°C；停机时为 0。`,
        } : {}),
        ...(r.id === 'MilkFatSeparator' && variant.ports.some((input) => input.materialId === 'FishMilk') ? {
          note: '卵浆分离：1,000 g/s → 黏液 810 g/s + 鱼子酱 90 g/s + 二氧化碳 100 g/s；游戏在固体输出累计至 15 kg 时投放成块，连续模型保持相同长期质量流。',
        } : {}),
      });
    }
  });
}

// 气泵/液泵由 ConduitConsumer 状态机直接搬运环境元素，反编译目录中的
// ElementConverter 为空，因此不能依靠通用转换器扫描。每种可公开气体/液体
// 登记为同一实体的一条等质量输送配方；同节点可选多种流体并共享泵容量。
for (const spec of FLUID_PUMP_PROCESS_SPECS) {
  all.push({
    id: spec.processId,
    kind: 'building',
    name: `${nameOf(spec.entityId)}（${nameOf(spec.materialId)}）`,
    entityName: nameOf(spec.entityId),
    entityId: spec.entityId,
    entityType: 'building',
    inputs: [{ materialId: spec.materialId, rate: spec.throughputGs }],
    outputs: [{ materialId: spec.materialId, rate: spec.throughputGs }],
    unitLabel: '台',
    continuous: true,
    powerConsumed: spec.powerW,
    nameplatePowerConsumedW: spec.powerW,
    note: `运行时以 ${rateFmt(spec.materialId, spec.throughputGs)} 等质量抽取并送入管道；固定台数可切换为输送能力上限。`,
  });
}

// 移动电源充放电不是 ElementConverter：充电机用状态机累计焦耳，放电器直接从
// Electrobank 扣除电量，因此运行时 dump 的 converters 为空。普通电池按 120kJ
// 能量守恒登记；原子能电池按 150 周期寿命登记，稳态只采用 60W 自充功率。
for (const spec of ELECTROBANK_PROCESS_SPECS) {
  all.push({
    id: spec.processId,
    kind: 'building',
    name: spec.name,
    entityName: nameOf(spec.entityId),
    entityId: spec.entityId,
    entityType: 'building',
    inputs: [{ materialId: spec.inputMaterialId, rate: spec.inputRateGs }],
    outputs: electrobankProcessOutputs(spec).map((output) => ({ ...output })),
    unitLabel: '台',
    continuous: true,
    powerConsumed: spec.powerConsumedW || undefined,
    powerGenerated: spec.powerGeneratedW || undefined,
    nameplatePowerConsumedW: spec.powerConsumedW || undefined,
    nameplatePowerGeneratedW: ('nameplatePowerGeneratedW' in spec
      ? spec.nameplatePowerGeneratedW
      : spec.powerGeneratedW) || undefined,
    note: `${spec.note} 运行产热 ${spec.heatKDTUPerS}kDTU/s。`,
  });
}

// 机器人只计算能源维护。飞寻机的放电不重复计入电网；基站按标准昼夜模型估算平均用电。
for (const [id, entityId, name] of [
  [FETCH_DRONE_ENERGY_PROCESS_ID, FETCH_DRONE_ID, '飞寻机'],
  [SWEEPY_ENERGY_PROCESS_ID, SWEEPY_DOCK_ID, '扫扫基站'],
] as const) {
  const stats = robotEnergyStats(id);
  all.push({
    id, kind: 'building', name, entityName: name, entityId,
    entityType: entityId === FETCH_DRONE_ID ? 'element' : 'building',
    inputs: stats.inputs, outputs: stats.outputs, unitLabel: '台', continuous: true,
    ...(entityId === SWEEPY_DOCK_ID ? { powerConsumed: stats.gridPowerW, nameplatePowerConsumedW: SWEEPY_CHARGING_POWER_W } : {}),
    note: entityId === FETCH_DRONE_ID
      ? '通电期间持续消耗 50W，待命也耗电；普通满电移动电源 120kJ，每周期消耗 0.25 个，复用款产出等量空电源。'
      : '标准昼夜估算：每台夜间充电 75 秒，平均 30W、18kJ/周期；充电峰值 240W。忽略返站路程和白天额外补电。',
  });
}

// 移动电源爆炸统一建模为 1 次/周期的离散事件。这里有意只登记用户可核算的
// 产物：所有满电电源释放 Heat，复用款留下废料，原子能款直接产生 Fallout。
// 原子能沿用独立的简化热账，不把原游戏的高温 NuclearWaste 中间态另行计热。
for (const spec of ELECTROBANK_EXPLOSION_PROCESS_SPECS) {
  all.push({
    id: spec.processId,
    kind: 'custom',
    name: spec.name,
    entityName: '爆炸',
    entityId: spec.entityId,
    entityType: 'element',
    inputs: [{ materialId: spec.inputMaterialId, rate: spec.inputRateGs }],
    outputs: spec.outputs.map((output) => ({ ...output })),
    unitLabel: '',
    continuous: true,
    canvasMode: 'driver',
    note: `${spec.note} 本过程以 1 次爆炸/周期表示；空移动电源与移动电源废料不会爆炸。`,
  });
}

// 研究设施：静态端口保存 100% Workable 基础速率；人工工作层再乘科学、光照、
// 实验室与前三类设施固有 +200%。因此单点材料成本保持恒定，满载周期吞吐随工作速度变化。
for (const facility of RESEARCH_FACILITIES) {
  const inputRate = facility.inputAmountPerPoint * 1000 / facility.baseSecondsPerPoint;
  const outputRate = 1000 / facility.baseSecondsPerPoint;
  all.push({
    id: facility.processId,
    kind: 'building',
    name: `${nameOf(facility.entityId)}（${nameOf(facility.outputPointId)}）`,
    entityName: nameOf(facility.entityId),
    entityId: facility.entityId,
    entityType: 'building',
    inputs: [{ materialId: facility.inputMaterialId, rate: inputRate }],
    outputs: [{ materialId: facility.outputPointId, rate: outputRate }],
    unitLabel: '台',
    continuous: true,
    batchSeconds: facility.baseSecondsPerPoint,
    powerConsumed: facility.powerW,
    nameplatePowerConsumedW: facility.powerW,
    note: `每点消耗 ${facility.inputAmountPerPoint}${facility.inputUnit === 'kg' ? 'kg' : '个'} ${nameOf(facility.inputMaterialId)}`
      + `，基础 ${facility.baseSecondsPerPoint}s/点；受科学属性、明亮工作区和实验室加成影响`
      + (facility.flatEfficiencyBonus > 0 ? '，设施另有固有研究速度 +200%。' : '。'),
  });
}

{
  const iceMachine = iceMachineNodePorts(DEFAULT_ICE_MACHINE_NODE_CONFIG);
  all.push({
    id: ICE_MACHINE_PROCESS_ID,
    kind: 'building',
    name: nameOf(ICE_MACHINE_ID),
    entityName: nameOf(ICE_MACHINE_ID),
    entityId: ICE_MACHINE_ID,
    entityType: 'building',
    inputs: iceMachine.inputs,
    outputs: iceMachine.outputs,
    unitLabel: '台',
    continuous: true,
    powerConsumed: ICE_MACHINE_POWER_W,
    nameplatePowerConsumedW: ICE_MACHINE_POWER_W,
    note: '80 kDTU/s 分段冷却水并在 -0.65°C 强制冻结；入口水温决定吞吐，可选择产出 -20°C 冰或雪。',
  });

  const reactor = researchReactorNodePorts(DEFAULT_RESEARCH_REACTOR_NODE_CONFIG);
  all.push({
    id: RESEARCH_REACTOR_PROCESS_ID,
    kind: 'building',
    name: nameOf(RESEARCH_REACTOR_ID),
    entityName: nameOf(RESEARCH_REACTOR_ID),
    entityId: RESEARCH_REACTOR_ID,
    entityType: 'building',
    inputs: reactor.inputs,
    outputs: reactor.outputs,
    unitLabel: '台',
    continuous: true,
    note: '默认浓缩铀 → 液态核废料 + 直接热量；可切换水冷却剂模式，按入口水温输出 400°C 蒸汽',
  });

  const geothermal = geothermalHeatPumpNodePorts(DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG);
  all.push({
    id: GEOTHERMAL_HEAT_PUMP_PROCESS_ID,
    kind: 'building',
    name: nameOf(GEOTHERMAL_HEAT_PUMP_ID),
    entityName: nameOf(GEOTHERMAL_HEAT_PUMP_ID),
    entityId: GEOTHERMAL_HEAT_PUMP_ID,
    entityType: 'building',
    inputs: geothermal.inputs,
    outputs: geothermal.outputs,
    unitLabel: '座',
    continuous: true,
    batchSeconds: geothermal.meta.batchPeriodSeconds,
    note: '唯一设施；12 吨液体一批，按入口混合温度生成杂质并相变，可连接 1–3 个地热排气口',
  });

  const heater = liquidTepidizerStats();
  all.push({
    id: 'b:LiquidHeater#heat',
    kind: 'building',
    name: '液体加热器（电转热）',
    entityName: nameOf('LiquidHeater'),
    entityId: 'LiquidHeater',
    entityType: 'building',
    inputs: [],
    outputs: [{ materialId: 'Heat', rate: heater.heatKDTUPerS }],
    unitLabel: '台',
    continuous: true,
    powerConsumed: heater.powerW,
    note: `常规模式 ${heater.powerW} W → ${heater.heatKDTUPerS} kDTU/s；可切换高功率模式`,
  });

  const turbine = steamTurbineNodePorts();
  all.push({
    id: 'b:SteamTurbine2#thermal',
    kind: 'building',
    name: '蒸汽涡轮机',
    entityName: nameOf('SteamTurbine2'),
    entityId: 'SteamTurbine2',
    entityType: 'building',
    inputs: turbine.inputs,
    outputs: turbine.outputs,
    unitLabel: '台',
    continuous: true,
    powerGenerated: turbine.meta.powerOutputW,
    note: '真实建筑模式；涡轮+液冷机请从系统分类放置折叠图',
  });

  const transfer = heatTransferNodePorts();
  all.push({
    id: 'b:LiquidConditioner#heatTransfer',
    kind: 'building',
    name: '液温调节器（搬运热量）',
    entityName: nameOf('LiquidConditioner'),
    entityId: 'LiquidConditioner',
    entityType: 'building',
    inputs: transfer.inputs,
    outputs: transfer.outputs,
    unitLabel: '台',
    continuous: true,
    powerConsumed: transfer.meta.powerW,
    note: '冷端吸热，热端放热；配置冷却剂和流量',
  });

  const gasTransfer = heatTransferNodePorts({}, THERMO_REGULATOR.id);
  all.push({
    id: 'b:AirConditioner#heatTransfer',
    kind: 'building',
    name: '温度调节器（搬运热量）',
    entityName: nameOf(THERMO_REGULATOR.id),
    entityId: THERMO_REGULATOR.id,
    entityType: 'building',
    inputs: gasTransfer.inputs,
    outputs: gasTransfer.outputs,
    unitLabel: '台',
    continuous: true,
    powerConsumed: gasTransfer.meta.powerW,
    note: '冷端吸热，热端放热；配置工作气体、流量、入口温度和供气方式',
  });

  for (const temperatureProcess of [
    { ...TEMPERATURE_HEATING, name: '升温', note: '只计算同一物质的升温热账；不会自动相变' },
    { ...TEMPERATURE_COOLING, name: '降温', note: '只计算同一物质的降温热账；不会自动相变' },
    // 旧画布兼容。新建入口只展示上面的明确方向节点。
    { ...TEMPERATURE_CHANGE, name: '温度变化', note: '旧版兼容节点；保留原有自动相变语义' },
  ]) {
    all.push({
      id: temperatureProcess.processId,
      kind: 'custom',
      name: temperatureProcess.name,
      entityName: temperatureProcess.name,
      entityId: temperatureProcess.id,
      entityType: 'element',
      inputs: [],
      outputs: [],
      unitLabel: '',
      continuous: true,
      iconSrc: temperatureProcess.icon,
      note: temperatureProcess.note,
    });
  }
}

{
  const radbolt = radboltGeneratorPorts(DEFAULT_RADBOLT_GENERATOR_CONFIG);
  all.push({
    id: RADBOLT_GENERATOR_PROCESS_ID,
    kind: 'building',
    name: nameOf(RADBOLT_GENERATOR_ID),
    entityName: nameOf(RADBOLT_GENERATOR_ID),
    entityId: RADBOLT_GENERATOR_ID,
    entityType: 'building',
    inputs: radbolt.inputs,
    outputs: radbolt.outputs,
    unitLabel: '台',
    continuous: true,
    note: `按底部采样格辐射强度产出：rads/10 个/周期（浮点累计）；非零时动态耗电 clamp((rads/600)×286, 60, 480)W，发射阈值 ${radbolt.meta.launchThresholdMin}-${radbolt.meta.launchThresholdMax} 只影响批量。`,
  });
}

// 人力发电机用 Generator 状态机直接向电网供电，运行时 dump 没有元素
// converter，因此不会进入上面的通用建筑循环。显式登记长期平均电力模型；
// 与其他普通建筑一致，不把建筑自身发热接入计算图。
{
  all.push({
    id: MANUAL_GENERATOR_PROCESS_ID,
    kind: 'building',
    name: nameOf(MANUAL_GENERATOR_ID),
    entityName: nameOf(MANUAL_GENERATOR_ID),
    entityId: MANUAL_GENERATOR_ID,
    entityType: 'building',
    inputs: [],
    outputs: [],
    unitLabel: '台',
    continuous: true,
    powerGenerated: MANUAL_GENERATOR_POWER_W,
    nameplatePowerGeneratedW: MANUAL_GENERATOR_POWER_W,
    note: '运行时固定发电 400W；按长期平均运行率折算周期发电与复制人占用。电池启动阈值只影响启停批次，不进入稳态计算；建筑自身发热不建模。',
  });
}

/**
 * 电控站不是 ComplexRecipe Fabricator：游戏用 TinkerStation 在工作完成时
 * 消耗 5kg RefinedMetal，并把相同元素/温度写入一枚 5kg 微芯片。
 * 这里仍按普通多配方建筑登记，便于同一节点选择/合并具体精炼金属。
 */
{
  // 目录保存 S0 的物理基础系数；节点 Provider 再按当前机械属性（新节点默认 S20）投影。
  const base = powerControlStationStats({ makerMachinery: 0, makerLit: false });
  for (const materialId of POWER_CONTROL_STATION_REFINED_METAL_IDS) {
    all.push({
      id: powerControlStationProcessId(materialId),
      kind: 'building',
      name: `${nameOf(POWER_CONTROL_STATION_ENTITY_ID)}（${nameOf(materialId)}）`,
      entityName: nameOf(POWER_CONTROL_STATION_ENTITY_ID),
      entityId: POWER_CONTROL_STATION_ENTITY_ID,
      entityType: 'building',
      inputs: [{ materialId, rate: base.inputRateGs }],
      outputs: [{
        materialId: POWER_STATION_TOOLS_MATERIAL_ID,
        rate: base.outputRateGs,
        itemMaterial: { primaryElementId: materialId, source: 'recipe' },
      }],
      unitLabel: '台',
      continuous: true,
      note: `基础 ${POWER_CONTROL_STATION_BASE_CRAFT_SECONDS}s/枚（机械属性 0、无光）：${POWER_STATION_TOOL_MASS_KG}kg ${nameOf(materialId)} → 1 枚/${POWER_STATION_TOOL_MASS_KG}kg ${nameOf(POWER_STATION_TOOLS_MATERIAL_ID)}；需要电气工程技能并位于发电厂。`,
    });
  }
}

/**
 * 农业站和电控站一样不是 ComplexRecipe Fabricator：工作完成时固定消耗
 * 5kg 肥料并生成一份 5kg 微肥。复制人机械属性和工作格光照改变制作吞吐。
 */
{
  // 与电控站相同：静态目录保持 S0，运行节点再应用默认 S20 或用户设置。
  const ports = farmStationPorts({ makerMachinery: 0, makerLit: false });
  all.push({
    id: FARM_STATION_PROCESS_ID,
    kind: 'building',
    name: `${nameOf(FARM_STATION_ENTITY_ID)}（${nameOf(FARM_STATION_TOOLS_MATERIAL_ID)}）`,
    entityName: nameOf(FARM_STATION_ENTITY_ID),
    entityId: FARM_STATION_ENTITY_ID,
    entityType: 'building',
    inputs: ports.inputs,
    outputs: ports.outputs,
    unitLabel: '台',
    continuous: true,
    note: `基础 ${FARM_STATION_BASE_CRAFT_SECONDS}s/份：${FARM_STATION_TOOLS_MASS_KG}kg 肥料 → 1份/${FARM_STATION_TOOLS_MASS_KG}kg 微肥；制作需要作物照料技能，施用对象需位于含启用农业站的温室。`,
  });
}

/**
 * 潮汐泉本体只负责 90/120 秒的水体时序，长期没有净物质流；发电能力
 * 归属于挂载的 ReefGenerator，单独登记可避免把潮汐泉和涡轮机算两遍。
 */
export const REEF_GENERATOR_PROCESS_ID = 'b:ReefGenerator#power';
all.push({
  id: REEF_GENERATOR_PROCESS_ID,
  kind: 'building',
  name: nameOf('ReefGenerator'),
  entityName: nameOf('ReefGenerator'),
  entityId: 'ReefGenerator',
  entityType: 'building',
  paletteKind: 'geyser',
  inputs: [],
  outputs: [],
  unitLabel: '台',
  continuous: true,
  iconSrc: '/oni-icons/geyser/SmallReefGeyser_ReefGenerator.png',
  powerGenerated: REEF_GENERATOR_AVERAGE_POWER_W,
  note: `长期平均 ${REEF_GENERATOR_AVERAGE_POWER_W}W；喷发时峰值 ${REEF_GENERATOR_PEAK_POWER_W}W（90/120 秒发电）。潮汐泉液体长期净流量为 0，不另建液体端口。`,
});

// ①b 工作站配方（ComplexRecipe）：食物烹饪/玻璃/精炼/燃料… 每个配方一个过程
//     连续化：amountKg / time_s × 1000 = g/s（假设满载运行）。耗电查 fabricator 建筑
// 已弃用、无法在当前游戏正常建造的工作站不得进入 Palette/MaterialDetail 候选。
export const DISABLED_COMPLEX_RECIPE_FABRICATORS = new Set(['AdvancedApothecary']);
const fabPower = new Map<string, number>(recipes.map((r: any) => [r.id, r.powerConsumed || 0]));
for (const cr of complexRecipes) {
  if (DISABLED_COMPLEX_RECIPE_FABRICATORS.has(cr.fabricator)) continue;
  if (cr.id === DIAMOND_PRESS_RECIPE_ID) continue; // 该配方的 HEP 消耗不在 recipes.json 普通端口里，下面用反编译常量补全。
  const dur = cr.time_s;
  if (!dur || dur <= 0) continue;
  const toGs = (p: any, side: 'in' | 'out'): ProcPort => ({
    materialId: p.materialId,
    rate: (physicalKgForCatalogAmount(p.materialId, p.amountKg) * 1000) / dur,
    ...(side === 'out' && recipeItemMaterialBinding(cr.id, p.materialId)
      ? { itemMaterial: recipeItemMaterialBinding(cr.id, p.materialId) }
      : {}),
  });
  const inputs = (cr.ingredients || []).map((port: any) => toGs(port, 'in'));
  const outputs = (cr.results || []).map((port: any) => toGs(port, 'out'));
  const noteParts: string[] = [];
  if (cr.consumedHEP > 0) {
    inputs.push({
      materialId: HIGH_ENERGY_PARTICLE_ID,
      rate: radboltCountToInternalRate(cr.consumedHEP * 600 / dur),
    });
  }
  const manualRadboltPort = manualRadboltParticlePort(cr.id);
  const manualRadboltRecipe = manualRadboltRecipeSpec(cr.id);
  if (manualRadboltPort && manualRadboltRecipe && cr.fabricator === MANUAL_RADBOLT_GENERATOR_ID) {
    outputs.push({ materialId: manualRadboltPort.materialId, rate: manualRadboltPort.rate });
    noteParts.push(
      `基础 ${manualRadboltPort.seconds}s/批（100% 工作效率）：${manualRadboltRecipe.fuelKg}kg ${nameOf(manualRadboltRecipe.fuelMaterialId)}`
      + ` → ${manualRadboltRecipe.depletedUraniumKg}kg ${nameOf('DepletedUranium')} + ${manualRadboltPort.radboltsPerBatch} 个辐射粒子；`
      + `实际吞吐受机械属性和照明效率影响。工作时环境辐射 ${MANUAL_RADBOLT_ACTIVE_RADIATION_RADS_PER_CYCLE} rads/周期，半径 ${MANUAL_RADBOLT_ACTIVE_RADIATION_RADIUS_CELLS} 格。`,
    );
  }
  if (cr.fabricator === METAL_REFINERY.id && cr.results?.[0]?.materialId && cr.results?.[0]?.amountKg) {
    const heatRate = metalRefineryCoolantHeatKDTUPerS({
      productMaterialId: cr.results[0].materialId,
      productAmountKg: cr.results[0].amountKg,
      recipeSeconds: dur,
    });
    if (heatRate > 0) {
      outputs.push({ materialId: 'Heat', rate: heatRate });
      noteParts.push(`冷却液吸收 ${rateFmt('Heat', heatRate)}；不计机器自身 ${METAL_REFINERY.selfHeatKDTUPerS} kDTU/s。`);
    }
  }
  // 爆破弹组装机的 CO₂ 是“工作时固定 12.5 g/s”，不是配方的每批产物；
  // 操作者变快会缩短工作时间，但不会提高这一瞬时秒率。
  if (cr.fabricator === 'MissileFabricator') {
    outputs.push({ materialId: 'CarbonDioxide', rate: 12.5, rateBasis: 'active' });
    noteParts.push('工作时固定产生 12.5 g/s 二氧化碳（40°C）；此端口不乘人工工作效率。');
  }
  // 燃气灶的燃气转换只在复制人实际烹饪时运行。它不是可以脱离菜谱
  // 独立开启的转换器，也不是“每批固定”物料：工作变快会缩短批次时间，
  // 但建筑活跃时始终是 100 g/s 甲烷 → 25 g/s 二氧化碳。
  if (cr.fabricator === GOURMET_COOKING_STATION_ID) {
    inputs.push(...gourmetCookingStationActiveInputs);
    outputs.push(...gourmetCookingStationActiveOutputs);
    const inputSummary = gourmetCookingStationActiveInputs
      .map((entry) => `${entry.rate} g/s ${nameOf(entry.materialId)}`)
      .join('、');
    const outputSummary = gourmetCookingStationActiveOutputs
      .map((entry) => `${entry.rate} g/s ${nameOf(entry.materialId)}`)
      .join('、');
    noteParts.push(`工作时固定消耗 ${inputSummary} 并产生 ${outputSummary}；此活跃端口不乘烹饪工作效率。`);
  }
  // 熏炉的无输入 ElementConverter 由配方运行状态同步启停。反编译值为
  // 20 g/s CO₂；每条配方先自动熏制 600 秒，再等待复制人完成 50/E 秒清空。
  // 它不是可脱离熏制配方单独开启的建筑过程。
  if (cr.fabricator === SMOKER_ID) {
    inputs.push(...smokerActiveInputs);
    outputs.push(...smokerActiveOutputs);
    const outputSummary = smokerActiveOutputs
      .map((entry) => `${entry.rate} g/s ${nameOf(entry.materialId)}`)
      .join('、');
    noteParts.push(`自动熏制时固定产生 ${outputSummary}（输出温度至少 75°C）；基础熏制 600 秒后须由复制人清空，清空期间停产。`);
  }
  // 硫化器的 BuildingElementEmitter 随自动胶乳配方的 active 状态启停。
  // 50 g/s × 40 s = 2 kg CO₂/批；它不消耗硫，也不能脱离配方单独运行。
  if (cr.fabricator === RUBBER_MAKER_ID) {
    outputs.push(...rubberMakerActiveOutputs);
    noteParts.push('工作时固定产生 50 g/s 二氧化碳（76°C），基础40秒时每批产生2kg；游戏配方不消耗硫。');
  }
  if (cr.fabricator === DATA_MINER_ID) {
    const ports = dataMinerPorts();
    inputs.splice(0, inputs.length, ...ports.inputs);
    outputs.splice(0, outputs.length, ...ports.outputs);
  }
  if (!inputs.length && !outputs.length) continue;
  const recipe: ProcessDraft = {
    id: `cr:${cr.id}`, kind: 'building',
    name: outputs.length ? `${cr.fabricatorName}（${nameOf(outputs[0].materialId)}）` : cr.fabricatorName,
    entityName: cr.fabricatorName ?? nameOf(cr.fabricator), entityId: cr.fabricator, entityType: 'building',
    inputs, outputs, unitLabel: '台', continuous: true,
    batchSeconds: dur,
    powerConsumed: fabPower.get(cr.fabricator) || undefined,
    note: noteParts.length ? noteParts.join(' ') : undefined,
  };
  all.push(recipe);
  if (cr.fabricator === FOOD_DEHYDRATOR_ENTITY_ID) {
    all.push({
      ...recipe,
      id: recipe.id + STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX,
      inputs: [...recipe.inputs, ...dehydratorActiveInputs],
      outputs: [...recipe.outputs, ...dehydratorActiveOutputs],
    });
  }
}

{
  const press = diamondPressPorts();
  all.push({
    id: DIAMOND_PRESS_PROCESS_ID,
    kind: 'building',
    name: `${nameOf(DIAMOND_PRESS_ID)}（${nameOf('Diamond')}）`,
    entityName: nameOf(DIAMOND_PRESS_ID),
    entityId: DIAMOND_PRESS_ID,
    entityType: 'building',
    inputs: press.inputs,
    outputs: press.outputs,
    unitLabel: '台',
    continuous: true,
    batchSeconds: press.meta.seconds,
    powerConsumed: DIAMOND_PRESS_POWER_W,
    note: `${press.meta.refinedCarbonKg}kg 精炼碳 + ${press.meta.radbolts} 个辐射粒子 / ${press.meta.seconds}s → ${press.meta.diamondKg}kg 钻石；运行时耗电 ${DIAMOND_PRESS_POWER_W}W。`,
  });
}

// ② 小动物：每个「食物 → 产物」一个过程。幼体折叠进同一养殖卡片，由阶段生命周期折算；幼体猎物食物跳过
for (const c of critters) {
  if (isBabyCritter(c)) continue;
  // 辐射蜂不单独形成可配置的养殖系统；其铀矿转换与活体产出统一由辐射蜂巢建模。
  if (c.id === 'Bee') continue;
  if (c.id === 'BeeHive') {
    all.push({
      id: 'c:BeeHive',
      kind: 'critter',
      name: `${c.name} · 转换铀矿`,
      entityName: c.name, entityId: c.id, entityType: 'critter',
      inputs: [{ materialId: 'UraniumOre', rate: BEE_HIVE_URANIUM_GS }],
      outputs: [{ materialId: 'EnrichedUranium', rate: BEE_HIVE_ENRICHED_GS }],
      unitLabel: '个', continuous: true,
      note: '蜂巢模式可切换：铀矿→浓缩铀 / 输出辐射蜂幼虫或成蜂',
    });
    continue;
  }
  if (c.id === GLOM_ID) {
    all.push({
      id: `c:${GLOM_ID}`,
      kind: 'critter',
      name: `${c.name} · 排污染氧`,
      entityName: c.name, entityId: c.id, entityType: 'critter',
      inputs: [],
      outputs: [{ materialId: 'ContaminatedOxygen', rate: GLOM_POLLUTED_OXYGEN_GS }],
      unitLabel: '只', continuous: true,
      note: '每周期排出 6 kg 污染氧；死亡一次性 3 kg 污染氧不计入稳态。',
    });
    continue;
  }
  const rows = critterFoodTable(c)
    .map((row) => ({
      ...row,
      food: (c.id === 'Seal' || c.id === 'SealBaby') && row.food === 'SpaceTree' ? SPACE_TREE_NECTAR_FEED_ID : row.food,
    }))
    .filter((row) => row.food && !isBabyCritter({ id: row.food }));
  // 无食谱小动物（如蚋虱不吃东西，靠叮咬繁殖）：仍建一个可放置过程；I/O 由 critterPorts 动态算（蛋/叮咬）。
  if (rows.length === 0) {
    all.push({ id: `c:${c.id}`, kind: 'critter', name: `${c.name}养殖`, entityName: `${c.name}养殖`, entityId: c.id, entityType: 'critter', inputs: [], outputs: [], unitLabel: '只', continuous: true });
    continue;
  }
  for (const row of rows) {
    all.push({
      id: `c:${c.id}:${row.food}`,
      kind: 'critter',
      // 命名为「X养殖」——表明这是一个养殖系统(整窝种群)，而非单只小动物，心智更明确。
      name: `${c.name}养殖 · 吃${nameOf(row.food)}`,
      entityName: `${c.name}养殖`, entityId: c.id, entityType: 'critter',
      inputs: [{ materialId: row.food, rate: row.eatKg * KG_CYCLE_TO_GS }],
      outputs: row.product ? [{ materialId: row.product, rate: row.produceKg * KG_CYCLE_TO_GS }] : [],
      unitLabel: '只', continuous: true,
    });
  }
}

// ③ 植物：浇水/施肥 → 作物（作物产率按 个/周期，先记为 units/s）
for (const p of visiblePlants) {
  const inputs = [...(p.irrigation || []), ...(p.fertilization || []), ...(p.gasConsumption || [])].map((x: any) => ({ materialId: x.element, rate: planningMassRate(x.rate_g_s).rateGs }));
  const outputs: ProcPort[] = [];
  if (p.id === FOREST_TREE_ID) {
    outputs.push({ materialId: 'WoodLog', rate: (FOREST_TREE_MAX_BRANCHES * FOREST_TREE_WOOD_KG_PER_BRANCH / FOREST_TREE_BRANCH_GROWTH_CYCLES) * KG_CYCLE_TO_GS });
  } else if (p.id === VINE_MOTHER_ID) {
    outputs.push({ materialId: 'VineFruit', rate: (VINE_MAX_BRANCHES * VINE_FRUIT_KG_PER_BRANCH / VINE_BRANCH_GROWTH_CYCLES) * KG_CYCLE_TO_GS });
  } else if (p.id === 'SeaTree') {
    const branches = p.maxBranches ?? 8;
    const cropCycles = p.growthTimeCycles ?? 3;
    outputs.push({ materialId: 'SeaFairy', rate: (branches / cropCycles) * SEA_FAIRY_MASS_KG * KG_CYCLE_TO_GS });
  } else if (p.id === OXY_CORAL_ID) {
    outputs.push({ materialId: 'Oxygen', rate: OXY_CORAL_OXYGEN_G_S });
  } else if (p.id === OXYFERN_ID) {
    if (!inputs.some((i) => i.materialId === 'CarbonDioxide')) inputs.push({ materialId: 'CarbonDioxide', rate: OXYFERN_CO2_G_S });
    outputs.push({ materialId: 'Oxygen', rate: OXYFERN_OXYGEN_G_S });
  } else if (p.id === WHEEZEWORT_ID) {
    inputs.push({ materialId: 'Heat', rate: wheezewortCoolingKDTUPerS('Oxygen', false) });
  } else if (p.produces && p.produces.cropDuration_s) {
    // 作物 → g/s（1 单位≈1kg）。拟蛾(拟芽作物)也走普通流(产蛾率)，死亡→拟种由「拟蛾死亡」配方(下方 custom)消纳。
    outputs.push({ materialId: p.produces.cropId, rate: (p.produces.numProduced / p.produces.cropDuration_s) * 1000 });
  }
  if (!inputs.length && !outputs.length) continue;
  all.push({ id: `p:${p.id}`, kind: 'plant', name: p.name, entityName: p.name, entityId: p.id, entityType: 'plant', inputs, outputs, unitLabel: '株', continuous: true });
}

{
  const def = sapTreePorts(DEFAULT_SAP_TREE_CONFIG);
  all.push({
    id: SAP_TREE_PROCESS_ID,
    kind: 'plant',
    name: SAP_TREE_NAME,
    entityName: SAP_TREE_NAME,
    entityId: SAP_TREE_ID,
    entityType: 'plant',
    inputs: def.inputs,
    outputs: def.outputs,
    unitLabel: '棵',
    continuous: true,
    note: '固定 1 棵；按食物热量密度与进食/吐树液时间将食物转为树液',
  });
}

// ④ 间歇泉：→ 元素。默认供给 = 整体典型均值 avgRate(g/s,含休眠;反编译校准 = 喷发峰值×喷发占比×年活跃占比)。
//    面板另显:整体均值范围(avgMin~avgMax)、喷发期均值(activeAvg,不含休眠)、喷发峰值(peakRate,喷发瞬间·算缓冲罐用)。
for (const g of geysers) {
  const ports = geyserPorts(g);
  if (!ports.outputs.length) continue;
  const primary = ports.outputs[0];
  const inputs = ports.inputs.filter(noPower);
  const outputs = ports.outputs.filter(noPower);
  if (!inputs.length && !outputs.length) continue;
  const powerConsumed = Number.isFinite(g.powerConsumed) && g.powerConsumed > 0 ? Number(g.powerConsumed) : 0;
  const powerGenerated = ports.outputs.find((p) => p.materialId === 'Power')?.rate ?? 0;
  const range = g.avgMin != null && g.avgMax != null && g.avgMin !== g.avgMax
    ? `（${rateFmt(primary.materialId, g.avgMin)}~${rateFmt(primary.materialId, g.avgMax)}）`
    : '';
  if (g.id === OIL_WELL_RESERVOIR_ID) {
    all.push({
      id: OIL_WELL_PROCESS_ID,
      kind: 'building',
      name: '油井（储油石）',
      entityName: '油井（储油石）',
      entityId: OIL_WELL_ENTITY_ID,
      entityType: 'building',
      // 计算上仍是耗电、需人工泄压的建筑；放置入口跟随不可移动的储油石，归回间歇泉菜单。
      paletteKind: 'geyser',
      inputs: [{ materialId: 'Water', rate: OIL_WELL_WATER_ACTIVE_RATE_GS }],
      outputs: [
        { materialId: 'CrudeOil', rate: OIL_WELL_CRUDE_OIL_ACTIVE_RATE_GS },
        { materialId: 'Methane', rate: OIL_WELL_METHANE_ACTIVE_RATE_GS, temperatureC: OIL_WELL_METHANE_TEMPERATURE_C },
      ],
      unitLabel: '台',
      continuous: true,
      batchSeconds: OIL_WELL_RELEASE_BASE_SECONDS,
      iconSrc: g.iconSrc,
      powerConsumed: OIL_WELL_NAMEPLATE_POWER_W,
      nameplatePowerConsumedW: OIL_WELL_NAMEPLATE_POWER_W,
      note: '水 1kg/s 活动期产原油 3.333kg/s；天然气活动期 33.333g/s。泄压时停产停耗电，长期速率由机械属性与光照决定。',
    });
    continue;
  }
  all.push({
    // entityId 指向间歇泉本体美术(public/oni-icons/geyser/<id>.png)，瓦片/节点都显示喷泉/火山图而非元素图
    id: `g:${g.id}`, kind: 'geyser', name: g.name, entityName: g.name, entityId: `geyser/${g.id}`, entityType: 'geyser',
    inputs, outputs,
    unitLabel: '个', continuous: true,
    iconSrc: g.iconSrc,
    powerConsumed: powerConsumed || undefined,
    powerGenerated: powerGenerated || undefined,
    note: g.note ?? `均值 ${rateFmt(primary.materialId, primary.rate)}${range} · 喷发期 ${rateFmt(primary.materialId, g.activeAvg)} · 峰值 ${rateFmt(primary.materialId, g.peakRate)} · 年活跃 ${g.activePct}%`,
  });
}

// ⑤ 温度相变：元素 → 元素（+副产物），温度驱动、无台数。
//    元素表里的旧升华条目仅为旧画布兼容保留；新画布使用下方“充分挥发”驱动边。
for (const sourceId of new Set([...materials.map((material) => material.id), ...ITEM_PHASE_ITEM_IDS])) {
  const sourceTransitions = transitionsTo(sourceId);
  const targetCounts = new Map<string, number>();
  for (const transition of sourceTransitions) {
    targetCounts.set(transition.toId, (targetCounts.get(transition.toId) ?? 0) + 1);
  }
  for (const t of sourceTransitions) {
    const frac = t.secondaryId ? (t.secondaryFraction ?? 0) : 0;
    const outs: ProcPort[] = t.outputRates
      ? t.outputRates.map((output) => ({ ...output }))
      : [{ materialId: t.toId, rate: 1 - frac }];
    if (!t.outputRates && t.secondaryId && frac > 0) outs.push({ materialId: t.secondaryId, rate: frac });
    // 温度计图标（与数据库 codex 一致）：升温=温度计+火、降温=温度计+雪花、升华
    const condIcon = t.kind === 'sublimate' ? 'codex_sublimation' : t.over ? 'crew_state_temp_up' : 'crew_state_temp_down';
    const composition = t.itemSource && t.primaryElementId ? `（主要元素：${nameOf(t.primaryElementId)}）` : '';
    const phaseTemp = t.temp != null ? Math.round((t.temp - 273.15) * 10) / 10 : '?';
    // 两种继承材料可能相变为同一元素（当前为铌/导热质芯片 → 熔融铌）。
    // 只在这种冲突时把 PrimaryElement 加到 id，保持其他旧相变 id 稳定。
    const compositionId = t.itemSource && t.primaryElementId && (targetCounts.get(t.toId) ?? 0) > 1
      ? `@${t.primaryElementId}`
      : '';
    all.push({
      id: `t:${t.fromId}>${t.toId}${compositionId}`, kind: 'transition',
      name: `${nameOf(t.fromId)}${composition} → ${nameOf(t.toId)}`,
      entityName: `${nameOf(t.fromId)} → ${nameOf(t.toId)}`, entityId: t.fromId, entityType: 'element',
      iconSrc: `/oni-icons/transition/${condIcon}.png`,
      inputs: [{
        materialId: t.fromId,
        rate: 1,
        ...(t.itemSource && t.primaryElementId && t.itemCompositionSource
          ? { itemMaterial: { primaryElementId: t.primaryElementId, source: itemMaterialSourceOfSpec(t.itemCompositionSource) } }
          : {}),
      }], outputs: outs,
      unitLabel: '', continuous: true, // 直通即连续流，但 unitLabel 空 → 不显示/不可设台数
      ...(t.kind === 'sublimate' ? { canvasMode: 'driver' as const } : {}),
      // 温度计图标 + 温度值（方向由图标火/雪花 + 红蓝色表达，不再加「温度高于」赘字）
      note: t.kind === 'sublimate' ? '升华' : t.itemSource
        ? `${phaseTemp}°C · 整件按主要元素相变${t.itemStoredContents ? '并释放内部物品' : ''}`
        : `${phaseTemp}°C`,
    });
    // 强制相变会把全部质量转化为主产物，不生成普通相变中的副产物。
    // 仅对普通相变本来有副产物的条目暴露此差异变体。
    if (!t.itemSource && t.kind === 'phase' && t.secondaryId && frac > 0) {
      all.push({
        id: `tf:${t.fromId}>${t.toId}`, kind: 'transition',
        name: `${nameOf(t.fromId)} → ${nameOf(t.toId)}（强制相变）`,
        entityName: `${nameOf(t.fromId)} → ${nameOf(t.toId)}`, entityId: t.fromId, entityType: 'element',
        iconSrc: `/oni-icons/transition/${condIcon}.png`,
        inputs: [{ materialId: t.fromId, rate: 1 }],
        outputs: [{ materialId: t.toId, rate: 1 }],
        unitLabel: '', continuous: true,
        note: '强制相变：100% 转化为主产物，无副产物',
      });
    }
  }
}

// ⑥ 复制人：消耗氧气 + 具体食物，产 CO2。默认食物与试验体52B一样直接落为真实食物端口。
//  反编译校准：膀胱 0.1667/s 充满(max 100=600s=1 周期 → 1 次/周期)，每次排 PEE_PER_TOILET_PEE=6.7kg。
//  “直接排污水”仍由人物输出 6.7kg/周期·人；选择厕所时，人物改为输出每周期 1 次的专属使用事件，
//  泥土/水与排泄物账本全部留在对应厕所节点。其它卫生/娱乐设施采用同一事件模型。
export const PEE_KG_PER_CYCLE = 6.7; // 每人每周期排泄(满膀胱 1 次)→污染水
export const DEFAULT_DUPLICANT_FOOD_ID = 'Burger';
export const DEFAULT_DUPLICANT_CONFIG: DuplicantConfig = {
  pollutedOxygen: false,
  garnish: DEFAULT_MINION_GARNISH_CONFIG,
  atmoSuitWearPercent: 0,
  atmoSuitDurabilitySetting: 'default',
  atmoSuitSustainabilityTraining: false,
  pajamaDreaming: DEFAULT_PAJAMA_DREAMING_CONFIG,
  wasteMode: 'none',
  washMode: 'none',
  showerMode: 'none',
  waterCoolerMode: 'none',
  drinkMode: 'none',
  drinkLit: false,
  saunaMode: 'none',
  saunaLit: false,
  hotTubMode: 'none',
  hotTubLit: false,
  hotTubOccupancy: 1,
  facilityUses: {},
};
const kgCycle = (kg: number): number => kg * KG_CYCLE_TO_GS;

export const DUPLICANT_WASTE_OPTIONS: { id: DuplicantWasteMode; label: string; facilityId?: string }[] = [
  { id: 'none', label: '不建模' },
  { id: 'pee', label: '直接排污水' },
  { id: 'outhouse', label: '户外厕所', facilityId: 'b:Outhouse#0' },
  { id: 'flush', label: '抽水马桶', facilityId: 'b:FlushToilet#0' },
  { id: 'wall', label: '墙排马桶', facilityId: 'b:WallToilet#0' },
];
export const DUPLICANT_WASH_OPTIONS: { id: DuplicantWashMode; label: string; facilityId?: string }[] = [
  { id: 'none', label: '不建模' },
  { id: 'basin', label: '洗手盆', facilityId: 'b:WashBasin#0' },
  { id: 'sink', label: '洗手池', facilityId: 'b:WashSink#0' },
  { id: 'sanitizer', label: '手部消毒站', facilityId: 'b:HandSanitizer#0' },
];
export const DUPLICANT_SHOWER_OPTIONS: { id: DuplicantShowerMode; label: string; facilityId?: string }[] = [
  { id: 'none', label: '不建模' },
  { id: 'shower', label: '淋浴隔间', facilityId: 'b:Shower#0' },
];
export const DUPLICANT_WATER_COOLER_OPTIONS: { id: DuplicantWaterCoolerMode; label: string; facilityId?: string }[] = [
  { id: 'none', label: '不建模' },
  { id: 'water', label: '水', facilityId: 'b:WaterCooler#0' },
  { id: 'milk', label: '咸乳', facilityId: 'b:WaterCooler#1' },
  { id: 'ink', label: '墨汁', facilityId: 'b:WaterCooler#2' },
];
export const DUPLICANT_DRINK_OPTIONS: { id: DuplicantDrinkMode; label: string; facilityId?: string }[] = [
  { id: 'none', label: '不建模' },
  { id: 'espresso', label: '浓缩咖啡机', facilityId: 'b:EspressoMachine#0' },
  { id: 'soda', label: '汽水机', facilityId: 'b:SodaFountain#0' },
  { id: 'juicer', label: '榨汁机', facilityId: 'b:Juicer#0' },
];
export const DUPLICANT_SAUNA_OPTIONS: { id: DuplicantSaunaMode; label: string; facilityId?: string }[] = [
  { id: 'none', label: '不建模' },
  { id: 'sauna', label: '桑拿房', facilityId: 'b:Sauna#0' },
];
export const DUPLICANT_HOT_TUB_OPTIONS: { id: DuplicantHotTubMode; label: string; facilityId?: string }[] = [
  { id: 'none', label: '不建模' },
  { id: 'hotTub', label: '热水浴缸', facilityId: 'b:HotTub#0' },
];
export const duplicantWasteFacilityId = (mode?: DuplicantWasteMode): string | undefined => DUPLICANT_WASTE_OPTIONS.find((o) => o.id === mode)?.facilityId;
export const duplicantWashFacilityId = (mode?: DuplicantWashMode): string | undefined => DUPLICANT_WASH_OPTIONS.find((o) => o.id === mode)?.facilityId;
export const duplicantShowerFacilityId = (mode?: DuplicantShowerMode): string | undefined => DUPLICANT_SHOWER_OPTIONS.find((o) => o.id === mode)?.facilityId;
export const duplicantWaterCoolerFacilityId = (mode?: DuplicantWaterCoolerMode): string | undefined => DUPLICANT_WATER_COOLER_OPTIONS.find((o) => o.id === mode)?.facilityId;
export const duplicantDrinkFacilityId = (mode?: DuplicantDrinkMode): string | undefined => DUPLICANT_DRINK_OPTIONS.find((o) => o.id === mode)?.facilityId;
export const duplicantSaunaFacilityId = (mode?: DuplicantSaunaMode): string | undefined => DUPLICANT_SAUNA_OPTIONS.find((o) => o.id === mode)?.facilityId;
export const duplicantHotTubFacilityId = (mode?: DuplicantHotTubMode): string | undefined => DUPLICANT_HOT_TUB_OPTIONS.find((o) => o.id === mode)?.facilityId;

export const DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER = 1.15;
export const HOT_TUB_MAX_OCCUPANCY = 4;
export const HOT_TUB_BLEACH_KG_PER_SECOND = 7 / 60;

export const normalizeHotTubOccupancy = (value?: number): number => {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 1;
  return Math.max(1, Math.min(HOT_TUB_MAX_OCCUPANCY, Math.round(numeric)));
};

export type DuplicantFacilityKind = U60RecreationKind | 'spaceRacerTurbo' | 'waste' | 'wash' | 'shower' | 'waterCooler' | 'drink' | 'sauna' | 'hotTub';
export const DUPLICANT_FACILITY_KINDS: DuplicantFacilityKind[] = ['waste', 'wash', 'shower', 'waterCooler', 'drink', 'sauna', 'hotTub', ...U60_RECREATION_KINDS];
export const MINION_FACILITY_KINDS: readonly DuplicantFacilityKind[] = MINION_SHARED_FACILITY_KINDS;
export const DUPLICANT_ADJUSTABLE_FACILITY_KINDS: DuplicantAdjustableFacilityKind[] = ['wash', 'shower', 'waterCooler', 'drink', 'sauna', 'hotTub', ...U60_RECREATION_KINDS, 'spaceRacerTurbo'];
export const DUPLICANT_FACILITY_KIND_LABEL: Record<DuplicantFacilityKind, string> = {
  waste: '排泄',
  wash: '洗手',
  shower: '淋浴',
  waterCooler: '饮水',
  drink: '饮品娱乐',
  sauna: '娱乐',
  hotTub: '娱乐',
  spaceRacer: '娱乐', spaceRacerTurbo: '娱乐', sandpit: '娱乐', trampoline: '娱乐',
};
export const DUPLICANT_RECREATION_EFFECT_CYCLES: Readonly<Partial<Record<DuplicantFacilityKind, number>>> = {
  waterCooler: 1.1,
  drink: 0.75,
  sauna: 3.95,
  hotTub: 7.95,
  spaceRacer: U60_RECREATION.spaceRacer.effectCycles, sandpit: U60_RECREATION.sandpit.effectCycles,
  spaceRacerTurbo: U60_RECREATION.spaceRacer.effectCycles,
  trampoline: U60_RECREATION.trampoline.effectCycles,
};

export const duplicantFacilityCalculatedUsesPerCycle = (
  kind: DuplicantFacilityKind,
  model: MinionModel = 'standard',
  inRecreationRoom = true,
): number => {
  if (kind === 'waste' || kind === 'shower') return 1;
  if (kind === 'wash') return minionWashUsesPerCycle(model);
  return minionRecreationUsesPerCycle(
    model,
    DUPLICANT_RECREATION_EFFECT_CYCLES[kind] ?? 0,
    inRecreationRoom,
  );
};

export const normalizeDuplicantFacilityUsesPerCycle = (value: number | undefined, fallback: number): number => {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(0, numeric);
};

export const duplicantFacilityUseSettingForKind = (
  kind: DuplicantAdjustableFacilityKind,
  config: DuplicantConfig | MinionServicesConfig,
  model: MinionModel = 'standard',
): {
  mode: 'calculated' | 'manual';
  calculatedUsesPerCycle: number;
  usesPerCycle: number;
  inRecreationRoom: boolean;
} => {
  const duplicantConfig = 'wasteMode' in config || 'showerMode' in config || 'services' in config
    ? config as DuplicantConfig
    : undefined;
  const services = duplicantConfig ? minionServicesFromDuplicant(duplicantConfig) : config as MinionServicesConfig;
  const stored = kind === 'shower'
    ? duplicantConfig?.facilityUses?.shower
    : services.facilityUses?.[kind];
  const inRecreationRoom = stored?.inRecreationRoom !== false;
  const calculatedUsesPerCycle = duplicantFacilityCalculatedUsesPerCycle(kind, model, inRecreationRoom);
  const mode = stored?.mode === 'manual' ? 'manual' : 'calculated';
  return {
    mode,
    calculatedUsesPerCycle,
    inRecreationRoom,
    usesPerCycle: mode === 'manual'
      ? normalizeDuplicantFacilityUsesPerCycle(stored?.usesPerCycle, calculatedUsesPerCycle)
      : calculatedUsesPerCycle,
  };
};
export const duplicantFacilityIdForKind = (
  kind: DuplicantFacilityKind,
  config: DuplicantConfig | MinionServicesConfig,
): string | undefined => {
  const duplicantConfig = 'wasteMode' in config || 'showerMode' in config || 'services' in config
    ? config as DuplicantConfig
    : undefined;
  const services = duplicantConfig ? minionServicesFromDuplicant(duplicantConfig) : config as MinionServicesConfig;
  if (kind === 'waste') return duplicantWasteFacilityId(duplicantConfig?.wasteMode ?? 'none');
  if (kind === 'wash') return duplicantWashFacilityId(services.washMode ?? 'none');
  if (kind === 'shower') return duplicantShowerFacilityId(duplicantConfig?.showerMode ?? 'none');
  if (kind === 'waterCooler') return duplicantWaterCoolerFacilityId(services.waterCoolerMode ?? 'none');
  if (kind === 'drink') return duplicantDrinkFacilityId(services.drinkMode ?? 'none');
  if (kind === 'sauna') return duplicantSaunaFacilityId(services.saunaMode ?? 'none');
  if (kind === 'hotTub') return duplicantHotTubFacilityId(services.hotTubMode ?? 'none');
  if (kind === 'spaceRacerTurbo') return services.u60Recreation?.[kind] ? U60_RECREATION.spaceRacer.processId : undefined;
  return services.u60Recreation?.[kind] ? U60_RECREATION[kind].processId : undefined;
};

export function duplicantFacilityUseMaterialIdForKind(
  kind: DuplicantAdjustableFacilityKind,
  config: DuplicantConfig | MinionServicesConfig,
): string | undefined {
  return facilityUseMaterialId(duplicantFacilityIdForKind(kind, config), kind === 'spaceRacerTurbo');
}

export function spaceRacerTurboCompletedUses(services: MinionServicesConfig, model: MinionModel) {
  return services.u60Recreation?.spaceRacerTurbo
    ? duplicantFacilityUseSettingForKind('spaceRacerTurbo', services, model).usesPerCycle
    : 0;
}

/** 把人物面板上的共享设置投影为独立设施节点的默认运行条件；旧图缺字段时保持“无光、1人”。 */
export const duplicantFacilityRuntimeForKind = (
  kind: DuplicantFacilityKind,
  config: DuplicantConfig | MinionServicesConfig,
  model: MinionModel = 'standard',
): DuplicantFacilityRuntimeConfig => {
  const duplicantConfig = 'wasteMode' in config || 'showerMode' in config || 'services' in config
    ? config as DuplicantConfig
    : undefined;
  const services = duplicantConfig ? minionServicesFromDuplicant(duplicantConfig) : config as MinionServicesConfig;
  const use = kind === 'waste'
    ? { mode: 'calculated' as const, usesPerCycle: 1 }
    : duplicantFacilityUseSettingForKind(kind, config, model);
  return {
    serviceScaleVersion: 2,
    lit: kind === 'drink'
      ? services.drinkLit === true
      : kind === 'sauna'
        ? services.saunaLit === true
        : kind === 'hotTub'
          ? services.hotTubLit === true
          : false,
    occupancy: kind === 'hotTub' ? normalizeHotTubOccupancy(services.hotTubOccupancy) : 1,
    useMode: use.mode,
    usesPerCycle: use.usesPerCycle,
    minionModel: model,
    ...(kind === 'spaceRacerTurbo' ? { spaceRacerTurbo: true } : {}),
  };
};
export interface DuplicantFacilityDef {
  processId: string;
  kind: DuplicantFacilityKind;
  mode: DuplicantWasteMode | DuplicantWashMode | DuplicantShowerMode | DuplicantWaterCoolerMode | DuplicantDrinkMode | DuplicantSaunaMode | DuplicantHotTubMode | U60RecreationKind | 'spaceRacerTurbo';
  label: string;
  entityId: string;
  /** 单次使用的物质账本，以“每周期 1 次”的内部速率保存。 */
  inputs: ProcPort[];
  outputs: ProcPort[];
  note: string;
}
const DUPLICANT_FACILITY_DEFINITIONS: DuplicantFacilityDef[] = [
  {
    processId: 'b:Outhouse#0', kind: 'waste', mode: 'outhouse', label: '户外厕所', entityId: 'Outhouse',
    inputs: [{ materialId: 'Dirt', rate: kgCycle(13) }],
    outputs: [{ materialId: 'ToxicSand', rate: kgCycle(19.7) }],
    note: '每人每周期 1 次：泥土 13kg → 污染土 19.7kg',
  },
  {
    processId: 'b:FlushToilet#0', kind: 'waste', mode: 'flush', label: '抽水马桶', entityId: 'FlushToilet',
    inputs: [{ materialId: 'Water', rate: kgCycle(5) }],
    outputs: [{ materialId: 'DirtyWater', rate: kgCycle(11.7) }],
    note: '每人每周期 1 次：水 5kg → 污染水 11.7kg',
  },
  {
    processId: 'b:WallToilet#0', kind: 'waste', mode: 'wall', label: '墙排马桶', entityId: 'WallToilet',
    inputs: [{ materialId: 'Water', rate: kgCycle(2.5) }],
    outputs: [{ materialId: 'DirtyWater', rate: kgCycle(9.2) }],
    note: '每人每周期 1 次：水 2.5kg → 污染水 9.2kg',
  },
  {
    processId: 'b:WashBasin#0', kind: 'wash', mode: 'basin', label: '洗手盆', entityId: 'WashBasin',
    inputs: [{ materialId: 'Water', rate: kgCycle(5) }],
    outputs: [{ materialId: 'DirtyWater', rate: kgCycle(5) }],
    note: '每人次：水 5kg → 污染水 5kg',
  },
  {
    processId: 'b:WashSink#0', kind: 'wash', mode: 'sink', label: '洗手池', entityId: 'WashSink',
    inputs: [{ materialId: 'Water', rate: kgCycle(5) }],
    outputs: [{ materialId: 'DirtyWater', rate: kgCycle(5) }],
    note: '每人次：水 5kg → 污染水 5kg',
  },
  {
    processId: 'b:HandSanitizer#0', kind: 'wash', mode: 'sanitizer', label: '手部消毒站', entityId: 'HandSanitizer',
    inputs: [{ materialId: 'BleachStone', rate: kgCycle(0.07) }],
    outputs: [],
    note: '每人次：漂白石 70g',
  },
  {
    processId: 'b:Shower#0', kind: 'shower', mode: 'shower', label: '淋浴隔间', entityId: 'Shower',
    inputs: [{ materialId: 'Water', rate: kgCycle(15) }],
    outputs: [{ materialId: 'DirtyWater', rate: kgCycle(15) }],
    note: '每人次：水 15kg → 污染水 15kg（当前反编译：15秒 × 1kg/s）',
  },
  {
    processId: 'b:WaterCooler#0', kind: 'waterCooler', mode: 'water', label: '饮水机（水）', entityId: 'WaterCooler',
    inputs: [{ materialId: 'Water', rate: kgCycle(1) }],
    outputs: [],
    note: '主加成 1.1周期：每次水 1kg',
  },
  {
    processId: 'b:WaterCooler#1', kind: 'waterCooler', mode: 'milk', label: '饮水机（咸乳）', entityId: 'WaterCooler',
    inputs: [{ materialId: 'Milk', rate: kgCycle(1) }],
    outputs: [],
    note: '主加成 1.1周期：每次咸乳 1kg',
  },
  {
    processId: 'b:WaterCooler#2', kind: 'waterCooler', mode: 'ink', label: '饮水机（墨汁）', entityId: 'WaterCooler',
    inputs: [{ materialId: 'Ink', rate: kgCycle(1) }],
    outputs: [],
    note: '主加成 1.1周期：每次墨汁 1kg',
  },
  {
    processId: 'b:EspressoMachine#0', kind: 'drink', mode: 'espresso', label: '浓缩咖啡机', entityId: 'EspressoMachine',
    inputs: [{ materialId: 'Water', rate: kgCycle(1) }, { materialId: 'SpiceNut', rate: kgCycle(1) }],
    outputs: [],
    note: '主加成 0.75周期：每次水 1kg + 火椒粒 1kg',
  },
  {
    processId: 'b:SodaFountain#0', kind: 'drink', mode: 'soda', label: '汽水机', entityId: 'SodaFountain',
    inputs: [{ materialId: 'Water', rate: kgCycle(5) }, { materialId: 'CarbonDioxide', rate: kgCycle(1) }],
    outputs: [],
    note: '主加成 0.75周期：每次水 5kg + 二氧化碳 1kg',
  },
  {
    processId: 'b:Juicer#0', kind: 'drink', mode: 'juicer', label: '榨汁机', entityId: 'Juicer',
    inputs: [
      { materialId: 'Water', rate: kgCycle(1) },
      { materialId: 'Mushroom', rate: kgCycle(0.125) },
      { materialId: 'PrickleFruit', rate: kgCycle(0.375) },
      { materialId: 'BasicPlantFood', rate: kgCycle(5 / 6) },
    ],
    outputs: [],
    note: '主加成 0.75周期：每次水 1kg + 蘑菇 125g + 毛刺浆果 375g + 米虱 833g',
  },
  {
    processId: 'b:Sauna#0', kind: 'sauna', mode: 'sauna', label: '桑拿房', entityId: 'Sauna',
    inputs: [{ materialId: 'Steam', rate: kgCycle(25) }],
    outputs: [{ materialId: 'Water', rate: kgCycle(25) }],
    note: '主加成 3.95周期：每次蒸汽 25kg → 水 25kg',
  },
  {
    processId: 'b:HotTub#0', kind: 'hotTub', mode: 'hotTub', label: '热水浴缸', entityId: 'HotTub',
    inputs: [{ materialId: 'BleachStone', rate: kgCycle(7) }],
    outputs: [],
    note: '主加成 7.95周期：每次漂白石 7kg；热水 100kg 作为建筑存量',
  },
  ...U60_RECREATION_KINDS.map((kind) => {
    const spec = U60_RECREATION[kind];
    return {
      processId: spec.processId, kind, mode: kind, label: spec.zh, entityId: spec.entityId,
      inputs: kind === 'trampoline' ? [{ materialId: 'Rubber', rate: kgCycle(TRAMPOLINE_RUBBER_KG_PER_USE) }] : [],
      outputs: [], note: spec.zh,
    };
  }),
];
/**
 * 全部厕所、卫生与娱乐设施都把人物发出的“XX 使用”事件作为普通输入。
 * 内部计数通道沿用 KG_CYCLE_TO_GS，因此每个设施人次恰好消耗 1 次
 * 使用事件并执行一次物质账本。
 */
export const DUPLICANT_FACILITIES: DuplicantFacilityDef[] = DUPLICANT_FACILITY_DEFINITIONS.map((def) => {
  const useMaterialId = facilityUseMaterialId(def.processId);
  return useMaterialId
    ? {
        ...def,
        inputs: [
          ...def.inputs,
          { materialId: useMaterialId, rate: KG_CYCLE_TO_GS },
        ],
      }
    : def;
});
export const duplicantFacilityByProcessId = new Map(DUPLICANT_FACILITIES.map((f) => [f.processId, f]));
export const SPACE_RACER_TURBO_FACILITY: DuplicantFacilityDef = {
  ...duplicantFacilityByProcessId.get(U60_RECREATION.spaceRacer.processId)!,
  kind: 'spaceRacerTurbo',
  mode: 'spaceRacerTurbo',
  label: SPACE_RACER_TURBO.zh,
};

type DuplicantRecreationUseSpec = {
  baseUseSeconds: number;
  effectCycles: number;
  powerW: number;
  capacity: number;
};

const DUPLICANT_RECREATION_USE_SPECS: Readonly<Record<string, DuplicantRecreationUseSpec>> = {
  'b:EspressoMachine#0': { baseUseSeconds: 15, effectCycles: 0.75, powerW: 480, capacity: 1 },
  'b:SodaFountain#0': { baseUseSeconds: 15, effectCycles: 0.75, powerW: 480, capacity: 1 },
  'b:Juicer#0': { baseUseSeconds: 15, effectCycles: 0.75, powerW: 120, capacity: 1 },
  'b:Sauna#0': { baseUseSeconds: 30, effectCycles: 3.95, powerW: 60, capacity: 1 },
  'b:HotTub#0': { baseUseSeconds: 60, effectCycles: 7.95, powerW: 240, capacity: HOT_TUB_MAX_OCCUPANCY },
};

export type DuplicantFacilityUseStats = {
  processId: string;
  useMode: 'calculated' | 'manual';
  calculatedUsesPerCycle: number;
  usesPerCycle: number;
  lit: boolean;
  occupancy: number;
  capacity: number;
  workSpeed: number;
  baseUseSeconds: number;
  useSeconds: number;
  effectCycles: number;
  morale?: number;
  peakPowerW?: number;
  /** 一次服务分摊到该人物的设备运行秒数；多人浴缸按同时使用人数分摊。 */
  activeSecondsPerVisit: number;
  /** 每人次服务的周期平均耗电系数；设施节点规模再乘总人次/周期。 */
  averagePowerWPerVisit: number;
  /** 每位使用者、每周期分摊到的整栋建筑运行秒数。 */
  activeSecondsPerCyclePerUser: number;
  /** 每位使用者的周期平均耗电；由每人次系数乘该人物使用频率得到。 */
  averagePowerWPerUser: number;
  inputs: ProcPort[];
  outputs: ProcPort[];
};

/**
 * 娱乐设施默认位于娱乐室：Buff 持续时间向上对齐到人物休息日程的整数倍后补用；
 * 娱乐室外则按每次休息使用。两种默认均可改为手动人次。
 * 光照只缩短占用/通电时间；咖啡、汽水、榨汁与桑拿的每次固定材料不变。
 * 热水浴缸的漂白石是整栋建筑运行时连续消耗，因此既随实际时长变化，也由同时使用人数分摊。
 */
export function duplicantFacilityUseStats(
  processId: string,
  config: DuplicantFacilityRuntimeConfig = {},
): DuplicantFacilityUseStats | undefined {
  const u60 = u60RecreationByProcessId(processId);
  const turbo = processId === U60_RECREATION.spaceRacer.processId && config.spaceRacerTurbo === true;
  const spec = u60 ? { baseUseSeconds: u60.seconds, effectCycles: u60.effectCycles,
    powerW: turbo ? SPACE_RACER_TURBO.power : u60.power, capacity: 1 } : DUPLICANT_RECREATION_USE_SPECS[processId];
  const def = duplicantFacilityByProcessId.get(processId);
  if (!spec || !def) return undefined;
  const lit = config.lit === true && u60?.acceptsLight !== false;
  const minionModel = config.minionModel === 'bionic' ? 'bionic' : 'standard';
  const calculatedUsesPerCycle = duplicantFacilityCalculatedUsesPerCycle(def.kind, minionModel);
  const useMode = config.useMode === 'manual' ? 'manual' : 'calculated';
  const usesPerCycle = useMode === 'manual'
    ? normalizeDuplicantFacilityUsesPerCycle(config.usesPerCycle, calculatedUsesPerCycle)
    : calculatedUsesPerCycle;
  const workSpeed = lit ? DUPLICANT_FACILITY_LIGHT_SPEED_MULTIPLIER : 1;
  const useSeconds = spec.baseUseSeconds / workSpeed;
  const occupancy = processId === 'b:HotTub#0'
    ? normalizeHotTubOccupancy(config.occupancy)
    : 1;
  const inputs = def.inputs.map((port) => (
    processId === 'b:HotTub#0' && port.materialId === 'BleachStone'
      ? {
          materialId: 'BleachStone',
          rate: kgCycle(HOT_TUB_BLEACH_KG_PER_SECOND * useSeconds / occupancy),
        }
      : turbo ? { ...port, materialId: SPACE_RACER_TURBO.materialId } : { ...port }
  ));
  const activeSecondsPerVisit = useSeconds / occupancy;
  const averagePowerWPerVisit = spec.powerW * activeSecondsPerVisit / 600;
  const activeSecondsPerCyclePerUser = activeSecondsPerVisit * usesPerCycle;
  return {
    processId,
    useMode,
    calculatedUsesPerCycle,
    usesPerCycle,
    lit,
    occupancy,
    capacity: spec.capacity,
    workSpeed,
    baseUseSeconds: spec.baseUseSeconds,
    useSeconds,
    effectCycles: spec.effectCycles,
    ...(u60 ? { morale: turbo ? SPACE_RACER_TURBO.morale : u60.morale, peakPowerW: spec.powerW } : {}),
    activeSecondsPerVisit,
    averagePowerWPerVisit,
    activeSecondsPerCyclePerUser,
    averagePowerWPerUser: averagePowerWPerVisit * usesPerCycle,
    inputs,
    outputs: def.outputs.map((port) => ({ ...port })),
  };
}

export function duplicantFacilityUsesPerCycle(
  processId: string,
  config: DuplicantFacilityRuntimeConfig = {},
): number | undefined {
  const def = duplicantFacilityByProcessId.get(processId);
  if (!def) return undefined;
  const model = config.minionModel === 'bionic' ? 'bionic' : 'standard';
  const calculated = duplicantFacilityCalculatedUsesPerCycle(def.kind, model);
  if (def.kind === 'waste' || config.useMode !== 'manual') return calculated;
  return normalizeDuplicantFacilityUsesPerCycle(config.usesPerCycle, calculated);
}

/** 设施端口统一保存“每人次”账本；其中使用事件输入固定为每人次 1 次。 */
export function duplicantFacilityPorts(
  processId: string,
  config: DuplicantFacilityRuntimeConfig = {},
): { inputs: ProcPort[]; outputs: ProcPort[] } {
  const stats = duplicantFacilityUseStats(processId, config);
  if (stats) return { inputs: stats.inputs, outputs: stats.outputs };
  const def = duplicantFacilityByProcessId.get(processId);
  if (!def) return { inputs: [], outputs: [] };
  return {
    inputs: def.inputs.map((port) => ({ ...port })),
    outputs: def.outputs.map((port) => ({ ...port })),
  };
}

const bio = (duplicants[0] as any)?.biology;
if (bio) {
  const foodKcal = Math.round(Math.abs(bio.caloriesPerCycle) / 1000);
  const defaultFoodCalories = foodCaloriesPerKgOf(DEFAULT_DUPLICANT_FOOD_ID) ?? 6000;
  all.push({
    id: 'd:standard', kind: 'duplicant', name: '复制人（标准）', entityName: '复制人', entityId: 'MinionStandard', entityType: 'duplicant',
    inputs: [
      { materialId: 'Oxygen', rate: bio.oxygenPerSec_g },
      { materialId: DEFAULT_DUPLICANT_FOOD_ID, rate: (foodKcal / defaultFoodCalories) * KG_CYCLE_TO_GS },
    ],
    outputs: [
      { materialId: 'CarbonDioxide', rate: bio.co2PerSec_g },
    ],
    unitLabel: '人', continuous: true, foodKcalPerCycle: foodKcal,
    note: `O₂ ${bio.oxygenPerSec_g}g/s · 食物 ${foodKcal} kcal/周期`,
  });
}

export function duplicantPorts(
  proc: Process,
  cfg: DuplicantConfig = DEFAULT_DUPLICANT_CONFIG,
  calorieSetting = 'default',
  fixedPopulation?: number,
): { inputs: ProcPort[]; outputs: ProcPort[] } {
  const breathing = duplicantBreathingStats(cfg, fixedPopulation);
  const inputs = proc.inputs.map((port) => port.materialId === 'Oxygen'
    ? { ...port, materialId: breathing.materialId, rate: breathing.airGs }
    : port);
  const outputs = proc.outputs.map((port) => port.materialId === 'CarbonDioxide'
    ? { ...port, rate: breathing.co2Gs }
    : port);
  const traits = duplicantTraitStats(cfg, fixedPopulation);
  if (traits.naturalGasGs > 0) outputs.push({ materialId: 'Methane', rate: traits.naturalGasGs });
  const garnish = minionGarnishStats({
    config: cfg.garnish,
    model: 'standard',
    calorieMultiplier: duplicantGarnishCalorieMultiplier(calorieMult(calorieSetting), cfg, fixedPopulation),
  });
  if (garnish.definition && garnish.rateGs > 0) {
    inputs.push({
      materialId: garnish.definition.materialId,
      rate: garnish.rateGs,
      itemMaterial: { primaryElementId: garnish.definition.primaryElementId, source: 'prefab' },
    });
  }
  const suitWear = atmoSuitWearStats(cfg);
  if (suitWear.repairsPerCycle > 0) {
    inputs.push({
      materialId: ATMO_SUIT_REPAIR_ID,
      rate: suitWear.repairsPerCycle * KG_CYCLE_TO_GS,
    });
  }
  const dreaming = pajamaDreamJournalStats(cfg.pajamaDreaming);
  if (dreaming.rateGs > 0) {
    outputs.push({ materialId: DREAM_JOURNAL_ID, rate: dreaming.rateGs });
  }
  const services = minionServicesFromDuplicant(cfg);
  const wasteMode = cfg.wasteMode ?? 'none';
  const dirtyWaterKg = (wasteMode === 'pee' ? PEE_KG_PER_CYCLE : 0)
    + SPACE_RACER_TURBO.vomitKg * spaceRacerTurboCompletedUses(services, 'standard');
  if (dirtyWaterKg > 0) outputs.push({ materialId: SPACE_RACER_TURBO.vomitMaterial.standard, rate: kgCycle(dirtyWaterKg) });
  if (wasteMode !== 'pee') {
    const facilityId = duplicantWasteFacilityId(wasteMode);
    const useMaterialId = facilityUseMaterialId(facilityId);
    if (useMaterialId) {
      outputs.push({ materialId: useMaterialId, rate: KG_CYCLE_TO_GS });
    }
  }
  for (const kind of DUPLICANT_ADJUSTABLE_FACILITY_KINDS) {
    const useMaterialId = duplicantFacilityUseMaterialIdForKind(kind, cfg);
    if (!useMaterialId) continue;
    const use = duplicantFacilityUseSettingForKind(kind, cfg, 'standard');
    if (use.usesPerCycle > 0) {
      outputs.push({ materialId: useMaterialId, rate: use.usesPerCycle * KG_CYCLE_TO_GS });
    }
  }
  if (services.receiveBites === true) {
    inputs.push({ materialId: MOSQUITO_BITE_ID, rate: KG_CYCLE_TO_GS });
  }
  inputs.push(...minionMedicinePorts(services));
  return { inputs, outputs };
}

for (const f of DUPLICANT_FACILITIES) {
  const nameplatePowerConsumedW = u60RecreationByProcessId(f.processId)?.power ?? buildingNameplateConsumedW.get(f.entityId);
  const defaultPorts = duplicantFacilityPorts(f.processId, { minionModel: 'standard' });
  all.push({
    id: f.processId, kind: 'building', name: f.label, entityName: nameOf(f.entityId), entityId: f.entityId, entityType: 'building',
    inputs: defaultPorts.inputs, outputs: defaultPorts.outputs, unitLabel: '人次', scaleBasis: 'service-visits-per-cycle', continuous: true, note: f.note,
    ...(nameplatePowerConsumedW ? { nameplatePowerConsumedW } : {}),
  });
}

all.push({
  id: 'b:DecontaminationShower#0',
  kind: 'building',
  name: '除污淋浴隔间',
  entityName: nameOf('DecontaminationShower'),
  entityId: 'DecontaminationShower',
  entityType: 'building',
  inputs: [{ materialId: 'Water', rate: kgCycle(100) }],
  outputs: [{ materialId: 'DirtyWater', rate: kgCycle(100) }],
  unitLabel: '人次',
  scaleBasis: 'service-visits-per-cycle',
  continuous: true,
  note: '每人次：水 100kg → 污染水 100kg；污染水洒到地面',
});

// ⑥b 仿生人（Bionic Duplicant，仿生增强包 DLC）：耗氧 + 电池 + 润滑剂 → 粘渣油(+空复用电池)。
//   反编译校准(BionicMinionConfig)：O2 OXYGEN_USED_PER_SECOND=0.1kg/s(=100g/s,与标准复制人同)、不产 CO₂、不排污水；
//   满载 GetBaseWattage=200W → bionicJoulesPerCycle=120000J/周期；复用移动电源 POWER_CAPACITY=120000J → 1 块/周期；
//   润滑 BaseOilDelta=-1/30kg/s、OIL_CAPACITY=200kg、OIL_TANK_DURATION=6000s → 20kg/周期；
//   OilChangerConfig 只接 GameTags.LubricatingOil(原油/植物润滑油；石油没有此 tag)；
//   UseSolidLubricantChore 接 GameTags.SolidLubricant(齿轮膏/动物油脂齿轮膏)，每根 80kg 撑 4 周期 → 0.25 根/周期。
//   OnOilValueChanged：耗油→等量 LiquidGunk(GunkElement,1:1) → 20kg 粘渣油/周期。
export const BIONIC_O2_GS = 100;            // 0.1 kg/s
export const BIONIC_OIL_KG_CYCLE = 20;      // 润滑剂 / 粘渣油（1/30 kg/s × 600 s）
export const BIONIC_STICK_PER_CYCLE = 0.25; // 齿轮膏：80kg 提供 80kg 油 → 撑 4 周期
export const BIONIC_BATTERIES = [
  { id: 'reusable', label: '复用电源', mat: 'Electrobank', empty: 'EmptyElectrobank' as string | null },
  { id: 'metal', label: '金属电源', mat: 'DisposableElectrobank_RawMetal', empty: null as string | null },
  { id: 'uranium', label: '铀矿电源', mat: 'DisposableElectrobank_UraniumOre', empty: null as string | null },
] as const;
export const BIONIC_LUBRICANTS = [
  { id: 'CrudeOil', label: '原油', count: false },
  { id: 'PhytoOil', label: '植物油', count: false },
  { id: 'LubricationStick', label: '齿轮膏', count: true }, // 计件（根）
  { id: 'TallowLubricationStick', label: '动物油脂齿轮膏', count: true }, // 计件（根）
] as const;
// 仿生人「耗电」难度（ONI BionicPowerUse 自定义游戏设置 = 反编译 BionicBatteryMonitor.GetDifficultyModifier）：
//  功率 = (难度档 ΔW + 200)，耗电倍率 = (ΔW+200)/200 → 缩放电池消耗(及空电源产出)。润滑/粘渣油不受影响。
//  顺序按倍率升序(易→难)，默认=「默认」(×1)。英文档名 Analog/Energy Efficient/Default/Power Hungry/Energy Vampire。
export const BIONIC_POWER_SETTINGS: { id: string; label: string; mult: number }[] = [
  { id: 'analog', label: '模拟机', mult: 0.25 },   // VeryEasy ΔW −150 → ×0.25
  { id: 'efficient', label: '节能', mult: 0.5 },    // Easy ΔW −100 → ×0.5
  { id: 'default', label: '默认', mult: 1 },         // Default ΔW 0 → ×1
  { id: 'hungry', label: '费电', mult: 1.5 },        // Hard ΔW +100 → ×1.5
  { id: 'vampire', label: '电老虎', mult: 2 },       // VeryHard ΔW +200 → ×2
];
export const bionicPowerMult = (id?: string): number => BIONIC_POWER_SETTINGS.find((s) => s.id === id)?.mult ?? 1;
export const BIONIC_MICROCHIP_PRODUCTION_SECONDS = 150;
export const BIONIC_MICROCHIP_MAX_BEDTIME_SECONDS_PER_CYCLE = 600;
export const normalizeBionicMicrochipBedtimeSeconds = (seconds?: number): number => (
  Number.isFinite(seconds)
    ? Math.min(BIONIC_MICROCHIP_MAX_BEDTIME_SECONDS_PER_CYCLE, Math.max(0, seconds!))
    : 0
);
export const bionicMicrochipsPerCycle = (seconds?: number): number => (
  normalizeBionicMicrochipBedtimeSeconds(seconds) / BIONIC_MICROCHIP_PRODUCTION_SECONDS
);
export const bionicMicrochipRateGs = (seconds?: number): number => (
  physicalKgForCatalogAmount(POWER_STATION_TOOLS_MATERIAL_ID, bionicMicrochipsPerCycle(seconds))
  * KG_CYCLE_TO_GS
);
export const DEFAULT_BIONIC_CONFIG: BionicConfig = {
  garnish: DEFAULT_MINION_GARNISH_CONFIG,
  battery: 'reusable',
  lubricated: true,
  lubricant: 'CrudeOil',
  power: 'default',
  microchipBedtimeSeconds: 0,
};

/** 仿生人每人端口（g/s）。电池/空电池/齿轮膏走「个」(count, KG_CYCLE_TO_GS=1 个/周期)；液油/粘渣油走 kg。 */
export function bionicPorts(cfg: BionicConfig): { inputs: ProcPort[]; outputs: ProcPort[] } {
  const inputs: ProcPort[] = [{ materialId: 'Oxygen', rate: BIONIC_O2_GS }];
  const outputs: ProcPort[] = [];
  const pm = bionicPowerMult(cfg.power);                                // 耗电难度倍率
  const garnish = minionGarnishStats({
    config: cfg.garnish,
    model: 'bionic',
  });
  if (garnish.definition && garnish.rateGs > 0) {
    inputs.push({
      materialId: garnish.definition.materialId,
      rate: garnish.rateGs,
      itemMaterial: { primaryElementId: garnish.definition.primaryElementId, source: 'prefab' },
    });
  }
  const bat = BIONIC_BATTERIES.find((b) => b.id === cfg.battery) ?? BIONIC_BATTERIES[0];
  inputs.push({ materialId: bat.mat, rate: physicalKgForCatalogAmount(bat.mat, pm) * KG_CYCLE_TO_GS }); // 1 块电源/周期 × 耗电倍率
  if (bat.empty) outputs.push({ materialId: bat.empty, rate: physicalKgForCatalogAmount(bat.empty, pm) * KG_CYCLE_TO_GS }); // 复用→出等量空电源
  if (cfg.lubricated) {
    const lub = BIONIC_LUBRICANTS.find((l) => l.id === cfg.lubricant) ?? BIONIC_LUBRICANTS[0];
    const lubRate = lub.count
      ? physicalKgForCatalogAmount(lub.id, BIONIC_STICK_PER_CYCLE) * KG_CYCLE_TO_GS
      : BIONIC_OIL_KG_CYCLE * KG_CYCLE_TO_GS;
    inputs.push({ materialId: lub.id, rate: lubRate });
  }
  const microchipRateGs = bionicMicrochipRateGs(cfg.microchipBedtimeSeconds);
  if (microchipRateGs > 0) {
    // BionicMicrochipMonitor 只在实际 BionicBedTime 状态累计 dt/150；无物料输入，进度跨睡眠段保留。
    outputs.push({
      materialId: POWER_STATION_TOOLS_MATERIAL_ID,
      rate: microchipRateGs,
      itemMaterial: { primaryElementId: 'Creature', source: 'prefab' },
    });
  }
  const services = minionServicesFromBionic(cfg);
  const gunkKg = (cfg.lubricated ? BIONIC_OIL_KG_CYCLE : 0)
    + SPACE_RACER_TURBO.vomitKg * spaceRacerTurboCompletedUses(services, 'bionic');
  if (gunkKg > 0) outputs.push({ materialId: SPACE_RACER_TURBO.vomitMaterial.bionic, rate: kgCycle(gunkKg) });
  for (const kind of MINION_SHARED_FACILITY_KINDS) {
    const useMaterialId = duplicantFacilityUseMaterialIdForKind(kind, services);
    if (!useMaterialId) continue;
    const use = duplicantFacilityUseSettingForKind(kind, services, 'bionic');
    if (use.usesPerCycle > 0) {
      outputs.push({ materialId: useMaterialId, rate: use.usesPerCycle * KG_CYCLE_TO_GS });
    }
  }
  if (services.receiveBites === true) {
    inputs.push({ materialId: MOSQUITO_BITE_ID, rate: KG_CYCLE_TO_GS });
  }
  inputs.push(...minionMedicinePorts(services));
  return { inputs, outputs };
}
{
  const def = bionicPorts(DEFAULT_BIONIC_CONFIG); // 静态 I/O = 默认配置（初次落子/裸节点的端口由此生成）
  all.push({
    id: 'd:bionic', kind: 'duplicant', name: '仿生人', entityName: '仿生人', entityId: 'MinionBionic', entityType: 'duplicant',
    inputs: def.inputs, outputs: def.outputs,
    unitLabel: '人', continuous: true,
    note: 'O₂ 100g/s · 电源 1 块/周期 · 润滑油 20kg/周期 → 粘渣油 20kg/周期（无 CO₂/污水）',
  });
}

// 复制人「饥饿」难度（ONI CalorieBurn 自定义游戏设置）：缩放每人卡路里需求。倍率反编译 GetCalorieBurnMultiplier()。
//  顺序按倍率升序(易→难)，默认=「默认」(×1)。无胃者=不进食(×0)。
export const CALORIE_SETTINGS: { id: string; label: string; mult: number }[] = [
  { id: 'noStomach', label: '无胃者', mult: 0 },     // Disabled：不进食
  { id: 'diet', label: '节食', mult: 0.5 },          // Easy：×0.5
  { id: 'default', label: '默认', mult: 1 },          // Default：×1
  { id: 'ravenous', label: '饥肠辘辘', mult: 1.5 },   // Hard：×1.5
  { id: 'bottomless', label: '无底胃', mult: 2 },     // VeryHard：×2
];
export const calorieMult = (id?: string): number => CALORIE_SETTINGS.find((s) => s.id === id)?.mult ?? 1;

// ⑦ 蛋的定制去处（无电、无劳动、无台数；按蛋通量自由求解，出现在蛋的「去处」里）。
//    与建筑「打蛋桌」(已在 ①b，含发光虫→树脂特例)互补：
//    · 自然失活(轨道/装载器·10周期)：蛋 → 生蛋(×(1−壳比)) + 蛋壳(×壳比)，质量守恒、走通用拆分(发光虫不出树脂)。
//    · 孵化屠宰(简化：1蛋→1只→老死)：蛋 → 肉(掉落量/蛋质量) + 蛋壳(×壳比)。不建模喂食/繁殖。
for (const c of critters) {
  if (isBabyCritter(c)) continue;
  const eggId = c.eggId;
  const M = c.eggMassKg;
  if (!eggId || M == null) continue;
  const ratio = c.eggShellRatio ?? 0;
  const shell: ProcPort[] = ratio > 0 ? [{ materialId: 'EggShell', rate: ratio }] : [];
  // 自然失活：生蛋 + 蛋壳（质量守恒，输入归一化 rate=1）
  const deactOut: ProcPort[] = [];
  if (1 - ratio > 0) deactOut.push({ materialId: 'RawEgg', rate: 1 - ratio });
  deactOut.push(...shell);
  all.push({
    id: `deact:${eggId}`, kind: 'custom',
    name: `${nameOf(eggId)} · 自然失活`, entityName: nameOf(eggId), entityId: eggId, entityType: 'critter',
    inputs: [{ materialId: eggId, rate: 1 }], outputs: deactOut,
    unitLabel: '', continuous: true, note: '轨道/装载器·10周期·免电免劳动',
  });
  // 孵化屠宰：肉(每蛋掉落量/蛋质量) + 蛋壳
  const cullOut: ProcPort[] = [];
  for (const d of c.drops || []) if (d?.id && d.amount > 0) cullOut.push({ materialId: d.id, rate: d.amount / M });
  cullOut.push(...shell);
  if (cullOut.length) {
    all.push({
      id: `cull:${eggId}`, kind: 'custom',
      name: `${nameOf(eggId)} · 孵化屠宰`, entityName: nameOf(eggId), entityId: eggId, entityType: 'critter',
      inputs: [{ materialId: eggId, rate: 1 }], outputs: cullOut,
      unitLabel: '', continuous: true, note: '孵化→老死→肉（简化，不计喂食/繁殖）',
    });
  }
}

// 去重：源配方数据里部分过程（如远程导弹组装）存在重复 id，重复会导致 React key 冲突→列表残影。按 id 保留首项。
function providerIdForProcess(process: ProcessDraft): BuiltInCalculationProviderId {
  if (isRobotEnergyProcess(process.id)) return 'robot-energy';
  if (process.kind === 'rocket') return rocketProviderIdForEngine(process.entityId);
  if (process.id === SAP_TREE_PROCESS_ID) return 'sap-tree';
  if (process.kind === 'critter') return 'critter';
  if (process.kind === 'plant') return 'plant';
  if (process.kind === 'geyser') return 'geyser';
  if (process.kind === 'transition') return 'thermal-transition';
  if (process.kind === 'duplicant') return process.id === 'd:bionic' ? 'bionic' : 'duplicant';
  if (isTemperatureChangeProcessId(process.id)) return 'temperature-change';
  if (process.kind === 'custom' && (process.id.startsWith('deact:') || process.id.startsWith('cull:'))) {
    return 'egg-transform';
  }

  if (ELECTROBANK_EXPLOSION_PROCESS_SPECS.some((spec) => spec.processId === process.id)) return 'electrobank-explosion';
  if (ELECTROBANK_PROCESS_SPECS.some((spec) => spec.processId === process.id)) return 'electrobank';
  if (process.id === RADBOLT_GENERATOR_PROCESS_ID) return 'radbolt-generator';
  if (process.id === MANUAL_GENERATOR_PROCESS_ID) return 'manual-generator';
  if (process.id === ALGAE_HABITAT_PROCESS_ID) return 'algae-habitat';
  if (process.id === ICE_MACHINE_PROCESS_ID) return 'ice-machine';
  if (process.id === DATA_MINER_PROCESS_ID) return 'data-miner';
  if (fluidPumpSpecForProcessId(process.id)) return 'fluid-pump';
  if (process.id === RESEARCH_REACTOR_PROCESS_ID) return 'research-reactor';
  if (process.id === GEOTHERMAL_HEAT_PUMP_PROCESS_ID) return 'geothermal-heat-pump';
  if (process.id === 'b:SteamTurbine2#thermal') return 'steam-turbine';
  if (process.id === 'b:LiquidHeater#heat') return 'liquid-tepidizer';
  if (isThermalConditionerEntityId(process.entityId)) return 'heat-transfer';
  if (process.id === FARM_STATION_PROCESS_ID) return 'farm-station';
  if (process.entityId === POWER_CONTROL_STATION_ENTITY_ID) return 'power-control-station';
  if (DUPLICANT_FACILITY_BUILDING_IDS.has(process.entityId) || process.entityId === 'DecontaminationShower') {
    return 'duplicant-facility';
  }
  if (process.batchSeconds != null || process.id.startsWith('cr:') || isResearchFacilityEntityId(process.entityId)) {
    return 'manual-work';
  }
  if (STATIC_RECIPE_PROCESS_ID_SET.has(process.id)) return 'static-recipe';
  throw new Error(
    `Process ${process.id} (${process.entityId}) has no reviewed Calculation Provider binding. `
    + 'Assign a domain Provider or explicitly add the literal recipe to STATIC_RECIPE_PROCESS_IDS.',
  );
}

const _seenId = new Set<string>();
const registeredProcesses: Process[] = all
  .filter((process) => [...process.inputs, ...process.outputs]
    .every((port) => isPublicMaterialId(port.materialId)))
  .filter((process) => (_seenId.has(process.id) ? false : (_seenId.add(process.id), true)))
  .map((process) => {
    const iconSrc = process.iconSrc ?? u60IconPath(process.entityId);
    return Object.freeze({
      ...process,
      ...(iconSrc ? { iconSrc } : {}),
      calculation: Object.freeze({
        providerId: providerIdForProcess(process),
        variantId: process.id,
      }),
    });
  });
/** 面向画布与求解器的唯一过程目录。 */
// The old separately placed converter still resolves and solves saved canvases,
// but only the compound food recipes are offered for new placement.
export const processes = registeredProcesses.filter((p) =>
  p.entityId !== FOOD_DEHYDRATOR_ENTITY_ID || isStagedFoodDehydratorRecipe(p.id));
export const processById = new Map(registeredProcesses.map((p) => [p.id, p]));
/** Saved Dehydrators must keep their recipe family; new nodes select only integrated variants. */
export function processRecipeCanJoinProcess(base: Process, recipe: Process): boolean {
  return base.entityId === recipe.entityId && (base.entityId !== FOOD_DEHYDRATOR_ENTITY_ID
    || isStagedFoodDehydratorRecipe(base.id) === isStagedFoodDehydratorRecipe(recipe.id));
}
export const recipeOptionsForProcess = (base: Process): Process[] => (
  base.entityId === FOOD_DEHYDRATOR_ENTITY_ID ? registeredProcesses : processes
).filter((recipe) => processRecipeCanJoinProcess(base, recipe));

// 蛋转化(deact:自然失活→生蛋+蛋壳 / cull:孵化屠宰→肉+蛋壳):不作普通进程节点,而渲染为**隐形 hub 分叉驱动边**——
//  蛋 → 隐形 hub(过程,复用其求解) → 各产物;源边标转化名(灰),后段边标速率。见 store.addEggConversion / ProcessNode。
export const isEggConversion = (processId: string) => processId.startsWith('deact:') || processId.startsWith('cull:');
export const eggConversionsOf = (eggId: string) => processes.filter((p) => p.id === `deact:${eggId}` || p.id === `cull:${eggId}`);
export const forkShortOf = (proc: { name: string }) => proc.name.split(' · ')[1] ?? proc.name; // 「树鼠蛋 · 孵化屠宰」→「孵化屠宰」

// 食物质量流：每人每周期需 kcalPerCycle 卡路里，食物热量密度 foodCalories(kcal/kg) → g/s（每人）
export const foodRateGs = (kcalPerCycle: number, foodCalories: number): number =>
  foodCalories > 0 ? (kcalPerCycle / foodCalories) * KG_CYCLE_TO_GS : 0;

function configuredPlantPortsForMaterial(process: Process, materialId: string) {
  if (process.kind !== 'plant') return undefined;
  const prey = carnivorePlantPreyForMaterial(process.entityId, materialId)
    ?? defaultCarnivorePlantPrey(process.entityId);
  return prey
    ? plantCalculationRecord(process.entityId, { ...DEFAULT_PLANT_CONFIG, prey }).ports
    : undefined;
}

/**
 * 物质详情与过程选择器使用的养殖默认配置。
 * 小动物静态过程只保存“食物→喂食副产物”；肉、蛋、蛋壳等完整生命周期端口
 * 必须用与首次落子完全相同的默认配置动态计算。
 */
export function defaultCritterConfigForProcess(
  process: Pick<Process, 'kind' | 'entityId' | 'inputs'>,
): CritterConfig | undefined {
  if (process.kind !== 'critter') return undefined;
  const food = process.inputs[0]?.materialId;
  const base: CritterConfig = {
    ...DEFAULT_CRITTER_CONFIG,
    ...(supportsCritterEggChances(process.entityId) ? { eggChanceOverrides: {} } : {}),
    foodIds: food ? [food] : undefined,
  };
  return { ...base, happiness: computeHappiness(base, process.entityId) };
}

const defaultCritterPortsCache = new Map<string, CritterPorts>();

/** 返回养殖食谱在默认配置下的完整有效端口，并按过程 id 缓存。 */
export function defaultCritterPortsForProcess(process: Process): CritterPorts | undefined {
  if (process.kind !== 'critter') return undefined;
  const cached = defaultCritterPortsCache.get(process.id);
  if (cached) return cached;
  const config = defaultCritterConfigForProcess(process);
  if (!config) return undefined;
  const ports = critterPorts(process.entityId, config);
  defaultCritterPortsCache.set(process.id, ports);
  return ports;
}

// 来源：产出该物质的过程；去处：消耗该物质的过程（用去重后的 processes，避免重复 id）。
// 除静态目录端口外，也纳入“选定配置后才出现”的食肉植物与小动物生命周期端口。
export const processesProducing = (materialId: string): Process[] => processes.filter((process) => (
  process.canvasMode !== 'driver'
  && (process.outputs.some((output) => output.materialId === materialId)
    || configuredPlantPortsForMaterial(process, materialId)?.outputs.some((output) => output.materialId === materialId)
    || defaultCritterPortsForProcess(process)?.outputs.some((output) => output.materialId === materialId))
));
export const processesConsuming = (materialId: string): Process[] => processes.filter((process) => (
  process.canvasMode !== 'driver'
  // 复制人的具体食物由 Provider capability 按当前食物配置落子；
  // 不枚举目录中的默认汉堡端口，避免与「复制人食物」出现重复候选。
  && (process.id !== 'd:standard' || materialId !== DEFAULT_DUPLICANT_FOOD_ID)
  && (process.inputs.some((input) => input.materialId === materialId)
    || configuredPlantPortsForMaterial(process, materialId)?.inputs.some((input) => input.materialId === materialId)
    || defaultCritterPortsForProcess(process)?.inputs.some((input) => input.materialId === materialId))
));

// 驱动边变换：material→material 的「隐式驱动」(死亡/自然掉落/食物折算等)——不建过程节点，只连一条 data.driver 边（桥接里=隐藏的消耗→产出过程）。
// 在物质面板里：source 物质的【去处】列它(点一下连驱动边到 target)；ratio = 每单位 source 产多少 target。
export interface DriverTransform {
  id: string; source: string; target: string; ratio: number; name: string; short: string; note?: string;
  /** 需要在候选卡与落图连线上直接展示的简短风险提示。 */
  warningLabel?: string;
  /** 主产物边的玩家可读事件产量；存在时不从跨量纲 solver 系数猜“比例”。 */
  sub?: string;
  /** 多产物事件只显示共同动作名，隐藏逐边求解吞吐。 */
  nameOnly?: boolean;
  /** 边中间显示的图标(温度相变=温度计;省略则只显 short 文字)。 */
  icon?: string;
  /** 转化语义已经明确为质量守恒时，隐藏由物质展示单位推导出的跨单位比值。 */
  hideRatio?: boolean;
  /** 副产物(温度相变的次要产物):同源再连一条 target 边、与主边同 group 合成一个过程。 */
  secondary?: { target: string; ratio: number; sub?: string };
  /** 强制相变：100% 转化为主产物，无副产物（ratio=1）。仅有副产物的温度相变才有此变体。 */
  forced?: boolean;
}
export const DIGGING_YIELD_RATIO = 0.5;
/** 所有公开固态元素都可能以方格存在，因此都允许按方格挖掘为碎屑。 */
export const SOLID_MATERIAL_IDS = Object.freeze(
  materials
    .filter((material) => material.category === 'solid')
    .map((material) => material.id as string),
);

export const DRIVER_TRANSFORMS: DriverTransform[] = [
  {
    id: 'repair:AtmoSuit',
    source: 'BasicFabric',
    target: ATMO_SUIT_REPAIR_ID,
    ratio: 1,
    name: '芦苇纤维 · 修复气压服',
    short: '修复消耗',
    sub: '1 kg/次',
    nameOnly: true,
    note: '太空服锻造台每修复 1 件磨损的气压服消耗 1 kg 芦苇纤维；磨损服本体循环省略，以“修复气压服”次数节点表示长期修复需求。',
  },
  {
    id: 'repair:AtmoSuit:FeatherFabric',
    source: 'FeatherFabric',
    target: ATMO_SUIT_REPAIR_ID,
    ratio: 1,
    name: '羽毛纤维 · 修复气压服',
    short: '修复消耗',
    sub: '1 kg/次',
    nameOnly: true,
    note: '太空服锻造台每修复 1 件磨损的气压服消耗 1 kg 羽毛纤维；磨损服本体循环省略，以“修复气压服”次数节点表示长期修复需求。',
  },
  {
    id: 'autocook:RawEgg', source: 'RawEgg', target: 'CookedEgg', ratio: 1,
    name: '生蛋 · 自动煎蛋', short: '自动煎蛋', hideRatio: true,
    note: '生蛋温度达到 71°C 时会自动转化为等质量的煎蛋卷；该驱动只表示高温自动转化，不代表电动烤炉配方。',
  },
  {
    id: 'decay:RotPile', source: 'RotPile', target: 'ToxicSand', ratio: 1,
    name: '腐烂物 · 自然分解为污染土', short: '自然分解',
    nameOnly: true,
    hideRatio: true,
    note: '腐烂物经过约 1 周期后自然分解为等质量污染土；腐烂物本身不释放污染氧，污染土随后可能逸出污染氧。',
  },
  { id: 'death:Butterfly', source: 'Butterfly', target: 'ButterflyPlantSeed', ratio: 1, name: '拟蛾 · 死亡掉拟种', short: '死亡', note: '常驻拟蛾老死，每只掉 1 拟种（1:1 消纳产蛾流）' },
  { id: 'death:SeaFairy', source: 'SeaFairy', target: 'Nori', ratio: 2, name: '藻蝌蚪 · 死亡变海苔', short: '死亡', note: '藻蝌蚪寿命结束掉落 10kg 海苔；藻蝌蚪按 5kg/只计件，故质量流比例为 2:1' },
  {
    id: 'death:Glom', source: GLOM_LIVE.liveId, target: 'ContaminatedOxygen',
    ratio: GLOM_LIVE.dropKg / GLOM_LIVE.massKg,
    name: '疫病章鱼 · 死亡释放污染氧', short: '死亡',
    note: '一次性死亡掉落：每只疫病章鱼按真实 25kg 计件，死亡释放 3kg 污染氧；不计入稳态 6kg/周期喷气。',
  },
];
for (const spec of FULL_VOLATILIZATION_SPECS) {
  const form = volatilizationFormLabel(spec.form);
  const percent = Math.round(spec.massRatio * 10000) / 100;
  DRIVER_TRANSFORMS.push({
    id: spec.id,
    source: spec.sourceId,
    target: spec.targetId,
    ratio: spec.massRatio,
    name: `${nameOf(spec.sourceId)} · 充分挥发（${form}）`,
    short: '充分挥发',
    sub: `${percent}%${spec.warning ? ` · ${spec.warning.label}` : ''}`,
    nameOnly: true,
    warningLabel: spec.warning?.label,
    note: `${form}按充分挥发后的最终质量结算：每 1 kg ${nameOf(spec.sourceId)}得到 ${spec.massRatio} kg ${nameOf(spec.targetId)}；不模拟挥发速度、环境压力、温度门槛与存储状态。${spec.warning ? ` ${spec.warning.note}` : ''}`,
  });
}
for (const spec of ELECTROBANK_EXPLOSION_PROCESS_SPECS) {
  const heat = spec.outputs.find((output) => output.materialId === 'Heat');
  if (!heat) throw new Error(`${spec.processId} is missing its Heat output`);
  const secondary = spec.outputs.find((output) => output.materialId !== 'Heat');
  DRIVER_TRANSFORMS.push({
    id: spec.processId,
    source: spec.inputMaterialId,
    target: 'Heat',
    ratio: heat.rate / spec.inputRateGs,
    name: spec.name,
    short: '爆炸',
    sub: `${spec.heatKDTUPerEvent} kDTU/个`,
    nameOnly: true,
    note: spec.note,
    ...(secondary ? {
      secondary: {
        target: secondary.materialId,
        ratio: secondary.rate / spec.inputRateGs,
        sub: secondary.materialId === 'Fallout'
          ? `${ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT} kg/个`
          : '1 个/个',
      },
    } : {}),
  });
}
for (const p of [...BEETA_LIVE, BEETA_HIVE_LIVE]) {
  DRIVER_TRANSFORMS.push({
    id: `death:${p.entityId}`, source: p.liveId, target: p.dropId,
    ratio: p.dropKg / p.massKg,
    name: `${p.name} · 死亡掉落${nameOf(p.dropId)}`, short: '死亡',
    note: `一次性死亡掉落：每${p.entityId === 'BeeHive' ? '个' : '只'}${p.name}按真实 ${p.massKg}kg 计件，死亡掉落 ${p.dropKg}kg ${nameOf(p.dropId)}；不摊入稳态产出。`,
  });
}
// 固体方格 → 挖掘后的同种碎屑。无论方格来自世界生成、相变结块还是其他方式，
// 游戏挖掘都只掉落原方格质量的 50%；
// source/target 故意保持同一材料，由 store 为驱动边强制拆出两个独立同名节点。
for (const material of materials) {
  if (material.category !== 'solid') continue;
  DRIVER_TRANSFORMS.push({
    id: `dig:${material.id}`,
    source: material.id,
    target: material.id,
    ratio: DIGGING_YIELD_RATIO,
    name: `${material.name} · 挖掘`,
    short: '挖掘',
    nameOnly: true,
    sub: '保留 50%',
    note: '固体方格被复制人挖掘后，只掉落原始质量的 50%；其余质量在挖掘过程中损失。方格可以来自世界生成、相变结块或其他建造方式。',
  });
}
// 自然掉落驱动边（生长度模式专用）：每个有作物的植物 → 「{plantId} 生长度食物材料」自然掉落为作物，消纳未被小动物吃尽的余量。
//  此处 ratio 仅占位(常态无增速 R=600·numProduced/(dur+2400))；真实 R 依植物配置，由 store.addDriverEdge 建边时算 + setPlantConfig 刷新。
for (const p of visiblePlants) {
  if (!plantSupportsNaturalCropDrop(p.id)) continue;
  const cropId = p.produces?.cropId;
  const dur = p.produces?.cropDuration_s ?? 0;
  const num = p.produces?.numProduced ?? 0;
  if (!cropId || dur <= 0 || num <= 0) continue;
  DRIVER_TRANSFORMS.push({
    id: `drop:${p.id}`, source: p.id, target: cropId, ratio: naturalDropRatio(p.id, { wild: false }),
    name: `${p.name} · 自然掉落`, short: '自然掉落',
    note: '不收割：成熟后等待植物自身的 maxAge，再自动掉作物并重置；比例已含等待惩罚，消纳未被吃尽的生长度余量',
  });
}
// 食物的复制人去处由 duplicant Provider capability 直接公开：
// 点击「复制人食物」后落一个使用该真实食物的复制人，不再生成抽象 Food 代理节点或「供给食物」驱动边。
for (const f of foodInfos) {
  // spoilTime 只是腐败计时配置；Edible.CanRot=false 会禁用腐烂，即使仍有 spoilTime。
  if (f.canRot !== false && typeof f.spoilCycles === 'number' && f.spoilCycles > 0) {
    DRIVER_TRANSFORMS.push({
      id: `spoil:${f.id}`, source: f.id, target: 'RotPile', ratio: 1,
      name: `${f.name} · 腐烂为腐烂物`, short: '食物腐烂',
      nameOnly: true,
      hideRatio: true,
      note: `未保鲜时约 ${f.spoilCycles} 周期腐烂；原食物的质量与温度原样转移给腐烂物。`,
    });
  }
}
// 活体小动物链：所有蛋都可孵化为成年/幼体活体；活体可按掉落表屠宰为肉。
//  活体X 计件，massKg 为 1 只/条在流量中的计数质量。颚鱼活鱼 massKg=200kg/条 → 屠宰只返 1kg 鱼片。
for (const p of EGG_LIVE) {
  const eggMass = (critters.find((c: any) => c.id === p.species)?.eggMassKg) ?? p.massKg;
  DRIVER_TRANSFORMS.push({
    id: `hatch:${p.stage}:${p.eggId}`, source: p.eggId, target: p.liveId, ratio: p.massKg / eggMass,
    name: `${nameOf(p.eggId)} · ${p.stage === 'adult' ? '孵化成年' : '孵化幼体'}`, short: p.stage === 'adult' ? '孵化成年' : '孵化幼体',
    note: p.stage === 'adult' ? `蛋孵化并成长为成年活体${p.name}` : `蛋孵化为幼年活体${p.name}`,
  });
  if (p.dropId && p.dropKg > 0) {
    const secondaryDrop = ((critters.find((c: any) => c.id === p.entityId)?.drops ?? []) as any[])
      .find((drop: any) => drop?.id && drop.id !== p.dropId && Number(drop.amount) > 0);
    DRIVER_TRANSFORMS.push({
      id: `butcher:${p.liveId}`, source: p.liveId, target: p.dropId, ratio: p.dropKg / p.massKg,
      name: `活体${p.name} → ${nameOf(p.dropId)}`, short: '屠宰',
      note: secondaryDrop
        ? `屠宰掉落 ${p.dropKg} kg ${nameOf(p.dropId)} + ${secondaryDrop.amount} kg ${nameOf(secondaryDrop.id)}/只`
        : `屠宰掉落 ${p.dropKg} kg ${nameOf(p.dropId)}/只`,
      ...(secondaryDrop ? { secondary: { target: secondaryDrop.id, ratio: Number(secondaryDrop.amount) / p.massKg } } : {}),
    });
  }
}
// 海牛族活体过剩（陨石繁殖，无蛋 → 无孵化）：只给「屠宰→肉」去处（转移外送=外部需求边，不需进程）。
for (const p of MOO_LIVE) {
  DRIVER_TRANSFORMS.push({
    id: `butcher:${p.liveId}`, source: p.liveId, target: p.dropId, ratio: p.dropKg / p.massKg,
    name: `活体${p.name} → ${nameOf(p.dropId)}`, short: '屠宰', note: `屠宰取肉 ${p.dropKg} kg/只`,
  });
}
export const driverTransformOutputs = (transform: DriverTransform): readonly Readonly<{
  target: string;
  ratio: number;
  sub?: string;
}>[] => Object.freeze([
  Object.freeze({ target: transform.target, ratio: transform.ratio, ...(transform.sub ? { sub: transform.sub } : {}) }),
  ...(transform.secondary ? [Object.freeze({ ...transform.secondary })] : []),
]);

export const driverTransformsConsuming = (materialId: string): DriverTransform[] => DRIVER_TRANSFORMS.filter((d) => d.source === materialId);
export const driverTransformsProducing = (materialId: string): DriverTransform[] => DRIVER_TRANSFORMS.filter((d) => (
  driverTransformOutputs(d).some((output) => output.target === materialId)
));

// 按「实体」分组：一个霸王鹦(含它吃的各种食物配方) / 一个脱水机(含各干燥配方)，而不是一条一条配方
export type EntityGroup = {
  entityId: string;
  entityName: string;
  kind: ProcessKind;
  iconUrl: string;
  recipes: Process[];
};
export function groupByEntity(procs: Process[]): EntityGroup[] {
  const map = new Map<string, EntityGroup>();
  const order: string[] = [];
  for (const p of procs) {
    let g = map.get(p.entityId);
    if (!g) {
      g = { entityId: p.entityId, entityName: p.entityName, kind: p.kind, iconUrl: p.iconSrc ?? `/oni-icons/${p.entityId}.png`, recipes: [] };
      map.set(p.entityId, g);
      order.push(p.entityId);
    }
    g.recipes.push(p);
  }
  return order.map((id) => map.get(id)!);
}
// 同一实体不同配方的「区分物料」：动物用吃的食物(input)，其余用产物(output)
export const recipeKeyMaterial = (p: Process): string | undefined =>
  p.kind === 'critter' ? p.inputs[0]?.materialId : p.outputs[0]?.materialId ?? p.inputs[0]?.materialId;

/** 驱动节点的【已激活】配方 id 集合(裸节点 = 空)。processId 只定身份,不计入。 */
export const recipeIdsOf = (d: { recipeIds?: string[] }): string[] => d.recipeIds ?? [];

/** 多配方节点的排序语义：recipeOrder 优先，其余按激活顺序。 */
export function recipeOrderOf(d: { recipeIds?: string[]; recipeOrder?: string[] }): string[] {
  const ids = recipeIdsOf(d);
  if (ids.length <= 1) return ids;
  const active = new Set(ids);
  const explicit = (d.recipeOrder ?? []).filter((id) => active.has(id));
  if (explicit.length > 0) return [...explicit, ...ids.filter((id) => !explicit.includes(id))];
  return ids;
}

export function compactRecipeOrder(ids: string[]): string[] | undefined {
  const unique = Array.from(new Set(ids));
  return unique.length > 1 ? unique : undefined;
}

export function recipeOrderPriority(order: string[], recipeId: string): number | undefined {
  if (order.length <= 1) return undefined;
  const idx = order.indexOf(recipeId);
  return idx < 0 ? undefined : Math.max(1, 9 - idx);
}

const processMaterialIds = (p: Process): Set<string> => new Set([...p.inputs, ...p.outputs].map((port) => port.materialId));

function firstUniquePortMaterial(p: Process, siblings: Process[], side: 'inputs' | 'outputs'): string | undefined {
  return p[side].find((port) =>
    siblings.every((other) => other.id === p.id || !processMaterialIds(other).has(port.materialId)),
  )?.materialId;
}

/** 配方主变量:先找其它同组配方完全没有出现过的输出,再找完全没有出现过的输入,最后回退第一个端口/配方名。 */
export function recipeVariantMaterialId(p: Process, siblings: Process[]): string | undefined {
  return firstUniquePortMaterial(p, siblings, 'outputs')
    ?? firstUniquePortMaterial(p, siblings, 'inputs')
    ?? p.outputs[0]?.materialId
    ?? p.inputs[0]?.materialId;
}

export function recipeVariantLabel(p: Process, siblings: Process[]): string {
  const mat = recipeVariantMaterialId(p, siblings);
  return mat ? nameOf(mat) : p.name;
}

// 按种类分组（用于来源/去处选择器）
export function groupByKind(list: Process[]): { kind: ProcessKind; items: Process[] }[] {
  const order: ProcessKind[] = ['duplicant', 'building', 'critter', 'plant', 'geyser', 'transition', 'custom'];
  return order.map((kind) => ({ kind, items: list.filter((p) => p.kind === kind) })).filter((g) => g.items.length > 0);
}
