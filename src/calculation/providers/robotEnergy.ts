import {
  FETCH_DRONE_ENERGY_PROCESS_ID, FETCH_DRONE_ID,
  ROBOT_BATTERIES, ROBOT_ENERGY_CYCLE_SECONDS, SWEEPY_DOCK_ID, SWEEPY_NIGHT_FRACTION,
  isRobotEnergyProcess, normalizeRobotEnergyConfig, robotEnergyStats,
} from '../../data/robotEnergyModel';
import { ELECTROBANK_CAPACITY_J } from '../../data/electrobankModel';
import { physicalKgForCatalogAmount } from '../../data/itemUnitModel';
import type { RobotEnergyConfig } from '../../types';
import {
  asUnit, derived, divide, fact, input, multiply, quantity,
  type CalculationBinding, type Expression,
} from '../../explain/core';
import {
  CalculationSession, ProcessCalculationBundleBuilder, calculationFingerprint, createExplainedPort,
  type CalculationProvider, type ProcessCalculationContext, type ProcessIdentity,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

type Config = Readonly<{ processId: string; robotEnergy: Readonly<Required<RobotEnergyConfig>> }>;
const GAME = 'robot-energy.source.game';
const SETTING = 'robot-energy.source.setting';
const RULE = 'robot-energy.source.energy-rule';
const STANDARD_NIGHT_RULE = 'robot-energy.source.standard-night-rule';
const isRecord = (value: unknown): value is Record<string, unknown> => (
  value != null && typeof value === 'object' && !Array.isArray(value)
);

function normalize(raw: unknown): Config {
  if (!isRecord(raw)) throw new Error('Robot energy config must be an object');
  const snapshot = isRecord(raw.process) && isRecord(raw.process.identity) ? raw.process.identity : {};
  const processId = String(raw.processId ?? snapshot.processId ?? '');
  if (!isRobotEnergyProcess(processId)) throw new Error('Robot energy requires a registered process');
  const data = isRecord(raw.nodeData) ? raw.nodeData : raw;
  const config = isRecord(data.robotEnergy) ? data.robotEnergy : {};
  const robotEnergy = normalizeRobotEnergyConfig(config, processId);
  return Object.freeze({ processId, robotEnergy: Object.freeze(robotEnergy) });
}

function evaluate(context: ProcessCalculationContext<Config>) {
  const { processId, robotEnergy } = context.config;
  const stats = robotEnergyStats(processId, robotEnergy);
  if (context.identity.processId !== processId
    || context.identity.entityId !== (stats.isFlydo ? FETCH_DRONE_ID : SWEEPY_DOCK_ID)) {
    throw new Error('Robot energy identity does not match its configuration');
  }
  const session = new CalculationSession('robot-energy');
  const register = (id: string, symbol: string, dimension: Record<string, number>, scale: number) => {
    if (!session.semantics.units.has(id)) session.semantics.units.register({ id, symbol, dimension, scale });
  };
  register('robot-energy/kJ/cycle/process', 'kJ/周期·台', { energy: 1, time: -1, instance: -1 }, 1);
  register('robot-energy/kJ/cycle/watt', 'kJ/周期·W', { energy: 1, time: -1, power: -1 }, 1);
  register('robot-energy/kJ/event', 'kJ/个', { energy: 1, event: -1 }, 1);
  register('robot-energy/event/cycle/process', '个/周期·台', { event: 1, time: -1, instance: -1 }, 1);
  register('robot-energy/g/event', 'g/个', { mass: 1, event: -1 }, 0.001);
  register('robot-energy/g/cycle/process', 'g/周期·台', { mass: 1, time: -1, instance: -1 }, 0.001);
  session.registerSource({ id: GAME, label: '游戏机器人与移动电源数据', kind: 'game-data' });
  session.registerSource({ id: SETTING, label: '当前能源设置', kind: 'player-setting' });
  const ruleSourceId = stats.isFlydo ? RULE : STANDARD_NIGHT_RULE;
  session.registerSource({ id: ruleSourceId, label: stats.isFlydo
    ? '周期电量与满电移动电源换算'
    : '标准昼夜估算：整段夜间在基站充电，忽略返站路程和白天额外补电', kind: 'model-rule' });
  const builder = new ProcessCalculationBundleBuilder({
    providerId: 'robot-energy', providerVersion: 2,
    fingerprint: calculationFingerprint({ config: context.config, identity: context.identity, gameDataVersion: context.gameDataVersion }),
    normalizedConfig: context.config, session,
  });
  const bindings: Record<string, CalculationBinding> = {};
  const direct = (id: string, label: string, unitId: string, value: number, source = GAME) => {
    session.registerMetric({ id, label, unitId, kind: source === SETTING ? 'setting' : 'fact' });
    const result = session.direct(id, quantity(value, session.semantics.units.get(unitId)), source);
    bindings[id] = fact(id, result.exact, source);
    builder.metric(result);
    return id;
  };
  const formula = (id: string, label: string, unitId: string, expression: Expression) => {
    session.registerMetric({ id, label, unitId, kind: 'result' });
    const formulaId = `formula.${id}`;
    session.formulas.register({ id: formulaId, metricId: id, expression, outputUnitId: unitId, ruleSourceId });
    const trace = session.engine.evaluateFormula(formulaId, { values: bindings });
    const result = session.fromTrace(trace);
    bindings[id] = derived(trace);
    builder.metric(result);
    return result;
  };
  const utilization = stats.isFlydo
    ? direct('robot-energy.utilization', '通电时间比例', 'scalar', robotEnergy.utilization, SETTING)
    : direct('robot-energy.night-fraction', '夜间占周期比例', 'scalar', SWEEPY_NIGHT_FRACTION);
  if (!stats.isFlydo) {
    const cycleSeconds = direct('robot-energy.cycle-seconds', '每周期时长', 'second', ROBOT_ENERGY_CYCLE_SECONDS);
    formula('robot-energy.night-seconds', '标准昼夜估算充电时长', 'second', multiply(input(cycleSeconds), input(utilization)));
  }
  const power = direct('robot-energy.active-power', stats.isFlydo ? '通电时移动电源放电功率' : '基站充电时电网功率', 'watt/process', stats.nameplatePowerW);
  const averagePower = formula('robot-energy.average-power', stats.isFlydo ? '移动电源周期平均放电功率' : '基站周期平均电网功率估算', 'watt/process', multiply(input(power), input(utilization)));
  const energyFactor = direct('robot-energy.cycle-energy-factor', '每瓦每周期对应电量', 'robot-energy/kJ/cycle/watt', ROBOT_ENERGY_CYCLE_SECONDS / 1000);
  const energy = formula('robot-energy.energy-per-cycle', '每台每周期电量', 'robot-energy/kJ/cycle/process', multiply(input(averagePower.key), input(energyFactor)));
  const ports = [];
  if (stats.isFlydo) {
    const capacity = direct('robot-energy.bank-capacity', '每个满电移动电源电量', 'robot-energy/kJ/event', ELECTROBANK_CAPACITY_J / 1000);
    const count = formula('robot-energy.banks-per-cycle', '每台每周期满电移动电源消耗', 'robot-energy/event/cycle/process', divide(input(energy.key), input(capacity)));
    for (const [direction, list] of [['input', stats.inputs], ['output', stats.outputs]] as const) {
      for (const port of list) {
        const key = `robot-energy/${direction}/${port.materialId}`;
        const mass = direct(`${key}/mass`, '单个电源物品物理质量', 'robot-energy/g/event', physicalKgForCatalogAmount(port.materialId, 1) * 1000);
        const cycleMass = formula(`${key}/cycle-mass`, '每周期电源物理质量', 'robot-energy/g/cycle/process', multiply(input(count.key), input(mass)));
        const coefficient = formula(`${key}/coefficient`, '电源质量流量', 'g/second/process', asUnit(input(cycleMass.key), 'g/second/process'));
        const playerValue = projectPlayerFlowValue({ session, key: `${key}/player`, label: direction === 'input' ? '满电移动电源消耗' : '空复用移动电源产出', materialId: port.materialId, unitLabel: context.identity.unitLabel, solverCoefficient: coefficient });
        builder.metric(playerValue);
        const explained = createExplainedPort({
          portKey: key, direction, materialId: port.materialId, role: 'material', playerValue,
          solverCoefficient: coefficient, display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel), digits: 2 }, session,
        });
        builder.visiblePort(explained);
        ports.push(explained);
      }
    }
  }
  builder.recipe(processId, context.identity.entityName, ports);
  return builder.build();
}

