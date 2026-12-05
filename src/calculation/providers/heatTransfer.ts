import { nameOf } from '../../data/database';
import {
  AQUATUNER,
  COMMON_AQUATUNER_COOLANTS,
  THERMO_REGULATOR,
  THERMO_REGULATOR_GASES,
  heatTransferNodePorts,
  isThermalConditionerEntityId,
  normalizeHeatTransferNodeConfig,
  thermalConditionerSpec,
} from '../../data/heatModel';
import {
  constant,
  derived,
  divide,
  fact,
  input,
  maximum,
  minimum,
  multiply,
  quantity,
  quantitiesNear,
  subtract,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import type { HeatTransferNodeConfig } from '../../types';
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

export const HEAT_TRANSFER_CALCULATION_PROVIDER_ID = 'heat-transfer';
export const HEAT_TRANSFER_CALCULATION_PROVIDER_VERSION = 2;

type HeatTransferProviderConfig = Readonly<{
  entityId: typeof AQUATUNER.id | typeof THERMO_REGULATOR.id;
  heatTransfer: Required<HeatTransferNodeConfig>;
}>;

const SOURCE_GAME = 'heat-transfer.source.game-data';
const SOURCE_SETTING = 'heat-transfer.source.current-setting';
const SOURCE_RULE = 'heat-transfer.source.sensible-heat-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawConfig(raw: Record<string, unknown>): HeatTransferNodeConfig {
  if (isRecord(raw.heatTransfer)) return raw.heatTransfer;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.heatTransfer)) return raw.nodeData.heatTransfer;
  return {};
}

function rawEntityId(raw: Record<string, unknown>): string {
  if (typeof raw.entityId === 'string') return raw.entityId;
  if (isRecord(raw.process) && isRecord(raw.process.identity)
    && typeof raw.process.identity.entityId === 'string') return raw.process.identity.entityId;
  return AQUATUNER.id;
}

function normalizeConfig(raw: unknown): HeatTransferProviderConfig {
  if (!isRecord(raw)) throw new Error('Heat Transfer Provider requires an object config');
  const entityId = rawEntityId(raw);
  if (!isThermalConditionerEntityId(entityId)) {
    throw new Error(`Heat Transfer Provider does not support ${entityId}`);
  }
  return Object.freeze({
    entityId,
    heatTransfer: Object.freeze(normalizeHeatTransferNodeConfig(rawConfig(raw), entityId)),
  });
}

function normalizeForEntity(
  entityId: typeof AQUATUNER.id | typeof THERMO_REGULATOR.id,
  heatTransfer: HeatTransferNodeConfig,
): HeatTransferProviderConfig {
  return Object.freeze({
    entityId,
    heatTransfer: Object.freeze(normalizeHeatTransferNodeConfig(heatTransfer, entityId)),
  });
}

function registerUnits(session: CalculationSession): void {
  const register = (id: string, symbol: string, dimension: Record<string, number>, scale: number) => {
    if (!session.semantics.units.has(id)) session.semantics.units.register({ id, symbol, dimension, scale });
  };
  register('heat-transfer/kg/second/process', 'kg/s·台', { mass: 1, time: -1, instance: -1 }, 1);
  register('heat-transfer/kDTU/kg/celsius', 'kDTU/(kg·°C)', { heat: 1, mass: -1, temperature: -1 }, 1);
  register('heat-transfer/celsius-delta', '°C', { temperature: 1 }, 1);
}

