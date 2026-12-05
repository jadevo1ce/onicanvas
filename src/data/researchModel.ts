import { DEFAULT_WORKER_ATTRIBUTE_LEVEL } from './attributeDefaults';

/**
 * 研究点不是游戏中具有质量的 Prefab。计算图把它们建模为按“点”计数的
 * 虚拟物料，以便把不同科技等级的需求与对应研究设施连接起来。
 */
export const BASIC_RESEARCH_POINT_ID = 'ResearchPointAlpha';
export const ADVANCED_RESEARCH_POINT_ID = 'ResearchPointBeta';
export const APPLIED_SCIENCE_RESEARCH_POINT_ID = 'ResearchPointDelta';
export const DATA_ANALYSIS_RESEARCH_POINT_ID = 'ResearchPointOrbital';

export const RESEARCH_POINT_IDS = [
  BASIC_RESEARCH_POINT_ID,
  ADVANCED_RESEARCH_POINT_ID,
  APPLIED_SCIENCE_RESEARCH_POINT_ID,
  DATA_ANALYSIS_RESEARCH_POINT_ID,
] as const;

export type ResearchPointId = (typeof RESEARCH_POINT_IDS)[number];
export type ResearchPointMaterialSpec = {
  id: ResearchPointId;
  name: string;
  nameEn: string;
  category: 'other';
  unit: 'count';
  unitWord: '点';
  /** 从游戏 research_type_*_icon Sprite 导出的独立图标资源。 */
  iconAssetId: ResearchPointId;
};

export const RESEARCH_POINT_MATERIALS: readonly ResearchPointMaterialSpec[] = [
  {
    id: BASIC_RESEARCH_POINT_ID,
    name: '基础研究点',
    nameEn: 'Novice Research Point',
    category: 'other',
    unit: 'count',
    unitWord: '点',
    iconAssetId: BASIC_RESEARCH_POINT_ID,
  },
  {
    id: ADVANCED_RESEARCH_POINT_ID,
    name: '高级研究点',
    nameEn: 'Advanced Research Point',
    category: 'other',
    unit: 'count',
    unitWord: '点',
    iconAssetId: ADVANCED_RESEARCH_POINT_ID,
  },
  {
    id: APPLIED_SCIENCE_RESEARCH_POINT_ID,
    name: '应用科学研究点',
    nameEn: 'Applied Sciences Research Point',
    category: 'other',
    unit: 'count',
    unitWord: '点',
    iconAssetId: APPLIED_SCIENCE_RESEARCH_POINT_ID,
  },
  {
    id: DATA_ANALYSIS_RESEARCH_POINT_ID,
    name: '数据分析研究点',
    nameEn: 'Data Analysis Research Point',
    category: 'other',
    unit: 'count',
    unitWord: '点',
    iconAssetId: DATA_ANALYSIS_RESEARCH_POINT_ID,
  },
] as const;

const researchPointById = new Map<ResearchPointId, ResearchPointMaterialSpec>(
  RESEARCH_POINT_MATERIALS.map((material) => [material.id, material]),
);

export function researchPointMaterialOf(id: string | undefined): ResearchPointMaterialSpec | undefined {
  return id ? researchPointById.get(id as ResearchPointId) : undefined;
}
export const RESEARCH_CENTER_ENTITY_ID = 'ResearchCenter';
export const ADVANCED_RESEARCH_CENTER_ENTITY_ID = 'AdvancedResearchCenter';
export const VIRTUAL_PLANETARIUM_ENTITY_ID = 'DLC1CosmicResearchCenter';
export const NUCLEAR_RESEARCH_CENTER_ENTITY_ID = 'NuclearResearchCenter';

export const RESEARCH_FACILITY_ENTITY_IDS = [
  RESEARCH_CENTER_ENTITY_ID,
  ADVANCED_RESEARCH_CENTER_ENTITY_ID,
  VIRTUAL_PLANETARIUM_ENTITY_ID,
  NUCLEAR_RESEARCH_CENTER_ENTITY_ID,
] as const;

export type ResearchFacilityEntityId = (typeof RESEARCH_FACILITY_ENTITY_IDS)[number];
export type ResearchInputUnit = 'kg' | 'count';

