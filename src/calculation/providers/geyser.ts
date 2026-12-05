import type { GeyserConfig } from '../../types';
import {
  GEYSER_BOOST_PER_TUNER,
  GEYSER_MAX_TUNERS,
  deriveGeyserStats,
  geyserActiveAvgMaxGs,
  geyserActiveAvgMinGs,
  geyserPorts,
  geyserTypicalIterationSeconds,
  geyserTypicalYearCycles,
  geysers,
  nameOf,
  normalizeGeyserConfig,
  type GeyserPorts,
} from '../../data/database';
import {
  add,
  asUnit,
  condition,
  conditional,
  constant,
  derived,
  divide,
  fact,
  input,
  multiply,
  nearest,
  quantity,
  type CalculationBinding,
  type CalculationTrace,
  type CalculationValue,
  type ConditionBinding,
  type Expression,
} from '../../explain/core';
import {
  CalculationSession,
  ProcessCalculationBundleBuilder,
  calculationFingerprint,
  createExplainedPort,
  type CalculatedQuantity,
  type CalculationProvider,
  type ExplainedPort,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
  type ProcessIdentity,
  type ProviderCapability,
} from '../runtime';
import { playerFlowUnitId, projectPlayerFlowValue } from './playerFlow';

export const GEYSER_CALCULATION_PROVIDER_ID = 'geyser';
export const GEYSER_CALCULATION_PROVIDER_VERSION = 2;

type GeyserRecord = Record<string, any>;

export type GeyserCalculationProviderConfig = Readonly<{
  geyserId: string;
  geyser: GeyserConfig;
}>;

const SOURCE_GAME = 'geyser.source.game-data';
const SOURCE_CONFIG = 'geyser.source.current-config';
const SOURCE_RULE = 'geyser.source.model-rule';
const SOURCE_PHASE = 'geyser.source.phase-rule';

const CONDITION_QUICK = 'geyser.condition.quick-mode';
const CONDITION_GAME_PEAK = 'geyser.condition.game-peak-input';
const CONDITION_GAME_AVERAGE = 'geyser.condition.game-average-input';
const CONDITION_ERUPTION_POSITIVE = 'geyser.condition.eruption-positive';
const CONDITION_ERUPTION_FRACTION_POSITIVE = 'geyser.condition.eruption-fraction-positive';
const CONDITION_TUNED = 'geyser.condition.tuned';
const CONDITION_PHASE_CHANGED = 'geyser.condition.phase-changed';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function stripGeyserPrefix(value: string): string {
  return value.startsWith('geyser/') ? value.slice('geyser/'.length) : value;
}

