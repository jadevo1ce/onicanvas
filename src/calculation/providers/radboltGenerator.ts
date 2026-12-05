import { nameOf } from '../../data/database';
import {
  DEFAULT_RADBOLT_GENERATOR_CONFIG,
  HIGH_ENERGY_PARTICLE_ID,
  RADBOLT_GENERATOR_ID,
  RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MAX,
  RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MIN,
  RADBOLT_GENERATOR_MAX_POWER_W,
  RADBOLT_GENERATOR_MIN_POWER_W,
  RADBOLT_GENERATOR_POWER_PER_RAD_PER_SECOND,
  RADBOLT_GENERATOR_PROCESS_ID,
  RADBOLT_GENERATOR_STORAGE_CAPACITY,
  RADBOLT_RADS_PER_PARTICLE_PER_CYCLE,
  normalizeRadboltGeneratorConfig,
  radboltGeneratorPorts,
  type NormalizedRadboltGeneratorConfig,
} from '../../data/radboltModel';
import {
  condition,
  conditional,
  derived,
  divide,
  fact,
  input,
  maximum,
  minimum,
  multiply,
  nearest,
  quantity,
  quantitiesNear,
  type CalculationBinding,
  type ConditionBinding,
  type Expression,
} from '../../explain/core';
import type { RadboltGeneratorConfig } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderScenario,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const RADBOLT_GENERATOR_CALCULATION_PROVIDER_ID = 'radbolt-generator';
export const RADBOLT_GENERATOR_CALCULATION_PROVIDER_VERSION = 1;

export type RadboltGeneratorCalculationProviderConfig = Readonly<{
  radboltGenerator: Readonly<NormalizedRadboltGeneratorConfig>;
}>;

const SOURCE_GAME = 'radbolt-generator.source.game-data';
const SOURCE_SETTING = 'radbolt-generator.source.current-setting';
const SOURCE_RULE = 'radbolt-generator.source.collection-rule';
const CONDITION_HAS_RADIATION = 'radbolt-generator.condition.has-radiation';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawDomainConfig(raw: Record<string, unknown>): Partial<RadboltGeneratorConfig> {
  if (isRecord(raw.radboltGenerator)) return raw.radboltGenerator;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.radboltGenerator)) return raw.nodeData.radboltGenerator;
  return {};
}

export function normalizeRadboltGeneratorProviderConfig(raw: unknown): RadboltGeneratorCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Radbolt Generator Provider requires an object config');
  return Object.freeze({
    radboltGenerator: Object.freeze(normalizeRadboltGeneratorConfig(rawDomainConfig(raw))),
  });
}

function registerUnits(session: CalculationSession): void {
  const units = session.semantics.units;
  if (!units.has('radbolt')) units.register({ id: 'radbolt', symbol: '个辐射粒子', dimension: { event: 1 }, scale: 1 });
  if (!units.has('radbolt/cycle/process')) {
    units.register({
      id: 'radbolt/cycle/process',
      symbol: '个/周期·台',
      dimension: { event: 1, time: -1, instance: -1 },
      scale: 1,
    });
  }
  if (!units.has('rads/cycle/process')) {
    units.register({
      id: 'rads/cycle/process',
      symbol: 'rads/周期·台',
      dimension: { growth: 1, time: -1, instance: -1 },
      scale: 1,
    });
  }
  if (!units.has('rads/radbolt')) {
    units.register({ id: 'rads/radbolt', symbol: 'rads/个', dimension: { growth: 1, event: -1 }, scale: 1 });
  }
  if (!units.has('kg/radbolt')) {
    units.register({ id: 'kg/radbolt', symbol: 'kg/个', dimension: { mass: 1, event: -1 }, scale: 1 });
  }
  if (!units.has('watt-per-radiation-rate')) {
    units.register({
      id: 'watt-per-radiation-rate',
      symbol: 'W/(rads/周期)',
      dimension: { power: 1, growth: -1, time: 1 },
      scale: 1,
    });
  }
}

