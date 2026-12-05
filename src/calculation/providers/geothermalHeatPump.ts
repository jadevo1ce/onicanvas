import { nameOf } from '../../data/database';
import {
  DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG,
  GEOTHERMAL_BATCH_CAPACITY_KG,
  GEOTHERMAL_CONTROLLER_VENTING_SECONDS,
  GEOTHERMAL_HEAT_PUMP_ID,
  GEOTHERMAL_INPUT_PIPE_LIMIT_KG_S,
  GEOTHERMAL_PASSTHROUGH_RATIO,
  GEOTHERMAL_TEMP_DELTA_C,
  GEOTHERMAL_VENT_EMISSION_KG_S,
  GEOTHERMAL_VENT_PRESSURE_LIMIT_KG,
  geothermalHeatPumpNodeModel,
  normalizeGeothermalHeatPumpNodeConfig,
} from '../../data/geothermalHeatPumpModel';
import { quantity, quantitiesNear } from '../../explain/core';
import type { GeothermalHeatPumpNodeConfig } from '../../types';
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

export const GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_ID = 'geothermal-heat-pump';
export const GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_VERSION = 2;

type GeothermalProviderConfig = Readonly<{
  geothermalHeatPump: ReturnType<typeof normalizeGeothermalHeatPumpNodeConfig>;
}>;

const SOURCE_GAME = 'geothermal-heat-pump.source.decompiled-game-data';
const SOURCE_SETTING = 'geothermal-heat-pump.source.current-setting';
const SOURCE_RULE = 'geothermal-heat-pump.source.vent-throughput-estimate';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawConfig(raw: Record<string, unknown>): GeothermalHeatPumpNodeConfig {
  if (isRecord(raw.geothermalHeatPump)) return raw.geothermalHeatPump;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.geothermalHeatPump)) {
    return raw.nodeData.geothermalHeatPump;
  }
  return {};
}

function normalizeConfig(raw: unknown): GeothermalProviderConfig {
  if (!isRecord(raw)) throw new Error('Geothermal Heat Pump Provider requires an object config');
  return Object.freeze({
    geothermalHeatPump: Object.freeze(normalizeGeothermalHeatPumpNodeConfig(rawConfig(raw))),
  });
}

