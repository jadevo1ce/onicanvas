import { automaticBatchDurationFactor, automaticBatchSupportOf } from '../../data/automaticBatchSupport';
import { nameOf } from '../../data/database';
import {
  MANUAL_WORK_MIN_SPEED,
  METAL_REFINERY_DRAIN_SECONDS,
  effectiveManualRecipePorts,
  isManualWorkProcess,
  normalizeManualWorkConfig,
  type ManualWorkStats,
  type NormalizedManualWorkConfig,
} from '../../data/manualFabricatorModel';
import { processById, type ProcPort, type Process } from '../../data/processes';
import {
  add,
  constant,
  derived,
  divide,
  fact,
  input,
  maximum,
  multiply,
  quantity,
  quantitiesNear,
  type CalculationBinding,
  type CalculationTrace,
  type Expression,
} from '../../explain/core';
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
import {
  playerFlowUnitId,
  projectPlayerFlowValue,
  solverFlowUnitId,
} from './playerFlow';

export const MANUAL_WORK_CALCULATION_PROVIDER_ID = 'manual-work';
// v4 models the Smoker's 600 s automatic phase plus Cuisine-scaled 50 s emptying task.
export const MANUAL_WORK_CALCULATION_PROVIDER_VERSION = 4;

export type ManualWorkCalculationProviderConfig = Readonly<{
  processId: string;
  manualWork: Readonly<NormalizedManualWorkConfig>;
}>;

const SOURCE_GAME = 'manual-work.source.game-data';
const SOURCE_SETTING = 'manual-work.source.current-setting';
const SOURCE_WORK_RULE = 'manual-work.source.efficiency-rule';
const SOURCE_STEADY_RULE = 'manual-work.source.steady-state-rule';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function processIdFromConfig(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.processId === 'string') return raw.processId;
  const process = isRecord(raw.process) ? raw.process : undefined;
  const identity = process && isRecord(process.identity) ? process.identity : undefined;
  return identity && typeof identity.processId === 'string' ? identity.processId : undefined;
}

export function normalizeManualWorkProviderConfig(raw: unknown): ManualWorkCalculationProviderConfig {
  if (!isRecord(raw)) throw new Error('Manual-work Provider requires a process configuration');
  const processId = processIdFromConfig(raw);
  const process = processId ? processById.get(processId) : undefined;
  if (!process || process.calculation.providerId !== MANUAL_WORK_CALCULATION_PROVIDER_ID) {
    throw new Error(`Manual-work Provider cannot resolve catalog process: ${processId ?? '(missing)'}`);
  }
  const nodeData = isRecord(raw.nodeData) ? raw.nodeData : undefined;
  const requested = isRecord(raw.manualWork)
    ? raw.manualWork
    : nodeData && isRecord(nodeData.manualWork)
      ? nodeData.manualWork
      : {};
  return Object.freeze({
    processId: process.id,
    manualWork: Object.freeze(normalizeManualWorkConfig(process.entityId, requested)),
  });
}

function registerSemantics(session: CalculationSession): void {
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前工作条件', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_WORK_RULE, label: '人工工作效率规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_STEADY_RULE, label: '设施长期稳态规则', kind: 'model-rule' });
}

function assertQuantity(
  label: string,
  calculated: CalculatedQuantity,
  expected: number,
  unitId: string,
  session: CalculationSession,
): void {
  const expectedValue = quantity(expected, session.semantics.units.get(unitId));
  if (calculated.exact.kind !== 'quantity' || !quantitiesNear(calculated.exact, expectedValue)) {
    throw new Error(`${label} no longer matches the manual-work canvas model`);
  }
}

type CommonEvidence = Readonly<{
  metrics(): readonly CalculatedQuantity[];
  multiplier(rateBasis: ProcPort['rateBasis']): CalculatedQuantity;
}>;

/**
 * Builds the common Workable chain once per process. Every material port then
 * depends on the matching long-run multiplier instead of copying the rule.
 */
