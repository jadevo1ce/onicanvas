import {
  DEFAULT_MANUAL_GENERATOR_CONFIG,
  MANUAL_GENERATOR_CYCLE_SECONDS,
  MANUAL_GENERATOR_ID,
  MANUAL_GENERATOR_POWER_W,
  MANUAL_GENERATOR_PROCESS_ID,
  manualGeneratorStats,
  normalizeManualGeneratorConfig,
} from '../../data/manualGeneratorModel';
import {
  derived,
  fact,
  input,
  multiply,
  nearest,
  quantity,
  quantitiesNear,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import type { ManualGeneratorConfig } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  type CalculatedQuantity,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderScenario,
} from '../runtime';

export const MANUAL_GENERATOR_CALCULATION_PROVIDER_ID = 'manual-generator';
export const MANUAL_GENERATOR_CALCULATION_PROVIDER_VERSION = 1;

export type ManualGeneratorCalculationProviderConfig = Readonly<{
  manualGenerator: Readonly<Required<ManualGeneratorConfig>>;
}>;

const SOURCE_GAME = 'manual-generator.source.game-data';
const SOURCE_SETTING = 'manual-generator.source.current-setting';
const SOURCE_RULE = 'manual-generator.source.steady-state-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawDomainConfig(raw: Record<string, unknown>): Partial<ManualGeneratorConfig> {
  if (isRecord(raw.manualGenerator)) return raw.manualGenerator;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.manualGenerator)) return raw.nodeData.manualGenerator;
  return {};
}

export function normalizeManualGeneratorProviderConfig(raw: unknown): ManualGeneratorCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Manual Generator Provider requires an object config');
  return Object.freeze({
    manualGenerator: Object.freeze(normalizeManualGeneratorConfig(rawDomainConfig(raw))),
  });
}

function registerUnits(session: CalculationSession): void {
  const units = session.semantics.units;
  if (!units.has('person/process')) {
    units.register({
      id: 'person/process',
      symbol: '人/台',
      dimension: { entity: 1, instance: -1 },
      scale: 1,
    });
  }
  if (!units.has('second/cycle/process')) {
    units.register({
      id: 'second/cycle/process',
      symbol: '秒/周期·台',
      dimension: { time: 1, instance: -1 },
      scale: 1 / MANUAL_GENERATOR_CYCLE_SECONDS,
    });
  }
  if (!units.has('kilojoule/cycle/process')) {
    units.register({
      id: 'kilojoule/cycle/process',
      symbol: 'kJ/周期·台',
      dimension: { energy: 1, time: -1, instance: -1 },
      scale: 1,
    });
  }
  if (!units.has('kilojoule/cycle/watt')) {
    units.register({
      id: 'kilojoule/cycle/watt',
      symbol: 'kJ/周期·W',
      dimension: { energy: 1, time: -1, power: -1 },
      scale: 1,
    });
  }
}

