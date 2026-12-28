import { nameOf } from '../../data/database';
import {
  DEFAULT_ICE_MACHINE_NODE_CONFIG,
  ICE_MACHINE_EXHAUST_HEAT_KDTU_S,
  ICE_MACHINE_FREEZE_TEMPERATURE_C,
  ICE_MACHINE_HEAT_REMOVAL_KDTU_S,
  ICE_MACHINE_ID,
  ICE_MACHINE_OUTPUT_STORAGE_KG,
  ICE_MACHINE_POWER_W,
  ICE_MACHINE_PROCESS_ID,
  ICE_MACHINE_SELF_HEAT_KDTU_S,
  ICE_MACHINE_TARGET_TEMPERATURE_C,
  ICE_MACHINE_WATER_STORAGE_KG,
  iceMachineNodePorts,
  normalizeIceMachineNodeConfig,
} from '../../data/iceMachineModel';
import { add, derived, fact, input, quantity, quantitiesNear, subtract,
  type CalculationBinding, type Expression } from '../../explain/core';
import type { IceMachineNodeConfig } from '../../types';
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
  type ProviderCapability,
  type ProviderScenario,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue, solverFlowUnitId } from './playerFlow';

export const ICE_MACHINE_CALCULATION_PROVIDER_ID = 'ice-machine';
export const ICE_MACHINE_CALCULATION_PROVIDER_VERSION = 2;

export type IceMachineCalculationProviderConfig = Readonly<{
  iceMachine: Readonly<Required<IceMachineNodeConfig>>;
}>;

const SOURCE_GAME = 'ice-machine.source.decompiled-game-data';
const SOURCE_SETTING = 'ice-machine.source.current-setting';
const SOURCE_RULE = 'ice-machine.source.thermal-throughput-rule';
const SOURCE_HEAT = 'ice-machine.source.room-heat-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function rawDomainConfig(raw: Record<string, unknown>): Partial<IceMachineNodeConfig> {
  if (isRecord(raw.iceMachine)) return raw.iceMachine as Partial<IceMachineNodeConfig>;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.iceMachine)) {
    return raw.nodeData.iceMachine as Partial<IceMachineNodeConfig>;
  }
  return {};
}

export function normalizeIceMachineProviderConfig(raw: unknown): IceMachineCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Ice Machine Provider requires an object config');
  return Object.freeze({
    iceMachine: Object.freeze(normalizeIceMachineNodeConfig(rawDomainConfig(raw))),
  });
}

