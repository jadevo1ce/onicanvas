import { nameOf } from '../../data/database';
import {
  PHASE_CHANGE_HYSTERESIS_C,
  canTemperatureChangeMaterial,
  defaultTransitionTemperatureC,
  kelvinToCelsius,
  materialTemperatureRangeC,
  specificHeatCapacityOf,
  transitionCalculationRecord,
  transitionForProcessId,
  transitionThermalMaterialId,
  type TransitionCalculationRecord,
} from '../../data/heatModel';
import { processById, type Process } from '../../data/processes';
import {
  add,
  asUnit,
  condition,
  conditional,
  constant,
  derived,
  fact,
  input,
  maximum,
  minimum,
  multiply,
  nearest,
  quantity,
  subtract,
  unknownValue,
  type CalculationBinding,
  type ConditionBinding,
  type Expression,
  type TraceCoverage,
} from '../../explain/core';
import type { TransitionNodeConfig } from '../../types';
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
  type ProviderScenario,
} from '../runtime';

export const THERMAL_TRANSITION_CALCULATION_PROVIDER_ID = 'thermal-transition';
// v2: 元素格自然挥发按游戏 sublimateEfficiency 结算，不再统一伪装成 1:1。
export const THERMAL_TRANSITION_CALCULATION_PROVIDER_VERSION = 2;

export type ThermalTransitionCalculationProviderConfig = Readonly<{
  processId: string;
  transition: Readonly<TransitionNodeConfig>;
}>;

const SOURCE_GAME = 'thermal-transition.source.game-data';
const SOURCE_SETTING = 'thermal-transition.source.current-setting';
const SOURCE_RULE = 'thermal-transition.source.model-rule';
const SOURCE_SOLVER = 'thermal-transition.source.graph-solver';

const CONDITION_FORCED = 'thermal-transition.condition.forced';
const CONDITION_PHASE_OVERRIDE = 'thermal-transition.condition.phase-override';
const CONDITION_HEAT_COMPUTABLE = 'thermal-transition.condition.heat-computable';

type EvidenceContext = Readonly<{
  session: CalculationSession;
  builder: ProcessCalculationBundleBuilder;
  conditions: Readonly<Record<string, ConditionBinding>>;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function transitionProcess(processId: string): Process {
  const process = processById.get(processId);
  if (!process || process.kind !== 'transition') {
    throw new Error('Thermal transition Provider requires a registered transition process');
  }
  return process;
}

function processIdFromRaw(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.processId === 'string') return raw.processId;
  if (isRecord(raw.process)) {
    if (typeof raw.process.id === 'string') return raw.process.id;
    if (isRecord(raw.process.identity) && typeof raw.process.identity.processId === 'string') {
      return raw.process.identity.processId;
    }
  }
  if (isRecord(raw.nodeData) && typeof raw.nodeData.processId === 'string') return raw.nodeData.processId;
  return undefined;
}

function transitionConfigFromRaw(raw: Record<string, unknown>): TransitionNodeConfig {
  const source = isRecord(raw.transition)
    ? raw.transition
    : isRecord(raw.nodeData) && isRecord(raw.nodeData.transition)
      ? raw.nodeData.transition
      : {};
  return Object.freeze({
    ...(finite(source.fromC) ? { fromC: source.fromC } : {}),
    ...(source.fromCMode === 'manual' || source.fromCMode === 'fromHeat' ? { fromCMode: source.fromCMode } : {}),
    ...(finite(source.phaseC) ? { phaseC: source.phaseC } : {}),
    ...(source.phaseCMode === 'manual' || source.phaseCMode === 'fromHeat' ? { phaseCMode: source.phaseCMode } : {}),
    ...(source.heatMode === 'normal' || source.heatMode === 'ignore' ? { heatMode: source.heatMode } : {}),
    ...(finite(source.fromTempEditedAt) ? { fromTempEditedAt: Math.max(0, source.fromTempEditedAt) } : {}),
    ...(finite(source.phaseTempEditedAt) ? { phaseTempEditedAt: Math.max(0, source.phaseTempEditedAt) } : {}),
  });
}

