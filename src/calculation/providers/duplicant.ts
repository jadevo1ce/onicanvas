import { foodCaloriesPerKgOf, foods, nameOf } from '../../data/database';
import { SPACE_RACER_TURBO } from '../../data/u60Recreation';
import {
  DUPLICANT_BASE_AIR_GS,
  DUPLICANT_CO2_CONVERSION,
  YUCKY_LUNGS_EXTRA_AIR_GS,
  duplicantBreathingStats,
} from '../../data/duplicantBreathingModel';
import { physicalKgForCatalogAmount } from '../../data/itemUnitModel';
import {
  BOTTOMLESS_STOMACH_KCAL_PER_CYCLE, DUPLICANT_TRAITS, FLATULENCE_MEAN_GS,
  duplicantCaloriesPerCycle, duplicantGarnishCalorieMultiplier, duplicantTraitStats,
  fixedDuplicantPopulation, normalizeDuplicantTraitCounts,
} from '../../data/duplicantTraitsModel';
import {
  DREAM_BLOCKS_PER_JOURNAL,
  DREAM_JOURNAL_ID,
  normalizePajamaDreamingConfig,
} from '../../data/duplicantDreamJournalModel';
import {
  MINION_MEDICINES,
  minionMedicineById,
  minionMedicineUseSetting,
  minionServicesFromDuplicant,
  mirrorMinionServicesIntoDuplicant,
} from '../../data/minionServicesModel';
import {
  ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE,
  atmoSuitWearStats,
} from '../../data/atmoSuitWearModel';
import {
  MINION_GARNISH_BY_MATERIAL_ID,
  MINION_GARNISH_DEFINITIONS,
  minionGarnishStats,
  normalizeMinionGarnishConfig,
} from '../../data/minionGarnishModel';
import {
  CALORIE_SETTINGS,
  DEFAULT_DUPLICANT_FOOD_ID,
  DEFAULT_DUPLICANT_CONFIG,
  DUPLICANT_ADJUSTABLE_FACILITY_KINDS,
  DUPLICANT_FACILITIES,
  PEE_KG_PER_CYCLE,
  calorieMult,
  duplicantFacilityUseMaterialIdForKind,
  duplicantFacilityUseSettingForKind,
  duplicantPorts,
  duplicantWasteFacilityId,
  foodRateGs,
  processById,
  SPACE_RACER_TURBO_FACILITY,
  spaceRacerTurboCompletedUses,
  type ProcPort,
  type Process,
} from '../../data/processes';
import {
  ATMO_SUIT_REPAIR_ID,
  MOSQUITO_BITE_ID,
  facilityUseMaterialId,
} from '../../data/virtualResources';
import {
  asUnit,
  add,
  derived,
  divide,
  fact,
  input,
  multiply,
  nearest,
  quantity,
  quantitiesNear,
  type CalculationBinding,
} from '../../explain/core';
import type { DuplicantConfig, MinionMedicineId, ProcessNodeData } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
  type ExplainedPort,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderCapability,
  type ProviderScenario,
} from '../runtime';
import {
  playerFlowUnitId,
  projectPlayerFlowValue,
  registerPlayerFlowUnit,
  solverFlowUnitId,
} from './playerFlow';

export const DUPLICANT_CALCULATION_PROVIDER_ID = 'duplicant';
export const DUPLICANT_CALCULATION_PROVIDER_VERSION = 16;

export type DuplicantCalculationProviderConfig = Readonly<{
  processId: string;
  duplicant: Readonly<DuplicantConfig>;
  foodIds: readonly string[];
  /** @deprecated 兼容旧检查与外部调用；等于 foodIds[0]。 */
  foodId?: string;
  calorieSetting: string;
  fixedPopulation?: number;
}>;

const SOURCE_GAME = 'duplicant.source.game-data';
const SOURCE_SETTING = 'duplicant.source.current-setting';
const SOURCE_FOOD_RULE = 'duplicant.source.food-rule';
const SOURCE_WASTE_RULE = 'duplicant.source.waste-rule';
const SOURCE_TURBO_RULE = 'duplicant.source.space-racer-turbo';
const SOURCE_MEDICINE_RULE = 'duplicant.source.medicine-frequency-rule';
const SOURCE_FACILITY_RULE = 'duplicant.source.facility-frequency-rule';
const SOURCE_BITE_RULE = 'duplicant.source.mosquito-bite-rule';
const SOURCE_SUIT_RULE = 'duplicant.source.atmo-suit-wear-rule';
const SOURCE_GARNISH_RULE = 'duplicant.source.garnish-rule';
const SOURCE_DREAM_RULE = 'duplicant.source.pajama-dreaming-rule';
const SOURCE_BREATHING_RULE = 'duplicant.source.breathing-rule';
const SOURCE_TRAIT_RULE = 'duplicant.source.trait-rule';
const COUNT_CYCLE_TO_GS = 1000 / 600;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeFoodIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => (
    typeof item === 'string' && foodCaloriesPerKgOf(item) != null
  )))];
}

/** 新画布使用有序 foodIds；显式空数组表示不设置食物，旧画布的单个 foodId 会自动升级。 */
export function duplicantFoodIdsOf(nodeData: Partial<ProcessNodeData>): string[] {
  if (Array.isArray(nodeData.foodIds)) {
    const normalized = normalizeFoodIds(nodeData.foodIds);
    if (nodeData.foodIds.length === 0) return [];
    return normalized.length > 0 ? normalized : [DEFAULT_DUPLICANT_FOOD_ID];
  }
  return typeof nodeData.foodId === 'string' && foodCaloriesPerKgOf(nodeData.foodId) != null
    ? [nodeData.foodId]
    : [DEFAULT_DUPLICANT_FOOD_ID];
}

function processIdFromConfig(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.processId === 'string') return raw.processId;
  const process = isRecord(raw.process) ? raw.process : undefined;
  const identity = process && isRecord(process.identity) ? process.identity : undefined;
  return identity && typeof identity.processId === 'string' ? identity.processId : undefined;
}

function normalizeDuplicantConfig(raw: unknown): Readonly<DuplicantConfig> {
  const input = isRecord(raw) ? raw : {};
  const { addonModules: _legacyAddonModules, ...calculationInput } = input;
  const wasteMode = input.wasteMode === 'pee'
    || input.wasteMode === 'outhouse'
    || input.wasteMode === 'flush'
    || input.wasteMode === 'wall'
    || input.wasteMode === 'none'
    ? input.wasteMode
    : DEFAULT_DUPLICANT_CONFIG.wasteMode;
  const merged = {
    ...DEFAULT_DUPLICANT_CONFIG,
    ...calculationInput,
    pollutedOxygen: input.pollutedOxygen === true,
    traitCounts: Object.freeze(normalizeDuplicantTraitCounts(input.traitCounts)),
    atmoSuitWearPercent: atmoSuitWearStats({
      atmoSuitWearPercent: input.atmoSuitWearPercent as number | undefined,
    }).wearPercent,
    atmoSuitDurabilitySetting: atmoSuitWearStats({
      atmoSuitDurabilitySetting: input.atmoSuitDurabilitySetting as DuplicantConfig['atmoSuitDurabilitySetting'],
    }).durabilitySetting,
    atmoSuitSustainabilityTraining: input.atmoSuitSustainabilityTraining === true,
    pajamaDreaming: normalizePajamaDreamingConfig(
      isRecord(input.pajamaDreaming) ? input.pajamaDreaming : DEFAULT_DUPLICANT_CONFIG.pajamaDreaming,
    ),
    wasteMode,
    facilityUses: isRecord(input.facilityUses)
      ? Object.freeze({ ...input.facilityUses })
      : Object.freeze({ ...DEFAULT_DUPLICANT_CONFIG.facilityUses }),
    garnish: normalizeMinionGarnishConfig(
      isRecord(input.garnish) ? input.garnish : DEFAULT_DUPLICANT_CONFIG.garnish,
    ),
  } as DuplicantConfig;
  return Object.freeze(mirrorMinionServicesIntoDuplicant(
    merged,
    minionServicesFromDuplicant(merged),
  ));
}