function evaluateIceMachine(
  context: ProcessCalculationContext<IceMachineCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (context.identity.entityId !== ICE_MACHINE_ID
    || context.identity.processId !== ICE_MACHINE_PROCESS_ID) {
    throw new Error('Ice Machine Provider identity does not match IceMachine');
  }
  const model = iceMachineNodePorts(context.config.iceMachine);
  const session = new CalculationSession(ICE_MACHINE_CALCULATION_PROVIDER_ID);
  session.semantics.units.register({
    id: 'ice-machine/kDTU/kg',
    symbol: 'kDTU/kg',
    dimension: { heat: 1, mass: -1 },
    scale: 1,
  });
  session.registerSource({ id: SOURCE_GAME, label: '当前游戏反编译数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前制冰机设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '制冰机分段显热吞吐公式', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_HEAT, label: '制冰机向环境排放机身热量与排气热量', kind: 'model-rule' });

  const builder = new ProcessCalculationBundleBuilder({
    providerId: ICE_MACHINE_CALCULATION_PROVIDER_ID,
    providerVersion: ICE_MACHINE_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: ICE_MACHINE_CALCULATION_PROVIDER_ID,
      providerVersion: ICE_MACHINE_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
    }),
    normalizedConfig: context.config,
    session,
  });

  const values: Record<string, CalculationBinding> = {};
  const metric = (
    id: string,
    label: string,
    unitId: string,
    value: number,
    sourceId = SOURCE_GAME,
  ): CalculatedQuantity => {
    session.registerMetric({
      id,
      label,
      unitId,
      kind: sourceId === SOURCE_SETTING ? 'setting' : sourceId === SOURCE_RULE ? 'result' : 'fact',
    });
    const exact = quantity(value, session.semantics.units.get(unitId));
    const calculated = session.direct(id, exact, sourceId);
    values[id] = fact(id, exact, sourceId);
    builder.metric(calculated);
    return calculated;
  };

  metric('ice-machine.water-storage', '入口水容量', 'kg', ICE_MACHINE_WATER_STORAGE_KG);
  metric('ice-machine.output-storage', '冰雪储存容量', 'kg', ICE_MACHINE_OUTPUT_STORAGE_KG);
  const heatUnit = solverFlowUnitId('Heat');
  const heatResult = (id: string, label: string, expression: Expression) => {
    session.registerMetric({ id, label, unitId: heatUnit, kind: 'derived' });
    const formulaId = `formula.${id}`;
    session.formulas.register({ id: formulaId, metricId: id, expression, outputUnitId: heatUnit, ruleSourceId: SOURCE_HEAT });
    const trace = session.engine.evaluateFormula(formulaId, { values });
    values[id] = derived(trace);
    const result = session.fromTrace(trace);
    builder.metric(result);
    return result;
  };
  metric('ice-machine.heat-removal', '从水和固体移热', heatUnit, ICE_MACHINE_HEAT_REMOVAL_KDTU_S);
  metric('ice-machine.self-heat', '机身发热', heatUnit, ICE_MACHINE_SELF_HEAT_KDTU_S);
  metric('ice-machine.exhaust-heat', '排气发热', heatUnit, ICE_MACHINE_EXHAUST_HEAT_KDTU_S);
  const environmentHeat = heatResult('ice-machine.environment-heat', '向环境排热',
    add(input('ice-machine.self-heat'), input('ice-machine.exhaust-heat')));
  heatResult('ice-machine.net-deletion', '净删热（仅统计）',
    subtract(input('ice-machine.heat-removal'), input('ice-machine.environment-heat')));
  metric('ice-machine.power', '工作时耗电', 'watt/process', ICE_MACHINE_POWER_W);
  metric('ice-machine.freeze-temperature', '强制冻结温度', 'celsius', ICE_MACHINE_FREEZE_TEMPERATURE_C);
  metric('ice-machine.target-temperature', '目标产物温度', 'celsius', ICE_MACHINE_TARGET_TEMPERATURE_C);
  metric(
    'ice-machine.input-temperature',
    '入口水温',
    'celsius',
    model.meta.config.inputTemperatureC,
    SOURCE_SETTING,
  );
  metric(
    'ice-machine.cooling-per-kg',
    '每千克水所需移热',
    'ice-machine/kDTU/kg',
    model.meta.coolingKDTUPerKg,
    SOURCE_RULE,
  );
  metric(
    'ice-machine.batch-seconds',
    '满载 60 kg 理论处理时间',
    'second',
    model.meta.batchSeconds,
    SOURCE_RULE,
  );

  const sourcePorts = [
    ...model.inputs.map((port, index) => ({ direction: 'input' as const, port, index })),
    ...model.outputs.map((port, index) => ({ direction: 'output' as const, port, index })),
  ];
  const explained = sourcePorts.map(({ direction, port, index }) => {
    const prefix = `ice-machine.port.${direction}.${port.materialId}.${index}`;
    const unitId = solverFlowUnitId(port.materialId);
    const solverCoefficient = port.materialId === 'Heat' ? environmentHeat : metric(
      `${prefix}.solver`,
      `${nameOf(port.materialId)}${direction === 'input' ? '输入' : '输出'}系数`,
      unitId,
      port.rate,
      SOURCE_RULE,
    );
    const expected = quantity(port.rate, session.semantics.units.get(unitId));
    if (solverCoefficient.exact.kind !== 'quantity'
      || !quantitiesNear(solverCoefficient.exact, expected)) {
      throw new Error('Ice Machine Provider no longer matches iceMachineNodePorts');
    }
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${prefix}.player`,
      label: `${nameOf(port.materialId)}每台${direction === 'input' ? '输入' : '输出'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);
    let temperature;
    if (port.materialId === 'Water') {
      temperature = metric(
        `${prefix}.temperature`,
        '入口水温',
        'celsius',
        model.meta.config.inputTemperatureC,
        SOURCE_SETTING,
      );
    } else if (direction === 'output' && 'temperatureC' in port && port.temperatureC != null) {
      temperature = metric(
        `${prefix}.temperature`,
        `${nameOf(port.materialId)}固定产出温度`,
        'celsius',
        port.temperatureC,
      );
    }
    const result = createExplainedPort({
      portKey: `ice-machine/${direction}/${port.materialId}/${index}`,
      direction,
      materialId: port.materialId,
      role: port.materialId === 'Heat' ? 'heat' : 'material',
      playerValue,
      solverCoefficient,
      ...(temperature ? { temperature } : {}),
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
    ICE_MACHINE_PROCESS_ID,
    `${nameOf(ICE_MACHINE_ID)}（${nameOf(model.meta.config.outputMaterialId)}）`,
    explained,
  );
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  iceMachine: IceMachineNodeConfig,
): ProviderScenario<IceMachineCalculationProviderConfig> {
  return Object.freeze({ scenarioId, label, config: normalizeIceMachineProviderConfig({ iceMachine }) });
}

function capability(
  base: IceMachineCalculationProviderConfig,
  outputMaterialId: 'Ice' | 'Snow',
): ProviderCapability<IceMachineCalculationProviderConfig> {
  const config = normalizeIceMachineProviderConfig({
    iceMachine: { ...base.iceMachine, outputMaterialId },
  });
  return Object.freeze({
    capabilityId: `output:${outputMaterialId}`,
    label: nameOf(outputMaterialId),
    visibility: 'recommended',
    config,
    expose: Object.freeze([
      { direction: 'input' as const, materialId: 'Water' },
      { direction: 'output' as const, materialId: outputMaterialId },
      { direction: 'output' as const, materialId: 'Heat' },
    ]),
  });
}

export const iceMachineCalculationProvider: CalculationProvider<IceMachineCalculationProviderConfig> =
  Object.freeze({
    id: ICE_MACHINE_CALCULATION_PROVIDER_ID,
    version: ICE_MACHINE_CALCULATION_PROVIDER_VERSION,
    manifest: Object.freeze({
      label: '制冰机热力吞吐',
      owner: 'calculation-provider/ice-machine',
      maturity: 'native',
      evidencePolicy: Object.freeze({ mode: 'native-only' }),
    }),
    normalize: normalizeIceMachineProviderConfig,
    evaluate: evaluateIceMachine,
    scenarios(_identity: ProcessIdentity, baseConfig?: unknown) {
      const base = normalizeIceMachineProviderConfig(baseConfig ?? {
        iceMachine: DEFAULT_ICE_MACHINE_NODE_CONFIG,
      });
      return Object.freeze([
        scenario('ice-20c', '20°C 水制冰', { ...base.iceMachine, inputTemperatureC: 20, outputMaterialId: 'Ice' }),
        scenario('snow-20c', '20°C 水制雪', { ...base.iceMachine, inputTemperatureC: 20, outputMaterialId: 'Snow' }),
        scenario('ice-95c', '95°C 水制冰', { ...base.iceMachine, inputTemperatureC: 95, outputMaterialId: 'Ice' }),
      ]);
    },
    capabilities(_identity: ProcessIdentity, baseConfig?: unknown) {
      const base = normalizeIceMachineProviderConfig(baseConfig ?? {
        iceMachine: DEFAULT_ICE_MACHINE_NODE_CONFIG,
      });
      return Object.freeze([
        capability(base, 'Ice'),
        capability(base, 'Snow'),
      ]);
    },
  });