export function normalizeThermalTransitionProviderConfig(
  rawConfig: unknown,
): ThermalTransitionCalculationProviderConfig {
  if (!isRecord(rawConfig)) throw new Error('Thermal transition Provider requires an object config');
  const processId = processIdFromRaw(rawConfig);
  if (!processId) throw new Error('Thermal transition Provider requires a process identity');
  transitionProcess(processId);
  return Object.freeze({
    processId,
    transition: transitionConfigFromRaw(rawConfig),
  });
}

function registerSemantics(session: CalculationSession): void {
  const units = session.semantics.units;
  if (!units.has('transition-specific-heat')) {
    // g/s·单位过程 × 此单位 × °C -> kDTU/s·单位过程。
    // 1 g/s = 0.001 kg/s，现有质量流单位以 kg/周期为规范量，故 scale=1/600。
    units.register({
      id: 'transition-specific-heat',
      symbol: 'kDTU/kg·°C',
      dimension: { heat: 1, mass: -1, temperature: -1 },
      scale: 1 / 600,
    });
  }
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前相变设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_RULE, label: '物质相变与热量规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_SOLVER, label: '当前计算图热量方程', kind: 'solver' });
  session.registerCondition({ id: CONDITION_FORCED, label: '强制相变：100% 转化为主产物，无副产物' });
  session.registerCondition({ id: CONDITION_PHASE_OVERRIDE, label: '使用手动相变温度' });
  session.registerCondition({ id: CONDITION_HEAT_COMPUTABLE, label: '当前相变计入热量平衡' });
}

function conditionBindings(
  process: Process,
  record: TransitionCalculationRecord,
  requested: Readonly<TransitionNodeConfig>,
): readonly ConditionBinding[] {
  return Object.freeze([
    condition(CONDITION_FORCED, record.meta.forced, SOURCE_RULE),
    condition(CONDITION_PHASE_OVERRIDE,
      requested.phaseCMode !== 'fromHeat' && finite(requested.phaseC), SOURCE_SETTING),
    condition(CONDITION_HEAT_COMPUTABLE,
      record.meta.config.heatMode !== 'ignore',
      SOURCE_RULE),
  ]);
}

function conditionsById(bindings: readonly ConditionBinding[]): Readonly<Record<string, ConditionBinding>> {
  return Object.freeze(Object.fromEntries(bindings.map((binding) => [binding.id, binding])));
}

function directMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  value: number,
  sourceId: string,
): CalculatedQuantity {
  context.session.registerMetric({ id: key, label, unitId, kind: 'fact' });
  const calculated = context.session.direct(
    key,
    quantity(value, context.session.semantics.units.get(unitId)),
    sourceId,
  );
  context.builder.metric(calculated);
  return calculated;
}

function factBinding(context: EvidenceContext, calculated: CalculatedQuantity): CalculationBinding {
  const evidence = context.session.evidence(calculated.evidenceKey);
  if (evidence.kind === 'formula') return derived(evidence.trace);
  if (evidence.kind === 'direct') return fact(calculated.key, calculated.exact, evidence.sourceId);
  throw new Error('Only native direct or formula evidence can feed a transition formula');
}

function inputFact(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  value: ReturnType<typeof quantity> | ReturnType<typeof unknownValue>,
  sourceId: string,
  kind: 'fact' | 'setting' | 'constraint' = 'fact',
): CalculationBinding {
  context.session.registerMetric({ id: key, label, unitId, kind });
  return fact(key, value, sourceId);
}

function formulaMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  expression: Expression,
  bindings: Readonly<Record<string, CalculationBinding>>,
  displayDigits?: number,
  coverage?: TraceCoverage,
): CalculatedQuantity {
  context.session.registerMetric({ id: key, label, unitId, kind: 'result' });
  context.session.formulas.register({
    id: `formula.${key}`,
    metricId: key,
    expression,
    outputUnitId: unitId,
    ...(displayDigits != null
      ? { displayRounding: nearest(displayDigits, `边标签保留 ${displayDigits} 位小数`) }
      : {}),
    ruleSourceId: SOURCE_RULE,
  });
  const calculated = context.session.fromTrace(context.session.engine.evaluateFormula(`formula.${key}`, {
    values: bindings,
    conditions: context.conditions,
    ...(coverage ? { coverage } : {}),
  }));
  context.builder.metric(calculated);
  return calculated;
}

function unresolvedFormulaMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  reason: string,
  sourceId: string,
): CalculatedQuantity {
  const inputKey = `${key}.pending-input`;
  const binding = inputFact(
    context,
    inputKey,
    label,
    unitId,
    unknownValue(unitId, reason),
    sourceId,
    sourceId === SOURCE_SETTING ? 'setting' : 'constraint',
  );
  return formulaMetric(
    context,
    key,
    label,
    unitId,
    input(inputKey),
    { [inputKey]: binding },
    undefined,
    Object.freeze({ level: 'partial', mode: 'native', missingMetricIds: Object.freeze([inputKey]) }),
  );
}

function numericValue(calculated: CalculatedQuantity): number | undefined {
  return calculated.exact.kind === 'quantity' ? calculated.exact.value : undefined;
}

function assertNear(label: string, actual: CalculatedQuantity, expected: number): void {
  const value = numericValue(actual);
  const scale = Math.max(1, Math.abs(value ?? 0), Math.abs(expected));
  if (value == null || Math.abs(value - expected) > 1e-9 * scale) {
    throw new Error(`Thermal transition evidence parity failed for ${label}`);
  }
}

function inputTemperatureEvidence(
  context: EvidenceContext,
  process: Process,
  record: TransitionCalculationRecord,
  requested: Readonly<TransitionNodeConfig>,
): CalculatedQuantity {
  const resultKey = 'thermal-transition.temperature.input.result';
  const materialLabel = nameOf(record.meta.inputMaterialId);
  if (requested.fromCMode === 'fromHeat') {
    return unresolvedFormulaMetric(
      context,
      resultKey,
      `${materialLabel}输入温度`,
      'celsius',
      '由当前计算图热量方程确定',
      SOURCE_SOLVER,
    );
  }
  if (!finite(requested.fromC)) {
    return unresolvedFormulaMetric(
      context,
      resultKey,
      `${materialLabel}输入温度`,
      'celsius',
      '尚未指定输入温度',
      SOURCE_SETTING,
    );
  }

  const requestedKey = 'thermal-transition.temperature.input.requested';
  const bindings: Record<string, CalculationBinding> = {
    [requestedKey]: inputFact(
      context,
      requestedKey,
      '设定的输入温度',
      'celsius',
      quantity(requested.fromC, context.session.semantics.units.get('celsius')),
      SOURCE_SETTING,
      'setting',
    ),
  };
  let expression: Expression = input(requestedKey);
  const thermalMaterialId = transitionThermalMaterialId(process.id) ?? record.meta.inputMaterialId;
  const range = materialTemperatureRangeC(thermalMaterialId);
  if (range.maxC != null) {
    const key = 'thermal-transition.temperature.input.maximum';
    const maximumTemperature = directMetric(context, key, `${materialLabel}当前形态最高稳定温度`, 'celsius', range.maxC, SOURCE_GAME);
    bindings[key] = factBinding(context, maximumTemperature);
    expression = minimum(expression, input(key));
  }
  if (range.minC != null) {
    const key = 'thermal-transition.temperature.input.minimum';
    const minimumTemperature = directMetric(context, key, `${materialLabel}当前形态最低稳定温度`, 'celsius', range.minC, SOURCE_GAME);
    bindings[key] = factBinding(context, minimumTemperature);
    expression = maximum(expression, input(key));
  }
  const calculated = formulaMetric(
    context,
    resultKey,
    `${materialLabel}实际输入温度`,
    'celsius',
    expression,
    bindings,
    2,
  );
  assertNear('input temperature', calculated, record.meta.config.fromC);
  return calculated;
}

