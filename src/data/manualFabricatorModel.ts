import { automaticBatchDurationFactor, automaticBatchSupportForEntity } from './automaticBatchSupport';
import type { ManualWorkConfig } from '../types';
import { runtimeT } from '../i18n/runtime';
import { DEFAULT_WORKER_ATTRIBUTE_LEVEL } from './attributeDefaults';
import type { ProcPort, Process } from './processes';
import { acceptsStudyTools, normalizeStudyToolsCount, researchFacilitySpecOf, STUDY_TOOLS_BONUS_PER_UNIT } from './researchModel';
import {
  COMPOST_ACTIVE_SECONDS,
  COMPOST_BUILDING_ID,
  compostSteadyStats,
} from './compostModel';
import {
  OIL_WELL_ENTITY_ID,
  OIL_WELL_PRESSURIZE_SECONDS,
  oilWellSteadyStats,
} from './oilWellModel';
import {
  FOOD_DEHYDRATOR_EMPTY_BASE_SECONDS,
  FOOD_DEHYDRATOR_ENTITY_ID,
  FOOD_DEHYDRATOR_RECIPE_ACTIVE_SECONDS,
  isStagedFoodDehydratorRecipe,
  SMOKER_EMPTY_BASE_SECONDS,
  SMOKER_ENTITY_ID,
  SMOKER_RECIPE_ACTIVE_SECONDS,
  stagedFoodSteadyStats,
} from './smokerModel';

/** Workable.GetEfficiencyMultiplier 中的通用封底与工作区加成。 */
import { OXYLITE_REFINERY_ID, oxyliteRefineryPortFactor } from './oxyliteRefineryModel';

export const MANUAL_WORK_MIN_SPEED = 0.5;
export const MANUAL_WORK_LIGHT_BONUS = 0.15;
export const MANUAL_WORK_LABORATORY_BONUS = 0.1;

/** 金属精炼器每批搬运 400 kg 冷却液；单根液管长期最多排出 10 kg/s。 */
export const METAL_REFINERY_COOLANT_KG_PER_BATCH = 400;
export const LIQUID_PIPE_MAX_KG_PER_SECOND = 10;
export const METAL_REFINERY_DRAIN_SECONDS = METAL_REFINERY_COOLANT_KG_PER_BATCH / LIQUID_PIPE_MAX_KG_PER_SECOND;

/** U60 explicitly registered receivers, limited to modeled manual ComplexRecipes. */
export const FABRICATOR_SUPPORT_DURATION_FACTOR = 0.85;
export function fabricatorSupportOf(entityId?: string): 'workshop' | 'cooking' | 'forge' | undefined {
  switch (entityId) {
    case 'CraftingTable':
    case 'AdvancedCraftingTable':
    case 'RockCrusher':
    case 'FabricatedWoodMaker':
    case 'SupermaterialRefinery':
      return 'workshop';
    case 'CookingStation':
    case 'GourmetCookingStation':
    case 'Deepfryer':
    case 'EggCracker':
    case 'MicrobeMusher':
    case 'SushiBar':
    case SMOKER_ENTITY_ID:
    case FOOD_DEHYDRATOR_ENTITY_ID:
      return 'cooking';
    case 'GlassForge':
    case 'MetalRefinery':
      return 'forge';
    default:
      return undefined;
  }
}

export type ManualWorkAttribute = 'machinery' | 'cooking' | 'compounding' | 'research' | 'art' | 'strength';
export type ManualWorkUnit = 'compostFlip' | 'depressurization' | 'researchPoint' | 'smokerEmpty';

export type ManualWorkProfile = {
  attribute: ManualWorkAttribute;
  attributeConverterId: 'MachinerySpeed' | 'CookingSpeed' | 'CompoundingSpeed' | 'ResearchSpeed' | 'ArtSpeed' | 'TidyingSpeed';
  /** 计算证据与旧注解键使用的稳定中文标识；运行时展示请调用 manualWorkAttributeLabel。 */
  attributeLabel: '机械' | '烹饪' | '医疗' | '科学' | '创作' | '力量';
  bonusPerPoint: number;
  /** Workable 属性倍率之外的固定加成；研究站类前三种设施固有 +200%。 */
  flatEfficiencyBonus?: number;
  laboratoryBonusEligible?: boolean;
  forcedLit?: boolean;
  /** Some separate emptying Workables use lighting but no worker attribute. */
  noAttribute?: boolean;
  /** 单次工作完成的游戏语义；普通 ComplexRecipe 默认为“批”。 */
  workUnit?: ManualWorkUnit;
};

