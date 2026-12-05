import { foods as gameFoods, nameOf } from '../../data/database';
import {
  DEFAULT_SAP_TREE_CONFIG,
  SAP_TREE_BATCH_OVERHEAD_S,
  SAP_TREE_FOOD_EAT_KG_S,
  SAP_TREE_ID,
  SAP_TREE_PROCESS_ID,
  SAP_TREE_RESIN_BATCH_KG,
  SAP_TREE_RESIN_OOZE_KG_S,
  SAP_TREE_RESIN_PER_1000_KCAL_KG,
  sapTreeFoodIds,
  sapTreePorts,
  type SapTreeFoodPort,
} from '../../data/sapTreeModel';
import {
  add,
  derived,
  divide,
  fact,
  input,
  maximum,
  multiply,
  nearest,
  quantity,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import type { SapTreeConfig } from '../../types';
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
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const SAP_TREE_CALCULATION_PROVIDER_ID = 'sap-tree';
export const SAP_TREE_CALCULATION_PROVIDER_VERSION = 2;

const SOURCE_GAME = 'sap-tree.source.game-data';
const SOURCE_SETTING = 'sap-tree.source.current-setting';
const SOURCE_RULE = 'sap-tree.source.conversion-rule';

export type NormalizedSapTreeConfig = Readonly<{
  foodIds: readonly string[];
}>;

export type SapTreeCalculationProviderConfig = Readonly<{
  sapTree: NormalizedSapTreeConfig;
}>;

export type SapTreeCalculationRecord = Readonly<{
  config: NormalizedSapTreeConfig;
  inputs: readonly Readonly<{ materialId: string; rate: number }>[];
  outputs: readonly Readonly<{ materialId: string; rate: number }>[];
  foodPorts: readonly Readonly<SapTreeFoodPort>[];
  resinMaterialId: 'Resin';
  fixedCount: 1;
}>;

type EvidenceContext = Readonly<{
  session: CalculationSession;
  builder: ProcessCalculationBundleBuilder;
  bindings: Record<string, CalculationBinding>;
}>;

type FoodEvidence = Readonly<{
  food: Readonly<SapTreeFoodPort>;
  recipeKey: string;
  foodRate: CalculatedQuantity;
  resinRate: CalculatedQuantity;
  visibleInput: ExplainedPort;
  recipeOutput: ExplainedPort;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawSapTreeConfig(raw: Record<string, unknown>): SapTreeConfig {
  if (isRecord(raw.sapTree)) return raw.sapTree as SapTreeConfig;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.sapTree)) {
    return raw.nodeData.sapTree as SapTreeConfig;
  }
  return raw as SapTreeConfig;
}

function mutableSapTreeConfig(config: NormalizedSapTreeConfig): SapTreeConfig {
  return {
    foodIds: [...config.foodIds],
  };
}

export function normalizeSapTreeProviderConfig(raw: unknown): SapTreeCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Sap Tree Provider requires an object config');
  const domain = rawSapTreeConfig(raw);
  const foodIds = sapTreeFoodIds(domain);
  const sapTree: NormalizedSapTreeConfig = Object.freeze({
    foodIds: Object.freeze([...foodIds]),
  });
  return Object.freeze({ sapTree });
}

/** Immutable projection of the exact ports and food records consumed by the solver. */
export function currentSapTreeCalculation(config: NormalizedSapTreeConfig): SapTreeCalculationRecord {
  const ports = sapTreePorts(mutableSapTreeConfig(config));
  const frozenConfig: NormalizedSapTreeConfig = Object.freeze({
    foodIds: Object.freeze([...config.foodIds]),
  });
  return Object.freeze({
    config: frozenConfig,
    inputs: Object.freeze(ports.inputs.map((port) => Object.freeze({ ...port }))),
    outputs: Object.freeze(ports.outputs.map((port) => Object.freeze({ ...port }))),
    foodPorts: Object.freeze(ports.meta.foodPorts.map((port) => Object.freeze({ ...port }))),
    resinMaterialId: ports.meta.resinMaterialId,
    fixedCount: ports.meta.fixedCount,
  });
}