function buildCommonEvidence(
  session: CalculationSession,
  process: Process,
  stats: ManualWorkStats,
): CommonEvidence {
  if (!stats.applicable || !stats.profile) {
    throw new Error(`Manual-work formula requested for a fixed process: ${process.id}`);
  }

  const metrics: CalculatedQuantity[] = [];
  const values: Record<string, CalculationBinding> = {};
  const bind = (
    metricId: string,
    label: string,
    value: number,
    sourceId: string,
    kind: 'fact' | 'setting' = 'fact',
  ): string => {
    session.registerMetric({ id: metricId, label, unitId: 'scalar', kind });
    values[metricId] = fact(metricId, quantity(value, session.semantics.units.get('scalar')), sourceId);
    return metricId;
  };

  const baseSpeed = bind('manual-work.base-speed', '基础工作速度', 1, SOURCE_WORK_RULE);
  const attributeBonus = bind(
    'manual-work.attribute-bonus',
    `${stats.profile.noAttribute ? '不受技能属性加速' : `${stats.profile.attributeLabel}属性带来的工作速度`}`,
    stats.attributeBonus,
    SOURCE_SETTING,
    'setting',
  );
  const lightBonus = bind(
    'manual-work.light-bonus',
    '明亮工作区带来的工作速度',
    stats.lightBonus,
    SOURCE_SETTING,
    'setting',
  );
  const laboratoryBonus = bind(
    'manual-work.laboratory-bonus',
    '实验室带来的工作速度',
    stats.laboratoryBonus,
    SOURCE_SETTING,
    'setting',
  );
  const studyTools = stats.studyToolsBonus > 0
    ? [input(bind('manual-work.study-tools-bonus', '研究工具带来的工作速度', stats.studyToolsBonus, SOURCE_SETTING, 'setting'))]
    : [];
  const minimumSpeed = bind(
    'manual-work.minimum-speed',
    '最低工作速度',
    MANUAL_WORK_MIN_SPEED,
    SOURCE_WORK_RULE,
  );
  const fixedBonus = bind(
    'manual-work.fixed-bonus',
    '设施固定工作效率',
    stats.flatEfficiencyBonus,
    SOURCE_GAME,
  );

  const speedMetric = 'manual-work.speed';
  session.registerMetric({ id: speedMetric, label: '实际工作速度', unitId: 'scalar', kind: 'derived' });
  session.formulas.register({
    id: 'formula.manual-work.speed',
    metricId: speedMetric,
    expression: add(
      input(fixedBonus),
      maximum(
        input(minimumSpeed),
        add(input(baseSpeed), input(attributeBonus), input(lightBonus), input(laboratoryBonus), ...studyTools),
      ),
    ),
    outputUnitId: 'scalar',
    ruleSourceId: SOURCE_WORK_RULE,
  });
  const speedTrace = session.engine.evaluateFormula('formula.manual-work.speed', { values });
  const speed = session.fromTrace(speedTrace);
  assertQuantity('work speed', speed, stats.efficiencyMultiplier, 'scalar', session);
  metrics.push(speed);

  let workSecondsTrace: CalculationTrace | undefined;
  let intervalTrace: CalculationTrace | undefined;
  const sharedValues: Record<string, CalculationBinding> = {
    [speedMetric]: derived(speedTrace),
  };
  if (stats.baseSeconds != null && stats.workSeconds != null && stats.batchIntervalSeconds != null) {
    const baseSecondsMetric = 'manual-work.base-seconds';
    const workSecondsMetric = 'manual-work.work-seconds';
    session.registerMetric({ id: baseSecondsMetric, label: '每次工作的基础时长', unitId: 'second', kind: 'fact' });
    session.registerMetric({ id: workSecondsMetric, label: '当前每次工作的实际时长', unitId: 'second', kind: 'derived' });
    sharedValues[baseSecondsMetric] = fact(
      baseSecondsMetric,
      quantity(stats.baseSeconds, session.semantics.units.get('second')),
      SOURCE_GAME,
    );
    const durationFactorMetric = 'manual-work.fabricator-duration-factor';
    const factor = stats.fabricatorDurationFactor;
    if (factor != null) {
      session.registerMetric({ id: durationFactorMetric, label: '支援建筑工时倍率', unitId: 'scalar', kind: 'setting' });
      sharedValues[durationFactorMetric] = fact(
        durationFactorMetric, quantity(factor, session.semantics.units.get('scalar')), SOURCE_SETTING,
      );
    }
    session.formulas.register({
      id: 'formula.manual-work.work-seconds',
      metricId: workSecondsMetric,
      expression: divide(
        factor == null || stats.periodicDowntime?.nominalActiveSeconds != null ? input(baseSecondsMetric) : multiply(input(baseSecondsMetric), input(durationFactorMetric)),
        input(speedMetric),
      ),
      outputUnitId: 'second',
      ruleSourceId: SOURCE_WORK_RULE,
    });
    workSecondsTrace = session.engine.evaluateFormula('formula.manual-work.work-seconds', { values: sharedValues });
    const workSeconds = session.fromTrace(workSecondsTrace);
    assertQuantity('work seconds', workSeconds, stats.workSeconds, 'second', session);
    metrics.push(workSeconds);
    sharedValues[workSecondsMetric] = derived(workSecondsTrace);

    const intervalMetric = 'manual-work.batch-interval';
    session.registerMetric({ id: intervalMetric, label: '两次完成之间的长期间隔', unitId: 'second', kind: 'derived' });
    let intervalExpression: Expression = input(workSecondsMetric);
    if (stats.periodicDowntime) {
      const activeSecondsMetric = 'manual-work.active-seconds';
      const nominal = stats.periodicDowntime.nominalActiveSeconds;
      if (nominal != null && factor != null) {
        const nominalMetric = 'manual-work.nominal-active-seconds';
        session.registerMetric({ id: nominalMetric, label: '自动生产阶段的基础时长', unitId: 'second', kind: 'fact' });
        sharedValues[nominalMetric] = fact(nominalMetric, quantity(nominal, session.semantics.units.get('second')), SOURCE_GAME);
        session.registerMetric({ id: activeSecondsMetric, label: '连续生产阶段时长', unitId: 'second', kind: 'derived' });
        session.formulas.register({
          id: 'formula.manual-work.active-seconds', metricId: activeSecondsMetric, outputUnitId: 'second',
          expression: multiply(input(nominalMetric), input(durationFactorMetric)),
          ruleSourceId: SOURCE_STEADY_RULE,
        });
        const activeTrace = session.engine.evaluateFormula('formula.manual-work.active-seconds', { values: sharedValues });
        assertQuantity('active seconds', session.fromTrace(activeTrace), stats.periodicDowntime.activeSeconds, 'second', session);
        sharedValues[activeSecondsMetric] = derived(activeTrace);
      } else {
        session.registerMetric({ id: activeSecondsMetric, label: '连续生产阶段时长', unitId: 'second', kind: 'fact' });
        sharedValues[activeSecondsMetric] = fact(activeSecondsMetric,
          quantity(stats.periodicDowntime.activeSeconds, session.semantics.units.get('second')), SOURCE_GAME);
      }
      intervalExpression = add(input(activeSecondsMetric), input(workSecondsMetric));
    } else if (process.entityId === 'MetalRefinery') {
      const drainSecondsMetric = 'manual-work.coolant-drain-seconds';
      session.registerMetric({ id: drainSecondsMetric, label: '冷却液排空所需时长', unitId: 'second', kind: 'fact' });
      sharedValues[drainSecondsMetric] = fact(
        drainSecondsMetric,
        quantity(METAL_REFINERY_DRAIN_SECONDS, session.semantics.units.get('second')),
        SOURCE_GAME,
      );
      intervalExpression = maximum(input(workSecondsMetric), input(drainSecondsMetric));
    }
    session.formulas.register({
      id: 'formula.manual-work.batch-interval',
      metricId: intervalMetric,
      expression: intervalExpression,
      outputUnitId: 'second',
      ruleSourceId: SOURCE_STEADY_RULE,
    });
    intervalTrace = session.engine.evaluateFormula('formula.manual-work.batch-interval', { values: sharedValues });
    const interval = session.fromTrace(intervalTrace);
    assertQuantity('batch interval', interval, stats.batchIntervalSeconds, 'second', session);
    metrics.push(interval);
    sharedValues[intervalMetric] = derived(intervalTrace);
  }

  const multipliers = new Map<'batch' | 'active', CalculatedQuantity>();
  const multiplier = (rateBasis: ProcPort['rateBasis']): CalculatedQuantity => {
    const basis = rateBasis === 'active' ? 'active' : 'batch';
    const existing = multipliers.get(basis);
    if (existing) return existing;

    const metricId = `manual-work.${basis}-multiplier`;
    session.registerMetric({
      id: metricId,
      label: basis === 'active' ? '工作时端口的长期运行占比' : '批次端口的长期吞吐倍率',
      unitId: 'scalar',
      kind: 'derived',
    });
    const formulaId = `formula.${metricId}`;
    const multiplierValues: Record<string, CalculationBinding> = {};
    let expression: Expression;
    if (intervalTrace && workSecondsTrace && stats.baseSeconds != null && stats.periodicDowntime) {
      const numeratorMetric = basis === 'batch' && sharedValues['manual-work.nominal-active-seconds']
        ? 'manual-work.nominal-active-seconds' : 'manual-work.active-seconds';
      multiplierValues[numeratorMetric] = sharedValues[numeratorMetric];
      multiplierValues['manual-work.batch-interval'] = derived(intervalTrace);
      expression = divide(input(numeratorMetric), input('manual-work.batch-interval'));
    } else if (intervalTrace && workSecondsTrace && stats.baseSeconds != null) {
      multiplierValues['manual-work.batch-interval'] = derived(intervalTrace);
      if (basis === 'active') {
        multiplierValues['manual-work.work-seconds'] = derived(workSecondsTrace);
        expression = divide(input('manual-work.work-seconds'), input('manual-work.batch-interval'));
      } else {
        multiplierValues['manual-work.base-seconds'] = sharedValues['manual-work.base-seconds'];
        expression = divide(input('manual-work.base-seconds'), input('manual-work.batch-interval'));
      }
    } else if (basis === 'active') {
      expression = constant(quantity(1, session.semantics.units.get('scalar')));
    } else {
      multiplierValues[speedMetric] = derived(speedTrace);
      expression = input(speedMetric);
    }
    session.formulas.register({
      id: formulaId,
      metricId,
      expression,
      outputUnitId: 'scalar',
      ruleSourceId: SOURCE_STEADY_RULE,
    });
    const trace = session.engine.evaluateFormula(formulaId, { values: multiplierValues });
    const calculated = session.fromTrace(trace);
    const expected = basis === 'active' ? stats.activeDuty : stats.throughputMultiplier;
    assertQuantity(`${basis} multiplier`, calculated, expected, 'scalar', session);
    metrics.push(calculated);
    multipliers.set(basis, calculated);
    return calculated;
  };

  return Object.freeze({
    metrics: () => Object.freeze([...metrics]),
    multiplier,
  });
}