function evaluateHeatTransfer(context: ProcessCalculationContext<HeatTransferProviderConfig>): ProcessCalculationBundle {
  if (!isThermalConditionerEntityId(context.identity.entityId)
    || context.config.entityId !== context.identity.entityId) {
    throw new Error('Heat Transfer Provider identity does not match its thermal conditioner config');
  }
  const spec = thermalConditionerSpec(context.identity.entityId);
  const model = heatTransferNodePorts(context.config.heatTransfer, spec.entityId);
  const session = new CalculationSession(HEAT_TRANSFER_CALCULATION_PROVIDER_ID);
  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前传热工质设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '显热搬运公式', kind: 'model-rule' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: HEAT_TRANSFER_CALCULATION_PROVIDER_ID,
    providerVersion: HEAT_TRANSFER_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: HEAT_TRANSFER_CALCULATION_PROVIDER_ID,
      providerVersion: HEAT_TRANSFER_CALCULATION_PROVIDER_VERSION,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });

  const bindings: Record<string, CalculationBinding> = {};
  const direct = (id: string, label: string, unitId: string, value: number, sourceId: string) => {
    session.registerMetric({ id, label, unitId, kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact' });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    bindings[id] = fact(id, calculated.exact, sourceId);
    return id;
  };
  const formula = (id: string, label: string, unitId: string, expression: Expression) => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    const formulaId = `formula.${id}`;
    session.formulas.register({ id: formulaId, metricId: id, expression, outputUnitId: unitId, ruleSourceId: SOURCE_RULE });
    const trace = session.engine.evaluateFormula(formulaId, { values: bindings });
    const calculated = session.fromTrace(trace);
    bindings[id] = derived(trace);
    builder.metric(calculated);
    return calculated;
  };
  const flow = direct(
    'heat-transfer.coolant-flow',
    `${nameOf(model.meta.config.coolantId)}流量`,
    'heat-transfer/kg/second/process',
    model.meta.config.flowKgS,
    SOURCE_SETTING,
  );
  const specificHeat = direct(
    'heat-transfer.specific-heat',
    `${nameOf(model.meta.config.coolantId)}比热容`,
    'heat-transfer/kDTU/kg/celsius',
    model.meta.coolant.specificHeatCapacity,
    SOURCE_GAME,
  );
  const nameplateDelta = direct(
    'heat-transfer.temperature-delta',
    '铭牌降温幅度',
    'heat-transfer/celsius-delta',
    spec.temperatureDeltaC,
    SOURCE_GAME,
  );
  const inputTemperature = direct(
    'heat-transfer.input-temperature',
    '入口温度',
    'celsius',
    model.meta.config.inputTemperatureC,
    SOURCE_SETTING,
  );
  const minimumOutput = direct(
    'heat-transfer.minimum-output-temperature',
    '最低输出温度',
    'celsius',
    spec.minimumOutputTemperatureK - 273.15,
    SOURCE_GAME,
  );
  const availableDelta = formula(
    'heat-transfer.available-temperature-delta',
    '距离最低输出温度的温差',
    'heat-transfer/celsius-delta',
    subtract(input(inputTemperature), input(minimumOutput)),
  );
  const effectiveDelta = formula(
    'heat-transfer.effective-temperature-delta',
    '实际降温幅度',
    'heat-transfer/celsius-delta',
    minimum(
      input(nameplateDelta),
      maximum(
        constant(quantity(0, session.semantics.units.get('heat-transfer/celsius-delta')), { visible: false }),
        input(availableDelta.key),
      ),
    ),
  );
  formula(
    'heat-transfer.output-temperature',
    '输出温度',
    'celsius',
    subtract(input(inputTemperature), input(effectiveDelta.key)),
  );
  const heatMoved = formula(
    'heat-transfer.heat-moved',
    '每台搬运热量',
    'kDTU/second/process',
    multiply(input(flow), input(specificHeat), input(effectiveDelta.key)),
  );
  const expected = quantity(model.meta.heatMovedKDTUPerS, session.semantics.units.get('kDTU/second/process'));
  if (heatMoved.exact.kind !== 'quantity' || !quantitiesNear(heatMoved.exact, expected)) {
    throw new Error('Heat Transfer Provider formula no longer matches heatTransferNodePorts');
  }
  const maxFlow = direct(
    'heat-transfer.max-flow',
    '满管流量',
    'heat-transfer/kg/second/process',
    spec.maxFlowKgS,
    SOURCE_GAME,
  );
  const fullPower = direct(
    'heat-transfer.full-power',
    '满管耗电功率',
    'watt/process',
    spec.powerW,
    SOURCE_GAME,
  );
  const activeFraction = formula(
    'heat-transfer.active-fraction',
    '设备活跃占比',
    'scalar',
    model.meta.config.packetMode === 'continuous'
      ? constant(quantity(model.meta.config.flowKgS > 0 ? 1 : 0, session.semantics.units.get('scalar')))
      : divide(input(flow), input(maxFlow)),
  );
  formula(
    'heat-transfer.power',
    '当前耗电功率',
    'watt/process',
    multiply(input(activeFraction.key), input(fullPower)),
  );

  const ports = (['input', 'output'] as const).map((direction) => {
    const playerValue = projectPlayerFlowValue({
      session,
      key: `heat-transfer.${direction}.player`,
      label: direction === 'input' ? '冷端每周期吸收热量' : '热端每周期释放热量',
      materialId: 'Heat',
      unitLabel: context.identity.unitLabel,
      solverCoefficient: heatMoved,
    });
    builder.metric(playerValue);
    const port = createExplainedPort({
      portKey: `heat-transfer/${direction}/Heat/moved`,
      direction,
      materialId: 'Heat',
      role: 'heat',
      playerValue,
      solverCoefficient: heatMoved,
      display: { mode: 'coefficient', unitId: playerFlowUnitId('Heat', context.identity.unitLabel), digits: 2 },
      session,
    });
    builder.visiblePort(port);
    return port;
  });
  builder.recipe(context.identity.processId, `${nameOf(context.identity.entityId)}热量搬运`, ports);
  return builder.build();
}

