import type { CritterConfig } from '../../types';
import { critterEggChancesEnabled } from '../../data/critterEggChances';
import { averageHappiness, averageHappinessEffect, happinessTimeFraction } from '../../data/critterHappinessCycle';
import { nameOf } from '../../data/database';
import {
  add,
  asUnit,
  condition,
  conditional,
  constant,
  derived,
  divide,
  fact,
  floor,
  input,
  maximum,
  minimum,
  multiply,
  nearest,
  quantity,
  round,
  subtract,
  type CalculationTrace,
  type CalculationValue,
  type ConditionBinding,
  type Expression,
} from '../../explain/core';
import { eggMassKg as eggMassFor } from '../../data/itemUnitModel';
import {
  CalculationSession,
  createExplainedPort,
  type CalculatedQuantity,
  type ExplainedPort,
} from '../runtime';

const KG_CYCLE_TO_GS = 1000 / 600;
const EPSILON = 1e-9;

export type CritterReproductionSpecialCase =
  | 'ordinary'
  | 'puft'
  | 'moo'
  | 'fertility-milking'
  | 'no-egg';

export type CritterReproductionLifecycle = Readonly<{
  adultCycles: number;
  babyGrowthCycles: number;
  babyResidenceCycles: number;
  baseIncubationCycles: number;
  incubationMultiplier: number;
  eggResidenceCycles: number;
  hasCalorieSystem: boolean;
  maxCaloriesKcal: number;
  caloriesPerCycleKcal: number;
  birthCaloriesKcal: number;
  babyCaloriesBurnedKcal: number;
  adultEntryCaloriesKcal: number;
  adultDepleteCycles: number;
  starveTimerCycles: number;
  naturalAdultLifeCycles: number;
  adultLifeCycles: number;
  lifeCycles: number;
}>;

export type CritterEggChance = Readonly<{ egg: string; weight: number }>;

export type CritterEggFlowRole =
  | 'self-net'
  | 'self-gross'
  | 'self-replacement'
  | 'morph';

export type CritterEggFlowCalculation = Readonly<{
  flowKey: string;
  eggId: string;
  direction: 'input' | 'output';
  role: CritterEggFlowRole;
  probability: number;
  eggsPerCyclePerCritter: number;
  eggMassKg: number;
  solverRateGsPerCritter: number;
}>;

export type CritterReproductionInput = Readonly<{
  critterId: string;
  config: CritterConfig;
  fertileCycles: number;
  eggId?: string;
  eggMassKg?: number;
  eggChances?: readonly CritterEggChance[];
  lifecycle: CritterReproductionLifecycle;
  specialCase?: CritterReproductionSpecialCase;
}>;

/**
 * 一次小动物繁殖计算的不可变记录。旧端口和统一 Provider 都只能从该记录投影，
 * 从而避免再分别实现“真实数值”和“说明数值”。
 */
export type CritterReproductionCalculation = Readonly<{
  input: CritterReproductionInput;
  specialCase: CritterReproductionSpecialCase;
  metabolismMultiplier: number;
  breedMultiplier: number;
  starvingBreedMultiplier: number;
  breedIntervalCycles: number;
  breedWindow1Cycles: number;
  breedWindow2Cycles: number;
  breedWindowCycles: number;
  fertilityProgress: number;
  eggsPerLife: number;
  grossEggsPerCycle: number;
  replacementEggsPerCycle: number;
  selfProbability: number;
  splitMorphs: boolean;
  netSelfEggsPerCycle: number;
  eggFlows: readonly CritterEggFlowCalculation[];
}>;

export function calculateBreedMultiplier(tame: boolean, happiness: number): number {
  if (happiness <= -10) return 0;
  if (tame && happiness > 0) return 1 + 2.25 * happiness;
  return 1;
}

/** 蚋虱叮咬是否开启完整服务；旧部分覆盖字段只由 store 迁移读取。 */
export function mosquitoBiteServiceFactor(
  critterId: string,
  config: Pick<CritterConfig, 'provideBites'>,
): number {
  return critterId === 'Mosquito' && config.provideBites === true ? 1 : 0;
}

export function calculateMetabolismMultiplier(tame: boolean, happiness: number): number {
  const base = tame ? 1 : 0.25;
  const penalty = happiness <= -1 ? (tame ? 0.8 : 0.15) : 0;
  return Math.max(0, base - penalty);
}

function normalizeChanceRows(input: CritterReproductionInput): readonly CritterEggChance[] {
  if (input.eggChances?.length) return Object.freeze(input.eggChances.map((chance) => Object.freeze({ ...chance })));
  return input.eggId ? Object.freeze([Object.freeze({ egg: input.eggId, weight: 1 })]) : Object.freeze([]);
}

function eggFlow(args: Omit<CritterEggFlowCalculation, 'flowKey' | 'solverRateGsPerCritter'>): CritterEggFlowCalculation {
  return Object.freeze({
    ...args,
    flowKey: `${args.direction}/${args.eggId}/${args.role}`,
    solverRateGsPerCritter: args.eggsPerCyclePerCritter * args.eggMassKg * KG_CYCLE_TO_GS,
  });
}

