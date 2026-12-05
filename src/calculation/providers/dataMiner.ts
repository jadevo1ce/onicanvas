import { nameOf } from '../../data/database';
import {
  DATA_MINER_BASE_SECONDS, DATA_MINER_FAST_TEMPERATURE_C, DATA_MINER_ID,
  DATA_MINER_MAX_EFFICIENCY, DATA_MINER_MIN_EFFICIENCY, DATA_MINER_PLASTIC_KG_PER_BANK,
  DATA_MINER_POWER_W, DATA_MINER_PROCESS_ID, DATA_MINER_SLOW_TEMPERATURE_C,
  dataMinerPorts, normalizeDataMinerConfig,
} from '../../data/dataMinerModel';
import { derived, divide, fact, input, maximum, minimum, multiply, quantity, subtract,
  type CalculationBinding, type Expression } from '../../explain/core';
import type { DataMinerNodeConfig } from '../../types';
import {
  CalculationSession, ProcessCalculationBundleBuilder, calculationFingerprint, createExplainedPort,
  type CalculatedQuantity, type CalculationProvider, type ProcessCalculationContext, type ProcessIdentity,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue, solverFlowUnitId } from './playerFlow';

export const DATA_MINER_CALCULATION_PROVIDER_ID = 'data-miner';
export const DATA_MINER_CALCULATION_PROVIDER_VERSION = 1;
type Config = Readonly<{ dataMiner: Readonly<Required<DataMinerNodeConfig>> }>;
const SOURCE_GAME = 'data-miner.source.game-data';
const SOURCE_SETTING = 'data-miner.source.current-setting';
const SOURCE_RULE = 'data-miner.source.temperature-rule';
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value);

export function normalizeDataMinerProviderConfig(raw: unknown): Config {
  if (!isRecord(raw)) throw new Error('Data Miner Provider requires an object config');
  const requested = isRecord(raw.dataMiner) ? raw.dataMiner
    : isRecord(raw.nodeData) && isRecord(raw.nodeData.dataMiner) ? raw.nodeData.dataMiner : {};
  return Object.freeze({ dataMiner: Object.freeze(normalizeDataMinerConfig(requested)) });
}