function phaseTemperatureEvidence(
  context: EvidenceContext,
  record: TransitionCalculationRecord,
  requested: Readonly<TransitionNodeConfig>,
): CalculatedQuantity {
  const resultKey = 'thermal-transition.temperature.phase.result';
  const outputLabel = nameOf(record.meta.outputMaterialIds[0] ?? record.meta.inputMaterialId);
  if (requested.phaseCMode === 'fromHeat') {
    return unresolvedFormulaMetric(
      context,
      resultKey,
      `${outputLabel}相变后温度`,
      'celsius',
      '由当前计算图热量方程确定',
      SOURCE_SOLVER,
    );
  }

  const explicitOverride = finite(requested.phaseC);
  const transition = record.meta.transition;
  const rawPhasePointC = kelvinToCelsius(transition?.temp ?? null);
  if (!explicitOverride && rawPhasePointC == null) {
    return unresolvedFormulaMetric(
      context,
      resultKey,
      `${outputLabel}相变后温度`,
      'celsius',
      '该相变没有固定触发温度',
      SOURCE_SETTING,
    );
  }

  const bindings: Record<string, CalculationBinding> = {};
  let defaultExpression: Expression | undefined;
  let defaultTemperature: CalculatedQuantity | undefined;
  if (rawPhasePointC != null && transition) {
    const pointKey = 'thermal-transition.temperature.phase.game-point';
    const hysteresisKey = 'thermal-transition.temperature.phase.hysteresis';
    const point = directMetric(context, pointKey, '游戏相变临界温度', 'celsius', rawPhasePointC, SOURCE_GAME);
    const signedHysteresis = transition.over ? PHASE_CHANGE_HYSTERESIS_C : -PHASE_CHANGE_HYSTERESIS_C;
    const hysteresis = directMetric(
      context,
      hysteresisKey,
      transition.over ? '升温相变判定余量' : '降温相变判定余量',
      'celsius',
      signedHysteresis,
      SOURCE_RULE,
    );
    bindings[pointKey] = factBinding(context, point);
    bindings[hysteresisKey] = factBinding(context, hysteresis);
    const defaultKey = 'thermal-transition.temperature.phase.default';
    defaultExpression = add(input(pointKey), input(hysteresisKey));
    defaultTemperature = formulaMetric(
      context,
      defaultKey,
      '游戏规则下的相变触发温度',
      'celsius',
      defaultExpression,
      bindings,
      2,
    );
  }

  if (!explicitOverride && defaultTemperature) {
    assertNear('default phase temperature', defaultTemperature, record.meta.config.phaseC);
    return defaultTemperature;
  }

  const settingKey = 'thermal-transition.temperature.phase.setting';
  bindings[settingKey] = inputFact(
    context,
    settingKey,
    '设定的相变温度',
    'celsius',
    quantity(requested.phaseC!, context.session.semantics.units.get('celsius')),
    SOURCE_SETTING,
    'setting',
  );
  if (defaultTemperature) bindings[defaultTemperature.key] = factBinding(context, defaultTemperature);
  const expression = defaultTemperature
    ? conditional(CONDITION_PHASE_OVERRIDE, input(settingKey), input(defaultTemperature.key))
    : input(settingKey);
  const calculated = formulaMetric(
    context,
    resultKey,
    `${outputLabel}实际相变温度`,
    'celsius',
    expression,
    bindings,
    2,
  );
  assertNear('configured phase temperature', calculated, record.meta.config.phaseC);
  return calculated;
}

function naturalPrimaryRate(record: TransitionCalculationRecord): number {
  const transition = record.meta.transition;
  if (!transition) return 1;
  const explicit = transition.outputRates?.find((output) => output.materialId === transition.toId);
  if (explicit) return explicit.rate;
  return 1 - (transition.secondaryId ? transition.secondaryFraction ?? 0 : 0);
}