export function normalizeDuplicantProviderConfig(raw: unknown): DuplicantCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Duplicant Provider requires a process configuration');
  const processId = processIdFromConfig(raw);
  const process = processId ? processById.get(processId) : undefined;
  if (!process || process.calculation.providerId !== DUPLICANT_CALCULATION_PROVIDER_ID) {
    throw new Error(`Duplicant Provider cannot resolve catalog process: ${processId ?? '(missing)'}`);
  }
  const nodeData = isRecord(raw.nodeData) ? raw.nodeData : undefined;
  const requested = isRecord(raw.duplicant)
    ? raw.duplicant
    : nodeData && isRecord(nodeData.duplicant)
      ? nodeData.duplicant
      : {};
  const explicitFoodList = Array.isArray(raw.foodIds)
    ? raw.foodIds
    : nodeData && Array.isArray(nodeData.foodIds)
      ? nodeData.foodIds
      : undefined;
  const explicitFoodIds = explicitFoodList == null ? undefined : normalizeFoodIds(explicitFoodList);
  const requestedFoodId = typeof raw.foodId === 'string'
    ? raw.foodId
    : nodeData && typeof nodeData.foodId === 'string'
      ? nodeData.foodId
      : undefined;
  const requestedFoodIds = explicitFoodIds ?? (foodCaloriesPerKgOf(requestedFoodId) != null ? [requestedFoodId!] : []);
  const foodIds = explicitFoodList?.length === 0
    ? []
    : requestedFoodIds.length > 0 ? requestedFoodIds : [DEFAULT_DUPLICANT_FOOD_ID];
  const foodId = foodIds[0];
  const requestedCalorieSetting = typeof raw.calorieSetting === 'string'
    ? raw.calorieSetting
    : nodeData && typeof nodeData.calorieSetting === 'string'
      ? nodeData.calorieSetting
      : 'default';
  const calorieSetting = CALORIE_SETTINGS.some((setting) => setting.id === requestedCalorieSetting)
    ? requestedCalorieSetting
    : 'default';
  return Object.freeze({
    processId: process.id,
    fixedPopulation: nodeData
      ? fixedDuplicantPopulation(nodeData)
      : fixedDuplicantPopulation({ pinned: true, count: raw.fixedPopulation as number | undefined }),
    duplicant: normalizeDuplicantConfig(requested),
    foodIds: Object.freeze([...foodIds]),
    ...(foodId ? { foodId } : {}),
    calorieSetting,
  });
}

function registerSemantics(session: CalculationSession): void {
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前复制人设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_FOOD_RULE, label: '复制人进食换算规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_WASTE_RULE, label: '复制人排泄规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_TURBO_RULE, label: '完成涡轮太空过山车后呕吐', kind: 'game-data' });
  session.registerSource({ id: SOURCE_MEDICINE_RULE, label: '人物服药频率规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_FACILITY_RULE, label: '人物设施使用频率规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_BITE_RULE, label: '蚋虱叮咬行为事件规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_SUIT_RULE, label: '气压服耐久与修复换算规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_GARNISH_RULE, label: '餐桌佐料事件消耗规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_DREAM_RULE, label: '睡衣做梦累计产出规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_BREATHING_RULE, label: '持续呼吸污染氧时按肺部不适全覆盖计算，二氧化碳随实际耗气量产生', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_TRAIT_RULE, label: '有效特质人数按固定总人数分摊；胃肠胀气每次 100 克、平均间隔 33 秒', kind: 'model-rule' });
  if (!session.semantics.units.has('kcal/cycle/person')) {
    session.semantics.units.register({
      id: 'kcal/cycle/person',
      symbol: 'kcal/周期·人',
      dimension: { energy: 1, time: -1, entity: -1 },
      scale: 1,
    });
  }
  if (!session.semantics.units.has('person/process')) {
    session.semantics.units.register({
      id: 'person/process',
      symbol: '人/单位过程',
      dimension: { entity: 1, instance: -1 },
      scale: 1,
    });
  }
}

function atmoSuitRepairCoefficient(
  session: CalculationSession,
  port: ProcPort,
  config: DuplicantConfig,
): CalculatedQuantity {
  const stats = atmoSuitWearStats(config);
  const unitId = solverFlowUnitId(ATMO_SUIT_REPAIR_ID);
  const prefix = 'duplicant.atmo-suit-repair';
  const oneRepairMetric = `${prefix}.one-repair-per-cycle-rate`;
  const wornFractionMetric = `${prefix}.worn-cycle-fraction`;
  const baseLossMetric = `${prefix}.base-loss-per-worn-cycle`;
  const difficultyMetric = `${prefix}.difficulty-multiplier`;
  const trainingMetric = `${prefix}.training-multiplier`;
  const resultMetric = `${prefix}.solver-rate`;
  session.registerMetric({
    id: oneRepairMetric,
    label: '每周期一次气压服修复的求解速率',
    unitId,
    kind: 'fact',
  });
  session.registerMetric({
    id: wornFractionMetric,
    label: '平均穿戴气压服时间占比',
    unitId: 'scalar',
    kind: 'setting',
  });
  session.registerMetric({
    id: baseLossMetric,
    label: '气压服每完整穿戴一周期的基础耐久损失',
    unitId: 'scalar',
    kind: 'fact',
  });
  session.registerMetric({
    id: difficultyMetric,
    label: '当前太空服耐久难度倍率',
    unitId: 'scalar',
    kind: 'setting',
  });
  session.registerMetric({
    id: trainingMetric,
    label: '太空服持久性训练倍率',
    unitId: 'scalar',
    kind: 'setting',
  });
  session.registerMetric({
    id: resultMetric,
    label: '气压服长期平均修复需求',
    unitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: multiply(
      input(oneRepairMetric),
      input(wornFractionMetric),
      input(baseLossMetric),
      input(difficultyMetric),
      input(trainingMetric),
    ),
    outputUnitId: unitId,
    displayRounding: nearest(9, '计算展示保留 9 位小数'),
    ruleSourceId: SOURCE_SUIT_RULE,
  });
  const calculated = session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, {
    values: {
      [oneRepairMetric]: fact(
        oneRepairMetric,
        quantity(COUNT_CYCLE_TO_GS, session.semantics.units.get(unitId)),
        SOURCE_SUIT_RULE,
      ),
      [wornFractionMetric]: fact(
        wornFractionMetric,
        quantity(stats.wornCycleFraction, session.semantics.units.get('scalar')),
        SOURCE_SETTING,
      ),
      [baseLossMetric]: fact(
        baseLossMetric,
        quantity(ATMO_SUIT_BASE_DURABILITY_LOSS_PER_WORN_CYCLE, session.semantics.units.get('scalar')),
        SOURCE_GAME,
      ),
      [difficultyMetric]: fact(
        difficultyMetric,
        quantity(stats.difficultyMultiplier, session.semantics.units.get('scalar')),
        SOURCE_SETTING,
      ),
      [trainingMetric]: fact(
        trainingMetric,
        quantity(stats.trainingMultiplier, session.semantics.units.get('scalar')),
        SOURCE_SETTING,
      ),
    },
  }));
  if (calculated.exact.kind !== 'quantity' || Math.abs(calculated.exact.value - port.rate) > 1e-9) {
    throw new Error('Duplicant atmo suit repair formula no longer matches configured port');
  }
  return calculated;
}

function medicineCoefficient(
  session: CalculationSession,
  port: ProcPort,
  medicineId: MinionMedicineId,
  config: DuplicantConfig,
): CalculatedQuantity {
  const services = minionServicesFromDuplicant(config);
  const use = minionMedicineUseSetting(medicineId, services);
  const prefix = `duplicant.medicine.${medicineId}`;
  const oneItemMetric = `${prefix}.one-item-per-cycle-rate`;
  const usesMetric = `${prefix}.uses-per-cycle`;
  const resultMetric = `${prefix}.solver-rate`;
  const unitId = solverFlowUnitId(medicineId);
  session.registerMetric({
    id: oneItemMetric,
    label: `每周期一份${nameOf(medicineId)}的物理质量流`,
    unitId,
    kind: 'fact',
  });
  session.registerMetric({
    id: usesMetric,
    label: '当前每周期服用次数',
    unitId: 'scalar',
    kind: use.mode === 'manual' ? 'setting' : 'derived',
  });
  session.registerMetric({
    id: resultMetric,
    label: `${nameOf(medicineId)}长期消耗速率`,
    unitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: multiply(input(oneItemMetric), input(usesMetric)),
    outputUnitId: unitId,
    ruleSourceId: SOURCE_MEDICINE_RULE,
  });
  const calculated = session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, {
    values: {
      [oneItemMetric]: fact(
        oneItemMetric,
        quantity(physicalKgForCatalogAmount(medicineId, 1) * 1000 / 600, session.semantics.units.get(unitId)),
        SOURCE_GAME,
      ),
      [usesMetric]: fact(
        usesMetric,
        quantity(use.usesPerCycle, session.semantics.units.get('scalar')),
        use.mode === 'manual' ? SOURCE_SETTING : SOURCE_MEDICINE_RULE,
      ),
    },
  }));
  if (calculated.exact.kind !== 'quantity' || Math.abs(calculated.exact.value - port.rate) > 1e-9) {
    throw new Error(`Duplicant medicine formula no longer matches ${medicineId}`);
  }
  return calculated;
}