/** Pure, deterministic reproduction evaluator used by both critterPorts and the Provider. */
export function calculateCritterReproduction(input: CritterReproductionInput): CritterReproductionCalculation {
  const specialCase = input.specialCase ?? (input.eggId ? 'ordinary' : 'no-egg');
  const config = input.config;
  const lifecycle = input.lifecycle;
  const metabolismMultiplier = averageHappinessEffect(
    config,
    (happiness) => calculateMetabolismMultiplier(config.tame, happiness),
  );
  const biteService = mosquitoBiteServiceFactor(input.critterId, config);
  const breedMultiplier = averageHappinessEffect(
    config,
    (happiness) => calculateBreedMultiplier(config.tame, happiness),
  )
    * (1 + 1.25 * biteService);
  const starvingBreedMultiplier = averageHappinessEffect(
    config,
    (happiness) => calculateBreedMultiplier(config.tame, happiness - 10),
  );
  const fertileCycles = Math.max(0, input.fertileCycles);
  const segmented = !config.fed && config.tame && fertileCycles > 0;
  const breedWindow1Cycles = segmented
    ? Math.min(lifecycle.adultDepleteCycles, lifecycle.adultLifeCycles)
    : Math.min(lifecycle.adultCycles, lifecycle.adultLifeCycles);
  const breedWindow2Cycles = segmented
    ? Math.min(
      Math.max(0, lifecycle.naturalAdultLifeCycles - lifecycle.adultDepleteCycles),
      Math.max(0, lifecycle.adultLifeCycles - breedWindow1Cycles),
    )
    : 0;
  const breedWindowCycles = breedWindow1Cycles + breedWindow2Cycles;
  const fertilityProgress = fertileCycles > 0
    ? (breedWindow1Cycles * breedMultiplier + breedWindow2Cycles * starvingBreedMultiplier) / fertileCycles
    : 0;
  const eggsPerLife = Math.floor(fertilityProgress);
  const grossEggsPerCycle = eggsPerLife > 0 && lifecycle.lifeCycles > 0
    ? eggsPerLife / lifecycle.lifeCycles
    : 0;
  const replacementEggsPerCycle = lifecycle.lifeCycles > 0 ? 1 / lifecycle.lifeCycles : 0;
  const eggChances = normalizeChanceRows(input);
  const selfProbability = eggChances.find((chance) => chance.egg === input.eggId)?.weight ?? 1;
  const splitMorphs = specialCase === 'ordinary'
    && critterEggChancesEnabled(config)
    && config.tame
    && eggChances.length > 1;
  const effectiveSelfProbability = splitMorphs ? selfProbability : 1;
  const netSelfEggsPerCycle = grossEggsPerCycle * effectiveSelfProbability - replacementEggsPerCycle;
  const flows: CritterEggFlowCalculation[] = [];

  // Special reproduction models deliberately do not receive ordinary egg routes.
  // Puft, Moo and fertility-milking routes are projected by critterSpecialEvidence.ts.
  if (specialCase === 'ordinary' && input.eggId && (input.eggMassKg ?? 0) > 0) {
    const selfMass = input.eggMassKg!;
    if (config.eggSelfLoop === false) {
      const selfGross = grossEggsPerCycle * effectiveSelfProbability;
      if (selfGross > EPSILON) {
        flows.push(eggFlow({
          eggId: input.eggId,
          direction: 'output',
          role: 'self-gross',
          probability: effectiveSelfProbability,
          eggsPerCyclePerCritter: selfGross,
          eggMassKg: selfMass,
        }));
      }
      if (replacementEggsPerCycle > EPSILON) {
        flows.push(eggFlow({
          eggId: input.eggId,
          direction: 'input',
          role: 'self-replacement',
          probability: 1,
          eggsPerCyclePerCritter: replacementEggsPerCycle,
          eggMassKg: selfMass,
        }));
      }
    } else if (netSelfEggsPerCycle > EPSILON) {
      flows.push(eggFlow({
        eggId: input.eggId,
        direction: 'output',
        role: 'self-net',
        probability: effectiveSelfProbability,
        eggsPerCyclePerCritter: netSelfEggsPerCycle,
        eggMassKg: selfMass,
      }));
    } else if (netSelfEggsPerCycle < -EPSILON) {
      flows.push(eggFlow({
        eggId: input.eggId,
        direction: 'input',
        role: 'self-net',
        probability: effectiveSelfProbability,
        eggsPerCyclePerCritter: -netSelfEggsPerCycle,
        eggMassKg: selfMass,
      }));
    }

    if (splitMorphs) {
      for (const chance of eggChances) {
        if (chance.egg === input.eggId) continue;
        const rate = grossEggsPerCycle * chance.weight;
        if (rate <= EPSILON) continue;
        flows.push(eggFlow({
          eggId: chance.egg,
          direction: 'output',
          role: 'morph',
          probability: chance.weight,
          eggsPerCyclePerCritter: rate,
          eggMassKg: eggMassFor(chance.egg) || selfMass,
        }));
      }
    }
  }

  return Object.freeze({
    input: Object.freeze({ ...input, eggChances }),
    specialCase,
    metabolismMultiplier,
    breedMultiplier,
    starvingBreedMultiplier,
    breedIntervalCycles: breedMultiplier > 0 && fertileCycles > 0 ? fertileCycles / breedMultiplier : Infinity,
    breedWindow1Cycles,
    breedWindow2Cycles,
    breedWindowCycles,
    fertilityProgress,
    eggsPerLife,
    grossEggsPerCycle,
    replacementEggsPerCycle,
    selfProbability,
    splitMorphs,
    netSelfEggsPerCycle,
    eggFlows: Object.freeze(flows),
  });
}

const SOURCE_GAME = 'critter.source.game-data';
const SOURCE_CONFIG = 'critter.source.current-config';
const SOURCE_RULE = 'critter.source.model-rule';

