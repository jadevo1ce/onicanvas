import { nameOf } from '../../data/database';
import {
  DEFAULT_FARM_STATION_CONFIG,
  FARM_STATION_BASE_CRAFT_SECONDS,
  FARM_STATION_ENTITY_ID,
  FARM_STATION_LIGHT_BONUS,
  FARM_STATION_MACHINERY_BONUS_PER_POINT,
  FARM_STATION_PROCESS_ID,
  farmStationPorts,
  farmStationStats,
  normalizeFarmStationConfig,
  type NormalizedFarmStationNodeConfig,
} from '../../data/farmStationModel';
import {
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
  type Expression,
} from '../../explain/core';
import type { FarmStationNodeConfig } from '../../types';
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

export const FARM_STATION_CALCULATION_PROVIDER_ID = 'farm-station';
export const FARM_STATION_CALCULATION_PROVIDER_VERSION = 2;

export type FarmStationCalculationProviderConfig = Readonly<{
  farmStation: Readonly<NormalizedFarmStationNodeConfig>;
}>;

const SOURCE_GAME = 'farm-station.source.game-data';
const SOURCE_SETTING = 'farm-station.source.current-setting';
const SOURCE_RULE = 'farm-station.source.work-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawDomainConfig(raw: Record<string, unknown>): Partial<FarmStationNodeConfig> {
  if (isRecord(raw.farmStation)) return raw.farmStation;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.farmStation)) return raw.nodeData.farmStation;
  return {};
}

export function normalizeFarmStationProviderConfig(raw: unknown): FarmStationCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Farm Station Provider requires an object config');
  return Object.freeze({ farmStation: Object.freeze(normalizeFarmStationConfig(rawDomainConfig(raw))) });
}