export type ResearchFacilitySpec = {
  entityId: ResearchFacilityEntityId;
  processId: `b:${ResearchFacilityEntityId}#0`;
  name: string;
  nameEn: string;
  outputPointId: ResearchPointId;
  inputMaterialId: string;
  inputUnit: ResearchInputUnit;
  inputAmountPerPoint: number;
  baseSecondsPerPoint: number;
  powerW: number;
  /** 研究站、超级计算机和虚拟天象仪自带 +200% 研究速度。 */
  flatEfficiencyBonus: 0 | 2;
};

export const RESEARCH_FACILITIES: readonly ResearchFacilitySpec[] = [
  {
    entityId: RESEARCH_CENTER_ENTITY_ID,
    processId: 'b:ResearchCenter#0',
    name: '研究站',
    nameEn: 'Research Station',
    outputPointId: BASIC_RESEARCH_POINT_ID,
    inputMaterialId: 'Dirt',
    inputUnit: 'kg',
    inputAmountPerPoint: 50,
    baseSecondsPerPoint: 45,
    powerW: 60,
    flatEfficiencyBonus: 2,
  },
  {
    entityId: ADVANCED_RESEARCH_CENTER_ENTITY_ID,
    processId: 'b:AdvancedResearchCenter#0',
    name: '超级计算机',
    nameEn: 'Super Computer',
    outputPointId: ADVANCED_RESEARCH_POINT_ID,
    inputMaterialId: 'Water',
    inputUnit: 'kg',
    inputAmountPerPoint: 50,
    baseSecondsPerPoint: 60,
    powerW: 120,
    flatEfficiencyBonus: 2,
  },
  {
    entityId: VIRTUAL_PLANETARIUM_ENTITY_ID,
    processId: 'b:DLC1CosmicResearchCenter#0',
    name: '虚拟天象仪',
    nameEn: 'Virtual Planetarium',
    outputPointId: DATA_ANALYSIS_RESEARCH_POINT_ID,
    inputMaterialId: 'OrbitalResearchDatabank',
    inputUnit: 'count',
    inputAmountPerPoint: 1,
    baseSecondsPerPoint: 50,
    powerW: 120,
    flatEfficiencyBonus: 2,
  },
  {
    entityId: NUCLEAR_RESEARCH_CENTER_ENTITY_ID,
    processId: 'b:NuclearResearchCenter#0',
    name: '材料研究终端',
    nameEn: 'Materials Study Terminal',
    outputPointId: APPLIED_SCIENCE_RESEARCH_POINT_ID,
    inputMaterialId: 'HighEnergyParticle',
    inputUnit: 'count',
    inputAmountPerPoint: 10,
    baseSecondsPerPoint: 100,
    powerW: 120,
    flatEfficiencyBonus: 0,
  },
] as const;

const researchFacilityByEntityId = new Map<ResearchFacilityEntityId, ResearchFacilitySpec>(
  RESEARCH_FACILITIES.map((facility) => [facility.entityId, facility]),
);

export function isResearchFacilityEntityId(
  entityId: string | undefined,
): entityId is ResearchFacilityEntityId {
  return !!entityId && researchFacilityByEntityId.has(entityId as ResearchFacilityEntityId);
}

export function researchFacilitySpecOf(
  entityId: string | undefined,
): ResearchFacilitySpec | undefined {
  return entityId
    ? researchFacilityByEntityId.get(entityId as ResearchFacilityEntityId)
    : undefined;
}

export const RESEARCH_SECONDS_PER_CYCLE = 600;
export const RESEARCH_MIN_ATTRIBUTE_MULTIPLIER = 0.5;
export const RESEARCH_SCIENCE_BONUS_PER_POINT = 0.4;
export const RESEARCH_LIGHT_BONUS = 0.15;
export const RESEARCH_LABORATORY_BONUS = 0.10;
export const STUDY_TOOLS_BONUS_PER_UNIT = 0.05;

export function acceptsStudyTools(entityId: string | undefined): boolean {
  return entityId === 'ResearchCenter' || entityId === 'AdvancedResearchCenter' || entityId === 'NuclearResearchCenter';
}

export function normalizeStudyToolsCount(count: number | undefined): number {
  return typeof count === 'number' && Number.isFinite(count)
    ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(count))) : 0;
}

export type ResearchWorkConfig = {
  /** 研究操作者的科学属性；保留负值，由 Workable 的 0.5 下限封底。 */
  attributeLevel?: number;
  lit?: boolean;
  inLaboratory?: boolean;
  studyToolsCount?: number;
};

export type NormalizedResearchWorkConfig = {
  attributeLevel: number;
  lit: boolean;
  inLaboratory: boolean;
  studyToolsCount: number;
};