export const heatTransferCalculationProvider: CalculationProvider<HeatTransferProviderConfig> = Object.freeze({
  id: HEAT_TRANSFER_CALCULATION_PROVIDER_ID,
  version: HEAT_TRANSFER_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '温控器热量搬运',
    owner: 'calculation-provider/heat-transfer',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeConfig,
  evaluate: evaluateHeatTransfer,
  scenarios(identity: ProcessIdentity, _baseConfig?: unknown) {
    if (!isThermalConditionerEntityId(identity.entityId)) return Object.freeze([]);
    const entityId = identity.entityId;
    const spec = thermalConditionerSpec(entityId);
    const fluids = entityId === THERMO_REGULATOR.id
      ? THERMO_REGULATOR_GASES
      : COMMON_AQUATUNER_COOLANTS;
    const scenarios: ProviderScenario<HeatTransferProviderConfig>[] = [
      ...fluids.map((coolantId) => Object.freeze({
        scenarioId: `coolant-${coolantId}`,
        label: `${nameOf(coolantId)}满管`,
        config: normalizeForEntity(entityId, {
          coolantId,
          flowKgS: spec.maxFlowKgS,
          heatMode: 'normal',
        }),
      })),
      Object.freeze({
        scenarioId: 'zero-flow',
        label: `${nameOf(spec.defaultCoolantId)}零流量边界`,
        config: normalizeForEntity(entityId, {
          coolantId: spec.defaultCoolantId,
          flowKgS: 0,
          heatMode: 'normal',
        }),
      }),
      Object.freeze({
        scenarioId: 'half-flow',
        label: `${nameOf(spec.defaultCoolantId)}半管流量`,
        config: normalizeForEntity(entityId, {
          coolantId: spec.defaultCoolantId,
          flowKgS: spec.maxFlowKgS / 2,
          heatMode: 'normal',
        }),
      }),
      ...(entityId === THERMO_REGULATOR.id ? [
        Object.freeze({
          scenarioId: 'hydrogen-half-flow-continuous',
          label: '氢气半管连续小包',
          config: normalizeForEntity(THERMO_REGULATOR.id, {
            coolantId: 'Hydrogen',
            flowKgS: 0.5,
            packetMode: 'continuous',
            heatMode: 'normal',
          }),
        }),
        Object.freeze({
          scenarioId: 'hydrogen-one-kelvin-clamp',
          label: '氢气 1 K 下限',
          config: normalizeForEntity(THERMO_REGULATOR.id, {
            coolantId: 'Hydrogen',
            flowKgS: 1,
            inputTemperatureC: -270,
            heatMode: 'normal',
          }),
        }),
      ] : []),
    ];
    return Object.freeze(scenarios);
  },
});
