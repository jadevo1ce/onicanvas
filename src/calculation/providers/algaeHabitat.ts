import { nameOf } from '../../data/database';
import {
  ALGAE_HABITAT_DIRTY_WATER_STORAGE_KG,
  ALGAE_HABITAT_ID,
  ALGAE_HABITAT_LIT_OXYGEN_MULTIPLIER,
  ALGAE_HABITAT_MIN_OUTPUT_TEMPERATURE_C,
  ALGAE_HABITAT_OXYGEN_G_S,
  ALGAE_HABITAT_PROCESS_ID,
  DEFAULT_ALGAE_HABITAT_CONFIG,
  algaeHabitatPorts,
  normalizeAlgaeHabitatConfig,
} from '../../data/algaeHabitatModel';
import {
  fact,
  input,
  multiply,
  nearest,
  quantity,
  quantitiesNear,
} from '../../explain/core';
import type { AlgaeHabitatConfig } from '../../types';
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

export const ALGAE_HABITAT_CALCULATION_PROVIDER_ID = 'algae-habitat';
export const ALGAE_HABITAT_CALCULATION_PROVIDER_VERSION = 1;

export type AlgaeHabitatCalculationProviderConfig = Readonly<{
  algaeHabitat: Readonly<Required<AlgaeHabitatConfig>>;
}>;

const SOURCE_GAME = 'algae-habitat.source.game-data';
const SOURCE_SETTING = 'algae-habitat.source.current-setting';
const SOURCE_RULE = 'algae-habitat.source.conversion-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawDomainConfig(raw: Record<string, unknown>): Partial<AlgaeHabitatConfig> {
  if (isRecord(raw.algaeHabitat)) return raw.algaeHabitat;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.algaeHabitat)) return raw.nodeData.algaeHabitat;
  return {};
}

export function normalizeAlgaeHabitatProviderConfig(raw: unknown): AlgaeHabitatCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Algae Habitat Provider requires an object config');
  return Object.freeze({
    algaeHabitat: Object.freeze(normalizeAlgaeHabitatConfig(rawDomainConfig(raw))),
  });
}