function registerSemantics(session: CalculationSession): void {
  const units = session.semantics.units;
  if (!units.has('kg/second')) {
    units.register({ id: 'kg/second', symbol: 'kg/s', dimension: { mass: 1, time: -1 }, scale: 600 });
  }
  if (!units.has('kg/process')) {
    units.register({ id: 'kg/process', symbol: 'kg/棵', dimension: { mass: 1, instance: -1 }, scale: 1 });
  }
  if (!units.has('kg/kcal')) {
    units.register({ id: 'kg/kcal', symbol: 'kg/kcal', dimension: { mass: 1, energy: -1 }, scale: 1 });
  }
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前食物选择', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '试验体52B进食与排出规则', kind: 'model-rule' });
}

function directMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  value: number,
  sourceId: string,
): CalculatedQuantity {
  context.session.registerMetric({
    id: key,
    label,
    unitId,
    kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact',
  });
  const binding = fact(key, quantity(value, context.session.semantics.units.get(unitId)), sourceId);
  context.bindings[key] = binding;
  const calculated = context.session.direct(key, binding.value, sourceId);
  context.builder.metric(calculated);
  return calculated;
}

function formulaMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  expression: Expression,
  digits = 9,
): CalculatedQuantity {
  context.session.registerMetric({ id: key, label, unitId, kind: 'result' });
  context.session.formulas.register({
    id: `formula.${key}`,
    metricId: key,
    expression,
    outputUnitId: unitId,
    displayRounding: nearest(digits, `显示保留 ${digits} 位小数`),
    ruleSourceId: SOURCE_RULE,
  });
  const trace = context.session.engine.evaluateFormula(`formula.${key}`, { values: context.bindings });
  context.bindings[key] = derived(trace);
  const calculated = context.session.fromTrace(trace);
  context.builder.metric(calculated);
  return calculated;
}

function assertNear(label: string, calculated: CalculatedQuantity, expected: number): void {
  const actual = calculated.exact.kind === 'quantity' ? calculated.exact.value : undefined;
  const scale = Math.max(1, Math.abs(actual ?? 0), Math.abs(expected));
  if (actual == null || Math.abs(actual - expected) > 1e-9 * scale) {
    throw new Error(`Sap Tree evidence parity failed for ${label}`);
  }
}