function evaluate(context: ProcessCalculationContext<Config>) {
  if (context.identity.entityId !== DATA_MINER_ID || context.identity.processId !== DATA_MINER_PROCESS_ID) {
    throw new Error('Data Miner Provider identity does not match DataMiner');
  }
  const session = new CalculationSession(DATA_MINER_CALCULATION_PROVIDER_ID);
  session.registerSource({ id: SOURCE_GAME, label: '数据挖掘仪游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '机器自身温度', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '数据挖掘仪温度效率规则', kind: 'model-rule' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: DATA_MINER_CALCULATION_PROVIDER_ID,
    providerVersion: DATA_MINER_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({ identity: context.identity, config: context.config,
      providerVersion: DATA_MINER_CALCULATION_PROVIDER_VERSION, gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds }),
    normalizedConfig: context.config, session,
  });
  const values: Record<string, CalculationBinding> = {};
  const direct = (suffix: string, label: string, unitId: string, value: number, sourceId = SOURCE_GAME) => {
    const id = `data-miner.${suffix}`;
    session.registerMetric({ id, label, unitId, kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact' });
    const exact = quantity(value, session.semantics.units.get(unitId));
    const result = session.direct(id, exact, sourceId);
    values[id] = fact(id, exact, sourceId);
    builder.metric(result);
    return id;
  };
  const formula = (suffix: string, label: string, unitId: string, expression: Expression): CalculatedQuantity => {
    const id = `data-miner.${suffix}`;
    session.registerMetric({ id, label, unitId, kind: 'derived' });
    session.formulas.register({ id: `formula.${id}`, metricId: id, expression, outputUnitId: unitId, ruleSourceId: SOURCE_RULE });
    const trace = session.engine.evaluateFormula(`formula.${id}`, { values });
    const result = session.fromTrace(trace);
    values[id] = derived(trace);
    builder.metric(result);
    return result;
  };
  const temperature = direct('temperature', '机器自身温度', 'celsius', context.config.dataMiner.temperatureC, SOURCE_SETTING);
  const fast = direct('fast-temperature', '最高效率温度', 'celsius', DATA_MINER_FAST_TEMPERATURE_C);
  const span = direct('temperature-span', '温度插值范围', 'celsius', DATA_MINER_SLOW_TEMPERATURE_C - DATA_MINER_FAST_TEMPERATURE_C);
  const zero = direct('zero', '插值下限', 'scalar', 0);
  const one = direct('one', '插值上限', 'scalar', 1);
  const low = direct('minimum-efficiency', '最低工作倍率', 'scalar', DATA_MINER_MIN_EFFICIENCY);
  const high = direct('maximum-efficiency', '最高工作倍率', 'scalar', DATA_MINER_MAX_EFFICIENCY);
  formula('efficiency', '温度决定的工作倍率', 'scalar',
    subtract(input(high), multiply(subtract(input(high), input(low)),
      minimum(input(one), maximum(input(zero), divide(subtract(input(temperature), input(fast)), input(span)))))));
  const baseSeconds = direct('base-seconds', '基础每批时长', 'second', DATA_MINER_BASE_SECONDS);
  formula('seconds-per-bank', '每个数据库生产时长', 'second', divide(input(baseSeconds), input('data-miner.efficiency')));
  direct('power', '运行时固定耗电', 'watt/process', DATA_MINER_POWER_W);
  const model = dataMinerPorts(context.config.dataMiner);
  const ports = [
    { direction: 'input' as const, port: model.inputs[0], baseRate: DATA_MINER_PLASTIC_KG_PER_BANK * 1000 / DATA_MINER_BASE_SECONDS },
    { direction: 'output' as const, port: model.outputs[0], baseRate: 1000 / DATA_MINER_BASE_SECONDS },
  ].map(({ direction, port, baseRate }) => {
    const suffix = `port.${direction}.${port.materialId}`;
    const unitId = solverFlowUnitId(port.materialId);
    const base = direct(`${suffix}.base`, `${nameOf(port.materialId)}基础${direction === 'input' ? '输入' : '输出'}速率`, unitId, baseRate);
    const coefficient = formula(`${suffix}.solver`, `${nameOf(port.materialId)}${direction === 'input' ? '输入' : '输出'}系数`, unitId,
      multiply(input(base), input('data-miner.efficiency')));
    if (coefficient.exact.kind !== 'quantity' || Math.abs(coefficient.exact.value - port.rate) > 1e-9) {
      throw new Error('Data Miner evidence does not match its temperature model');
    }
    const player = projectPlayerFlowValue({ session, key: `data-miner.${suffix}.player`,
      label: `${nameOf(port.materialId)}每台${direction === 'input' ? '输入' : '输出'}`,
      materialId: port.materialId, unitLabel: context.identity.unitLabel, solverCoefficient: coefficient });
    builder.metric(player);
    const explained = createExplainedPort({ portKey: `data-miner/${direction}/${port.materialId}`,
      direction, materialId: port.materialId, role: 'material', playerValue: player, solverCoefficient: coefficient,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel), digits: 3 }, session });
    builder.visiblePort(explained);
    return explained;
  });
  builder.recipe(DATA_MINER_PROCESS_ID, nameOf(DATA_MINER_ID), ports);
  return builder.build();
}

export const dataMinerCalculationProvider: CalculationProvider<Config> = Object.freeze({
  id: DATA_MINER_CALCULATION_PROVIDER_ID, version: DATA_MINER_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({ label: '数据挖掘仪温度效率', owner: 'calculation-provider/data-miner',
    maturity: 'native', evidencePolicy: Object.freeze({ mode: 'native-only' }) }),
  normalize: normalizeDataMinerProviderConfig, evaluate,
  capabilities(_identity: ProcessIdentity, baseConfig: unknown = {}) {
    return [Object.freeze({ capabilityId: 'production', label: nameOf(DATA_MINER_ID), visibility: 'recommended' as const,
      config: normalizeDataMinerProviderConfig(baseConfig),
      expose: Object.freeze([
        { direction: 'input' as const, materialId: 'Polypropylene' },
        { direction: 'output' as const, materialId: 'OrbitalResearchDatabank' },
      ]),
    })];
  },
  scenarios() {
    return [DATA_MINER_FAST_TEMPERATURE_C, 20, DATA_MINER_SLOW_TEMPERATURE_C].map((temperatureC) => Object.freeze({
      scenarioId: `temperature-${temperatureC}`, label: `${temperatureC}°C`,
      config: normalizeDataMinerProviderConfig({ dataMiner: { temperatureC } }),
    }));
  },
});