function buildAutomaticBatchEvidence(session: CalculationSession, baseSeconds: number, factor: number): CommonEvidence {
  const baseKey = 'manual-work.auto-batch-base-seconds';
  const factorKey = 'manual-work.auto-batch-duration-factor';
  const durationKey = 'manual-work.auto-batch-effective-seconds';
  const multiplierKey = 'manual-work.auto-batch-throughput';
  const seconds = session.semantics.units.get('second');
  const scalar = session.semantics.units.get('scalar');
  session.registerMetric({ id: baseKey, label: '自动配方基础批次时长', unitId: seconds.id, kind: 'fact' });
  session.registerMetric({ id: factorKey, label: '支援工具自动批次时长倍率', unitId: scalar.id, kind: 'fact' });
  session.registerMetric({ id: durationKey, label: '自动配方实际批次时长', unitId: seconds.id, kind: 'derived' });
  session.registerMetric({ id: multiplierKey, label: '自动配方长期批次吞吐倍率', unitId: scalar.id, kind: 'derived' });
  const base = session.direct(baseKey, quantity(baseSeconds, seconds), SOURCE_GAME);
  const durationFactor = session.direct(factorKey, quantity(factor, scalar), SOURCE_GAME);
  const durationFormula = `formula.${durationKey}`;
  session.formulas.register({
    id: durationFormula, metricId: durationKey, expression: multiply(input(baseKey), input(factorKey)),
    outputUnitId: seconds.id, ruleSourceId: SOURCE_STEADY_RULE,
  });
  const baseFact = fact(baseKey, quantity(baseSeconds, seconds), SOURCE_GAME);
  const durationTrace = session.engine.evaluateFormula(durationFormula, {
    values: { [baseKey]: baseFact, [factorKey]: fact(factorKey, quantity(factor, scalar), SOURCE_GAME) },
  });
  const duration = session.fromTrace(durationTrace);
  const multiplierFormula = `formula.${multiplierKey}`;
  session.formulas.register({
    id: multiplierFormula, metricId: multiplierKey, expression: divide(input(baseKey), input(durationKey)),
    outputUnitId: scalar.id, ruleSourceId: SOURCE_STEADY_RULE,
  });
  const result = session.fromTrace(session.engine.evaluateFormula(multiplierFormula, {
    values: { [baseKey]: baseFact, [durationKey]: derived(durationTrace) },
  }));
  return {
    metrics: () => [base, durationFactor, duration, result],
    multiplier: () => result,
  };
}