function geyserById(id: string): GeyserRecord {
  const found = (geysers as GeyserRecord[]).find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Unknown geyser calculation target: ${id}`);
  return found;
}

function geyserIdFromRaw(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.geyserId === 'string') return stripGeyserPrefix(raw.geyserId);
  if (typeof raw.entityId === 'string') return stripGeyserPrefix(raw.entityId);
  if (isRecord(raw.identity) && typeof raw.identity.entityId === 'string') {
    return stripGeyserPrefix(raw.identity.entityId);
  }
  if (isRecord(raw.process) && isRecord(raw.process.identity) && typeof raw.process.identity.entityId === 'string') {
    return stripGeyserPrefix(raw.process.identity.entityId);
  }
  return undefined;
}

function geyserConfigFromRaw(raw: Record<string, unknown>): GeyserConfig {
  if (isRecord(raw.geyser)) return raw.geyser as GeyserConfig;
  if (isRecord(raw.nodeData) && isRecord(raw.nodeData.geyser)) return raw.nodeData.geyser as GeyserConfig;
  return {};
}

export function normalizeGeyserProviderConfig(rawConfig: unknown): GeyserCalculationProviderConfig {
  if (!isRecord(rawConfig)) throw new Error('Geyser Provider requires an object config');
  const geyserId = geyserIdFromRaw(rawConfig);
  if (!geyserId) throw new Error('Geyser Provider requires a geyser identity');
  const geyser = geyserById(geyserId);
  return Object.freeze({
    geyserId,
    geyser: Object.freeze({ ...normalizeGeyserConfig(geyser, geyserConfigFromRaw(rawConfig)) }),
  });
}

function metricId(name: string): string {
  return `geyser.${name}`;
}

function formulaId(name: string): string {
  return `formula.geyser.${name}`;
}

function registerSemantics(session: CalculationSession): void {
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_CONFIG, label: '当前设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '间歇泉产出规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_PHASE, label: '物质相变与质量分配规则', kind: 'model-processing' });

  const conditions: readonly [string, string][] = [
    [CONDITION_QUICK, '使用快速估算模式'],
    [CONDITION_GAME_PEAK, '游戏面板填写喷发峰值'],
    [CONDITION_GAME_AVERAGE, '游戏面板填写全周期平均值'],
    [CONDITION_ERUPTION_POSITIVE, '喷发时间占比大于零'],
    [CONDITION_ERUPTION_FRACTION_POSITIVE, '全周期实际喷发占比大于零'],
    [CONDITION_TUNED, '启用地质调谐'],
    [CONDITION_PHASE_CHANGED, '调谐温度触发物质相变'],
  ];
  for (const [id, label] of conditions) session.registerCondition({ id, label });
}

function makeConditions(ports: GeyserPorts): readonly ConditionBinding[] {
  const stats = ports.meta.stats;
  const bindings: readonly [string, boolean, string][] = [
    [CONDITION_QUICK, stats.mode === 'quick', SOURCE_CONFIG],
    [CONDITION_GAME_PEAK, stats.mode === 'game' && stats.rateInputMode === 'peak', SOURCE_CONFIG],
    [CONDITION_GAME_AVERAGE, stats.mode === 'game' && stats.rateInputMode === 'average', SOURCE_CONFIG],
    [CONDITION_ERUPTION_POSITIVE, stats.eruptionPct > 0, SOURCE_RULE],
    [CONDITION_ERUPTION_FRACTION_POSITIVE, stats.eruptionFraction > 0, SOURCE_RULE],
    [CONDITION_TUNED, ports.meta.tuners > 0, SOURCE_CONFIG],
    [CONDITION_PHASE_CHANGED, ports.meta.phaseChanged, SOURCE_PHASE],
  ];
  return Object.freeze(bindings.map(([id, value, sourceId]) => condition(id, value, sourceId)));
}

function conditionMap(bindings: readonly ConditionBinding[]): Readonly<Record<string, ConditionBinding>> {
  return Object.freeze(Object.fromEntries(bindings.map((binding) => [binding.id, binding])));
}

function constantValue(session: CalculationSession, value: number, unitId = 'scalar', visible = false): Expression {
  return constant(quantity(value, session.semantics.units.get(unitId)), { visible });
}

function quantityNumber(value: CalculationValue, expectedUnitId: string, session: CalculationSession): number {
  if (value.kind !== 'quantity') throw new Error(`Expected ${expectedUnitId}, received unknown: ${value.reason}`);
  const expected = session.semantics.units.get(expectedUnitId);
  return (value.value * value.unit.scale) / expected.scale;
}

function assertNear(label: string, actual: number, expected: number): void {
  const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
  if (Math.abs(actual - expected) > 1e-8 * scale) {
    throw new Error(`${label} evidence mismatch: ${actual} != ${expected}`);
  }
}

type NativeEvidenceBuilder = Readonly<{
  session: CalculationSession;
  bindings: Record<string, CalculationBinding>;
  conditions: Readonly<Record<string, ConditionBinding>>;
  metrics: CalculatedQuantity[];
}>;

function registerMetric(
  builder: NativeEvidenceBuilder,
  name: string,
  label: string,
  unitId: string,
  kind: 'fact' | 'setting' | 'derived' | 'result' = 'derived',
): string {
  const id = metricId(name);
  builder.session.registerMetric({ id, label, unitId, kind });
  return id;
}

function bindFact(
  builder: NativeEvidenceBuilder,
  name: string,
  label: string,
  unitId: string,
  value: number,
  sourceId: string,
  kind: 'fact' | 'setting' = 'fact',
): string {
  const id = registerMetric(builder, name, label, unitId, kind);
  builder.bindings[id] = fact(id, quantity(value, builder.session.semantics.units.get(unitId)), sourceId);
  return id;
}

function evaluateFormula(
  builder: NativeEvidenceBuilder,
  name: string,
  targetMetric: string,
  expression: Expression,
  options: Readonly<{ outputUnitId?: string; displayDigits?: number }> = {},
): CalculatedQuantity {
  builder.session.formulas.register({
    id: formulaId(name),
    metricId: targetMetric,
    expression,
    ...(options.outputUnitId ? { outputUnitId: options.outputUnitId } : {}),
    ...(options.displayDigits != null ? {
      displayRounding: nearest(options.displayDigits, `边标签保留 ${options.displayDigits} 位小数`),
    } : {}),
    ruleSourceId: SOURCE_RULE,
  });
  const trace: CalculationTrace = builder.session.engine.evaluateFormula(formulaId(name), {
    values: builder.bindings,
    conditions: builder.conditions,
  });
  const calculated = builder.session.fromTrace(trace);
  builder.bindings[targetMetric] = derived(trace);
  builder.metrics.push(calculated);
  return calculated;
}

type DynamicCommonEvidence = Readonly<{
  baseAverage: CalculatedQuantity;
  tunedAverage: CalculatedQuantity;
  eruptionFraction: CalculatedQuantity;
  tunerCount: string;
  temperature: CalculatedQuantity;
}>;

function buildDynamicCommonEvidence(
  builder: NativeEvidenceBuilder,
  geyser: GeyserRecord,
  ports: GeyserPorts,
): DynamicCommonEvidence {
  const stats = ports.meta.stats;
  const config = stats.config;

  const quickActive = bindFact(builder, 'quick-active-average', '活跃期平均产量', 'g/second/process',
    Number(config.activeAvgGs ?? stats.activeAvgGs), SOURCE_CONFIG, 'setting');
  const quickEruption = bindFact(builder, 'quick-eruption-fraction', '活跃期间喷发时间占比', 'scalar',
    Number(config.eruptionPct ?? stats.eruptionPct), SOURCE_CONFIG, 'setting');
  const quickYear = bindFact(builder, 'quick-year-active-fraction', '全年活跃时间占比', 'scalar',
    Number(config.yearPct ?? stats.yearPct), SOURCE_CONFIG, 'setting');

  const gamePeak = bindFact(builder, 'game-peak-rate', '游戏面板喷发峰值', 'g/second/process',
    Number(config.gamePeakRateGs ?? geyser.peakRate ?? 0), SOURCE_CONFIG, 'setting');
  const gameAverage = bindFact(builder, 'game-average-rate', '游戏面板全周期平均产量', 'g/second/process',
    Number(config.gameAverageRateGs ?? geyser.avgRate ?? 0), SOURCE_CONFIG, 'setting');
  const eruptionPeriod = bindFact(builder, 'eruption-period', '喷发周期长度', 'second',
    Number(config.eruptionPeriodSec ?? stats.eruptionPeriodSec), stats.mode === 'game' ? SOURCE_CONFIG : SOURCE_GAME,
    stats.mode === 'game' ? 'setting' : 'fact');
  const eruptionDuration = bindFact(builder, 'eruption-duration', '每次喷发持续时间', 'second',
    Number(config.eruptionDurationSec ?? stats.eruptionDurationSec), stats.mode === 'game' ? SOURCE_CONFIG : SOURCE_GAME,
    stats.mode === 'game' ? 'setting' : 'fact');
  const activePeriod = bindFact(builder, 'active-period', '活跃与休眠周期长度', 'cycle',
    Number(config.activePeriodCycles ?? stats.activePeriodCycles), stats.mode === 'game' ? SOURCE_CONFIG : SOURCE_GAME,
    stats.mode === 'game' ? 'setting' : 'fact');
  const activeDuration = bindFact(builder, 'active-duration', '每轮活跃期长度', 'cycle',
    Number(config.activeDurationCycles ?? stats.activeDurationCycles), stats.mode === 'game' ? SOURCE_CONFIG : SOURCE_GAME,
    stats.mode === 'game' ? 'setting' : 'fact');

  const eruptionPctMetric = registerMetric(builder, 'eruption-percentage', '活跃期间喷发时间占比', 'scalar');
  const eruptionPct = evaluateFormula(builder, 'eruption-percentage', eruptionPctMetric,
    conditional(CONDITION_QUICK,
      input(quickEruption),
      divide(input(eruptionDuration), input(eruptionPeriod))));
  assertNear('eruption percentage', quantityNumber(eruptionPct.exact, 'scalar', builder.session), stats.eruptionPct);

  const yearPctMetric = registerMetric(builder, 'year-active-percentage', '全年活跃时间占比', 'scalar');
  const yearPct = evaluateFormula(builder, 'year-active-percentage', yearPctMetric,
    conditional(CONDITION_QUICK,
      input(quickYear),
      divide(input(activeDuration), input(activePeriod))));
  assertNear('year active percentage', quantityNumber(yearPct.exact, 'scalar', builder.session), stats.yearPct);

  const actualFractionMetric = registerMetric(builder, 'actual-eruption-percentage', '全周期实际喷发时间占比', 'scalar');
  const actualFraction = evaluateFormula(builder, 'actual-eruption-percentage', actualFractionMetric,
    multiply(input(eruptionPctMetric), input(yearPctMetric)));
  assertNear('actual eruption percentage', quantityNumber(actualFraction.exact, 'scalar', builder.session), stats.eruptionFraction);

  const peakMetric = registerMetric(builder, 'peak-rate', '喷发峰值', 'g/second/process');
  const peak = evaluateFormula(builder, 'peak-rate', peakMetric,
    conditional(CONDITION_QUICK,
      conditional(CONDITION_ERUPTION_POSITIVE,
        divide(input(quickActive), input(eruptionPctMetric)),
        constantValue(builder.session, 0, 'g/second/process')),
      conditional(CONDITION_GAME_PEAK,
        input(gamePeak),
        conditional(CONDITION_ERUPTION_FRACTION_POSITIVE,
          divide(input(gameAverage), input(actualFractionMetric)),
          constantValue(builder.session, 0, 'g/second/process')))));
  assertNear('peak rate', quantityNumber(peak.exact, 'g/second/process', builder.session), stats.peakRateGs);

  const activeAverageMetric = registerMetric(builder, 'active-average-rate', '活跃期平均产量', 'g/second/process');
  const activeAverage = evaluateFormula(builder, 'active-average-rate', activeAverageMetric,
    conditional(CONDITION_QUICK,
      input(quickActive),
      multiply(input(peakMetric), input(eruptionPctMetric))));
  assertNear('active average rate', quantityNumber(activeAverage.exact, 'g/second/process', builder.session), stats.activeAvgGs);

  const baseAverageMetric = registerMetric(builder, 'base-average-rate', '未调谐长期平均产量', 'g/second/process');
  const baseAverageExpression = conditional(
    CONDITION_QUICK,
    multiply(input(quickActive), input(yearPctMetric)),
    conditional(
      CONDITION_GAME_AVERAGE,
      input(gameAverage),
      multiply(input(gamePeak), input(actualFractionMetric)),
    ),
  );
  const baseAverage = evaluateFormula(builder, 'base-average-rate', baseAverageMetric, baseAverageExpression);
  assertNear('base average rate', quantityNumber(baseAverage.exact, 'g/second/process', builder.session), stats.baseAverageRateGs);

  const activeMassMetric = registerMetric(builder, 'active-mass-per-cycle', '活跃期每周期产量', 'kg/cycle/process');
  const activeMass = evaluateFormula(builder, 'active-mass-per-cycle', activeMassMetric,
    asUnit(input(activeAverageMetric), 'kg/cycle/process'), { outputUnitId: 'kg/cycle/process' });
  assertNear('active mass per cycle', quantityNumber(activeMass.exact, 'kg/cycle/process', builder.session), stats.rateKgPerCycle);

  const tunerCount = bindFact(builder, 'tuner-count', '地质调谐仪数量', 'scalar', ports.meta.tuners, SOURCE_CONFIG, 'setting');
  const boostPerTuner = bindFact(builder, 'boost-per-tuner', '每台地质调谐增产比例', 'scalar', GEYSER_BOOST_PER_TUNER, SOURCE_RULE);
  const boostMetric = registerMetric(builder, 'tuning-multiplier', '地质调谐产量倍率', 'scalar');
  const boost = evaluateFormula(builder, 'tuning-multiplier', boostMetric,
    add(constantValue(builder.session, 1), multiply(input(tunerCount), input(boostPerTuner))));
  assertNear('tuning multiplier', quantityNumber(boost.exact, 'scalar', builder.session), ports.meta.boost);

  const tunedAverageMetric = registerMetric(builder, 'tuned-average-rate', '调谐后长期平均产量', 'g/second/process');
  const tunedAverage = evaluateFormula(builder, 'tuned-average-rate', tunedAverageMetric,
    multiply(input(baseAverageMetric), input(boostMetric)), { displayDigits: 2 });
  assertNear('tuned average rate', quantityNumber(tunedAverage.exact, 'g/second/process', builder.session), ports.meta.tunedAverageRateGs);

  const baseTemperature = bindFact(builder, 'base-output-temperature', '基础产出温度', 'celsius', Number(geyser.tempC ?? 0), SOURCE_GAME);
  const temperaturePerTuner = bindFact(builder, 'temperature-per-tuner', '每台地质调谐温度变化', 'celsius', Number(geyser.tuneTempC ?? 0), SOURCE_GAME);
  const temperatureMetric = registerMetric(builder, 'tuned-output-temperature', '调谐后产出温度', 'celsius');
  const temperature = evaluateFormula(builder, 'tuned-output-temperature', temperatureMetric,
    add(input(baseTemperature), multiply(input(temperaturePerTuner), input(tunerCount))), { displayDigits: 1 });
  assertNear('tuned output temperature', quantityNumber(temperature.exact, 'celsius', builder.session), ports.meta.tunedTempC);

  return Object.freeze({ baseAverage, tunedAverage, eruptionFraction: actualFraction, tunerCount, temperature });
}

function fixedUnitId(materialId: string): string {
  if (materialId === 'Power') return 'watt/process';
  if (materialId === 'Heat') return 'kDTU/second/process';
  return 'g/second/process';
}

function buildFixedPorts(
  session: CalculationSession,
  geyser: GeyserRecord,
  ports: GeyserPorts,
  metrics: CalculatedQuantity[],
  unitLabel: string,
): readonly ExplainedPort[] {
  const explained: ExplainedPort[] = [];
  const rows = [
    ...ports.inputs.map((port, index) => ({ ...port, direction: 'input' as const, index })),
    ...ports.outputs.map((port, index) => ({ ...port, direction: 'output' as const, index })),
  ];
  for (const row of rows) {
    const materialLabel = nameOf(row.materialId);
    const rateKey = metricId(`fixed.${row.direction}.${row.index}.rate`);
    const unitId = fixedUnitId(row.materialId);
    session.registerMetric({
      id: rateKey,
      label: `${materialLabel}${row.direction === 'input' ? '固定消耗量' : '固定产出量'}`,
      unitId,
      kind: 'fact',
    });
    const coefficient = session.direct(
      rateKey,
      quantity(row.rate, session.semantics.units.get(unitId)),
      SOURCE_GAME,
    );
    metrics.push(coefficient);
    const playerValue = projectPlayerFlowValue({
      session,
      key: `${rateKey}.player`,
      label: `${materialLabel}${row.direction === 'input' ? '每周期消耗量' : '每周期产出量'}`,
      materialId: row.materialId,
      unitLabel,
      solverCoefficient: coefficient,
    });
    metrics.push(playerValue);

    let temperature: CalculatedQuantity | undefined;
    if (row.direction === 'output' && row.temperatureC != null && Number.isFinite(row.temperatureC)) {
      const temperatureKey = metricId(`fixed.output.${row.index}.temperature`);
      session.registerMetric({ id: temperatureKey, label: `${materialLabel}固定产出温度`, unitId: 'celsius', kind: 'fact' });
      temperature = session.direct(
        temperatureKey,
        quantity(row.temperatureC, session.semantics.units.get('celsius')),
        SOURCE_GAME,
      );
      metrics.push(temperature);
    }

    explained.push(createExplainedPort({
      portKey: `geyser/${row.direction}/${row.materialId}/material/${row.index}`,
      direction: row.direction,
      materialId: row.materialId,
      role: row.materialId === 'Heat' ? 'heat' : 'material',
      playerValue,
      solverCoefficient: coefficient,
      ...(temperature ? { temperature } : {}),
      session,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(row.materialId, unitLabel), digits: 2 },
    }));
  }
  return Object.freeze(explained);
}

function buildDynamicPorts(
  builder: NativeEvidenceBuilder,
  geyser: GeyserRecord,
  ports: GeyserPorts,
  common: DynamicCommonEvidence,
  unitLabel: string,
): readonly ExplainedPort[] {
  const outputPorts: ExplainedPort[] = [];
  const inputPorts: ExplainedPort[] = [];
  const tunedRate = quantityNumber(common.tunedAverage.exact, 'g/second/process', builder.session);

  ports.outputs.forEach((port, index) => {
    const materialLabel = nameOf(port.materialId);
    const fractionValue = tunedRate > 0 ? port.rate / tunedRate : index === 0 ? 1 : 0;
    const fraction = bindFact(
      builder,
      `output.${index}.mass-fraction`,
      `${materialLabel}质量分配系数`,
      'scalar',
      fractionValue,
      SOURCE_PHASE,
    );
    const rateMetric = registerMetric(builder, `output.${index}.rate`, `${materialLabel}长期平均产量`, 'g/second/process', 'result');
    const coefficient = evaluateFormula(
      builder,
      `output.${index}.rate`,
      rateMetric,
      multiply(input(common.tunedAverage.key), input(fraction)),
      { outputUnitId: 'g/second/process', displayDigits: 2 },
    );
    assertNear(`${materialLabel} output`, quantityNumber(coefficient.exact, 'g/second/process', builder.session), port.rate);
    const playerValue = projectPlayerFlowValue({
      session: builder.session,
      key: `${rateMetric}.player`,
      label: `${materialLabel}每周期产出量`,
      materialId: port.materialId,
      unitLabel,
      solverCoefficient: coefficient,
    });
    builder.metrics.push(playerValue);
    outputPorts.push(createExplainedPort({
      portKey: `geyser/output/${port.materialId}/material/${index}`,
      direction: 'output',
      materialId: port.materialId,
      playerValue,
      solverCoefficient: coefficient,
      temperature: common.temperature,
      session: builder.session,
      display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, unitLabel), digits: 2 },
    }));
  });

  ports.inputs.forEach((port, index) => {
    if (geyser.tuneMat && port.materialId === geyser.tuneMat && ports.meta.tuners > 0) {
      const materialLabel = nameOf(port.materialId);
      const activeMaterial = bindFact(
        builder,
        `input.${index}.active-material`,
        `每台调谐仪喷发期耗材`,
        'kg/cycle/process',
        Number(geyser.tuneQtyKg ?? 0),
        SOURCE_GAME,
      );
      const rateMetric = registerMetric(builder, `input.${index}.rate`, `${materialLabel}长期平均消耗量`, 'g/second/process', 'result');
      const coefficient = evaluateFormula(
        builder,
        `input.${index}.rate`,
        rateMetric,
        asUnit(multiply(
          input(activeMaterial),
          input(common.tunerCount),
          input(common.eruptionFraction.key),
        ), 'g/second/process'),
        { outputUnitId: 'g/second/process', displayDigits: 2 },
      );
      assertNear(`${materialLabel} tuner input`, quantityNumber(coefficient.exact, 'g/second/process', builder.session), port.rate);
      const playerValue = projectPlayerFlowValue({
        session: builder.session,
        key: `${rateMetric}.player`,
        label: `${materialLabel}每周期消耗量`,
        materialId: port.materialId,
        unitLabel,
        solverCoefficient: coefficient,
      });
      builder.metrics.push(playerValue);
      inputPorts.push(createExplainedPort({
        portKey: `geyser/input/${port.materialId}/maintenance/${index}`,
        direction: 'input',
        materialId: port.materialId,
        role: 'maintenance',
        playerValue,
        solverCoefficient: coefficient,
        session: builder.session,
        display: { mode: 'coefficient', unitId: playerFlowUnitId(port.materialId, unitLabel), digits: 2 },
      }));
      return;
    }

    // Every currently supported input is a tuner consumable. A future input
    // family must fail the catalog gate until its rule is implemented; silently
    // converting its numeric value into tracked debt would make a newly added
    // game mechanic look reviewable when it is not.
    throw new Error(`Geyser Provider has no formula for input ${port.materialId} at index ${index}`);
  });

  return Object.freeze([...inputPorts, ...outputPorts]);
}

function evaluateGeyserProvider(
  context: ProcessCalculationContext<GeyserCalculationProviderConfig>,
): ProcessCalculationBundle {
  const geyser = geyserById(context.config.geyserId);
  if (stripGeyserPrefix(context.identity.entityId) !== context.config.geyserId) {
    throw new Error('Geyser Provider identity does not match the selected geyser');
  }

  // This is the one authoritative calculation record. Evidence below is a
  // replayable projection and is shadow-checked against every actual port.
  const ports = geyserPorts(geyser, context.config.geyser);
  const session = new CalculationSession(GEYSER_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const conditions = makeConditions(ports);
  const metrics: CalculatedQuantity[] = [];
  let explainedPorts: readonly ExplainedPort[];

  if (geyser.fixedRate) {
    explainedPorts = buildFixedPorts(session, geyser, ports, metrics, context.identity.unitLabel);
  } else {
    const nativeBuilder: NativeEvidenceBuilder = {
      session,
      bindings: {},
      conditions: conditionMap(conditions),
      metrics,
    };
    const common = buildDynamicCommonEvidence(nativeBuilder, geyser, ports);
    explainedPorts = buildDynamicPorts(nativeBuilder, geyser, ports, common, context.identity.unitLabel);
  }

  const bundle = new ProcessCalculationBundleBuilder({
    providerId: GEYSER_CALCULATION_PROVIDER_ID,
    providerVersion: GEYSER_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: GEYSER_CALCULATION_PROVIDER_ID,
      providerVersion: GEYSER_CALCULATION_PROVIDER_VERSION,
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
  explainedPorts.forEach((port) => bundle.visiblePort(port));
  bundle.recipe('geyser-current-config', context.identity.entityName, explainedPorts);

  const unexplained = explainedPorts.filter((port) => session.evidence(port.playerValue.evidenceKey).kind === 'unexplained');
  if (unexplained.length > 0) {
    bundle.diagnostic({
      level: 'warning',
      code: 'geyser-unmigrated-port-family',
      message: `${unexplained.length} 个新端口尚未迁移为间歇泉原生公式。`,
      evidenceKey: unexplained[0].playerValue.evidenceKey,
    });
  }
  return bundle.build(conditions);
}

function scenarioConfig(geyser: GeyserRecord, config: GeyserConfig): GeyserCalculationProviderConfig {
  return normalizeGeyserProviderConfig({ geyserId: geyser.id, geyser: config });
}

function scenariosFor(identity: ProcessIdentity, baseConfig?: unknown) {
  const geyserId = stripGeyserPrefix(identity.entityId);
  const geyser = geyserById(geyserId);
  const requested = isRecord(baseConfig)
    ? geyserConfigFromRaw(baseConfig)
    : {};
  if (geyser.fixedRate) {
    return Object.freeze([
      Object.freeze({ scenarioId: 'fixed', label: '游戏固定设施', config: scenarioConfig(geyser, requested) }),
    ]);
  }

  const defaults = normalizeGeyserConfig(geyser, requested);
  const eruptionPeriodSec = geyserTypicalIterationSeconds(geyser);
  const activePeriodCycles = geyserTypicalYearCycles(geyser);
  const quickBase = { ...defaults, mode: 'quick' as const };
  return Object.freeze([
    Object.freeze({ scenarioId: 'quick-current', label: '快速估算', config: scenarioConfig(geyser, quickBase) }),
    Object.freeze({
      scenarioId: 'quick-minimum',
      label: '快速估算下限',
      config: scenarioConfig(geyser, {
        mode: 'quick', tuners: 0,
        activeAvgGs: geyserActiveAvgMinGs(geyser),
        eruptionPct: Number.isFinite(geyser.iterPctMin) ? geyser.iterPctMin : 0,
        yearPct: Number.isFinite(geyser.yearPctMin) ? geyser.yearPctMin : 0,
      }),
    }),
    Object.freeze({
      scenarioId: 'quick-maximum',
      label: '快速估算上限',
      config: scenarioConfig(geyser, {
        mode: 'quick', tuners: GEYSER_MAX_TUNERS,
        activeAvgGs: geyserActiveAvgMaxGs(geyser),
        eruptionPct: Number.isFinite(geyser.iterPctMax) ? geyser.iterPctMax : 1,
        yearPct: Number.isFinite(geyser.yearPctMax) ? geyser.yearPctMax : 1,
      }),
    }),
    Object.freeze({
      scenarioId: 'game-peak',
      label: '游戏面板峰值',
      config: scenarioConfig(geyser, {
        mode: 'game', gameRateMode: 'peak', gamePeakRateGs: Number(geyser.peakRate ?? 0),
        eruptionPeriodSec,
        eruptionDurationSec: eruptionPeriodSec * Number(defaults.eruptionPct ?? 0),
        activePeriodCycles,
        activeDurationCycles: activePeriodCycles * Number(defaults.yearPct ?? 0),
        tuners: Number(defaults.tuners ?? 0),
      }),
    }),
    Object.freeze({
      scenarioId: 'game-average',
      label: '游戏面板平均值',
      config: scenarioConfig(geyser, {
        mode: 'game', gameRateMode: 'average', gameAverageRateGs: Number(geyser.avgRate ?? 0),
        eruptionPeriodSec,
        eruptionDurationSec: eruptionPeriodSec * Number(defaults.eruptionPct ?? 0),
        activePeriodCycles,
        activeDurationCycles: activePeriodCycles * Number(defaults.yearPct ?? 0),
        tuners: Number(defaults.tuners ?? 0),
      }),
    }),
    Object.freeze({
      scenarioId: 'one-geotuner',
      label: '一台地质调谐仪',
      config: scenarioConfig(geyser, { ...quickBase, tuners: 1 }),
    }),
    Object.freeze({
      scenarioId: 'five-geotuners',
      label: '五台地质调谐仪',
      config: scenarioConfig(geyser, { ...quickBase, tuners: GEYSER_MAX_TUNERS }),
    }),
  ]);
}

export const geyserCalculationProvider: CalculationProvider<GeyserCalculationProviderConfig> = Object.freeze({
  id: GEYSER_CALCULATION_PROVIDER_ID,
  version: GEYSER_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '间歇泉与地质调谐',
    owner: 'calculation-provider/geyser',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeGeyserProviderConfig,
  evaluate: evaluateGeyserProvider,
  capabilities(identity: ProcessIdentity, baseConfig?: unknown) {
    const geyserId = stripGeyserPrefix(identity.entityId);
    const geyser = geyserById(geyserId);
    if (geyser.fixedRate || !geyser.tuneMat) return Object.freeze([]);
    const requested = isRecord(baseConfig) ? geyserConfigFromRaw(baseConfig) : {};
    const defaults = normalizeGeyserConfig(geyser, requested);
    const quickBase: GeyserConfig = { ...defaults, mode: 'quick', tuners: 0 };
    const basePorts = geyserPorts(geyser, quickBase);
    const baseInputs = new Set(basePorts.inputs.map((port) => port.materialId));
    const baseOutputs = new Set(basePorts.outputs.map((port) => port.materialId));
    const capabilities: ProviderCapability<GeyserCalculationProviderConfig>[] = [];
    const firstTunerConfig = scenarioConfig(geyser, { ...quickBase, tuners: 1 });
    const firstTunerPorts = geyserPorts(geyser, firstTunerConfig.geyser);
    for (const inputPort of firstTunerPorts.inputs) {
      if (baseInputs.has(inputPort.materialId)) continue;
      capabilities.push(Object.freeze({
        capabilityId: `geotuner-input:${inputPort.materialId}`,
        label: `地质调谐 · 消耗${nameOf(inputPort.materialId)}`,
        visibility: 'advanced',
        config: firstTunerConfig,
        expose: Object.freeze([
          Object.freeze({ direction: 'input' as const, materialId: inputPort.materialId }),
        ]),
      }));
    }
    const exposedOutputs = new Set<string>();
    for (let tuners = 1; tuners <= GEYSER_MAX_TUNERS; tuners += 1) {
      const config = scenarioConfig(geyser, { ...quickBase, tuners });
      const ports = geyserPorts(geyser, config.geyser);
      for (const outputPort of ports.outputs) {
        if (baseOutputs.has(outputPort.materialId) || exposedOutputs.has(outputPort.materialId)) continue;
        exposedOutputs.add(outputPort.materialId);
        capabilities.push(Object.freeze({
          capabilityId: `geotuner-output:${tuners}:${outputPort.materialId}`,
          label: `${tuners} 台地质调谐 · 产出${nameOf(outputPort.materialId)}`,
          visibility: 'advanced',
          config,
          expose: Object.freeze([
            Object.freeze({ direction: 'output' as const, materialId: outputPort.materialId }),
          ]),
        }));
      }
    }
    return Object.freeze(capabilities);
  },
  scenarios: scenariosFor,
});

/** Public helper for tests and callers that need the normalized record. */
export function currentGeyserCalculation(
  geyserId: string,
  config: GeyserConfig = {},
): Readonly<{ config: GeyserCalculationProviderConfig; stats: ReturnType<typeof deriveGeyserStats>; ports: GeyserPorts }> {
  const geyser = geyserById(geyserId);
  const normalized = normalizeGeyserProviderConfig({ geyserId, geyser: config });
  const ports = geyserPorts(geyser, normalized.geyser);
  return Object.freeze({ config: normalized, stats: ports.meta.stats, ports });
}