export type ResearchFacilityStats = NormalizedResearchWorkConfig & {
  entityId: ResearchFacilityEntityId;
  processId: string;
  outputPointId: ResearchPointId;
  inputMaterialId: string;
  inputUnit: ResearchInputUnit;
  inputAmountPerPoint: number;
  baseSecondsPerPoint: number;
  flatEfficiencyBonus: number;
  attributeWorkMultiplier: number;
  workSpeed: number;
  secondsPerPoint: number;
  pointsPerCycle: number;
  inputAmountPerCycle: number;
  powerW: number;
  energyKJPerCycle: number;
};

export function normalizeResearchWorkConfig(
  config: Partial<ResearchWorkConfig> = {},
): NormalizedResearchWorkConfig {
  return {
    attributeLevel: config.attributeLevel == null
      ? DEFAULT_WORKER_ATTRIBUTE_LEVEL
      : typeof config.attributeLevel === 'number' && Number.isFinite(config.attributeLevel)
        ? config.attributeLevel
        : 0,
    lit: config.lit === true,
    inLaboratory: config.inLaboratory === true,
    studyToolsCount: normalizeStudyToolsCount(config.studyToolsCount),
  };
}

/** max(0.5, 1 + 0.4S + 0.15L + 0.10R + 0.05T)，不包含设施自带的固定 +200%。 */
export function researchAttributeWorkMultiplier(
  config: Partial<ResearchWorkConfig> = {},
): number {
  const normalized = normalizeResearchWorkConfig(config);
  return Math.max(
    RESEARCH_MIN_ATTRIBUTE_MULTIPLIER,
    1
      + RESEARCH_SCIENCE_BONUS_PER_POINT * normalized.attributeLevel
      + (normalized.lit ? RESEARCH_LIGHT_BONUS : 0)
      + (normalized.inLaboratory ? RESEARCH_LABORATORY_BONUS : 0)
      + normalized.studyToolsCount * STUDY_TOOLS_BONUS_PER_UNIT,
  );
}

/**
 * 设施总效率：前三类为 2 + attributeMultiplier，材料研究终端则只有
 * attributeMultiplier。未知实体返回 undefined，避免将非研究建筑误归类。
 */
export function researchWorkSpeed(
  entityId: string | undefined,
  config: Partial<ResearchWorkConfig> = {},
): number | undefined {
  const facility = researchFacilitySpecOf(entityId);
  if (!facility) return undefined;
  return facility.flatEfficiencyBonus + researchAttributeWorkMultiplier({
    ...config, studyToolsCount: acceptsStudyTools(entityId) ? config.studyToolsCount : 0,
  });
}

/** 一台设施在满负载、连续工作口径下的每周期摘要。 */
export function researchFacilityStats(
  entityId: ResearchFacilityEntityId,
  config: Partial<ResearchWorkConfig> = {},
): ResearchFacilityStats {
  const facility = researchFacilitySpecOf(entityId);
  if (!facility) throw new RangeError(`Unknown research facility: ${entityId}`);
  const normalized = normalizeResearchWorkConfig({
    ...config, studyToolsCount: acceptsStudyTools(entityId) ? config.studyToolsCount : 0,
  });
  const attributeWorkMultiplier = researchAttributeWorkMultiplier(normalized);
  const workSpeed = facility.flatEfficiencyBonus + attributeWorkMultiplier;
  const secondsPerPoint = facility.baseSecondsPerPoint / workSpeed;
  const pointsPerCycle = RESEARCH_SECONDS_PER_CYCLE / secondsPerPoint;
  return {
    ...normalized,
    entityId: facility.entityId,
    processId: facility.processId,
    outputPointId: facility.outputPointId,
    inputMaterialId: facility.inputMaterialId,
    inputUnit: facility.inputUnit,
    inputAmountPerPoint: facility.inputAmountPerPoint,
    baseSecondsPerPoint: facility.baseSecondsPerPoint,
    flatEfficiencyBonus: facility.flatEfficiencyBonus,
    attributeWorkMultiplier,
    workSpeed,
    secondsPerPoint,
    pointsPerCycle,
    inputAmountPerCycle: pointsPerCycle * facility.inputAmountPerPoint,
    powerW: facility.powerW,
    energyKJPerCycle: facility.powerW * RESEARCH_SECONDS_PER_CYCLE / 1000,
  };
}