const MACHINERY: ManualWorkProfile = {
  attribute: 'machinery',
  attributeConverterId: 'MachinerySpeed',
  attributeLabel: '机械',
  bonusPerPoint: 0.1,
};
const COOKING: ManualWorkProfile = {
  attribute: 'cooking',
  attributeConverterId: 'CookingSpeed',
  attributeLabel: '烹饪',
  bonusPerPoint: 0.05,
};
const COMPOUNDING: ManualWorkProfile = {
  attribute: 'compounding',
  attributeConverterId: 'CompoundingSpeed',
  attributeLabel: '医疗',
  bonusPerPoint: 0.1,
};
const RESEARCH: ManualWorkProfile = {
  attribute: 'research',
  attributeConverterId: 'ResearchSpeed',
  attributeLabel: '科学',
  bonusPerPoint: 0.4,
};
const ART: ManualWorkProfile = {
  attribute: 'art',
  attributeConverterId: 'ArtSpeed',
  attributeLabel: '创作',
  bonusPerPoint: 0.1,
};
const STRENGTH: ManualWorkProfile = {
  attribute: 'strength',
  attributeConverterId: 'TidyingSpeed',
  attributeLabel: '力量',
  bonusPerPoint: 0.25,
};

/**
 * U59 人工工作白名单。ComplexFabricator 主要列需要复制人完成配方工作的工作站；
 * 另含研究工作、周期维护，以及自动配方结束后的熏炉清空工作。
 */
export const MANUAL_WORK_PROFILES: Readonly<Record<string, ManualWorkProfile>> = {
  [COMPOST_BUILDING_ID]: { ...STRENGTH, workUnit: 'compostFlip' },
  [OIL_WELL_ENTITY_ID]: { ...MACHINERY, workUnit: 'depressurization' },
  AdvancedCraftingTable: MACHINERY,
  ClothingFabricator: MACHINERY,
  CraftingTable: MACHINERY,
  DiamondPress: MACHINERY,
  FabricatedWoodMaker: MACHINERY,
  GlassForge: MACHINERY,
  ManualHighEnergyParticleSpawner: MACHINERY,
  MetalRefinery: MACHINERY,
  MilkPress: MACHINERY,
  MissileFabricator: MACHINERY,
  OrbitalResearchCenter: { ...MACHINERY, laboratoryBonusEligible: true },
  RockCrusher: MACHINERY,
  SludgePress: MACHINERY,
  SuitFabricator: MACHINERY,
  SupermaterialRefinery: MACHINERY,

  CookingStation: COOKING,
  Deepfryer: COOKING,
  EggCracker: COOKING,
  GourmetCookingStation: COOKING,
  MicrobeMusher: COOKING,
  [SMOKER_ENTITY_ID]: { ...COOKING, workUnit: 'smokerEmpty' },
  [FOOD_DEHYDRATOR_ENTITY_ID]: { ...COOKING, bonusPerPoint: 0, noAttribute: true, workUnit: 'smokerEmpty' },
  SushiBar: COOKING,

  Apothecary: COMPOUNDING,
  ChemicalRefinery: RESEARCH,
  ClothingAlterationStation: ART,
  // 重复开采配方只在故事完成后启用；Completed 状态会开启遗迹自带的 1000 lux 灯。
  FossilDig: { ...ART, forcedLit: true },

  ResearchCenter: {
    ...RESEARCH,
    flatEfficiencyBonus: 2,
    laboratoryBonusEligible: true,
    workUnit: 'researchPoint',
  },
  AdvancedResearchCenter: {
    ...RESEARCH,
    flatEfficiencyBonus: 2,
    laboratoryBonusEligible: true,
    workUnit: 'researchPoint',
  },
  DLC1CosmicResearchCenter: {
    ...RESEARCH,
    flatEfficiencyBonus: 2,
    laboratoryBonusEligible: true,
    workUnit: 'researchPoint',
  },
  NuclearResearchCenter: {
    ...RESEARCH,
    laboratoryBonusEligible: true,
    workUnit: 'researchPoint',
  },
};

const MANUAL_WORK_ATTRIBUTE_FALLBACKS: Readonly<Record<ManualWorkAttribute, string>> = {
  machinery: '机械',
  cooking: '烹饪',
  compounding: '医疗',
  research: '科学',
  art: '创作',
  strength: '力量',
};

const MANUAL_WORK_UNIT_FALLBACKS: Readonly<Record<ManualWorkUnit, string>> = {
  compostFlip: '次翻堆',
  depressurization: '次泄压',
  researchPoint: '研究点',
  smokerEmpty: '次清空',
};

