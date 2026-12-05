import {
  LIQUID_TEPIDIZER,
  liquidTepidizerNodePorts,
  normalizeLiquidTepidizerNodeConfig,
  type LiquidTepidizerNodePorts,
} from '../../data/heatModel';
import {
  add,
  fact,
  input,
  quantity,
  quantitiesNear,
  type CalculationBinding,
} from '../../explain/core';
import type { LiquidTepidizerNodeConfig } from '../../types';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculationProvider,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderScenario,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const LIQUID_TEPIDIZER_CALCULATION_PROVIDER_ID = 'liquid-tepidizer';
export const LIQUID_TEPIDIZER_CALCULATION_PROVIDER_VERSION = 1;

type LiquidTepidizerProviderConfig = Readonly<{
  liquidTepidizer: Required<LiquidTepidizerNodeConfig>;
}>;

const SOURCE_GAME = 'liquid-tepidizer.source.game-data';
const SOURCE_SETTING = 'liquid-tepidizer.source.current-setting';
const SOURCE_RULE = 'liquid-tepidizer.source.heat-ledger';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawConfig(raw: Record<string, unknown>): LiquidTepidizerNodeConfig {
  if (isRecord(raw.liquidTepidizer)) return raw.liquidTepidizer;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.liquidTepidizer)) return raw.nodeData.liquidTepidizer;
  return {};
}

function normalizeConfig(raw: unknown): LiquidTepidizerProviderConfig {
  if (!isRecord(raw)) throw new Error('Liquid Tepidizer Provider requires an object config');
  return Object.freeze({
    liquidTepidizer: Object.freeze(normalizeLiquidTepidizerNodeConfig(rawConfig(raw))),
  });
}

function evaluateLiquidTepidizer(
  context: ProcessCalculationContext<LiquidTepidizerProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== LIQUID_TEPIDIZER.id) {
    throw new Error('Liquid Tepidizer Provider identity does not match LiquidHeater');
  }
  const ports: LiquidTepidizerNodePorts = liquidTepidizerNodePorts(context.config.liquidTepidizer);
  const session = new CalculationSession(LIQUID_TEPIDIZER_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前功率模式', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '液体加热器热量账', kind: 'model-rule' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: LIQUID_TEPIDIZER_CALCULATION_PROVIDER_ID,
    providerVersion: LIQUID_TEPIDIZER_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: LIQUID_TEPIDIZER_CALCULATION_PROVIDER_ID,
      providerVersion: LIQUID_TEPIDIZER_CALCULATION_PROVIDER_VERSION,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });
  const bindings: Record<string, CalculationBinding> = {};
  const direct = (id: string, label: string, unitId: string, value: number, sourceId = SOURCE_GAME) => {
    session.registerMetric({ id, label, unitId, kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact' });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    bindings[id] = fact(id, calculated.exact, sourceId);
    return id;
  };
  direct(
    'liquid-tepidizer.mode-marker',
    '当前模式功率倍率',
    'scalar',
    ports.meta.config.mode === 'turbo' ? 4000 / 960 : 1,
    SOURCE_SETTING,
  );
  const environmentHeat = direct(
    'liquid-tepidizer.environment-heat',
    '液体获得热量',
    'kDTU/second/process',
    ports.meta.heater.environmentHeatKDTUPerS,
  );
  const buildingHeat = direct(
    'liquid-tepidizer.building-heat',
    '建筑自身发热',
    'kDTU/second/process',
    ports.meta.heater.buildingHeatKDTUPerS,
  );
  session.registerMetric({
    id: 'liquid-tepidizer.total-heat',
    label: '总产热量',
    unitId: 'kDTU/second/process',
    kind: 'result',
  });
  session.formulas.register({
    id: 'formula.liquid-tepidizer.total-heat',
    metricId: 'liquid-tepidizer.total-heat',
    expression: add(input(environmentHeat), input(buildingHeat)),
    outputUnitId: 'kDTU/second/process',
    ruleSourceId: SOURCE_RULE,
  });
  const solverCoefficient = session.fromTrace(session.engine.evaluateFormula(
    'formula.liquid-tepidizer.total-heat',
    { values: bindings },
  ));
  builder.metric(solverCoefficient);
  const expected = quantity(ports.meta.heater.heatKDTUPerS, session.semantics.units.get('kDTU/second/process'));
  if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
    throw new Error('Liquid Tepidizer Provider formula no longer matches liquidTepidizerNodePorts');
  }
  const playerValue = projectPlayerFlowValue({
    session,
    key: 'liquid-tepidizer.total-heat.player',
    label: '每周期总产热量',
    materialId: 'Heat',
    unitLabel: context.identity.unitLabel,
    solverCoefficient,
  });
  builder.metric(playerValue);
  const port = createExplainedPort({
    portKey: 'liquid-tepidizer/output/Heat/total',
    direction: 'output',
    materialId: 'Heat',
    role: 'heat',
    playerValue,
    solverCoefficient,
    display: { mode: 'coefficient', unitId: playerFlowUnitId('Heat', context.identity.unitLabel), digits: 2 },
    session,
  });
  builder.visiblePort(port);
  builder.recipe(context.identity.processId, '液体加热器热量账', [port]);
  return builder.build();
}

export const liquidTepidizerCalculationProvider: CalculationProvider<LiquidTepidizerProviderConfig> = Object.freeze({
  id: LIQUID_TEPIDIZER_CALCULATION_PROVIDER_ID,
  version: LIQUID_TEPIDIZER_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '液体加热器',
    owner: 'calculation-provider/liquid-tepidizer',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeConfig,
  evaluate: evaluateLiquidTepidizer,
  scenarios(_identity: ProcessIdentity, baseConfig?: unknown) {
    const base = normalizeConfig(baseConfig);
    const scenarios: ProviderScenario<LiquidTepidizerProviderConfig>[] = ['normal', 'turbo'].map((mode) => Object.freeze({
      scenarioId: `mode-${mode}`,
      label: mode === 'normal' ? '常规模式' : '高功率模式',
      config: Object.freeze({ liquidTepidizer: Object.freeze({ mode: mode as 'normal' | 'turbo' }) }),
    }));
    if (!base.liquidTepidizer) return Object.freeze([]);
    return Object.freeze(scenarios);
  },
});