const CONDITION_TAME = 'critter.condition.tame';
const CONDITION_FED = 'critter.condition.fed';
const CONDITION_HAPPY = 'critter.condition.happiness-positive';
const CONDITION_GLUM = 'critter.condition.glum-or-worse';
const CONDITION_MISERABLE = 'critter.condition.miserable';
const CONDITION_STARVING_HAPPY = 'critter.condition.starving-happiness-positive';
const CONDITION_STARVING_MISERABLE = 'critter.condition.starving-miserable';
const CONDITION_HAS_CALORIES = 'critter.condition.has-calorie-system';
const CONDITION_SEGMENTED = 'critter.condition.segmented-unfed';
const CONDITION_CULLED = 'critter.condition.early-cull';
const CONDITION_REPLENISH_BABY = 'critter.condition.replenish-baby';
const CONDITION_REPLENISH_EGG = 'critter.condition.replenish-egg';
const CONDITION_INCLUDES_BABY = 'critter.condition.replenish-includes-baby';
const CONDITION_EGG_SELF_LOOP = 'critter.condition.egg-self-loop';
const CONDITION_CONSIDER_MORPHS = 'critter.condition.consider-morphs';
const CONDITION_SPLIT_MORPHS = 'critter.condition.split-morphs';

type EvidenceBuild = Readonly<{
  metrics: readonly CalculatedQuantity[];
  ports: readonly ExplainedPort[];
  conditions: readonly ConditionBinding[];
}>;

function metricId(name: string): string {
  return `critter.reproduction.${name}`;
}

function formulaId(name: string): string {
  return `formula.critter.reproduction.${name}`;
}

function registerUnits(session: CalculationSession): void {
  const units = session.semantics.units;
  if (!units.has('egg')) units.register({ id: 'egg', symbol: '个蛋', dimension: { event: 1 }, scale: 1 });
  if (!units.has('egg/critter')) units.register({ id: 'egg/critter', symbol: '个/只', dimension: { event: 1, entity: -1 }, scale: 1 });
  if (!units.has('egg/cycle/critter')) units.register({ id: 'egg/cycle/critter', symbol: '个/周期·只', dimension: { event: 1, time: -1, entity: -1 }, scale: 1 });
  if (!units.has('kg/egg')) units.register({ id: 'kg/egg', symbol: 'kg/个', dimension: { mass: 1, event: -1 }, scale: 1 });
  if (!units.has('critter/process')) units.register({ id: 'critter/process', symbol: '只/单位过程', dimension: { entity: 1, instance: -1 }, scale: 1 });
  if (!units.has('kcal/cycle')) units.register({ id: 'kcal/cycle', symbol: 'kcal/周期', dimension: { energy: 1, time: -1 }, scale: 1 });
}

function registerSemantics(session: CalculationSession): void {
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_CONFIG, label: '当前设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '小动物繁殖规则', kind: 'model-rule' });

  const conditions: readonly [string, string][] = [
    [CONDITION_TAME, '已驯化'],
    [CONDITION_FED, '当前喂食'],
    [CONDITION_HAPPY, '幸福度大于 0'],
    [CONDITION_GLUM, '幸福度低于 0'],
    [CONDITION_MISERABLE, '处于痛苦状态'],
    [CONDITION_STARVING_HAPPY, '饿肚阶段幸福度大于 0'],
    [CONDITION_STARVING_MISERABLE, '饿肚阶段处于痛苦状态'],
    [CONDITION_HAS_CALORIES, '具有卡路里系统'],
    [CONDITION_SEGMENTED, '驯化且未喂食，分段积累繁殖力'],
    [CONDITION_CULLED, '设置了提前处死年龄'],
    [CONDITION_REPLENISH_BABY, '补充幼崽'],
    [CONDITION_REPLENISH_EGG, '补充蛋'],
    [CONDITION_INCLUDES_BABY, '占栏包含幼崽阶段'],
    [CONDITION_EGG_SELF_LOOP, '本体蛋在养殖过程内自循环'],
    [CONDITION_CONSIDER_MORPHS, '考虑变种蛋'],
    [CONDITION_SPLIT_MORPHS, '当前按概率拆分变种蛋'],
  ];
  for (const [id, label] of conditions) session.registerCondition({ id, label });
}

function makeConditions(calculation: CritterReproductionCalculation): readonly ConditionBinding[] {
  const { config, lifecycle } = calculation.input;
  const effectiveHappiness = averageHappiness(config);
  const starvingHappiness = effectiveHappiness - 10;
  const values: readonly [string, boolean, string][] = [
    [CONDITION_TAME, config.tame, SOURCE_CONFIG],
    [CONDITION_FED, config.fed, SOURCE_CONFIG],
    [CONDITION_HAPPY, happinessTimeFraction(config, (happiness) => happiness > 0) > 0, SOURCE_CONFIG],
    [CONDITION_GLUM, happinessTimeFraction(config, (happiness) => happiness <= -1) > 0, SOURCE_CONFIG],
    [CONDITION_MISERABLE, happinessTimeFraction(config, (happiness) => happiness <= -10) > 0, SOURCE_CONFIG],
    [CONDITION_STARVING_HAPPY, starvingHappiness > 0, SOURCE_RULE],
    [CONDITION_STARVING_MISERABLE, starvingHappiness <= -10, SOURCE_RULE],
    [CONDITION_HAS_CALORIES, lifecycle.hasCalorieSystem, SOURCE_GAME],
    [CONDITION_SEGMENTED, !config.fed && config.tame && calculation.input.fertileCycles > 0, SOURCE_RULE],
    [CONDITION_CULLED, !!config.cullAtCycles && config.cullAtCycles > 0, SOURCE_CONFIG],
    [CONDITION_REPLENISH_BABY, config.replenish === 'baby', SOURCE_CONFIG],
    [CONDITION_REPLENISH_EGG, config.replenish === 'egg', SOURCE_CONFIG],
    [CONDITION_INCLUDES_BABY, config.replenish === 'baby' || config.replenish === 'egg', SOURCE_CONFIG],
    [CONDITION_EGG_SELF_LOOP, config.eggSelfLoop !== false, SOURCE_CONFIG],
    [CONDITION_CONSIDER_MORPHS, critterEggChancesEnabled(config), SOURCE_CONFIG],
    [CONDITION_SPLIT_MORPHS, calculation.splitMorphs, SOURCE_RULE],
  ];
  return Object.freeze(values.map(([id, value, sourceId]) => condition(id, value, sourceId)));
}