/** DriverPanel 每次展示时按当前语言解析，避免模块加载时锁定语言。 */
export function manualWorkAttributeLabel(profile: ManualWorkProfile): string {
  return runtimeT(
    'drivers',
    `runtime.manualWork.attribute.${profile.attribute}`,
    MANUAL_WORK_ATTRIBUTE_FALLBACKS[profile.attribute],
  );
}

export function manualWorkUnitLabel(profile: ManualWorkProfile): string | undefined {
  return profile.workUnit == null
    ? undefined
    : runtimeT(
        'drivers',
        `runtime.manualWork.unit.${profile.workUnit}`,
        MANUAL_WORK_UNIT_FALLBACKS[profile.workUnit],
      );
}

export const MANUAL_WORK_ENTITY_IDS: readonly string[] = Object.freeze(Object.keys(MANUAL_WORK_PROFILES));

export type NormalizedManualWorkConfig = {
  attributeLevel: number;
  lit: boolean;
  inLaboratory: boolean;
  studyToolsCount?: number;
  fabricatorSupport?: true;
};

export type ManualWorkStats = {
  applicable: boolean;
  profile?: ManualWorkProfile;
  normalized: NormalizedManualWorkConfig;
  attributeBonus: number;
  lightBonus: number;
  laboratoryBonus: number;
  studyToolsBonus: number;
  fabricatorDurationFactor?: number;
  flatEfficiencyBonus: number;
  /** Workable.GetEfficiencyMultiplier 的最终倍率。 */
  efficiencyMultiplier: number;
  baseSeconds?: number;
  workSeconds?: number;
  /** 两批完成之间的长期最短间隔；普通工作站等于 workSeconds。 */
  batchIntervalSeconds?: number;
  /** 单台长期物料速率相对静态基础端口的倍率。 */
  throughputMultiplier: number;
  /** 建筑真正处于工作/耗电状态的长期占比。普通人工配方持续排队时为 1。 */
  activeDuty: number;
  pipeLimited: boolean;
  /** 转换阶段与人工维护阶段交替，人工提速只缩短停机，不会突破活动期瞬时流量。 */
  periodicDowntime?: {
    kind: 'compost-flip' | 'oil-well-release' | 'smoker-empty' | 'dehydrator-empty';
    nominalActiveSeconds?: number;
    activeSeconds: number;
    laborSecondsPerCycle: number;
  };
};

const finiteOr = (value: unknown, fallback: number): number => (
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
);

export function manualWorkProfileOf(
  entityOrProcess: string | Pick<Process, 'entityId'> | undefined,
): ManualWorkProfile | undefined {
  const entityId = typeof entityOrProcess === 'string' ? entityOrProcess : entityOrProcess?.entityId;
  return entityId ? MANUAL_WORK_PROFILES[entityId] : undefined;
}

export function isManualFabricatorProcess(proc: Pick<Process, 'id' | 'entityId'> | undefined): boolean {
  return !!proc && proc.id.startsWith('cr:') && !!manualWorkProfileOf(proc.entityId)
    && (proc.entityId !== FOOD_DEHYDRATOR_ENTITY_ID || isStagedFoodDehydratorRecipe(proc.id));
}

/** ComplexRecipe 人工配方与非 ComplexRecipe 的研究工作共用同一效率/端口层。 */
export function isManualWorkProcess(proc: Pick<Process, 'id' | 'entityId'> | undefined): boolean {
  if (isManualFabricatorProcess(proc)) return true;
  if (!proc || !manualWorkProfileOf(proc.entityId)) return false;
  if (proc.entityId === COMPOST_BUILDING_ID || proc.entityId === OIL_WELL_ENTITY_ID) return true;
  const research = researchFacilitySpecOf(proc.entityId);
  return !!research && proc.id === research.processId;
}

/** 仅回答 ComplexRecipe 人工配方覆盖；研究工作使用上方泛化判定。 */
export const manualRecipeIsAffected = isManualFabricatorProcess;