function evaluateFarmStationProvider(
  context: ProcessCalculationContext<FarmStationCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== FARM_STATION_ENTITY_ID) {
    throw new Error('Farm Station Provider identity does not match the agricultural station');
  }
  const stats = farmStationStats(context.config.farmStation);
  const ports = farmStationPorts(context.config.farmStation);
  const session = new CalculationSession(FARM_STATION_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前制作设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '复制人工作速度规则', kind: 'model-rule' });
  if (!session.semantics.units.has('item/cycle/process')) {
    session.semantics.units.register({
      id: 'item/cycle/process',
      symbol: '份/周期·台',
      dimension: { event: 1, time: -1, instance: -1 },
      scale: 1,
    });
  }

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
    const trace = session.engine.evaluateFormula(`formula.${id}`, { values: bindings });
    const calculated = session.fromTrace(trace);
    bindings[id] = derived(trace);
    metrics.push(calculated);
    return calculated;
  };

  const machinery = bind('farm-station.machinery', '制作者机械属性', 'scalar', stats.makerMachinery, SOURCE_SETTING);
  const machineryBonus = bind('farm-station.machinery-bonus', '每点机械属性工作速度加成', 'scalar', FARM_STATION_MACHINERY_BONUS_PER_POINT, SOURCE_GAME);
  const lightBonus = bind('farm-station.light-bonus', '当前明亮工作区加成', 'scalar', stats.makerLit ? FARM_STATION_LIGHT_BONUS : 0, SOURCE_SETTING);
  const workSpeed = formula(
    'farm-station.work-speed',
    '当前制作工作速度倍率',
    'scalar',
    add(
      multiply(input(machinery), input(machineryBonus)),
      input(lightBonus),
      { kind: 'constant', quantity: quantity(1, session.semantics.units.get('scalar')), visible: false },
    ),
  );
  const baseSeconds = bind('farm-station.base-craft-seconds', '基础制作时间', 'second', FARM_STATION_BASE_CRAFT_SECONDS, SOURCE_GAME);
  const craftSeconds = formula(
    'farm-station.craft-seconds',
    '当前每份微肥制作时间',
    'second',
    divide(input(baseSeconds), input(workSpeed.key)),
    2,
  );
  const baseItems = bind(
    'farm-station.base-items-per-cycle',
    '基础每周期制作份数',
    'item/cycle/process',
    600 / FARM_STATION_BASE_CRAFT_SECONDS,
    SOURCE_GAME,
  );
  const items = formula(
    'farm-station.items-per-cycle',
    '当前每周期制作份数',
    'item/cycle/process',
    multiply(input(baseItems), input(workSpeed.key)),
    2,
  );
  const baseRate = bind(
    'farm-station.base-mass-rate',
    '基础质量吞吐',
    'g/second/process',
    farmStationStats({ makerMachinery: 0, makerLit: false }).inputRateGs,
    SOURCE_GAME,
  );

  const bundle = new ProcessCalculationBundleBuilder({
    providerId: FARM_STATION_CALCULATION_PROVIDER_ID,
    providerVersion: FARM_STATION_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: FARM_STATION_CALCULATION_PROVIDER_ID,
      providerVersion: FARM_STATION_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  metrics.forEach((metric) => bundle.metric(metric));

  const sourcePorts = [
    ...ports.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...ports.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  const explained = sourcePorts.map(({ port, index, direction }) => {
    const prefix = `farm-station.port.${direction}.${index}`;
    const solverCoefficient = formula(
      `${prefix}.solver`,
      `${nameOf(port.materialId)}基础质量系数`,
      'g/second/process',
      multiply(input(baseRate), input(workSpeed.key)),
      2,
    );
    const expected = quantity(port.rate, session.semantics.units.get('g/second/process'));
    if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error('Farm Station Provider no longer matches farmStationPorts');
    }
    bundle.metric(solverCoefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${prefix}.player`,
      label: `${nameOf(port.materialId)}${direction === 'input' ? '每台消耗' : '每台产出'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    bundle.metric(playerValue);
    const result = createExplainedPort({
      portKey: `farm-station/${direction}/${port.materialId}/material/${index}`,
      direction,
      materialId: port.materialId,
      playerValue,
      solverCoefficient,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel) },
      session,
    });
    bundle.visiblePort(result);
    return result;
  });
  bundle.recipe('farm-station-current-config', context.identity.entityName, explained);
  bundle.diagnostic({
    level: 'info',
    code: 'farm-station-native-summary',
    message: `当前制作时间 ${craftSeconds.display.kind === 'quantity' ? craftSeconds.display.value : stats.craftSeconds} 秒，每周期 ${items.display.kind === 'quantity' ? items.display.value : stats.itemsPerCycle} 份。`,
  });
  return bundle.build();
}

function scenario(
  scenarioId: string,
  label: string,
  farmStation: Partial<FarmStationNodeConfig>,
): ProviderScenario<FarmStationCalculationProviderConfig> {
  return Object.freeze({ scenarioId, label, config: normalizeFarmStationProviderConfig({ farmStation }) });
}

function providerScenarios(
  _identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<FarmStationCalculationProviderConfig>[] {
  const current = isRecord(baseConfig)
    ? normalizeFarmStationProviderConfig(baseConfig).farmStation
    : DEFAULT_FARM_STATION_CONFIG;
  return Object.freeze([
    scenario('current', '当前设置', current),
    scenario('m0-dark', '机械 0 · 无光', { makerMachinery: 0, makerLit: false }),
    scenario('m0-lit', '机械 0 · 有光', { makerMachinery: 0, makerLit: true }),
    scenario('m10-dark', '机械 10 · 无光', { makerMachinery: 10, makerLit: false }),
    scenario('m10-lit', '机械 10 · 有光', { makerMachinery: 10, makerLit: true }),
  ]);
}

export const farmStationCalculationProvider: CalculationProvider<FarmStationCalculationProviderConfig> = Object.freeze({
  id: FARM_STATION_CALCULATION_PROVIDER_ID,
  version: FARM_STATION_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '农业站微肥制作',
    owner: 'calculation-provider/farm-station',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeFarmStationProviderConfig,
  evaluate: evaluateFarmStationProvider,
  scenarios: providerScenarios,
});

export const FARM_STATION_PROVIDER_PROCESS_ID = FARM_STATION_PROCESS_ID;