function evaluateManualGeneratorProvider(
  context: ProcessCalculationContext<ManualGeneratorCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== MANUAL_GENERATOR_ID || context.identity.processId !== MANUAL_GENERATOR_PROCESS_ID) {
    throw new Error('Manual Generator Provider identity does not match the manual generator');
  }
  const stats = manualGeneratorStats(context.config.manualGenerator);
  const session = new CalculationSession(MANUAL_GENERATOR_CALCULATION_PROVIDER_ID);
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前运行设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '长期稳态发电规则', kind: 'model-rule' });

  const bindings: Record<string, CalculationBinding> = {};
  const metrics: CalculatedQuantity[] = [];
  const direct = (
    id: string,
    label: string,
    unitId: string,
    value: number,
    sourceId: string,
    kind: 'fact' | 'setting' = 'fact',
  ): string => {
    session.registerMetric({ id, label, unitId, kind });
    const exact = quantity(value, session.semantics.units.get(unitId));
    bindings[id] = fact(id, exact, sourceId);
    metrics.push(session.direct(id, exact, sourceId));
    return id;
  };
  const formula = (
    id: string,
    label: string,
    unitId: string,
    expression: Expression,
    digits = 2,
  ): CalculatedQuantity => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    session.formulas.register({
      id: `formula.${id}`,
      metricId: id,
      expression,
      outputUnitId: unitId,
      displayRounding: nearest(digits, `显示保留 ${digits} 位小数`),
      ruleSourceId: SOURCE_RULE,
    });
    const trace = session.engine.evaluateFormula(`formula.${id}`, { values: bindings });
    const result = session.fromTrace(trace);
    bindings[id] = derived(trace);
    metrics.push(result);
    return result;
  };

  const utilization = direct(
    'manual-generator.utilization',
    '长期运行率',
    'scalar',
    stats.utilization,
    SOURCE_SETTING,
    'setting',
  );
  const nameplatePower = direct(
    'manual-generator.nameplate-power',
    '运行时固定发电功率',
    'watt/process',
    MANUAL_GENERATOR_POWER_W,
    SOURCE_GAME,
  );
  const fullCycleLabor = direct(
    'manual-generator.full-cycle-labor',
    '满负荷每周期人工时间',
    'second/cycle/process',
    MANUAL_GENERATOR_CYCLE_SECONDS,
    SOURCE_GAME,
  );
  const fullCycleDuplicants = direct(
    'manual-generator.full-cycle-duplicants',
    '满负荷平均占用人数',
    'person/process',
    1,
    SOURCE_GAME,
  );
  const wattCycleEnergy = direct(
    'manual-generator.watt-cycle-energy',
    '每瓦每周期对应电量',
    'kilojoule/cycle/watt',
    MANUAL_GENERATOR_CYCLE_SECONDS / 1000,
    SOURCE_GAME,
  );

  const averagePower = formula(
    'manual-generator.average-power',
    '每台长期平均发电功率',
    'watt/process',
    multiply(input(nameplatePower), input(utilization)),
  );
  const averageDuplicants = formula(
    'manual-generator.average-duplicants',
    '每台长期平均占用人数',
    'person/process',
    multiply(input(fullCycleDuplicants), input(utilization)),
  );
  const laborSeconds = formula(
    'manual-generator.labor-seconds-per-cycle',
    '每台每周期人工时间',
    'second/cycle/process',
    multiply(input(fullCycleLabor), input(utilization)),
  );
  const energy = formula(
    'manual-generator.energy-per-cycle',
    '每台每周期发电量',
    'kilojoule/cycle/process',
    multiply(input(averagePower.key), input(wattCycleEnergy)),
  );

  const expected = [
    [averagePower, stats.averagePowerW, 'watt/process', 'average power'],
    [averageDuplicants, stats.averageDuplicants, 'person/process', 'average duplicants'],
    [laborSeconds, stats.laborSecondsPerCycle, 'second/cycle/process', 'labor time'],
    [energy, stats.energyKJPerCycle, 'kilojoule/cycle/process', 'cycle energy'],
  ] as const;
  for (const [calculated, value, unitId, label] of expected) {
    if (calculated.exact.kind !== 'quantity' || !quantitiesNear(
      calculated.exact,
      quantity(value, session.semantics.units.get(unitId)),
    )) {
      throw new Error(`Manual Generator Provider ${label} no longer matches manualGeneratorStats`);
    }
  }

  const builder = new ProcessCalculationBundleBuilder({
    providerId: MANUAL_GENERATOR_CALCULATION_PROVIDER_ID,
    providerVersion: MANUAL_GENERATOR_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: MANUAL_GENERATOR_CALCULATION_PROVIDER_ID,
      providerVersion: MANUAL_GENERATOR_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  metrics.forEach((metric) => builder.metric(metric));
  builder.diagnostic({
    level: 'info',
    code: 'manual-generator-native-summary',
    message: `长期运行率 ${Math.round(stats.utilization * 10000) / 100}%，每台平均 ${stats.averagePowerW}W。`,
  });
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  utilization: number,
): ProviderScenario<ManualGeneratorCalculationProviderConfig> {
  return Object.freeze({
    scenarioId,
    label,
    config: normalizeManualGeneratorProviderConfig({ manualGenerator: { utilization } }),
  });
}

function providerScenarios(
  _identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<ManualGeneratorCalculationProviderConfig>[] {
  const current = isRecord(baseConfig)
    ? normalizeManualGeneratorProviderConfig(baseConfig).manualGenerator.utilization
    : DEFAULT_MANUAL_GENERATOR_CONFIG.utilization;
  return Object.freeze([
    scenario('current', '当前运行率', current),
    scenario('stopped', '停机', 0),
    scenario('quarter', '运行率 25%', 0.25),
    scenario('half', '运行率 50%', 0.5),
    scenario('full', '满负荷运行', 1),
  ]);
}

export const manualGeneratorCalculationProvider: CalculationProvider<ManualGeneratorCalculationProviderConfig> = Object.freeze({
  id: MANUAL_GENERATOR_CALCULATION_PROVIDER_ID,
  version: MANUAL_GENERATOR_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '人力发电机长期稳态',
    owner: 'calculation-provider/manual-generator',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeManualGeneratorProviderConfig,
  evaluate: evaluateManualGeneratorProvider,
  scenarios: providerScenarios,
});