function evaluateGeothermalHeatPump(
  context: ProcessCalculationContext<GeothermalProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== GEOTHERMAL_HEAT_PUMP_ID) {
    throw new Error('Geothermal Heat Pump Provider identity does not match GeothermalControllerEntity');
  }
  const model = geothermalHeatPumpNodeModel(context.config.geothermalHeatPump);
  const session = new CalculationSession(GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '当前游戏反编译数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前入口与排气口设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '排气口随机分流长期估算', kind: 'model-rule' });

  const builder = new ProcessCalculationBundleBuilder({
    providerId: GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_ID,
    providerVersion: GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_ID,
      providerVersion: GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
    }),
    normalizedConfig: context.config,
    session,
  });

  const metric = (
    id: string,
    label: string,
    unitId: string,
    value: number,
    sourceId = SOURCE_GAME,
  ) => {
    session.registerMetric({
      id,
      label,
      unitId,
      kind: sourceId === SOURCE_SETTING ? 'setting' : sourceId === SOURCE_RULE ? 'result' : 'fact',
    });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    builder.metric(calculated);
    return calculated;
  };

  metric('geothermal.batch-capacity', '单批入口容量', 'kg', GEOTHERMAL_BATCH_CAPACITY_KG);
  metric('geothermal.passthrough', '入口保留比例', 'scalar', GEOTHERMAL_PASSTHROUGH_RATIO);
  metric('geothermal.pipe-limit', '三条液体管总上限', 'g/second/process', GEOTHERMAL_INPUT_PIPE_LIMIT_KG_S * 1000);
  metric('geothermal.controller-venting', '控制器排放阶段', 'second', GEOTHERMAL_CONTROLLER_VENTING_SECONDS);
  metric('geothermal.vent-rate', '单个排气口流体排放速度', 'g/second/process', GEOTHERMAL_VENT_EMISSION_KG_S * 1000);
  metric('geothermal.vent-pressure', '排气口压力上限', 'kg', GEOTHERMAL_VENT_PRESSURE_LIMIT_KG);
  metric('geothermal.temperature-delta', '低温与高温区温差', 'celsius', GEOTHERMAL_TEMP_DELTA_C);
  metric(
    'geothermal.vent-count',
    '已连接排气口',
    'scalar',
    model.meta.ventCount,
    SOURCE_SETTING,
  );
  metric(
    'geothermal.input-temperature',
    '混合入口温度',
    'celsius',
    model.meta.inputTemperatureC,
    SOURCE_SETTING,
  );
  metric(
    'geothermal.output-temperature',
    '排放温度',
    'celsius',
    model.meta.outputTemperatureC,
    SOURCE_GAME,
  );
  metric(
    'geothermal.batch-period',
    '长期估算批次周期',
    'second',
    model.meta.batchPeriodSeconds,
    SOURCE_RULE,
  );

  const sourcePorts = [
    ...model.inputs.map((port, index) => ({ direction: 'input' as const, port, index })),
    ...model.outputs.map((port, index) => ({ direction: 'output' as const, port, index })),
  ];
  const explained = sourcePorts.map(({ direction, port, index }) => {
    const key = `geothermal.port.${direction}.${port.materialId}.${index}`;
    const solverCoefficient = metric(
      `${key}.solver`,
      `${nameOf(port.materialId)}${direction === 'input' ? '输入' : '输出'}系数`,
      'g/second/process',
      port.rate,
      SOURCE_RULE,
    );
    const expected = quantity(port.rate, session.semantics.units.get('g/second/process'));
    if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error('Geothermal Heat Pump Provider no longer matches geothermalHeatPumpNodeModel');
    }
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${key}.player`,
      label: `${nameOf(port.materialId)}每座${direction === 'input' ? '输入' : '输出'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);
    const result = createExplainedPort({
      portKey: `geothermal-heat-pump/${direction}/${port.materialId}/${index}`,
      direction,
      materialId: port.materialId,
      playerValue,
      solverCoefficient,
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel),
        digits: 3,
      },
      session,
    });
    builder.visiblePort(result);
    return result;
  });

  builder.recipe(
    context.identity.processId,
    `${model.meta.ventCount} 个排气口 · ${model.meta.inputTemperatureC.toFixed(2)}°C 入口`,
    explained,
  );
  return builder.build();
}

export const geothermalHeatPumpCalculationProvider: CalculationProvider<GeothermalProviderConfig> =
  Object.freeze({
    id: GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_ID,
    version: GEOTHERMAL_HEAT_PUMP_CALCULATION_PROVIDER_VERSION,
    manifest: Object.freeze({
      label: '地热热泵',
      owner: 'calculation-provider/geothermal-heat-pump',
      maturity: 'native',
      evidencePolicy: Object.freeze({ mode: 'native-only' }),
    }),
    normalize: normalizeConfig,
    evaluate: evaluateGeothermalHeatPump,
    scenarios(_identity: ProcessIdentity, baseConfig?: unknown) {
      const base = normalizeConfig(baseConfig);
      const scenarios: ProviderScenario<GeothermalProviderConfig>[] = [1, 2, 3].map((ventCount) =>
        Object.freeze({
          scenarioId: `${ventCount}-vents`,
          label: `${ventCount} 个排气口`,
          config: Object.freeze({
            geothermalHeatPump: Object.freeze({
              ...base.geothermalHeatPump,
              ventCount: ventCount as 1 | 2 | 3,
            }),
          }),
        }));
      if (!baseConfig) {
        scenarios[2] = Object.freeze({
          ...scenarios[2],
          config: Object.freeze({
            geothermalHeatPump: Object.freeze(
              normalizeGeothermalHeatPumpNodeConfig(DEFAULT_GEOTHERMAL_HEAT_PUMP_NODE_CONFIG),
            ),
          }),
        });
      }
      return Object.freeze(scenarios);
    },
  });