type DuplicantFacilityDemand = Readonly<{
  kind: 'waste' | (typeof DUPLICANT_ADJUSTABLE_FACILITY_KINDS)[number];
  materialId: string;
  mode: 'calculated' | 'manual';
  usesPerCycle: number;
}>;

function duplicantFacilityDemands(config: DuplicantConfig): readonly DuplicantFacilityDemand[] {
  const wasteFacilityId = duplicantWasteFacilityId(config.wasteMode);
  const wasteMaterialId = facilityUseMaterialId(wasteFacilityId);
  const wasteDemand: readonly DuplicantFacilityDemand[] = wasteMaterialId
    ? [Object.freeze({
        kind: 'waste',
        materialId: wasteMaterialId,
        mode: 'calculated',
        usesPerCycle: 1,
      })]
    : [];
  const adjustableDemands = DUPLICANT_ADJUSTABLE_FACILITY_KINDS.flatMap((kind) => {
    const materialId = duplicantFacilityUseMaterialIdForKind(kind, config);
    if (!materialId) return [];
    const use = duplicantFacilityUseSettingForKind(kind, config, 'standard');
    if (use.usesPerCycle <= 0) return [];
    return [Object.freeze({
      kind,
      materialId,
      mode: use.mode,
      usesPerCycle: use.usesPerCycle,
    })];
  });
  return Object.freeze([...wasteDemand, ...adjustableDemands]);
}

function facilityUseCoefficient(
  session: CalculationSession,
  port: ProcPort,
  demand: DuplicantFacilityDemand,
): CalculatedQuantity {
  const prefix = `duplicant.facility.${demand.kind}.${demand.materialId}`;
  const oneUseMetric = `${prefix}.one-use-per-cycle-rate`;
  const usesMetric = `${prefix}.uses-per-cycle`;
  const resultMetric = `${prefix}.solver-rate`;
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({
    id: oneUseMetric,
    label: `每周期一次${nameOf(port.materialId)}的计数流`,
    unitId,
    kind: 'fact',
  });
  session.registerMetric({
    id: usesMetric,
    label: '当前每周期设施使用次数',
    unitId: 'scalar',
    kind: demand.mode === 'manual' ? 'setting' : 'derived',
  });
  session.registerMetric({
    id: resultMetric,
    label: `${nameOf(port.materialId)}长期事件产出速率`,
    unitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: multiply(input(oneUseMetric), input(usesMetric)),
    outputUnitId: unitId,
    ruleSourceId: SOURCE_FACILITY_RULE,
  });
  return session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, {
    values: {
      [oneUseMetric]: fact(
        oneUseMetric,
        quantity(COUNT_CYCLE_TO_GS, session.semantics.units.get(unitId)),
        SOURCE_FACILITY_RULE,
      ),
      [usesMetric]: fact(
        usesMetric,
        quantity(demand.usesPerCycle, session.semantics.units.get('scalar')),
        demand.mode === 'manual' ? SOURCE_SETTING : SOURCE_FACILITY_RULE,
      ),
    },
  }));
}

function mosquitoBiteCoefficient(
  session: CalculationSession,
  port: ProcPort,
): CalculatedQuantity {
  const oneBiteMetric = 'duplicant.mosquito-bite.one-event-per-cycle-rate';
  const enabledMetric = 'duplicant.mosquito-bite.enabled';
  const resultMetric = 'duplicant.mosquito-bite.solver-rate';
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({
    id: oneBiteMetric,
    label: '每人每周期一次蚋虱叮咬的计数流',
    unitId,
    kind: 'fact',
  });
  session.registerMetric({
    id: enabledMetric,
    label: '当前是否计入被蚋虱叮咬',
    unitId: 'scalar',
    kind: 'setting',
  });
  session.registerMetric({
    id: resultMetric,
    label: '蚋虱叮咬长期需求速率',
    unitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: multiply(input(oneBiteMetric), input(enabledMetric)),
    outputUnitId: unitId,
    ruleSourceId: SOURCE_BITE_RULE,
  });
  return session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, {
    values: {
      [oneBiteMetric]: fact(
        oneBiteMetric,
        quantity(COUNT_CYCLE_TO_GS, session.semantics.units.get(unitId)),
        SOURCE_BITE_RULE,
      ),
      [enabledMetric]: fact(
        enabledMetric,
        quantity(1, session.semantics.units.get('scalar')),
        SOURCE_SETTING,
      ),
    },
  }));
}

function breathingCoefficients(
  session: CalculationSession,
  config: DuplicantConfig,
  fixedPopulation?: number,
): { air: CalculatedQuantity; co2: CalculatedQuantity } {
  const unitId = solverFlowUnitId('Oxygen');
  const prefix = 'duplicant.breathing';
  const values: Record<string, CalculationBinding> = {};
  const bind = (suffix: string, label: string, value: number, scalar = false, setting = false) => {
    const id = `${prefix}.${suffix}`;
    const unit = scalar ? 'scalar' : unitId;
    session.registerMetric({ id, label, unitId: unit, kind: setting ? 'setting' : 'fact' });
    values[id] = fact(id, quantity(value, session.semantics.units.get(unit)), setting ? SOURCE_SETTING : SOURCE_GAME);
    return id;
  };
  const base = bind('base-air', '每人基础空气消耗速率', DUPLICANT_BASE_AIR_GS);
  const traits = duplicantTraitStats(config, fixedPopulation);
  const population = bind('population', '手动固定的复制人总人数', fixedPopulation ?? 1, true, true);
  const traitAir = `${prefix}.trait-air`;
  const traitTerms = DUPLICANT_TRAITS.filter((trait) => trait.airDeltaGs !== 0).map((trait) => {
    const delta = bind(`${trait.id}-delta`, '每名特质拥有者的耗气变化', trait.airDeltaGs);
    const count = bind(`${trait.id}-count`, '拥有该呼吸特质的有效人数', traits.active ? traits.counts[trait.id] ?? 0 : 0, true, true);
    return multiply(input(delta), divide(input(count), input(population)));
  });
  session.registerMetric({ id: traitAir, label: '特质人数分摊后的空气消耗变化', unitId, kind: 'derived' });
  session.formulas.register({ id: `formula.${traitAir}`, metricId: traitAir, expression: add(...traitTerms), outputUnitId: unitId, ruleSourceId: SOURCE_TRAIT_RULE });
  values[traitAir] = derived(session.engine.evaluateFormula(`formula.${traitAir}`, { values }));
  const extra = bind('extra-air', '肺部不适增加的空气消耗速率', YUCKY_LUNGS_EXTRA_AIR_GS);
  const enabled = bind('polluted-oxygen', '是否持续直接呼吸污染氧', Number(duplicantBreathingStats(config).pollutedOxygen), true, true);
  const ratio = bind('co2-ratio', '呼吸耗气转化为二氧化碳的比例', DUPLICANT_CO2_CONVERSION, true);
  const airId = `${prefix}.air-rate`;
  const co2Id = `${prefix}.co2-rate`;
  session.registerMetric({ id: airId, label: '计入特质与肺部不适后的空气消耗速率', unitId, kind: 'result' });
  session.formulas.register({
    id: `formula.${airId}`,
    metricId: airId,
    expression: add(input(base), input(traitAir), multiply(input(extra), input(enabled))),
    outputUnitId: unitId,
    ruleSourceId: SOURCE_BREATHING_RULE,
  });
  const airTrace = session.engine.evaluateFormula(`formula.${airId}`, { values });
  values[airId] = derived(airTrace);
  session.registerMetric({ id: co2Id, label: '随实际耗气量产生的二氧化碳速率', unitId, kind: 'result' });
  session.formulas.register({
    id: `formula.${co2Id}`,
    metricId: co2Id,
    expression: multiply(input(airId), input(ratio)),
    outputUnitId: unitId,
    ruleSourceId: SOURCE_BREATHING_RULE,
  });
  return {
    air: session.fromTrace(airTrace),
    co2: session.fromTrace(session.engine.evaluateFormula(`formula.${co2Id}`, { values })),
  };
}