function evaluateAlgaeHabitatProvider(
  context: ProcessCalculationContext<AlgaeHabitatCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== ALGAE_HABITAT_ID) {
    throw new Error('Algae Habitat Provider identity does not match the selected building');
  }
  const ports = algaeHabitatPorts(context.config.algaeHabitat);
  const session = new CalculationSession(ALGAE_HABITAT_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前藻类箱设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '藻类箱同步转换规则', kind: 'model-rule' });

  const builder = new ProcessCalculationBundleBuilder({
    providerId: ALGAE_HABITAT_CALCULATION_PROVIDER_ID,
    providerVersion: ALGAE_HABITAT_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: ALGAE_HABITAT_CALCULATION_PROVIDER_ID,
      providerVersion: ALGAE_HABITAT_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });

  const baseOxygenMetric = 'algae-habitat.oxygen.base-rate';
  session.registerMetric({ id: baseOxygenMetric, label: '无光基础氧气产量', unitId: 'g/second/process', kind: 'fact' });
  const baseOxygenBinding = fact(
    baseOxygenMetric,
    quantity(ALGAE_HABITAT_OXYGEN_G_S, session.semantics.units.get('g/second/process')),
    SOURCE_GAME,
  );
  const lightMultiplierMetric = 'algae-habitat.oxygen.light-multiplier';
  session.registerMetric({ id: lightMultiplierMetric, label: '当前光照氧气倍率', unitId: 'scalar', kind: 'setting' });
  const lightMultiplierBinding = fact(
    lightMultiplierMetric,
    quantity(ports.meta.config.lit ? ALGAE_HABITAT_LIT_OXYGEN_MULTIPLIER : 1, session.semantics.units.get('scalar')),
    SOURCE_SETTING,
  );

  const sourcePorts = [
    ...ports.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...ports.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  const explained = sourcePorts.map(({ port, index, direction }) => {
    const prefix = `algae-habitat.port.${direction}.${index}`;
    let solverCoefficient: CalculatedQuantity;
    if (direction === 'output' && port.materialId === 'Oxygen') {
      const key = `${prefix}.solver`;
      session.registerMetric({ id: key, label: '氧气基础质量系数', unitId: 'g/second/process', kind: 'result' });
      session.formulas.register({
        id: `formula.${key}`,
        metricId: key,
        expression: multiply(input(baseOxygenMetric), input(lightMultiplierMetric)),
        outputUnitId: 'g/second/process',
        displayRounding: nearest(2, '显示保留 2 位小数'),
        ruleSourceId: SOURCE_RULE,
      });
      solverCoefficient = session.fromTrace(session.engine.evaluateFormula(`formula.${key}`, {
        values: {
          [baseOxygenMetric]: baseOxygenBinding,
          [lightMultiplierMetric]: lightMultiplierBinding,
        },
      }));
    } else {
      const key = `${prefix}.solver`;
      session.registerMetric({
        id: key,
        label: `${nameOf(port.materialId)}固定${direction === 'input' ? '消耗' : '产出'}系数`,
        unitId: 'g/second/process',
        kind: 'fact',
      });
      solverCoefficient = session.direct(
        key,
        quantity(port.rate, session.semantics.units.get('g/second/process')),
        SOURCE_GAME,
      );
    }
    const expected = quantity(port.rate, session.semantics.units.get('g/second/process'));
    if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error('Algae Habitat Provider no longer matches algaeHabitatPorts');
    }
    builder.metric(solverCoefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${prefix}.player`,
      label: `${nameOf(port.materialId)}${direction === 'input' ? '每台消耗' : '每台产出'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);
    const result = createExplainedPort({
      portKey: `algae-habitat/${direction}/${port.materialId}/material/${index}`,
      direction,
      materialId: port.materialId,
      playerValue,
      solverCoefficient,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel) },
      session,
    });
    builder.visiblePort(result);
    return result;
  });

  session.registerMetric({ id: 'algae-habitat.minimum-output-temperature', label: '最低产出温度', unitId: 'celsius', kind: 'fact' });
  const minimumTemperature = session.direct(
    'algae-habitat.minimum-output-temperature',
    quantity(ALGAE_HABITAT_MIN_OUTPUT_TEMPERATURE_C, session.semantics.units.get('celsius')),
    SOURCE_GAME,
  );
  session.registerMetric({ id: 'algae-habitat.dirty-water-storage', label: '污染水内部容量', unitId: 'kg', kind: 'fact' });
  const storage = session.direct(
    'algae-habitat.dirty-water-storage',
    quantity(ALGAE_HABITAT_DIRTY_WATER_STORAGE_KG, session.semantics.units.get('kg')),
    SOURCE_GAME,
  );
  builder.metric(minimumTemperature).metric(storage);
  builder.recipe('algae-habitat-current-config', context.identity.entityName, explained);
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  algaeHabitat: AlgaeHabitatConfig,
): ProviderScenario<AlgaeHabitatCalculationProviderConfig> {
  return Object.freeze({ scenarioId, label, config: normalizeAlgaeHabitatProviderConfig({ algaeHabitat }) });
}

function providerScenarios(
  _identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<AlgaeHabitatCalculationProviderConfig>[] {
  const current = isRecord(baseConfig)
    ? normalizeAlgaeHabitatProviderConfig(baseConfig).algaeHabitat
    : DEFAULT_ALGAE_HABITAT_CONFIG;
  return Object.freeze([
    scenario('current', '当前设置', current),
    scenario('dark-closed', '无光 · 不吸收环境二氧化碳', { lit: false, ambientCO2: false }),
    scenario('lit-closed', '有光 · 不吸收环境二氧化碳', { lit: true, ambientCO2: false }),
    scenario('dark-co2', '无光 · 吸收环境二氧化碳', { lit: false, ambientCO2: true }),
    scenario('lit-co2', '有光 · 吸收环境二氧化碳', { lit: true, ambientCO2: true }),
  ]);
}

export const algaeHabitatCalculationProvider: CalculationProvider<AlgaeHabitatCalculationProviderConfig> = Object.freeze({
  id: ALGAE_HABITAT_CALCULATION_PROVIDER_ID,
  version: ALGAE_HABITAT_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '藻类箱同步转换',
    owner: 'calculation-provider/algae-habitat',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeAlgaeHabitatProviderConfig,
  evaluate: evaluateAlgaeHabitatProvider,
  scenarios: providerScenarios,
});

export const ALGAE_HABITAT_PROVIDER_PROCESS_ID = ALGAE_HABITAT_PROCESS_ID;