function forcedOutputEvidence(
  context: EvidenceContext,
  record: TransitionCalculationRecord,
  inputCoefficient: CalculatedQuantity,
  materialId: string,
  expectedRate: number,
): CalculatedQuantity {
  const naturalKey = 'thermal-transition.forced.natural-primary-rate';
  const natural = directMetric(
    context,
    naturalKey,
    `${nameOf(materialId)}普通相变质量占比`,
    'g/second/process',
    naturalPrimaryRate(record),
    SOURCE_GAME,
  );
  const key = 'thermal-transition.forced.primary-output-rate';
  const calculated = formulaMetric(
    context,
    key,
    `${nameOf(materialId)}强制相变产出系数`,
    'g/second/process',
    conditional(CONDITION_FORCED, input(inputCoefficient.key), input(natural.key)),
    {
      [inputCoefficient.key]: factBinding(context, inputCoefficient),
      [natural.key]: factBinding(context, natural),
    },
    9,
  );
  assertNear('forced primary output', calculated, expectedRate);
  return calculated;
}

function heatPortEvidence(
  context: EvidenceContext,
  process: Process,
  record: TransitionCalculationRecord,
  port: Readonly<{ direction: 'input' | 'output'; rate: number; pending?: boolean }>,
  inputCoefficient: CalculatedQuantity,
  inputTemperature: CalculatedQuantity,
  phaseTemperature: CalculatedQuantity,
): CalculatedQuantity {
  const key = `thermal-transition.heat.${port.direction}.rate`;
  const label = port.direction === 'input' ? '相变所需热量系数' : '相变释放热量系数';
  const thermalMaterialId = transitionThermalMaterialId(process.id) ?? record.meta.inputMaterialId;
  const zero = constant(quantity(0, context.session.semantics.units.get('kDTU/second/process')));
  if (record.meta.config.heatMode === 'ignore') {
    const ignoredCandidateKey = `${key}.ignored-candidate`;
    context.session.registerMetric({
      id: ignoredCandidateKey,
      label: '未忽略时的相变热量',
      unitId: 'kDTU/second/process',
      kind: 'constraint',
    });
    return formulaMetric(
      context,
      key,
      label,
      'kDTU/second/process',
      conditional(CONDITION_HEAT_COMPUTABLE, input(ignoredCandidateKey), zero),
      {},
      9,
    );
  }

  const shc = canTemperatureChangeMaterial(thermalMaterialId)
    ? directMetric(
      context,
      'thermal-transition.heat.specific-capacity',
      `${nameOf(thermalMaterialId)}比热容`,
      'transition-specific-heat',
      specificHeatCapacityOf(thermalMaterialId),
      SOURCE_GAME,
    )
    : unresolvedFormulaMetric(
      context,
      'thermal-transition.heat.specific-capacity',
      `${nameOf(thermalMaterialId)}比热容`,
      'transition-specific-heat',
      '当前游戏数据没有可用比热容',
      SOURCE_GAME,
    );
  const temperatureDelta = port.direction === 'input'
    ? subtract(input(phaseTemperature.key), input(inputTemperature.key))
    : subtract(input(inputTemperature.key), input(phaseTemperature.key));
  const rawHeat = asUnit(
    multiply(input(inputCoefficient.key), input(shc.key), temperatureDelta),
    'kDTU/second/process',
  );
  const unresolvedKeys = [inputTemperature, phaseTemperature, shc]
    .filter((value) => value.exact.kind === 'unknown')
    .map((value) => value.key);
  if (port.pending && unresolvedKeys.length === 0) unresolvedKeys.push(`${key}.graph-result`);
  const calculated = formulaMetric(
    context,
    key,
    label,
    'kDTU/second/process',
    maximum(zero, rawHeat),
    {
      [inputCoefficient.key]: factBinding(context, inputCoefficient),
      [shc.key]: factBinding(context, shc),
      [inputTemperature.key]: factBinding(context, inputTemperature),
      [phaseTemperature.key]: factBinding(context, phaseTemperature),
    },
    9,
    unresolvedKeys.length > 0
      ? Object.freeze({
        level: 'partial',
        mode: 'native',
        missingMetricIds: Object.freeze(unresolvedKeys),
      })
      : undefined,
  );
  if (!port.pending) assertNear('heat coefficient', calculated, port.rate);
  return calculated;
}