function fixedCoefficient(
  session: CalculationSession,
  port: ProcPort,
  index: number,
  direction: 'input' | 'output',
): CalculatedQuantity {
  const metricId = `duplicant.fixed.${direction}.${index}.solver-rate`;
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({
    id: metricId,
    label: `${nameOf(port.materialId)}${direction === 'input' ? '基础消耗速率' : '基础产出速率'}`,
    unitId,
    kind: 'fact',
  });
  return session.direct(metricId, quantity(port.rate, session.semantics.units.get(unitId)), SOURCE_GAME);
}

function garnishCoefficient(
  session: CalculationSession,
  port: ProcPort,
  config: DuplicantConfig,
  calorieSetting: string,
  fixedPopulation?: number,
): CalculatedQuantity {
  const stats = minionGarnishStats({
    config: config.garnish,
    model: 'standard',
    calorieMultiplier: duplicantGarnishCalorieMultiplier(calorieMult(calorieSetting), config, fixedPopulation),
  });
  const definition = stats.definition;
  if (!definition || definition.materialId !== port.materialId) {
    throw new Error(`Duplicant garnish definition no longer matches ${port.materialId}`);
  }
  const prefix = `duplicant.garnish.${definition.kind}`;
  const oneUseRateMetric = `${prefix}.one-use-rate`;
  const usesMetric = `${prefix}.uses-per-cycle`;
  const resultMetric = `${prefix}.solver-rate`;
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({
    id: oneUseRateMetric,
    label: `每周期一次餐桌事件消耗 ${definition.massPerUseG}g ${definition.label}的质量流`,
    unitId,
    kind: 'fact',
  });
  session.registerMetric({
    id: usesMetric,
    label: '当前每周期餐桌进餐事件数',
    unitId: 'scalar',
    kind: stats.config.frequencyMode === 'manual' ? 'setting' : 'derived',
  });
  session.registerMetric({
    id: resultMetric,
    label: `${definition.label}长期消耗速率`,
    unitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: multiply(input(oneUseRateMetric), input(usesMetric)),
    outputUnitId: unitId,
    displayRounding: nearest(9, '计算展示保留 9 位小数'),
    ruleSourceId: SOURCE_GARNISH_RULE,
  });
  return session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, {
    values: {
      [oneUseRateMetric]: fact(
        oneUseRateMetric,
        quantity(definition.massPerUseG / 600, session.semantics.units.get(unitId)),
        SOURCE_GAME,
      ),
      [usesMetric]: fact(
        usesMetric,
        quantity(stats.usesPerCycle, session.semantics.units.get('scalar')),
        stats.config.frequencyMode === 'manual' ? SOURCE_SETTING : SOURCE_GARNISH_RULE,
      ),
    },
  }));
}

function baseCaloriesPerCycle(process: Process): number {
  if (typeof process.foodKcalPerCycle === 'number' && Number.isFinite(process.foodKcalPerCycle)) {
    return Math.max(0, process.foodKcalPerCycle);
  }
  const foodPort = process.inputs.find((port) => foodCaloriesPerKgOf(port.materialId) != null);
  const density = foodCaloriesPerKgOf(foodPort?.materialId);
  return Math.max(0, (foodPort?.rate ?? 0) * 0.6 * (density ?? 0));
}

function duplicantFoodPortIndex(process: Process): number {
  const preferred = process.inputs.findIndex((port) => port.materialId === DEFAULT_DUPLICANT_FOOD_ID);
  if (preferred >= 0) return preferred;
  return process.inputs.findIndex((port) => port.materialId === 'Food');
}

function effectiveDuplicantPorts(
  process: Process,
  config: DuplicantCalculationProviderConfig,
  selectedFoodId: string = config.foodIds[0] ?? DEFAULT_DUPLICANT_FOOD_ID,
): { inputs: ProcPort[]; outputs: ProcPort[] } {
  const base = duplicantPorts(process, config.duplicant as DuplicantConfig, config.calorieSetting, config.fixedPopulation);
  const demandKcal = duplicantCaloriesPerCycle(baseCaloriesPerCycle(process), calorieMult(config.calorieSetting), config.duplicant, config.fixedPopulation);
  const foodPortIndex = duplicantFoodPortIndex(process);
  return {
    inputs: base.inputs.map((port, index) => {
      if (index !== foodPortIndex) return port;
      const density = foodCaloriesPerKgOf(selectedFoodId);
      if (density == null) throw new Error(`Duplicant Provider cannot resolve food density: ${selectedFoodId}`);
      return { materialId: selectedFoodId, rate: foodRateGs(demandKcal, density) };
    }),
    outputs: base.outputs,
  };
}

function foodCoefficient(
  session: CalculationSession,
  process: Process,
  config: DuplicantCalculationProviderConfig,
  materialId: string,
  branchKey = materialId,
): CalculatedQuantity {
  const suffix = branchKey.replace(/[^a-zA-Z0-9_.-]+/g, '-');
  const prefix = `duplicant.food.${suffix}`;
  const baseMetric = `${prefix}.base-calories`;
  const multiplierMetric = `${prefix}.difficulty-multiplier`;
  const extraMetric = `${prefix}.trait-calories`;
  const personMetric = `${prefix}.person-per-process`;
  const resultMetric = `${prefix}.solver-rate`;
  const values: Record<string, CalculationBinding> = {};
  const bind = (
    metricId: string,
    label: string,
    unitId: string,
    value: number,
    sourceId: typeof SOURCE_GAME | typeof SOURCE_SETTING | typeof SOURCE_FOOD_RULE,
  ): void => {
    session.registerMetric({
      id: metricId,
      label,
      unitId,
      kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact',
    });
    values[metricId] = fact(metricId, quantity(value, session.semantics.units.get(unitId)), sourceId);
  };
  bind(
    baseMetric,
    '每人每周期基础卡路里需求',
    'kcal/cycle/person',
    baseCaloriesPerCycle(process),
    SOURCE_GAME,
  );
  bind(
    multiplierMetric,
    '当前饥饿难度倍率',
    'scalar',
    calorieMult(config.calorieSetting),
    SOURCE_SETTING,
  );
  bind(personMetric, '单位过程对应的复制人数', 'person/process', 1, SOURCE_FOOD_RULE);
  const traits = duplicantTraitStats(config.duplicant, config.fixedPopulation);
  const extraPerHolder = `${prefix}.trait-extra-per-holder`;
  const traitCount = `${prefix}.trait-count`;
  const population = `${prefix}.trait-population`;
  bind(extraPerHolder, '无底洞之胃每名拥有者的额外热量需求', 'kcal/cycle/person', BOTTOMLESS_STOMACH_KCAL_PER_CYCLE, SOURCE_GAME);
  bind(traitCount, '当前饥饿设置下无底洞之胃有效人数', 'scalar',
    traits.active && calorieMult(config.calorieSetting) > 0 ? traits.counts.CalorieBurner ?? 0 : 0, SOURCE_SETTING);
  bind(population, '手动固定的复制人总人数', 'scalar', config.fixedPopulation ?? 1, SOURCE_SETTING);
  session.registerMetric({ id: extraMetric, label: '按特质人数分摊的额外热量需求', unitId: 'kcal/cycle/person', kind: 'derived' });
  session.formulas.register({ id: `formula.${extraMetric}`, metricId: extraMetric,
    expression: multiply(input(extraPerHolder), divide(input(traitCount), input(population))),
    outputUnitId: 'kcal/cycle/person', ruleSourceId: SOURCE_TRAIT_RULE });
  values[extraMetric] = derived(session.engine.evaluateFormula(`formula.${extraMetric}`, { values }));

  const density = foodCaloriesPerKgOf(materialId);
  if (density == null) throw new Error(`Duplicant Provider cannot resolve food density: ${materialId}`);
  const densityMetric = `${prefix}.energy-density`;
  bind(densityMetric, `${nameOf(materialId)}热量密度`, 'kcal/kg', density, SOURCE_GAME);
  const expression = multiply(
    divide(add(multiply(input(baseMetric), input(multiplierMetric)), input(extraMetric)), input(densityMetric)),
    input(personMetric),
  );

  const solverUnitId = solverFlowUnitId(materialId);
  session.registerMetric({
    id: resultMetric,
    label: `${nameOf(materialId)}进食速率`,
    unitId: solverUnitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: asUnit(expression, solverUnitId),
    outputUnitId: solverUnitId,
    displayRounding: nearest(9, '计算展示保留 9 位小数'),
    ruleSourceId: SOURCE_FOOD_RULE,
  });
  return session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, { values }));
}