function buildFormulaCoefficient(args: Readonly<{
  session: CalculationSession;
  port: ProcPort;
  index: number;
  direction: 'input' | 'output';
  common: CommonEvidence;
}>): CalculatedQuantity {
  const { session, port, index, direction, common } = args;
  const prefix = `manual-work.port.${direction}.${index}`;
  const unitId = solverFlowUnitId(port.materialId);
  const baseMetric = `${prefix}.base-rate`;
  const resultMetric = `${prefix}.solver-rate`;
  const multiplier = common.multiplier(port.rateBasis);
  session.registerMetric({
    id: baseMetric,
    label: port.rateBasis === 'active'
      ? `${nameOf(port.materialId)}工作期间的固定速率`
      : `${nameOf(port.materialId)}每批折算的基础速率`,
    unitId,
    kind: 'fact',
  });
  session.registerMetric({
    id: resultMetric,
    label: `${nameOf(port.materialId)}${direction === 'input' ? '长期输入速率' : '长期产出速率'}`,
    unitId,
    kind: 'result',
  });
  const formulaId = `formula.${resultMetric}`;
  session.formulas.register({
    id: formulaId,
    metricId: resultMetric,
    expression: multiply(input(baseMetric), input(multiplier.key)),
    outputUnitId: unitId,
    ruleSourceId: SOURCE_STEADY_RULE,
  });
  const multiplierEvidence = session.evidence(multiplier.evidenceKey);
  if (multiplierEvidence.kind !== 'formula') {
    throw new Error(`Manual-work multiplier must be formula evidence: ${multiplier.key}`);
  }
  const trace = session.engine.evaluateFormula(formulaId, {
    values: {
      [baseMetric]: fact(baseMetric, quantity(port.rate, session.semantics.units.get(unitId)), SOURCE_GAME),
      [multiplier.key]: derived(multiplierEvidence.trace),
    },
  });
  return session.fromTrace(trace);
}