function conditionMap(conditions: readonly ConditionBinding[]): Readonly<Record<string, ConditionBinding>> {
  return Object.freeze(Object.fromEntries(conditions.map((binding) => [binding.id, binding])));
}

function registerMetric(session: CalculationSession, name: string, label: string, unitId: string, kind: 'fact' | 'setting' | 'derived' | 'result' = 'derived'): string {
  const id = metricId(name);
  session.registerMetric({ id, label, unitId, kind });
  return id;
}

function visibleConstant(session: CalculationSession, value: number, unitId = 'scalar'): Expression {
  return constant(quantity(value, session.semantics.units.get(unitId)));
}

function hiddenConstant(session: CalculationSession, value: number, unitId = 'scalar'): Expression {
  return constant(quantity(value, session.semantics.units.get(unitId)), { visible: false });
}

function evaluate(
  session: CalculationSession,
  name: string,
  values: Readonly<Record<string, ReturnType<typeof fact> | ReturnType<typeof derived>>>,
  conditions: Readonly<Record<string, ConditionBinding>>,
): { trace: CalculationTrace; quantity: CalculatedQuantity } {
  const trace = session.engine.evaluateFormula(formulaId(name), { values, conditions });
  return { trace, quantity: session.fromTrace(trace) };
}

function quantityNumber(value: CalculationValue, expectedUnitId: string, session: CalculationSession): number {
  if (value.kind !== 'quantity') throw new Error(`Expected ${expectedUnitId}, received unknown: ${value.reason}`);
  const expected = session.semantics.units.get(expectedUnitId);
  const scale = value.unit.scale / expected.scale;
  return value.value * scale;
}

function assertNear(label: string, got: number, expected: number): void {
  const scale = Math.max(1, Math.abs(got), Math.abs(expected));
  if (Math.abs(got - expected) > 1e-9 * scale) {
    throw new Error(`${label} evidence mismatch: ${got} != ${expected}`);
  }
}