function flatulenceCoefficient(session: CalculationSession, config: DuplicantCalculationProviderConfig): CalculatedQuantity {
  const stats = duplicantTraitStats(config.duplicant, config.fixedPopulation);
  const prefix = 'duplicant.flatulence';
  const unitId = solverFlowUnitId('Methane');
  const values: Record<string, CalculationBinding> = {};
  for (const [suffix, label, value, unit] of [
    ['mean-rate', '胃肠胀气每人天然气长期平均产量', FLATULENCE_MEAN_GS, unitId],
    ['count', '胃肠胀气有效人数', stats.active ? stats.counts.Flatulence ?? 0 : 0, 'scalar'],
    ['population', '手动固定的复制人总人数', config.fixedPopulation ?? 1, 'scalar'],
  ] as const) {
    const id = `${prefix}.${suffix}`;
    session.registerMetric({ id, label, unitId: unit, kind: suffix === 'mean-rate' ? 'fact' : 'setting' });
    values[id] = fact(id, quantity(value, session.semantics.units.get(unit)), suffix === 'mean-rate' ? SOURCE_TRAIT_RULE : SOURCE_SETTING);
  }
  const id = `${prefix}.solver-rate`;
  session.registerMetric({ id, label: '按总人数分摊的天然气长期平均产量', unitId, kind: 'result' });
  session.formulas.register({ id: `formula.${id}`, metricId: id,
    expression: multiply(input(`${prefix}.mean-rate`), divide(input(`${prefix}.count`), input(`${prefix}.population`))),
    outputUnitId: unitId, ruleSourceId: SOURCE_TRAIT_RULE });
  return session.fromTrace(session.engine.evaluateFormula(`formula.${id}`, { values }));
}

function wasteCoefficient(
  session: CalculationSession,
  unitLabel: string,
  config: DuplicantConfig,
): CalculatedQuantity {
  const materialId = SPACE_RACER_TURBO.vomitMaterial.standard;
  const playerUnit = registerPlayerFlowUnit(session, materialId, unitLabel);
  const solverUnitId = solverFlowUnitId(materialId);
  const prefix = `duplicant.waste.output.${materialId}`;
  const resultMetric = `${prefix}.solver-rate`;
  const values: Record<string, CalculationBinding> = {};
  const bind = (id: string, label: string, value: number) => {
    session.registerMetric({ id, label, unitId: playerUnit.id, kind: 'fact' });
    values[id] = fact(id, quantity(value, playerUnit), SOURCE_GAME);
    return id;
  };

  const amount = bind(
    `${prefix}.per-cycle`,
    '每人每周期直接排出的污染水',
    config.wasteMode === 'pee' ? PEE_KG_PER_CYCLE : 0,
  );
  const services = minionServicesFromDuplicant(config);
  const visits = spaceRacerTurboCompletedUses(services, 'standard');
  let expression = input(amount);
  if (visits > 0) {
    const mass = bind(`${prefix}.vomit-per-visit`, '每次完成涡轮骑行的呕吐量', SPACE_RACER_TURBO.vomitKg);
    const visitsId = `${prefix}.turbo-visits`;
    session.registerMetric({ id: visitsId, label: '每人每周期完成的涡轮骑行次数', unitId: 'scalar', kind: 'setting' });
    values[visitsId] = fact(visitsId, quantity(visits, session.semantics.units.get('scalar')), SOURCE_SETTING);
    expression = add(expression, multiply(input(mass), input(visitsId)));
  }
  session.registerMetric({
    id: resultMetric,
    label: `${nameOf(materialId)}直接排污长期产出速率`,
    unitId: solverUnitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: asUnit(expression, solverUnitId),
    outputUnitId: solverUnitId,
    ruleSourceId: visits > 0 ? SOURCE_TURBO_RULE : SOURCE_WASTE_RULE,
  });
  return session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, { values }));
}

function dreamJournalCoefficient(
  session: CalculationSession,
  port: ProcPort,
  config: DuplicantConfig,
): CalculatedQuantity {
  const dreaming = normalizePajamaDreamingConfig(config.pajamaDreaming);
  const prefix = 'duplicant.pajama-dreaming';
  const blocksMetric = `${prefix}.sleep-blocks-per-cycle`;
  const blocksPerJournalMetric = `${prefix}.blocks-per-journal`;
  const oneJournalRateMetric = `${prefix}.one-journal-per-cycle-rate`;
  const resultMetric = `${prefix}.solver-rate`;
  const solverUnitId = solverFlowUnitId(port.materialId);
  const values: Record<string, CalculationBinding> = {};

  session.registerMetric({
    id: blocksMetric,
    label: '每周期睡眠日程格数',
    unitId: 'scalar',
    kind: 'setting',
  });
  values[blocksMetric] = fact(
    blocksMetric,
    quantity(dreaming.sleepBlocksPerCycle, session.semantics.units.get('scalar')),
    SOURCE_SETTING,
  );
  session.registerMetric({
    id: blocksPerJournalMetric,
    label: '每份梦境日志所需睡眠格数',
    unitId: 'scalar',
    kind: 'fact',
  });
  values[blocksPerJournalMetric] = fact(
    blocksPerJournalMetric,
    quantity(DREAM_BLOCKS_PER_JOURNAL, session.semantics.units.get('scalar')),
    SOURCE_GAME,
  );
  session.registerMetric({
    id: oneJournalRateMetric,
    label: '每周期一份梦境日志的物理流量',
    unitId: solverUnitId,
    kind: 'fact',
  });
  values[oneJournalRateMetric] = fact(
    oneJournalRateMetric,
    quantity(physicalKgForCatalogAmount(DREAM_JOURNAL_ID, 1) * (1000 / 600), session.semantics.units.get(solverUnitId)),
    SOURCE_GAME,
  );
  session.registerMetric({
    id: resultMetric,
    label: '梦境日志长期产出速率',
    unitId: solverUnitId,
    kind: 'result',
  });
  session.formulas.register({
    id: `formula.${resultMetric}`,
    metricId: resultMetric,
    expression: asUnit(
      multiply(
        input(oneJournalRateMetric),
        divide(input(blocksMetric), input(blocksPerJournalMetric)),
      ),
      solverUnitId,
    ),
    outputUnitId: solverUnitId,
    ruleSourceId: SOURCE_DREAM_RULE,
  });
  return session.fromTrace(session.engine.evaluateFormula(`formula.${resultMetric}`, { values }));
}

function assertPortParity(
  process: Process,
  port: ProcPort,
  calculated: CalculatedQuantity,
  session: CalculationSession,
): void {
  const expected = quantity(port.rate, session.semantics.units.get(solverFlowUnitId(port.materialId)));
  if (calculated.exact.kind !== 'quantity' || !quantitiesNear(calculated.exact, expected)) {
    throw new Error(`Duplicant Provider no longer matches ${process.id}/${port.materialId}`);
  }
}

