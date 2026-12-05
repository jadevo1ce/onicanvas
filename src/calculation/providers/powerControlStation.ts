import { nameOf } from '../../data/database';
import {
  DEFAULT_POWER_CONTROL_STATION_CONFIG,
  LIT_WORK_SPEED_BONUS,
  MACHINERY_WORK_SPEED_PER_POINT,
  POWER_CONTROL_STATION_BASE_CRAFT_SECONDS,
  POWER_CONTROL_STATION_ENTITY_ID,
  POWER_CONTROL_STATION_REFINED_METAL_IDS,
  POWER_STATION_TOOLS_MATERIAL_ID,
  normalizePowerControlStationConfig,
  powerControlStationProcessId,
  powerControlStationStats,
  type NormalizedPowerControlStationNodeConfig,
} from '../../data/generatorTuneModel';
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
import type { PowerControlStationNodeConfig } from '../../types';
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

export const POWER_CONTROL_STATION_CALCULATION_PROVIDER_ID = 'power-control-station';
export const POWER_CONTROL_STATION_CALCULATION_PROVIDER_VERSION = 2;

export type PowerControlStationCalculationProviderConfig = Readonly<{
  powerControlStation: Readonly<NormalizedPowerControlStationNodeConfig>;
}>;

const SOURCE_GAME = 'power-control-station.source.game-data';
const SOURCE_SETTING = 'power-control-station.source.current-setting';
const SOURCE_RULE = 'power-control-station.source.work-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function materialFromCatalog(raw: Record<string, unknown>): string | undefined {
  if (!isRecord(raw.process) || !Array.isArray(raw.process.inputs)) return undefined;
  const first = raw.process.inputs.find((port) => isRecord(port) && typeof port.materialId === 'string');
  return isRecord(first) && typeof first.materialId === 'string' ? first.materialId : undefined;
}

function rawDomainConfig(raw: Record<string, unknown>): Partial<PowerControlStationNodeConfig> {
  const explicit = isRecord(raw.powerControlStation)
    ? raw.powerControlStation
    : isRecord(raw.nodeData) && isRecord(raw.nodeData.powerControlStation)
      ? raw.nodeData.powerControlStation
      : {};
  return {
    ...explicit,
    materialId: typeof explicit.materialId === 'string' ? explicit.materialId : materialFromCatalog(raw),
  };
}

export function normalizePowerControlStationProviderConfig(raw: unknown): PowerControlStationCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Power Control Station Provider requires an object config');
  return Object.freeze({
    powerControlStation: Object.freeze(normalizePowerControlStationConfig(rawDomainConfig(raw))),
  });
}