function evaluateThermalTransition(
  context: ProcessCalculationContext<ThermalTransitionCalculationProviderConfig>,
): ProcessCalculationBundle {
  const process = transitionProcess(context.config.processId);
  if (context.identity.processId !== process.id) {
    throw new Error('Thermal transition Provider identity does not match the selected process');
  }
  const record = transitionCalculationRecord(process, context.config.transition as TransitionNodeConfig);
  const session = new CalculationSession(THERMAL_TRANSITION_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const conditionList = conditionBindings(process, record, context.config.transition);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: THERMAL_TRANSITION_CALCULATION_PROVIDER_ID,
    providerVersion: THERMAL_TRANSITION_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: THERMAL_TRANSITION_CALCULATION_PROVIDER_ID,
      providerVersion: THERMAL_TRANSITION_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  const evidenceContext: EvidenceContext = Object.freeze({
    session,
    builder,
    conditions: conditionsById(conditionList),
  });

  const inputMaterial = record.inputs.find((port) => port.materialId !== 'Heat');
  if (!inputMaterial) throw new Error('Thermal transition record has no material input');
  const inputCoefficient = directMetric(
    evidenceContext,
    'thermal-transition.port.input.material.rate',
    `${nameOf(inputMaterial.materialId)}归一化输入系数`,
    'g/second/process',
    inputMaterial.rate,
    SOURCE_GAME,
  );
  const inputTemperature = inputTemperatureEvidence(
    evidenceContext,
    process,
    record,
    context.config.transition,
  );
  const phaseTemperature = phaseTemperatureEvidence(evidenceContext, record, context.config.transition);

  const explainedPorts: ExplainedPort[] = [];
  const rows = [
    ...record.inputs.map((port, index) => ({ port, index, direction: 'input' as const })),
    ...record.outputs.map((port, index) => ({ port, index, direction: 'output' as const })),
  ];
  for (const row of rows) {
    let coefficient: CalculatedQuantity;
    if (row.port.materialId === 'Heat') {
      coefficient = heatPortEvidence(
        evidenceContext,
        process,
        record,
        { direction: row.direction, rate: row.port.rate, ...(row.port.pending ? { pending: true } : {}) },
        inputCoefficient,
        inputTemperature,
        phaseTemperature,
      );
    } else if (row.direction === 'input') {
      coefficient = inputCoefficient;
      assertNear('material input', coefficient, row.port.rate);
    } else if (record.meta.forced && row.index === 0) {
      coefficient = forcedOutputEvidence(
        evidenceContext,
        record,
        inputCoefficient,
        row.port.materialId,
        row.port.rate,
      );
    } else {
      coefficient = directMetric(
        evidenceContext,
        `thermal-transition.port.output.${row.index}.rate`,
        `${nameOf(row.port.materialId)}质量分配系数`,
        'g/second/process',
        row.port.rate,
        SOURCE_GAME,
      );
      assertNear('material output', coefficient, row.port.rate);
    }
    const explained = createExplainedPort({
      portKey: `thermal-transition/${row.direction}/${row.port.materialId}/${row.port.materialId === 'Heat' ? 'heat' : 'material'}/${row.index}`,
      direction: row.direction,
      materialId: row.port.materialId,
      ...(row.port.itemMaterial ? { itemMaterial: row.port.itemMaterial } : {}),
      role: row.port.materialId === 'Heat' ? 'heat' : 'material',
      playerValue: coefficient,
      solverCoefficient: coefficient,
      ...(row.port.materialId === 'Heat'
        ? {}
        : { temperature: row.direction === 'input' ? inputTemperature : phaseTemperature }),
      display: row.port.materialId === 'Heat'
        ? { mode: 'coefficient', unitId: 'kDTU/second/process', digits: 9 }
        : { mode: 'normalized-ratio', unitId: 'g/second/process', digits: 9 },
      session,
    });
    explainedPorts.push(explained);
    builder.visiblePort(explained);
  }

  builder.recipe('thermal-transition-current-config', process.name, explainedPorts);
  const partialFormulas = session.allEvidence().filter((evidence) => (
    evidence.kind === 'formula' && evidence.coverage.level !== 'full'
  ));
  if (partialFormulas.length > 0) {
    builder.diagnostic({
      level: 'info',
      code: 'thermal-transition-formula-awaiting-input',
      message: `${partialFormulas.length} 项公式结构完整，数值仍等待当前设置或计算图输入。`,
      evidenceKey: partialFormulas[0]?.key,
    });
  }
  const portEvidence = explainedPorts.map((port) => session.evidence(port.playerValue.evidenceKey));
  builder.diagnostic({
    level: 'info',
    code: 'thermal-transition-port-evidence-summary',
    message: `当前相变账本 ${explainedPorts.length} 个端口：${portEvidence.filter((item) => item.kind === 'direct').length} 个游戏事实，${portEvidence.filter((item) => item.kind === 'formula').length} 个原生公式。`,
  });
  return builder.build(conditionList);
}

function scenario(
  processId: string,
  scenarioId: string,
  label: string,
  transition: TransitionNodeConfig,
): ProviderScenario<ThermalTransitionCalculationProviderConfig> {
  return Object.freeze({
    scenarioId,
    label,
    config: Object.freeze({ processId, transition: Object.freeze({ ...transition }) }),
  });
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<ThermalTransitionCalculationProviderConfig>[] {
  const process = transitionProcess(identity.processId);
  const requested = isRecord(baseConfig)
    ? normalizeThermalTransitionProviderConfig(baseConfig).transition
    : Object.freeze({});
  const transition = transitionForProcessId(process.id);
  const phaseDefault = defaultTransitionTemperatureC(process.id);
  const phaseC = transition?.temp != null ? phaseDefault : 100;
  const fromC = transition?.over === false ? phaseC + 10 : phaseC - 10;
  const overridePhaseC = transition?.over === false ? phaseC - 5 : phaseC + 5;
  const overrideFromC = transition?.over === false ? overridePhaseC + 12 : overridePhaseC - 12;
  return Object.freeze([
    scenario(process.id, 'current', '当前设置', requested),
    scenario(process.id, 'complete-temperature', '温度完整', {
      fromC,
      ...(transition?.temp == null ? { phaseC } : {}),
    }),
    scenario(process.id, 'manual-phase-temperature', '手动相变温度', {
      fromC: overrideFromC,
      phaseC: overridePhaseC,
    }),
    scenario(process.id, 'ignore-heat-ledger', '不接入热量平衡', {
      fromC,
      ...(transition?.temp == null ? { phaseC } : {}),
      heatMode: 'ignore',
    }),
    scenario(process.id, 'input-temperature-from-heat', '输入温度由热量方程确定', {
      fromCMode: 'fromHeat',
      ...(transition?.temp == null ? { phaseC } : {}),
    }),
  ]);
}

export const thermalTransitionCalculationProvider: CalculationProvider<ThermalTransitionCalculationProviderConfig> = Object.freeze({
  id: THERMAL_TRANSITION_CALCULATION_PROVIDER_ID,
  version: THERMAL_TRANSITION_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '温度与物质相变',
    owner: 'calculation-provider/thermal-transition',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeThermalTransitionProviderConfig,
  evaluate: evaluateThermalTransition,
  scenarios: providerScenarios,
});

/** Public immutable record for parity checks and future canvas consumers. */
export function currentThermalTransitionCalculation(
  processId: string,
  transition: TransitionNodeConfig = {},
): Readonly<{
  config: ThermalTransitionCalculationProviderConfig;
  record: TransitionCalculationRecord;
}> {
  const process = transitionProcess(processId);
  const config = normalizeThermalTransitionProviderConfig({ processId, transition });
  return Object.freeze({
    config,
    record: transitionCalculationRecord(process, config.transition as TransitionNodeConfig),
  });
}