export const robotEnergyCalculationProvider: CalculationProvider<Config> = Object.freeze({
  id: 'robot-energy', version: 2,
  manifest: Object.freeze({ label: '机器人能源消耗', owner: 'calculation-provider/robot-energy', maturity: 'native', evidencePolicy: Object.freeze({ mode: 'native-only' }) }),
  normalize, evaluate,
  capabilities(identity: ProcessIdentity) {
    if (identity.processId !== FETCH_DRONE_ENERGY_PROCESS_ID) return Object.freeze([]);
    return Object.freeze(ROBOT_BATTERIES.filter((battery) => battery.id !== 'reusable').map((battery) => Object.freeze({
      capabilityId: `battery:${battery.id}`,
      label: battery.id === 'metal' ? '使用金属移动电源' : '使用铀矿移动电源',
      visibility: 'recommended' as const,
      config: normalize({ processId: identity.processId, robotEnergy: { battery: battery.id, utilization: 1 } }),
      expose: Object.freeze([{ direction: 'input' as const, materialId: battery.materialId }]),
    })));
  },
  scenarios(identity: ProcessIdentity, baseConfig?: unknown) {
    const current = baseConfig ? normalize(baseConfig) : normalize({ processId: identity.processId });
    if (identity.processId !== FETCH_DRONE_ENERGY_PROCESS_ID) return Object.freeze([
      { scenarioId: 'standard-day-night', label: '标准昼夜估算', config: current },
    ]);
    const configs = ROBOT_BATTERIES.flatMap(({ id }) => [0, 0.5, 1].map((utilization) => ({ battery: id, utilization })));
    return Object.freeze([
      { scenarioId: 'current', label: '当前能源设置', config: current },
      ...configs.map((robotEnergy) => ({ scenarioId: `${robotEnergy.battery}-${robotEnergy.utilization}`, label: '电源类型与时间比例', config: normalize({ processId: identity.processId, robotEnergy }) })),
    ]);
  },
});
