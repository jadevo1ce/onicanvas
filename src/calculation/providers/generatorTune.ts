import {
  GENERATOR_TUNE_BASE_DURATION_CYCLES,
  GENERATOR_TUNE_BASE_INSTALL_SECONDS,
  GENERATOR_TUNE_DURATION_PER_MACHINERY,
  LIT_WORK_SPEED_BONUS,
  MACHINERY_WORK_SPEED_PER_POINT,
  POWER_STATION_TOOL_MASS_KG,
  POWER_STATION_TOOLS_MATERIAL_ID,
  generatorTuneStats,
  normalizeGeneratorTuneConfig,
} from '../../data/generatorTuneModel';
import {
  add,
  asUnit,
  derived,
  divide,
  fact,
  input,
  multiply,
  quantity,
  quantitiesNear,
  type CalculationBinding,
  type Expression,
} from '../../explain/core';
import type { GeneratorTuneConfig } from '../../types';
import {
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationSession,
  type ExplainedPort,
  type ProcessCalculationBundleBuilder,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

const SOURCE_GAME = 'generator-tune.source.game-data';
const SOURCE_SETTING = 'generator-tune.source.current-setting';
const SOURCE_RULE = 'generator-tune.source.maintenance-rule';

export type GeneratorTuneMaintenancePortOptions = Readonly<{
  session: CalculationSession;
  builder: ProcessCalculationBundleBuilder;
  config?: Partial<GeneratorTuneConfig>;
  unitLabel?: string;
  /** Prefix must be stable inside the owning Provider version. */
  keyPrefix: string;
  /** Stable semantic port key persisted on the graph edge. */
  portKey: string;
}>;

function registerUnits(session: CalculationSession): void {
  if (!session.semantics.units.has('generator-tune/event/process')) {
    session.semantics.units.register({
      id: 'generator-tune/event/process',
      symbol: '次/单位过程',
      dimension: { event: 1, instance: -1 },
      scale: 1,
    });
  }
  if (!session.semantics.units.has('generator-tune/g/event')) {
    session.semantics.units.register({
      id: 'generator-tune/g/event',
      symbol: 'g/次',
      dimension: { mass: 1, event: -1 },
      scale: 0.001,
    });
  }
  if (!session.semantics.units.has('generator-tune/event/second/process')) {
    session.semantics.units.register({
      id: 'generator-tune/event/second/process',
      symbol: '次/s·单位过程',
      dimension: { event: 1, time: -1, instance: -1 },
      scale: 600,
    });
  }
}

/**
 * Builds the node-level microchip maintenance edge shared by every tunable
 * generator Provider. Disabled tuning intentionally has no port.
 */
export function buildGeneratorTuneMaintenancePort(
  options: GeneratorTuneMaintenancePortOptions,
): ExplainedPort | undefined {
  const { session, builder, keyPrefix, portKey } = options;
  const config = normalizeGeneratorTuneConfig(options.config);
  if (!config.enabled) return undefined;
  const expected = generatorTuneStats(config);

  registerUnits(session);
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前调校设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '发电机调校维护规则', kind: 'model-rule' });

  const bindings: Record<string, CalculationBinding> = {};
  const direct = (suffix: string, label: string, unitId: string, value: number, sourceId: string) => {
    const id = `${keyPrefix}.${suffix}`;
    session.registerMetric({ id, label, unitId, kind: sourceId === SOURCE_SETTING ? 'setting' : 'fact' });
    const calculated = session.direct(id, quantity(value, session.semantics.units.get(unitId)), sourceId);
    bindings[id] = fact(id, calculated.exact, sourceId);
    return id;
  };
  const formula = (suffix: string, label: string, unitId: string, expression: Expression) => {
    const id = `${keyPrefix}.${suffix}`;
    session.registerMetric({ id, label, unitId, kind: 'result' });
    const formulaId = `formula.${id}`;
    session.formulas.register({
      id: formulaId,
      metricId: id,
      expression,
      outputUnitId: unitId,
      ruleSourceId: SOURCE_RULE,
    });
    const trace = session.engine.evaluateFormula(formulaId, { values: bindings });
    const calculated = session.fromTrace(trace);
    bindings[id] = derived(trace);
    builder.metric(calculated);
    return calculated;
  };

  const machinery = direct('machinery', '工程师机械属性', 'scalar', config.tunerMachinery, SOURCE_SETTING);
  const baseDuration = direct(
    'base-duration',
    '基础调校持续时间',
    'cycle',
    GENERATOR_TUNE_BASE_DURATION_CYCLES,
    SOURCE_GAME,
  );
  const durationPerMachinery = direct(
    'duration-per-machinery',
    '每点机械属性的持续时间增幅',
    'scalar',
    GENERATOR_TUNE_DURATION_PER_MACHINERY,
    SOURCE_GAME,
  );
  const durationMultiplier = formula(
    'duration-multiplier',
    '调校持续时间倍率',
    'scalar',
    add(
      { kind: 'constant', quantity: quantity(1, session.semantics.units.get('scalar')), visible: false },
      multiply(input(machinery), input(durationPerMachinery)),
    ),
  );
  const duration = formula(
    'duration',
    '调校效果持续时间',
    'cycle',
    multiply(input(baseDuration), input(durationMultiplier.key)),
  );

  const speedPerMachinery = direct(
    'speed-per-machinery',
    '每点机械属性的安装速度加成',
    'scalar',
    MACHINERY_WORK_SPEED_PER_POINT,
    SOURCE_GAME,
  );
  const lightBonus = direct(
    'light-bonus',
    '明亮工作区安装速度加成',
    'scalar',
    config.installerLit ? LIT_WORK_SPEED_BONUS : 0,
    SOURCE_SETTING,
  );
  const workSpeed = formula(
    'work-speed',
    '芯片安装速度倍率',
    'scalar',
    add(
      { kind: 'constant', quantity: quantity(1, session.semantics.units.get('scalar')), visible: false },
      multiply(input(machinery), input(speedPerMachinery)),
      input(lightBonus),
    ),
  );
  const baseInstallSeconds = direct(
    'base-install-seconds',
    '基础安装工时',
    'second',
    GENERATOR_TUNE_BASE_INSTALL_SECONDS,
    SOURCE_GAME,
  );
  const installSeconds = formula(
    'install-seconds',
    '当前安装净工时',
    'second',
    divide(input(baseInstallSeconds), input(workSpeed.key)),
  );
  const interval = formula(
    'maintenance-interval',
    '两次芯片安装的间隔',
    'second',
    add(asUnit(input(duration.key), 'second'), input(installSeconds.key)),
  );

  const oneEvent = direct(
    'one-event',
    '每次维护安装次数',
    'generator-tune/event/process',
    1,
    SOURCE_GAME,
  );
  const toolMass = direct(
    'tool-mass',
    '每枚微芯片质量',
    'generator-tune/g/event',
    POWER_STATION_TOOL_MASS_KG * 1000,
    SOURCE_GAME,
  );
  const eventRate = formula(
    'event-rate',
    '芯片安装频率',
    'generator-tune/event/second/process',
    divide(input(oneEvent), input(interval.key)),
  );
  const solverCoefficient = formula(
    'solver-rate',
    '微芯片维护质量流',
    'g/second/process',
    multiply(input(eventRate.key), input(toolMass)),
  );
  const expectedQuantity = quantity(expected.chipRateGs, session.semantics.units.get('g/second/process'));
  if (solverCoefficient.exact.kind !== 'quantity' || !quantitiesNear(solverCoefficient.exact, expectedQuantity)) {
    throw new Error('Generator tune Provider formula no longer matches generatorTuneStats');
  }

  const playerValue = projectPlayerFlowValue({
    session,
    key: `${keyPrefix}.player-rate`,
    label: '微芯片每周期维护消耗',
    materialId: POWER_STATION_TOOLS_MATERIAL_ID,
    unitLabel: options.unitLabel,
    solverCoefficient,
  });
  builder.metric(playerValue);
  return createExplainedPort({
    portKey,
    direction: 'input',
    materialId: POWER_STATION_TOOLS_MATERIAL_ID,
    role: 'maintenance',
    playerValue,
    solverCoefficient,
    display: {
      mode: 'coefficient',
      unitId: playerFlowUnitId(POWER_STATION_TOOLS_MATERIAL_ID, options.unitLabel),
      digits: 2,
    },
    session,
  });
}