function evaluateDuplicantProvider(
  context: ProcessCalculationContext<DuplicantCalculationProviderConfig>,
): ProcessCalculationBundle {
  const process = processById.get(context.config.processId);
  if (!process || process.calculation.providerId !== DUPLICANT_CALCULATION_PROVIDER_ID) {
    throw new Error(`Duplicant process disappeared from the catalog: ${context.config.processId}`);
  }
  if (context.identity.processId !== process.id || context.identity.entityId !== process.entityId) {
    throw new Error('Duplicant Provider identity does not match the selected process');
  }
  const session = new CalculationSession(DUPLICANT_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: DUPLICANT_CALCULATION_PROVIDER_ID,
    providerVersion: DUPLICANT_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: DUPLICANT_CALCULATION_PROVIDER_ID,
      providerVersion: DUPLICANT_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  const facilityDemands = duplicantFacilityDemands(context.config.duplicant as DuplicantConfig);
  const breathing = breathingCoefficients(session, context.config.duplicant, context.config.fixedPopulation);
  type Row = Readonly<{ port: ProcPort; index: number; direction: 'input' | 'output' }>;
  const explainRow = ({ port, index, direction }: Row, keySuffix: string): ExplainedPort => {
    const medicineId = direction === 'input' && minionMedicineById.has(port.materialId as MinionMedicineId)
      ? port.materialId as MinionMedicineId
      : undefined;
    const facilityDemand = direction === 'output'
      ? facilityDemands.find((demand) => demand.materialId === port.materialId)
      : undefined;
    const isBitePort = direction === 'input' && port.materialId === MOSQUITO_BITE_ID;
    const isAtmoSuitRepairPort = direction === 'input' && port.materialId === ATMO_SUIT_REPAIR_ID;
    const isDreamJournalPort = direction === 'output' && port.materialId === DREAM_JOURNAL_ID;
    const isGarnishPort = direction === 'input' && MINION_GARNISH_BY_MATERIAL_ID.has(
      port.materialId as 'TableSalt' | 'Caviar',
    );
    const isFlatulencePort = direction === 'output' && port.materialId === 'Methane';
    const isWastePort = direction === 'output' && port.materialId === SPACE_RACER_TURBO.vomitMaterial.standard;
    const isFoodDemand = direction === 'input'
      && (port.materialId === 'Food' || context.config.foodIds.includes(port.materialId));
    const solverCoefficient = direction === 'input' && (port.materialId === 'Oxygen' || port.materialId === 'ContaminatedOxygen')
      ? breathing.air
      : direction === 'output' && port.materialId === 'CarbonDioxide'
      ? breathing.co2
      : isFlatulencePort
      ? flatulenceCoefficient(session, context.config)
      : medicineId
      ? medicineCoefficient(session, port, medicineId, context.config.duplicant as DuplicantConfig)
      : isAtmoSuitRepairPort
        ? atmoSuitRepairCoefficient(session, port, context.config.duplicant as DuplicantConfig)
      : isGarnishPort
        ? garnishCoefficient(
            session,
            port,
            context.config.duplicant as DuplicantConfig,
            context.config.calorieSetting,
            context.config.fixedPopulation,
          )
      : facilityDemand
        ? facilityUseCoefficient(session, port, facilityDemand)
        : isBitePort
          ? mosquitoBiteCoefficient(session, port)
          : isDreamJournalPort
            ? dreamJournalCoefficient(session, port, context.config.duplicant as DuplicantConfig)
          : isWastePort
            ? wasteCoefficient(session, context.identity.unitLabel, context.config.duplicant)
            : isFoodDemand
              ? foodCoefficient(session, process, context.config, port.materialId, keySuffix)
              : fixedCoefficient(session, port, index, direction);
    assertPortParity(process, port, solverCoefficient, session);
    builder.metric(solverCoefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `duplicant.port.${keySuffix}.${direction}.${index}.player`,
      label: `${nameOf(port.materialId)}${direction === 'input' ? '每周期消耗量' : '每周期产出量'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);
    const explained = createExplainedPort({
      portKey: `${process.id}/${keySuffix}/${direction}/${port.materialId}/material/${index}`,
      direction,
      materialId: port.materialId,
      ...(port.itemMaterial ? { itemMaterial: port.itemMaterial } : {}),
      role: 'material',
      playerValue,
      solverCoefficient,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel),
      },
      session,
    });
    return explained;
  };

  const selectedFoods = context.config.foodIds;
  const effectiveBranches = selectedFoods.map((foodId) => effectiveDuplicantPorts(process, context.config, foodId));
  // 无食物时仍需保留氧气、排泄与服务等公共端口；这里仅借默认食物分支取得稳定端口索引，
  // 后续不会把该食物加入配方或可见端口。
  const first = effectiveBranches[0] ?? effectiveDuplicantPorts(process, context.config, DEFAULT_DUPLICANT_FOOD_ID);
  const baseFoodIndex = duplicantFoodPortIndex(process);
  if (!first || baseFoodIndex < 0) throw new Error(`Duplicant Provider cannot find the food port: ${process.id}`);
  const commonRows: Row[] = [
    ...first.inputs.flatMap((port, index) => index === baseFoodIndex ? [] : [{ port, index, direction: 'input' as const }]),
    ...first.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  const commonPorts = commonRows.map((row) => explainRow(row, 'common'));
  const foodRecipeSpecs = effectiveBranches.map((branch, index) => {
    const foodId = selectedFoods[index];
    const foodPort = branch.inputs[baseFoodIndex];
    if (!foodPort) throw new Error(`Duplicant Provider lost the food port: ${process.id}/${foodId ?? 'Food'}`);
    const recipeKey = `duplicant/food/${foodId}`;
    const food = explainRow(
      { port: foodPort, index: baseFoodIndex, direction: 'input' },
      `food-${foodId}`,
    );
    const ports = Object.freeze([...commonPorts, food]);
    const priority = selectedFoods.length > 1 ? 9 - index : undefined;
    builder.recipe(
      recipeKey,
      `${process.name} · 食用${nameOf(foodId)}`,
      ports,
      { priority },
    );
    return Object.freeze({ recipeKey, ports, food });
  });
  const recipeSpecs: readonly {
    recipeKey: string;
    ports: readonly ExplainedPort[];
    food?: ExplainedPort;
  }[] = foodRecipeSpecs.length > 0
    ? foodRecipeSpecs
    : [Object.freeze({
        recipeKey: 'duplicant/no-food',
        ports: Object.freeze([...commonPorts]),
      })];
  if (foodRecipeSpecs.length === 0) {
    builder.recipe(
      recipeSpecs[0]!.recipeKey,
      `${process.name} · 未设置食物`,
      recipeSpecs[0]!.ports,
    );
  }

  const visible = (
    exemplar: ExplainedPort,
    contributors: readonly { recipeKey: string; solverCoefficient: CalculatedQuantity }[],
  ): ExplainedPort => createExplainedPort({
    // 保留历史稳定键的末尾索引，让旧画布与公式引用可继续按端口位置匹配。
    portKey: `${process.id}/${exemplar.direction}/${exemplar.materialId}/material/${exemplar.portKey.split('/').at(-1) ?? '0'}`,
    direction: exemplar.direction,
    materialId: exemplar.materialId,
    ...(exemplar.itemMaterial ? { itemMaterial: exemplar.itemMaterial } : {}),
    role: exemplar.role,
    playerValue: exemplar.playerValue,
    solverCoefficient: exemplar.solverCoefficient,
    display: exemplar.display,
    contributors,
    session,
  });
  for (const port of commonPorts) {
    builder.visiblePort(visible(port, recipeSpecs.map((recipe) => Object.freeze({
      recipeKey: recipe.recipeKey,
      solverCoefficient: port.solverCoefficient,
    }))));
  }
  for (const recipe of recipeSpecs) {
    if (!recipe.food) continue;
    builder.visiblePort(visible(recipe.food, [Object.freeze({
      recipeKey: recipe.recipeKey,
      solverCoefficient: recipe.food.solverCoefficient,
    })]));
  }
  return builder.build();
}

function duplicantConfigWithFacility(
  base: Readonly<DuplicantConfig>,
  def: (typeof DUPLICANT_FACILITIES)[number],
): DuplicantConfig {
  const services = {
    ...minionServicesFromDuplicant(base as DuplicantConfig),
    facilityUses: {
      ...minionServicesFromDuplicant(base as DuplicantConfig).facilityUses,
    },
  };
  const next: DuplicantConfig = {
    ...base,
    wasteMode: 'none',
    services,
  };
  if (def.kind === 'waste') {
    next.wasteMode = def.mode as DuplicantConfig['wasteMode'];
  } else if (def.kind === 'shower') {
    next.showerMode = def.mode as DuplicantConfig['showerMode'];
  } else if (def.kind === 'wash') {
    services.washMode = def.mode as typeof services.washMode;
  } else if (def.kind === 'waterCooler') {
    services.waterCoolerMode = def.mode as typeof services.waterCoolerMode;
  } else if (def.kind === 'drink') {
    services.drinkMode = def.mode as typeof services.drinkMode;
  } else if (def.kind === 'sauna') {
    services.saunaMode = def.mode as typeof services.saunaMode;
  } else if (def.kind === 'hotTub') {
    services.hotTubMode = def.mode as typeof services.hotTubMode;
  } else {
    services.u60Recreation = { ...services.u60Recreation, [def.kind]: true };
  }
  return next;
}

function duplicantConfigWithBites(base: Readonly<DuplicantConfig>): DuplicantConfig {
  const services = minionServicesFromDuplicant(base as DuplicantConfig);
  return {
    ...base,
    wasteMode: 'none',
    services: {
      ...services,
      receiveBites: true,
      facilityUses: { ...services.facilityUses },
      medicines: { ...services.medicines },
    },
  };
}

function scenario(
  scenarioId: string,
  label: string,
  processId: string,
  duplicant: Readonly<DuplicantConfig>,
  foodId: string | undefined,
  calorieSetting: string,
  fixedPopulation?: number,
): ProviderScenario<DuplicantCalculationProviderConfig> {
  const effectiveFoodId = foodId ?? DEFAULT_DUPLICANT_FOOD_ID;
  return Object.freeze({
    scenarioId,
    label,
    config: Object.freeze({
      processId,
      duplicant: normalizeDuplicantConfig(duplicant),
      foodIds: Object.freeze([effectiveFoodId]),
      foodId: effectiveFoodId,
      calorieSetting,
      fixedPopulation,
    }),
  });
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<DuplicantCalculationProviderConfig>[] {
  const process = processById.get(identity.processId);
  if (!process || process.calculation.providerId !== DUPLICANT_CALCULATION_PROVIDER_ID) return Object.freeze([]);
  let current = normalizeDuplicantProviderConfig({ processId: process.id });
  if (baseConfig != null) {
    try {
      current = normalizeDuplicantProviderConfig(baseConfig);
    } catch {
      current = normalizeDuplicantProviderConfig({ processId: process.id });
    }
  }
  const candidates = [
    ...DUPLICANT_TRAITS.flatMap(({ id }) => [false, true].map((pollutedOxygen) => scenario(
      `trait/${id}/${pollutedOxygen ? 'polluted' : 'oxygen'}`,
      `${id} · ${pollutedOxygen ? '污染氧' : '氧气'}`,
      process.id,
      { ...DEFAULT_DUPLICANT_CONFIG, pollutedOxygen, traitCounts: { [id]: 3 } },
      undefined, 'default', 10,
    ))),
    scenario(
      'current',
      '当前复制人设置',
      process.id,
      current.duplicant,
      current.foodId,
      current.calorieSetting,
    ),
    ...[false, true].map((pollutedOxygen) => scenario(
      `breathing/${pollutedOxygen ? 'polluted-oxygen' : 'oxygen'}`,
      pollutedOxygen ? '持续呼吸污染氧 · 肺部不适' : '呼吸氧气',
      process.id,
      { ...current.duplicant, pollutedOxygen },
      current.foodId,
      current.calorieSetting,
    )),
    ...CALORIE_SETTINGS.map((setting) => scenario(
      `calorie/${setting.id}`,
      `冰霜汉堡 · ${setting.label}`,
      process.id,
      { ...current.duplicant, wasteMode: 'none' },
      undefined,
      setting.id,
    )),
    ...MINION_GARNISH_DEFINITIONS.map((definition) => scenario(
      `garnish/${definition.kind}`,
      `餐桌佐料 · ${definition.label}`,
      process.id,
      {
        ...current.duplicant,
        wasteMode: 'none',
        garnish: { kind: definition.kind, frequencyMode: 'calculated' },
      },
      undefined,
      'default',
    )),
    ...(foods as { id: string; name?: string }[]).map((food) => scenario(
      `food/${food.id}`,
      `${food.name ?? nameOf(food.id)} · 默认饥饿`,
      process.id,
      { ...current.duplicant, wasteMode: 'none' },
      food.id,
      'default',
    )),
    ...CALORIE_SETTINGS.map((setting) => scenario(
      `food/Quiche/calorie/${setting.id}`,
      `蘑菇乳蛋饼 · ${setting.label}`,
      process.id,
      { ...current.duplicant, wasteMode: 'none' },
      'Quiche',
      setting.id,
    )),
    ...([
      ['pee', '直接记录每人每周期排泄物'],
      ['flush', '输出抽水马桶使用事件'],
      ['wall', '输出墙排马桶使用事件'],
      ['outhouse', '输出户外厕所使用事件'],
    ] as const).map(([wasteMode, label]) => scenario(
      `waste/${wasteMode}`,
      label,
      process.id,
      { ...current.duplicant, wasteMode },
      'Quiche',
      'bottomless',
    )),
    ...MINION_MEDICINES.map((medicine) => scenario(
      `medicine/${medicine.id}`,
      `${medicine.label} · ${medicine.policy === 'event' ? '手动 0.2 次/周期' : '按效果持续时间'}`,
      process.id,
      {
        ...current.duplicant,
        wasteMode: 'none',
        services: {
          ...minionServicesFromDuplicant(current.duplicant as DuplicantConfig),
          medicines: {
            [medicine.id]: {
              enabled: true,
              mode: medicine.policy === 'event' ? 'manual' : 'calculated',
              usesPerCycle: medicine.policy === 'event' ? 0.2 : undefined,
            },
          },
        },
      },
      undefined,
      'default',
    )),
    ...[...DUPLICANT_FACILITIES, SPACE_RACER_TURBO_FACILITY].flatMap((facility) => {
      const useMaterialId = facilityUseMaterialId(facility.processId, facility.kind === 'spaceRacerTurbo');
      if (!useMaterialId) return [];
      return [scenario(
        `facility/${useMaterialId}`,
        `使用${facility.label}`,
        process.id,
        duplicantConfigWithFacility(current.duplicant, facility),
        undefined,
        'default',
      )];
    }),
    scenario(
      'mosquito-bite',
      '被蚋虱叮咬',
      process.id,
      duplicantConfigWithBites(current.duplicant),
      undefined,
      'default',
    ),
    scenario(
      'atmo-suit/default-half-cycle',
      '默认耐久 · 平均穿戴半周期',
      process.id,
      {
        ...current.duplicant,
        atmoSuitWearPercent: 50,
        atmoSuitDurabilitySetting: 'default',
        atmoSuitSustainabilityTraining: false,
      },
      undefined,
      'default',
    ),
    scenario(
      'pajama-dreaming/default-21-blocks',
      '睡衣做梦 · 每周期 21 个睡眠格',
      process.id,
      {
        ...current.duplicant,
        pajamaDreaming: { enabled: true, sleepBlocksPerCycle: 21 },
      },
      undefined,
      'default',
    ),
  ];
  const seen = new Set<string>();
  return Object.freeze(candidates.map((item) => Object.freeze({ ...item, config: Object.freeze({
    ...item.config, fixedPopulation: item.config.fixedPopulation ?? current.fixedPopulation,
  }) })).filter((item) => {
    const key = JSON.stringify({
      fixedPopulation: item.config.fixedPopulation,
      traitCounts: item.config.duplicant.traitCounts,
      pollutedOxygen: item.config.duplicant.pollutedOxygen === true,
      wasteMode: item.config.duplicant.wasteMode ?? 'none',
      foodIds: item.config.foodIds,
      calorieSetting: item.config.calorieSetting,
      medicines: item.config.duplicant.services?.medicines ?? {},
      showerMode: item.config.duplicant.showerMode ?? 'none',
      facilityModes: {
        wash: item.config.duplicant.services?.washMode ?? 'none',
        waterCooler: item.config.duplicant.services?.waterCoolerMode ?? 'none',
        drink: item.config.duplicant.services?.drinkMode ?? 'none',
        sauna: item.config.duplicant.services?.saunaMode ?? 'none',
        hotTub: item.config.duplicant.services?.hotTubMode ?? 'none',
      },
      u60Recreation: item.config.duplicant.services?.u60Recreation ?? {},
      facilityUses: item.config.duplicant.services?.facilityUses ?? {},
      receiveBites: item.config.duplicant.services?.receiveBites === true,
      atmoSuitWearPercent: item.config.duplicant.atmoSuitWearPercent ?? 0,
      atmoSuitDurabilitySetting: item.config.duplicant.atmoSuitDurabilitySetting ?? 'default',
      atmoSuitSustainabilityTraining: item.config.duplicant.atmoSuitSustainabilityTraining === true,
      garnish: item.config.duplicant.garnish ?? {},
      pajamaDreaming: item.config.duplicant.pajamaDreaming ?? {},
    });
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
}

export const duplicantCalculationProvider: CalculationProvider<DuplicantCalculationProviderConfig> = Object.freeze({
  id: DUPLICANT_CALCULATION_PROVIDER_ID,
  version: DUPLICANT_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '标准复制人物质账本',
    owner: 'calculation-provider/duplicant',
    maturity: 'native' as const,
    evidencePolicy: Object.freeze({ mode: 'native-only' as const }),
  }),
  normalize: normalizeDuplicantProviderConfig,
  evaluate: evaluateDuplicantProvider,
  capabilities(identity: ProcessIdentity) {
    const process = processById.get(identity.processId);
    if (!process || process.calculation.providerId !== DUPLICANT_CALCULATION_PROVIDER_ID) {
      return Object.freeze([]);
    }
    const capabilities = MINION_MEDICINES.map((medicine): ProviderCapability<DuplicantCalculationProviderConfig> => {
      const config = scenario(
        `capability-medicine/${medicine.id}`,
        `服用${medicine.label}`,
        process.id,
        {
          ...DEFAULT_DUPLICANT_CONFIG,
          wasteMode: 'none',
          services: {
            ...minionServicesFromDuplicant(DEFAULT_DUPLICANT_CONFIG),
            medicines: {
              [medicine.id]: {
                enabled: true,
                mode: medicine.policy === 'event' ? 'manual' : 'calculated',
                usesPerCycle: medicine.policy === 'event' ? 0.2 : undefined,
              },
            },
          },
        },
        undefined,
        'default',
      ).config;
      return Object.freeze({
        capabilityId: `medicine:${medicine.id}`,
        label: `服用${medicine.label}`,
        visibility: 'advanced',
        config,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: medicine.id }),
        ]),
      });
    });
    capabilities.push(Object.freeze({
      capabilityId: 'breathing:polluted-oxygen',
      label: '呼吸污染氧',
      visibility: 'recommended',
      config: scenario(
        'capability-polluted-oxygen',
        '持续呼吸污染氧 · 肺部不适',
        process.id,
        { ...DEFAULT_DUPLICANT_CONFIG, pollutedOxygen: true },
        undefined,
        'default',
      ).config,
      expose: Object.freeze([
        Object.freeze({ direction: 'input' as const, materialId: 'ContaminatedOxygen' }),
      ]),
    }));
    capabilities.push(Object.freeze({
      capabilityId: 'trait:Flatulence',
      label: '胃肠胀气（1 人）',
      visibility: 'advanced',
      config: scenario(
        'capability-flatulent-duplicant',
        '一名胃肠胀气复制人生产天然气',
        process.id,
        { ...DEFAULT_DUPLICANT_CONFIG, traitCounts: { Flatulence: 1 } },
        undefined,
        'default',
        1,
      ).config,
      expose: Object.freeze([
        Object.freeze({ direction: 'output' as const, materialId: 'Methane' }),
      ]),
    }));
    capabilities.push(Object.freeze({
      capabilityId: 'pajama-dreaming:DreamJournal',
      label: '穿睡衣做梦',
      visibility: 'recommended',
      config: scenario(
        'capability-pajama-dreaming',
        '穿睡衣做梦生产梦境日志',
        process.id,
        {
          ...DEFAULT_DUPLICANT_CONFIG,
          pajamaDreaming: { enabled: true, sleepBlocksPerCycle: 21 },
        },
        undefined,
        'default',
      ).config,
      expose: Object.freeze([
        Object.freeze({ direction: 'output' as const, materialId: DREAM_JOURNAL_ID }),
      ]),
    }));
    for (const food of foods as { id: string; name?: string; calories?: number }[]) {
      if (!(typeof food.calories === 'number' && food.calories > 0)) continue;
      capabilities.push(Object.freeze({
        capabilityId: `food:${food.id}`,
        label: '复制人食物',
        visibility: 'recommended',
        config: scenario(
          `capability-food/${food.id}`,
          `${food.name ?? nameOf(food.id)} · 复制人食物`,
          process.id,
          DEFAULT_DUPLICANT_CONFIG,
          food.id,
          'default',
        ).config,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: food.id }),
        ]),
      }));
    }
    for (const definition of MINION_GARNISH_DEFINITIONS) {
      capabilities.push(Object.freeze({
        capabilityId: `garnish:${definition.kind}`,
        label: `餐桌使用${definition.label}`,
        visibility: 'recommended',
        config: scenario(
          `capability-garnish/${definition.kind}`,
          `餐桌使用${definition.label}`,
          process.id,
          {
            ...DEFAULT_DUPLICANT_CONFIG,
            garnish: { kind: definition.kind, frequencyMode: 'calculated' },
          },
          undefined,
          'default',
        ).config,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: definition.materialId }),
        ]),
      }));
    }
    for (const facility of [...DUPLICANT_FACILITIES, SPACE_RACER_TURBO_FACILITY]) {
      const turbo = facility.kind === 'spaceRacerTurbo';
      const useMaterialId = facilityUseMaterialId(facility.processId, turbo);
      if (!useMaterialId) continue;
      capabilities.push(Object.freeze({
        capabilityId: `facility:${facility.processId}${turbo ? ':turbo' : ''}`,
        label: `使用${facility.label}`,
        visibility: 'recommended',
        config: scenario(
          `capability-facility/${useMaterialId}`,
          `使用${facility.label}`,
          process.id,
          duplicantConfigWithFacility(DEFAULT_DUPLICANT_CONFIG, facility),
          undefined,
          'default',
        ).config,
        expose: Object.freeze([useMaterialId, ...(turbo ? [SPACE_RACER_TURBO.vomitMaterial.standard] : [])]
          .map((materialId) => Object.freeze({ direction: 'output' as const, materialId }))),
      }));
    }
    capabilities.push(Object.freeze({
      capabilityId: 'mosquito-bite',
      label: '被蚋虱叮咬',
      visibility: 'recommended',
      config: scenario(
        'capability-mosquito-bite',
        '被蚋虱叮咬',
        process.id,
        duplicantConfigWithBites(DEFAULT_DUPLICANT_CONFIG),
        undefined,
        'default',
      ).config,
      expose: Object.freeze([
        Object.freeze({ direction: 'input' as const, materialId: MOSQUITO_BITE_ID }),
      ]),
    }));
    capabilities.push(Object.freeze({
      capabilityId: 'atmo-suit-repair',
      label: '气压服修复需求',
      visibility: 'recommended',
      config: scenario(
        'capability-atmo-suit-repair',
        '气压服修复需求',
        process.id,
        {
          ...DEFAULT_DUPLICANT_CONFIG,
          atmoSuitWearPercent: 100,
          atmoSuitDurabilitySetting: 'default',
          atmoSuitSustainabilityTraining: false,
        },
        undefined,
        'default',
      ).config,
      expose: Object.freeze([
        Object.freeze({ direction: 'input' as const, materialId: ATMO_SUIT_REPAIR_ID }),
      ]),
    }));
    return Object.freeze(capabilities);
  },
  scenarios: providerScenarios,
});

/**
 * The single projection used by the canvas and the linear solver. It evaluates
 * the same replayable Bundle that backs edge evidence instead of reimplementing
 * food/calorie arithmetic in either consumer.
 */
export type DuplicantProviderMaterialProjection = Readonly<{
  bundle: ProcessCalculationBundle;
  inputs: readonly ProcPort[];
  outputs: readonly ProcPort[];
}>;

export function calculateDuplicantBundleForNode(
  process: Process,
  nodeData: Partial<ProcessNodeData>,
  gameDataVersion = 'builtin',
): ProcessCalculationBundle {
  const config = normalizeDuplicantProviderConfig({ processId: process.id, nodeData });
  return evaluateDuplicantProvider({
    identity: Object.freeze({
      processId: process.id,
      kind: process.kind,
      entityId: process.entityId,
      entityName: process.entityName,
      unitLabel: process.unitLabel,
    }),
    config,
    gameDataVersion,
    activeRecipeIds: nodeData.recipeIds ?? [process.id],
  });
}

export function projectDuplicantProviderMaterialPorts(
  process: Process,
  nodeData: Partial<ProcessNodeData>,
  gameDataVersion = 'builtin',
): DuplicantProviderMaterialProjection {
  const bundle = calculateDuplicantBundleForNode(process, nodeData, gameDataVersion);
  const project = (direction: 'input' | 'output'): readonly ProcPort[] => Object.freeze(
    bundle.visiblePorts
      .filter((port) => port.direction === direction)
      .map((port) => {
        if (port.solverCoefficient.exact.kind !== 'quantity') {
          throw new Error(`Duplicant Provider produced an unknown coefficient for ${port.materialId}`);
        }
        return Object.freeze({
          materialId: port.materialId,
          rate: port.solverCoefficient.exact.value,
          ...(port.itemMaterial ? { itemMaterial: port.itemMaterial } : {}),
        });
      }),
  );
  return Object.freeze({ bundle, inputs: project('input'), outputs: project('output') });
}

export function calculateDuplicantBundleForCheck(
  process: Process,
  duplicant: Readonly<DuplicantConfig>,
): ProcessCalculationBundle {
  return calculateDuplicantBundleForNode(process, { duplicant, recipeIds: [process.id] });
}