function foodEvidence(
  evidence: EvidenceContext,
  identity: ProcessIdentity,
  food: Readonly<SapTreeFoodPort>,
  index: number,
): FoodEvidence {
  const prefix = `sap-tree.food.${index}`;
  const foodName = food.foodName || nameOf(food.foodId);
  const calories = directMetric(evidence, `${prefix}.calories`, `${foodName}热量密度`, 'kcal/kg', food.calories, SOURCE_GAME);
  const resinPerCalorie = directMetric(
    evidence,
    `${prefix}.resin-per-calorie`,
    '每千卡转化的树液质量',
    'kg/kcal',
    SAP_TREE_RESIN_PER_1000_KCAL_KG / 1000,
    SOURCE_GAME,
  );
  const resinRatio = formulaMetric(
    evidence,
    `${prefix}.resin-ratio`,
    `每千克${foodName}对应的树液质量`,
    'scalar',
    multiply(input(calories.key), input(resinPerCalorie.key)),
  );
  const oneKgFood = directMetric(evidence, `${prefix}.one-kg-food`, '单次计算的食物质量', 'kg', 1, SOURCE_RULE);
  const oneKgPerTree = directMetric(evidence, `${prefix}.one-kg-per-tree`, '每棵树的单位食物质量', 'kg/process', 1, SOURCE_RULE);
  const eatingRate = directMetric(
    evidence,
    `${prefix}.eating-rate`,
    '进食速度',
    'kg/second',
    SAP_TREE_FOOD_EAT_KG_S,
    SOURCE_GAME,
  );
  const eatingSeconds = formulaMetric(
    evidence,
    `${prefix}.eating-seconds`,
    `进食1kg${foodName}的时间`,
    'second',
    divide(input(oneKgFood.key), input(eatingRate.key)),
  );
  const resinMass = formulaMetric(
    evidence,
    `${prefix}.resin-mass`,
    `1kg${foodName}形成的树液质量`,
    'kg',
    multiply(input(oneKgFood.key), input(resinRatio.key)),
  );
  const oozeRate = directMetric(
    evidence,
    `${prefix}.ooze-rate`,
    '树液排出速度',
    'kg/second',
    SAP_TREE_RESIN_OOZE_KG_S,
    SOURCE_GAME,
  );
  const oozeSeconds = formulaMetric(
    evidence,
    `${prefix}.ooze-seconds`,
    `排出1kg${foodName}所得树液的时间`,
    'second',
    divide(input(resinMass.key), input(oozeRate.key)),
  );
  const batchCapacity = directMetric(
    evidence,
    `${prefix}.batch-capacity`,
    '每批树液质量',
    'kg',
    SAP_TREE_RESIN_BATCH_KG,
    SOURCE_GAME,
  );
  const batchCount = formulaMetric(
    evidence,
    `${prefix}.batch-count`,
    `1kg${foodName}对应的排出批次`,
    'scalar',
    divide(input(resinMass.key), input(batchCapacity.key)),
  );
  const batchOverhead = directMetric(
    evidence,
    `${prefix}.batch-overhead`,
    '每批附加间隔',
    'second',
    SAP_TREE_BATCH_OVERHEAD_S,
    SOURCE_GAME,
  );
  const overheadSeconds = formulaMetric(
    evidence,
    `${prefix}.overhead-seconds`,
    `1kg${foodName}对应的批次间隔`,
    'second',
    multiply(input(batchCount.key), input(batchOverhead.key)),
  );
  const occupiedSeconds = formulaMetric(
    evidence,
    `${prefix}.occupied-seconds`,
    `1kg${foodName}占用的总时间`,
    'second',
    add(input(eatingSeconds.key), input(oozeSeconds.key), input(overheadSeconds.key)),
  );
  const foodRate = formulaMetric(
    evidence,
    `${prefix}.food-rate`,
    `${foodName}进食系数`,
    'g/second/process',
    divide(input(oneKgPerTree.key), input(occupiedSeconds.key)),
  );
  const resinRate = formulaMetric(
    evidence,
    `${prefix}.resin-rate`,
    `${foodName}对应的树液产出系数`,
    'g/second/process',
    multiply(input(foodRate.key), input(resinRatio.key)),
  );
  assertNear(`${food.foodId} input`, foodRate, food.foodRate);
  assertNear(`${food.foodId} resin`, resinRate, food.resinRate);
  assertNear(`${food.foodId} occupied seconds`, occupiedSeconds, food.secondsPerKgFood);

  const recipeKey = `sap-tree/food/${food.foodId}`;
  const foodPlayer = projectPlayerFlowValue({
    session: evidence.session,
    key: `${prefix}.food-player`,
    label: `${foodName}每棵消耗`,
    materialId: food.foodId,
    unitLabel: identity.unitLabel,
    solverCoefficient: foodRate,
  });
  evidence.builder.metric(foodPlayer);
  const visibleInput = createExplainedPort({
    portKey: `sap-tree/input/${food.foodId}/material`,
    direction: 'input',
    materialId: food.foodId,
    playerValue: foodPlayer,
    solverCoefficient: foodRate,
    display: { mode: 'coefficient', unitId: playerFlowUnitId(food.foodId, identity.unitLabel) },
    contributors: Object.freeze([{ recipeKey, solverCoefficient: foodRate }]),
    session: evidence.session,
  });

  const resinPlayer = projectPlayerFlowValue({
    session: evidence.session,
    key: `${prefix}.resin-player`,
    label: `${foodName}路径每棵树液产出`,
    materialId: 'Resin',
    unitLabel: identity.unitLabel,
    solverCoefficient: resinRate,
  });
  evidence.builder.metric(resinPlayer);
  const recipeOutput = createExplainedPort({
    portKey: `sap-tree/food/${food.foodId}/output/Resin/material`,
    direction: 'output',
    materialId: 'Resin',
    playerValue: resinPlayer,
    solverCoefficient: resinRate,
    display: { mode: 'coefficient', unitId: playerFlowUnitId('Resin', identity.unitLabel) },
    contributors: Object.freeze([{ recipeKey, solverCoefficient: resinRate }]),
    session: evidence.session,
  });
  return Object.freeze({ food, recipeKey, foodRate, resinRate, visibleInput, recipeOutput });
}