function evaluateRadboltGeneratorProvider(
  context: ProcessCalculationContext<RadboltGeneratorCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== RADBOLT_GENERATOR_ID) {
    throw new Error('Radbolt Generator Provider identity does not match the selected generator');
  }
  const ports = radboltGeneratorPorts(context.config.radboltGenerator);
  const session = new CalculationSession(RADBOLT_GENERATOR_CALCULATION_PROVIDER_ID);
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前环境辐射设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '辐射粒子收集规则', kind: 'model-rule' });
  session.registerCondition({ id: CONDITION_HAS_RADIATION, label: '采样格辐射大于零' });
  const conditions: readonly ConditionBinding[] = Object.freeze([
    condition(CONDITION_HAS_RADIATION, ports.meta.radiationRadsPerCycle > 0, SOURCE_SETTING),
  ]);

  const bindings: Record<string, CalculationBinding> = {};
  const metrics: CalculatedQuantity[] = [];
  const bind = (id: string, label: string, unitId: string, value: number, sourceId: string) => {
    session.registerMetric({ id, label, unitId, kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact' });
    bindings[id] = fact(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    return id;
  };
  const formula = (id: string, label: string, unitId: string, expression: Expression, digits?: number) => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    session.formulas.register({
      id: `formula.${id}`,
      metricId: id,
      expression,
      outputUnitId: unitId,
      ...(digits != null ? { displayRounding: nearest(digits, `显示保留 ${digits} 位小数`) } : {}),
      ruleSourceId: SOURCE_RULE,
    });
    const trace = session.engine.evaluateFormula(`formula.${id}`, {
      values: bindings,
      conditions: Object.fromEntries(conditions.map((item) => [item.id, item])),
    });
    const calculated = session.fromTrace(trace);
    bindings[id] = derived(trace);
    metrics.push(calculated);
    return calculated;
  };

  const radiation = bind(
    'radbolt-generator.radiation',
    '采样格环境辐射',
    'rads/cycle/process',
    ports.meta.radiationRadsPerCycle,
    SOURCE_SETTING,
  );
  const radsPerParticle = bind(
    'radbolt-generator.rads-per-particle',
    '每个辐射粒子所需辐射',
    'rads/radbolt',
    RADBOLT_RADS_PER_PARTICLE_PER_CYCLE,
    SOURCE_GAME,
  );
  const count = formula(
    'radbolt-generator.radbolts-per-cycle',
    '每周期收集的辐射粒子',
    'radbolt/cycle/process',
    divide(input(radiation), input(radsPerParticle)),
    2,
  );
  const particleMass = bind(
    'radbolt-generator.particle-ledger-mass',
    '每个辐射粒子的账本质量',
    'kg/radbolt',
    1,
    SOURCE_GAME,
  );
  const solverCoefficient = formula(
    'radbolt-generator.output.solver',
    '辐射粒子内部质量系数',
    'g/second/process',
    multiply(input(count.key), input(particleMass)),
    6,
  );
  const expected = quantity(ports.outputs[0]!.rate, session.semantics.units.get('g/second/process'));
  if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
    throw new Error('Radbolt Generator Provider no longer matches radboltGeneratorPorts');
  }

  const powerFactor = bind(
    'radbolt-generator.power-factor',
    '辐射转换耗电系数',
    'watt-per-radiation-rate',
    RADBOLT_GENERATOR_POWER_PER_RAD_PER_SECOND / 600,
    SOURCE_GAME,
  );
  const minimumPower = bind('radbolt-generator.minimum-power', '运行最低耗电', 'watt/process', RADBOLT_GENERATOR_MIN_POWER_W, SOURCE_GAME);
  const maximumPower = bind('radbolt-generator.maximum-power', '运行最高耗电', 'watt/process', RADBOLT_GENERATOR_MAX_POWER_W, SOURCE_GAME);
  const zeroPower = bind('radbolt-generator.zero-power', '停机耗电', 'watt/process', 0, SOURCE_RULE);
  const power = formula(
    'radbolt-generator.power',
    '当前运行耗电',
    'watt/process',
    conditional(
      CONDITION_HAS_RADIATION,
      minimum(
        input(maximumPower),
        maximum(input(minimumPower), multiply(input(radiation), input(powerFactor))),
      ),
      input(zeroPower),
    ),
    2,
  );
  if (power.exact.kind !== 'quantity' || !quantitiesNear(
    power.exact,
    quantity(ports.meta.powerW, session.semantics.units.get('watt/process')),
  )) {
    throw new Error('Radbolt Generator power evidence no longer matches the model');
  }

  session.registerMetric({ id: 'radbolt-generator.storage-capacity', label: '内部粒子容量', unitId: 'radbolt', kind: 'fact' });
  const storage = session.direct(
    'radbolt-generator.storage-capacity',
    quantity(RADBOLT_GENERATOR_STORAGE_CAPACITY, session.semantics.units.get('radbolt')),
    SOURCE_GAME,
  );
  session.registerMetric({ id: 'radbolt-generator.launch-threshold-min', label: '最小发射阈值', unitId: 'radbolt', kind: 'fact' });
  const thresholdMin = session.direct(
    'radbolt-generator.launch-threshold-min',
    quantity(RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MIN, session.semantics.units.get('radbolt')),
    SOURCE_GAME,
  );
  session.registerMetric({ id: 'radbolt-generator.launch-threshold-max', label: '最大发射阈值', unitId: 'radbolt', kind: 'fact' });
  const thresholdMax = session.direct(
    'radbolt-generator.launch-threshold-max',
    quantity(RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MAX, session.semantics.units.get('radbolt')),
    SOURCE_GAME,
  );

  const builder = new ProcessCalculationBundleBuilder({
    providerId: RADBOLT_GENERATOR_CALCULATION_PROVIDER_ID,
    providerVersion: RADBOLT_GENERATOR_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: RADBOLT_GENERATOR_CALCULATION_PROVIDER_ID,
      providerVersion: RADBOLT_GENERATOR_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  [...metrics, storage, thresholdMin, thresholdMax].forEach((metric) => builder.metric(metric));
  const playerValue = projectPlayerFlowValue({
    session,
    key: 'radbolt-generator.output.player',
    label: `${nameOf(HIGH_ENERGY_PARTICLE_ID)}每台产出`,
    materialId: HIGH_ENERGY_PARTICLE_ID,
    unitLabel: context.identity.unitLabel,
    solverCoefficient,
  });
  builder.metric(playerValue);
  const explained = createExplainedPort({
    portKey: `radbolt-generator/output/${HIGH_ENERGY_PARTICLE_ID}/material/0`,
    direction: 'output',
    materialId: HIGH_ENERGY_PARTICLE_ID,
    playerValue,
    solverCoefficient,
    display: { mode: 'coefficient', unitId: playerFlowUnitId(HIGH_ENERGY_PARTICLE_ID, context.identity.unitLabel) },
    session,
  });
  builder.visiblePort(explained);
  builder.recipe('radbolt-generator-current-config', context.identity.entityName, [explained]);
  return builder.build(conditions);
}

function scenario(
  scenarioId: string,
  label: string,
  radiationRadsPerCycle: number,
): ProviderScenario<RadboltGeneratorCalculationProviderConfig> {
  return Object.freeze({
    scenarioId,
    label,
    config: normalizeRadboltGeneratorProviderConfig({ radboltGenerator: { radiationRadsPerCycle } }),
  });
}

function providerScenarios(
  _identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<RadboltGeneratorCalculationProviderConfig>[] {
  const current = isRecord(baseConfig)
    ? normalizeRadboltGeneratorProviderConfig(baseConfig).radboltGenerator.radiationRadsPerCycle
    : DEFAULT_RADBOLT_GENERATOR_CONFIG.radiationRadsPerCycle;
  return Object.freeze([
    scenario('current', '当前环境辐射', current),
    scenario('zero', '无环境辐射', 0),
    scenario('minimum-power', '低辐射最低耗电', 1),
    scenario('sample-218', '218 rads/周期', 218),
    scenario('default-4000', '4000 rads/周期', 4000),
    scenario('unbounded-12345', '高辐射 12345 rads/周期', 12345),
  ]);
}

export const radboltGeneratorCalculationProvider: CalculationProvider<RadboltGeneratorCalculationProviderConfig> = Object.freeze({
  id: RADBOLT_GENERATOR_CALCULATION_PROVIDER_ID,
  version: RADBOLT_GENERATOR_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '辐射粒子发生器',
    owner: 'calculation-provider/radbolt-generator',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeRadboltGeneratorProviderConfig,
  evaluate: evaluateRadboltGeneratorProvider,
  scenarios: providerScenarios,
});

export const RADBOLT_GENERATOR_PROVIDER_PROCESS_ID = RADBOLT_GENERATOR_PROCESS_ID;