function fixedCoefficient(
  session: CalculationSession,
  port: ProcPort,
  index: number,
  direction: 'input' | 'output',
): CalculatedQuantity {
  const metricId = `manual-work.fixed.${direction}.${index}.solver-rate`;
  const unitId = solverFlowUnitId(port.materialId);
  session.registerMetric({
    id: metricId,
    label: `${nameOf(port.materialId)}${direction === 'input' ? '固定输入速率' : '固定产出速率'}`,
    unitId,
    kind: 'fact',
  });
  return session.direct(metricId, quantity(port.rate, session.semantics.units.get(unitId)), SOURCE_GAME);
}

function evaluateManualWorkProvider(
  context: ProcessCalculationContext<ManualWorkCalculationProviderConfig>,
): ProcessCalculationBundle {
  const process = processById.get(context.config.processId);
  if (!process || process.calculation.providerId !== MANUAL_WORK_CALCULATION_PROVIDER_ID) {
    throw new Error(`Manual-work process disappeared from the catalog: ${context.config.processId}`);
  }
  if (context.identity.processId !== process.id || context.identity.entityId !== process.entityId) {
    throw new Error('Manual-work Provider identity does not match the selected process');
  }

  const effective = effectiveManualRecipePorts(process, context.config.manualWork);
  const session = new CalculationSession(MANUAL_WORK_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: MANUAL_WORK_CALCULATION_PROVIDER_ID,
    providerVersion: MANUAL_WORK_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: MANUAL_WORK_CALCULATION_PROVIDER_ID,
      providerVersion: MANUAL_WORK_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  const autoFactor = automaticBatchDurationFactor(process, effective.stats.normalized);
  const automatic = autoFactor !== 1 && process.batchSeconds != null
    ? buildAutomaticBatchEvidence(session, process.batchSeconds, autoFactor)
    : undefined;
  const common = effective.stats.applicable
    ? buildCommonEvidence(session, process, effective.stats)
    : undefined;

  const expectedRows = [
    ...effective.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...effective.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  const baseRows = [
    ...process.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...process.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  const explainedPorts = baseRows.map(({ port, index, direction }, rowIndex) => {
    const expected = expectedRows[rowIndex];
    if (!expected || expected.direction !== direction || expected.index !== index || expected.port.materialId !== port.materialId) {
      throw new Error(`Manual-work port ordering changed for ${process.id}`);
    }
    const workEvidence = common ?? (port.rateBasis !== 'active' ? automatic : undefined);
    const solverCoefficient = workEvidence
      ? buildFormulaCoefficient({ session, port, index, direction, common: workEvidence })
      : fixedCoefficient(session, port, index, direction);
    assertQuantity(
      `${process.id}/${direction}/${port.materialId}/${index}`,
      solverCoefficient,
      expected.port.rate,
      solverFlowUnitId(port.materialId),
      session,
    );
    builder.metric(solverCoefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `manual-work.port.${direction}.${index}.player`,
      label: `${nameOf(port.materialId)}${direction === 'input' ? '每周期输入量' : '每周期产出量'}`,
      materialId: port.materialId,
      unitLabel: context.identity.unitLabel,
      solverCoefficient,
    });
    builder.metric(playerValue);

    let temperature: CalculatedQuantity | undefined;
    if (direction === 'output' && port.temperatureC != null && Number.isFinite(port.temperatureC)) {
      const temperatureMetric = `manual-work.port.${direction}.${index}.temperature`;
      session.registerMetric({
        id: temperatureMetric,
        label: `${nameOf(port.materialId)}固定产出温度`,
        unitId: 'celsius',
        kind: 'fact',
      });
      temperature = session.direct(
        temperatureMetric,
        quantity(port.temperatureC, session.semantics.units.get('celsius')),
        SOURCE_GAME,
      );
      builder.metric(temperature);
    }

    const explained = createExplainedPort({
      portKey: `${process.id}/${direction}/${port.materialId}/material/${index}`,
      direction,
      materialId: port.materialId,
      ...(port.itemMaterial ? { itemMaterial: port.itemMaterial } : {}),
      role: port.materialId === 'Heat' ? 'heat' : 'material',
      playerValue,
      solverCoefficient,
      ...(temperature ? { temperature } : {}),
      display: {
        mode: 'coefficient',
        unitId: playerFlowUnitId(port.materialId, context.identity.unitLabel),
      },
      session,
    });
    builder.visiblePort(explained);
    return explained;
  });
  (common ?? automatic)?.metrics().forEach((metric) => builder.metric(metric));
  builder.recipe(process.id, process.name, explainedPorts);
  builder.diagnostic({
    level: 'info',
    code: common || automatic ? 'manual-work-native-formula' : 'manual-work-fixed-automatic-recipe',
    message: common
      ? '当前端口由人工工作效率与设施长期稳态公式计算。'
      : automatic ? '仅自动批次端口乘批次吞吐倍率，活跃时的固定端口不变。'
        : '该目录过程不受人工工作效率影响，端口保持游戏数据中的固定值。',
  });
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  processId: string,
  manualWork: Readonly<NormalizedManualWorkConfig>,
): ProviderScenario<ManualWorkCalculationProviderConfig> {
  return Object.freeze({
    scenarioId,
    label,
    config: Object.freeze({ processId, manualWork: Object.freeze({ ...manualWork }) }),
  });
}

function scenarioKey(config: Readonly<NormalizedManualWorkConfig>): string {
  return `${config.attributeLevel}/${config.lit ? 1 : 0}/${config.inLaboratory ? 1 : 0}/${config.studyToolsCount ?? 0}/${config.fabricatorSupport ? 1 : 0}`;
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<ManualWorkCalculationProviderConfig>[] {
  const process = processById.get(identity.processId);
  if (!process || process.calculation.providerId !== MANUAL_WORK_CALCULATION_PROVIDER_ID) return Object.freeze([]);
  let current = normalizeManualWorkConfig(process.entityId, {});
  if (baseConfig != null) {
    try {
      current = normalizeManualWorkProviderConfig(baseConfig).manualWork;
    } catch {
      current = normalizeManualWorkConfig(process.entityId, {});
    }
  }
  if (!isManualWorkProcess(process)) {
    const baseline = scenario('current', '目录固定配方', process.id, current);
    if (!automaticBatchSupportOf(process)) return Object.freeze([baseline]);
    const other = normalizeManualWorkConfig(process.entityId, {
      ...current, fabricatorSupport: !current.fabricatorSupport,
    });
    return Object.freeze([baseline, scenario('automatic-batch-support', '自动批次支援工具', process.id, other)]);
  }

  const candidates = [
    scenario('current', '当前工作条件', process.id, current),
    scenario('baseline', '属性 0、无额外工作区加成', process.id, normalizeManualWorkConfig(process.entityId, {})),
    scenario('skilled-lit', '属性 10、明亮工作区与可用实验室', process.id, normalizeManualWorkConfig(process.entityId, {
      attributeLevel: 10,
      lit: true,
      inLaboratory: true,
    })),
    ...(process.entityId === 'Smoker' || process.entityId === 'FoodDehydrator' ? [
      scenario('kitchen-tools', '烹饪工具缩短自动生产阶段', process.id, normalizeManualWorkConfig(process.entityId, {
        attributeLevel: 0, fabricatorSupport: true,
      })),
    ] : []),
    scenario('minimum-speed', '负属性触发最低工作速度', process.id, normalizeManualWorkConfig(process.entityId, {
      attributeLevel: -20,
      lit: false,
      inLaboratory: false,
    })),
  ];
  const seen = new Set<string>();
  return Object.freeze(candidates.filter((item) => {
    const key = scenarioKey(item.config.manualWork);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }));
}

export const manualWorkCalculationProvider: CalculationProvider<ManualWorkCalculationProviderConfig> = Object.freeze({
  id: MANUAL_WORK_CALCULATION_PROVIDER_ID,
  version: MANUAL_WORK_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '人工工作与批次配方',
    owner: 'calculation-provider/manual-work',
    maturity: 'native' as const,
    evidencePolicy: Object.freeze({ mode: 'native-only' as const }),
  }),
  normalize: normalizeManualWorkProviderConfig,
  evaluate: evaluateManualWorkProvider,
  scenarios: providerScenarios,
});

/** Narrow test seam: production still dispatches only through the registry. */
export function calculateManualWorkBundleForCheck(
  process: Process,
  manualWork: Readonly<NormalizedManualWorkConfig>,
): ProcessCalculationBundle {
  if (process.calculation.providerId !== MANUAL_WORK_CALCULATION_PROVIDER_ID) {
    throw new Error('Process is not bound to manual-work');
  }
  const config = normalizeManualWorkProviderConfig({ processId: process.id, manualWork });
  return evaluateManualWorkProvider({
    identity: Object.freeze({
      processId: process.id,
      kind: process.kind,
      entityId: process.entityId,
      entityName: process.entityName,
      unitLabel: process.unitLabel,
    }),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
}