export function normalizeManualWorkConfig(
  entityId: string | undefined,
  config: Partial<ManualWorkConfig> = {},
): NormalizedManualWorkConfig {
  const profile = manualWorkProfileOf(entityId);
  const attributeLevel = profile?.noAttribute ? 0 : config.attributeLevel == null
    ? DEFAULT_WORKER_ATTRIBUTE_LEVEL
    : finiteOr(config.attributeLevel, 0);
  const studyToolsCount = acceptsStudyTools(entityId) ? normalizeStudyToolsCount(config.studyToolsCount) : 0;
  return {
    attributeLevel,
    lit: profile?.forcedLit === true || (entityId !== OXYLITE_REFINERY_ID && !automaticBatchSupportForEntity(entityId) && config.lit === true),
    inLaboratory: profile?.laboratoryBonusEligible === true && config.inLaboratory === true,
    ...(studyToolsCount > 0 ? { studyToolsCount } : {}),
    ...(config.fabricatorSupport === true && (fabricatorSupportOf(entityId) || entityId === OXYLITE_REFINERY_ID || automaticBatchSupportForEntity(entityId)) ? { fabricatorSupport: true } : {}),
  };
}

export function manualWorkStats(
  proc: Pick<Process, 'id' | 'entityId' | 'batchSeconds'>,
  config: Partial<ManualWorkConfig> = {},
): ManualWorkStats {
  const entityProfile = manualWorkProfileOf(proc.entityId);
  const applicable = isManualWorkProcess(proc);
  const profile = applicable ? entityProfile : undefined;
  const normalized = normalizeManualWorkConfig(proc.entityId, config);
  if (!profile) {
    const autoDuration = automaticBatchDurationFactor(proc, normalized);
    return {
      applicable: false,
      normalized,
      attributeBonus: 0,
      lightBonus: 0,
      laboratoryBonus: 0,
      studyToolsBonus: 0,
      flatEfficiencyBonus: 0,
      efficiencyMultiplier: 1,
      throughputMultiplier: 1 / autoDuration,
      activeDuty: 1,
      pipeLimited: false,
    };
  }

  const attributeBonus = profile.bonusPerPoint * normalized.attributeLevel;
  const lightBonus = normalized.lit ? MANUAL_WORK_LIGHT_BONUS : 0;
  const laboratoryBonus = normalized.inLaboratory ? MANUAL_WORK_LABORATORY_BONUS : 0;
  const studyToolsBonus = (normalized.studyToolsCount ?? 0) * STUDY_TOOLS_BONUS_PER_UNIT;
  const flatEfficiencyBonus = profile.flatEfficiencyBonus ?? 0;
  const efficiencyMultiplier = flatEfficiencyBonus + Math.max(
    MANUAL_WORK_MIN_SPEED,
    1 + attributeBonus + lightBonus + laboratoryBonus + studyToolsBonus,
  );
  const baseSeconds = finiteOr(proc.batchSeconds, 0) > 0 ? finiteOr(proc.batchSeconds, 0) : undefined;
  const fabricatorDurationFactor = normalized.fabricatorSupport && isManualFabricatorProcess(proc)
    ? FABRICATOR_SUPPORT_DURATION_FACTOR : 1;
  const workSeconds = baseSeconds == null ? undefined : baseSeconds * fabricatorDurationFactor / efficiencyMultiplier;

  if (proc.entityId === COMPOST_BUILDING_ID) {
    const steady = compostSteadyStats(efficiencyMultiplier);
    return {
      applicable,
      profile,
      normalized,
      attributeBonus,
      lightBonus,
      laboratoryBonus,
      studyToolsBonus,
      flatEfficiencyBonus,
      efficiencyMultiplier,
      baseSeconds,
      workSeconds: steady.flipSeconds,
      batchIntervalSeconds: steady.intervalSeconds,
      throughputMultiplier: steady.productionDuty,
      activeDuty: steady.productionDuty,
      pipeLimited: false,
      periodicDowntime: {
        kind: 'compost-flip',
        activeSeconds: COMPOST_ACTIVE_SECONDS,
        laborSecondsPerCycle: steady.laborSecondsPerCycle,
      },
    };
  }

  if (proc.entityId === OIL_WELL_ENTITY_ID) {
    const steady = oilWellSteadyStats(efficiencyMultiplier);
    return {
      applicable,
      profile,
      normalized,
      attributeBonus,
      lightBonus,
      laboratoryBonus,
      studyToolsBonus,
      flatEfficiencyBonus,
      efficiencyMultiplier,
      baseSeconds,
      workSeconds: steady.releaseSeconds,
      batchIntervalSeconds: steady.intervalSeconds,
      throughputMultiplier: steady.productionDuty,
      activeDuty: steady.productionDuty,
      pipeLimited: false,
      periodicDowntime: {
        kind: 'oil-well-release',
        activeSeconds: OIL_WELL_PRESSURIZE_SECONDS,
        laborSecondsPerCycle: steady.laborSecondsPerCycle,
      },
    };
  }

  if (proc.entityId === SMOKER_ENTITY_ID || proc.entityId === FOOD_DEHYDRATOR_ENTITY_ID) {
    const isSmoker = proc.entityId === SMOKER_ENTITY_ID;
    const emptyBase = isSmoker ? SMOKER_EMPTY_BASE_SECONDS : FOOD_DEHYDRATOR_EMPTY_BASE_SECONDS;
    const nominal = baseSeconds ?? (isSmoker ? SMOKER_RECIPE_ACTIVE_SECONDS : FOOD_DEHYDRATOR_RECIPE_ACTIVE_SECONDS);
    const steady = stagedFoodSteadyStats(efficiencyMultiplier, nominal * fabricatorDurationFactor, emptyBase);
    return {
      applicable,
      profile,
      normalized,
      attributeBonus,
      lightBonus,
      laboratoryBonus,
      studyToolsBonus,
      flatEfficiencyBonus,
      efficiencyMultiplier,
      baseSeconds: emptyBase,
      workSeconds: steady.emptySeconds,
      batchIntervalSeconds: steady.intervalSeconds,
      ...(fabricatorDurationFactor !== 1 ? { fabricatorDurationFactor } : {}),
      throughputMultiplier: nominal / steady.intervalSeconds,
      activeDuty: steady.productionDuty,
      pipeLimited: false,
      periodicDowntime: {
        kind: isSmoker ? 'smoker-empty' : 'dehydrator-empty',
        nominalActiveSeconds: nominal,
        activeSeconds: steady.activeSeconds,
        laborSecondsPerCycle: steady.laborSecondsPerCycle,
      },
    };
  }

  if (proc.entityId === 'MetalRefinery' && baseSeconds != null && workSeconds != null) {
    const batchIntervalSeconds = Math.max(workSeconds, METAL_REFINERY_DRAIN_SECONDS);
    return {
      applicable,
      profile,
      normalized,
      attributeBonus,
      lightBonus,
      laboratoryBonus,
      studyToolsBonus,
      flatEfficiencyBonus,
      efficiencyMultiplier,
      baseSeconds,
      workSeconds,
      batchIntervalSeconds,
      ...(fabricatorDurationFactor !== 1 ? { fabricatorDurationFactor } : {}),
      throughputMultiplier: baseSeconds / batchIntervalSeconds,
      activeDuty: workSeconds / batchIntervalSeconds,
      pipeLimited: METAL_REFINERY_DRAIN_SECONDS > workSeconds + 1e-9,
    };
  }

  return {
    applicable,
    profile,
    normalized,
    attributeBonus,
    lightBonus,
    laboratoryBonus,
    studyToolsBonus,
    flatEfficiencyBonus,
    efficiencyMultiplier,
    ...(baseSeconds == null ? {} : {
      baseSeconds,
      workSeconds,
      batchIntervalSeconds: workSeconds,
    }),
    ...(fabricatorDurationFactor !== 1 ? { fabricatorDurationFactor } : {}),
    throughputMultiplier: baseSeconds == null ? efficiencyMultiplier : efficiencyMultiplier / fabricatorDurationFactor,
    activeDuty: 1,
    pipeLimited: false,
  };
}