function evaluatePowerControlStationProvider(
  context: ProcessCalculationContext<PowerControlStationCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== POWER_CONTROL_STATION_ENTITY_ID) {
    throw new Error('Power Control Station Provider identity does not match the selected station');
  }
  const stats = powerControlStationStats(context.config.powerControlStation);
  const session = new CalculationSession(POWER_CONTROL_STATION_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前制作设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '复制人工作速度规则', kind: 'model-rule' });
  if (!session.semantics.units.has('chip/cycle/process')) {
    session.semantics.units.register({
      id: 'chip/cycle/process',
      symbol: '枚/周期·台',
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

  const machinery = bind('power-control-station.machinery', '制作者机械属性', 'scalar', stats.makerMachinery, SOURCE_SETTING);
  const machineryBonus = bind('power-control-station.machinery-bonus', '每点机械属性工作速度加成', 'scalar', MACHINERY_WORK_SPEED_PER_POINT, SOURCE_GAME);
  const lightBonus = bind('power-control-station.light-bonus', '当前明亮工作区加成', 'scalar', stats.makerLit ? LIT_WORK_SPEED_BONUS : 0, SOURCE_SETTING);
  const workSpeed = formula(
    'power-control-station.work-speed',
    '当前制作工作速度倍率',
    'scalar',
    add(
      multiply(input(machinery), input(machineryBonus)),
      input(lightBonus),
      { kind: 'constant', quantity: quantity(1, session.semantics.units.get('scalar')), visible: false },
    ),
  );
  const baseSeconds = bind(
    'power-control-station.base-craft-seconds',
    '基础制作时间',
    'second',
    POWER_CONTROL_STATION_BASE_CRAFT_SECONDS,
    SOURCE_GAME,
  );
  const craftSeconds = formula(
    'power-control-station.craft-seconds',
    '当前每枚微芯片制作时间',
    'second',
    divide(input(baseSeconds), input(workSpeed.key)),
    2,
  );
  const baseChips = bind(
    'power-control-station.base-chips-per-cycle',
    '基础每周期制作枚数',
    'chip/cycle/process',
    600 / POWER_CONTROL_STATION_BASE_CRAFT_SECONDS,
    SOURCE_GAME,
  );
  const chips = formula(
    'power-control-station.chips-per-cycle',
    '当前每周期制作枚数',
    'chip/cycle/process',
    multiply(input(baseChips), input(workSpeed.key)),
    2,
  );
  const baseRate = bind(
    'power-control-station.base-mass-rate',
    '基础质量吞吐',
    'g/second/process',
    powerControlStationStats({ makerMachinery: 0, makerLit: false }).inputRateGs,
    SOURCE_GAME,
  );

  const bundle = new ProcessCalculationBundleBuilder({
    providerId: POWER_CONTROL_STATION_CALCULATION_PROVIDER_ID,
    providerVersion: POWER_CONTROL_STATION_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: POWER_CONTROL_STATION_CALCULATION_PROVIDER_ID,
      providerVersion: POWER_CONTROL_STATION_CALCULATION_PROVIDER_VERSION,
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

  const portRows = [
    {
      materialId: stats.materialId,
      rate: stats.inputRateGs,
      direction: 'input' as const,
      itemMaterial: undefined,
    },
    {
      materialId: POWER_STATION_TOOLS_MATERIAL_ID,
      rate: stats.outputRateGs,
      direction: 'output' as const,
      itemMaterial: { primaryElementId: stats.materialId, source: 'recipe' as const },
    },
  ];
  const explained = portRows.map((port, index) => {
    const prefix = `power-control-station.port.${port.direction}.${index}`;
    const solverCoefficient = formula(
      `${prefix}.solver`,
      `${nameOf(port.materialId)}基础质量系数`,
      'g/second/process',
      multiply(input(baseRate), input(workSpeed.key)),
      2,
    );
    const expected = quantity(port.rate, session.semantics.units.get('g/second/process'));
    if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error('Power Control Station Provider no longer matches powerControlStationStats');
    }
    bundle.metric(solverCoefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${prefix}.player`,
      label: `${nameOf(port.materialId)}${port.direction === 'input' ? '每台消耗' : '每台产出'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    bundle.metric(playerValue);
    const result = createExplainedPort({
      portKey: `power-control-station/${port.direction}/${port.materialId}/material/${index}`,
      direction: port.direction,
      materialId: port.materialId,
      ...(port.itemMaterial ? { itemMaterial: port.itemMaterial } : {}),
      playerValue,
      solverCoefficient,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel) },
      session,
    });
    bundle.visiblePort(result);
    return result;
  });
  bundle.recipe(
    `power-control-station/${stats.materialId}`,
    `${context.identity.entityName} · 使用${nameOf(stats.materialId)}`,
    explained,
  );
  bundle.diagnostic({
    level: 'info',
    code: 'power-control-station-native-summary',
    message: `当前制作时间 ${craftSeconds.display.kind === 'quantity' ? craftSeconds.display.value : stats.craftSeconds} 秒，每周期 ${chips.display.kind === 'quantity' ? chips.display.value : stats.chipsPerCycle} 枚。`,
  });
  return bundle.build();
}

function scenario(
  scenarioId: string,
  label: string,
  config: Partial<PowerControlStationNodeConfig>,
): ProviderScenario<PowerControlStationCalculationProviderConfig> {
  return Object.freeze({ scenarioId, label, config: normalizePowerControlStationProviderConfig({ powerControlStation: config }) });
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<PowerControlStationCalculationProviderConfig>[] {
  let current: NormalizedPowerControlStationNodeConfig;
  if (isRecord(baseConfig)) {
    current = normalizePowerControlStationProviderConfig(baseConfig).powerControlStation as NormalizedPowerControlStationNodeConfig;
  } else {
    const materialId = identity.processId.startsWith('b:PowerControlStation:')
      ? identity.processId.slice('b:PowerControlStation:'.length)
      : DEFAULT_POWER_CONTROL_STATION_CONFIG.materialId;
    current = normalizePowerControlStationConfig({ ...DEFAULT_POWER_CONTROL_STATION_CONFIG, materialId });
  }
  return Object.freeze([
    scenario('current', '当前设置', current),
    scenario('m0-dark', '机械 0 · 无光', { ...current, makerMachinery: 0, makerLit: false }),
    scenario('m0-lit', '机械 0 · 有光', { ...current, makerMachinery: 0, makerLit: true }),
    scenario('m20-dark', '机械 20 · 无光', { ...current, makerMachinery: 20, makerLit: false }),
    scenario('m20-lit', '机械 20 · 有光', { ...current, makerMachinery: 20, makerLit: true }),
  ]);
}

export const powerControlStationCalculationProvider: CalculationProvider<PowerControlStationCalculationProviderConfig> = Object.freeze({
  id: POWER_CONTROL_STATION_CALCULATION_PROVIDER_ID,
  version: POWER_CONTROL_STATION_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '电控站微芯片制作',
    owner: 'calculation-provider/power-control-station',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizePowerControlStationProviderConfig,
  evaluate: evaluatePowerControlStationProvider,
  scenarios: providerScenarios,
});

export const POWER_CONTROL_STATION_PROVIDER_PROCESS_IDS = Object.freeze(
  POWER_CONTROL_STATION_REFINED_METAL_IDS.map(powerControlStationProcessId),
);
