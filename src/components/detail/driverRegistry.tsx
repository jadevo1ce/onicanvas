import { flowEnabled as flowKernelEnabled } from 'rattle-flow-engine';
import { SPACE_RACER_KINDS, SPACE_RACER_TURBO, U60_RECREATION, U60_RECREATION_KINDS, u60RecreationByProcessId, TRAMPOLINE_RUBBER_STORAGE_KG } from '../../data/u60Recreation';
import { presentTemperatureText, temperatureDeltaFromC, temperatureSymbol, temperatureLabel } from '../../units/temperature';
import { getUnitPreferences } from '../../units/preferences';
import { TemperatureNumberInput } from '../../units/TemperatureNumberInput';
import { unitPresentation, presentQuantityText, presentationNumber } from '../../units/presentation';
import { useUnitPreferences } from '../../units/useUnitPreferences';
import { canStoreDecimal } from '../../utils/authoredDecimal';
import { DataMinerControl } from './DataMinerControl';
import { duplicantBreathingStats } from '../../data/duplicantBreathingModel';
import { RobotEnergyControl } from './RobotEnergyControl';
import { isRobotEnergyProcess, normalizeRobotEnergyConfig, robotEnergyStats } from '../../data/robotEnergyModel';
import { ROBOT_ENERGY_GRAPH_COVERAGE } from '../../annotations/robotEnergyAnnotations';
import { DATA_MINER_ID, DEFAULT_DATA_MINER_CONFIG, dataMinerPorts, normalizeDataMinerConfig } from '../../data/dataMinerModel';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { activeLocale, i18n } from '../../i18n';
import { officialGameName } from '../../i18n/game';
import { localizedProcessUnit } from '../../i18n/processUnit';
import type {
  DataMinerNodeConfig,
  AlgaeHabitatConfig,
  AtmoSuitDurabilitySetting,
  BionicConfig,
  CritterConfig,
  DuplicantAdjustableFacilityKind,
  DuplicantConfig,
  DuplicantFacilityRuntimeConfig,
  DuplicantDrinkMode,
  DuplicantHotTubMode,
  MinionMedicineId,
  MinionGarnishKind,
  MinionModel,
  MinionServicesConfig,
  MinionSharedFacilityKind,
  DuplicantSaunaMode,
  DuplicantShowerMode,
  DuplicantWasteMode,
  DuplicantWashMode,
  DuplicantWaterCoolerMode,
  FarmStationNodeConfig,
  GeothermalHeatPumpNodeConfig,
  GeyserConfig,
  GeneratorTuneConfig,
  HeatTransferNodeConfig,
  IceMachineNodeConfig,
  LiquidTepidizerNodeConfig,
  ManualGeneratorConfig,
  RobotEnergyConfig,
  PlantConfig,
  PowerControlStationNodeConfig,
  ProcessNodeData,
  RadboltGeneratorConfig,
  ResearchReactorNodeConfig,
  SapTreeConfig,
  SteamTurbineNodeConfig,
  TemperatureChangeNodeConfig,
  TransitionNodeConfig,
} from '../../types';
import {
  type Process, processById, processes,
  CALORIE_SETTINGS, calorieMult,
  BIONIC_BATTERIES, BIONIC_LUBRICANTS, BIONIC_POWER_SETTINGS, BIONIC_OIL_KG_CYCLE, BIONIC_STICK_PER_CYCLE,
  BIONIC_MICROCHIP_MAX_BEDTIME_SECONDS_PER_CYCLE, BIONIC_MICROCHIP_PRODUCTION_SECONDS,
  bionicMicrochipsPerCycle, bionicPowerMult, bionicPorts, DEFAULT_BIONIC_CONFIG, normalizeBionicMicrochipBedtimeSeconds,
  DUPLICANT_WASTE_OPTIONS, DUPLICANT_WASH_OPTIONS, DUPLICANT_SHOWER_OPTIONS, DUPLICANT_WATER_COOLER_OPTIONS, DUPLICANT_DRINK_OPTIONS,
  DUPLICANT_SAUNA_OPTIONS, DUPLICANT_HOT_TUB_OPTIONS, DEFAULT_DUPLICANT_CONFIG, DEFAULT_DUPLICANT_FOOD_ID, PEE_KG_PER_CYCLE, duplicantPorts,
  foodRateGs,
  DUPLICANT_RECREATION_EFFECT_CYCLES, duplicantFacilityByProcessId, duplicantFacilityUseStats,
  duplicantFacilityPorts, duplicantFacilityUseSettingForKind, normalizeDuplicantFacilityUsesPerCycle,
  normalizeHotTubOccupancy, HOT_TUB_MAX_OCCUPANCY,
} from '../../data/processes';
import { nameOf, iconUrl, critters, geysers, geyserPorts, foods, materials, geyserIterationFraction, geyserYearActiveFraction, deriveGeyserStats, geyserActiveAvgMaxGs, geyserActiveAvgMinGs, normalizeGeyserConfig } from '../../data/database';
import { growthPctLabel, flowLabel } from '../../units/flowPresentation';
import {
  ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE,
  ATMO_SUIT_DURABILITY_OPTIONS,
  atmoSuitWearStats,
  normalizeAtmoSuitWearPercent,
} from '../../data/atmoSuitWearModel';
import {
  DREAM_BLOCKS_PER_JOURNAL,
  DREAM_JOURNAL_ID,
  DREAM_SECONDS_PER_JOURNAL,
  DREAM_SECONDS_PER_SCHEDULE_BLOCK,
  MAX_SLEEP_BLOCKS_PER_CYCLE,
  normalizePajamaDreamingConfig,
  pajamaDreamJournalStats,
} from '../../data/duplicantDreamJournalModel';
import {
  critterPorts, critterFoods, critterFoodIds, DEFAULT_CRITTER_CONFIG,
  computeHappiness, morphTrigger, isMilkable, MILKABLE, critterPopulation, isSnail, isCrabWood, isRanchable, hasDiet, isMooRepro, isPuft, isPuftPrince,
  isBeeHive, BEE_HIVE_OUTPUT_OPTIONS, isGlom, isPlugSlug, plugSlugPowerProfile, hasEggStage,
  isChameleon, isPacuCleaner, normalizeCritterFeeding, normalizeCritterSpecialConfig,
} from '../../data/critterModel';
import { GROOMING_SECONDS_PER_EVENT, normalizeRancherHusbandry, ranchLaborStats } from '../../data/ranchLaborModel';
import {
  plantPorts, plantIrrigationEls, PLANT_MUTATIONS, POLLINATORS,
  DEFAULT_PLANT_CONFIG, MIMIKA_PLANT_ID, mimikaOutputOf, mutationById, plantHasShell, plantCarnivore,
  plantAllowsMutation, plantAllowsPollination, isForestTreePlant, clampForestTreeBranches, FOREST_TREE_MAX_BRANCHES,
  isVineMotherPlant, clampVineBranches, VINE_MAX_BRANCHES, VINE_SEED_DROP_MULTIPLIER,
  isSeaTreePlant, clampSeaTreeBranches, SEA_TREE_MAX_BRANCHES,
  isOxyCoralPlant, OXY_CORAL_MIN_LUX, normalizeOxyCoralLitFraction, isOxyfernPlant, isWheezewortPlant, normalizeWheezewortGasId, WHEEZEWORT_ENVIRONMENT_OPTIONS, WHEEZEWORT_VACUUM_ID, wheezewortCoolingKDTUPerS, isSpaceTreePlant, clampSpaceTreeBranches, clampSpaceTreeLux,
  SPACE_TREE_MAX_BRANCHES, SPACE_TREE_MIN_LUX, SPACE_TREE_OPTIMAL_LUX, plantPollinatorKeys, normalizePlantPollination,
  plantPollinationTargetCount, plantPollinationTargetUnit,
  farmStationTargetCount, farmStationToolsPerCycle, harvestSeedChance, plantAllowsFarmStationForConfig, plantSupportsNaturalCropDrop,
  NATURAL_HARVEST_SEED_CHANCE, plantHarvestModeAvailability, plantHarvestModeOf,
} from '../../data/plantModel';
import { DEFAULT_SAP_TREE_CONFIG, SAP_TREE_ID, sapTreeFoodIds, sapTreeFoodPort, sapTreePorts } from '../../data/sapTreeModel';
import {
  ALGAE_HABITAT_ID,
  DEFAULT_ALGAE_HABITAT_CONFIG,
  algaeHabitatPorts,
  normalizeAlgaeHabitatConfig,
} from '../../data/algaeHabitatModel';
import {
  DEFAULT_ICE_MACHINE_NODE_CONFIG,
  ICE_MACHINE_EXHAUST_HEAT_KDTU_S,
  ICE_MACHINE_HEAT_REMOVAL_KDTU_S,
  ICE_MACHINE_ID,
  ICE_MACHINE_MAX_INPUT_TEMPERATURE_C,
  ICE_MACHINE_MIN_INPUT_TEMPERATURE_C,
  ICE_MACHINE_POWER_W,
  ICE_MACHINE_SELF_HEAT_KDTU_S,
  ICE_MACHINE_TARGET_TEMPERATURE_C,
  ICE_MACHINE_WATER_STORAGE_KG,
  iceMachineNodePorts,
  normalizeIceMachineNodeConfig,
} from '../../data/iceMachineModel';
import {
  DEFAULT_RADBOLT_GENERATOR_CONFIG,
  RADBOLT_GENERATOR_ID,
  RADBOLT_MAX_HAZARD_RADS_PER_CYCLE,
  normalizeRadboltGeneratorConfig,
  radboltGeneratorPorts,
} from '../../data/radboltModel';
import {
  DEFAULT_MANUAL_GENERATOR_CONFIG,
  MANUAL_GENERATOR_ID,
  manualGeneratorStats,
  normalizeManualGeneratorConfig,
} from '../../data/manualGeneratorModel';
import {
  DEFAULT_RESEARCH_REACTOR_NODE_CONFIG,
  RESEARCH_REACTOR_COOLANT_BATCH_KG,
  RESEARCH_REACTOR_COOLANT_CAPACITY_KG,
  RESEARCH_REACTOR_COOLANT_PIPE_LIMIT_KG_S,
  RESEARCH_REACTOR_ID,
  RESEARCH_REACTOR_MAX_VENT_PRESSURE_KG,
  RESEARCH_REACTOR_MELTDOWN_TEMP_C,
  RESEARCH_REACTOR_WATER_MAX_TEMP_C,
  RESEARCH_REACTOR_WATER_MIN_TEMP_C,
  normalizeResearchReactorNodeConfig,
  researchReactorNodePorts,
} from '../../data/researchReactorModel';
import {
  DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG,
  GEOTHERMAL_BATCH_CAPACITY_KG,
  GEOTHERMAL_HEAT_PUMP_ID,
  GEOTHERMAL_LIQUID_INPUT_OPTIONS,
  geothermalHeatPumpNodeModel,
  geothermalInputTemperatureBounds,
  normalizeGeothermalHeatPumpNodeConfig,
} from '../../data/geothermalHeatPumpModel';
import { isLiveHarvestable, liveBySpecies, carnivorePreyByEntity, carnivorePreyFor } from '../../data/liveCritter';
import { formatPowerW, GEOTUNER_POWER_W } from '../../data/powerModel';
import { Seg, OneCardSettingRow, TwoCardSettingRow, CalculationDisclosure, MetricRows, Callout, DisabledSettings, DraftNumberInput, RangeField, SelectSettingRow } from './primitives';
import { SquareCardPicker } from './SquareCardPicker';
import { SquareCardGrid, SquareOptionCard } from './SquareOptionCard';
import { CritterFoodCardSection } from './critter/CritterFoodCardSection';
import { CritterMorphSettings } from './critter/CritterEggChanceSection';
import { supportsCritterEggChances } from '../../data/critterEggChances';
import { CritterHappinessCardSection } from './critter/CritterHappinessCardSection';
import { usesCritterCardPanel } from './critter/panelProfile';
import { findNodeDeep, useStore } from '../../store';
import type { GraphFieldBinding } from '../../annotations/types';
import { CRITTER_GRAPH_COVERAGE } from '../../annotations/critterAnnotations';
import { PLANT_GRAPH_COVERAGE } from '../../annotations/plantAnnotations';
import { BIONIC_GRAPH_COVERAGE, STANDARD_DUPLICANT_GRAPH_COVERAGE } from '../../annotations/duplicantAnnotations';
import { SAP_TREE_GRAPH_COVERAGE } from '../../annotations/sapTreeAnnotations';
import {
  GEYSER_GRAPH_COVERAGE,
  HEAT_TRANSFER_GRAPH_COVERAGE,
  LIQUID_TEPIDIZER_GRAPH_COVERAGE,
  ALGAE_HABITAT_GRAPH_COVERAGE,
  RADBOLT_GRAPH_COVERAGE,
  MANUAL_GENERATOR_GRAPH_COVERAGE,
  STEAM_TURBINE_GRAPH_COVERAGE,
} from '../../annotations/operationalAnnotations';
import {
  GENERATOR_TUNE_GRAPH_COVERAGE,
  POWER_CONTROL_STATION_GRAPH_COVERAGE,
} from '../../annotations/generatorTuneAnnotations';
import { FARM_STATION_GRAPH_COVERAGE } from '../../annotations/farmStationAnnotations';
import { GEOTHERMAL_GRAPH_COVERAGE } from '../../annotations/geothermalAnnotations';
import {
  COMMON_AQUATUNER_COOLANTS,
  THERMO_REGULATOR,
  THERMO_REGULATOR_GASES,
  DEFAULT_LIQUID_TEPIDIZER_NODE_CONFIG,
  DEFAULT_STEAM_TURBINE_NODE_CONFIG,
  DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG,
  defaultHeatTransferNodeConfig,
  heatTransferNodePorts,
  liquidTepidizerNodePorts,
  hasCompleteEffectiveTransitionTemperature,
  hasCompleteTemperatureChange,
  hasEffectiveTransitionPhaseC,
  hasTemperatureChangeFromC,
  hasTemperatureChangeToC,
  hasTransitionFromC,
  isTemperatureChangeProcessId,
  temperatureChangeProcessDirection,
  materialTemperatureRangeC,
  materialTemperatureRangeLabel,
  normalizeHeatTransferNodeConfig,
  normalizeLiquidTepidizerNodeConfig,
  normalizeSteamTurbineNodeConfig,
  normalizeTemperatureChangeNodeConfig,
  normalizeTransitionNodeConfig,
  thermalConditionerSpec,
  steamTurbineNodePorts,
  STEAM_TURBINE,
  temperatureChangeNodePorts,
  temperatureChangeDirectionMismatch,
  transitionForProcessId,
  transitionNodePorts,
  transitionThermalMaterialId,
} from '../../data/heatModel';
import { countedItemMassKg } from '../../data/itemUnitModel';
import {
  DEFAULT_POWER_CONTROL_STATION_CONFIG,
  POWER_CONTROL_STATION_ENTITY_ID,
  POWER_CONTROL_STATION_REFINED_METALS,
  POWER_STATION_TOOLS_MATERIAL_ID,
  generatorTuneStats,
  isPowerTinkerableGenerator,
  normalizeGeneratorTuneConfig,
  normalizePowerControlStationConfig,
  powerControlStationStats,
} from '../../data/generatorTuneModel';
import {
  DEFAULT_FARM_STATION_CONFIG,
  FARM_STATION_ENTITY_ID,
  farmStationPorts,
  farmStationStats,
  normalizeFarmStationConfig,
} from '../../data/farmStationModel';
import {
  MINION_MEDICINES,
  minionRecreationUseStats,
  minionMedicineUseSetting,
  minionServicesFromBionic,
  minionServicesFromDuplicant,
  mirrorMinionServicesIntoDuplicant,
  normalizeMinionServicesConfig,
} from '../../data/minionServicesModel';
import {
  MINION_GARNISH_DEFINITIONS,
  minionGarnishStats,
  normalizeMinionGarnishConfig,
  normalizeMinionGarnishUsesPerCycle,
} from '../../data/minionGarnishModel';
import { AddonModules, type AddonModuleDescriptor } from './AddonModules';
import { DUPLICANT_TRAITS, duplicantCaloriesPerCycle, duplicantGarnishCalorieMultiplier, duplicantTraitStats, fixedDuplicantPopulation, normalizeDuplicantTraitCounts } from '../../data/duplicantTraitsModel';
import { RocketPanel } from './RocketPanel';
import { defaultRocketConfig, normalizeRocketConfig, rocketPorts, type RocketConfig } from '../../data/rocketModel';
import {
  temperatureChangeSolvedTotals,
  temperatureChangeSummaryPhase,
  temperatureChangeSummaryState,
} from './temperatureChangeSummaryState';

const TEMPERATURE_DELTA_TEXT_KEYS = new Set(['dynamic.d035', 'dynamic.d036', 'dynamic.d088', 'dynamic.d089', 'dynamic.d090', 'dynamic.d105', 'dynamic.d110', 'jsx.j078']);
const driverText = (key: string, values?: Record<string, string | number>): string => {
  let text = i18n.t(key as never, { ns: 'drivers', ...values } as never) as unknown as string;
  if (TEMPERATURE_DELTA_TEXT_KEYS.has(key)) return presentTemperatureText(text, getUnitPreferences().temperature, true);
  if (key === 'jsx.j131') text = text.replace(/14\s*°C/g, `${temperatureDeltaFromC(14)}${temperatureSymbol()}`);
  return presentQuantityText(text);
};

const gameName = (id: string): string => officialGameName(id)
  ?? (activeLocale() === 'zh-CN' ? nameOf(id) : '');

const optionText = (group: string, id: string): string => driverText(`options.${group}.${id}`);

const pollinatorName = (key: string): string => gameName({
  sweetle: 'DivergentBeetle',
  grubgrub: 'DivergentWorm',
  mimika: 'Butterfly',
}[key] ?? key);

const facilityOptionName = (option: { id: string; label: string; facilityId?: string }): string => {
  if (!option.facilityId || option.facilityId.startsWith('b:WaterCooler#')) {
    return optionText('facility', option.id);
  }
  const proc = processById.get(option.facilityId);
  return proc ? gameName(proc.entityId) : option.label;
};

// ============================================================================
// 驱动节点声明式配置表 —— 把原先 4 个分立面板(ProcessDetail/CritterDetail/PlantDetail/
//  DuplicantDetail)收成「一张数据表 + 一个 DriverPanel」。统一心智:每个驱动节点的面板
//  都是「警告 → 数量 → 调参字段 → 产出预览 → 附加」。简单字段走声明式 seg;啃不动的
//  bespoke UI(小动物幸福度、植物变异增速种子)走 node 逃生舱。行为逐字保持不变。
// ============================================================================

export type DriverKind = 'robotEnergy' | 'building' | 'duplicantFacility' | 'duplicant' | 'bionic' | 'plant' | 'sapTree' | 'critter' | 'geyser' | 'rocket' | 'algaeHabitat' | 'iceMachine' | 'dataMiner' | 'radboltGenerator' | 'manualGenerator' | 'steamTurbine' | 'researchReactor' | 'geothermalHeatPump' | 'powerControlStation' | 'farmStation' | 'liquidTepidizer' | 'heatTransfer' | 'temperatureChange' | 'transition';

// 驱动节点 → 配置种类。building/transition/custom 走配方式(RecipeSection);间歇泉走专属信息面板(tag);
//  小动物/植物/复制人走配置式;复制人里 d:bionic 走仿生人。
export function driverKindOf(proc: Process): DriverKind {
  if (isRobotEnergyProcess(proc.id)) return 'robotEnergy';
  if (proc.kind === 'rocket') return 'rocket';
  if (proc.kind === 'critter') return 'critter';
  if (proc.entityId === SAP_TREE_ID) return 'sapTree';
  if (proc.kind === 'plant') return 'plant';
  if (proc.kind === 'geyser') return 'geyser';
  if (proc.kind === 'duplicant') return proc.id === 'd:bionic' ? 'bionic' : 'duplicant';
  if (duplicantFacilityByProcessId.has(proc.id)) return 'duplicantFacility';
  if (proc.entityId === ALGAE_HABITAT_ID) return 'algaeHabitat';
  if (proc.entityId === ICE_MACHINE_ID) return 'iceMachine';
  if (proc.entityId === DATA_MINER_ID) return 'dataMiner';
  if (proc.entityId === RADBOLT_GENERATOR_ID) return 'radboltGenerator';
  if (proc.entityId === MANUAL_GENERATOR_ID) return 'manualGenerator';
  if (proc.entityId === STEAM_TURBINE.id) return 'steamTurbine';
  if (proc.entityId === RESEARCH_REACTOR_ID) return 'researchReactor';
  if (proc.entityId === GEOTHERMAL_HEAT_PUMP_ID) return 'geothermalHeatPump';
  if (proc.entityId === POWER_CONTROL_STATION_ENTITY_ID) return 'powerControlStation';
  if (proc.entityId === FARM_STATION_ENTITY_ID) return 'farmStation';
  if (proc.entityId === 'LiquidHeater') return 'liquidTepidizer';
  if (proc.entityId === 'LiquidConditioner' || proc.entityId === THERMO_REGULATOR.id) return 'heatTransfer';
  if (isTemperatureChangeProcessId(proc.id)) return 'temperatureChange';
  if (proc.kind === 'transition') return 'transition';
  return 'building';
}

type ProcPort = { materialId: string; rate: number; maxAlternative?: boolean };
export type DriverPorts = { inputs: ProcPort[]; outputs: ProcPort[]; meta?: any };

// DriverPanel 调用的 store 动作子集(经 ctx.getState() 拿,动作引用稳定)。
export interface DriverActions {
  setRocketConfig: (id: string, config: Partial<RocketConfig>) => void;
  setCritterConfig: (id: string, c: CritterConfig) => void;
  setPlantConfig: (id: string, c: PlantConfig) => void;
  setBionicConfig: (id: string, c: BionicConfig) => void;
  setProcessFoods: (id: string, foodIds: string[]) => void;
  setDuplicantCalories: (id: string, s: string) => void;
  setDuplicantConfig: (id: string, c: DuplicantConfig) => void;
  setDuplicantFacilityConfig: (id: string, c: DuplicantFacilityRuntimeConfig) => void;
  setSteamTurbineConfig: (id: string, c: SteamTurbineNodeConfig) => void;
  setResearchReactorConfig: (id: string, c: ResearchReactorNodeConfig) => void;
  setGeothermalHeatPumpConfig: (id: string, c: GeothermalHeatPumpNodeConfig) => void;
  setLiquidTepidizerConfig: (id: string, c: LiquidTepidizerNodeConfig) => void;
  setHeatTransferConfig: (id: string, c: HeatTransferNodeConfig) => void;
  setTemperatureChangeConfig: (id: string, c: TemperatureChangeNodeConfig) => void;
  setTransitionConfig: (id: string, c: TransitionNodeConfig) => void;
  setGeyserConfig: (id: string, c: Partial<GeyserConfig>) => void;
  setAlgaeHabitatConfig: (id: string, c: AlgaeHabitatConfig) => void;
  setDataMinerConfig: (id: string, c: DataMinerNodeConfig) => void;
  setIceMachineConfig: (id: string, c: IceMachineNodeConfig) => void;
  setRadboltGeneratorConfig: (id: string, c: RadboltGeneratorConfig) => void;
  setManualGeneratorConfig: (id: string, c: ManualGeneratorConfig) => void;
  setRobotEnergyConfig: (id: string, c: RobotEnergyConfig) => void;
  setSapTreeConfig: (id: string, c: SapTreeConfig) => void;
  setGeneratorTuneConfig: (id: string, c: GeneratorTuneConfig) => void;
  setPowerControlStationConfig: (id: string, c: PowerControlStationNodeConfig) => void;
  setFarmStationConfig: (id: string, c: FarmStationNodeConfig) => void;
  switchCritterEntity: (id: string, morph: string) => void;
}

// 传给所有 spec 回调的上下文。cfg/count/ports 是响应式当前值;getState() 拿动作。
export interface DriverCtx<C> {
  nodeId: string;
  proc: Process;
  entityId: string;
  cfg: C;
  count: number;
  ports: DriverPorts;
  update: (patch: Partial<C>) => void; // merge → normalize → writeConfig
  getState: () => DriverActions;
}

// 字段声明:简单单选 = seg;复杂/组合/条件 = node 逃生舱(直接渲染);
//  group = 可折叠分区(把次要字段收进一个默认折叠的区域,保持主面板干净)。
export type FieldSpec<C> = (
  | {
      t: 'seg'; label: string; align?: 'center' | 'start'; width?: string; wrap?: boolean; layout?: 'standard' | 'two-card';
      show?: (ctx: DriverCtx<C>) => boolean;
      get: (c: C) => string | boolean;
      options: { v: any; label: string }[];
      set: (v: any) => Partial<C>;
    }
  | { t: 'node'; show?: (ctx: DriverCtx<C>) => boolean; render: (ctx: DriverCtx<C>) => ReactNode }
  | { t: 'group'; label: string; defaultOpen?: boolean; show?: (ctx: DriverCtx<C>) => boolean; fields: FieldSpec<C>[] }
) & { graph?: GraphFieldBinding | readonly GraphFieldBinding[] };

export interface DriverSpec<C> {
  unitWord?: string | ((ctx: DriverCtx<C>) => string); // 只/株/人(预览/数量单位);building 无(走 RecipeSection)
  countLabel?: string;          // 数量行标题(默认「数量」;复制人「人数」)
  countAlign?: 'center' | 'start';
  countOneCardWidth?: boolean | ((ctx: DriverCtx<C>) => boolean); // 数量值与三列方卡中的一张严格等宽
  maxCount?: number;            // 单节点可用规模上限（火箭构型最多一艘）
  hideCount?: boolean;          // 少数兼容型驱动不显示数量行(如旧温度变化节点,新入口已改为边)
  showRecipeOverview?: boolean | ((ctx: DriverCtx<C>) => boolean); // 指定驱动或实体在数量下展示当前输入输出总览
  bodyClass?: string;           // DetailPanel 滚动体内边距
  autoInit?: boolean;           // 首开无配置 → 写入 defaults(小动物/植物)
  hasRecipeSection?: boolean;   // 走 T1 配方式面板(building)
  defaults?: (proc: Process) => C;
  normalize?: (c: C, proc: Process) => C;       // 改后归一(小动物重算幸福度)
  readConfig: (data: ProcessNodeData) => C | undefined;  // 取原始已存配置(未设=undefined)
  writeConfig: (api: DriverActions, nodeId: string, c: C) => void;
  ports?: (proc: Process, c: C) => DriverPorts;
  warnings?: (ctx: DriverCtx<C>) => ReactNode;
  fields?: (ctx: DriverCtx<C>) => FieldSpec<C>[];
  footer?: (ctx: DriverCtx<C>) => ReactNode;
  extra?: (ctx: DriverCtx<C>) => ReactNode;     // 主字段后的附加状态信息
}