export function effectiveManualRecipePorts(
  proc: Pick<Process, 'id' | 'entityId' | 'batchSeconds' | 'inputs' | 'outputs'>,
  config: Partial<ManualWorkConfig> = {},
): { inputs: ProcPort[]; outputs: ProcPort[]; stats: ManualWorkStats } {
  const stats = manualWorkStats(proc, config);
  const scale = stats.throughputMultiplier;
  const scaled = (ports: readonly ProcPort[], direction: 'input' | 'output'): ProcPort[] => ports.map((port) => ({
    ...port,
    rate: port.rate * (port.rateBasis === 'active' ? stats.activeDuty : scale)
      * oxyliteRefineryPortFactor(proc.id, direction, port.materialId, stats.normalized),
  }));
  return {
    inputs: scaled(proc.inputs, 'input'),
    outputs: scaled(proc.outputs, 'output'),
    stats,
  };
}

export function sameManualWorkConfig(
  entityId: string | undefined,
  left: Partial<ManualWorkConfig> = {},
  right: Partial<ManualWorkConfig> = {},
): boolean {
  const a = normalizeManualWorkConfig(entityId, left);
  const b = normalizeManualWorkConfig(entityId, right);
  return a.attributeLevel === b.attributeLevel && a.lit === b.lit && a.inLaboratory === b.inLaboratory
    && a.studyToolsCount === b.studyToolsCount && a.fabricatorSupport === b.fabricatorSupport;
}