/** Builds replayable native evidence for ordinary egg reproduction. */
export function buildCritterReproductionEvidence(
  session: CalculationSession,
  calculation: CritterReproductionCalculation,
): EvidenceBuild {
  if (calculation.specialCase !== 'ordinary') {
    throw new Error(
      `Special reproduction ${calculation.specialCase} must use critterSpecialEvidence`,
    );
  }

  registerSemantics(session);
  const conditions = makeConditions(calculation);
  const conditionsById = conditionMap(conditions);
  const { input: modelInput } = calculation;
  const { config, lifecycle } = modelInput;
  const metrics: CalculatedQuantity[] = [];
  const bindings: Record<string, ReturnType<typeof fact> | ReturnType<typeof derived>> = {};

  const bindFact = (name: string, label: string, unitId: string, value: number, sourceId: string, kind: 'fact' | 'setting' = 'fact') => {
    const id = registerMetric(session, name, label, unitId, kind);
    bindings[id] = fact(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    return id;
  };
  const bindTrace = (name: string, trace: CalculationTrace, calculated: CalculatedQuantity) => {
    bindings[metricId(name)] = derived(trace);
    metrics.push(calculated);
  };
  const formula = (name: string, targetMetric: string, expression: Expression, options: Readonly<{ outputUnitId?: string; displayDigits?: number; displayFloor?: boolean }> = {}) => {
    session.formulas.register({
      id: formulaId(name),
      metricId: targetMetric,
      expression,
      ...(options.outputUnitId ? { outputUnitId: options.outputUnitId } : {}),
      ...(options.displayDigits != null ? {
        displayRounding: options.displayFloor
          ? floor(options.displayDigits, `保留 ${options.displayDigits} 位并向下取整`)
          : nearest(options.displayDigits, `边标签保留 ${options.displayDigits} 位小数`),
      } : {}),
      ruleSourceId: SOURCE_RULE,
    });
  };

  const happiness = bindFact('happiness', config.happinessMode === 'cycle' ? '平均幸福度' : '幸福度', 'scalar', averageHappiness(config), SOURCE_CONFIG, 'setting');
  const biteService = bindFact(
    'bite-service',
    '蚋虱叮咬服务',
    'scalar',
    mosquitoBiteServiceFactor(modelInput.critterId, config),
    SOURCE_CONFIG,
    'setting',
  );
  const cycleMode = config.happinessMode === 'cycle';
  const cycleMetabolism = cycleMode
    ? bindFact('cycle-metabolism-multiplier', '变化加权代谢倍率', 'scalar', calculation.metabolismMultiplier, SOURCE_RULE)
    : undefined;
  const biteMultiplier = 1 + 1.25 * mosquitoBiteServiceFactor(modelInput.critterId, config);
  const cycleBaseBreed = cycleMode
    ? bindFact('cycle-base-breed-multiplier', '变化加权基础繁殖倍率', 'scalar', calculation.breedMultiplier / biteMultiplier, SOURCE_RULE)
    : undefined;
  const cycleStarvingBreed = cycleMode
    ? bindFact('cycle-starving-breed-multiplier', '饿肚阶段变化加权繁殖倍率', 'scalar', calculation.starvingBreedMultiplier, SOURCE_RULE)
    : undefined;
  const adultCycles = bindFact('adult-cycles', '成年阶段上限', 'cycle', lifecycle.adultCycles, SOURCE_GAME);
  const babyGrowth = bindFact('baby-growth-cycles', '幼崽成长阶段', 'cycle', lifecycle.babyGrowthCycles, SOURCE_GAME);
  const baseIncubation = bindFact('base-incubation-cycles', '基础孵化周期', 'cycle', lifecycle.baseIncubationCycles, SOURCE_GAME);
  const incubationMultiplier = bindFact('incubation-multiplier', '当前孵化速度倍率', 'scalar', lifecycle.incubationMultiplier, SOURCE_CONFIG, 'setting');
  const maxCalories = bindFact('max-calories', '胃容量', 'kcal', lifecycle.maxCaloriesKcal, SOURCE_GAME);
  const calorieRate = bindFact('calorie-rate', '成年基础卡路里消耗', 'kcal/cycle', lifecycle.caloriesPerCycleKcal, SOURCE_GAME);
  const starveTimer = bindFact('starve-timer', '卡路里耗尽后饿死计时', 'cycle', lifecycle.starveTimerCycles, SOURCE_GAME);
  const fertileCycles = bindFact('fertile-cycles', '基础繁殖周期', 'cycle', modelInput.fertileCycles, SOURCE_GAME);
  const cullLimit = bindFact('cull-limit', '处死年龄', 'cycle', config.cullAtCycles && config.cullAtCycles > 0 ? config.cullAtCycles : lifecycle.naturalAdultLifeCycles, SOURCE_CONFIG, 'setting');
  const chanceSource = Object.keys(config.eggChanceOverrides ?? {}).length > 0
    ? SOURCE_CONFIG : config.sweetleTendingGrubfruit && config.provideTending ? SOURCE_RULE : SOURCE_GAME;
  const selfChance = bindFact('self-egg-probability', '本体蛋概率', 'scalar', calculation.selfProbability, chanceSource);
  const oneEggPerCritter = bindFact('one-egg-per-critter', '每次换代所需本体蛋', 'egg/critter', 1, SOURCE_RULE);
  const oneCritterPerProcess = bindFact('one-critter-per-process', '每单位过程的小动物数', 'critter/process', 1, SOURCE_RULE);

  const metabolism = registerMetric(session, 'metabolism-multiplier', '代谢倍率', 'scalar');
  formula('metabolism-multiplier', metabolism, cycleMetabolism
    ? input(cycleMetabolism)
    : maximum(
      hiddenConstant(session, 0),
      conditional(CONDITION_TAME,
        subtract(hiddenConstant(session, 1), conditional(CONDITION_GLUM,
          hiddenConstant(session, 0.8), hiddenConstant(session, 0))),
        subtract(hiddenConstant(session, 0.25), conditional(CONDITION_GLUM,
          hiddenConstant(session, 0.15), hiddenConstant(session, 0)))),
    ));
  const metabolismEval = evaluate(session, 'metabolism-multiplier', bindings, conditionsById);
  bindTrace('metabolism-multiplier', metabolismEval.trace, metabolismEval.quantity);
  assertNear('metabolism multiplier', quantityNumber(metabolismEval.trace.result, 'scalar', session), calculation.metabolismMultiplier);

  const baseBreedExpression = (happinessMetric: string, positiveCondition: string, miserableCondition: string): Expression => conditional(
    miserableCondition,
    hiddenConstant(session, 0),
    conditional(CONDITION_TAME,
      conditional(positiveCondition,
        add(hiddenConstant(session, 1), multiply(hiddenConstant(session, 2.25), input(happinessMetric))),
        hiddenConstant(session, 1)),
      hiddenConstant(session, 1)),
  );

  const baseBreed = registerMetric(session, 'base-breed-multiplier', '基础繁殖倍率', 'scalar');
  formula('base-breed-multiplier', baseBreed, cycleBaseBreed
    ? input(cycleBaseBreed)
    : baseBreedExpression(happiness, CONDITION_HAPPY, CONDITION_MISERABLE));
  const baseBreedEval = evaluate(session, 'base-breed-multiplier', bindings, conditionsById);
  bindTrace('base-breed-multiplier', baseBreedEval.trace, baseBreedEval.quantity);

  const breed = registerMetric(session, 'breed-multiplier', '当前繁殖倍率', 'scalar');
  formula('breed-multiplier', breed, multiply(
    input(baseBreed),
    add(hiddenConstant(session, 1), multiply(hiddenConstant(session, 1.25), input(biteService))),
  ));
  const breedEval = evaluate(session, 'breed-multiplier', bindings, conditionsById);
  bindTrace('breed-multiplier', breedEval.trace, breedEval.quantity);
  assertNear('breed multiplier', quantityNumber(breedEval.trace.result, 'scalar', session), calculation.breedMultiplier);

  const starvingHappiness = registerMetric(session, 'starving-happiness', '饿肚阶段幸福度', 'scalar');
  formula('starving-happiness', starvingHappiness, subtract(input(happiness), visibleConstant(session, 10)));
  const starvingHappinessEval = evaluate(session, 'starving-happiness', bindings, conditionsById);
  bindTrace('starving-happiness', starvingHappinessEval.trace, starvingHappinessEval.quantity);

  const starvingBreed = registerMetric(session, 'starving-breed-multiplier', '饿肚阶段繁殖倍率', 'scalar');
  formula('starving-breed-multiplier', starvingBreed, cycleStarvingBreed
    ? input(cycleStarvingBreed)
    : baseBreedExpression(starvingHappiness, CONDITION_STARVING_HAPPY, CONDITION_STARVING_MISERABLE));
  const starvingBreedEval = evaluate(session, 'starving-breed-multiplier', bindings, conditionsById);
  bindTrace('starving-breed-multiplier', starvingBreedEval.trace, starvingBreedEval.quantity);
  assertNear('starving breed multiplier', quantityNumber(starvingBreedEval.trace.result, 'scalar', session), calculation.starvingBreedMultiplier);

  const birthCalories = registerMetric(session, 'birth-calories', '出生时卡路里', 'kcal');
  formula('birth-calories', birthCalories, multiply(input(maxCalories), hiddenConstant(session, 0.9)));
  const birthCaloriesEval = evaluate(session, 'birth-calories', bindings, conditionsById);
  bindTrace('birth-calories', birthCaloriesEval.trace, birthCaloriesEval.quantity);

  const babyBurn = registerMetric(session, 'baby-calories-burned', '幼崽阶段卡路里消耗', 'kcal');
  formula('baby-calories-burned', babyBurn, conditional(
    CONDITION_FED,
    hiddenConstant(session, 0, 'kcal'),
    conditional(CONDITION_HAS_CALORIES,
      multiply(input(calorieRate), input('critter.reproduction.metabolism-multiplier'), hiddenConstant(session, 0.1), input(babyGrowth)),
      hiddenConstant(session, 0, 'kcal')),
  ));
  const babyBurnEval = evaluate(session, 'baby-calories-burned', bindings, conditionsById);
  bindTrace('baby-calories-burned', babyBurnEval.trace, babyBurnEval.quantity);
  assertNear('baby calories burned', quantityNumber(babyBurnEval.trace.result, 'kcal', session), lifecycle.babyCaloriesBurnedKcal);

  const adultEntry = registerMetric(session, 'adult-entry-calories', '进入成年阶段时的卡路里', 'kcal');
  formula('adult-entry-calories', adultEntry, conditional(
    CONDITION_FED,
    input(maxCalories),
    maximum(hiddenConstant(session, 0, 'kcal'), subtract(input(birthCalories), input(babyBurn))),
  ));
  const adultEntryEval = evaluate(session, 'adult-entry-calories', bindings, conditionsById);
  bindTrace('adult-entry-calories', adultEntryEval.trace, adultEntryEval.quantity);
  assertNear('adult entry calories', quantityNumber(adultEntryEval.trace.result, 'kcal', session), lifecycle.adultEntryCaloriesKcal);

  const adultDeplete = registerMetric(session, 'adult-deplete-cycles', '成年后卡路里耗尽时间', 'cycle');
  formula('adult-deplete-cycles', adultDeplete, conditional(
    CONDITION_HAS_CALORIES,
    divide(input(adultEntry), multiply(input(calorieRate), input('critter.reproduction.metabolism-multiplier'))),
    hiddenConstant(session, 0, 'cycle'),
  ), { outputUnitId: 'cycle' });
  const adultDepleteEval = evaluate(session, 'adult-deplete-cycles', bindings, conditionsById);
  bindTrace('adult-deplete-cycles', adultDepleteEval.trace, adultDepleteEval.quantity);
  if (!config.fed) assertNear('adult deplete cycles', quantityNumber(adultDepleteEval.trace.result, 'cycle', session), lifecycle.adultDepleteCycles);

  const naturalAdult = registerMetric(session, 'natural-adult-life', '自然成年占栏周期', 'cycle');
  formula('natural-adult-life', naturalAdult, conditional(
    CONDITION_FED,
    input(adultCycles),
    conditional(CONDITION_TAME,
      conditional(CONDITION_HAS_CALORIES,
        minimum(input(adultCycles), add(input(adultDeplete), input(starveTimer))),
        input(adultCycles)),
      input(adultCycles)),
  ));
  const naturalAdultEval = evaluate(session, 'natural-adult-life', bindings, conditionsById);
  bindTrace('natural-adult-life', naturalAdultEval.trace, naturalAdultEval.quantity);
  assertNear('natural adult life', quantityNumber(naturalAdultEval.trace.result, 'cycle', session), lifecycle.naturalAdultLifeCycles);

  const adultLife = registerMetric(session, 'adult-life', '实际成年占栏周期', 'cycle');
  formula('adult-life', adultLife, conditional(
    CONDITION_CULLED,
    minimum(input(naturalAdult), input(cullLimit)),
    input(naturalAdult),
  ));
  const adultLifeEval = evaluate(session, 'adult-life', bindings, conditionsById);
  bindTrace('adult-life', adultLifeEval.trace, adultLifeEval.quantity);
  assertNear('adult life', quantityNumber(adultLifeEval.trace.result, 'cycle', session), lifecycle.adultLifeCycles);

  const babyResidence = registerMetric(session, 'baby-residence', '栏内幼崽阶段', 'cycle');
  formula('baby-residence', babyResidence, conditional(
    CONDITION_INCLUDES_BABY,
    input(babyGrowth),
    hiddenConstant(session, 0, 'cycle'),
  ));
  const babyResidenceEval = evaluate(session, 'baby-residence', bindings, conditionsById);
  bindTrace('baby-residence', babyResidenceEval.trace, babyResidenceEval.quantity);
  assertNear('baby residence', quantityNumber(babyResidenceEval.trace.result, 'cycle', session), lifecycle.babyResidenceCycles);

  const eggResidence = registerMetric(session, 'egg-residence', '蛋阶段驻留周期', 'cycle');
  formula('egg-residence', eggResidence, conditional(
    CONDITION_REPLENISH_EGG,
    divide(input(baseIncubation), input(incubationMultiplier)),
    hiddenConstant(session, 0, 'cycle'),
  ));
  const eggResidenceEval = evaluate(session, 'egg-residence', bindings, conditionsById);
  bindTrace('egg-residence', eggResidenceEval.trace, eggResidenceEval.quantity);
  assertNear('egg residence', quantityNumber(eggResidenceEval.trace.result, 'cycle', session), lifecycle.eggResidenceCycles);

  const occupancy = registerMetric(session, 'occupancy-cycles', '实际完整换代周期', 'cycle');
  formula('occupancy-cycles', occupancy, add(input(eggResidence), input(babyResidence), input(adultLife)));
  const occupancyEval = evaluate(session, 'occupancy-cycles', bindings, conditionsById);
  bindTrace('occupancy-cycles', occupancyEval.trace, occupancyEval.quantity);
  assertNear('occupancy cycles', quantityNumber(occupancyEval.trace.result, 'cycle', session), lifecycle.lifeCycles);

  const breedWin1 = registerMetric(session, 'breed-window-1', '常态繁殖窗口', 'cycle');
  formula('breed-window-1', breedWin1, conditional(
    CONDITION_SEGMENTED,
    minimum(input(adultDeplete), input(adultLife)),
    minimum(input(adultCycles), input(adultLife)),
  ));
  const breedWin1Eval = evaluate(session, 'breed-window-1', bindings, conditionsById);
  bindTrace('breed-window-1', breedWin1Eval.trace, breedWin1Eval.quantity);
  assertNear('breed window 1', quantityNumber(breedWin1Eval.trace.result, 'cycle', session), calculation.breedWindow1Cycles);

  const breedWin2 = registerMetric(session, 'breed-window-2', '饿肚阶段繁殖窗口', 'cycle');
  formula('breed-window-2', breedWin2, conditional(
    CONDITION_SEGMENTED,
    minimum(
      maximum(hiddenConstant(session, 0, 'cycle'), subtract(input(naturalAdult), input(adultDeplete))),
      maximum(hiddenConstant(session, 0, 'cycle'), subtract(input(adultLife), input(breedWin1))),
    ),
    hiddenConstant(session, 0, 'cycle'),
  ));
  const breedWin2Eval = evaluate(session, 'breed-window-2', bindings, conditionsById);
  bindTrace('breed-window-2', breedWin2Eval.trace, breedWin2Eval.quantity);
  assertNear('breed window 2', quantityNumber(breedWin2Eval.trace.result, 'cycle', session), calculation.breedWindow2Cycles);

  const fertility = registerMetric(session, 'fertility-progress', '一生繁殖进度', 'egg/critter');
  formula('fertility-progress', fertility, multiply(
    divide(
      add(multiply(input(breedWin1), input(breed)), multiply(input(breedWin2), input(starvingBreed))),
      input(fertileCycles),
    ),
    input(oneEggPerCritter),
  ));
  const fertilityEval = evaluate(session, 'fertility-progress', bindings, conditionsById);
  bindTrace('fertility-progress', fertilityEval.trace, fertilityEval.quantity);
  assertNear('fertility progress', quantityNumber(fertilityEval.trace.result, 'egg/critter', session), calculation.fertilityProgress);

  const eggsPerLife = registerMetric(session, 'eggs-per-life', '一生产蛋数', 'egg/critter');
  formula('eggs-per-life', eggsPerLife, round(input(fertility), floor(0, '向下取整')));
  const eggsPerLifeEval = evaluate(session, 'eggs-per-life', bindings, conditionsById);
  bindTrace('eggs-per-life', eggsPerLifeEval.trace, eggsPerLifeEval.quantity);
  assertNear('eggs per life', quantityNumber(eggsPerLifeEval.trace.result, 'egg/critter', session), calculation.eggsPerLife);

  const grossRate = registerMetric(session, 'gross-egg-rate', '毛产蛋率', 'egg/cycle/critter');
  formula('gross-egg-rate', grossRate, divide(input(eggsPerLife), input(occupancy)), { outputUnitId: 'egg/cycle/critter', displayDigits: 2 });
  const grossRateEval = evaluate(session, 'gross-egg-rate', bindings, conditionsById);
  bindTrace('gross-egg-rate', grossRateEval.trace, grossRateEval.quantity);
  assertNear('gross egg rate', quantityNumber(grossRateEval.trace.result, 'egg/cycle/critter', session), calculation.grossEggsPerCycle);

  const replacementRate = registerMetric(session, 'replacement-egg-rate', '换代补充率', 'egg/cycle/critter');
  formula('replacement-egg-rate', replacementRate, divide(input(oneEggPerCritter), input(occupancy)), { outputUnitId: 'egg/cycle/critter', displayDigits: 2 });
  const replacementRateEval = evaluate(session, 'replacement-egg-rate', bindings, conditionsById);
  bindTrace('replacement-egg-rate', replacementRateEval.trace, replacementRateEval.quantity);
  assertNear('replacement egg rate', quantityNumber(replacementRateEval.trace.result, 'egg/cycle/critter', session), calculation.replacementEggsPerCycle);

  const effectiveSelfChance = registerMetric(session, 'effective-self-probability', '计入的本体蛋概率', 'scalar');
  formula('effective-self-probability', effectiveSelfChance, conditional(
    CONDITION_SPLIT_MORPHS,
    input(selfChance),
    hiddenConstant(session, 1),
  ));
  const effectiveSelfChanceEval = evaluate(session, 'effective-self-probability', bindings, conditionsById);
  bindTrace('effective-self-probability', effectiveSelfChanceEval.trace, effectiveSelfChanceEval.quantity);

  const selfGrossRate = registerMetric(session, 'self-gross-egg-rate', '本体蛋毛产出率', 'egg/cycle/critter');
  formula('self-gross-egg-rate', selfGrossRate, multiply(input(grossRate), input(effectiveSelfChance)), { outputUnitId: 'egg/cycle/critter', displayDigits: 2 });
  const selfGrossRateEval = evaluate(session, 'self-gross-egg-rate', bindings, conditionsById);
  bindTrace('self-gross-egg-rate', selfGrossRateEval.trace, selfGrossRateEval.quantity);

  const netRate = registerMetric(session, 'net-self-egg-rate', '本体蛋净额', 'egg/cycle/critter');
  formula('net-self-egg-rate', netRate, subtract(input(selfGrossRate), input(replacementRate)), { outputUnitId: 'egg/cycle/critter', displayDigits: 2 });
  const netRateEval = evaluate(session, 'net-self-egg-rate', bindings, conditionsById);
  bindTrace('net-self-egg-rate', netRateEval.trace, netRateEval.quantity);
  assertNear('net self egg rate', quantityNumber(netRateEval.trace.result, 'egg/cycle/critter', session), calculation.netSelfEggsPerCycle);

  const ports: ExplainedPort[] = [];
  for (const flow of calculation.eggFlows) {
    const slug = `${flow.eggId}.${flow.direction}.${flow.role}`;
    const eggLabel = nameOf(flow.eggId);
    const flowChance = bindFact(`${slug}.probability`, `${eggLabel}概率`, 'scalar', flow.probability, chanceSource);
    const countMetric = registerMetric(session, `${slug}.count-rate`, `${eggLabel}${flow.direction === 'output' ? '产出' : '补充'}率`, 'egg/cycle/critter', 'result');
    let countExpression: Expression;
    if (flow.role === 'morph') {
      countExpression = conditional(CONDITION_SPLIT_MORPHS,
        multiply(input(grossRate), input(flowChance)),
        hiddenConstant(session, 0, 'egg/cycle/critter'));
    } else if (flow.direction === 'output') {
      countExpression = conditional(CONDITION_EGG_SELF_LOOP,
        maximum(input(netRate), hiddenConstant(session, 0, 'egg/cycle/critter')),
        input(selfGrossRate));
    } else {
      countExpression = conditional(CONDITION_EGG_SELF_LOOP,
        maximum(multiply(hiddenConstant(session, -1), input(netRate)), hiddenConstant(session, 0, 'egg/cycle/critter')),
        input(replacementRate));
    }
    formula(`${slug}.count-rate`, countMetric, countExpression, { outputUnitId: 'egg/cycle/critter', displayDigits: 2 });
    const countEval = evaluate(session, `${slug}.count-rate`, bindings, conditionsById);
    bindTrace(`${slug}.count-rate`, countEval.trace, countEval.quantity);
    assertNear(`${flow.flowKey} count`, quantityNumber(countEval.trace.result, 'egg/cycle/critter', session), flow.eggsPerCyclePerCritter);

    const massMetric = bindFact(`${slug}.egg-mass`, `${eggLabel}单枚质量`, 'kg/egg', flow.eggMassKg, SOURCE_GAME);
    const solverMetric = registerMetric(session, `${slug}.solver-rate`, `${eggLabel}每秒质量流`, 'g/second/process', 'result');
    formula(`${slug}.solver-rate`, solverMetric, asUnit(multiply(
      input(countMetric),
      input(massMetric),
      input(oneCritterPerProcess),
    ), 'g/second/process'), { outputUnitId: 'g/second/process' });
    const solverEval = evaluate(session, `${slug}.solver-rate`, bindings, conditionsById);
    bindTrace(`${slug}.solver-rate`, solverEval.trace, solverEval.quantity);
    assertNear(`${flow.flowKey} solver`, quantityNumber(solverEval.trace.result, 'g/second/process', session), flow.solverRateGsPerCritter);

    ports.push(createExplainedPort({
      portKey: `reproduction/${flow.flowKey}`,
      direction: flow.direction,
      materialId: flow.eggId,
      playerValue: countEval.quantity,
      solverCoefficient: solverEval.quantity,
      session,
      display: { mode: 'coefficient', unitId: 'egg/cycle/critter', digits: 2 },
    }));
  }

  return Object.freeze({
    metrics: Object.freeze(metrics),
    ports: Object.freeze(ports),
    conditions,
  });
}

/** Converts a legacy egg port back to the player count unit for explicit migration evidence. */
export function legacyEggFlow(args: Readonly<{
  eggId: string;
  direction: 'input' | 'output';
  role: CritterEggFlowRole;
  solverRateGsPerCritter: number;
}>): CritterEggFlowCalculation {
  const mass = eggMassFor(args.eggId);
  if (mass == null || mass <= 0) throw new Error(`Missing egg mass for ${args.eggId}`);
  const count = args.solverRateGsPerCritter / (mass * KG_CYCLE_TO_GS);
  return Object.freeze({
    flowKey: `${args.direction}/${args.eggId}/${args.role}`,
    eggId: args.eggId,
    direction: args.direction,
    role: args.role,
    probability: 1,
    eggsPerCyclePerCritter: count,
    eggMassKg: mass,
    solverRateGsPerCritter: args.solverRateGsPerCritter,
  });
}