// ── 小动物:统一幸福度卡片区域 ────────────────────────────────────────
function CritterHappiness({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  return <CritterHappinessCardSection ctx={ctx} />;
}

// ── 小动物:站台劳动负荷。只按实际工作秒数算站台数，不引入畜舍容量/房间/路径假设。 ──
function CritterRanchLabor({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const husbandry = normalizeRancherHusbandry(ctx.cfg.rancherHusbandry);
  const cycleMode = ctx.cfg.happinessMode === 'cycle';
  const stats = ranchLaborStats(ctx.entityId, ctx.cfg, ctx.count);
  const splitShearing = !!ctx.ports.meta.shearRequiredFood && ctx.ports.meta.multiFood;
  const workloads = [
    { label: driverText('text.t001'), workload: stats.grooming },
    { label: driverText('text.t002'), workload: stats.milking },
    ...(splitShearing ? [] : [{ label: driverText('text.t003'), workload: stats.shearing }]),
  ].filter((item) => item.workload.workSecondsPerCycle > 0);
  const rounded = (value: number) => Math.round(value * 10) / 10;
  const groomingSecondsPerCritterCycle = rounded(GROOMING_SECONDS_PER_EVENT / Math.max(0.1, stats.groomedDurationCycles));
  const laborSummary = usesCritterCardPanel(ctx.entityId) && stats.grooming.workSecondsPerCycle > 0
    ? driverText('dynamic.d001', { value0: groomingSecondsPerCritterCycle, value1: rounded(stats.groomedDurationCycles) })
    : workloads.map((item) => driverText('dynamic.d002', { value0: item.label, value1: rounded(item.workload.workSecondsPerCycle) })).join(' · ');
  return (
    <section className="flex flex-col gap-1.5">
      <OneCardSettingRow label={driverText('text.t004')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={husbandry} min={0} step={1}
          className="w-full"
          onCommit={(raw) => ctx.update({ rancherHusbandry: normalizeRancherHusbandry(Number(raw)) })} />
      </OneCardSettingRow>
      {workloads.length > 0 && (
        <CalculationDisclosure summary={laborSummary} className="mt-1">
          <div className="flex flex-col gap-1">
            {workloads.map((item) => (
              <div key={item.label} className="flex items-baseline justify-between gap-3">
                <span>{item.label}</span>
                <span className="text-right tabular-nums text-ink">
                  {item.workload.stationCount == null
                    ? driverText('dynamic.d160', {
                        value0: rounded(item.workload.workSecondsPerCycle),
                        value1: rounded(item.workload.availableSecondsPerCycle),
                      })
                    : cycleMode && item.workload === stats.grooming
                      ? driverText('dynamic.d159', {
                          value0: rounded(item.workload.workSecondsPerCycle),
                          value1: rounded(item.workload.availableSecondsPerCycle),
                          value2: item.workload.stationCount,
                        })
                      : <>{rounded(item.workload.workSecondsPerCycle)} {driverText('jsx.j001')}{item.workload.stationCount} {driverText('jsx.j002')}</>}
                </span>
              </div>
            ))}
            {splitShearing && (
              <p>{driverText('jsx.j003')}{gameName(ctx.ports.meta.shearRequiredFood)}{driverText('jsx.j004')}</p>
            )}
            <p className="mt-1 border-t border-divider pt-1">
              {usesCritterCardPanel(ctx.entityId) ? driverText('text.t005') : driverText('text.t006')}
              {cycleMode ? driverText('jsx.j130') : driverText('jsx.j005')}</p>
          </div>
        </CalculationDisclosure>
      )}
    </section>
  );
}

// ── 小动物:种群分解。卡片数量为完整生命周期总数；补充蛋时显示蛋/幼崽/成年与孵化器。 ──────────
function CritterPopulation({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { proc, cfg, count: N } = ctx;
  const pop = critterPopulation(proc.entityId, cfg, N);
  if (!pop.mixed || N <= 0) return null;
  const r = (n: number) => Math.round(n * 10) / 10;
  const rows: [string, number, string][] = [
    ...(cfg.replenish === 'egg' ? [[driverText('text.t007'), pop.eggs, cfg.incubator ? driverText('dynamic.d003', { value0: pop.effectiveIncubationCycles }) : driverText('dynamic.d004', { value0: pop.effectiveIncubationCycles })] as [string, number, string]] : []),
    [driverText('text.t008'), pop.babies, driverText('text.t009')],
    [driverText('text.t010'), pop.adults, driverText('text.t011')],
  ];
  return (
    <CalculationDisclosure summary={driverText('dynamic.d005', { value0: r(pop.live), value1: r(pop.total) })} className="mt-1">
      <MetricRows rows={[
        ...rows.map(([label, value, note]) => ({ label: `${label} · ${note}`, value: r(value) })),
        { label: driverText('text.t012'), value: r(pop.live) },
        { label: driverText('text.t013'), value: r(pop.total) },
        ...(cfg.replenish === 'egg' && cfg.incubator ? [{ label: driverText('dynamic.d006', { value0: r(pop.incubators) }), value: driverText('dynamic.d007', { count: pop.incubatorBuildings }) }] : []),
      ]} />
      {cfg.replenish === 'egg' && (
        <p className="mt-2 text-warning">{driverText('jsx.j006')}</p>
      )}
    </CalculationDisclosure>
  );
}

// ── 飞鱼:繁殖模式显示(贵族邻近双稳态,反编译校准)。非贵族飞鱼显「有/无贵族 → 产什么」;贵族显催化剂角色。 ──
function CritterPuftRepro({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { cfg, proc } = ctx;
  if (isPuftPrince(proc.entityId)) {
    return (
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-bold text-ink">{driverText('jsx.j007')}</h3>
        <CalculationDisclosure summary={driverText('text.t014')}>
          {driverText('jsx.j008')}</CalculationDisclosure>
      </section>
    );
  }
  const near = !!cfg.princeNearby;
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t015')}>
        <Seg
          value={near}
          onChange={(princeNearby) => ctx.update({ princeNearby })}
          options={[{ v: false, label: driverText('text.t016') }, { v: true, label: driverText('text.t017') }]}
        />
      </TwoCardSettingRow>
      <CalculationDisclosure summary={near ? driverText('text.t018') : driverText('text.t019')}>
        <p>
          {near
            ? driverText('text.t020')
            : driverText('text.t021')}
        </p>
      </CalculationDisclosure>
    </section>
  );
}

// ── 小动物:喂食 + 基础配方(选食物=选基础配方,支持多选排序) ─────────────────
//  多选食物从上到下溢出:先吃满上一种,剩余规模再流向下一种。卡名=主食物质名。
function CritterFeed({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { cfg, proc } = ctx;
  const critterId = proc.entityId;
  const foodRecipes = processes.filter((p) => p.entityId === critterId && p.kind === 'critter');
  const foodOf = (p: Process) => p.inputs[0]?.materialId ?? '';
  const validFoods = new Set(foodRecipes.map(foodOf).filter(Boolean));
  const selected = critterFoodIds(cfg).filter((id) => validFoods.has(id));
  const cardSelected = cfg.foodIds === undefined ? [...validFoods].slice(0, 1) : selected;
  return (
    <>
      <TwoCardSettingRow label={driverText('text.t022')}>
        <Seg value={cfg.fed} onChange={(fed) => ctx.update({ fed: fed && cardSelected.length > 0 })}
          options={[{ v: true, label: driverText('text.t022') }, { v: false, label: driverText('text.t023') }]} />
      </TwoCardSettingRow>
      {foodRecipes.length > 0 && <CritterFoodCardSection ctx={ctx} foodRecipes={foodRecipes} />}
    </>
  );
}

// ── 小动物:处死年龄 ───────────────────────────────────────────────────────
function CritterCull({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { cfg, ports } = ctx;
  const m = ports.meta;
  const note = cfg.cullAtCycles == null
    ? driverText('text.t024')
    : m.culled
      ? driverText('dynamic.d008', { value0: cfg.cullAtCycles, value1: Math.round(m.naturalAdultLifeCycles) })
      : driverText('dynamic.d009', { value0: Math.round(m.naturalAdultLifeCycles) });
  return (
    <section className="flex flex-col gap-1">
      <OneCardSettingRow label={driverText('text.t025')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={cfg.cullAtCycles ?? ''} placeholder={driverText('text.t026')} min={0} step={0.5}
          onCommit={(raw) => {
            if (raw.trim() === '') {
              ctx.update({ cullAtCycles: undefined });
              return;
            }
            const value = Number(raw);
            if (Number.isFinite(value)) ctx.update({ cullAtCycles: Math.max(0, value) });
          }}
          className="w-full" />
      </OneCardSettingRow>
      <p className="text-[10px] leading-relaxed text-ink-soft">{note}</p>
    </section>
  );
}

// ── 小动物:只数取整(求解出的只数是否取整;自动按净蛋判定动态/固定种群)。原「台数」对小动物措辞怪,改「取整」+ 模式说明并入进阶区 ──
function CritterCountMode({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { cfg, ports, proc } = ctx;
  const m = ports.meta;
  const mode = cfg.fractional === true ? 'frac' : cfg.fractional === false ? 'int' : 'auto';
  const note = cfg.fractional === true ? driverText('text.t027')
    : cfg.fractional === false ? driverText('text.t028')
      : isMooRepro(proc.entityId) ? driverText('text.t029')
        : m.netEggsPerCycle < -1e-9 ? driverText('text.t030')
          : driverText('text.t031');
  return (
    <section className="flex flex-col gap-1">
      <TwoCardSettingRow label={driverText('text.t032')}>
        <Seg value={mode}
          onChange={(v) => ctx.update({ fractional: v === 'frac' ? true : v === 'int' ? false : undefined })}
          options={[{ v: 'auto', label: driverText('text.t033') }, { v: 'frac', label: driverText('text.t034') }, { v: 'int', label: driverText('text.t035') }]} />
      </TwoCardSettingRow>
      <p className="text-[10px] leading-relaxed text-ink-soft">{note}</p>
    </section>
  );
}

// ── 小动物:挤奶站(仅可挤物种:海牛→咸乳/生物柴油、鱿→墨汁、海马→卵浆) ────────
function CritterMilking({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { cfg, proc, ports } = ctx;
  const milk = MILKABLE[proc.entityId];
  if (!milk) return null;
  const m = ports.meta;
  const on = !!cfg.milked;
  const fertility = milk.mode === 'fertility';
  const needHappy = fertility && on && (!cfg.tame || cfg.happiness < 1); // 海马 requiresHappy
  const needsFood = on && !fertility && !cfg.fed;
  const summary = !on
    ? driverText('text.t036')
    : needHappy
      ? driverText('text.t037')
      : needsFood
        ? driverText('text.t038')
        : m.milkItem
          ? driverText('dynamic.d010', { value0: gameName(m.milkItem), value1: Math.round((m.milkPerCycleKg ?? 0) * 10) / 10 })
          : driverText('text.t039');
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t040')}>
        <Seg value={on} onChange={(v) => ctx.update({ milked: v })}
          options={[{ v: false, label: driverText('text.t041') }, { v: true, label: driverText('text.t002') }]} />
      </TwoCardSettingRow>
      <CalculationDisclosure summary={summary}>
        {!on && <p>{driverText('jsx.j009')}</p>}
        {on && fertility && (
          <>
            {needHappy && <p className="text-danger">{driverText('jsx.j010')}</p>}
            <p>{driverText('jsx.j011')}</p>
          </>
        )}
        {needsFood && <p className="text-danger">{driverText('jsx.j012')}</p>}
      </CalculationDisclosure>
    </section>
  );
}

// ── 小动物:海牛族陨石繁殖(无蛋)。太空视野开关 + 繁殖摘要。吃饱累积 Accu-moo-lation,满+太空→召唤陨石带来野生成体。 ──
function CritterMooRepro({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { cfg, proc, ports } = ctx;
  const m = ports.meta;
  const spaceOK = cfg.spaceAccess !== false;
  const f = m.mooBeckonFactor ?? 0;
  const live = liveBySpecies(proc.entityId);
  const summary = !cfg.fed
    ? driverText('text.t042')
    : !spaceOK
      ? driverText('text.t043')
      : driverText('dynamic.d011', { value0: f > 0 ? Math.round((16 / f) * 10) / 10 : '∞' });
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t015')}>
        <Seg value={spaceOK} onChange={(v) => ctx.update({ spaceAccess: v })}
          options={[{ v: true, label: driverText('text.t044') }, { v: false, label: driverText('text.t045') }]} />
      </TwoCardSettingRow>
      <CalculationDisclosure summary={summary}>
        <p>
          {!cfg.fed ? driverText('text.t046')
            : !spaceOK ? driverText('text.t047')
              : driverText('dynamic.d012', { value0: f > 0 ? Math.round((16 / f) * 10) / 10 : '∞', value1: m.eggsPerLife, value2: live ? gameName(live.entityId) : '' })}
          {cfg.considerMorphs ? driverText('text.t048') : ''}
        </p>
      </CalculationDisclosure>
    </section>
  );
}

const PLANT_NUMBER_INPUT_CLASS = 'w-full';

function PlantCountMode({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  const fractional = ctx.cfg.fractional === true;
  return (
    <section className="flex flex-col gap-1">
      <TwoCardSettingRow label={driverText('text.t032')}>
        <Seg value={fractional}
          onChange={(value) => ctx.update({ fractional: value })}
          options={[{ v: true, label: driverText('text.t034') }, { v: false, label: driverText('text.t035') }]} />
      </TwoCardSettingRow>
      <p className="text-[10px] leading-relaxed text-ink-soft">
        {fractional ? driverText('plantCount.fractionalNote') : driverText('plantCount.integerNote')}
      </p>
    </section>
  );
}

// 多液体植物保留可排序的灌溉入口；单一灌溉与无灌溉由数量下方的配方总览直接表达。
function PlantFeed({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  const { cfg, proc } = ctx;
  const plantId = proc.entityId;
  const m = ctx.ports.meta;
  const options: string[] = cfg.wild ? [] : (m.irrigationOptions ?? []);
  const multi = options.length > 1;
  if (!multi) return null;
  const selected = plantIrrigationEls(cfg, plantId).filter((id) => options.includes(id));
  const setLiquids = (ids: string[]) => {
    const next = [...new Set(ids.filter((id) => options.includes(id)))];
    if (next.length > 0) ctx.update({ irrigationEls: next });
  };
  const items = options.map((materialId) => {
    const ports = plantPorts(plantId, { ...cfg, irrigationEls: [materialId] });
    const input = ports.inputs.find((port) => port.materialId === materialId);
    return {
      id: materialId,
      title: gameName(materialId),
      iconSrc: iconUrl(materialId),
      detail: input ? flowLabel(materialId, input.rate) : undefined,
    };
  });
  return (
    <SquareCardPicker
      title={driverText('text.t049')}
      items={items}
      selectedIds={selected}
      mode="ordered-multi"
      minSelected={1}
      addLabel={driverText('text.t050')}
      searchPlaceholder={driverText('text.t051')}
      onChange={setLiquids}
    />
  );
}

function PlantPollinationControl({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  const plantId = ctx.proc.entityId;
  if (!plantAllowsPollination(plantId)) return null;
  const keys = plantPollinatorKeys(plantId);
  const selected = normalizePlantPollination(plantId, ctx.cfg.pollination);
  const meta = ctx.ports.meta;
  const pollinator = selected ? POLLINATORS[selected] : undefined;
  const targetCount = plantPollinationTargetCount(plantId, ctx.cfg);
  const targetUnit = plantPollinationTargetUnit(plantId);
  const noneLabel = meta.pollinationRequired ? driverText('text.t052') : driverText('text.t053');
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-bold text-ink">{driverText('jsx.j013')}</h3>
      <SquareCardGrid role="group" aria-label={driverText('text.t054')}>
        <SquareOptionCard
          icon={(
            <svg viewBox="0 0 48 48" className={`h-11 w-11 ${selected == null ? 'text-accent' : 'text-ink-soft/55'}`} fill="none" aria-hidden="true">
              <circle cx="24" cy="24" r="15" stroke="currentColor" strokeWidth="2.5" />
              <path d="m13 35 22-22" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          )}
          title={noneLabel}
          detail={meta.pollinationRequired ? driverText('text.t055') : driverText('text.t056')}
          selected={selected == null}
          onActivate={() => ctx.update({ pollination: null })}
          actionLabel={driverText('dynamic.d013', { value0: noneLabel })}
          titleClassName={selected == null ? 'text-accent' : ''}
          detailClassName={selected == null ? 'text-accent/75' : ''}
        />
        {keys.map((key) => {
          const option = POLLINATORS[key];
          const active = selected === key;
          return (
            <SquareOptionCard
              key={key}
              iconSrc={iconUrl(option.tendingMaterial)}
              iconAlt={pollinatorName(key)}
              title={pollinatorName(key)}
              detail={driverText('dynamic.d014', { value0: Math.round(option.boost * 100) })}
              selected={active}
              onActivate={() => ctx.update({ pollination: key })}
              actionLabel={driverText('dynamic.d015', { value0: pollinatorName(key), value1: Math.round(option.boost * 100) })}
              titleClassName={active ? 'text-accent' : ''}
              detailClassName={active ? 'text-accent/75' : ''}
            />
          );
        })}
      </SquareCardGrid>
      {meta.pollinationWarning && <Callout tone="warn">{meta.pollinationWarning}</Callout>}
      {pollinator && (
        <CalculationDisclosure summary={driverText('dynamic.d016', { value0: pollinatorName(pollinator.key), value1: Math.round(pollinator.boost * 100) })}>
          {targetUnit === driverText('text.t057')
            ? driverText('dynamic.d017', { value0: targetCount, value1: pollinatorName(pollinator.key) })
            : driverText('dynamic.d018', { value0: targetCount, value1: pollinatorName(pollinator.key) })}
          {driverText('jsx.j014')}</CalculationDisclosure>
      )}
    </section>
  );
}

function ForestTreeOptions({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (!isForestTreePlant(ctx.proc.entityId)) return null;
  const { cfg, ports } = ctx;
  const m = ports.meta;
  const branches = clampForestTreeBranches(cfg.forestTreeBranches);
  return (
    <section className="flex flex-col gap-2.5">
      <OneCardSettingRow label={driverText('text.t058')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={branches} min={1} max={FOREST_TREE_MAX_BRANCHES} step={1}
          onCommit={(raw) => ctx.update({ forestTreeBranches: clampForestTreeBranches(Number(raw)) })}
          className={PLANT_NUMBER_INPUT_CLASS} />
      </OneCardSettingRow>
      <CalculationDisclosure summary={driverText('dynamic.d019', { value0: branches, value1: FOREST_TREE_MAX_BRANCHES, value2: flowLabel('WoodLog', m.forestTreeWoodRate ?? 0, driverText('text.t059')) })}>
        {driverText('jsx.j015')}{m.growthSpeedMul !== 1 && driverText('dynamic.d020', { value0: Math.round(m.growthSpeedMul * 100) / 100, value1: Math.round((m.forestTreeBranchCycles ?? 0) * 100) / 100 })}
      </CalculationDisclosure>
      <PlantFarmStationControl ctx={ctx} />
      <PlantPollinationControl ctx={ctx} />
    </section>
  );
}

function VineMotherOptions({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (!isVineMotherPlant(ctx.proc.entityId)) return null;
  const branches = clampVineBranches(ctx.cfg.vineBranches);
  const mode = plantHarvestModeOf(ctx.proc.entityId, ctx.cfg);
  const m = ctx.ports.meta;
  return (
    <section className="flex flex-col gap-2.5">
      <OneCardSettingRow label={driverText('text.t060')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={branches} min={0} max={VINE_MAX_BRANCHES} step={1}
          onCommit={(raw) => ctx.update({ vineBranches: clampVineBranches(Number(raw)) })}
          className={PLANT_NUMBER_INPUT_CLASS} />
      </OneCardSettingRow>
      <CalculationDisclosure summary={driverText('dynamic.d021', { value0: branches, value1: VINE_MAX_BRANCHES, value2: flowLabel('VineFruit', m.vineFruitRate ?? 0, driverText('text.t059')) })}>
        {driverText('jsx.j016')}{mode === 'natural' && driverText('dynamic.d022', { value0: m.vineDropWaitCycles ?? 4 })}
      </CalculationDisclosure>
    </section>
  );
}

function PlantFarmStationControl({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (!plantAllowsFarmStationForConfig(ctx.proc.entityId, ctx.cfg)) return null;
  return <PlantFarmStationFields ctx={ctx} />;
}

function PlantFarmStationFields({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  const { cfg, proc } = ctx;
  const targets = farmStationTargetCount(proc.entityId, cfg);
  const itemsPerCycle = farmStationToolsPerCycle(cfg.farmStationFarmingLevel, targets);
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t061')}>
        <Seg value={!!cfg.farmStation} onChange={(farmStation) => ctx.update({ farmStation })}
          options={[{ v: false, label: driverText('text.t062') }, { v: true, label: driverText('text.t063') }]} />
      </TwoCardSettingRow>
      {cfg.farmStation && (
        <>
          <OneCardSettingRow label={driverText('text.t064')} labelClassName="text-xs font-bold text-ink">
            <DraftNumberInput value={cfg.farmStationFarmingLevel ?? 0} min={0} step={1}
              onCommit={(raw) => ctx.update({ farmStationFarmingLevel: Math.max(0, Number(raw)) })}
              className={PLANT_NUMBER_INPUT_CLASS} />
          </OneCardSettingRow>
          <CalculationDisclosure summary={driverText('dynamic.d023', { value0: Math.round(itemsPerCycle * 1000) / 1000 })}>
            {driverText('jsx.j017')}{targets > 1 && driverText('dynamic.d024', { value0: targets })}
          </CalculationDisclosure>
        </>
      )}
    </section>
  );
}

function PlantMutationFields({ ctx, spaceTree = false }: { ctx: DriverCtx<PlantConfig>; spaceTree?: boolean }) {
  const canMutate = plantAllowsMutation(ctx.proc.entityId);
  if (!canMutate) return null;
  const mut = mutationById(ctx.cfg.mutation);
  const spaceTreeWood = spaceTree && (ctx.cfg.spaceTreeMode ?? 'nectar') === 'wood';
  const showHarvestEffects = !spaceTree || spaceTreeWood;
  return (
    <section className="flex flex-col gap-1.5">
      <SelectSettingRow label={driverText('text.t065')} value={ctx.cfg.mutation ?? ''} onChange={(e) => ctx.update({ mutation: e.target.value || null })}>
          <option value="">{driverText('jsx.j018')}</option>
          {PLANT_MUTATIONS.map((mu) => <option key={mu.id} value={mu.id}>{optionText('mutation', mu.id)}</option>)}
      </SelectSettingRow>
      {mut && (
        <CalculationDisclosure summary={driverText('dynamic.d025', { value0: optionText('mutation', mut.id) })}>
          <div className="flex flex-wrap gap-x-3">
            {showHarvestEffects && mut.yieldMult !== 1 && <span>{driverText('jsx.j019')}{mut.yieldMult}</span>}
            {showHarvestEffects && mut.maturityMult !== 1 && <span>{driverText('jsx.j020')}{mut.maturityMult}{driverText('jsx.j021')}{Math.round((1 / mut.maturityMult) * 100) / 100}{driverText('options.punctuation.closeParen')}</span>}
            {mut.fertilizerMult !== 1 && <span>{driverText('jsx.j022')}{mut.fertilizerMult}</span>}
            {showHarvestEffects && mut.byproduct && <span>{driverText('jsx.j023')}{gameName(mut.byproduct.materialId)} +{mut.byproduct.amount}{driverText('jsx.j024')}</span>}
          </div>
          {spaceTree && !spaceTreeWood && (mut.yieldMult !== 1 || mut.maturityMult !== 1 || mut.byproduct) && (
            <div>{driverText('jsx.j025')}</div>
          )}
          {mut.note && <div>{optionText('mutationNote', mut.id)}</div>}
          <div className="text-danger">{driverText('jsx.j026')}</div>
        </CalculationDisclosure>
      )}
    </section>
  );
}

function SeaTreeOptions({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (!isSeaTreePlant(ctx.proc.entityId)) return null;
  const { cfg, ports } = ctx;
  const m = ports.meta;
  const branches = clampSeaTreeBranches(cfg.seaTreeBranches);
  const mode = plantHarvestModeOf(ctx.proc.entityId, cfg);
  return (
    <section className="flex flex-col gap-2.5">
      <OneCardSettingRow label={driverText('text.t066')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={branches} min={1} max={SEA_TREE_MAX_BRANCHES} step={1}
          onCommit={(raw) => ctx.update({ seaTreeBranches: clampSeaTreeBranches(Number(raw)) })}
          className={PLANT_NUMBER_INPUT_CLASS} />
      </OneCardSettingRow>
      <CalculationDisclosure summary={driverText('dynamic.d026', { value0: branches, value1: SEA_TREE_MAX_BRANCHES, value2: flowLabel('SeaFairy', (m.seaFairiesPerCycle ?? 0) * 5 * (1000 / 600), driverText('text.t059')) })}>
        {driverText('jsx.j027')}{mode === 'natural' && driverText('dynamic.d027', { value0: m.seaTreeReleaseWaitCycles ?? 4 })}
      </CalculationDisclosure>
    </section>
  );
}

function PlantHarvestModeControl({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (ctx.cfg.output === 'growth') return null;
  const availability = plantHarvestModeAvailability(ctx.proc.entityId, ctx.cfg);
  if (availability === 'unsupported') return null;
  const mode = plantHarvestModeOf(ctx.proc.entityId, ctx.cfg);
  const m = ctx.ports.meta;
  const growthCycles = Math.round((m.growthCycles ?? 0) * 1000) / 1000;
  const waitCycles = Math.round((m.harvestWaitCycles ?? 0) * 1000) / 1000;
  const totalCycles = Math.round((m.harvestCycleCycles ?? 0) * 1000) / 1000;
  const forced = availability === 'forced-natural';
  const naturalSeedText = isSeaTreePlant(ctx.proc.entityId)
    ? driverText('text.t067')
    : isVineMotherPlant(ctx.proc.entityId)
      ? driverText('dynamic.d028', { value0: Math.round(NATURAL_HARVEST_SEED_CHANCE * VINE_SEED_DROP_MULTIPLIER * 10000) / 100 })
      : driverText('text.t068');
  return (
    <section className="flex flex-col gap-1.5">
      <DisabledSettings disabled={forced} ariaLabel={forced ? driverText('text.t069') : undefined}>
        <TwoCardSettingRow label={driverText('text.t070')}>
          <Seg value={mode} onChange={(harvestMode) => ctx.update({ harvestMode })}
            options={[{ v: 'manual', label: driverText('text.t071') }, { v: 'natural', label: driverText('text.t072') }]} />
        </TwoCardSettingRow>
      </DisabledSettings>
      <CalculationDisclosure summary={mode === 'manual'
        ? driverText('dynamic.d029', { value0: growthCycles })
        : waitCycles > 0
          ? driverText('dynamic.d030', { value0: growthCycles, value1: waitCycles, value2: totalCycles })
          : driverText('dynamic.d031', { value0: totalCycles })}>
        {mode === 'manual' ? (
          <>
            <div>{driverText('jsx.j028')}</div>
            <div>{driverText('jsx.j029')}</div>
          </>
        ) : (
          <>
            <div>{forced ? driverText('text.t073') : driverText('text.t074')}</div>
            <div>{driverText('jsx.j030')}</div>
            <div>{naturalSeedText}</div>
            <div>{driverText('jsx.j031')}</div>
          </>
        )}
      </CalculationDisclosure>
    </section>
  );
}

function OxyCoralOptions({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (!isOxyCoralPlant(ctx.proc.entityId)) return null;
  const lit = ctx.cfg.oxyCoralLit !== false;
  const litPercent = Math.round(normalizeOxyCoralLitFraction(ctx.cfg.oxyCoralLitFraction) * 10000) / 100;
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t075')}>
        <Seg value={lit} onChange={(v) => ctx.update({ oxyCoralLit: v })}
          options={[{ v: true, label: driverText('text.t076') }, { v: false, label: driverText('text.t077') }]} />
      </TwoCardSettingRow>
      {lit && (
        <OneCardSettingRow label={driverText('text.t462')} labelClassName="text-xs font-bold text-ink">
          <div className="flex items-center gap-1.5">
            <DraftNumberInput min={0} max={100} step={1} value={litPercent}
              onCommit={(raw) => {
                if (raw.trim() === '') return;
                const value = Number(raw);
                if (Number.isFinite(value)) ctx.update({ oxyCoralLitFraction: normalizeOxyCoralLitFraction(value / 100) });
              }}
              className="min-w-0 flex-1" />
            <span className="text-[12px] text-ink-soft">%</span>
          </div>
        </OneCardSettingRow>
      )}
      <CalculationDisclosure summary={lit ? driverText('dynamic.d161', { value0: OXY_CORAL_MIN_LUX, value1: litPercent }) : driverText('dynamic.d033', { value0: OXY_CORAL_MIN_LUX })}>
        {driverText('jsx.j032')}</CalculationDisclosure>
    </section>
  );
}

function WheezewortOptions({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (!isWheezewortPlant(ctx.proc.entityId)) return null;
  const gasId = normalizeWheezewortGasId(ctx.cfg.wheezewortGasId);
  const m = ctx.ports.meta;
  const vacuum = gasId === WHEEZEWORT_VACUUM_ID;
  const wild = !!ctx.cfg.wild;
  const heatEnabled = ctx.cfg.heatMode !== 'ignore';
  const materialById = new Map(materials.map((material) => [material.id, material]));
  const items = WHEEZEWORT_ENVIRONMENT_OPTIONS.map((id) => {
    const cooling = wheezewortCoolingKDTUPerS(id, wild);
    const material = materialById.get(id);
    return {
      id,
      title: gameName(id),
      iconSrc: id === WHEEZEWORT_VACUUM_ID ? iconUrl('ui/none') : iconUrl(id),
      detail: id === WHEEZEWORT_VACUUM_ID
        ? driverText('text.t078')
        : driverText('dynamic.d034', { value0: flowLabel('Heat', cooling) }),
      searchText: material?.nameEn,
    };
  });
  return (
    <section className="flex flex-col gap-2.5">
      <SquareCardPicker
        title={driverText('text.t079')}
        items={items}
        selectedIds={[gasId]}
        mode="single"
        minSelected={1}
        addLabel={driverText('text.t080')}
        addIcon="replace"
        searchPlaceholder={driverText('text.t081')}
        countNoun={driverText('text.t082')}
        onChange={(ids) => {
          const selectedGasId = ids[0];
          if (selectedGasId) ctx.update({ wheezewortGasId: selectedGasId });
        }}
      />
      <CalculationDisclosure summary={vacuum
        ? driverText('text.t083')
        : !heatEnabled
          ? driverText('dynamic.d035', { value0: m.wheezewortCoolingDeltaC ?? 5 })
          : driverText('dynamic.d036', { value0: m.wheezewortCoolingDeltaC ?? 5, value1: flowLabel('Heat', m.wheezewortCoolingKDTUPerS ?? 0) })}>
        {vacuum
          ? driverText('text.t084')
          : driverText('dynamic.d037', { value0: Math.round(((m.wheezewortGasFlowGs ?? 0) / 1000) * 100) / 100, value1: gameName(gasId) })}
      </CalculationDisclosure>
    </section>
  );
}

function SpaceTreeOptions({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  if (!isSpaceTreePlant(ctx.proc.entityId)) return null;
  const { cfg, ports } = ctx;
  const m = ports.meta;
  const branches = clampSpaceTreeBranches(cfg.spaceTreeBranches);
  const lux = clampSpaceTreeLux(cfg.spaceTreeLux);
  const mode = cfg.spaceTreeMode ?? 'nectar';
  return (
    <section className="flex flex-col gap-2.5">
      <OneCardSettingRow label={driverText('text.t066')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={branches} min={1} max={SPACE_TREE_MAX_BRANCHES} step={1}
          onCommit={(raw) => ctx.update({ spaceTreeBranches: clampSpaceTreeBranches(Number(raw)) })}
          className={PLANT_NUMBER_INPUT_CLASS} />
      </OneCardSettingRow>
      <OneCardSettingRow label={driverText('text.t085')} labelClassName="text-xs font-bold text-ink">
        <div className="relative">
          <DraftNumberInput value={lux} min={0} step={100}
            onCommit={(raw) => ctx.update({ spaceTreeLux: clampSpaceTreeLux(Number(raw)) })}
            className={`${PLANT_NUMBER_INPUT_CLASS} pr-10`} />
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[10px] text-ink-soft">lux</span>
        </div>
      </OneCardSettingRow>
      <TwoCardSettingRow label={driverText('text.t086')}>
          <Seg value={mode} onChange={(v) => ctx.update({ spaceTreeMode: v })}
            options={[{ v: 'nectar', label: driverText('text.t087') }, { v: 'seal', label: driverText('text.t088') }, { v: 'wood', label: driverText('text.t089') }]} />
      </TwoCardSettingRow>
      <CalculationDisclosure summary={mode === 'wood'
        ? driverText('dynamic.d038', { value0: branches, value1: flowLabel('WoodLog', m.spaceTreeWoodRate ?? 0, driverText('text.t059')) })
        : mode === 'seal'
          ? driverText('dynamic.d039', { value0: Math.round((m.spaceTreeSealsSupported ?? 0) * 100) / 100 })
          : flowLabel('SugarWater', m.spaceTreeNectarRate ?? 0, driverText('text.t059'))}>
        {m.spaceTreeRequiresDarkness
          ? (mode === 'wood' ? driverText('text.t090') : driverText('text.t091'))
          : mode === 'wood'
            ? driverText('dynamic.d040', { value0: m.spaceTreeMinLux ?? SPACE_TREE_MIN_LUX })
            : driverText('dynamic.d041', { value0: m.spaceTreeMinLux ?? SPACE_TREE_MIN_LUX, value1: SPACE_TREE_OPTIMAL_LUX })}
        {mode === 'seal' && driverText('dynamic.d042', { value0: flowLabel('SpaceTreeNectarFeed', m.spaceTreeNectarRate ?? 0, driverText('text.t059')) })}
      </CalculationDisclosure>
      <PlantMutationFields ctx={ctx} spaceTree />
      <PlantFarmStationControl ctx={ctx} />
    </section>
  );
}

function MimikaLifecycleOptions({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  const mode = mimikaOutputOf(ctx.cfg);
  return (
    <section className="flex flex-col gap-2.5">
      <TwoCardSettingRow label={driverText('text.t092')}>
          <Seg
            value={mode}
            options={[
              { v: 'live', label: driverText('text.t093') },
              { v: 'seed', label: driverText('text.t094') },
            ]}
            onChange={(mimikaOutput) => ctx.update({
              mimikaOutput,
              output: 'crop',
              considerSeeds: false,
            })}
          />
      </TwoCardSettingRow>
      <TwoCardSettingRow label={driverText('text.t095')}>
          <Seg
            value={ctx.cfg.provideTending !== false}
            options={[{ v: true, label: driverText('text.t096') }, { v: false, label: driverText('text.t097') }]}
            onChange={(provideTending) => ctx.update({ provideTending })}
          />
      </TwoCardSettingRow>
      <CalculationDisclosure summary={mode === 'seed' ? driverText('text.t098') : driverText('text.t099')}>
        {driverText('jsx.j033')}</CalculationDisclosure>
    </section>
  );
}

// ── 植物:输出生长度说明 + 变异 + 增速 + 授粉提示 + 种子/外壳(收割模式) ──────
function PlantRest({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  const { cfg, proc, ports } = ctx;
  const plantId = proc.entityId;
  if (isForestTreePlant(plantId) || isOxyCoralPlant(plantId) || isOxyfernPlant(plantId) || isWheezewortPlant(plantId) || isSpaceTreePlant(plantId)) return null;
  const m = ports.meta;
  const canMutate = plantAllowsMutation(plantId);
  const canFarmStation = plantAllowsFarmStationForConfig(plantId, cfg);
  const hasShell = plantHasShell(plantId);
  const update = ctx.update;
  const harvestMode = plantHarvestModeOf(plantId, cfg);
  const growthSummary = driverText('dynamic.d043', { value0: growthPctLabel(plantId, m.growthOutput ?? 0, driverText('text.t059')), value1: plantSupportsNaturalCropDrop(plantId) && (m.dropRatio ?? 0) > 0 && m.cropId
      ? driverText('dynamic.d044', { value0: gameName(m.cropId) })
      : driverText('text.t100') });
  const harvestSummary = driverText('dynamic.d045', { value0: Math.round((m.harvestPerCycle ?? 0) * 1000) / 1000, value1: m.growthSpeedMul !== 1 ? driverText('dynamic.d046', { value0: Math.round(m.growthSpeedMul * 100) / 100 }) : '' });
  return (
    <section className="flex flex-col gap-2.5">
      <CalculationDisclosure summary={cfg.output === 'growth' ? growthSummary : harvestSummary}>
        {cfg.output === 'growth' ? (
          <>
          <div className="font-semibold text-ink">
            {driverText('jsx.j034')}{gameName(proc.entityId)}{driverText('options.punctuation.closeQuote')}{growthPctLabel(plantId, m.growthOutput ?? 0, driverText('text.t059'))}
          </div>
          <div>{driverText('jsx.j035')}</div>
          {plantSupportsNaturalCropDrop(plantId) && (m.dropRatio ?? 0) > 0 && m.cropId ? (
            <div>{driverText('jsx.j036')}{gameName(m.cropId)}{driverText('jsx.j037')}{Math.round((m.dropRatio ?? 0) * 1000) / 1000} kg{driverText('options.punctuation.period')}</div>
          ) : plantSupportsNaturalCropDrop(plantId) ? (
            <div>{driverText('jsx.j038')}</div>
          ) : (
            <div>{driverText('jsx.j039')}</div>
          )}
          </>
        ) : (
          <>
            <div>{driverText('jsx.j040')}</div>
            {m.growthSpeedMul !== 1 && <div>{driverText('jsx.j041')}{Math.round(m.growthSpeedMul * 100) / 100}{driverText('options.punctuation.period')}</div>}
          </>
        )}
      </CalculationDisclosure>

      <PlantMutationFields ctx={ctx} />
      {canFarmStation && <PlantFarmStationControl ctx={ctx} />}
      <PlantPollinationControl ctx={ctx} />

      {cfg.output !== 'growth' && plantId !== MIMIKA_PLANT_ID && (<>
        <TwoCardSettingRow label={driverText('text.t101')}>
            <Seg value={!!cfg.considerSeeds} onChange={(v) => update({ considerSeeds: v })}
              options={[{ v: false, label: driverText('text.t102') }, { v: true, label: driverText('text.t103') }]} />
        </TwoCardSettingRow>
        {cfg.considerSeeds && (
          <>
            {harvestMode === 'manual' && (
              <OneCardSettingRow label={driverText('text.t104')} labelClassName="text-xs font-bold text-ink">
                <DraftNumberInput value={cfg.farmingLevel ?? 0} min={0} step={1}
                  onCommit={(raw) => update({ farmingLevel: Math.max(0, Number(raw)) })}
                  className={PLANT_NUMBER_INPUT_CLASS} />
              </OneCardSettingRow>
            )}
            <CalculationDisclosure summary={harvestMode === 'natural'
              ? isSeaTreePlant(plantId)
                ? driverText('text.t105')
                : driverText('dynamic.d047', { value0: Math.round(NATURAL_HARVEST_SEED_CHANCE * 100) })
              : driverText('dynamic.d048', { value0: Math.round(harvestSeedChance(cfg.farmingLevel) * 100) })}>
              {harvestMode === 'natural'
                ? driverText('text.t106')
                : driverText('text.t107')}
            {isVineMotherPlant(plantId) && cfg.considerSeeds && (
                <div>{driverText('jsx.j042')}{Math.round((harvestMode === 'natural' ? NATURAL_HARVEST_SEED_CHANCE : harvestSeedChance(cfg.farmingLevel)) * VINE_SEED_DROP_MULTIPLIER * 10000) / 100}{driverText('jsx.j043')}</div>
            )}
            {isSeaTreePlant(plantId) && harvestMode === 'natural' && (
                <div>{driverText('jsx.j044')}</div>
            )}
              {canMutate && cfg.mutation && <div className="text-danger">{driverText('jsx.j045')}</div>}
            </CalculationDisclosure>
          </>
        )}

        {hasShell && harvestMode === 'manual' && (
          <section className="flex flex-col gap-1.5">
            <TwoCardSettingRow label={driverText('text.t108')}>
              <Seg value={!!cfg.considerShell} onChange={(v) => update({ considerShell: v })}
                options={[{ v: false, label: driverText('text.t102') }, { v: true, label: driverText('text.t109') }]} />
            </TwoCardSettingRow>
            {cfg.considerShell && (
              <CalculationDisclosure summary={driverText('text.t110')}>
                {driverText('jsx.j046')}</CalculationDisclosure>
            )}
          </section>
        )}
      </>)}
    </section>
  );
}

// ── 食肉植物:猎物=配方卡选择(对标喂食选择器)。每种可吃活体一张卡(活体→植物→琥珀/植物肉)。单选。 ──
function CarnivorePrey({ ctx }: { ctx: DriverCtx<PlantConfig> }) {
  const carnivore = plantCarnivore(ctx.proc.entityId);
  const cfg = ctx.cfg as PlantConfig;
  if (!carnivore) return null;
  const prey = carnivorePreyFor(carnivore);
  const sel = cfg.prey;
  const selected = carnivorePreyByEntity(carnivore, sel);
  const selectedEntity = selected?.entityId;
  const items = prey.map((p) => {
    const ports = plantPorts(ctx.proc.entityId, { ...cfg, prey: p.entityId });
    const liveInput = ports.inputs.find((port) => port.materialId.startsWith('Live'));
    return {
      id: p.entityId,
      title: driverText('dynamic.d049', { value0: gameName(p.entityId) }),
      iconSrc: iconUrl(p.entityId),
      detail: liveInput ? flowLabel(liveInput.materialId, liveInput.rate) : undefined,
      searchText: `${gameName(p.entityId)} ${p.entityId}`,
    };
  });
  return (
    <SquareCardPicker
      title={driverText('text.t111')}
      items={items}
      selectedIds={selectedEntity ? [selectedEntity] : []}
      mode="single"
      addLabel={driverText('text.t112')}
      searchPlaceholder={driverText('text.t113')}
      onChange={(ids) => ctx.update({ prey: ids[0] })}
    />
  );
}

const SAP_TREE_FOODS = (foods as { id: string; name: string; nameEn?: string; calories: number }[])
  .filter((f) => f.calories > 0)
  .sort((a, b) => b.calories - a.calories || a.name.localeCompare(b.name));

function SapTreeFoodSelect({ ctx }: { ctx: DriverCtx<SapTreeConfig> }) {
  const validFoods = new Set(SAP_TREE_FOODS.map((f) => f.id));
  const selected = sapTreeFoodIds(ctx.cfg).filter((id) => validFoods.has(id));
  const setFoods = (list: string[]) => {
    const uniq = [...new Set(list.filter((id) => validFoods.has(id)))];
    const next = uniq.length ? uniq : selected;
    ctx.update({ foodIds: next });
  };
  const items = SAP_TREE_FOODS.flatMap((food) => {
    const port = sapTreeFoodPort(food.id);
    return port ? {
      id: food.id,
      title: gameName(food.id),
      iconSrc: iconUrl(food.id),
      detail: driverText('dynamic.d050', { value0: round3(port.foodKgPerCycle), value1: round3(port.resinKgPerCycle) }),
      searchText: `${gameName(food.id)} ${food.id}`,
    } : [];
  });
  return (
    <SquareCardPicker
      title={driverText('text.t125')}
      items={items}
      selectedIds={selected}
      mode="ordered-multi"
      minSelected={1}
      addLabel={driverText('text.t126')}
      searchPlaceholder={driverText('text.t127')}
      countNoun={driverText('text.t082')}
      onChange={setFoods}
    />
  );
}

function SapTreeSummary({ ctx }: { ctx: DriverCtx<SapTreeConfig> }) {
  const ports = sapTreePorts(ctx.cfg);
  const rows = ports.meta.foodPorts;
  const best = rows.reduce((m, p) => Math.max(m, p.resinKgPerCycle), 0);
  return (
    <section className="mt-1">
      <CalculationDisclosure summary={driverText('dynamic.d051', { value0: Math.round(best * 10) / 10 })}>
        <MetricRows rows={rows.map((p) => ({
          label: `${p.foodName} · ${p.calories} kcal/kg`,
          value: `${flowLabel(p.foodId, p.foodRate, driverText('text.t128'))} → ${flowLabel('Resin', p.resinRate, driverText('text.t128'))}`,
        }))} />
        <p className="mt-2 leading-relaxed">{driverText('jsx.j047')}</p>
      </CalculationDisclosure>
    </section>
  );
}

function BeeHiveMode({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const cfg = ctx.cfg as CritterConfig;
  const mode = cfg.beeHiveMode ?? 'uranium';
  const output = cfg.beeHiveOutput ?? 'baby';
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t129')}>
        <Seg value={mode} onChange={(v) => ctx.update({ beeHiveMode: v })}
          options={[{ v: 'uranium', label: driverText('text.t130') }, { v: 'live', label: driverText('text.t131') }]} />
      </TwoCardSettingRow>
      {mode === 'live' && (
        <TwoCardSettingRow label={driverText('text.t092')}>
          <Seg value={output} onChange={(v) => ctx.update({ beeHiveOutput: v })}
            options={BEE_HIVE_OUTPUT_OPTIONS.map((o) => ({ v: o.id, label: gameName(o.entityId) }))} />
        </TwoCardSettingRow>
      )}
      <CalculationDisclosure summary={mode === 'live' ? driverText('text.t132') : driverText('text.t133')}>
        {mode === 'live'
          ? driverText('text.t134')
          : driverText('text.t135')}
      </CalculationDisclosure>
    </section>
  );
}

function GlomMode({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const m = ctx.ports.meta;
  return (
    <CalculationDisclosure summary={driverText('dynamic.d052', { value0: m.glomPollutedOxygenKgPerCycle ?? 6 })}>
      {driverText('jsx.j048')}{(m.glomDeathPollutedOxygenKg ?? 3)} {driverText('jsx.j049')}</CalculationDisclosure>
  );
}

function ChameleonChlorineMode({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const enabled = ctx.cfg.chameleonChlorineEnabled !== false;
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t136')}>
        <Seg value={enabled} onChange={(chameleonChlorineEnabled) => ctx.update({ chameleonChlorineEnabled })}
          options={[{ v: true, label: driverText('text.t137') }, { v: false, label: driverText('text.t138') }]} />
      </TwoCardSettingRow>
      <CalculationDisclosure summary={enabled ? driverText('text.t139') : driverText('text.t140')}>
        {enabled
          ? driverText('text.t141')
          : driverText('text.t142')}
      </CalculationDisclosure>
    </section>
  );
}

function PacuCleanerPurificationMode({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const enabled = ctx.cfg.pacuCleanerPurificationEnabled === true;
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t143')}>
        <Seg value={enabled} onChange={(pacuCleanerPurificationEnabled) => ctx.update({ pacuCleanerPurificationEnabled })}
          options={[{ v: false, label: driverText('text.t056') }, { v: true, label: driverText('text.t144') }]} />
      </TwoCardSettingRow>
      <CalculationDisclosure summary={enabled ? driverText('text.t145') : driverText('text.t146')}>
        {enabled
          ? driverText('text.t147')
          : driverText('text.t148')}
      </CalculationDisclosure>
    </section>
  );
}

function AlgaeHabitatSummary({ ctx }: { ctx: DriverCtx<AlgaeHabitatConfig> }) {
  const cfg = normalizeAlgaeHabitatConfig(ctx.cfg);
  const ports = algaeHabitatPorts(cfg);
  const oxygen = ports.outputs.find((port) => port.materialId === 'Oxygen');
  const pollutedWater = ports.outputs.find((port) => port.materialId === 'DirtyWater');
  return (
    <CalculationDisclosure summary={driverText('dynamic.d053', { value0: oxygen ? flowLabel(oxygen.materialId, oxygen.rate) : '0', value1: pollutedWater ? flowLabel(pollutedWater.materialId, pollutedWater.rate) : '0' })}>
      <MetricRows rows={[
        ...ports.inputs.map((port) => ({ label: driverText('dynamic.d054', { value0: gameName(port.materialId) }), value: flowLabel(port.materialId, port.rate) })),
        ...ports.outputs.map((port) => ({ label: driverText('dynamic.d055', { value0: gameName(port.materialId) }), value: flowLabel(port.materialId, port.rate) })),
      ]} />
      <p className="mt-2">{driverText('jsx.j050')}{cfg.lit ? driverText('text.t149') : driverText('text.t150')}</p>
    </CalculationDisclosure>
  );
}

function IceMachineInputTemperature({ ctx }: { ctx: DriverCtx<IceMachineNodeConfig> }) {
  const cfg = normalizeIceMachineNodeConfig(ctx.cfg);
  const commit = (raw: string) => {
    const value = Number(raw);
    if (Number.isFinite(value)) ctx.update({ inputTemperatureC: value });
  };
  return (
    <OneCardSettingRow label={driverText('text.t466')} labelClassName="text-xs font-bold text-ink">
      <div className="flex items-center gap-1.5">
        <TemperatureNumberInput
          min={ICE_MACHINE_MIN_INPUT_TEMPERATURE_C}
          max={ICE_MACHINE_MAX_INPUT_TEMPERATURE_C}
          step={0.1}
          value={Math.round(cfg.inputTemperatureC * 100) / 100}
          onCommit={commit}
          className="min-w-0 flex-1"
        />
      </div>
    </OneCardSettingRow>
  );
}

function IceMachineSummary({ ctx }: { ctx: DriverCtx<IceMachineNodeConfig> }) {
  const ports = iceMachineNodePorts(ctx.cfg);
  const solid = ports.outputs[0];
  const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
  return (
    <CalculationDisclosure summary={driverText('dynamic.d162', {
      value0: solid ? flowLabel(solid.materialId, solid.rate) : '0',
      value1: ICE_MACHINE_TARGET_TEMPERATURE_C,
      value2: flowLabel('Heat', ports.meta.environmentHeatKDTUPerS),
    })}>
      <MetricRows rows={[
        { label: driverText('text.t467'), value: driverText('dynamic.d163', { value0: ICE_MACHINE_WATER_STORAGE_KG, value1: round(ports.meta.batchSeconds) }) },
        { label: driverText('text.t468'), value: flowLabel('Heat', ports.meta.grossHeatRemovalKDTUPerS), tone: 'positive' },
        { label: driverText('text.t469'), value: flowLabel('Heat', ports.meta.environmentHeatKDTUPerS), tone: 'negative' },
        { label: driverText('text.t470'), value: flowLabel('Heat', ports.meta.netHeatDeletionKDTUPerS), tone: 'positive' },
        { label: driverText('text.t471'), value: formatPowerW(ICE_MACHINE_POWER_W), tone: 'negative' },
      ]} />
    </CalculationDisclosure>
  );
}

function RadboltGeneratorRadiation({ ctx }: { ctx: DriverCtx<RadboltGeneratorConfig> }) {
  const cfg = normalizeRadboltGeneratorConfig(ctx.cfg);
  const ports = radboltGeneratorPorts(cfg);
  const setRads = (value: number) => ctx.update({ radiationRadsPerCycle: Math.max(0, Number.isFinite(value) ? value : 0) });
  return (
    <section className="flex flex-col gap-1.5">
      <OneCardSettingRow label={driverText('text.t151')} labelClassName="text-xs font-bold text-ink">
        <div className="flex items-center gap-1.5">
        <DraftNumberInput min={0} step={10} value={Math.round(cfg.radiationRadsPerCycle * 10) / 10}
          onCommit={(raw) => setRads(Number(raw))}
          className="min-w-0 flex-1" />
          <span className="shrink-0 text-[11px] text-ink-soft">{driverText('jsx.j051')}</span>
        </div>
      </OneCardSettingRow>
      <CalculationDisclosure summary={driverText('dynamic.d056', { value0: ports.meta.radboltsPerCycle })}>
        {driverText('jsx.j052')}{RADBOLT_MAX_HAZARD_RADS_PER_CYCLE}{driverText('jsx.j053')}</CalculationDisclosure>
    </section>
  );
}

function RadboltGeneratorSummary({ ctx }: { ctx: DriverCtx<RadboltGeneratorConfig> }) {
  const ports = radboltGeneratorPorts(ctx.cfg);
  return (
    <CalculationDisclosure summary={driverText('dynamic.d057', { value0: formatPowerW(ports.meta.powerW) })}>
      <MetricRows rows={[
        ...ports.outputs.map((port) => ({ label: driverText('dynamic.d058', { value0: gameName(port.materialId) }), value: flowLabel(port.materialId, port.rate), tone: 'positive' as const })),
        { label: driverText('text.t152'), value: formatPowerW(ports.meta.powerW), tone: 'negative' as const },
      ]} />
    </CalculationDisclosure>
  );
}

function ManualGeneratorUtilization({ ctx }: { ctx: DriverCtx<ManualGeneratorConfig> }) {
  const stats = manualGeneratorStats(ctx.cfg);
  const commit = (raw: string) => {
    const value = Number(raw);
    if (Number.isFinite(value)) ctx.update({ utilization: Math.max(0, Math.min(100, value)) / 100 });
  };
  return (
    <OneCardSettingRow label={driverText('text.t153')} labelClassName="text-xs font-bold text-ink">
      <div className="flex items-center gap-1.5">
        <DraftNumberInput min={0} max={100} step={1} value={Math.round(stats.utilization * 10000) / 100}
          onCommit={commit}
          className="min-w-0 flex-1" />
        <span className="text-[12px] text-ink-soft">%</span>
      </div>
    </OneCardSettingRow>
  );
}

function ManualGeneratorSummary({ ctx }: { ctx: DriverCtx<ManualGeneratorConfig> }) {
  const stats = manualGeneratorStats(ctx.cfg);
  const count = Number.isFinite(ctx.count) ? Math.max(0, ctx.count) : 0;
  const totalPowerW = stats.averagePowerW * count;
  const totalLabor = stats.laborSecondsPerCycle * count;
  const totalDuplicants = stats.averageDuplicants * count;
  const fmt = (value: number, digits = 2) => String(Math.round(value * 10 ** digits) / 10 ** digits);
  return (
    <CalculationDisclosure summary={driverText('dynamic.d059', { value0: formatPowerW(totalPowerW), value1: fmt(totalDuplicants, 3) })}>
      <MetricRows rows={[
        { label: driverText('text.t154'), value: driverText('dynamic.d060', { value0: fmt(stats.energyKJPerCycle * count) }), tone: 'positive' },
        { label: driverText('text.t155'), value: driverText('dynamic.d061', { value0: fmt(totalDuplicants, 3) }) },
        { label: driverText('text.t156'), value: driverText('dynamic.d062', { value0: fmt(totalLabor) }) },
      ]} />
      <p className="mt-2">{driverText('jsx.j054')}</p>
    </CalculationDisclosure>
  );
}

function SteamTurbineTemperature({ ctx }: { ctx: DriverCtx<SteamTurbineNodeConfig> }) {
  const cfg = normalizeSteamTurbineNodeConfig(ctx.cfg);
  const commit = (raw: string) => {
    const n = Number(raw);
    if (Number.isFinite(n)) ctx.update({ steamTempC: Math.max(0, n) });
  };
  return (
    <OneCardSettingRow label={driverText('text.t157')} labelClassName="text-xs font-bold text-ink">
      <div className="flex items-center gap-1.5">
        <TemperatureNumberInput min={0} max={1000} step={1} value={cfg.steamTempC}
          onCommit={commit}
          className="min-w-0 flex-1" />
      </div>
    </OneCardSettingRow>
  );
}

function SteamTurbineInlets({ ctx }: { ctx: DriverCtx<SteamTurbineNodeConfig> }) {
  const cfg = normalizeSteamTurbineNodeConfig(ctx.cfg);
  return (
    <TwoCardSettingRow label={driverText('text.t158')}>
      <Seg
        value={String(cfg.openInlets)}
        onChange={(value) => ctx.update({ openInlets: Number(value) })}
        options={[1, 2, 3, 4, 5].map((value) => ({ v: String(value), label: String(value) }))}
      />
    </TwoCardSettingRow>
  );
}

function SteamTurbineSummary({ ctx }: { ctx: DriverCtx<SteamTurbineNodeConfig> }) {
  const cfg = normalizeSteamTurbineNodeConfig(ctx.cfg);
  const ports = steamTurbineNodePorts(cfg);
  const { turbine } = ports.meta;
  const summary = turbine.active
    ? driverText('dynamic.d063', { value0: flowLabel('Heat', turbine.netHeatDeletedKDTUPerS) })
    : driverText('dynamic.d064', { value0: STEAM_TURBINE.minActiveSteamTempC });
  return (
    <CalculationDisclosure summary={summary}>
      <MetricRows rows={turbine.active ? [
        { label: driverText('text.t159'), value: flowLabel('Heat', turbine.heatAbsorbedKDTUPerS) },
        { label: driverText('text.t160'), value: flowLabel('Heat', turbine.turbineHeatKDTUPerS) },
        { label: driverText('text.t161'), value: flowLabel('Heat', turbine.netHeatDeletedKDTUPerS), tone: 'positive' },
        { label: driverText('text.t162'), value: `${STEAM_TURBINE.outputWaterTempC}°C` },
      ] : [{ label: driverText('text.t163'), value: driverText('text.t164'), tone: 'warning' }]} />
      {!turbine.active && <p className="mt-2">{driverText('jsx.j055')}</p>}
    </CalculationDisclosure>
  );
}

function ResearchReactorCoolantTemperature({ ctx }: { ctx: DriverCtx<ResearchReactorNodeConfig> }) {
  const cfg = normalizeResearchReactorNodeConfig(ctx.cfg);
  const commit = (raw: string) => {
    const value = Number(raw);
    if (Number.isFinite(value)) ctx.update({ coolantInputTempC: value });
  };
  return (
    <OneCardSettingRow label={driverText('text.t165')} labelClassName="text-xs font-bold text-ink">
      <div className="flex items-center gap-1.5">
        <TemperatureNumberInput
          min={RESEARCH_REACTOR_WATER_MIN_TEMP_C}
          max={RESEARCH_REACTOR_WATER_MAX_TEMP_C}
          step={1}
          value={cfg.coolantInputTempC}
          onCommit={commit}
          className="min-w-0 flex-1"
        />
      </div>
    </OneCardSettingRow>
  );
}

function ResearchReactorSummary({ ctx }: { ctx: DriverCtx<ResearchReactorNodeConfig> }) {
  const ports = researchReactorNodePorts(ctx.cfg);
  const { config, coolantFlowGs, coolantOutputTempC, directHeatKDTUPerS } = ports.meta;
  const summary = config.mode === 'heat'
    ? driverText('dynamic.d065', { value0: flowLabel('Heat', directHeatKDTUPerS) })
    : driverText('dynamic.d066', { value0: Math.round(coolantFlowGs) / 1000, value1: coolantOutputTempC });
  return (
    <CalculationDisclosure summary={summary}>
      <MetricRows rows={[
        ...ports.inputs.map((port) => ({ label: driverText('dynamic.d067', { value0: gameName(port.materialId) }), value: flowLabel(port.materialId, port.rate) })),
        ...ports.outputs.map((port) => ({ label: driverText('dynamic.d068', { value0: gameName(port.materialId) }), value: flowLabel(port.materialId, port.rate) })),
        ...(config.mode === 'coolant' ? [{ label: driverText('text.t166'), value: `${coolantOutputTempC}°C` }] : []),
      ]} />
      <p className="mt-2">{config.mode === 'heat'
        ? driverText('text.t167')
        : driverText('dynamic.d069', { value0: RESEARCH_REACTOR_COOLANT_PIPE_LIMIT_KG_S })}</p>
      <p className="mt-1 opacity-75">{driverText('jsx.j056')}{RESEARCH_REACTOR_COOLANT_BATCH_KG} {driverText('jsx.j057')}{RESEARCH_REACTOR_COOLANT_CAPACITY_KG} {driverText('jsx.j058')}</p>
    </CalculationDisclosure>
  );
}

function GeothermalInputEditor({ ctx }: { ctx: DriverCtx<GeothermalHeatPumpNodeConfig> }) {
  const config = normalizeGeothermalHeatPumpNodeConfig(ctx.cfg);
  const [activeId, setActiveId] = useState(config.inputs[0]?.materialId ?? 'Water');
  useEffect(() => {
    if (!config.inputs.some((input) => input.materialId === activeId)) {
      setActiveId(config.inputs[0]?.materialId ?? 'Water');
    }
  }, [activeId, config.inputs]);
  const selectedInput = config.inputs.find((input) => input.materialId === activeId) ?? config.inputs[0];
  const updateInput = (
    materialId: string,
    patch: Partial<(typeof config.inputs)[number]>,
  ) => {
    const inputs = config.inputs.map((input) =>
      input.materialId === materialId ? { ...input, ...patch } : input);
    ctx.update({ inputs });
  };
  const changeMaterials = (materialIds: string[]) => {
    const current = new Map(config.inputs.map((input) => [input.materialId, input]));
    const inputs = materialIds.slice(0, config.inputMode === 'mixture' ? 3 : 1).map((materialId) => {
      const existing = current.get(materialId);
      if (existing) return existing;
      const bounds = geothermalInputTemperatureBounds(materialId);
      return {
        materialId,
        share: 1,
        temperatureC: materialId === 'Water' ? 95 : Math.min(bounds.max, Math.max(bounds.min, 25)),
      };
    });
    if (inputs.length > 0) ctx.update({ inputs });
  };
  const setSharePercent = (raw: string) => {
    if (!selectedInput || config.inputs.length <= 1) return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    const targetShare = Math.min(0.999, Math.max(0.001, value / 100));
    const otherTotal = config.inputs.reduce((sum, input) => (
      input.materialId === selectedInput.materialId ? sum : sum + input.share
    ), 0) || 1;
    const inputs = config.inputs.map((input) => input.materialId === selectedInput.materialId
      ? { ...input, share: targetShare }
      : { ...input, share: input.share / otherTotal * (1 - targetShare) });
    ctx.update({ inputs });
  };
  const pickerItems = GEOTHERMAL_LIQUID_INPUT_OPTIONS.map((option) => {
    const selected = config.inputs.find((input) => input.materialId === option.id);
    return {
      id: option.id,
      title: gameName(option.id),
      iconSrc: iconUrl(option.id),
      searchText: option.nameEn,
      detail: selected
        ? `${config.inputMode === 'mixture' ? `${Math.round(selected.share * 1000) / 10}% · ` : ''}${temperatureLabel(selected.temperatureC)}`
        : undefined,
    };
  });
  return (
    <section className="flex flex-col gap-2.5" data-geothermal-input-editor>
      <SquareCardPicker
        title={driverText('text.t168')}
        items={pickerItems}
        selectedIds={config.inputs.map((input) => input.materialId)}
        mode={config.inputMode === 'mixture' ? 'multi' : 'single'}
        minSelected={1}
        maxSelected={config.inputMode === 'mixture' ? 3 : 1}
        activeId={selectedInput?.materialId}
        onActivate={setActiveId}
        addLabel={config.inputMode === 'mixture' ? driverText('text.t050') : driverText('text.t169')}
        searchPlaceholder={driverText('text.t170')}
        onChange={changeMaterials}
      />
      {selectedInput && (
        <div className="flex flex-col gap-1.5" data-geothermal-input-settings={selectedInput.materialId}>
          {config.inputMode === 'mixture' && (
            <OneCardSettingRow label={driverText('dynamic.d070', { value0: gameName(selectedInput.materialId) })} labelClassName="text-xs font-bold text-ink">
              <div className="flex items-center gap-1.5">
                <DraftNumberInput min={0.1} max={99.9} step={0.1}
                  value={Math.round(selectedInput.share * 1000) / 10}
                  onCommit={setSharePercent}
                  className="min-w-0 flex-1" />
                <span className="text-[11px] text-ink-soft">%</span>
              </div>
            </OneCardSettingRow>
          )}
          <OneCardSettingRow label={driverText('dynamic.d071', { value0: gameName(selectedInput.materialId) })} labelClassName="text-xs font-bold text-ink">
            <div className="flex items-center gap-1.5">
              <TemperatureNumberInput
                min={geothermalInputTemperatureBounds(selectedInput.materialId).min}
                max={geothermalInputTemperatureBounds(selectedInput.materialId).max}
                step={1}
                value={Math.round(selectedInput.temperatureC * 100) / 100}
                onCommit={(raw) => {
                  const value = Number(raw);
                  if (Number.isFinite(value)) updateInput(selectedInput.materialId, { temperatureC: value });
                }}
                className="min-w-0 flex-1" />
            </div>
          </OneCardSettingRow>
        </div>
      )}
      {config.inputMode === 'mixture' && (
        <CalculationDisclosure summary={driverText('text.t171')}>
          {driverText('jsx.j059')}</CalculationDisclosure>
      )}
    </section>
  );
}

function GeothermalSummary({ ctx }: { ctx: DriverCtx<GeothermalHeatPumpNodeConfig> }) {
  const model = geothermalHeatPumpNodeModel(ctx.cfg);
  const thresholdC = model.meta.impurityTierTemperatureK > 0
    ? model.meta.impurityTierTemperatureK - 273.15
    : null;
  const outputTemperature = Math.round(model.meta.outputTemperatureC * 100) / 100;
  return (
    <CalculationDisclosure summary={driverText('dynamic.d072', { value0: outputTemperature, value1: Math.round(model.meta.inputRateKgS * 1000) / 1000 })}>
      <MetricRows rows={[
        { label: driverText('text.t172'), value: driverText('dynamic.d073', { value0: GEOTHERMAL_BATCH_CAPACITY_KG / 1000 }) },
      { label: driverText('text.t173'), value: driverText('dynamic.d074', { count: model.meta.ventCount }) },
        { label: driverText('text.t174'), value: `${Math.round(model.meta.inputTemperatureC * 100) / 100}°C` },
        { label: driverText('text.t175'), value: `${outputTemperature}°C`, tone: 'positive' },
        { label: driverText('text.t176'), value: thresholdC == null ? driverText('text.t177') : `≥ ${Math.round(thresholdC * 100) / 100}°C` },
        { label: driverText('text.t178'), value: driverText('dynamic.d075', { value0: Math.round(model.meta.rawImpurityMassKg * 1000) / 1000 }) },
        { label: driverText('text.t179'), value: driverText('dynamic.d076', { value0: Math.round(model.meta.deletedInputMassKg * 1000) / 1000 }), tone: 'negative' },
        { label: driverText('text.t180'), value: `${Math.round(model.meta.batchPeriodSeconds * 100) / 100} s` },
        { label: driverText('text.t181'), value: `${Math.round(model.meta.inputRateKgS * 1000) / 1000} kg/s`, tone: 'positive' },
      ]} />
      <p className="mb-1 mt-3 font-semibold text-ink">{driverText('jsx.j060')}</p>
      <MetricRows rows={model.outputs.map((output) => ({
        label: gameName(output.materialId),
        value: driverText('dynamic.d077', { value0: Math.round(output.massKg * 1000) / 1000, value1: flowLabel(output.materialId, output.rate) }),
      }))} />
      <p className="mt-2">{driverText('jsx.j061')}</p>
    </CalculationDisclosure>
  );
}

const tuneNumber = (value: number, digits = 3): string => (
  String(Math.round(value * (10 ** digits)) / (10 ** digits))
);

/**
 * 发电机的持续调校配置。普通燃料发电机走 RecipeSection，蒸汽涡轮走专用
 * DriverSpec；把控件做成独立组件，确保两条详情路径显示并修改同一份配置。
 */
export function GeneratorTuneControl({ nodeId, entityId, framed = false }: {
  nodeId: string;
  entityId: string;
  framed?: boolean;
}) {
  const rawConfig = useStore((state) => {
    const node = findNodeDeep(state.nodes, nodeId);
    return node?.data.kind === 'process' ? (node.data as ProcessNodeData).generatorTune : undefined;
  });
  if (!isPowerTinkerableGenerator(entityId)) return null;

  const config = normalizeGeneratorTuneConfig(rawConfig);
  const stats = generatorTuneStats(config);
  const update = (patch: Partial<GeneratorTuneConfig>) => {
    const next = normalizeGeneratorTuneConfig({ ...config, ...patch });
    (useStore.getState() as unknown as DriverActions).setGeneratorTuneConfig(nodeId, next);
  };
  const commitMachinery = (raw: string) => {
    const value = Number(raw);
    update({ tunerMachinery: Number.isFinite(value) ? Math.max(0, value) : config.tunerMachinery });
  };

  const body = (
    <div className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t182')}>
        <Seg value={config.enabled}
          onChange={(enabled) => update({ enabled })}
          options={[{ v: false, label: driverText('text.t056') }, { v: true, label: driverText('text.t183') }]} />
      </TwoCardSettingRow>
      {config.enabled && (
        <>
          <OneCardSettingRow label={driverText('text.t184')} labelClassName="text-xs font-bold text-ink">
            <DraftNumberInput value={config.tunerMachinery} min={0} step={1}
              onCommit={commitMachinery}
              className="w-full" />
          </OneCardSettingRow>
          <TwoCardSettingRow label={driverText('text.t185')}>
            <Seg value={config.installerLit}
              onChange={(installerLit) => update({ installerLit })}
              options={[{ v: false, label: driverText('text.t186') }, { v: true, label: driverText('text.t187') }]} />
          </TwoCardSettingRow>
        </>
      )}
      {config.enabled && (
        <CalculationDisclosure summary={driverText('dynamic.d078', { value0: tuneNumber(stats.powerMultiplier, 4), value1: tuneNumber(stats.chipsPerCycle, 4) })}>
          <div className="font-semibold text-ink">{driverText('jsx.j062')}{tuneNumber(stats.activePowerMultiplier, 2)}{driverText('options.punctuation.closeParen')}</div>
          <div>{driverText('jsx.j063')}{tuneNumber(stats.durationCycles, 2)} {driverText('jsx.j064')}{tuneNumber(stats.durationSeconds, 2)} {driverText('jsx.j065')}</div>
          <div>{driverText('jsx.j066')}{tuneNumber(stats.installWorkSeconds, 2)} {driverText('jsx.j067')}{tuneNumber(stats.workSpeed, 2)}</div>
          <div>{driverText('jsx.j068')}{tuneNumber(stats.buffUptime * 100, 2)}{driverText('jsx.j069')}{tuneNumber(stats.powerMultiplier, 4)}</div>
          <div>{driverText('jsx.j070')}{tuneNumber(stats.chipsPerCycle, 4)} {driverText('jsx.j071')}{tuneNumber(stats.refinedMetalKgPerCycle, 4)} {driverText('jsx.j072')}</div>
          <div className="mt-1 font-semibold text-ink">{driverText('jsx.j073')}</div>
          <div className="mt-1 opacity-75">{driverText('jsx.j074')}</div>
        </CalculationDisclosure>
      )}
    </div>
  );

  if (!framed) return body;
  return <div className="mb-3">{body}</div>;
}

function PowerControlStationMaterial({ ctx }: { ctx: DriverCtx<PowerControlStationNodeConfig> }) {
  const config = normalizePowerControlStationConfig(ctx.cfg);
  return (
    <SelectSettingRow label={driverText('text.t188')} value={config.materialId} onChange={(event) => ctx.update({ materialId: event.target.value })}>
        {POWER_CONTROL_STATION_REFINED_METALS.map((material) => (
          <option key={material.id} value={material.id}>{gameName(material.id)}</option>
        ))}
    </SelectSettingRow>
  );
}

function PowerControlStationMaker({ ctx }: { ctx: DriverCtx<PowerControlStationNodeConfig> }) {
  const config = normalizePowerControlStationConfig(ctx.cfg);
  const commitMachinery = (raw: string) => {
    const value = Number(raw);
    ctx.update({ makerMachinery: Number.isFinite(value) ? Math.max(0, value) : config.makerMachinery });
  };
  return (
    <>
      <OneCardSettingRow label={driverText('text.t189')} labelClassName="text-xs font-bold text-ink">
        <div className="flex items-center gap-1.5">
          <DraftNumberInput value={config.makerMachinery} min={0} step={1}
            onCommit={commitMachinery}
            className="min-w-0 flex-1" />
        </div>
      </OneCardSettingRow>
      <TwoCardSettingRow label={driverText('text.t190')}>
        <Seg value={config.makerLit} onChange={(makerLit) => ctx.update({ makerLit })}
          options={[{ v: false, label: driverText('text.t186') }, { v: true, label: driverText('text.t187') }]} />
      </TwoCardSettingRow>
    </>
  );
}

function PowerControlStationSummary({ ctx }: { ctx: DriverCtx<PowerControlStationNodeConfig> }) {
  const stats = powerControlStationStats(ctx.cfg);
  return (
    <div className="flex flex-col gap-2">
      <CalculationDisclosure summary={driverText('dynamic.d079', { value0: tuneNumber(stats.chipsPerCycle, 3) })}>
        <MetricRows rows={[
          { label: driverText('text.t191'), value: `5 kg ${gameName(stats.materialId)}` },
          { label: driverText('text.t192'), value: driverText('dynamic.d080', { value0: tuneNumber(stats.craftSeconds, 2) }) },
          { label: driverText('text.t193'), value: driverText('dynamic.d081', { value0: tuneNumber(stats.chipsPerCycle, 3) }), tone: 'positive' },
          { label: driverText('text.t194'), value: `×${tuneNumber(stats.workSpeed, 2)}` },
          { label: driverText('text.t195'), value: '0 W' },
        ]} />
        <p className="mt-2">{driverText('jsx.j075')}</p>
      </CalculationDisclosure>
      {stats.materialId === 'SolidMercury' && (
        <Callout tone="warn">{driverText('jsx.j076')}</Callout>
      )}
    </div>
  );
}

function FarmStationMaker({ ctx }: { ctx: DriverCtx<FarmStationNodeConfig> }) {
  const config = normalizeFarmStationConfig(ctx.cfg);
  const commitMachinery = (raw: string) => {
    const value = Number(raw);
    ctx.update({ makerMachinery: Number.isFinite(value) ? Math.max(0, value) : config.makerMachinery });
  };
  return (
    <>
      <OneCardSettingRow label={driverText('text.t189')} labelClassName="text-xs font-bold text-ink">
        <div className="flex items-center gap-1.5">
          <DraftNumberInput value={config.makerMachinery} min={0} step={1}
            onCommit={commitMachinery}
            className="min-w-0 flex-1" />
        </div>
      </OneCardSettingRow>
      <TwoCardSettingRow label={driverText('text.t190')}>
        <Seg value={config.makerLit} onChange={(makerLit) => ctx.update({ makerLit })}
          options={[{ v: false, label: driverText('text.t186') }, { v: true, label: driverText('text.t187') }]} />
      </TwoCardSettingRow>
    </>
  );
}

function FarmStationSummary({ ctx }: { ctx: DriverCtx<FarmStationNodeConfig> }) {
  const stats = farmStationStats(ctx.cfg);
  return (
    <CalculationDisclosure summary={driverText('dynamic.d082', { value0: tuneNumber(stats.itemsPerCycle, 2) })}>
      <MetricRows rows={[
        { label: driverText('text.t196'), value: driverText('text.t197') },
        { label: driverText('text.t192'), value: driverText('dynamic.d083', { value0: tuneNumber(stats.craftSeconds, 2) }) },
        { label: driverText('text.t198'), value: driverText('dynamic.d084', { value0: tuneNumber(stats.itemsPerCycle, 2) }), tone: 'positive' },
        { label: driverText('text.t199'), value: driverText('dynamic.d085', { value0: tuneNumber(stats.itemsPerCycle * 5, 2) }), tone: 'negative' },
      ]} />
      <p className="mt-2">{driverText('jsx.j077')}</p>
    </CalculationDisclosure>
  );
}

function LiquidTepidizerSummary({ ctx }: { ctx: DriverCtx<LiquidTepidizerNodeConfig> }) {
  const ports = liquidTepidizerNodePorts(ctx.cfg);
  const { heater } = ports.meta;
  return (
    <CalculationDisclosure summary={driverText('dynamic.d086', { value0: flowLabel('Heat', heater.heatKDTUPerS), value1: formatPowerW(heater.powerW) })}>
      <MetricRows rows={[
        { label: driverText('text.t200'), value: `${heater.environmentHeatKDTUPerS} kDTU/s` },
        { label: driverText('text.t201'), value: `${heater.buildingHeatKDTUPerS} kDTU/s` },
        { label: driverText('text.t202'), value: flowLabel('Heat', heater.heatKDTUPerS), tone: 'positive' },
        { label: driverText('text.t152'), value: formatPowerW(heater.powerW), tone: 'negative' },
      ]} />
    </CalculationDisclosure>
  );
}

function HeatTransferCoolant({ ctx }: { ctx: DriverCtx<HeatTransferNodeConfig> }) {
  const cfg = normalizeHeatTransferNodeConfig(ctx.cfg, ctx.entityId);
  const gas = ctx.entityId === THERMO_REGULATOR.id;
  if (gas) {
    const materialById = new Map(materials.map((material) => [material.id, material]));
    const items = THERMO_REGULATOR_GASES.map((id) => ({
      id,
      title: gameName(id),
      iconSrc: iconUrl(id),
      detail: flowLabel('Heat', heatTransferNodePorts({ coolantId: id }, THERMO_REGULATOR.id).meta.coolant.fullPipeHeatKDTUPerS),
      searchText: materialById.get(id)?.nameEn,
    }));
    return (
      <SquareCardPicker
        title={driverText('text.t473')}
        items={items}
        selectedIds={[cfg.coolantId]}
        mode="single"
        minSelected={1}
        addLabel={driverText('text.t080')}
        addIcon="replace"
        searchPlaceholder={driverText('text.t081')}
        countNoun={driverText('text.t082')}
        onChange={(ids) => {
          const selectedGasId = ids[0];
          if (selectedGasId) ctx.update({ coolantId: selectedGasId });
        }}
      />
    );
  }
  return (
    <SelectSettingRow label={driverText('text.t203')} value={cfg.coolantId} onChange={(e) => ctx.update({ coolantId: e.target.value })}>
        {COMMON_AQUATUNER_COOLANTS.map((id) => <option key={id} value={id}>{gameName(id)}</option>)}
    </SelectSettingRow>
  );
}

function HeatTransferFlow({ ctx }: { ctx: DriverCtx<HeatTransferNodeConfig> }) {
  useUnitPreferences();
  const display = unitPresentation('kg/s');
  const spec = thermalConditionerSpec(ctx.entityId);
  const cfg = normalizeHeatTransferNodeConfig(ctx.cfg, ctx.entityId);
  const gas = ctx.entityId === THERMO_REGULATOR.id;
  const input = (
    <div className="flex items-center gap-1.5">
      <DraftNumberInput key={display.unit} min={0} max={spec.maxFlowKgS * display.factor} step={(gas ? 0.01 : 0.1) * display.factor} value={presentationNumber(cfg.flowKgS * display.factor)}
        onCommit={(raw) => {
          const value = Number(raw);
          if (Number.isFinite(value)) ctx.update({ flowKgS: Math.max(0, Math.min(spec.maxFlowKgS, value / display.factor)) });
        }}
        className="min-w-0 flex-1" />
      <span className="shrink-0 text-[11px] text-ink-soft">{display.unit}</span>
    </div>
  );
  return gas
    ? <OneCardSettingRow label={driverText('text.t474')} labelClassName="text-xs font-bold text-ink">{input}</OneCardSettingRow>
    : <OneCardSettingRow label={driverText('text.t204')} labelClassName="text-xs font-bold text-ink">{input}</OneCardSettingRow>;
}

function HeatTransferInputTemperature({ ctx }: { ctx: DriverCtx<HeatTransferNodeConfig> }) {
  const cfg = normalizeHeatTransferNodeConfig(ctx.cfg, ctx.entityId);
  return (
    <OneCardSettingRow label={driverText('text.t220')} labelClassName="text-xs font-bold text-ink">
      <div className="flex items-center gap-1.5">
        <TemperatureNumberInput min={-272.15} max={10000} step={1} value={Math.round(cfg.inputTemperatureC * 100) / 100}
          onCommit={(raw) => {
            const value = Number(raw);
            if (Number.isFinite(value)) ctx.update({ inputTemperatureC: value });
          }}
          className="min-w-0 flex-1" />
      </div>
    </OneCardSettingRow>
  );
}

function HeatTransferSummary({ ctx }: { ctx: DriverCtx<HeatTransferNodeConfig> }) {
  const cfg = normalizeHeatTransferNodeConfig(ctx.cfg, ctx.entityId);
  const ports = heatTransferNodePorts(cfg, ctx.entityId);
  const { coolant } = ports.meta;
  const gas = ctx.entityId === THERMO_REGULATOR.id;
  const temp = (v: number | null) => (v == null ? '?' : `${Math.round(v * 100) / 100}°C`);
  const summary = cfg.heatMode === 'ignore'
    ? driverText('dynamic.d087', { value0: formatPowerW(ports.meta.powerW) })
    : driverText('dynamic.d088', { value0: flowLabel('Heat', ports.meta.heatMovedKDTUPerS) });
  return (
    <CalculationDisclosure summary={summary}>
      <MetricRows rows={[
        ...(cfg.heatMode === 'ignore' ? [] : [
          { label: driverText('text.t205'), value: flowLabel('Heat', ports.meta.heatMovedKDTUPerS) },
          { label: driverText('text.t206'), value: flowLabel('Heat', ports.meta.heatMovedKDTUPerS) },
        ]),
        { label: driverText('text.t152'), value: formatPowerW(ports.meta.powerW), tone: 'negative' },
        { label: driverText('text.t207'), value: `${Math.round(coolant.dtuPerJ * 100) / 100} DTU/J` },
        ...(gas ? [
          { label: driverText('text.t475'), value: `${temp(coolant.inputTemperatureC)} → ${temp(coolant.outputTemperatureC)}` },
          { label: driverText('text.t476'), value: temp(coolant.phaseChangeTriggerC) },
        ] : [
          { label: driverText('text.t208'), value: `${temp(coolant.freezeC)} – ${temp(coolant.boilC)}` },
        ]),
        { label: driverText('text.t209'), value: `${Math.round(coolant.fullPipeHeatKDTUPerS * 100) / 100} kDTU/s` },
      ]} />
      <p className="mt-2">{gas ? driverText('jsx.j131') : driverText('jsx.j078')}</p>
    </CalculationDisclosure>
  );
}

function TemperatureChangeSummary({ ctx }: { ctx: DriverCtx<TemperatureChangeNodeConfig> }) {
  const nodes = useStore((state) => state.nodes);
  const edges = useStore((state) => state.edges);
  const solveDirty = useStore((state) => state.solveDirty);
  const solveTrace = useStore((state) => state.solveTrace);
  const baseConfig = normalizeTemperatureChangeNodeConfig(ctx.cfg);
  const summaryState = temperatureChangeSummaryState(nodes, edges, ctx.nodeId, baseConfig, solveDirty);
  const effectiveConfig = summaryState.effectiveConfig;
  const cfg = normalizeTemperatureChangeNodeConfig(effectiveConfig);
  const ports = temperatureChangeNodePorts(effectiveConfig, ctx.proc.id);
  const processDirection = temperatureChangeProcessDirection(ctx.proc.id);
  const heatSide = processDirection === 'heating'
    ? 'input'
    : processDirection === 'cooling'
      ? 'output'
      : cfg.heatSide;
  const plan = ports.meta.plan;
  const phaseSteps = plan.steps.filter((step) => step.kind === 'phase');
  const heatEnabled = cfg.heatMode !== 'ignore';
  const hasInputTemperature = hasTemperatureChangeFromC(effectiveConfig);
  const hasOutputTemperature = hasTemperatureChangeToC(effectiveConfig);
  const complete = heatEnabled && hasCompleteTemperatureChange(effectiveConfig);
  const directionMismatch = complete
    && temperatureChangeDirectionMismatch(ctx.proc.id, cfg.fromC, cfg.toC);
  const solvedHeat = summaryState.heatEdgeId ? solveTrace.edges[summaryState.heatEdgeId] : undefined;
  const solvedTotals = temperatureChangeSolvedTotals(
    solveDirty,
    solveTrace.processes[ctx.nodeId],
    solvedHeat,
    complete,
    directionMismatch,
  );
  const actualFlowGs = solvedTotals.flowGs;
  const heatValue = solvedTotals.heatKDTUPerS;
  const heatRequired = ports.meta.heatOutputKDTUPerS > 1e-9 || ports.meta.heatInputKDTUPerS > 1e-9;
  const summaryPhase = temperatureChangeSummaryPhase({
    heatEnabled,
    solveDirty,
    hasInputTemperature,
    hasOutputTemperature,
    directionMismatch,
    heatRequired,
    heatValue,
  });
  const awaitingTemperatureOrRecalculation = summaryPhase === 'stale'
    || summaryPhase === 'missing-both-temperatures'
    || summaryPhase === 'missing-input-temperature'
    || summaryPhase === 'missing-output-temperature';
  const pendingTemperatureText = summaryPhase === 'stale'
    ? driverText('text.t461')
    : summaryPhase === 'missing-both-temperatures'
      ? driverText('text.t224')
      : summaryPhase === 'missing-input-temperature'
        ? driverText('text.t239')
        : driverText('text.t456');
  const heatLabel = heatSide === 'input' || ports.meta.heatInputKDTUPerS > 1e-9 ? driverText('text.t222') : driverText('text.t223');
  let heatText: string;
  if (summaryPhase === 'ignored') heatText = driverText('text.t237');
  else if (awaitingTemperatureOrRecalculation) heatText = pendingTemperatureText;
  else if (summaryPhase === 'direction-mismatch') heatText = driverText('text.t460');
  else if (cfg.fromCMode === 'fromHeat' || cfg.toCMode === 'fromHeat') {
    heatText = heatValue != null
      ? flowLabel('Heat', heatValue)
      : driverText(heatSide === 'input' ? 'text.t225' : 'text.t226');
  } else if (heatRequired) {
    heatText = heatValue != null ? flowLabel('Heat', heatValue) : driverText('text.t459');
  } else {
    heatText = flowLabel('Heat', 0);
  }
  const flowText = actualFlowGs != null ? flowLabel(cfg.materialId, actualFlowGs) : driverText('text.t228');
  let directionText: string;
  if (summaryPhase === 'ignored') directionText = driverText('text.t237');
  else if (awaitingTemperatureOrRecalculation) directionText = pendingTemperatureText;
  else if (summaryPhase === 'direction-mismatch') directionText = driverText('text.t460');
  else if (plan.direction === 'heating') {
    directionText = driverText('dynamic.d089', { value0: Math.round(Math.abs(cfg.toC - cfg.fromC) * 100) / 100 });
  } else if (plan.direction === 'cooling') {
    directionText = driverText('dynamic.d090', { value0: Math.round(Math.abs(cfg.toC - cfg.fromC) * 100) / 100 });
  } else {
    directionText = driverText('text.t230');
  }
  const summaryText = summaryPhase === 'ignored'
    ? heatText
    : awaitingTemperatureOrRecalculation || summaryPhase === 'direction-mismatch'
      ? directionText
      : summaryPhase === 'waiting-flow'
        ? `${directionText} · ${driverText('text.t459')}`
        : `${directionText} · ${heatLabel} ${heatText}`;
  const temperatureText = (
    endpoint: typeof summaryState.input,
    valueC: number,
    available: boolean,
  ): string => {
    if (!available) {
      return endpoint?.variant === 'variable' && endpoint.variableName
        ? `${endpoint.variableName} · ${driverText('text.t251')}`
        : driverText('text.t251');
    }
    const value = `${Math.round(valueC * 100) / 100}°C`;
    if (endpoint?.variant === 'variable' && endpoint.variableName) {
      return `${endpoint.variableName} = ${value} · ${driverText('text.t458')}`;
    }
    if (endpoint?.variant === 'fixed') return `${value} · ${driverText('text.t457')}`;
    if (endpoint?.variant === 'solve') return `${value} · ${driverText('text.t238')}`;
    return value;
  };
  return (
    <section className="mt-1 flex flex-col gap-2" data-temperature-change-summary>
      <CalculationDisclosure summary={summaryText}>
        <MetricRows rows={[
          { label: driverText('text.t210'), value: gameName(cfg.materialId) },
          { label: driverText('text.t231'), value: flowText },
          ...(heatEnabled ? [
            { label: driverText('text.t220'), value: temperatureText(summaryState.input, cfg.fromC, hasInputTemperature) },
            { label: driverText('text.t221'), value: temperatureText(summaryState.output, cfg.toC, hasOutputTemperature) },
          ] : []),
          { label: heatLabel, value: heatText, tone: heatValue != null && heatValue > 1e-9 ? 'positive' : 'default' },
          { label: driverText('text.t233'), value: materialTemperatureRangeLabel(cfg.materialId) },
          ...(phaseSteps.length > 0 ? [{
            label: driverText('text.t234'),
            value: phaseSteps.map((step) => `${gameName(step.materialId)} → ${step.outputs.map((output) => gameName(output.materialId)).join(' + ')}`).join(driverText('options.punctuation.semicolon')),
          }] : []),
          ...plan.outputs.map((output) => ({
            label: driverText('dynamic.d091', { value0: gameName(output.materialId) }),
            value: complete
              ? `${actualFlowGs != null ? flowLabel(output.materialId, output.flowGs * actualFlowGs) : driverText('text.t235')} · ${Math.round(output.temperatureC * 100) / 100}°C`
              : actualFlowGs != null ? flowLabel(output.materialId, output.flowGs * actualFlowGs) : driverText('text.t235'),
          })),
        ]} />
        <p className="mt-2">{driverText('jsx.j080')}</p>
      </CalculationDisclosure>
      {heatEnabled && plan.warnings.map((warning) => <Callout key={warning} tone="warn">{warning}</Callout>)}
      {heatEnabled && plan.errors.map((error) => <Callout key={error} tone="warn">{driverText('jsx.j081')}{error}</Callout>)}
      {heatEnabled && directionMismatch && <Callout tone="warn">{driverText('text.t460')}</Callout>}
      {heatEnabled && (cfg.fromCMode === 'fromHeat' || cfg.toCMode === 'fromHeat') && !complete
        && <Callout tone="warn">{driverText('jsx.j082')}</Callout>}
    </section>
  );
}

function TransitionSummary({ ctx }: { ctx: DriverCtx<TransitionNodeConfig> }) {
  const cfg = normalizeTransitionNodeConfig(ctx.proc.id, ctx.cfg);
  const ports = transitionNodePorts(ctx.proc, ctx.cfg);
  const heatEnabled = cfg.heatMode !== 'ignore';
  const transition = transitionForProcessId(ctx.proc.id);
  const sourceThermalId = transitionThermalMaterialId(ctx.proc.id) ?? ctx.proc.inputs[0]?.materialId;
  const itemMassKg = transition?.itemSource ? countedItemMassKg(ports.meta.inputMaterialId) : undefined;
  const complete = heatEnabled && hasCompleteEffectiveTransitionTemperature(ctx.proc.id, ctx.cfg);
  const hasOutputTemperature = heatEnabled && hasEffectiveTransitionPhaseC(ctx.proc.id, ctx.cfg);
  const actualFlowGs = ctx.count > 1e-9 ? ctx.count : undefined;
  const heatRate = ports.meta.heatOutputKDTUPerS > 1e-9 ? ports.meta.heatOutputKDTUPerS : ports.meta.heatInputKDTUPerS;
  const heatValue = actualFlowGs != null ? heatRate * actualFlowGs : undefined;
  const heatText = cfg.heatMode === 'ignore'
    ? driverText('text.t237')
    : cfg.fromCMode === 'fromHeat' || cfg.phaseCMode === 'fromHeat'
    ? driverText('text.t238')
    : !complete
    ? driverText('text.t239')
    : ports.meta.heatOutputKDTUPerS > 1e-9
    ? heatValue != null ? driverText('dynamic.d092', { value0: flowLabel('Heat', heatValue) }) : driverText('text.t240')
    : ports.meta.heatInputKDTUPerS > 1e-9
      ? heatValue != null ? driverText('dynamic.d093', { value0: flowLabel('Heat', heatValue) }) : driverText('text.t241')
      : flowLabel('Heat', 0);
  const inputFlowText = actualFlowGs != null ? flowLabel(ports.meta.inputMaterialId, actualFlowGs) : driverText('text.t228');
  const outputNames = ctx.proc.outputs.map((port) => gameName(port.materialId)).join(' + ');
  const typeLabel = ports.meta.forced ? driverText('text.t242') : transition?.kind === 'sublimate' ? driverText('text.t243') : driverText('text.t244');
  return (
    <section className="mt-1 flex flex-col gap-2" data-transition-summary>
      <CalculationDisclosure summary={driverText('dynamic.d094', { value0: typeLabel, value1: outputNames, value2: heatText })}>
        <MetricRows rows={[
          { label: driverText('text.t245'), value: typeLabel },
          ...(transition?.itemSource && transition.primaryElementId ? [{ label: driverText('text.t246'), value: gameName(transition.primaryElementId) }] : []),
          ...(heatEnabled ? [{ label: driverText('text.t247'), value: complete ? ports.meta.direction === 'heating' ? driverText('text.t248') : ports.meta.direction === 'cooling' ? driverText('text.t249') : driverText('text.t250') : driverText('text.t251') }] : []),
          { label: driverText('dynamic.d095', { value0: gameName(ports.meta.inputMaterialId) }), value: `${inputFlowText}${heatEnabled && hasTransitionFromC(ctx.cfg) ? ` · ${Math.round(cfg.fromC * 100) / 100}°C` : ''}` },
          ...(sourceThermalId ? [{ label: driverText('text.t233'), value: materialTemperatureRangeLabel(sourceThermalId) }] : []),
          { label: ports.meta.heatOutputKDTUPerS > 1e-9 ? driverText('text.t223') : driverText('text.t222'), value: heatText },
          ...ctx.proc.outputs.map((port) => ({
            label: driverText('dynamic.d096', { value0: gameName(port.materialId) }),
            value: `${actualFlowGs != null ? flowLabel(port.materialId, port.rate * actualFlowGs) : `×${Math.round(port.rate * 1000) / 1000}`}${hasOutputTemperature ? ` · ${Math.round(cfg.phaseC * 100) / 100}°C` : ''}`,
          })),
        ]} />
        <p className="mt-2">{driverText('jsx.j084')}</p>
        {transition?.itemSource && transition.primaryElementId && (
          <p className="mt-1">{driverText('jsx.j085')}{itemMassKg ? driverText('dynamic.d097', { value0: itemMassKg }) : ''}{driverText('jsx.j086')}{gameName(transition.primaryElementId)}{driverText('jsx.j087')}{transition.itemStoredContents ? driverText('text.t252') : ''}</p>
        )}
      </CalculationDisclosure>
      {ports.meta.forced && (
        <Callout tone="warn">{driverText('jsx.j088')}</Callout>
      )}
      {transition?.itemCompositionSource === 'recipe-inherited' && (
        <Callout tone="warn">
          {driverText('jsx.j089')}{ports.meta.inputMaterialId === 'Atmo_Suit'
            ? driverText('text.t253')
            : driverText('text.t254')}
        </Callout>
      )}
      {transition?.itemCompositionSource === 'state-inherited' && (
        <Callout tone="warn">{driverText('jsx.j090')}</Callout>
      )}
    </section>
  );
}

// ============================================================================
// REGISTRY
// ============================================================================
// ── 间歇泉:信息 tag 面板(平均产出/喷发速率/温度/喷发期/活跃期;不含装饰度·病菌·下次活跃) ──
//  周期(喷发期/活跃期)取区间中点的「典型口」展示;产率反编译校准(见 oni-geyser-mechanics)。
function GeyserSummary({ ctx }: { ctx: DriverCtx<GeyserConfig> }) {
  const id = ctx.entityId.replace('geyser/', '');
  const g = (geysers as any[]).find((x) => x.id === id);
  if (!g) return null;
  const fmt = (materialId: string, rate: number) => {
    if (materialId === 'Power') return `${Math.round(rate * 10) / 10} W`;
    if (materialId === 'Heat') return `${Math.round(rate * 10) / 10} kDTU/s`;
    return rate >= 1000 ? driverText('dynamic.d098', { value0: Math.round(rate / 10) / 100 }) : driverText('dynamic.d099', { value0: Math.round(rate * 10) / 10 });
  };
  const fmtPct = (pct: number) => `${Math.round(pct * 1000) / 10}%`;
  const fmtSec = (sec: number) => driverText('dynamic.d100', { value0: sec >= 10 ? Math.round(sec) : Math.round(sec * 10) / 10 });
  const ports = geyserPorts(g, ctx.cfg);
  const primary = ports.outputs[0] ?? { materialId: g.element, rate: ports.meta.tunedAverageRateGs };
  const N = ports.meta.tuners;
  const rows: { label: string; value: string }[] = [
    { label: driverText('text.t255'), value: ports.outputs.map((p) => `${gameName(p.materialId)} ${fmt(p.materialId, p.rate)}`).join(driverText('options.punctuation.semicolon')) },
    ...(ports.inputs.length ? [{ label: driverText('text.t256'), value: ports.inputs.map((p) => `${gameName(p.materialId)} ${fmt(p.materialId, p.rate)}`).join(driverText('options.punctuation.semicolon')) }] : []),
    { label: driverText('text.t257'), value: fmt(primary.materialId, ports.meta.peakRateGs * ports.meta.boost) },
    ...(primary.materialId !== 'Power' ? [{ label: driverText('text.t258'), value: N > 0 ? `${g.tempC}°C → ${ports.meta.tunedTempC}°C` : `${g.tempC}°C` }] : []),
    { label: driverText('text.t259'), value: fmt(primary.materialId, ports.meta.activeAvgGs) },
    { label: driverText('text.t260'), value: driverText('dynamic.d101', { value0: Math.round(ports.meta.eruptionPeriodSec * 10) / 10, value1: fmtSec(ports.meta.eruptionDurationSec), value2: fmtPct(ports.meta.eruptionPct) }) },
    { label: driverText('text.t261'), value: driverText('dynamic.d102', { value0: Math.round(ports.meta.activePeriodCycles * 10) / 10, value1: Math.round(ports.meta.activeDurationCycles * 10) / 10, value2: fmtPct(ports.meta.yearPct) }) },
    { label: driverText('text.t262'), value: driverText('dynamic.d103', { value0: fmtSec(600 * ports.meta.eruptionFraction), value1: fmtPct(ports.meta.eruptionFraction) }) },
  ];
  const summary = ports.outputs.map((p) => `${gameName(p.materialId)} ${fmt(p.materialId, p.rate)}`).join(' · ');
  return (
    <section className="flex flex-col gap-1.5">
      <CalculationDisclosure summary={driverText('dynamic.d104', { value0: summary })}>
        <MetricRows rows={rows} />
      </CalculationDisclosure>
      {ports.meta.phaseChanged && (
        <Callout tone="warn">{driverText('jsx.j091')}{ports.outputs.map((o) => gameName(o.materialId)).join(' + ')}{driverText('options.punctuation.period')}</Callout>
      )}
    </section>
  );
}

// ── 间歇泉:地质调谐台数 0–5(叠加;每台 +20% 产量·+Δ温度；调谐料只在喷发时消耗,显示平均/喷发两种口径) ──
function GeyserTuners({ ctx }: { ctx: DriverCtx<GeyserConfig> }) {
  const id = ctx.entityId.replace('geyser/', '');
  const g = (geysers as any[]).find((x) => x.id === id);
  if (!g || !g.tuneMat) return null;
  const ports = geyserPorts(g, ctx.cfg);
  const n = ports.meta.tuners;
  const fmtKg = (v: number) => Math.round(v * 100) / 100;
  return (
    <section className="flex flex-col gap-1.5">
      <OneCardSettingRow label={driverText('text.t263')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={n} min={0} max={5} step={1}
          className="w-full"
          onCommit={(raw) => {
            const value = Number(raw);
            if (Number.isFinite(value)) ctx.update({ tuners: Math.max(0, Math.min(5, Math.round(value))) });
          }} />
      </OneCardSettingRow>
      <CalculationDisclosure summary={n > 0
        ? driverText('dynamic.d105', { value0: n, value1: Math.round((1 + 0.2 * n) * 100) / 100, value2: g.tuneTempC * n })
        : driverText('text.t264')}>
        <MetricRows rows={n > 0 ? [
          { label: driverText('dynamic.d106', { value0: gameName(g.tuneMat) }), value: driverText('dynamic.d107', { value0: fmtKg(ports.meta.tunerAvgKgPerCycle) }) },
          { label: driverText('dynamic.d108', { value0: gameName(g.tuneMat) }), value: driverText('dynamic.d109', { value0: fmtKg(ports.meta.tunerActiveKgPerCycle) }) },
          { label: driverText('text.t265'), value: formatPowerW(GEOTUNER_POWER_W * n * ports.meta.eruptionFraction) },
          { label: driverText('text.t266'), value: formatPowerW(GEOTUNER_POWER_W * n) },
        ] : [
          { label: driverText('text.t267'), value: driverText('dynamic.d110', { value0: g.tuneTempC }) },
          { label: driverText('text.t268'), value: gameName(g.tuneMat) },
        ]} />
      </CalculationDisclosure>
    </section>
  );
}

// ── 间歇泉:默认快速拖条(平均产出 + 平均活跃时间)；可切到游戏分析面板口径直接填峰值/平均、喷发期、活跃期 ──
function GeyserRateControl({ ctx }: { ctx: DriverCtx<GeyserConfig> }) {
  const [invalidPeak, setInvalidPeak] = useState(false);
  const units = useUnitPreferences();
  const displayRate = unitPresentation('g/s', units);
  const rateLabel = (label: string) => label.replace('克/秒', displayRate.unit).replace('g/s', displayRate.unit);
  const id = ctx.entityId.replace('geyser/', '');
  const g = (geysers as any[]).find((x) => x.id === id);
  if (!g || g.fixedRate) return null;
  const cfg = normalizeGeyserConfig(g, ctx.cfg);
  const stats = deriveGeyserStats(g, cfg);
  // Only show the full draft in its original unit. Merely visiting a
  // rounded display in another unit must not rewrite the source.
  const peakDraft = flowKernelEnabled && cfg.gamePeakInput?.rawTime === units.time
    ? cfg.gamePeakInput.rawDisplayValue.replace(/^\+/, '').replace(/\.(?=[eE]|$)/, '.0') : undefined;
  const ports = geyserPorts(g, cfg);
  const update = (patch: Partial<GeyserConfig>) => ctx.update(patch);
  const fmt = (v: number) => (v >= 1000 ? driverText('dynamic.d111', { value0: Math.round(v / 10) / 100 }) : driverText('dynamic.d112', { value0: Math.round(v * 10) / 10 }));
  const fmtNum = (v: number, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits;
  const fmtPct = (v: number) => `${Math.round(v * 1000) / 10}%`;
  const numberClass = 'w-full';
  const switchMode = (mode: NonNullable<GeyserConfig['mode']>) => {
    if (mode === stats.mode) return;
    if (mode === 'game') {
      update({
        mode: 'game',
        gameRateMode: 'peak',
        gamePeakRateGs: stats.peakRateGs,
        gameAverageRateGs: stats.baseAverageRateGs,
        eruptionPeriodSec: stats.eruptionPeriodSec,
        eruptionDurationSec: stats.eruptionDurationSec,
        activePeriodCycles: stats.activePeriodCycles,
        activeDurationCycles: stats.activeDurationCycles,
      });
    } else {
      update({
        mode: 'quick',
        activeAvgGs: stats.activeAvgGs,
        eruptionPct: stats.eruptionPct,
        yearPct: stats.yearPct,
      });
    }
  };
  const setQuickPreset = (preset: 'min' | 'avg' | 'max') => {
    update({
      mode: 'quick',
      activeAvgGs: preset === 'min' ? geyserActiveAvgMinGs(g) : preset === 'max' ? geyserActiveAvgMaxGs(g) : g.activeAvg,
      eruptionPct: preset === 'min' ? g.iterPctMin : preset === 'max' ? g.iterPctMax : geyserIterationFraction(g),
      yearPct: preset === 'min' ? g.yearPctMin : preset === 'max' ? g.yearPctMax : geyserYearActiveFraction(g),
    });
  };
  const activeMin = geyserActiveAvgMinGs(g);
  const activeMax = geyserActiveAvgMaxGs(g);
  const secPerCycle = 600;
  const activeSec = stats.yearPct * secPerCycle;
  const yearPctMin = Number.isFinite(g.yearPctMin) ? g.yearPctMin : 0;
  const yearPctMax = Number.isFinite(g.yearPctMax) ? g.yearPctMax : 1;
  // 两条拖条的完整标尺取该间歇泉的全局可达范围，保持固定；另一项变化时只更新浅紫可调带。
  const quickAvgTrackMin = activeMin * yearPctMin;
  const quickAvgTrackMax = activeMax * yearPctMax;
  const activeSecTrackMin = yearPctMin * secPerCycle;
  const activeSecTrackMax = yearPctMax * secPerCycle;
  const activeTimeMinPct = Math.max(yearPctMin, activeMax > 0 ? stats.baseAverageRateGs / activeMax : yearPctMin);
  const activeTimeMaxPct = Math.min(yearPctMax, activeMin > 0 ? stats.baseAverageRateGs / activeMin : yearPctMax);
  const activeSecMin = activeTimeMinPct * secPerCycle;
  const activeSecMax = Math.max(activeSecMin, activeTimeMaxPct * secPerCycle);
  const quickAvgMin = activeMin * stats.yearPct;
  const quickAvgMax = activeMax * stats.yearPct;
  const quickAvgStep = Math.max(0.1, Math.round((quickAvgTrackMax - quickAvgTrackMin) / 200 * 10) / 10);
  const setQuickAverage = (averageGs: number) => {
    const yearPct = Math.max(stats.yearPct, 0.0001);
    const clamped = Math.max(quickAvgMin, Math.min(quickAvgMax, averageGs));
    update({ mode: 'quick', activeAvgGs: clamped / yearPct });
  };
  const setQuickActiveSeconds = (seconds: number) => {
    const clampedSeconds = Math.max(activeSecMin, Math.min(activeSecMax, seconds));
    const yearPct = Math.max(0.0001, clampedSeconds / secPerCycle);
    const activeAvgGs = stats.baseAverageRateGs / yearPct;
    update({ mode: 'quick', yearPct, activeAvgGs });
  };
  const preset = Math.abs(stats.activeAvgGs - geyserActiveAvgMinGs(g)) < 0.01
    && Math.abs(stats.eruptionPct - g.iterPctMin) < 0.0001
    && Math.abs(stats.yearPct - g.yearPctMin) < 0.0001
    ? 'min'
    : Math.abs(stats.activeAvgGs - geyserActiveAvgMaxGs(g)) < 0.01
      && Math.abs(stats.eruptionPct - g.iterPctMax) < 0.0001
      && Math.abs(stats.yearPct - g.yearPctMax) < 0.0001
      ? 'max'
      : Math.abs(stats.activeAvgGs - g.activeAvg) < 0.01
        && Math.abs(stats.eruptionPct - geyserIterationFraction(g)) < 0.0001
        && Math.abs(stats.yearPct - geyserYearActiveFraction(g)) < 0.0001
        ? 'avg'
        : 'custom';
  return (
    <section className="flex flex-col gap-1.5">
      <TwoCardSettingRow label={driverText('text.t269')}>
        <Seg value={stats.mode} onChange={switchMode}
          options={[{ v: 'quick', label: driverText('text.t270') }, { v: 'game', label: driverText('text.t271') }]} />
      </TwoCardSettingRow>
        {stats.mode === 'quick' ? (
          <>
            <TwoCardSettingRow label={driverText('text.t272')}>
              <Seg value={preset} onChange={(value) => value !== 'custom' && setQuickPreset(value)}
                options={[{ v: 'min', label: driverText('text.t273') }, { v: 'avg', label: driverText('text.t274') }, { v: 'max', label: driverText('text.t275') }]} />
            </TwoCardSettingRow>
            <div className="flex flex-col gap-0.5 pb-1">
              <OneCardSettingRow label={rateLabel(driverText('text.t276'))} labelClassName="text-xs font-bold text-ink">
                <DraftNumberInput key={displayRate.unit} value={presentationNumber(stats.baseAverageRateGs * displayRate.factor)} min={quickAvgMin * displayRate.factor} max={quickAvgMax * displayRate.factor} step={quickAvgStep * displayRate.factor}
                  className={numberClass} onCommit={(raw) => {
                    const value = Number(raw);
                    if (Number.isFinite(value)) setQuickAverage(value / displayRate.factor);
                  }} />
              </OneCardSettingRow>
              <RangeField value={stats.baseAverageRateGs} min={quickAvgTrackMin} max={quickAvgTrackMax}
                allowedMin={quickAvgMin} allowedMax={quickAvgMax} step={quickAvgStep}
                aria-label={driverText('text.t277')}
                aria-valuetext={driverText('dynamic.d113', { value0: fmtNum(stats.baseAverageRateGs, 1), value1: fmtNum(quickAvgMin, 1), value2: fmtNum(quickAvgMax, 1) })}
                onChange={(event) => setQuickAverage(Number(event.currentTarget.value))} />
            </div>
            <div className="flex flex-col gap-0.5 pb-1">
              <OneCardSettingRow label={driverText('text.t278')} labelClassName="text-xs font-bold text-ink">
                <DraftNumberInput value={Math.round(activeSec)} min={Math.round(activeSecMin)} max={Math.round(activeSecMax)} step={1}
                  className={numberClass} onCommit={(raw) => {
                    const value = Number(raw);
                    if (Number.isFinite(value)) setQuickActiveSeconds(value);
                  }} />
              </OneCardSettingRow>
              <RangeField value={activeSec} min={activeSecTrackMin} max={activeSecTrackMax}
                allowedMin={activeSecMin} allowedMax={activeSecMax} step={1}
                aria-label={driverText('text.t279')}
                aria-valuetext={driverText('dynamic.d114', { value0: Math.round(activeSec), value1: Math.round(activeSecMin), value2: Math.round(activeSecMax) })}
                onChange={(event) => setQuickActiveSeconds(Number(event.currentTarget.value))} />
            </div>
          </>
        ) : (
          <>
            <TwoCardSettingRow label={driverText('text.t280')}>
              <Seg value={stats.rateInputMode} onChange={(v) => update({
                mode: 'game',
                gameRateMode: v,
                gamePeakRateGs: stats.peakRateGs,
                gameAverageRateGs: stats.baseAverageRateGs,
              })} options={[{ v: 'peak', label: driverText('text.t257') }, { v: 'average', label: driverText('text.t255') }]} />
            </TwoCardSettingRow>
            <OneCardSettingRow label={rateLabel(driverText('text.t281'))} labelClassName="text-xs font-bold text-ink">
              <DraftNumberInput key={displayRate.unit} value={peakDraft ?? presentationNumber((stats.rateInputMode === 'peak' ? stats.peakRateGs : stats.baseAverageRateGs) * displayRate.factor)} min={0} step={0.1 * displayRate.factor}
                onBadInput={stats.rateInputMode === 'peak' ? () => setInvalidPeak(true) : undefined}
                onUnedited={stats.rateInputMode === 'peak' ? () => {} : undefined}
                className={numberClass} onCommit={(raw) => {
                  const value = Number(raw);
                  if (!Number.isFinite(value)) return;
                  const invalid = stats.rateInputMode === 'peak' && raw.trim() !== ''
                    && (!canStoreDecimal(raw.trim(), value) || (value > 0 && value / displayRate.factor === 0));
                  setInvalidPeak(invalid);
                  if (invalid) return;
                  update(stats.rateInputMode === 'peak'
                    ? { mode: 'game', gamePeakRateGs: Math.max(0, value / displayRate.factor),
                      gamePeakInput: flowKernelEnabled
                        ? { schemaVersion: 1, rawDisplayValue: raw.trim(), rawTime: units.time } : undefined }
                    : { mode: 'game', gameAverageRateGs: Math.max(0, value / displayRate.factor) });
                }} />
            </OneCardSettingRow>
            {invalidPeak && stats.rateInputMode === 'peak' && <p role="alert" className="text-xs text-danger">
              {i18n.t('common.decimalInputLimit', { ns: 'detail' })}
            </p>}
            <OneCardSettingRow label={driverText('text.t282')} labelClassName="text-xs font-bold text-ink">
              <DraftNumberInput value={fmtNum(stats.eruptionPeriodSec)} min={0.1} step={1} className={numberClass}
                onCommit={(raw) => {
                  const value = Number(raw);
                  if (Number.isFinite(value)) update({ mode: 'game', eruptionPeriodSec: Math.max(0.1, value) });
                }} />
            </OneCardSettingRow>
            <OneCardSettingRow label={driverText('text.t283')} labelClassName="text-xs font-bold text-ink">
              <DraftNumberInput value={fmtNum(stats.eruptionDurationSec)} min={0} max={stats.eruptionPeriodSec} step={1} className={numberClass}
                onCommit={(raw) => {
                  const value = Number(raw);
                  if (Number.isFinite(value)) update({ mode: 'game', eruptionDurationSec: Math.max(0, Math.min(stats.eruptionPeriodSec, value)) });
                }} />
            </OneCardSettingRow>
            <OneCardSettingRow label={driverText('text.t284')} labelClassName="text-xs font-bold text-ink">
              <DraftNumberInput value={fmtNum(stats.activePeriodCycles)} min={0.1} step={0.1} className={numberClass}
                onCommit={(raw) => {
                  const value = Number(raw);
                  if (Number.isFinite(value)) update({ mode: 'game', activePeriodCycles: Math.max(0.1, value) });
                }} />
            </OneCardSettingRow>
            <OneCardSettingRow label={driverText('text.t285')} labelClassName="text-xs font-bold text-ink">
              <DraftNumberInput value={fmtNum(stats.activeDurationCycles)} min={0} max={stats.activePeriodCycles} step={0.1} className={numberClass}
                onCommit={(raw) => {
                  const value = Number(raw);
                  if (Number.isFinite(value)) update({ mode: 'game', activeDurationCycles: Math.max(0, Math.min(stats.activePeriodCycles, value)) });
                }} />
            </OneCardSettingRow>
          </>
        )}
      <CalculationDisclosure summary={driverText('dynamic.d115', { value0: fmt(ports.meta.baseAverageRateGs), value1: fmtNum(ports.meta.baseAverageRateGs * 0.6, 2) })}>
        <MetricRows rows={[
          { label: driverText('text.t257'), value: fmt(ports.meta.peakRateGs) },
          { label: driverText('text.t286'), value: fmtPct(ports.meta.eruptionFraction) },
          { label: driverText('text.t287'), value: driverText('dynamic.d116', { value0: Math.round(activeSec) }) },
        ]} />
      </CalculationDisclosure>
    </section>
  );
}

type StandardDuplicantConfig = DuplicantConfig & { calorieSetting: string; foodIds: string[]; fixedPopulation?: number };

function DuplicantTraitControl({ ctx }: { ctx: DriverCtx<StandardDuplicantConfig> }) {
  const { cfg } = ctx;
  const stats = duplicantTraitStats(cfg, cfg.fixedPopulation);
  return (
    <section className="flex flex-col gap-2" data-duplicant-traits>
      <div className="text-[11px] leading-relaxed text-ink-soft">{driverText(stats.population == null ? 'traits.needFixed' : 'traits.hint')}</div>
      {stats.configured && stats.population != null && !stats.active && (
        <div role="alert" className="text-xs text-amber-700">{driverText('traits.invalid')}</div>
      )}
      {DUPLICANT_TRAITS.map(({ id }) => (
        <label key={id} className="flex items-center justify-between gap-3" data-duplicant-trait={id}>
          <span className="min-w-0 text-xs text-ink">
            {driverText(`traits.names.${id}`)}
            <span className="mt-0.5 block text-[10px] text-ink-soft">{driverText(`traits.effects.${id}`)}</span>
          </span>
          <DraftNumberInput value={stats.counts[id] ?? 0} min={0} max={stats.population} step={1}
            disabled={stats.population == null} className="w-20 shrink-0"
            onCommit={(raw) => {
              const value = Number(raw);
              if (Number.isSafeInteger(value) && value >= 0) ctx.update({ traitCounts: { ...stats.counts, [id]: value } });
            }} />
        </label>
      ))}
      {stats.active && stats.naturalGasGs > 0 && <div className="text-[11px] text-ink-soft">
        {driverText('traits.gasTotal', { value: flowLabel('Methane', stats.naturalGasGs * stats.population!) })}
      </div>}
    </section>
  );
}

function DuplicantFoodSelect({ ctx }: { ctx: DriverCtx<StandardDuplicantConfig> }) {
  const available = (foods as { id: string; name?: string; calories?: number }[])
    .filter((food) => typeof food.calories === 'number' && food.calories > 0);
  const validIds = new Set(available.map((food) => food.id));
  const selected = [...new Set(ctx.cfg.foodIds.filter((id) => validIds.has(id)))];
  const setFoods = (ids: string[]) => ctx.getState().setProcessFoods(
    ctx.nodeId,
    [...new Set(ids.filter((id) => validIds.has(id)))],
  );
  const demandKcal = duplicantCaloriesPerCycle(ctx.proc.foodKcalPerCycle ?? 1000,
    calorieMult(ctx.cfg.calorieSetting), ctx.cfg, ctx.cfg.fixedPopulation);
  const items = available.map((food) => ({
    id: food.id,
    title: gameName(food.id),
    iconSrc: iconUrl(food.id),
    selectedDetail: driverText('dynamic.d117', { value0: selected.length > 1 ? 'max ' : '', value1: Math.round(demandKcal) }),
    candidateDetail: `${Math.round(food.calories!)} kcal/kg`,
    searchText: `${gameName(food.id)} ${food.id}`,
  }));
  return (
    <div data-duplicant-foods>
      <SquareCardPicker
        title={driverText('text.t125')}
        items={items}
        selectedIds={selected}
        mode="ordered-multi"
        minSelected={0}
        addLabel={driverText('text.t126')}
        searchPlaceholder={driverText('text.t127')}
        countNoun={driverText('text.t082')}
        onChange={setFoods}
      />
    </div>
  );
}

function MultiplierDifficultySelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { id: string; label: string; mult: number }[];
  onChange: (value: string) => void;
}) {
  return (
    <SelectSettingRow label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.id} value={option.id}>{optionText('difficulty', option.id)} ×{option.mult}</option>
        ))}
    </SelectSettingRow>
  );
}

function DuplicantHungerDifficulty({ ctx }: { ctx: DriverCtx<StandardDuplicantConfig> }) {
  const setting = CALORIE_SETTINGS.find((option) => option.id === ctx.cfg.calorieSetting)
    ?? CALORIE_SETTINGS[2];
  return (
    <MultiplierDifficultySelect
      label={driverText('text.t288')}
      value={setting.id}
      options={CALORIE_SETTINGS}
      onChange={(calorieSetting) => ctx.update({ calorieSetting })}
    />
  );
}

function BionicPowerDifficulty({ ctx }: { ctx: DriverCtx<BionicConfig> }) {
  const setting = BIONIC_POWER_SETTINGS.find((option) => option.id === (ctx.cfg.power ?? 'default'))
    ?? BIONIC_POWER_SETTINGS[2];
  return (
    <MultiplierDifficultySelect
      label={driverText('text.t289')}
      value={setting.id}
      options={BIONIC_POWER_SETTINGS}
      onChange={(power) => ctx.update({ power })}
    />
  );
}

type VisualCardOption<T extends string> = {
  v: T;
  label: string;
  iconId?: string;
  iconText?: string;
  sub: string;
  title?: string;
  bars?: number;
};

const WASTE_VISUALS: Record<DuplicantWasteMode, { iconId?: string; iconText?: string; sub: string }> = {
  none: { iconId: 'ui/none', get sub() { return driverText('text.t056'); } },
  pee: { iconId: 'DirtyWater', get sub() { return driverText('dynamic.d118', { value0: PEE_KG_PER_CYCLE }); } },
  outhouse: { get sub() { return driverText('text.t290'); } },
  flush: { get sub() { return driverText('text.t291'); } },
  wall: { get sub() { return driverText('text.t292'); } },
};

const WASH_VISUALS: Record<DuplicantWashMode, { iconId?: string; iconText?: string; sub: string }> = {
  none: { iconId: 'ui/none', get sub() { return driverText('text.t056'); } },
  basin: { get sub() { return driverText('text.t291'); } },
  sink: { get sub() { return driverText('text.t291'); } },
  sanitizer: { get sub() { return driverText('text.t293'); } },
};

const SHOWER_VISUALS: Record<DuplicantShowerMode, { iconId?: string; iconText?: string; sub: string }> = {
  none: { iconId: 'ui/none', get sub() { return driverText('text.t056'); } },
  shower: { get sub() { return driverText('text.t294'); } },
};

const WATER_COOLER_VISUALS: Record<DuplicantWaterCoolerMode, { iconId?: string; iconText?: string; sub: string }> = {
  none: { iconId: 'ui/none', get sub() { return driverText('text.t056'); } },
  water: { iconId: 'Water', get sub() { return driverText('text.t295'); } },
  milk: { iconId: 'Milk', get sub() { return driverText('text.t295'); } },
  ink: { iconId: 'Ink', get sub() { return driverText('text.t295'); } },
};

const DRINK_VISUALS: Record<DuplicantDrinkMode, { iconId?: string; iconText?: string; sub: string }> = {
  none: { iconId: 'ui/none', get sub() { return driverText('text.t056'); } },
  espresso: { get sub() { return driverText('text.t296'); } },
  soda: { get sub() { return driverText('text.t297'); } },
  juicer: { get sub() { return driverText('text.t298'); } },
};

const SAUNA_VISUALS: Record<DuplicantSaunaMode, { iconId?: string; iconText?: string; sub: string }> = {
  none: { iconId: 'ui/none', get sub() { return driverText('text.t056'); } },
  sauna: { get sub() { return driverText('text.t299'); } },
};

const HOT_TUB_VISUALS: Record<DuplicantHotTubMode, { iconId?: string; iconText?: string; sub: string }> = {
  none: { iconId: 'ui/none', get sub() { return driverText('text.t056'); } },
  hotTub: { get sub() { return driverText('text.t300'); } },
};

function duplicantFacilityOptions<T extends string>(
  options: { id: T; label: string; facilityId?: string }[],
  visuals: Record<T, { iconId?: string; iconText?: string; sub: string }>,
): VisualCardOption<T>[] {
  return options.map((o) => {
    const def = o.facilityId ? duplicantFacilityByProcessId.get(o.facilityId) : undefined;
    const proc = o.facilityId ? processById.get(o.facilityId) : undefined;
    const visual = visuals[o.id];
    return {
      v: o.id,
      label: facilityOptionName(o),
      iconId: visual.iconId ?? proc?.entityId,
      iconText: visual.iconText,
      sub: visual.sub,
      title: def ? optionText('facilityNote', o.id) : undefined,
    };
  });
}

function VisualCardGrid<T extends string>({ label, value, options, onChange, showLabel = true, muted = false, disabled = false }: {
  label: string;
  value: T;
  options: VisualCardOption<T>[];
  onChange: (v: T) => void;
  showLabel?: boolean;
  muted?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {showLabel && <div className="text-xs font-bold text-ink">{label}</div>}
      <SquareCardGrid role="group" aria-label={label}>
        {options.map((o) => {
          const selected = o.v === value;
          const visual = o.bars ? (
            <span className="flex h-11 w-11 items-end justify-center gap-0.5" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((bar) => (
                <span key={bar}
                  className={`w-1.5 rounded-sm ${bar <= o.bars! ? (selected ? 'bg-accent-fill' : 'bg-ink-soft') : 'bg-surface-hover'}`}
                  style={{ height: `${8 + bar * 3}px` }} />
              ))}
            </span>
          ) : !o.iconId ? (
            <span className={`flex h-11 w-11 items-center justify-center border text-[13px] font-bold ${
              selected ? 'border-accent/35 bg-accent-surface text-accent' : 'border-border bg-surface-subtle text-ink-soft'
            }`}>{o.iconText ?? driverText('text.t301')}</span>
          ) : undefined;
          return (
            <SquareOptionCard key={o.v}
              icon={visual}
              iconSrc={o.iconId ? iconUrl(o.iconId) : undefined}
              iconClassName="h-11 w-11"
              title={o.label}
              detail={o.sub}
              selected={selected}
              muted={muted}
              disabled={disabled}
              titleClassName={selected ? 'text-accent' : 'text-ink'}
              detailClassName={selected ? 'text-accent/75' : 'text-ink-soft'}
              actionLabel={`${label}${driverText('options.punctuation.colon')}${o.label}`}
              onActivate={() => onChange(o.v)}
              rootProps={{ title: o.title ?? o.label }}
            />
          );
        })}
      </SquareCardGrid>
    </div>
  );
}

function MinionGarnishControl({
  garnish: rawGarnish,
  model,
  calorieMultiplier,
  onChange,
  showLabel = true,
  showDisableOption = true,
}: {
  garnish: DuplicantConfig['garnish'];
  model: MinionModel;
  calorieMultiplier?: number;
  onChange: (garnish: NonNullable<DuplicantConfig['garnish']>) => void;
  showLabel?: boolean;
  showDisableOption?: boolean;
}) {
  const garnish = normalizeMinionGarnishConfig(rawGarnish);
  const stats = minionGarnishStats({
    config: garnish,
    model,
    ...(model === 'standard' ? { calorieMultiplier } : {}),
  });
  const defaultStats = minionGarnishStats({
    config: { ...garnish, frequencyMode: 'calculated' },
    model,
    ...(model === 'standard' ? { calorieMultiplier } : {}),
  });
  const options: VisualCardOption<MinionGarnishKind>[] = [
    ...(showDisableOption ? [{ v: 'none' as const, label: driverText('text.t062'), iconId: 'ui/none', get sub() { return driverText('text.t056'); } }] : []),
    ...MINION_GARNISH_DEFINITIONS.map((definition) => ({
      v: definition.kind,
      label: gameName(definition.materialId),
      iconId: definition.materialId,
      sub: driverText('dynamic.d119', { value0: definition.massPerUseG, value1: definition.morale }),
      title: driverText('dynamic.d120', { value0: gameName(definition.materialId), value1: definition.massPerUseG, value2: model === 'bionic' ? definition.bionicDurationCycles : definition.standardDurationCycles, value3: definition.stressDeltaPerCycle == null ? '' : driverText('dynamic.d121', { value0: definition.stressDeltaPerCycle }), value4: definition.dlc ? `${driverText('options.punctuation.comma')}${definition.dlc}` : '' }),
    })),
  ];
  const update = (patch: Partial<NonNullable<DuplicantConfig['garnish']>>) => onChange(
    normalizeMinionGarnishConfig({ ...garnish, ...patch }),
  );
  return (
    <>
      <VisualCardGrid
        label={driverText('text.t302')}
        value={garnish.kind}
        options={options}
        onChange={(kind) => update({ kind })}
        showLabel={showLabel}
      />
      {garnish.kind !== 'none' && (
        <>
          <TwoCardSettingRow label={driverText('text.t303')}>
            <DirectRateInput
              value={stats.usesPerCycle}
              defaultValue={defaultStats.usesPerCycle}
              mode={garnish.frequencyMode}
              unit={driverText('text.t304')}
              onManualValue={(usesPerCycle) => update({
                frequencyMode: 'manual',
                usesPerCycle: normalizeMinionGarnishUsesPerCycle(usesPerCycle, garnish.usesPerCycle),
              })}
              onAuto={() => update({ frequencyMode: 'calculated' })}
            />
          </TwoCardSettingRow>
          {stats.definition && (
            <CalculationDisclosure summary={driverText('dynamic.d122', { value0: round3(stats.massPerCycleG), value1: stats.effectDurationCycles })}>
              <div className="font-semibold text-ink">{driverText('jsx.j092')}{stats.definition.massPerUseG}g {gameName(stats.definition.materialId)}</div>
              <div>
                {model === 'standard' ? driverText('text.t305') : driverText('text.t306')}
                {stats.definition.kind === 'caviar' ? driverText('text.t307') : ''}
              </div>
            </CalculationDisclosure>
          )}
        </>
      )}
    </>
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

function DirectRateInput({
  value,
  defaultValue,
  mode,
  unit,
  onManualValue,
  onAuto,
  compact = false,
}: {
  value: number;
  defaultValue: number;
  mode: 'calculated' | 'manual';
  unit: string;
  onManualValue: (value: number) => void;
  onAuto: () => void;
  compact?: boolean;
}) {
  const matchesDefault = Math.abs(value - defaultValue) < 1e-9;
  const usesDefault = mode === 'calculated' || matchesDefault;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5" data-direct-rate-input>
      <DraftNumberInput
        value={Number(value.toFixed(9))}
        min={0}
        step={0.1}
        fieldSize={compact ? 'compact' : 'standard'}
        tone={usesDefault ? 'default' : 'accent'}
        className={compact ? 'w-14' : 'w-20'}
        onCommit={(raw) => {
          const parsed = Number(raw);
          if (raw.trim() === '' || !Number.isFinite(parsed)) return;
          const nextValue = Math.max(0, parsed);
          if (Math.abs(nextValue - defaultValue) < 1e-9) onAuto();
          else onManualValue(nextValue);
        }}
      />
      <span className={`${compact ? 'text-[9px]' : 'text-[11px]'} shrink-0 text-ink-soft`}>{unit}</span>
      {usesDefault ? (
        <span className="flex h-8 w-12 shrink-0 items-center justify-center text-[10px] font-semibold text-ink-soft"
          title={driverText('text.t308')}>{driverText('jsx.j093')}</span>
      ) : (
        <button type="button" onClick={onAuto}
          title={driverText('text.t309')}
          className="flex h-8 w-12 shrink-0 items-center justify-center border-0 bg-transparent p-0 text-[10px] font-semibold text-accent transition hover:underline focus-visible:outline-none focus-visible:underline">
          {driverText('jsx.j094')}</button>
      )}
    </div>
  );
}

function DuplicantAtmoSuitControl({ ctx }: { ctx: DriverCtx<StandardDuplicantConfig> }) {
  const stats = atmoSuitWearStats(ctx.cfg);
  const updateWearPercent = (value: number) => ctx.update({
    atmoSuitWearPercent: normalizeAtmoSuitWearPercent(value),
  });
  const difficulty = ATMO_SUIT_DURABILITY_OPTIONS.find((option) => (
    option.id === stats.durabilitySetting
  )) ?? ATMO_SUIT_DURABILITY_OPTIONS[2];
  return (
    <div className="flex w-full flex-col gap-0">
            <CalculationDisclosure
              summary={stats.averageCyclesPerRepair ? driverText('dynamic.d123', { value0: round3(stats.averageCyclesPerRepair) }) : driverText('text.t310')}
            >
              <div className="font-semibold text-ink">
                {driverText('jsx.j095')}{round3(stats.durabilityLossPerCycle * 100)}{driverText('jsx.j096')}{round3(stats.repairsPerCycle)} {driverText('jsx.j097')}</div>
              <div>
                {round3(stats.wornCycleFraction)} × {ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE}
                {' × '}{stats.difficultyMultiplier} × {stats.trainingMultiplier}
              </div>
              <div>{optionText('durabilityNote', difficulty.id)} {driverText('jsx.j098')}</div>
            </CalculationDisclosure>
            <OneCardSettingRow label={driverText('text.t311')} labelClassName="text-xs font-bold text-ink">
              <DraftNumberInput
                value={Math.round(stats.wearPercent * 100) / 100}
                min={0}
                max={100}
                step={1}
                onCommit={(raw) => {
                  const value = Number(raw);
                  if (Number.isFinite(value)) updateWearPercent(value);
                }}
                className="w-full"
              />
            </OneCardSettingRow>
            <SelectSettingRow label={driverText('text.t312')} value={stats.durabilitySetting}
              onChange={(event) => ctx.update({
                atmoSuitDurabilitySetting: event.target.value as AtmoSuitDurabilitySetting,
              })}>
                {ATMO_SUIT_DURABILITY_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{optionText('durability', option.id)} ×{option.multiplier}</option>
                ))}
            </SelectSettingRow>
            <TwoCardSettingRow label={driverText('text.t313')}>
              <Seg value={stats.sustainabilityTraining}
                onChange={(atmoSuitSustainabilityTraining) => ctx.update({ atmoSuitSustainabilityTraining })}
                options={[{ v: false, label: driverText('text.t314') }, { v: true, label: driverText('text.t315') }]} />
            </TwoCardSettingRow>
    </div>
  );
}

const bionicBatteryOptions = (power?: string): VisualCardOption<BionicConfig['battery']>[] => {
  const pm = bionicPowerMult(power);
  return BIONIC_BATTERIES.map((b) => ({
    v: b.id,
    label: gameName(b.mat),
    iconId: b.mat,
    sub: b.empty ? driverText('dynamic.d124', { value0: round2(pm) }) : driverText('dynamic.d125', { value0: round2(pm) }),
  }));
};

const bionicLubricantOptions = (): VisualCardOption<BionicConfig['lubricant']>[] =>
  BIONIC_LUBRICANTS.map((l) => ({
    v: l.id,
    label: gameName(l.id),
    iconId: l.id,
    sub: l.count ? driverText('dynamic.d126', { value0: BIONIC_STICK_PER_CYCLE }) : driverText('dynamic.d127', { value0: BIONIC_OIL_KG_CYCLE }),
  }));

function BionicConfigNote({ cfg }: { cfg: BionicConfig }) {
  const bat = BIONIC_BATTERIES.find((b) => b.id === cfg.battery) ?? BIONIC_BATTERIES[0];
  const lub = BIONIC_LUBRICANTS.find((l) => l.id === cfg.lubricant) ?? BIONIC_LUBRICANTS[0];
  const pm = bionicPowerMult(cfg.power);
  const lubricantRate = lub.count ? driverText('dynamic.d128', { value0: BIONIC_STICK_PER_CYCLE }) : `${BIONIC_OIL_KG_CYCLE}kg`;
  return (
    <CalculationDisclosure summary={driverText('dynamic.d129', { value0: gameName(bat.mat), value1: round2(pm) })}>
      <MetricRows rows={[
        { label: driverText('text.t316'), value: driverText('dynamic.d130', { value0: round2(pm), value1: bat.empty ? driverText('text.t317') : '' }) },
        { label: driverText('text.t318'), value: driverText('text.t319') },
        { label: driverText('text.t320'), value: cfg.lubricated ? driverText('dynamic.d131', { value0: gameName(lub.id), value1: lubricantRate }) : driverText('text.t056') },
        ...(cfg.lubricated ? [{ label: driverText('text.t321'), value: driverText('dynamic.d132', { value0: BIONIC_OIL_KG_CYCLE }) }] : []),
      ]} />
      <p className="mt-2">{driverText('jsx.j099')}</p>
    </CalculationDisclosure>
  );
}

function BionicMicrochipControl({ ctx }: { ctx: DriverCtx<BionicConfig> }) {
  const seconds = normalizeBionicMicrochipBedtimeSeconds(ctx.cfg.microchipBedtimeSeconds);
  const enabled = seconds > 0;
  const rememberedSeconds = normalizeBionicMicrochipBedtimeSeconds(ctx.cfg.microchipLastBedtimeSeconds);
  const shownSeconds = enabled
    ? seconds
    : rememberedSeconds > 0 ? rememberedSeconds : BIONIC_MICROCHIP_PRODUCTION_SECONDS;
  const chipsPerCycle = bionicMicrochipsPerCycle(shownSeconds);
  const commitSeconds = (raw: string) => {
    const value = Number(raw);
    const next = Number.isFinite(value)
      ? normalizeBionicMicrochipBedtimeSeconds(value)
      : shownSeconds;
    ctx.update({
      microchipBedtimeSeconds: next,
      microchipLastBedtimeSeconds: next > 0 ? next : shownSeconds,
    });
  };
  return (
    <section className="flex flex-col gap-1.5">
      <OneCardSettingRow label={driverText('text.t322')} labelClassName="text-xs font-bold text-ink">
        <DraftNumberInput value={shownSeconds} min={1} max={BIONIC_MICROCHIP_MAX_BEDTIME_SECONDS_PER_CYCLE} step={1}
          onCommit={commitSeconds}
          className="w-full" />
      </OneCardSettingRow>
      <CalculationDisclosure summary={driverText('dynamic.d133', { value0: tuneNumber(chipsPerCycle, 4) })}>
        <div className="font-semibold text-ink">
          {tuneNumber(shownSeconds, 1)} ÷ {BIONIC_MICROCHIP_PRODUCTION_SECONDS} = {tuneNumber(chipsPerCycle, 4)} {driverText('jsx.j100')}</div>
        <div>{driverText('jsx.j101')}</div>
      </CalculationDisclosure>
    </section>
  );
}

function DuplicantFacilityUseControl({
  ctx,
  kind,
}: {
  ctx: DriverCtx<StandardDuplicantConfig>;
  kind: DuplicantAdjustableFacilityKind;
}) {
  const cfg = ctx.cfg;
  const use = duplicantFacilityUseSettingForKind(kind, cfg);
  const stored = cfg.facilityUses?.[kind];
  const updateUse = (patch: { mode?: 'calculated' | 'manual'; usesPerCycle?: number }) => ctx.update({
    facilityUses: {
      ...(cfg.facilityUses ?? {}),
      [kind]: {
        ...(stored ?? {}),
        mode: stored?.mode === 'manual' ? 'manual' : 'calculated',
        usesPerCycle: normalizeDuplicantFacilityUsesPerCycle(stored?.usesPerCycle, use.calculatedUsesPerCycle),
        ...patch,
      },
    },
  });
  return (
    <TwoCardSettingRow label={driverText('text.t323')}>
      <DirectRateInput
        value={use.mode === 'manual' ? use.usesPerCycle : use.calculatedUsesPerCycle}
        defaultValue={use.calculatedUsesPerCycle}
        mode={use.mode}
        unit={driverText('text.t324')}
        onManualValue={(usesPerCycle) => updateUse({
          mode: 'manual',
          usesPerCycle: normalizeDuplicantFacilityUsesPerCycle(usesPerCycle, use.calculatedUsesPerCycle),
        })}
        onAuto={() => updateUse({ mode: 'calculated' })}
      />
    </TwoCardSettingRow>
  );
}

function MinionFacilityUseControl({
  services,
  model,
  kind,
  onChange,
}: {
  services: MinionServicesConfig;
  model: MinionModel;
  kind: MinionSharedFacilityKind;
  onChange: (services: MinionServicesConfig) => void;
}) {
  const use = duplicantFacilityUseSettingForKind(kind, services, model);
  const stored = services.facilityUses?.[kind];
  const updateUse = (patch: {
    mode?: 'calculated' | 'manual';
    usesPerCycle?: number;
    inRecreationRoom?: boolean;
  }) => onChange(
    normalizeMinionServicesConfig({
      ...services,
      facilityUses: {
        ...(services.facilityUses ?? {}),
        [kind]: {
          ...(stored ?? {}),
          mode: stored?.mode === 'manual' ? 'manual' : 'calculated',
          usesPerCycle: normalizeDuplicantFacilityUsesPerCycle(stored?.usesPerCycle, use.calculatedUsesPerCycle),
          ...patch,
        },
      },
    }, model),
  );
  const effectCycles = DUPLICANT_RECREATION_EFFECT_CYCLES[kind];
  const recreation = effectCycles != null;
  const stats = recreation
    ? minionRecreationUseStats(model, effectCycles, use.inRecreationRoom)
    : undefined;
  return (
    <>
      {recreation && (
        <TwoCardSettingRow label={driverText('text.t325')}>
          <Seg
            value={use.inRecreationRoom}
            options={[
              { v: true, label: driverText('text.t326') },
              { v: false, label: driverText('text.t327') },
            ]}
            onChange={(inRecreationRoom) => updateUse({ inRecreationRoom })}
          />
        </TwoCardSettingRow>
      )}
      <TwoCardSettingRow label={driverText('text.t323')}>
        <DirectRateInput
          value={use.mode === 'manual' ? use.usesPerCycle : use.calculatedUsesPerCycle}
          defaultValue={use.calculatedUsesPerCycle}
          mode={use.mode}
          unit={driverText('text.t324')}
          onManualValue={(usesPerCycle) => updateUse({
            mode: 'manual',
            usesPerCycle: normalizeDuplicantFacilityUsesPerCycle(usesPerCycle, use.calculatedUsesPerCycle),
          })}
          onAuto={() => updateUse({ mode: 'calculated' })}
        />
      </TwoCardSettingRow>
      {kind === 'spaceRacerTurbo' && (
        <p className="text-xs text-muted">
          {driverText('u60Recreation.vomit', {
            mass: SPACE_RACER_TURBO.vomitKg,
            material: gameName(SPACE_RACER_TURBO.vomitMaterial[model]),
          })}
        </p>
      )}
      {stats && (
        <CalculationDisclosure summary={driverText('dynamic.d134', { value0: round3(stats.usesPerCycle) })}>
          <div className="font-semibold text-ink">
            {stats.inRecreationRoom
              ? driverText('dynamic.d135', { value0: round3(stats.intervalCycles), value1: round3(stats.usesPerCycle) })
              : driverText('dynamic.d136', { value0: round3(stats.intervalCycles), value1: round3(stats.usesPerCycle) })}
          </div>
          <div>{driverText('jsx.j102')}{stats.scheduleCycles} {driverText('jsx.j103')}{stats.effectCycles} {driverText('jsx.j104')}</div>
          <div>
            {stats.inRecreationRoom
              ? driverText('text.t328')
              : driverText('text.t329')}
          </div>
          <div>{driverText('jsx.j105')}</div>
        </CalculationDisclosure>
      )}
    </>
  );
}

function MinionMedicines({
  services,
  model,
  onChange,
}: {
  services: MinionServicesConfig;
  model: MinionModel;
  onChange: (services: MinionServicesConfig) => void;
}) {
  const updateMedicine = (medicineId: MinionMedicineId, patch: {
    enabled?: boolean;
    mode?: 'calculated' | 'manual';
    usesPerCycle?: number;
  }) => onChange(normalizeMinionServicesConfig({
    ...services,
    medicines: {
      ...(services.medicines ?? {}),
      [medicineId]: { ...(services.medicines?.[medicineId] ?? {}), ...patch },
    },
  }, model));
  const enabledMedicines = MINION_MEDICINES.filter((medicine) => (
    minionMedicineUseSetting(medicine.id, services).enabled
  ));
  return (
    <section className="flex flex-col gap-2" aria-label={driverText('text.t330')}>
      <SquareCardGrid>
        {MINION_MEDICINES.map((medicine) => {
          const use = minionMedicineUseSetting(medicine.id, services);
          return (
            <SquareOptionCard key={medicine.id}
              iconSrc={iconUrl(medicine.id)}
              iconClassName="h-10 w-10"
              title={gameName(medicine.id)}
              selected={use.enabled}
              titleClassName={use.enabled ? 'text-accent' : 'text-ink'}
              actionLabel={`${use.enabled ? driverText('text.t331') : driverText('text.t332')} ${gameName(medicine.id)}`}
              onActivate={() => updateMedicine(medicine.id, { enabled: !use.enabled })}
            />
          );
        })}
      </SquareCardGrid>
      {enabledMedicines.map((medicine) => {
        const use = minionMedicineUseSetting(medicine.id, services);
        return (
          <TwoCardSettingRow key={medicine.id} label={driverText('dynamic.d137', { value0: gameName(medicine.id) })}>
            <DirectRateInput
              value={use.usesPerCycle}
              defaultValue={use.calculatedUsesPerCycle}
              mode={use.mode}
              unit={driverText('text.t333')}
              onManualValue={(usesPerCycle) => updateMedicine(medicine.id, { mode: 'manual', usesPerCycle })}
              onAuto={() => updateMedicine(medicine.id, { mode: 'calculated' })}
            />
          </TwoCardSettingRow>
        );
      })}
    </section>
  );
}

type SharedFacilityModuleKind = 'wash' | 'waterCooler' | 'drink' | 'sauna' | 'hotTub';

function SharedFacilityModuleEditor({
  services,
  model,
  kind,
  onChange,
}: {
  services: MinionServicesConfig;
  model: MinionModel;
  kind: SharedFacilityModuleKind;
  onChange: (services: MinionServicesConfig) => void;
}) {
  const patch = (next: Partial<MinionServicesConfig>) => onChange(
    normalizeMinionServicesConfig({ ...services, ...next }, model),
  );
  const picker = kind === 'wash' ? (
    <VisualCardGrid
      label={driverText('text.t334')}
      value={services.washMode ?? 'none'}
      options={duplicantFacilityOptions(DUPLICANT_WASH_OPTIONS, WASH_VISUALS).filter((option) => option.v !== 'none')}
      onChange={(washMode) => patch({ washMode })}
      showLabel={false}
    />
  ) : kind === 'waterCooler' ? (
    <VisualCardGrid
      label={driverText('text.t335')}
      value={services.waterCoolerMode ?? 'none'}
      options={duplicantFacilityOptions(DUPLICANT_WATER_COOLER_OPTIONS, WATER_COOLER_VISUALS).filter((option) => option.v !== 'none')}
      onChange={(waterCoolerMode) => patch({ waterCoolerMode })}
      showLabel={false}
    />
  ) : kind === 'drink' ? (
    <VisualCardGrid
      label={driverText('text.t336')}
      value={services.drinkMode ?? 'none'}
      options={duplicantFacilityOptions(DUPLICANT_DRINK_OPTIONS, DRINK_VISUALS).filter((option) => option.v !== 'none')}
      onChange={(drinkMode) => patch({ drinkMode })}
      showLabel={false}
    />
  ) : kind === 'sauna' ? (
    <VisualCardGrid
      label={driverText('text.t337')}
      value={services.saunaMode ?? 'none'}
      options={duplicantFacilityOptions(DUPLICANT_SAUNA_OPTIONS, SAUNA_VISUALS).filter((option) => option.v !== 'none')}
      onChange={(saunaMode) => patch({ saunaMode })}
      showLabel={false}
    />
  ) : (
    <VisualCardGrid
      label={driverText('text.t338')}
      value={services.hotTubMode ?? 'none'}
      options={duplicantFacilityOptions(DUPLICANT_HOT_TUB_OPTIONS, HOT_TUB_VISUALS).filter((option) => option.v !== 'none')}
      onChange={(hotTubMode) => patch({ hotTubMode })}
      showLabel={false}
    />
  );
  const enabled = kind === 'wash' ? services.washMode !== 'none'
    : kind === 'waterCooler' ? services.waterCoolerMode !== 'none'
      : kind === 'drink' ? services.drinkMode !== 'none'
        : kind === 'sauna' ? services.saunaMode !== 'none'
          : services.hotTubMode !== 'none';

  return (
    <>
      {picker}
      {enabled && (
        <MinionFacilityUseControl services={services} model={model} kind={kind} onChange={onChange} />
      )}
    </>
  );
}

function optionLabel<T extends string>(options: readonly { id: T; label: string; facilityId?: string }[], id: T | undefined): string {
  const option = options.find((candidate) => candidate.id === id);
  return option ? facilityOptionName(option) : driverText('text.t339');
}

function facilityModuleIcon<T extends string>(
  options: readonly { id: T; facilityId?: string }[],
  id: T | undefined,
  fallbackEntityId: string,
): string {
  const processId = options.find((option) => option.id === id)?.facilityId;
  return iconUrl(processId ? processById.get(processId)?.entityId ?? fallbackEntityId : fallbackEntityId);
}

function DuplicantPajamaDreamingControl({ ctx }: { ctx: DriverCtx<StandardDuplicantConfig> }) {
  const stats = pajamaDreamJournalStats(ctx.cfg.pajamaDreaming);
  const updateBlocks = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) return;
    ctx.update({
      pajamaDreaming: normalizePajamaDreamingConfig({
        ...stats.config,
        sleepBlocksPerCycle: parsed,
      }),
    });
  };
  return (
    <section className="flex flex-col gap-1.5" data-pajama-dreaming>
      <OneCardSettingRow label={driverText('text.t340')} labelClassName="text-xs font-bold text-ink">
        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <DraftNumberInput
            value={stats.config.sleepBlocksPerCycle}
            min={0}
            max={MAX_SLEEP_BLOCKS_PER_CYCLE}
            step={1}
            onCommit={updateBlocks}
            className="w-full"
          />
          <span className="shrink-0 text-[11px] text-ink-soft">{driverText('jsx.j106')}</span>
        </div>
      </OneCardSettingRow>
      <CalculationDisclosure summary={driverText('dynamic.d138', { value0: round3(stats.scheduledJournalsPerCycle) })}>
        <MetricRows rows={[
          { label: driverText('text.t341'), value: driverText('dynamic.d139', { value0: stats.config.sleepBlocksPerCycle, value1: DREAM_SECONDS_PER_SCHEDULE_BLOCK }) },
          { label: driverText('text.t342'), value: driverText('dynamic.d140', { value0: stats.scheduledDreamSecondsPerCycle }) },
          { label: driverText('text.t343'), value: driverText('dynamic.d141', { value0: round3(stats.scheduledJournalsPerCycle) }), tone: 'positive' },
        ]} />
        <div className="mt-1 font-semibold text-ink">
          {stats.config.sleepBlocksPerCycle} ÷ {DREAM_BLOCKS_PER_JOURNAL} = {round3(stats.scheduledJournalsPerCycle)} {driverText('jsx.j107')}</div>
        <div>{driverText('jsx.j108')}{DREAM_SECONDS_PER_JOURNAL} {driverText('jsx.j109')}</div>
        <div>{driverText('jsx.j110')}</div>
        <div>{driverText('jsx.j111')}</div>
        <div>{driverText('jsx.j112')}</div>
      </CalculationDisclosure>
    </section>
  );
}

function DuplicantAddonModules({ ctx }: { ctx: DriverCtx<StandardDuplicantConfig> }) {
  const cfg = ctx.cfg;
  const traits = duplicantTraitStats(cfg, cfg.fixedPopulation);
  const breathing = duplicantBreathingStats(cfg, cfg.fixedPopulation);
  const pollutedBreathing = duplicantBreathingStats({ ...cfg, pollutedOxygen: true }, cfg.fixedPopulation);
  const services = minionServicesFromDuplicant(cfg);
  const updateServices = (next: MinionServicesConfig) => ctx.update({
    services: normalizeMinionServicesConfig(next, 'standard'),
  });
  const patchServices = (patch: Partial<MinionServicesConfig>) => updateServices({ ...services, ...patch });
  const facilityUseSummary = (kind: DuplicantAdjustableFacilityKind): string => {
    const use = duplicantFacilityUseSettingForKind(kind, cfg, 'standard');
    return driverText('dynamic.d142', { value0: use.mode === 'manual' ? driverText('text.t344') : driverText('text.t345'), value1: round3(use.usesPerCycle) });
  };
  const garnish = normalizeMinionGarnishConfig(cfg.garnish);
  const garnishStats = minionGarnishStats({
    config: garnish,
    model: 'standard',
    calorieMultiplier: duplicantGarnishCalorieMultiplier(calorieMult(cfg.calorieSetting), cfg, cfg.fixedPopulation),
  });
  const atmoSuit = atmoSuitWearStats(cfg);
  const pajamaDreaming = pajamaDreamJournalStats(cfg.pajamaDreaming);
  const wasteMode = cfg.wasteMode ?? 'none';
  const showerMode = cfg.showerMode ?? 'none';
  const activeMedicines = MINION_MEDICINES.filter((medicine) => (
    minionMedicineUseSetting(medicine.id, services).enabled
  ));
  const wasteSummary = wasteMode === 'pee'
    ? WASTE_VISUALS.pee.sub
    : driverText('dynamic.d143', { value0: optionLabel(DUPLICANT_WASTE_OPTIONS, wasteMode) });
  const modules: AddonModuleDescriptor[] = [
    ...spaceRacerModules(services, 'standard', updateServices),
    ...U60_RECREATION_KINDS.filter((kind) => kind !== 'spaceRacer').map((kind): AddonModuleDescriptor => {
      const spec = U60_RECREATION[kind];
      const label = gameName(spec.entityId);
      const set = (active: boolean) => patchServices({ u60Recreation: { ...services.u60Recreation, [kind]: active } });
      return {
        id: kind, label, icon: iconUrl(spec.entityId),
        configured: services.u60Recreation?.[kind] === true,
        summary: facilityUseSummary(kind),
        editor: <MinionFacilityUseControl services={services} model="standard" kind={kind} onChange={updateServices} />,
        onEnable: () => set(true), onDisable: () => set(false),
      };
    }),
    {
      id: 'traits',
      label: driverText('traits.moduleTitle'),
      icon: iconUrl('MinionStandard'),
      configured: traits.configured,
      disabled: traits.population == null,
      disabledReason: driverText('traits.needFixed'),
      summary: driverText('traits.moduleSummary', { count: Object.values(traits.counts).filter((count) => count! > 0).length }),
      editor: <DuplicantTraitControl ctx={ctx} />,
      onEnable: () => ctx.update({ traitCounts: Object.fromEntries(DUPLICANT_TRAITS.map(({ id }) => [id, 0])) }),
      onDisable: () => ctx.update({ traitCounts: {} }),
    },
    {
      id: 'polluted-oxygen',
      label: driverText('breathing.pollutedOxygen'),
      icon: iconUrl('ContaminatedOxygen'),
      configured: breathing.pollutedOxygen,
      summary: driverText('breathing.summary'),
      editor: (
        <section className="flex flex-col gap-1.5" data-polluted-oxygen>
          <MetricRows rows={[
            { label: driverText('breathing.airConsumption'), value: flowLabel('ContaminatedOxygen', pollutedBreathing.airGs, `·${driverText('text.t402')}`) },
            { label: gameName('CarbonDioxide'), value: flowLabel('CarbonDioxide', pollutedBreathing.co2Gs, `·${driverText('text.t402')}`) },
            { label: driverText('breathing.effect'), value: driverText('breathing.yuckyLungs') },
          ]} />
          <div className="text-[11px] leading-relaxed text-ink-soft">{driverText('breathing.explanation')}</div>
        </section>
      ),
      onEnable: () => ctx.update({ pollutedOxygen: true }),
      onDisable: () => ctx.update({ pollutedOxygen: false }),
    },
    {
      id: 'garnish',
      label: driverText('text.t302'),
      icon: iconUrl(garnishStats.definition?.materialId ?? 'TableSalt'),
      configured: garnish.kind !== 'none',
      summary: garnishStats.definition
        ? driverText('dynamic.d144', { value0: gameName(garnishStats.definition.materialId), value1: round3(garnishStats.massPerCycleG), value2: garnishStats.definition.morale })
        : driverText('text.t346'),
      editor: (
        <MinionGarnishControl
          garnish={cfg.garnish}
          model="standard"
          calorieMultiplier={duplicantGarnishCalorieMultiplier(calorieMult(cfg.calorieSetting), cfg, cfg.fixedPopulation)}
          onChange={(next) => ctx.update({ garnish: next })}
          showLabel={false}
          showDisableOption={false}
        />
      ),
      onEnable: () => ctx.update({ garnish: { ...garnish, kind: 'tableSalt' } }),
      onDisable: () => ctx.update({ garnish: { ...garnish, kind: 'none' } }),
    },
    {
      id: 'atmo-suit',
      label: driverText('text.t347'),
      icon: iconUrl('Atmo_Suit'),
      configured: atmoSuit.wearPercent > 0,
      summary: atmoSuit.wearPercent > 0
        ? driverText('dynamic.d145', { value0: round2(atmoSuit.wearPercent), value1: round3(atmoSuit.repairsPerCycle) })
        : driverText('text.t348'),
      editor: <DuplicantAtmoSuitControl ctx={ctx} />,
      onEnable: () => ctx.update({ atmoSuitWearPercent: 50 }),
      onDisable: () => ctx.update({ atmoSuitWearPercent: 0 }),
    },
    {
      id: 'pajama-dreaming',
      label: driverText('text.t349'),
      icon: iconUrl(DREAM_JOURNAL_ID),
      configured: pajamaDreaming.config.enabled,
      summary: driverText('dynamic.d146', { value0: pajamaDreaming.config.sleepBlocksPerCycle, value1: round3(pajamaDreaming.journalsPerCycle) }),
      editor: <DuplicantPajamaDreamingControl ctx={ctx} />,
      onEnable: () => ctx.update({
        pajamaDreaming: { ...pajamaDreaming.config, enabled: true },
      }),
      onDisable: () => ctx.update({
        pajamaDreaming: { ...pajamaDreaming.config, enabled: false },
      }),
    },
    {
      id: 'waste',
      label: driverText('text.t350'),
      icon: wasteMode === 'pee'
        ? iconUrl('DirtyWater')
        : facilityModuleIcon(DUPLICANT_WASTE_OPTIONS, wasteMode, 'Outhouse'),
      configured: wasteMode !== 'none',
      summary: wasteSummary,
      editor: (
        <VisualCardGrid
          label={driverText('text.t351')}
          value={wasteMode}
          options={duplicantFacilityOptions(DUPLICANT_WASTE_OPTIONS, WASTE_VISUALS).filter((option) => option.v !== 'none')}
          onChange={(next) => ctx.update({ wasteMode: next })}
          showLabel={false}
        />
      ),
      onEnable: () => ctx.update({ wasteMode: 'flush' }),
      onDisable: () => ctx.update({ wasteMode: 'none' }),
    },
    {
      id: 'shower',
      label: driverText('text.t352'),
      icon: facilityModuleIcon(DUPLICANT_SHOWER_OPTIONS, showerMode, 'Shower'),
      configured: showerMode !== 'none',
      summary: showerMode === 'none'
        ? driverText('text.t353')
        : `${optionLabel(DUPLICANT_SHOWER_OPTIONS, showerMode)} · ${facilityUseSummary('shower')}`,
      editor: (
        <>
          <VisualCardGrid
            label={driverText('text.t352')}
            value={showerMode}
            options={duplicantFacilityOptions(DUPLICANT_SHOWER_OPTIONS, SHOWER_VISUALS).filter((option) => option.v !== 'none')}
            onChange={(next) => ctx.update({ showerMode: next })}
            showLabel={false}
          />
          {showerMode !== 'none' && <DuplicantFacilityUseControl ctx={ctx} kind="shower" />}
        </>
      ),
      onEnable: () => ctx.update({ showerMode: 'shower' }),
      onDisable: () => ctx.update({ showerMode: 'none' }),
    },
    {
      id: 'wash',
      label: driverText('text.t334'),
      icon: facilityModuleIcon(DUPLICANT_WASH_OPTIONS, services.washMode, 'WashSink'),
      configured: services.washMode !== 'none',
      summary: services.washMode === 'none'
        ? driverText('text.t354')
        : `${optionLabel(DUPLICANT_WASH_OPTIONS, services.washMode)} · ${facilityUseSummary('wash')}`,
      editor: <SharedFacilityModuleEditor services={services} model="standard" kind="wash" onChange={updateServices} />,
      onEnable: () => patchServices({ washMode: 'sink' }),
      onDisable: () => patchServices({ washMode: 'none' }),
    },
    {
      id: 'medicines',
      label: driverText('text.t330'),
      icon: iconUrl(activeMedicines[0]?.id ?? 'BasicBooster'),
      configured: activeMedicines.length > 0,
      summary: activeMedicines.length > 0
        ? activeMedicines.map((medicine) => gameName(medicine.id)).join(driverText('options.punctuation.listSeparator'))
        : driverText('text.t355'),
      editor: <MinionMedicines services={services} model="standard" onChange={updateServices} />,
      onEnable: () => updateServices({
        ...services,
        medicines: {
          ...(services.medicines ?? {}),
          BasicBooster: {
            ...(services.medicines?.BasicBooster ?? {}),
            enabled: true,
          },
        },
      }),
      onDisable: () => updateServices({
        ...services,
        medicines: Object.fromEntries(MINION_MEDICINES.map((medicine) => [
          medicine.id,
          { ...(services.medicines?.[medicine.id] ?? {}), enabled: false },
        ])),
      }),
    },
    {
      id: 'mosquito-bites',
      label: driverText('text.t356'),
      icon: iconUrl('Mosquito'),
      configured: services.receiveBites === true,
      summary: services.receiveBites ? driverText('text.t357') : driverText('text.t358'),
      editor: null,
      onEnable: () => patchServices({ receiveBites: true }),
      onDisable: () => patchServices({ receiveBites: false }),
    },
    {
      id: 'water-cooler',
      label: driverText('text.t335'),
      icon: facilityModuleIcon(DUPLICANT_WATER_COOLER_OPTIONS, services.waterCoolerMode, 'WaterCooler'),
      configured: services.waterCoolerMode !== 'none',
      summary: services.waterCoolerMode === 'none'
        ? driverText('text.t359')
        : `${optionLabel(DUPLICANT_WATER_COOLER_OPTIONS, services.waterCoolerMode)} · ${facilityUseSummary('waterCooler')}`,
      editor: <SharedFacilityModuleEditor services={services} model="standard" kind="waterCooler" onChange={updateServices} />,
      onEnable: () => patchServices({ waterCoolerMode: 'water' }),
      onDisable: () => patchServices({ waterCoolerMode: 'none' }),
    },
    {
      id: 'drink',
      label: driverText('text.t360'),
      icon: facilityModuleIcon(DUPLICANT_DRINK_OPTIONS, services.drinkMode, 'EspressoMachine'),
      configured: services.drinkMode !== 'none',
      summary: services.drinkMode === 'none'
        ? driverText('text.t361')
        : `${optionLabel(DUPLICANT_DRINK_OPTIONS, services.drinkMode)} · ${facilityUseSummary('drink')}`,
      editor: <SharedFacilityModuleEditor services={services} model="standard" kind="drink" onChange={updateServices} />,
      onEnable: () => patchServices({ drinkMode: 'espresso' }),
      onDisable: () => patchServices({ drinkMode: 'none' }),
    },
    {
      id: 'sauna',
      label: driverText('text.t337'),
      icon: facilityModuleIcon(DUPLICANT_SAUNA_OPTIONS, services.saunaMode, 'Sauna'),
      configured: services.saunaMode !== 'none',
      summary: services.saunaMode === 'none'
        ? driverText('text.t362')
        : `${optionLabel(DUPLICANT_SAUNA_OPTIONS, services.saunaMode)} · ${facilityUseSummary('sauna')}`,
      editor: <SharedFacilityModuleEditor services={services} model="standard" kind="sauna" onChange={updateServices} />,
      onEnable: () => patchServices({ saunaMode: 'sauna' }),
      onDisable: () => patchServices({ saunaMode: 'none' }),
    },
    {
      id: 'hot-tub',
      label: driverText('text.t338'),
      icon: facilityModuleIcon(DUPLICANT_HOT_TUB_OPTIONS, services.hotTubMode, 'HotTub'),
      configured: services.hotTubMode !== 'none',
      summary: services.hotTubMode === 'none'
        ? driverText('text.t363')
        : driverText('dynamic.d147', { value0: normalizeHotTubOccupancy(services.hotTubOccupancy), value1: facilityUseSummary('hotTub') }),
      editor: <SharedFacilityModuleEditor services={services} model="standard" kind="hotTub" onChange={updateServices} />,
      onEnable: () => patchServices({ hotTubMode: 'hotTub' }),
      onDisable: () => patchServices({ hotTubMode: 'none' }),
    },
  ];

  return <AddonModules modules={modules} />;
}

function spaceRacerModules(
  services: MinionServicesConfig,
  model: MinionModel,
  updateServices: (services: MinionServicesConfig) => void,
): AddonModuleDescriptor[] {
  const { entityId } = U60_RECREATION.spaceRacer;
  return SPACE_RACER_KINDS.map((kind) => {
    const set = (active: boolean) => updateServices({ ...services, u60Recreation: { ...services.u60Recreation, [kind]: active } });
    const use = duplicantFacilityUseSettingForKind(kind, services, model);
    return {
      id: kind,
      label: kind === 'spaceRacerTurbo' ? driverText('u60Recreation.turboName') : gameName(entityId),
      icon: iconUrl(entityId),
      configured: services.u60Recreation?.[kind] === true,
      summary: driverText('dynamic.d142', { value0: use.mode === 'manual' ? driverText('text.t344') : driverText('text.t345'), value1: round3(use.usesPerCycle) }),
      editor: <MinionFacilityUseControl services={services} model={model} kind={kind} onChange={updateServices} />,
      onEnable: () => set(true),
      onDisable: () => set(false),
    };
  });
}

function BionicAddonModules({ ctx }: { ctx: DriverCtx<BionicConfig> }) {
  const cfg = ctx.cfg;
  const services = minionServicesFromBionic(cfg);
  const updateServices = (next: MinionServicesConfig) => ctx.update({
    services: normalizeMinionServicesConfig(next, 'bionic'),
  });
  const patchServices = (patch: Partial<MinionServicesConfig>) => updateServices({ ...services, ...patch });
  const facilityUseSummary = (kind: SharedFacilityModuleKind): string => {
    const use = duplicantFacilityUseSettingForKind(kind, services, 'bionic');
    return driverText('dynamic.d148', { value0: use.mode === 'manual' ? driverText('text.t344') : driverText('text.t345'), value1: round3(use.usesPerCycle) });
  };
  const garnish = normalizeMinionGarnishConfig(cfg.garnish);
  const garnishStats = minionGarnishStats({
    config: garnish,
    model: 'bionic',
  });
  const microchipSeconds = normalizeBionicMicrochipBedtimeSeconds(cfg.microchipBedtimeSeconds);
  const activeMedicines = MINION_MEDICINES.filter((medicine) => (
    minionMedicineUseSetting(medicine.id, services).enabled
  ));
  const modules: AddonModuleDescriptor[] = [
    ...spaceRacerModules(services, 'bionic', updateServices),
    {
      id: 'bionic-garnish',
      label: driverText('text.t302'),
      icon: iconUrl(garnishStats.definition?.materialId ?? 'TableSalt'),
      configured: garnish.kind !== 'none',
      summary: garnishStats.definition
        ? driverText('dynamic.d149', { value0: gameName(garnishStats.definition.materialId), value1: round3(garnishStats.massPerCycleG) })
        : driverText('text.t364'),
      editor: (
        <MinionGarnishControl
          garnish={cfg.garnish}
          model="bionic"
          onChange={(next) => ctx.update({ garnish: next })}
          showLabel={false}
          showDisableOption={false}
        />
      ),
      onEnable: () => ctx.update({ garnish: { ...garnish, kind: 'tableSalt' } }),
      onDisable: () => ctx.update({ garnish: { ...garnish, kind: 'none' } }),
    },
    {
      id: 'microchip',
      label: driverText('text.t365'),
      icon: iconUrl('PowerStationTools'),
      configured: microchipSeconds > 0,
      summary: microchipSeconds > 0
        ? driverText('dynamic.d150', { value0: tuneNumber(bionicMicrochipsPerCycle(microchipSeconds), 4) })
        : driverText('text.t366'),
      editor: <BionicMicrochipControl ctx={ctx} />,
      onEnable: () => ctx.update({
        microchipBedtimeSeconds: normalizeBionicMicrochipBedtimeSeconds(cfg.microchipLastBedtimeSeconds) || BIONIC_MICROCHIP_PRODUCTION_SECONDS,
      }),
      onDisable: () => ctx.update({
        microchipBedtimeSeconds: 0,
        microchipLastBedtimeSeconds: microchipSeconds > 0 ? microchipSeconds : cfg.microchipLastBedtimeSeconds,
      }),
    },
    {
      id: 'bionic-wash',
      label: driverText('text.t334'),
      icon: facilityModuleIcon(DUPLICANT_WASH_OPTIONS, services.washMode, 'WashSink'),
      configured: services.washMode !== 'none',
      summary: services.washMode === 'none'
        ? driverText('text.t354')
        : `${optionLabel(DUPLICANT_WASH_OPTIONS, services.washMode)} · ${facilityUseSummary('wash')}`,
      editor: <SharedFacilityModuleEditor services={services} model="bionic" kind="wash" onChange={updateServices} />,
      onEnable: () => patchServices({ washMode: 'sink' }),
      onDisable: () => patchServices({ washMode: 'none' }),
    },
    {
      id: 'bionic-medicines',
      label: driverText('text.t330'),
      icon: iconUrl(activeMedicines[0]?.id ?? 'BasicBooster'),
      configured: activeMedicines.length > 0,
      summary: activeMedicines.length > 0
        ? activeMedicines.map((medicine) => gameName(medicine.id)).join(driverText('options.punctuation.listSeparator'))
        : driverText('text.t355'),
      editor: <MinionMedicines services={services} model="bionic" onChange={updateServices} />,
      onEnable: () => updateServices({
        ...services,
        medicines: {
          ...(services.medicines ?? {}),
          BasicBooster: { ...(services.medicines?.BasicBooster ?? {}), enabled: true },
        },
      }),
      onDisable: () => updateServices({
        ...services,
        medicines: Object.fromEntries(MINION_MEDICINES.map((medicine) => [
          medicine.id,
          { ...(services.medicines?.[medicine.id] ?? {}), enabled: false },
        ])),
      }),
    },
    {
      id: 'bionic-mosquito-bites',
      label: driverText('text.t356'),
      icon: iconUrl('Mosquito'),
      configured: services.receiveBites === true,
      summary: services.receiveBites ? driverText('text.t367') : driverText('text.t358'),
      editor: null,
      onEnable: () => patchServices({ receiveBites: true }),
      onDisable: () => patchServices({ receiveBites: false }),
    },
    {
      id: 'bionic-water-cooler',
      label: driverText('text.t335'),
      icon: facilityModuleIcon(DUPLICANT_WATER_COOLER_OPTIONS, services.waterCoolerMode, 'WaterCooler'),
      configured: services.waterCoolerMode !== 'none',
      summary: services.waterCoolerMode === 'none'
        ? driverText('text.t359')
        : `${optionLabel(DUPLICANT_WATER_COOLER_OPTIONS, services.waterCoolerMode)} · ${facilityUseSummary('waterCooler')}`,
      editor: <SharedFacilityModuleEditor services={services} model="bionic" kind="waterCooler" onChange={updateServices} />,
      onEnable: () => patchServices({ waterCoolerMode: 'water' }),
      onDisable: () => patchServices({ waterCoolerMode: 'none' }),
    },
    {
      id: 'bionic-drink',
      label: driverText('text.t360'),
      icon: facilityModuleIcon(DUPLICANT_DRINK_OPTIONS, services.drinkMode, 'EspressoMachine'),
      configured: services.drinkMode !== 'none',
      summary: services.drinkMode === 'none'
        ? driverText('text.t361')
        : `${optionLabel(DUPLICANT_DRINK_OPTIONS, services.drinkMode)} · ${facilityUseSummary('drink')}`,
      editor: <SharedFacilityModuleEditor services={services} model="bionic" kind="drink" onChange={updateServices} />,
      onEnable: () => patchServices({ drinkMode: 'espresso' }),
      onDisable: () => patchServices({ drinkMode: 'none' }),
    },
    {
      id: 'bionic-sauna',
      label: driverText('text.t337'),
      icon: facilityModuleIcon(DUPLICANT_SAUNA_OPTIONS, services.saunaMode, 'Sauna'),
      configured: services.saunaMode !== 'none',
      summary: services.saunaMode === 'none'
        ? driverText('text.t362')
        : `${optionLabel(DUPLICANT_SAUNA_OPTIONS, services.saunaMode)} · ${facilityUseSummary('sauna')}`,
      editor: <SharedFacilityModuleEditor services={services} model="bionic" kind="sauna" onChange={updateServices} />,
      onEnable: () => patchServices({ saunaMode: 'sauna' }),
      onDisable: () => patchServices({ saunaMode: 'none' }),
    },
  ];

  return <AddonModules modules={modules} />;
}

export const REGISTRY: Record<DriverKind, DriverSpec<any>> = {
  // ── SO 火箭：单艘构型，巡航流量按 0～1 利用率缩放 ─────────────
  rocket: {
    get unitWord() { return localizedProcessUnit('艘'); },
    maxCount: 1,
    countOneCardWidth: true,
    bodyClass: 'p-2.5',
    defaults: (proc) => defaultRocketConfig(proc.entityId),
    normalize: (config: RocketConfig) => normalizeRocketConfig(config),
    readConfig: (data) => data.rocket,
    writeConfig: (api, id, config: RocketConfig) => api.setRocketConfig(id, config),
    ports: (_proc, config: RocketConfig) => rocketPorts(config),
    fields: () => [{
      t: 'node',
      render: (ctx: DriverCtx<RocketConfig>) => <RocketPanel ctx={ctx} />,
      graph: { kind: 'implicit', reason: 'Rocket configuration is reflected by structural status, range and endurance annotations; cruise ports show resource rates.' },
    }],
  },
  // ── 藻类箱:主转换 + 污染水副产同步，共用同一台数 ───────────────────────
  algaeHabitat: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_ALGAE_HABITAT_CONFIG,
    normalize: (c: AlgaeHabitatConfig) => normalizeAlgaeHabitatConfig(c),
    readConfig: (d) => d.algaeHabitat,
    writeConfig: (api, id, c: AlgaeHabitatConfig) => api.setAlgaeHabitatConfig(id, c),
    ports: (_proc, c: AlgaeHabitatConfig) => algaeHabitatPorts(c),
    fields: () => [
      {
        t: 'seg', label: driverText('text.t075'), layout: 'two-card', get: (c: AlgaeHabitatConfig) => c.lit === true,
        options: [{ v: false, label: driverText('text.t186') }, { v: true, label: driverText('text.t369') }],
        set: (v) => ({ lit: v === true }), graph: ALGAE_HABITAT_GRAPH_COVERAGE.lit,
      },
      {
        t: 'seg', label: driverText('text.t370'), layout: 'two-card', get: (c: AlgaeHabitatConfig) => c.ambientCO2 === true,
        options: [{ v: false, label: driverText('text.t371') }, { v: true, label: driverText('text.t372') }],
        set: (v) => ({ ambientCO2: v === true }), graph: ALGAE_HABITAT_GRAPH_COVERAGE.ambientCO2,
      },
      { t: 'node', render: (ctx) => <AlgaeHabitatSummary ctx={ctx} /> },
    ],
    footer: () => driverText('text.t373'),
  },

  // ── 数据挖掘仪：机器自身温度决定生产速度 ─────────────────────────
  dataMiner: {
    get unitWord() { return localizedProcessUnit('台'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_DATA_MINER_CONFIG,
    normalize: (c: DataMinerNodeConfig) => normalizeDataMinerConfig(c),
    readConfig: (d) => d.dataMiner,
    writeConfig: (api, id, c: DataMinerNodeConfig) => api.setDataMinerConfig(id, c),
    ports: (_proc, c: DataMinerNodeConfig) => dataMinerPorts(c),
    fields: () => [
      { t: 'node', render: (ctx) => <DataMinerControl ctx={ctx} /> },
    ],
    footer: () => i18n.t('dataMiner.note', { ns: 'detail' }),
  },

  // ── 制冰机:固定冷却功率，入口水温决定质量吞吐 ─────────────────────
  iceMachine: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_ICE_MACHINE_NODE_CONFIG,
    normalize: (c: IceMachineNodeConfig) => normalizeIceMachineNodeConfig(c),
    readConfig: (d) => d.iceMachine,
    writeConfig: (api, id, c: IceMachineNodeConfig) => api.setIceMachineConfig(id, c),
    ports: (_proc, c: IceMachineNodeConfig) => iceMachineNodePorts(c),
    fields: () => [
      {
        t: 'seg',
        label: driverText('text.t463'),
        layout: 'two-card',
        get: (c: IceMachineNodeConfig) => normalizeIceMachineNodeConfig(c).outputMaterialId,
        options: [
          { v: 'Ice', label: driverText('text.t464') },
          { v: 'Snow', label: driverText('text.t465') },
        ],
        set: (value) => ({ outputMaterialId: value === 'Snow' ? 'Snow' : 'Ice' }),
      },
      { t: 'node', render: (ctx) => <IceMachineInputTemperature ctx={ctx} /> },
      { t: 'node', render: (ctx) => <IceMachineSummary ctx={ctx} /> },
    ],
    footer: () => driverText('text.t472', {
      selfHeat: ICE_MACHINE_SELF_HEAT_KDTU_S,
      exhaustHeat: ICE_MACHINE_EXHAUST_HEAT_KDTU_S,
      cooling: ICE_MACHINE_HEAT_REMOVAL_KDTU_S,
    }),
  },

  // ── 蒸汽涡轮:真实建筑节点 ───────────────────────────────────────────
  steamTurbine: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_STEAM_TURBINE_NODE_CONFIG,
    readConfig: (d) => d.steamTurbine,
    writeConfig: (api, id, c: SteamTurbineNodeConfig) => api.setSteamTurbineConfig(id, c),
    ports: (_proc, c: SteamTurbineNodeConfig) => steamTurbineNodePorts(c),
    fields: (ctx) => [
      { t: 'node', render: (ctx) => <SteamTurbineTemperature ctx={ctx} />, graph: [STEAM_TURBINE_GRAPH_COVERAGE.steamTempC, STEAM_TURBINE_GRAPH_COVERAGE.steamTempEditedAt] },
      { t: 'node', render: (ctx) => <SteamTurbineInlets ctx={ctx} />, graph: STEAM_TURBINE_GRAPH_COVERAGE.openInlets },
      {
        t: 'node',
        render: () => <GeneratorTuneControl nodeId={ctx.nodeId} entityId={ctx.entityId} />,
        graph: [
          GENERATOR_TUNE_GRAPH_COVERAGE.enabled,
          GENERATOR_TUNE_GRAPH_COVERAGE.tunerMachinery,
          GENERATOR_TUNE_GRAPH_COVERAGE.installerLit,
        ],
      },
      { t: 'node', render: (ctx) => <SteamTurbineSummary ctx={ctx} /> },
    ],
  },

  // ── 研究性反应堆:默认直接热量，可切换显式水冷却剂账 ──────────────
  researchReactor: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_RESEARCH_REACTOR_NODE_CONFIG,
    normalize: (c: ResearchReactorNodeConfig) => normalizeResearchReactorNodeConfig(c),
    readConfig: (d) => d.researchReactor,
    writeConfig: (api, id, c: ResearchReactorNodeConfig) => api.setResearchReactorConfig(id, c),
    ports: (_proc, c: ResearchReactorNodeConfig) => researchReactorNodePorts(c),
    fields: (ctx) => [
      {
        t: 'seg',
        label: driverText('text.t374'),
        layout: 'two-card',
        get: (c: ResearchReactorNodeConfig) => normalizeResearchReactorNodeConfig(c).mode,
        options: [
          { v: 'heat', label: driverText('text.t375') },
          { v: 'coolant', label: driverText('text.t376') },
        ],
        set: (value) => ({ mode: value === 'coolant' ? 'coolant' : 'heat' }),
      },
      ...(normalizeResearchReactorNodeConfig(ctx.cfg).mode === 'coolant'
        ? [{ t: 'node' as const, render: (ctx: DriverCtx<ResearchReactorNodeConfig>) => <ResearchReactorCoolantTemperature ctx={ctx} /> }]
        : []),
      { t: 'node', render: (ctx) => <ResearchReactorSummary ctx={ctx} /> },
    ],
    footer: () => driverText('text.t377'),
  },

  // ── 地热热泵:单一主节点，动态入口/排放物，排气口作为附属设施 ──────
  geothermalHeatPump: {
    get unitWord() { return driverText('text.t378'); },
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    hideCount: true,
    autoInit: true,
    defaults: () => ({
      ...DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG,
      inputs: DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG.inputs.map((input) => ({ ...input })),
    }),
    normalize: (config: GeothermalHeatPumpNodeConfig) =>
      normalizeGeothermalHeatPumpNodeConfig(config),
    readConfig: (data) => data.geothermalHeatPump,
    writeConfig: (api, id, config: GeothermalHeatPumpNodeConfig) =>
      api.setGeothermalHeatPumpConfig(id, config),
    ports: (_proc, config: GeothermalHeatPumpNodeConfig) =>
      geothermalHeatPumpNodeModel(config),
    fields: () => [
      {
        t: 'seg',
        label: driverText('text.t173'),
        layout: 'two-card',
        get: (config: GeothermalHeatPumpNodeConfig) =>
          String(normalizeGeothermalHeatPumpNodeConfig(config).ventCount),
        options: [
          { v: '1', label: driverText('text.t379') },
          { v: '2', label: driverText('text.t380') },
          { v: '3', label: driverText('text.t381') },
        ],
        set: (value) => ({ ventCount: value === '1' ? 1 : value === '2' ? 2 : 3 }),
        graph: GEOTHERMAL_GRAPH_COVERAGE.ventCount,
      },
      {
        t: 'seg',
        label: driverText('text.t382'),
        layout: 'two-card',
        get: (config: GeothermalHeatPumpNodeConfig) =>
          normalizeGeothermalHeatPumpNodeConfig(config).inputMode,
        options: [
          { v: 'single', label: driverText('text.t383') },
          { v: 'mixture', label: driverText('text.t384') },
        ],
        set: (value) => ({ inputMode: value === 'mixture' ? 'mixture' : 'single' }),
        graph: GEOTHERMAL_GRAPH_COVERAGE.inputMode,
      },
      {
        t: 'node',
        render: (ctx: DriverCtx<GeothermalHeatPumpNodeConfig>) => <GeothermalInputEditor ctx={ctx} />,
        graph: GEOTHERMAL_GRAPH_COVERAGE.inputs,
      },
      {
        t: 'node',
        render: (ctx: DriverCtx<GeothermalHeatPumpNodeConfig>) => <GeothermalSummary ctx={ctx} />,
      },
    ],
    footer: () => driverText('text.t385'),
  },

  // ── 电控站:具体精炼金属 → 微芯片，机械属性/光照决定制作吞吐 ────────
  powerControlStation: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: (proc) => normalizePowerControlStationConfig({
      ...DEFAULT_POWER_CONTROL_STATION_CONFIG,
      materialId: proc.inputs[0]?.materialId,
    }),
    normalize: (c: PowerControlStationNodeConfig) => normalizePowerControlStationConfig(c),
    readConfig: (d) => d.powerControlStation,
    writeConfig: (api, id, c: PowerControlStationNodeConfig) => api.setPowerControlStationConfig(id, c),
    ports: (_proc, c: PowerControlStationNodeConfig) => {
      const stats = powerControlStationStats(c);
      return {
        inputs: [{ materialId: stats.materialId, rate: stats.inputRateGs }],
        outputs: [{ materialId: POWER_STATION_TOOLS_MATERIAL_ID, rate: stats.outputRateGs }],
        meta: stats,
      };
    },
    fields: () => [
      { t: 'node', render: (ctx) => <PowerControlStationMaterial ctx={ctx} />, graph: POWER_CONTROL_STATION_GRAPH_COVERAGE.materialId },
      {
        t: 'node',
        render: (ctx) => <PowerControlStationMaker ctx={ctx} />,
        graph: [POWER_CONTROL_STATION_GRAPH_COVERAGE.makerMachinery, POWER_CONTROL_STATION_GRAPH_COVERAGE.makerLit],
      },
      { t: 'node', render: (ctx) => <PowerControlStationSummary ctx={ctx} /> },
    ],
  },

  // ── 农业站:肥料 → 微肥，机械属性/光照决定制作吞吐 ──────────────
  farmStation: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => normalizeFarmStationConfig(DEFAULT_FARM_STATION_CONFIG),
    normalize: (c: FarmStationNodeConfig) => normalizeFarmStationConfig(c),
    readConfig: (d) => d.farmStation,
    writeConfig: (api, id, c: FarmStationNodeConfig) => api.setFarmStationConfig(id, c),
    ports: (_proc, c: FarmStationNodeConfig) => farmStationPorts(c),
    fields: () => [
      {
        t: 'node',
        render: (ctx) => <FarmStationMaker ctx={ctx} />,
        graph: [FARM_STATION_GRAPH_COVERAGE.makerMachinery, FARM_STATION_GRAPH_COVERAGE.makerLit],
      },
      { t: 'node', render: (ctx) => <FarmStationSummary ctx={ctx} /> },
    ],
  },

  // ── 液体加热器:常规/高功率模式同步改变耗电与总产热 ────────────────
  liquidTepidizer: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_LIQUID_TEPIDIZER_NODE_CONFIG,
    normalize: (c: LiquidTepidizerNodeConfig) => normalizeLiquidTepidizerNodeConfig(c),
    readConfig: (d) => d.liquidTepidizer,
    writeConfig: (api, id, c: LiquidTepidizerNodeConfig) => api.setLiquidTepidizerConfig(id, c),
    ports: (_proc, c: LiquidTepidizerNodeConfig) => liquidTepidizerNodePorts(c),
    fields: () => [
      {
        t: 'seg', label: driverText('text.t386'), layout: 'two-card', get: (c: LiquidTepidizerNodeConfig) => normalizeLiquidTepidizerNodeConfig(c).mode,
        options: [{ v: 'normal', label: driverText('text.t387') }, { v: 'turbo', label: driverText('text.t388') }],
        set: (v) => ({ mode: v === 'turbo' ? 'turbo' : 'normal' }), graph: LIQUID_TEPIDIZER_GRAPH_COVERAGE.mode,
      },
      { t: 'node', render: (ctx) => <LiquidTepidizerSummary ctx={ctx} /> },
    ],
    footer: () => driverText('text.t389'),
  },

  // ── 液温/气温调节器:冷端吸热 + 耗电 -> 热端放热 ─────────────────────
  heatTransfer: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: (proc) => defaultHeatTransferNodeConfig(proc.entityId),
    normalize: (c: HeatTransferNodeConfig, proc) => normalizeHeatTransferNodeConfig(c, proc.entityId),
    readConfig: (d) => d.heatTransfer,
    writeConfig: (api, id, c: HeatTransferNodeConfig) => api.setHeatTransferConfig(id, c),
    ports: (proc, c: HeatTransferNodeConfig) => heatTransferNodePorts(c, proc.entityId),
    warnings: (ctx) => ctx.entityId === THERMO_REGULATOR.id && ctx.ports.meta.coolant.phaseChangeRisk ? (
      <Callout tone="warn" title={driverText('text.t477')}>
        {driverText('dynamic.d164', {
          value0: Math.round(ctx.ports.meta.coolant.outputTemperatureC * 100) / 100,
          value1: Math.round((ctx.ports.meta.coolant.phaseChangeTriggerC ?? 0) * 100) / 100,
        })}
      </Callout>
    ) : null,
    fields: (registryCtx) => [
      {
        t: 'seg', label: driverText('text.t390'), layout: 'two-card', get: (c: HeatTransferNodeConfig) => normalizeHeatTransferNodeConfig(c, registryCtx.entityId).heatMode,
        options: [{ v: 'normal', label: driverText('text.t391') }, { v: 'ignore', label: driverText('text.t392') }],
        set: (v) => ({ heatMode: v === 'ignore' ? 'ignore' : 'normal' }), graph: HEAT_TRANSFER_GRAPH_COVERAGE.heatMode,
      },
      { t: 'node', render: (ctx) => <HeatTransferCoolant ctx={ctx} />, graph: HEAT_TRANSFER_GRAPH_COVERAGE.coolantId },
      { t: 'node', render: (ctx) => <HeatTransferFlow ctx={ctx} />, graph: HEAT_TRANSFER_GRAPH_COVERAGE.flowKgS },
      {
        t: 'node', show: (ctx) => ctx.entityId === THERMO_REGULATOR.id,
        render: (ctx) => <HeatTransferInputTemperature ctx={ctx} />,
        graph: HEAT_TRANSFER_GRAPH_COVERAGE.inputTemperatureC,
      },
      {
        t: 'seg', label: driverText('text.t478'), layout: 'two-card',
        show: (ctx) => ctx.entityId === THERMO_REGULATOR.id,
        get: (c: HeatTransferNodeConfig) => normalizeHeatTransferNodeConfig(c, registryCtx.entityId).packetMode,
        options: [
          { v: 'full', label: driverText('text.t479') },
          { v: 'continuous', label: driverText('text.t480') },
        ],
        set: (v) => ({ packetMode: v === 'continuous' ? 'continuous' : 'full' }),
        graph: HEAT_TRANSFER_GRAPH_COVERAGE.packetMode,
      },
      { t: 'node', render: (ctx) => <HeatTransferSummary ctx={ctx} /> },
    ],
  },

  // ── 温度变化:同一物质流输入/输出温度 -> 边上热账 ───────
  temperatureChange: {
    unitWord: '',
    hideCount: true,
    bodyClass: 'p-2.5',
    defaults: () => ({ materialId: DEFAULT_TEMPERATURE_CHANGE_NODE_CONFIG.materialId }),
    readConfig: (d) => d.temperatureChange,
    writeConfig: (api, id, c: TemperatureChangeNodeConfig) => api.setTemperatureChangeConfig(id, c),
    ports: (proc, c: TemperatureChangeNodeConfig) => temperatureChangeNodePorts(c, proc.id),
    fields: () => [
      {
        t: 'seg', label: driverText('text.t390'), layout: 'two-card',
        get: (c: TemperatureChangeNodeConfig) => normalizeTemperatureChangeNodeConfig(c).heatMode,
        options: [{ v: 'normal', label: driverText('text.t391') }, { v: 'ignore', label: driverText('text.t392') }],
        set: (v) => ({ heatMode: v === 'ignore' ? 'ignore' : 'normal' }),
      },
      { t: 'node', render: (ctx) => <TemperatureChangeSummary ctx={ctx} /> },
    ],
  },

  // ── 相变:显式物质转换 + 输入温度/相变温度 -> Heat 端口 ───────────────
  transition: {
    unitWord: '',
    hideCount: true,
    bodyClass: 'p-2.5',
    defaults: () => ({}),
    readConfig: (d) => d.transition,
    writeConfig: (api, id, c: TransitionNodeConfig) => api.setTransitionConfig(id, c),
    ports: (proc, c: TransitionNodeConfig) => transitionNodePorts(proc, c),
    fields: (driverCtx) => [
      {
        t: 'seg', label: driverText('text.t390'), layout: 'two-card',
        // 所有真正的相变都可选择是否接入热量平衡；升华固定不考虑热量。
        // 不再根据 Heat 端口方向判断，否则放热型相变会错误隐藏此选项。
        show: (ctx) => transitionForProcessId(ctx.proc.id)?.kind !== 'sublimate',
        get: (c: TransitionNodeConfig) => normalizeTransitionNodeConfig(driverCtx.proc.id, c).heatMode,
        options: [{ v: 'normal', label: driverText('text.t391') }, { v: 'ignore', label: driverText('text.t392') }],
        set: (v) => v === 'ignore'
          ? { heatMode: 'ignore', fromCMode: 'manual', phaseCMode: 'manual' }
          : { heatMode: 'normal' },
      },
      { t: 'node', render: (ctx) => <TransitionSummary ctx={ctx} /> },
    ],
  },

  // ── 人物设施：每个节点按“服务人次/周期”缩放，并输入独立的设施使用事件 ──
  duplicantFacility: {
    get unitWord() { return driverText('text.t393'); },
    get countLabel() { return driverText('text.t394'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: (proc) => ({
      serviceScaleVersion: 2,
      ...(proc.id === 'b:HotTub#0' ? { occupancy: 1 } : {}),
    }),
    normalize: (config: DuplicantFacilityRuntimeConfig, proc) => ({
      serviceScaleVersion: 2,
      ...(config.lit === true && u60RecreationByProcessId(proc.id)?.acceptsLight !== false ? { lit: true } : {}),
      ...(proc.id === U60_RECREATION.spaceRacer.processId && config.spaceRacerTurbo === true ? { spaceRacerTurbo: true } : {}),
      ...(proc.id === 'b:HotTub#0'
        ? { occupancy: normalizeHotTubOccupancy(config.occupancy) }
        : {}),
    }),
    readConfig: (data) => data.duplicantFacility,
    writeConfig: (api, id, config: DuplicantFacilityRuntimeConfig) =>
      api.setDuplicantFacilityConfig(id, config),
    ports: (proc, config: DuplicantFacilityRuntimeConfig) =>
      duplicantFacilityPorts(proc.id, config),
    fields: () => [
      {
        t: 'seg',
        label: driverText('u60Recreation.mode'),
        layout: 'two-card',
        show: (ctx) => ctx.proc.id === U60_RECREATION.spaceRacer.processId,
        get: (config: DuplicantFacilityRuntimeConfig) => config.spaceRacerTurbo === true,
        options: [
          { v: false, label: driverText('u60Recreation.normal') },
          { v: true, label: driverText('u60Recreation.turbo') },
        ],
        set: (spaceRacerTurbo) => ({ spaceRacerTurbo }),
      },
      {
        t: 'seg',
        label: driverText('text.t395'),
        layout: 'two-card',
        show: (ctx) => duplicantFacilityUseStats(ctx.proc.id, ctx.cfg) != null && u60RecreationByProcessId(ctx.proc.id)?.acceptsLight !== false,
        get: (config: DuplicantFacilityRuntimeConfig) => config.lit === true,
        options: [{ v: false, label: driverText('text.t186') }, { v: true, label: driverText('text.t187') }],
        set: (lit) => ({ lit }),
      },
      {
        t: 'seg',
        label: driverText('text.t396'),
        layout: 'two-card',
        show: (ctx) => ctx.proc.id === 'b:HotTub#0',
        get: (config: DuplicantFacilityRuntimeConfig) => String(normalizeHotTubOccupancy(config.occupancy)),
        options: Array.from({ length: HOT_TUB_MAX_OCCUPANCY }, (_, index) => ({
          v: String(index + 1),
          label: driverText('dynamic.d151', { value0: index + 1 }),
        })),
        set: (value) => ({ occupancy: normalizeHotTubOccupancy(Number(value)) }),
      },
    ],
    footer: (ctx) => {
      const stats = duplicantFacilityUseStats(ctx.proc.id, ctx.cfg);
      if (!stats) return driverText('text.t397');
      if (stats.morale != null) {
        const summary = driverText('u60Recreation.visit', { morale: stats.morale, cycles: stats.effectCycles, seconds: round2(stats.useSeconds) });
        return summary + (stats.peakPowerW
          ? i18n.t('u60Recreation.power' as never, { ns: 'drivers', peak: stats.peakPowerW, energy: round2(stats.peakPowerW * stats.activeSecondsPerVisit / 1000) } as never)
          : ctx.proc.id === U60_RECREATION.trampoline.processId
            ? driverText('u60Recreation.rubber', { storage: TRAMPOLINE_RUBBER_STORAGE_KG })
            : ctx.proc.id === U60_RECREATION.sandpit.processId
              ? driverText('u60Recreation.digging', { digging: U60_RECREATION.sandpit.digging }) : '');
      }
      return driverText('dynamic.d152', { value0: round2(stats.useSeconds), value1: stats.lit ? driverText('text.t398') : '' })
        + driverText('dynamic.d153', { value0: ctx.proc.id === 'b:HotTub#0' ? driverText('dynamic.d154', { value0: stats.occupancy }) : '' })
        + driverText('dynamic.d155', { value0: round2(stats.averagePowerWPerVisit) });
    },
  },

  // ── 建筑/蛋加工:T1 配方式(走 RecipeSection) ───────────────────────────
  building: {
    hasRecipeSection: true,
    bodyClass: 'p-2.5',
    readConfig: () => undefined,
    writeConfig: () => {},
  },

  // ── 间歇泉:固定来源 → 数量(几个) + 产量滑条(min~max,默认平均) + 信息 tag 面板 ──
  geyser: {
    get unitWord() { return driverText('text.t399'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    defaults: (proc) => {
      const geyser = (geysers as any[]).find((item) => `geyser/${item.id}` === proc.entityId);
      return geyser ? normalizeGeyserConfig(geyser, {}) : {};
    },
    normalize: (config, proc) => {
      const geyser = (geysers as any[]).find((item) => `geyser/${item.id}` === proc.entityId);
      return geyser ? normalizeGeyserConfig(geyser, config) : config;
    },
    readConfig: (data) => data.geyser,
    // The store merges patches. Clear old evidence even if a rejected
    // replacement happens to round to the same numerical peak.
    writeConfig: (api, id, config: GeyserConfig) =>
      api.setGeyserConfig(id, { ...config, gamePeakInput: config.gamePeakInput }),
    ports: (proc, config: GeyserConfig) => {
      const geyser = (geysers as any[]).find((item) => `geyser/${item.id}` === proc.entityId);
      return geyser ? geyserPorts(geyser, config) : { inputs: [], outputs: [] };
    },
    fields: () => [
      { t: 'node', render: (ctx) => <GeyserRateControl ctx={ctx} />, graph: [
        GEYSER_GRAPH_COVERAGE.mode,
        GEYSER_GRAPH_COVERAGE.activeAvgGs,
        GEYSER_GRAPH_COVERAGE.eruptionPct,
        GEYSER_GRAPH_COVERAGE.yearPct,
        GEYSER_GRAPH_COVERAGE.gameRateMode,
        GEYSER_GRAPH_COVERAGE.gamePeakRateGs,
        GEYSER_GRAPH_COVERAGE.gamePeakInput,
        GEYSER_GRAPH_COVERAGE.gameAverageRateGs,
        GEYSER_GRAPH_COVERAGE.eruptionPeriodSec,
        GEYSER_GRAPH_COVERAGE.eruptionDurationSec,
        GEYSER_GRAPH_COVERAGE.activePeriodCycles,
        GEYSER_GRAPH_COVERAGE.activeDurationCycles,
      ] },
      { t: 'node', render: (ctx) => <GeyserTuners ctx={ctx} />, graph: GEYSER_GRAPH_COVERAGE.tuners },
      { t: 'node', render: (ctx) => <GeyserSummary ctx={ctx} /> },
    ],
  },

  // ── 辐射粒子发生器:按采样格辐射强度产出辐射粒子 ─────────────────────
  radboltGenerator: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_RADBOLT_GENERATOR_CONFIG,
    readConfig: (d) => d.radboltGenerator,
    writeConfig: (api, id, c: RadboltGeneratorConfig) => api.setRadboltGeneratorConfig(id, c),
    ports: (_proc, c: RadboltGeneratorConfig) => radboltGeneratorPorts(c),
    fields: () => [
      { t: 'node', render: (ctx) => <RadboltGeneratorRadiation ctx={ctx} />, graph: RADBOLT_GRAPH_COVERAGE.radiationRadsPerCycle },
      { t: 'node', render: (ctx) => <RadboltGeneratorSummary ctx={ctx} /> },
    ],
    footer: () => driverText('text.t400'),
  },

  // ── 人力发电机:安装台数 × 长期运行率 → 电力与复制人工时 ────────────
  manualGenerator: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_MANUAL_GENERATOR_CONFIG,
    normalize: (c: ManualGeneratorConfig) => normalizeManualGeneratorConfig(c),
    readConfig: (d) => d.manualGenerator,
    writeConfig: (api, id, c: ManualGeneratorConfig) => api.setManualGeneratorConfig(id, c),
    fields: () => [
      { t: 'node', render: (ctx) => <ManualGeneratorUtilization ctx={ctx} />, graph: MANUAL_GENERATOR_GRAPH_COVERAGE.utilization },
      { t: 'node', render: (ctx) => <ManualGeneratorSummary ctx={ctx} /> },
    ],
    footer: () => driverText('text.t401'),
  },

  robotEnergy: {
    get unitWord() { return driverText('text.t368'); },
    countOneCardWidth: true,
    showRecipeOverview: (ctx) => robotEnergyStats(ctx.proc.id, ctx.cfg).isFlydo,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: (proc) => normalizeRobotEnergyConfig(undefined, proc.id),
    normalize: (c: RobotEnergyConfig, proc) => normalizeRobotEnergyConfig(c, proc.id),
    readConfig: (d) => d.robotEnergy,
    writeConfig: (api, id, c: RobotEnergyConfig) => api.setRobotEnergyConfig(id, c),
    ports: (proc, c: RobotEnergyConfig) => robotEnergyStats(proc.id, c),
    fields: () => [
      { t: 'node', render: (ctx) => <RobotEnergyControl ctx={ctx} />, graph: Object.values(ROBOT_ENERGY_GRAPH_COVERAGE) },
    ],
  },

  // ── 复制人:饥饿难度缩放食物 ───────────────────────────────────────────────
  duplicant: {
    get unitWord() { return driverText('text.t402'); },
    get countLabel() { return driverText('text.t403'); },
    countAlign: 'center',
    countOneCardWidth: true,
    showRecipeOverview: true,
    readConfig: (d) => {
      const stored = d.duplicant;
      const { addonModules: _legacyAddonModules, ...legacyFreeConfig } = (stored ?? {}) as DuplicantConfig & {
        addonModules?: unknown;
      };
      const raw = {
        ...DEFAULT_DUPLICANT_CONFIG,
        ...legacyFreeConfig,
        pollutedOxygen: legacyFreeConfig.pollutedOxygen === true,
      };
      const cfg = mirrorMinionServicesIntoDuplicant(raw, minionServicesFromDuplicant(raw));
      return {
        ...cfg,
        traitCounts: normalizeDuplicantTraitCounts(cfg.traitCounts),
        fixedPopulation: fixedDuplicantPopulation(d),
        garnish: normalizeMinionGarnishConfig(cfg.garnish),
        pajamaDreaming: normalizePajamaDreamingConfig(cfg.pajamaDreaming),
        showerMode: cfg.showerMode === 'shower' ? 'shower' : 'none',
        facilityUses: { ...(cfg.facilityUses ?? {}) },
        calorieSetting: d.calorieSetting ?? 'default',
        foodIds: Array.isArray(d.foodIds)
          ? [...new Set(d.foodIds)]
          : d.foodId ? [d.foodId] : [DEFAULT_DUPLICANT_FOOD_ID],
      };
    },
    writeConfig: (api, id, c: StandardDuplicantConfig) => {
      api.setDuplicantCalories(id, c.calorieSetting);
      const { calorieSetting: _calorieSetting, foodIds: _foodIds, fixedPopulation: _fixedPopulation, ...duplicant } = c;
      api.setDuplicantConfig(id, mirrorMinionServicesIntoDuplicant(
        duplicant,
        minionServicesFromDuplicant(duplicant),
      ));
    },
    ports: (proc, c: StandardDuplicantConfig) => {
      const ports = duplicantPorts(proc, c, c.calorieSetting, c.fixedPopulation);
      const foodPortIndex = ports.inputs.findIndex((port) => (
        port.materialId === DEFAULT_DUPLICANT_FOOD_ID || port.materialId === 'Food'
      ));
      return {
        inputs: ports.inputs.flatMap((p, index) => {
          if (index !== foodPortIndex) return [p];
          const demandKcal = duplicantCaloriesPerCycle(proc.foodKcalPerCycle ?? 1000, calorieMult(c.calorieSetting), c, c.fixedPopulation);
          return c.foodIds.flatMap((foodId) => {
            const food = (foods as { id: string; calories?: number }[]).find((item) => item.id === foodId);
            return food?.calories && food.calories > 0
              ? [{
                materialId: foodId,
                rate: foodRateGs(demandKcal, food.calories),
                maxAlternative: c.foodIds.length > 1,
              }]
              : [];
          });
        }),
        outputs: ports.outputs,
      };
    },
    fields: () => [
      { t: 'node', render: (ctx) => <DuplicantFoodSelect ctx={ctx as DriverCtx<StandardDuplicantConfig>} />, graph: STANDARD_DUPLICANT_GRAPH_COVERAGE.foodIds },
      { t: 'node', render: (ctx) => <DuplicantHungerDifficulty ctx={ctx as DriverCtx<StandardDuplicantConfig>} />, graph: STANDARD_DUPLICANT_GRAPH_COVERAGE.calorieSetting },
      {
        t: 'node',
        render: (ctx) => <DuplicantAddonModules ctx={ctx as DriverCtx<StandardDuplicantConfig>} />,
        graph: [
          STANDARD_DUPLICANT_GRAPH_COVERAGE.traitCounts,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.pollutedOxygen,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.garnish,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.atmoSuitWearPercent,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.atmoSuitDurabilitySetting,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.atmoSuitSustainabilityTraining,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.pajamaDreaming,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.wasteMode,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.showerMode,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.facilityUses,
          STANDARD_DUPLICANT_GRAPH_COVERAGE.services,
        ],
      },
    ],
  },

  // ── 仿生人:电池/耗电/润滑 ─────────────────────────────────────────────────
  bionic: {
    get unitWord() { return driverText('text.t402'); },
    get countLabel() { return driverText('text.t403'); },
    countAlign: 'center',
    countOneCardWidth: true,
    showRecipeOverview: true,
    defaults: () => DEFAULT_BIONIC_CONFIG,
    readConfig: (d) => {
      const cfg = { ...DEFAULT_BIONIC_CONFIG, ...(d.bionic ?? {}) } as BionicConfig;
      return {
        ...cfg,
        garnish: normalizeMinionGarnishConfig(cfg.garnish),
        services: minionServicesFromBionic(cfg),
      };
    },
    writeConfig: (api, id, c: BionicConfig) => api.setBionicConfig(id, c),
    ports: (_proc, c: BionicConfig) => bionicPorts(c),
    fields: () => [
      { t: 'node', render: (ctx) => {
        const cfg = ctx.cfg as BionicConfig;
        return (
          <VisualCardGrid
            label={driverText('text.t404')}
            value={cfg.battery}
            options={bionicBatteryOptions(cfg.power)}
            onChange={(battery) => ctx.update({ battery })}
          />
        );
      }, graph: BIONIC_GRAPH_COVERAGE.battery },
      { t: 'node', render: (ctx) => <BionicPowerDifficulty ctx={ctx as DriverCtx<BionicConfig>} />, graph: BIONIC_GRAPH_COVERAGE.power },
      { t: 'seg', label: driverText('text.t320'), layout: 'two-card', get: (c: BionicConfig) => (c.lubricated ? 'on' : 'off'),
        options: [{ v: 'on', label: driverText('text.t405') }, { v: 'off', label: driverText('text.t056') }], set: (v) => ({ lubricated: v === 'on' }), graph: BIONIC_GRAPH_COVERAGE.lubricated },
      { t: 'node', render: (ctx) => {
        const cfg = ctx.cfg as BionicConfig;
        return (
          <VisualCardGrid
            label={driverText('text.t406')}
            value={cfg.lubricant}
            options={bionicLubricantOptions()}
            onChange={(lubricant) => ctx.update({ lubricant })}
            muted={!cfg.lubricated}
            disabled={!cfg.lubricated}
          />
        );
      }, graph: BIONIC_GRAPH_COVERAGE.lubricant },
      { t: 'node', render: (ctx) => {
        const c = ctx.cfg as BionicConfig;
        return (
          <BionicConfigNote cfg={c} />
        );
      } },
      { t: 'node', render: (ctx) => <BionicAddonModules ctx={ctx as DriverCtx<BionicConfig>} />, graph: [
        BIONIC_GRAPH_COVERAGE.garnish,
        BIONIC_GRAPH_COVERAGE.microchipBedtimeSeconds,
        BIONIC_GRAPH_COVERAGE.services,
      ] },
    ],
  },

  // ── 植物:野生/人工·变异·增速·种子·外壳 ───────────────────────────────────
  plant: {
    get unitWord() { return driverText('text.t407'); },
    countOneCardWidth: true,
    showRecipeOverview: true,
    autoInit: true,
    defaults: () => ({ ...DEFAULT_PLANT_CONFIG }),
    readConfig: (d) => d.plant,
    writeConfig: (api, id, c: PlantConfig) => api.setPlantConfig(id, c),
    ports: (proc, c: PlantConfig) => plantPorts(proc.entityId, c),
    warnings: (ctx) => {
      const m = ctx.ports.meta;
      return m.carnivore && !m.carnivorePrey ? (
        <Callout tone="error" title={driverText('text.t408')}>
          {driverText('jsx.j113')}{m.carnivore === 'flytrap' ? driverText('text.t409') : driverText('text.t410')}{driverText('jsx.j114')}{m.carnivore === 'flytrap' ? driverText('text.t411') : driverText('text.t412')}{driverText('options.punctuation.period')}
        </Callout>
      ) : null;
    },
    fields: () => [
      { t: 'node', render: (ctx) => <PlantCountMode ctx={ctx} />, graph: PLANT_GRAPH_COVERAGE.fractional },
      { t: 'seg', label: driverText('text.t413'), layout: 'two-card', get: (c: PlantConfig) => c.wild,
        options: [{ v: false, label: driverText('text.t414') }, { v: true, label: driverText('text.t415') }], set: (v) => ({ wild: v }), graph: PLANT_GRAPH_COVERAGE.wild },
      {
        t: 'seg', label: driverText('text.t390'), layout: 'two-card',
        show: (ctx) => plantPorts(ctx.proc.entityId, { ...ctx.cfg, heatMode: 'normal' }).inputs.some((port) => port.materialId === 'Heat'),
        get: (c: PlantConfig) => c.heatMode === 'ignore' ? 'ignore' : 'normal',
        options: [{ v: 'normal', label: driverText('text.t391') }, { v: 'ignore', label: driverText('text.t392') }],
        set: (v) => ({ heatMode: v === 'ignore' ? 'ignore' : 'normal' }), graph: PLANT_GRAPH_COVERAGE.heatMode,
      },
      // 食肉植物：猎物选择(替代灌溉/输出);非食肉植物：输出/灌溉/其余。
      { t: 'node', show: (ctx) => !!plantCarnivore(ctx.proc.entityId), render: (ctx) => <CarnivorePrey ctx={ctx} />, graph: PLANT_GRAPH_COVERAGE.prey },
      { t: 'node', show: (ctx) => isForestTreePlant(ctx.proc.entityId), render: (ctx) => <ForestTreeOptions ctx={ctx} />, graph: [PLANT_GRAPH_COVERAGE.forestTreeBranches, PLANT_GRAPH_COVERAGE.farmStation, PLANT_GRAPH_COVERAGE.farmStationFarmingLevel, PLANT_GRAPH_COVERAGE.pollination] },
      { t: 'node', show: (ctx) => isVineMotherPlant(ctx.proc.entityId), render: (ctx) => <VineMotherOptions ctx={ctx} />, graph: PLANT_GRAPH_COVERAGE.vineBranches },
      { t: 'node', show: (ctx) => isSeaTreePlant(ctx.proc.entityId), render: (ctx) => <SeaTreeOptions ctx={ctx} />, graph: PLANT_GRAPH_COVERAGE.seaTreeBranches },
      { t: 'node', show: (ctx) => isOxyCoralPlant(ctx.proc.entityId), render: (ctx) => <OxyCoralOptions ctx={ctx} />, graph: [PLANT_GRAPH_COVERAGE.oxyCoralLit, PLANT_GRAPH_COVERAGE.oxyCoralLitFraction] },
      { t: 'node', show: (ctx) => isWheezewortPlant(ctx.proc.entityId), render: (ctx) => <WheezewortOptions ctx={ctx} />, graph: PLANT_GRAPH_COVERAGE.wheezewortGasId },
      { t: 'node', show: (ctx) => isSpaceTreePlant(ctx.proc.entityId), render: (ctx) => <SpaceTreeOptions ctx={ctx} />, graph: [PLANT_GRAPH_COVERAGE.spaceTreeBranches, PLANT_GRAPH_COVERAGE.spaceTreeLux, PLANT_GRAPH_COVERAGE.spaceTreeMode, PLANT_GRAPH_COVERAGE.mutation, PLANT_GRAPH_COVERAGE.farmStation, PLANT_GRAPH_COVERAGE.farmStationFarmingLevel] },
      { t: 'node', show: (ctx) => ctx.proc.entityId === MIMIKA_PLANT_ID, render: (ctx) => <MimikaLifecycleOptions ctx={ctx} />, graph: [PLANT_GRAPH_COVERAGE.mimikaOutput, PLANT_GRAPH_COVERAGE.provideTending] },
      { t: 'seg', label: driverText('text.t092'), layout: 'two-card', show: (ctx) => ctx.proc.entityId !== MIMIKA_PLANT_ID && !plantCarnivore(ctx.proc.entityId) && !isForestTreePlant(ctx.proc.entityId) && !isVineMotherPlant(ctx.proc.entityId) && !isSeaTreePlant(ctx.proc.entityId) && !isOxyCoralPlant(ctx.proc.entityId) && !isOxyfernPlant(ctx.proc.entityId) && !isWheezewortPlant(ctx.proc.entityId) && !isSpaceTreePlant(ctx.proc.entityId), get: (c: PlantConfig) => c.output ?? 'crop',
        options: [{ v: 'crop', label: driverText('text.t416') }, { v: 'growth', label: driverText('text.t417') }], set: (v) => ({ output: v }), graph: PLANT_GRAPH_COVERAGE.output },
      { t: 'node', render: (ctx) => <PlantHarvestModeControl ctx={ctx} />, graph: [PLANT_GRAPH_COVERAGE.harvestMode, PLANT_GRAPH_COVERAGE.vineMode, PLANT_GRAPH_COVERAGE.seaTreeMode] },
      { t: 'node', show: (ctx) => !plantCarnivore(ctx.proc.entityId), render: (ctx) => <PlantFeed ctx={ctx} />, graph: PLANT_GRAPH_COVERAGE.irrigationEls },
      // PlantRest 对食肉植物也显:变异/增速(农业站+授粉)/种子(露饵花)适用;外壳(无)/生长度模式(output!=growth)自动隐藏。
      { t: 'node', render: (ctx) => <PlantRest ctx={ctx} />, graph: [
        PLANT_GRAPH_COVERAGE.mutation,
        PLANT_GRAPH_COVERAGE.farmStation,
        PLANT_GRAPH_COVERAGE.farmStationFarmingLevel,
        PLANT_GRAPH_COVERAGE.pollination,
        PLANT_GRAPH_COVERAGE.considerSeeds,
        PLANT_GRAPH_COVERAGE.farmingLevel,
        PLANT_GRAPH_COVERAGE.considerShell,
      ] },
    ],
  },

  // ── 试验体52B:固定一棵，食物热量密度限制树液上限 ─────────────────────
  sapTree: {
    get unitWord() { return driverText('text.t418'); },
    hideCount: true,
    showRecipeOverview: true,
    bodyClass: 'p-2.5',
    autoInit: true,
    defaults: () => DEFAULT_SAP_TREE_CONFIG,
    readConfig: (d) => d.sapTree,
    writeConfig: (api, id, c: SapTreeConfig) => api.setSapTreeConfig(id, c),
    ports: (_proc, c: SapTreeConfig) => sapTreePorts(c),
    fields: () => [
      { t: 'node', render: (ctx) => <SapTreeFoodSelect ctx={ctx} />, graph: SAP_TREE_GRAPH_COVERAGE.foodIds },
      { t: 'node', render: (ctx) => <SapTreeSummary ctx={ctx} /> },
    ],
    footer: () => <>{driverText('jsx.j115')}</>,
  },

  // ── 小动物:野生/驯化·喂食·幸福度·收获·补充·变异·处死·剪毛 ───────────────────
  critter: {
    unitWord: (ctx) => isBeeHive(ctx.entityId) ? driverText('text.t399') : driverText('text.t419'),
    countOneCardWidth: true,
    // 全部动物统一在数量下展示当前输入、主体与输出；蜂巢/疫病章鱼仍保留各自专用参数编辑器。
    showRecipeOverview: true,
    autoInit: true,
    defaults: (proc) => {
      if (isBeeHive(proc.entityId)) {
        return { ...DEFAULT_CRITTER_CONFIG, tame: false, fed: false, happiness: 0, happyMods: {}, beeHiveMode: 'uranium', beeHiveOutput: 'baby' };
      }
      if (isGlom(proc.entityId)) {
        return { ...DEFAULT_CRITTER_CONFIG, tame: false, fed: false, happiness: 0, happyMods: {} };
      }
      // 不可牧养(如蚋虱):强制野生(无驯化/梳理/喂食)——否则默认 tame+幸福4 会把繁殖算成 ×10。
      const wildOnly = !isRanchable(proc.entityId);
      const primaryFoodId = critterFoods(proc.entityId)[0]?.id;
      const base = { ...DEFAULT_CRITTER_CONFIG, foodIds: primaryFoodId ? [primaryFoodId] : undefined,
        ...(supportsCritterEggChances(proc.entityId) ? { eggChanceOverrides: {} } : {}),
        ...(wildOnly ? { tame: false, fed: false, happyMods: {} } : {}) };
      return normalizeCritterSpecialConfig(proc.entityId, { ...base, happiness: computeHappiness(base, proc.entityId) });
    },
    // 不可牧养物种归一时也强制 tame:false(防旧配置/导入残留 tame:true 让野生算成驯化繁殖)。
    normalize: (c: CritterConfig, proc) => {
      if (isBeeHive(proc.entityId)) {
        return {
          ...DEFAULT_CRITTER_CONFIG,
          ...c,
          tame: false,
          fed: false,
          happiness: 0,
          happyMods: {},
          beeHiveMode: c.beeHiveMode ?? 'uranium',
          beeHiveOutput: c.beeHiveOutput ?? 'baby',
        };
      }
      if (isGlom(proc.entityId)) {
        return { ...DEFAULT_CRITTER_CONFIG, ...c, tame: false, fed: false, happiness: 0, happyMods: {} };
      }
      const c2 = isRanchable(proc.entityId) ? c : { ...c, tame: false };
      const special = normalizeCritterSpecialConfig(proc.entityId, c2);
      const feeding = normalizeCritterFeeding(special);
      return { ...feeding, happiness: computeHappiness(feeding, proc.entityId) };
    },
    readConfig: (d) => d.critter,
    writeConfig: (api, id, c: CritterConfig) => api.setCritterConfig(id, c),
    ports: (proc, c: CritterConfig) => critterPorts(proc.entityId, c),
    warnings: (ctx) => {
      const cfg = ctx.cfg as CritterConfig; const proc = ctx.proc; const m = ctx.ports.meta;
      if (isBeeHive(proc.entityId) || isGlom(proc.entityId)) return null;
      const primaryFoodId = critterFoodIds(cfg)[0];
      const morphedTo = cfg.considerMorphs && cfg.tame ? morphTrigger(proc.entityId, primaryFoodId) : null;
      const morphName = morphedTo ? gameName(morphedTo) : null;
      const wildMixed = !!cfg.considerMorphs && !cfg.tame && (m.eggChances?.length ?? 0) > 1;
      const mixNames = wildMixed
        ? (m.eggChances ?? []).map((e: { egg: string }) => {
            const critter = critters.find((candidate) => candidate.eggId === e.egg);
            return critter ? gameName(critter.id) : null;
          }).filter(Boolean).join(' / ')
        : '';
      return (
        <>
          {morphedTo && (
            <Callout tone="warn">
              {driverText('jsx.j116')}{gameName(primaryFoodId ?? '')}{driverText('jsx.j117')}<b>{morphName}</b>{driverText('jsx.j118')}{gameName(proc.entityId)}{driverText('options.punctuation.period')}
              <button type="button" onClick={() => ctx.getState().switchCritterEntity(ctx.nodeId, morphedTo)}
                className="ml-1 border-0 bg-transparent p-0 font-bold text-accent underline-offset-2 transition hover:underline focus-visible:outline-none focus-visible:underline">{driverText('jsx.j119')}{morphName}{driverText('jsx.j120')}</button>
              <span className="text-warning/80"> {driverText('jsx.j121')}</span>
            </Callout>
          )}
          {wildMixed && (
            <Callout tone="info">
              {driverText('jsx.j122')}{mixNames}{driverText('jsx.j123')}{gameName(proc.entityId)} {driverText('jsx.j124')}</Callout>
          )}
        </>
      );
    },
    fields: () => [
      { t: 'node', show: (ctx) => isBeeHive(ctx.entityId), render: (ctx) => <BeeHiveMode ctx={ctx} /> },
      { t: 'node', show: (ctx) => isGlom(ctx.entityId), render: (ctx) => <GlomMode ctx={ctx} /> },
      // 状态(野生/驯化):仅可牧养物种。不可牧养(如蚋虱)→ 永远野生,隐藏此切换。
      { t: 'seg', label: driverText('text.t420'), show: (ctx) => isRanchable(ctx.entityId), get: (c: CritterConfig) => c.tame,
        layout: 'two-card',
        options: [{ v: false, label: driverText('text.t421') }, { v: true, label: driverText('text.t422') }], set: (v) => ({ tame: v }), graph: CRITTER_GRAPH_COVERAGE.tame },
      // 喂食:仅有食谱物种。蚋虱靠叮咬不进食(无 diet)→ 隐藏。
      { t: 'node', show: (ctx) => hasDiet(ctx.entityId), render: (ctx) => <CritterFeed ctx={ctx} />, graph: CRITTER_GRAPH_COVERAGE.foodIds },
      { t: 'node', show: (ctx) => isChameleon(ctx.entityId), render: (ctx) => <ChameleonChlorineMode ctx={ctx} />, graph: CRITTER_GRAPH_COVERAGE.chameleonChlorineEnabled },
      { t: 'node', show: (ctx) => isPacuCleaner(ctx.entityId), render: (ctx) => <PacuCleanerPurificationMode ctx={ctx} />, graph: CRITTER_GRAPH_COVERAGE.pacuCleanerPurificationEnabled },
      // 直饮器(喝奶)已并入「幸福度」区域(CritterHappiness)——它影响补水幸福度,放那里更合适。
      // 挤奶站(仅可挤物种:海牛/鱿/海马)。卡路里型=喂饱固定产物;海马=繁殖力转卵浆(保留1蛋)。
      { t: 'node', show: (ctx) => isMilkable(ctx.entityId), render: (ctx) => <CritterMilking ctx={ctx} />, graph: CRITTER_GRAPH_COVERAGE.milked },
      {
        t: 'seg',
        label: driverText('text.t423'),
        show: (ctx) => ctx.entityId === 'DivergentBeetle' || ctx.entityId === 'DivergentWorm',
        get: (c: CritterConfig) => c.provideTending === true,
        layout: 'two-card',
        options: [{ v: false, label: driverText('text.t056') }, { v: true, label: driverText('text.t424') }],
        set: (provideTending) => ({ provideTending }),
        graph: CRITTER_GRAPH_COVERAGE.provideTending,
      },
      {
        t: 'seg',
        label: driverText('text.t425'),
        show: (ctx) => ctx.entityId === 'Mosquito',
        get: (c: CritterConfig) => c.provideBites === true,
        layout: 'two-card',
        options: [{ v: false, label: driverText('text.t426') }, { v: true, label: driverText('text.t427') }],
        set: (provideBites) => ({ provideBites }),
        graph: CRITTER_GRAPH_COVERAGE.provideBites,
      },
      // 海牛族陨石繁殖(无蛋):太空视野开关 + 繁殖摘要(过剩→活体海牛)。= 主产出之一,留主区。
      { t: 'node', show: (ctx) => isMooRepro(ctx.entityId), render: (ctx) => <CritterMooRepro ctx={ctx} /> },
      // 飞鱼(Puft)贵族邻近双稳态繁殖:显当前模式(有/无贵族 → 产什么)。= 主产出语义,留主区。
      { t: 'node', show: (ctx) => isPuft(ctx.entityId), render: (ctx) => <CritterPuftRepro ctx={ctx} /> },
      // 幸福度:全物种显示。野生(含蚋虱)也会**拥挤/体温**压幸福 → 压到 ≤−10 痛苦则停止繁殖;
      //  CritterHappiness 内部已自适应野生(藏梳理/驯化−1,只留拥挤/温度)。不可一刀切删。
      { t: 'node', show: (ctx) => !isBeeHive(ctx.entityId) && !isGlom(ctx.entityId), render: (ctx) => <CritterHappiness ctx={ctx} />,
        graph: [CRITTER_GRAPH_COVERAGE.happinessMode, CRITTER_GRAPH_COVERAGE.happinessCycle, CRITTER_GRAPH_COVERAGE.happyMods, CRITTER_GRAPH_COVERAGE.feeder, CRITTER_GRAPH_COVERAGE.receiveBites] },
      { t: 'node', show: (ctx) => isRanchable(ctx.entityId) && !isBeeHive(ctx.entityId) && !isGlom(ctx.entityId),
        render: (ctx) => <CritterRanchLabor ctx={ctx} />, graph: CRITTER_GRAPH_COVERAGE.rancherHusbandry },
      // 剪毛(仅产毛物种,如毛毡鼠)= 主产物,留在主区不折叠。
      { t: 'node', show: (ctx) => !!ctx.ports.meta.shearItem,
        graph: [CRITTER_GRAPH_COVERAGE.shear, CRITTER_GRAPH_COVERAGE.shearGrowth], render: (ctx) => {
        const cfg = ctx.cfg as CritterConfig; const m = ctx.ports.meta;
        const enabled = cfg.shear !== false;
        const summary = driverText('dynamic.d156', { value0: gameName(m.shearItem), value1: m.shearsPerLife });
        return (
          <section className="flex flex-col gap-1.5">
            <TwoCardSettingRow label={driverText('text.t428')}>
              <Seg value={enabled} onChange={(shear) => ctx.update({ shear })}
                options={[{ v: true, label: driverText('text.t428') }, { v: false, label: driverText('text.t429') }]} />
            </TwoCardSettingRow>
            <DisabledSettings disabled={!enabled} ariaLabel={driverText('text.t430')} className="flex flex-col gap-1.5">
              {m.shearTemperatureRangeC && (
                <TwoCardSettingRow label={driverText('text.t431')}>
                  <Seg value={cfg.shearGrowth ?? 'optimal'} onChange={(shearGrowth) => ctx.update({ shearGrowth })}
                    options={[{ v: 'optimal', label: driverText('text.t432') }, { v: 'stunted', label: driverText('text.t433') }]} />
                </TwoCardSettingRow>
              )}
              <CalculationDisclosure summary={summary}>
                {m.shearAtmosphere && <p>{driverText('jsx.j125')}</p>}
                {m.shearRequiredFood && <p>{driverText('jsx.j126')}{gameName(m.shearRequiredFood)}{driverText('options.punctuation.period')}</p>}
                {m.shearTemperatureRangeC && <p>{driverText('jsx.j127')}{temperatureLabel(m.shearTemperatureRangeC[0])}–{temperatureLabel(m.shearTemperatureRangeC[1])}{driverText('jsx.j128').replace('°C', '')}{m.shearGrowthCycles} {driverText('jsx.j129')}</p>}
              </CalculationDisclosure>
            </DisabledSettings>
          </section>
        );
      } },
      // 缓螺栖息：泡液=粘蛋白基础15;干地=+15(→30,但会脱水需补水)= 影响主产物,留主区。
      { t: 'seg', label: driverText('text.t434'), show: (ctx) => isSnail(ctx.entityId), get: (c: CritterConfig) => c.habitat ?? 'liquid',
        layout: 'two-card',
        options: [{ v: 'liquid', label: driverText('text.t435') }, { v: 'dryland', label: driverText('text.t436') }], set: (v) => ({ habitat: v }), graph: CRITTER_GRAPH_COVERAGE.habitat },
      // 木壳蟹只在非乙醇格周期脱壳；成熟壳与死亡壳不受这个环境门控。
      { t: 'seg', label: driverText('text.t437'), show: (ctx) => isCrabWood(ctx.entityId), get: (c: CritterConfig) => c.crabWoodMoltCell ?? 'nonEthanol',
        layout: 'two-card',
        options: [{ v: 'nonEthanol', label: driverText('text.t438') }, { v: 'ethanol', label: driverText('text.t439') }],
        set: (v) => ({ crabWoodMoltCell: v }), graph: CRITTER_GRAPH_COVERAGE.crabWoodMoltCell },
      // 补充阶段决定种群维护时输入成年、幼崽还是蛋，是核心养殖语义，直接放在主设置区。
      { t: 'seg', label: driverText('text.t440'), show: (ctx) => !isBeeHive(ctx.entityId) && !isGlom(ctx.entityId) && !isMooRepro(ctx.entityId),
        get: (c: CritterConfig) => c.replenish,
        layout: 'two-card',
        options: [{ v: 'adult', label: driverText('text.t010') }, { v: 'baby', label: driverText('text.t441') }, { v: 'egg', label: driverText('text.t007') }],
        set: (v) => ({ replenish: v }), graph: CRITTER_GRAPH_COVERAGE.replenish },
      // 选「蛋」后孵化方式与补充语义紧密相连，也一并保持在主区，避免再次藏进折叠项。
      { t: 'seg', label: driverText('text.t442'), show: (ctx) => !isBeeHive(ctx.entityId) && !isGlom(ctx.entityId)
          && (ctx.cfg as CritterConfig).replenish === 'egg' && hasEggStage(ctx.entityId),
        get: (c: CritterConfig) => !!c.incubator,
        layout: 'two-card',
        options: [{ v: false, label: driverText('text.t026') }, { v: true, label: driverText('text.t443') }],
        set: (v) => ({ incubator: v }), graph: CRITTER_GRAPH_COVERAGE.incubator },
      // ── 进阶设置(默认收起):次要微调收进一个分区,保持主面板干净 ──
      { t: 'group', label: driverText('text.t444'), defaultOpen: false, show: (ctx) => !isBeeHive(ctx.entityId) && !isGlom(ctx.entityId), fields: [
        // 取整(原「台数」,措辞对小动物怪)= 求解出的只数是否取整,模式说明已并入此控件下方。
        { t: 'node', render: (ctx) => <CritterCountMode ctx={ctx} />, graph: CRITTER_GRAPH_COVERAGE.fractional },
        // 变异(基础权重拆变种蛋):飞鱼繁殖由贵族邻近双稳态驱动、基础权重无意义 → 隐藏。
        { t: 'node', show: (ctx) => !isPuft(ctx.entityId),
          render: (ctx) => <CritterMorphSettings key={ctx.nodeId} ctx={ctx} />,
          graph: [CRITTER_GRAPH_COVERAGE.considerMorphs, CRITTER_GRAPH_COVERAGE.eggChanceOverrides, CRITTER_GRAPH_COVERAGE.sweetleTendingGrubfruit] },
        // 死亡产物(活体食材物种):活体=老死前活取成活体X(喂食肉小动物/植物或屠宰),保留全程剪毛。
        { t: 'seg', label: driverText('text.t447'), show: (ctx) => isLiveHarvestable(ctx.entityId), get: (c: CritterConfig) => c.deathProduct ?? 'meat',
          layout: 'two-card',
          options: [{ v: 'meat', label: driverText('text.t448') }, { v: 'live', label: driverText('text.t449') }], set: (v) => ({ deathProduct: v }), graph: CRITTER_GRAPH_COVERAGE.deathProduct },
        // 蛋自循环:考虑=本体蛋只给净额(余/缺);不考虑=本体蛋全产出+全补充两条边(模块化蛋统一外送/补回)。海牛无蛋/飞鱼贵族驱动→隐藏。
        { t: 'seg', label: driverText('text.t450'), show: (ctx) => !isMooRepro(ctx.entityId) && !isPuft(ctx.entityId), get: (c: CritterConfig) => c.eggSelfLoop !== false,
          layout: 'two-card',
          options: [{ v: true, label: driverText('text.t451') }, { v: false, label: driverText('text.t452') }], set: (v) => ({ eggSelfLoop: v }), graph: CRITTER_GRAPH_COVERAGE.eggSelfLoop },
        { t: 'node', render: (ctx) => <CritterCull ctx={ctx} />, graph: CRITTER_GRAPH_COVERAGE.cullAtCycles },
      ] },
    ],
    footer: (ctx) => {
      if (isBeeHive(ctx.entityId)) {
        const mode = (ctx.cfg as CritterConfig).beeHiveMode ?? 'uranium';
        return mode === 'live'
          ? driverText('text.t453')
          : driverText('text.t454');
      }
      if (isGlom(ctx.entityId)) return driverText('text.t455');
      if (isPlugSlug(ctx.entityId)) {
        const profile = plugSlugPowerProfile(ctx.cfg as CritterConfig);
        return profile.mode === 'fed'
          ? driverText('dynamic.d157', { value0: formatPowerW(profile.nightPeakW), value1: formatPowerW(profile.averageW) })
          : driverText('dynamic.d158', { value0: Math.round((profile.calorieDepleteCycles ?? 0) * 10) / 10, value1: formatPowerW(profile.averageW) });
      }
      return undefined;
    },
    extra: (ctx) => isBeeHive(ctx.entityId) || isGlom(ctx.entityId) ? null : <CritterPopulation ctx={ctx} />,
  },
};