function evaluateSapTreeProvider(
  context: ProcessCalculationContext<SapTreeCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.processId !== SAP_TREE_PROCESS_ID || context.identity.entityId !== SAP_TREE_ID) {
    throw new Error('Sap Tree Provider identity does not match the selected process');
  }
  const calculation = currentSapTreeCalculation(context.config.sapTree);
  if (calculation.foodPorts.length === 0 || calculation.outputs.length !== 1) {
    throw new Error('Sap Tree Provider requires at least one valid food');
  }
  const session = new CalculationSession(SAP_TREE_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: SAP_TREE_CALCULATION_PROVIDER_ID,
    providerVersion: SAP_TREE_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: SAP_TREE_CALCULATION_PROVIDER_ID,
      providerVersion: SAP_TREE_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  const evidence: EvidenceContext = { session, builder, bindings: {} };
  const foods = calculation.foodPorts.map((food, index) => foodEvidence(evidence, context.identity, food, index));

  for (const [foodIndex, food] of foods.entries()) {
    builder.recipe(
      food.recipeKey,
      `${context.identity.entityName} · ${food.food.foodName}`,
      [food.visibleInput, food.recipeOutput],
      { priority: 9 - foodIndex },
    );
    builder.visiblePort(food.visibleInput);
  }

  const visibleResinRate = formulaMetric(
    evidence,
    'sap-tree.output.resin.solver',
    '所选食物中的最大树液系数',
    'g/second/process',
    maximum(...foods.map((food) => input(food.resinRate.key))),
  );
  assertNear('visible resin output', visibleResinRate, calculation.outputs[0]!.rate);
  const visibleResinPlayer = projectPlayerFlowValue({
    session,
    key: 'sap-tree.output.resin.player',
    label: '所选食物的每棵树液上限',
    materialId: calculation.resinMaterialId,
    unitLabel: context.identity.unitLabel,
    solverCoefficient: visibleResinRate,
  });
  builder.metric(visibleResinPlayer);
  builder.visiblePort(createExplainedPort({
    portKey: 'sap-tree/output/Resin/material',
    direction: 'output',
    materialId: calculation.resinMaterialId,
    playerValue: visibleResinPlayer,
    solverCoefficient: visibleResinRate,
    display: { mode: 'coefficient', unitId: playerFlowUnitId('Resin', context.identity.unitLabel) },
    contributors: Object.freeze(foods.map((food) => Object.freeze({
      recipeKey: food.recipeKey,
      solverCoefficient: food.resinRate,
    }))),
    session,
  }));
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  sapTree: SapTreeConfig,
): ProviderScenario<SapTreeCalculationProviderConfig> {
  return Object.freeze({ scenarioId, label, config: normalizeSapTreeProviderConfig({ sapTree }) });
}

function providerScenarios(
  _identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<SapTreeCalculationProviderConfig>[] {
  let current = normalizeSapTreeProviderConfig({ sapTree: DEFAULT_SAP_TREE_CONFIG }).sapTree;
  if (isRecord(baseConfig)) {
    try {
      current = normalizeSapTreeProviderConfig(baseConfig).sapTree;
    } catch {
      current = normalizeSapTreeProviderConfig({ sapTree: DEFAULT_SAP_TREE_CONFIG }).sapTree;
    }
  }
  return Object.freeze([
    Object.freeze({ scenarioId: 'current', label: '当前食物选择', config: Object.freeze({ sapTree: current }) }),
    scenario('burger', '冰霜汉堡', { foodIds: ['Burger'] }),
    scenario('basic-plant-food', '米虱', { foodIds: ['BasicPlantFood'] }),
    scenario('burger-first', '多食物 · 冰霜汉堡优先', {
      foodIds: ['Burger', 'BasicPlantFood'],
    }),
    scenario('basic-first', '多食物 · 米虱优先', {
      foodIds: ['BasicPlantFood', 'Burger'],
    }),
  ]);
}

export const sapTreeCalculationProvider: CalculationProvider<SapTreeCalculationProviderConfig> = Object.freeze({
  id: SAP_TREE_CALCULATION_PROVIDER_ID,
  version: SAP_TREE_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '试验体52B食物与树液转化',
    owner: 'calculation-provider/sap-tree',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeSapTreeProviderConfig,
  evaluate: evaluateSapTreeProvider,
  capabilities(identity: ProcessIdentity) {
    if (identity.processId !== SAP_TREE_PROCESS_ID || identity.entityId !== SAP_TREE_ID) {
      return Object.freeze([]);
    }
    return Object.freeze((gameFoods as { id: string; name: string; calories: number }[])
      .filter((food) => food.calories > 0 && food.id !== DEFAULT_SAP_TREE_CONFIG.foodIds?.[0])
      .map((food): ProviderCapability<SapTreeCalculationProviderConfig> => Object.freeze({
        capabilityId: `food:${food.id}`,
        label: `食用${food.name}`,
        visibility: 'recommended',
        config: normalizeSapTreeProviderConfig({ sapTree: { foodIds: [food.id] } }),
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: food.id }),
        ]),
      })));
  },
  scenarios: providerScenarios,
});
