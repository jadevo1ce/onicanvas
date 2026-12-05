import { nameOf } from '../../data/database';
import {
  TEMPERATURE_CHANGE,
  isTemperatureChangeProcessId,
  hasCompleteTemperatureChange,
  normalizeTemperatureChangeNodeConfig,
  specificHeatCapacityOf,
  temperatureChangeProcessDirection,
  temperatureChangeNodePorts,
  type TemperatureStep,
  type TemperatureChangeNodePorts,
} from '../../data/heatModel';
import {
  add,
  derived,
  fact,
  input,
  maximum,
  multiply,
  nearest,
  quantity,
  quantitiesNear,
  subtract,
  unknownValue,
  type CalculationBinding,
  type Expression,
  type TraceCoverage,
} from '../../explain/core';
import type { TemperatureChangeNodeConfig } from '../../types';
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

export const TEMPERATURE_CHANGE_CALCULATION_PROVIDER_ID = 'temperature-change';
export const TEMPERATURE_CHANGE_CALCULATION_PROVIDER_VERSION = 3;

export type TemperatureChangeCalculationProviderConfig = Readonly<{
  /** Keeps the distinction between an absent temperature and a normalized default. */
  temperatureChange: Readonly<TemperatureChangeNodeConfig>;
  normalized: Readonly<Required<TemperatureChangeNodeConfig>>;
}>;

const SOURCE_GAME = 'temperature-change.source.game-data';
const SOURCE_SETTING = 'temperature-change.source.current-setting';
const SOURCE_MASS_RULE = 'temperature-change.source.mass-conservation';
const SOURCE_TEMPERATURE_RULE = 'temperature-change.source.temperature-target';
const SOURCE_RULE = 'temperature-change.source.sensible-heat-rule';
const SOURCE_SOLVER = 'temperature-change.source.graph-heat-equation';

type EvidenceContext = Readonly<{
  session: CalculationSession;
  builder: ProcessCalculationBundleBuilder;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function requestedConfig(raw: Record<string, unknown>): TemperatureChangeNodeConfig {
  const source = isRecord(raw.temperatureChange)
    ? raw.temperatureChange
    : isRecord(raw.nodeData) && isRecord(raw.nodeData.temperatureChange)
      ? raw.nodeData.temperatureChange
      : {};
  return Object.freeze({
    ...(typeof source.materialId === 'string' ? { materialId: source.materialId } : {}),
    ...(finite(source.flowGs) ? { flowGs: source.flowGs } : {}),
    ...(finite(source.fromC) ? { fromC: source.fromC } : {}),
    ...(source.fromCMode === 'manual' || source.fromCMode === 'fromHeat'
      ? { fromCMode: source.fromCMode }
      : {}),
    ...(finite(source.toC) ? { toC: source.toC } : {}),
    ...(source.toCMode === 'manual' || source.toCMode === 'fromHeat'
      ? { toCMode: source.toCMode }
      : {}),
    ...(source.heatSide === 'input' || source.heatSide === 'output'
      ? { heatSide: source.heatSide }
      : {}),
    ...(source.heatMode === 'normal' || source.heatMode === 'ignore'
      ? { heatMode: source.heatMode }
      : {}),
    ...(finite(source.fromTempEditedAt) ? { fromTempEditedAt: Math.max(0, source.fromTempEditedAt) } : {}),
    ...(finite(source.toTempEditedAt) ? { toTempEditedAt: Math.max(0, source.toTempEditedAt) } : {}),
  });
}

export function normalizeTemperatureChangeProviderConfig(
  rawConfig: unknown,
): TemperatureChangeCalculationProviderConfig {
  if (!isRecord(rawConfig)) throw new Error('Temperature Change Provider requires an object config');
  const requested = requestedConfig(rawConfig);
  return Object.freeze({
    temperatureChange: requested,
    normalized: Object.freeze(normalizeTemperatureChangeNodeConfig(requested)),
  });
}

function registerSemantics(session: CalculationSession): void {
  if (!session.semantics.units.has('temperature-change-specific-heat')) {
    // g/s·单位过程 × kDTU/(kg·°C) × °C -> kDTU/s·单位过程。
    // g/s 的规范 scale 为 0.6 kg/周期，因此比热容的 scale 为 1/600。
    session.semantics.units.register({
      id: 'temperature-change-specific-heat',
      symbol: 'kDTU/(kg·°C)',
      dimension: { heat: 1, mass: -1, temperature: -1 },
      scale: 1 / 600,
    });
  }
  session.registerSource({ id: SOURCE_GAME, label: '游戏数据', kind: 'game-data' });
  session.registerSource({ id: SOURCE_SETTING, label: '当前温度设置', kind: 'player-setting' });
  session.registerSource({ id: SOURCE_MASS_RULE, label: '物质守恒', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_TEMPERATURE_RULE, label: '温度目标与自动相变规则', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_RULE, label: '显热公式', kind: 'model-rule' });
  session.registerSource({ id: SOURCE_SOLVER, label: '当前计算图热量方程', kind: 'solver' });
}

function bindingFor(context: EvidenceContext, calculated: CalculatedQuantity): CalculationBinding {
  const evidence = context.session.evidence(calculated.evidenceKey);
  if (evidence.kind === 'formula') return derived(evidence.trace);
  if (evidence.kind === 'direct') return fact(evidence.metricId, evidence.exact, evidence.sourceId);
  throw new Error('Temperature Change formulas only accept native direct or formula evidence');
}

function directMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  value: number,
  sourceId: string,
  kind: 'fact' | 'setting' | 'constraint' = 'fact',
): CalculatedQuantity {
  context.session.registerMetric({ id: key, label, unitId, kind });
  const calculated = context.session.direct(
    key,
    quantity(value, context.session.semantics.units.get(unitId)),
    sourceId,
  );
  context.builder.metric(calculated);
  return calculated;
}

function formulaMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  expression: Expression,
  bindings: Readonly<Record<string, CalculationBinding>>,
  options: Readonly<{
    coverage?: TraceCoverage;
    ruleSourceId?: string;
  }> = {},
): CalculatedQuantity {
  const rounding = unitId === 'celsius'
    ? nearest(2, '温度保留两位小数')
    : unitId === 'g/second/process'
      ? nearest(9, '流量系数保留九位小数')
      : nearest(9, '热量系数保留九位小数');
  context.session.registerMetric({ id: key, label, unitId, kind: 'result' });
  context.session.formulas.register({
    id: `formula.${key}`,
    metricId: key,
    expression,
    outputUnitId: unitId,
    displayRounding: rounding,
    ruleSourceId: options.ruleSourceId ?? SOURCE_RULE,
  });
  const calculated = context.session.fromTrace(context.session.engine.evaluateFormula(`formula.${key}`, {
    values: bindings,
    ...(options.coverage ? { coverage: options.coverage } : {}),
  }));
  context.builder.metric(calculated);
  return calculated;
}

function unknownFormulaMetric(
  context: EvidenceContext,
  key: string,
  label: string,
  unitId: string,
  reason: string,
  sourceId: string,
  ruleSourceId: string,
): CalculatedQuantity {
  const inputKey = `${key}.awaiting-value`;
  context.session.registerMetric({
    id: inputKey,
    label,
    unitId,
    kind: sourceId === SOURCE_SETTING ? 'setting' : 'constraint',
  });
  const binding = fact(inputKey, unknownValue(unitId, reason), sourceId);
  return formulaMetric(
    context,
    key,
    label,
    unitId,
    input(inputKey),
    { [inputKey]: binding },
    {
      coverage: Object.freeze({
        level: 'partial',
        mode: 'native',
        missingMetricIds: Object.freeze([inputKey]),
      }),
      ruleSourceId,
    },
  );
}

function temperatureEvidence(
  context: EvidenceContext,
  args: Readonly<{
    side: 'input' | 'output';
    materialId: string;
    requestedC?: number;
    mode: 'manual' | 'fromHeat';
    expectedC: number;
  }>,
): CalculatedQuantity {
  const materialLabel = nameOf(args.materialId);
  const sideLabel = args.side === 'input' ? '输入' : '输出';
  const resultKey = `temperature-change.temperature.${args.side}`;
  if (!finite(args.requestedC)) {
    return unknownFormulaMetric(
      context,
      resultKey,
      `${materialLabel}${sideLabel}温度`,
      'celsius',
      args.mode === 'fromHeat' ? '由当前计算图热量方程确定' : `尚未指定${sideLabel}温度`,
      args.mode === 'fromHeat' ? SOURCE_SOLVER : SOURCE_SETTING,
      SOURCE_TEMPERATURE_RULE,
    );
  }

  const requestedKey = `${resultKey}.requested`;
  context.session.registerMetric({
    id: requestedKey,
    label: args.mode === 'fromHeat' ? `热量方程得到的${sideLabel}温度` : `设定的${sideLabel}温度`,
    unitId: 'celsius',
    kind: args.mode === 'fromHeat' ? 'constraint' : 'setting',
  });
  const sourceId = args.mode === 'fromHeat' ? SOURCE_SOLVER : SOURCE_SETTING;
  const bindings: Record<string, CalculationBinding> = {
    [requestedKey]: fact(
      requestedKey,
      quantity(args.requestedC, context.session.semantics.units.get('celsius')),
      sourceId,
    ),
  };
  const result = formulaMetric(
    context,
    resultKey,
    `${materialLabel}实际${sideLabel}温度`,
    'celsius',
    input(requestedKey),
    bindings,
    { ruleSourceId: SOURCE_TEMPERATURE_RULE },
  );
  if (result.exact.kind !== 'quantity' || Math.abs(result.exact.value - args.expectedC) > 1e-9) {
    throw new Error(`Temperature Change ${sideLabel}温度证据与 heatModel 不一致`);
  }
  return result;
}

function solverBasisHeatEvidence(
  context: EvidenceContext,
  direction: 'input' | 'output',
  complete: boolean,
): CalculatedQuantity {
  const key = `temperature-change.heat.${direction}.solver-basis`;
  const label = direction === 'input' ? '吸热方程求解基准' : '放热方程求解基准';
  if (!complete) {
    return unknownFormulaMetric(
      context,
      key,
      label,
      'kDTU/second/process',
      '温度或热量仍由当前计算图联立确定',
      SOURCE_SOLVER,
      SOURCE_SOLVER,
    );
  }
  const basis = directMetric(
    context,
    `${key}.unit`,
    '热量方程单位基准',
    'kDTU/second/process',
    1,
    SOURCE_RULE,
    'constraint',
  );
  return formulaMetric(
    context,
    key,
    label,
    'kDTU/second/process',
    input(basis.key),
    { [basis.key]: bindingFor(context, basis) },
    { ruleSourceId: SOURCE_SOLVER },
  );
}

function sensibleHeatEvidence(
  context: EvidenceContext,
  args: Readonly<{
    direction: 'input' | 'output';
    materialId: string;
    inputFlow: CalculatedQuantity;
    inputTemperature: CalculatedQuantity;
    outputTemperature: CalculatedQuantity;
    expectedRate: number;
    pending?: boolean;
  }>,
): CalculatedQuantity {
  const materialLabel = nameOf(args.materialId);
  const specificHeat = directMetric(
    context,
    'temperature-change.heat.specific-capacity',
    `${materialLabel}比热容`,
    'temperature-change-specific-heat',
    specificHeatCapacityOf(args.materialId),
    SOURCE_GAME,
  );
  const deltaKey = `temperature-change.heat.${args.direction}.temperature-difference`;
  const zeroCelsius = quantity(0, context.session.semantics.units.get('celsius'));
  const deltaExpression = args.direction === 'input'
    ? maximum(
      { kind: 'constant', quantity: zeroCelsius, visible: true },
      subtract(input(args.outputTemperature.key), input(args.inputTemperature.key)),
    )
    : maximum(
      { kind: 'constant', quantity: zeroCelsius, visible: true },
      subtract(input(args.inputTemperature.key), input(args.outputTemperature.key)),
    );
  const unknownTemperatures = [args.inputTemperature, args.outputTemperature]
    .filter((temperature) => temperature.exact.kind === 'unknown')
    .map((temperature) => temperature.key);
  const partialCoverage = unknownTemperatures.length > 0
    ? Object.freeze({
      level: 'partial' as const,
      mode: 'native' as const,
      missingMetricIds: Object.freeze(unknownTemperatures),
    })
    : undefined;
  const delta = formulaMetric(
    context,
    deltaKey,
    args.direction === 'input' ? '升温幅度' : '降温幅度',
    'celsius',
    deltaExpression,
    {
      [args.inputTemperature.key]: bindingFor(context, args.inputTemperature),
      [args.outputTemperature.key]: bindingFor(context, args.outputTemperature),
    },
    { ...(partialCoverage ? { coverage: partialCoverage } : {}) },
  );
  const heatKey = `temperature-change.heat.${args.direction}.sensible`;
  const heat = formulaMetric(
    context,
    heatKey,
    args.direction === 'input' ? `${materialLabel}吸收热量系数` : `${materialLabel}释放热量系数`,
    'kDTU/second/process',
    multiply(input(args.inputFlow.key), input(specificHeat.key), input(delta.key)),
    {
      [args.inputFlow.key]: bindingFor(context, args.inputFlow),
      [specificHeat.key]: bindingFor(context, specificHeat),
      [delta.key]: bindingFor(context, delta),
    },
    { ...(partialCoverage ? { coverage: partialCoverage } : {}) },
  );
  if (!args.pending) {
    const expected = quantity(args.expectedRate, context.session.semantics.units.get('kDTU/second/process'));
    if (heat.exact.kind !== 'quantity' || !quantitiesNear(heat.exact, expected)) {
      throw new Error('Temperature Change 显热证据与 temperatureChangeNodePorts 不一致');
    }
  }
  return heat;
}

function segmentedSensibleHeatEvidence(
  context: EvidenceContext,
  args: Readonly<{
    direction: 'input' | 'output';
    steps: readonly TemperatureStep[];
    expectedRate: number;
  }>,
): CalculatedQuantity {
  const segmentHeats = args.steps.map((step, index) => {
    const prefix = `temperature-change.heat.${args.direction}.segment.${index}`;
    const flow = directMetric(
      context,
      `${prefix}.flow`,
      `${step.materialName}分段流量系数`,
      'g/second/process',
      step.flowGs,
      SOURCE_MASS_RULE,
      'constraint',
    );
    const specificHeat = directMetric(
      context,
      `${prefix}.specific-capacity`,
      `${step.materialName}比热容`,
      'temperature-change-specific-heat',
      step.specificHeatCapacity,
      SOURCE_GAME,
    );
    const delta = directMetric(
      context,
      `${prefix}.temperature-difference`,
      `${step.materialName}${args.direction === 'input' ? '升温' : '降温'}幅度`,
      'celsius',
      Math.abs(step.toC - step.fromC),
      SOURCE_SETTING,
      'setting',
    );
    return formulaMetric(
      context,
      `${prefix}.sensible`,
      `${step.materialName}分段${args.direction === 'input' ? '吸热' : '放热'}系数`,
      'kDTU/second/process',
      multiply(input(flow.key), input(specificHeat.key), input(delta.key)),
      {
        [flow.key]: bindingFor(context, flow),
        [specificHeat.key]: bindingFor(context, specificHeat),
        [delta.key]: bindingFor(context, delta),
      },
    );
  });
  const totalKey = `temperature-change.heat.${args.direction}.segmented-total`;
  const total = formulaMetric(
    context,
    totalKey,
    args.direction === 'input' ? '跨相变总吸热系数' : '跨相变总放热系数',
    'kDTU/second/process',
    add(...segmentHeats.map((segment) => input(segment.key))),
    Object.fromEntries(segmentHeats.map((segment) => [segment.key, bindingFor(context, segment)])),
  );
  const expected = quantity(args.expectedRate, context.session.semantics.units.get('kDTU/second/process'));
  if (total.exact.kind !== 'quantity' || !quantitiesNear(total.exact, expected)) {
    throw new Error('Temperature Change 分段显热证据与 temperatureChangeNodePorts 不一致');
  }
  return total;
}

function evaluateTemperatureChange(
  context: ProcessCalculationContext<TemperatureChangeCalculationProviderConfig>,
): ProcessCalculationBundle {
  if (!isTemperatureChangeProcessId(context.identity.processId)) {
    throw new Error('Temperature Change Provider identity does not match the selected process');
  }
  const model: TemperatureChangeNodePorts = temperatureChangeNodePorts(
    context.config.temperatureChange,
    context.identity.processId,
  );
  const cfg = context.config.normalized;
  const requested = context.config.temperatureChange;
  const heatIgnored = requested.heatMode === 'ignore';
  const complete = hasCompleteTemperatureChange(requested);
  const session = new CalculationSession(TEMPERATURE_CHANGE_CALCULATION_PROVIDER_ID);
  registerSemantics(session);
  const builder = new ProcessCalculationBundleBuilder({
    providerId: TEMPERATURE_CHANGE_CALCULATION_PROVIDER_ID,
    providerVersion: TEMPERATURE_CHANGE_CALCULATION_PROVIDER_VERSION,
    fingerprint: calculationFingerprint({
      providerId: TEMPERATURE_CHANGE_CALCULATION_PROVIDER_ID,
      providerVersion: TEMPERATURE_CHANGE_CALCULATION_PROVIDER_VERSION,
      identity: context.identity,
      config: context.config,
      gameDataVersion: context.gameDataVersion,
      activeRecipeIds: context.activeRecipeIds,
      graphContext: context.graphContext,
    }),
    normalizedConfig: context.config,
    session,
  });
  const evidenceContext: EvidenceContext = Object.freeze({ session, builder });

  const materialInput = model.inputs.find((port) => port.materialId !== 'Heat');
  const materialOutputs = model.outputs.filter((port) => port.materialId !== 'Heat');
  if (!materialInput || materialOutputs.length === 0) throw new Error('Temperature Change model must expose a material input and at least one output');
  const inputFlow = directMetric(
    evidenceContext,
    'temperature-change.material.input-rate',
    `${nameOf(cfg.materialId)}线性输入基准`,
    'g/second/process',
    materialInput.rate,
    SOURCE_MASS_RULE,
    'constraint',
  );
  const outputFlows = materialOutputs.map((materialOutput, index) => {
    const ratio = directMetric(
      evidenceContext,
      `temperature-change.material.output.${index}.ratio`,
      `${nameOf(materialOutput.materialId)}产出比例`,
      'scalar',
      materialInput.rate > 0 ? materialOutput.rate / materialInput.rate : 0,
      SOURCE_MASS_RULE,
      'constraint',
    );
    const outputFlow = formulaMetric(
      evidenceContext,
      `temperature-change.material.output.${index}.rate`,
      `${nameOf(materialOutput.materialId)}输出流量系数`,
      'g/second/process',
      multiply(input(inputFlow.key), input(ratio.key)),
      {
        [inputFlow.key]: bindingFor(evidenceContext, inputFlow),
        [ratio.key]: bindingFor(evidenceContext, ratio),
      },
      { ruleSourceId: SOURCE_MASS_RULE },
    );
    if (outputFlow.exact.kind !== 'quantity'
      || Math.abs(outputFlow.exact.value - materialOutput.rate) > 1e-9) {
      throw new Error('Temperature Change 物质守恒证据与 temperatureChangeNodePorts 不一致');
    }
    return { materialOutput, outputFlow, index };
  });

  // Ignoring heat means this node is only a 1:1 material identity relation.
  // Do not attach latent/default temperatures to its material ports: doing so
  // would make the explanation layer claim a thermal constraint that the node
  // explicitly opted out of.
  const inputTemperature = heatIgnored ? undefined : temperatureEvidence(evidenceContext, {
    side: 'input',
    materialId: cfg.materialId,
    ...(finite(requested.fromC) ? { requestedC: requested.fromC } : {}),
    mode: cfg.fromCMode,
    expectedC: model.meta.plan.fromC,
  });
  const outputTemperature = heatIgnored ? undefined : temperatureEvidence(evidenceContext, {
    side: 'output',
    materialId: model.meta.plan.outputMaterialId,
    ...(finite(requested.toC) ? { requestedC: requested.toC } : {}),
    mode: cfg.toCMode,
    expectedC: model.meta.plan.toC,
  });

  const explainedPorts: ExplainedPort[] = [];
  const addPort = (port: ExplainedPort) => {
    explainedPorts.push(port);
    builder.visiblePort(port);
  };
  addPort(createExplainedPort({
    portKey: `temperature-change/input/${cfg.materialId}/material`,
    direction: 'input',
    materialId: cfg.materialId,
    role: 'material',
    playerValue: inputFlow,
    solverCoefficient: inputFlow,
    ...(inputTemperature ? { temperature: inputTemperature } : {}),
    display: { mode: 'normalized-ratio', unitId: 'g/second/process', digits: 9 },
    session,
  }));
  for (const { materialOutput, outputFlow, index } of outputFlows) {
    addPort(createExplainedPort({
      portKey: `temperature-change/output/${materialOutput.materialId}/material/${index}`,
      direction: 'output',
      materialId: materialOutput.materialId,
      role: 'material',
      playerValue: outputFlow,
      solverCoefficient: outputFlow,
      ...(outputTemperature ? { temperature: outputTemperature } : {}),
      display: { mode: 'normalized-ratio', unitId: 'g/second/process', digits: 9 },
      session,
    }));
  }

  const heatPort = heatIgnored
    ? undefined
    : [...model.inputs.map((port) => ({ port, direction: 'input' as const })),
        ...model.outputs.map((port) => ({ port, direction: 'output' as const }))]
      .find((row) => row.port.materialId === 'Heat');
  if (heatPort && inputTemperature && outputTemperature) {
    const solvedByHeatEquation = cfg.fromCMode === 'fromHeat' || cfg.toCMode === 'fromHeat';
    const coefficient = solvedByHeatEquation
      ? solverBasisHeatEvidence(evidenceContext, heatPort.direction, complete)
      : model.meta.plan.phaseChanged && complete
        ? segmentedSensibleHeatEvidence(evidenceContext, {
          direction: heatPort.direction,
          steps: model.meta.plan.steps.filter((step): step is TemperatureStep => step.kind === 'temperature'),
          expectedRate: heatPort.port.rate,
        })
        : sensibleHeatEvidence(evidenceContext, {
          direction: heatPort.direction,
          materialId: cfg.materialId,
          inputFlow,
          inputTemperature,
          outputTemperature,
          expectedRate: heatPort.port.rate,
          ...(heatPort.port.pending ? { pending: true } : {}),
        });
    addPort(createExplainedPort({
      portKey: `temperature-change/${heatPort.direction}/Heat/${solvedByHeatEquation ? 'solver-basis' : 'sensible'}`,
      direction: heatPort.direction,
      materialId: 'Heat',
      role: 'heat',
      playerValue: coefficient,
      solverCoefficient: coefficient,
      display: { mode: solvedByHeatEquation ? 'relation' : 'coefficient', unitId: 'kDTU/second/process', digits: 9 },
      session,
    }));
  }

  if (!heatIgnored) {
    for (const warning of model.meta.plan.warnings) {
      builder.diagnostic({ level: 'warning', code: 'temperature-change-phase-warning', message: warning });
    }
    for (const error of model.meta.plan.errors) {
      builder.diagnostic({ level: 'error', code: 'temperature-change-heat-phase-crossing', message: error });
    }
  }
  const partial = session.allEvidence().filter((evidence) => (
    evidence.kind === 'formula' && evidence.coverage.level === 'partial'
  ));
  if (partial.length > 0) {
    builder.diagnostic({
      level: 'info',
      code: 'temperature-change-awaiting-graph-value',
      message: `${partial.length} 项公式正在等待温度或热量方程结果。`,
      evidenceKey: partial[0]?.key,
    });
  }
  builder.recipe('temperature-change-current-config', `${nameOf(cfg.materialId)}温度变化`, explainedPorts);
  return builder.build();
}

function scenario(
  scenarioId: string,
  label: string,
  temperatureChange: TemperatureChangeNodeConfig,
): ProviderScenario<TemperatureChangeCalculationProviderConfig> {
  return Object.freeze({
    scenarioId,
    label,
    config: normalizeTemperatureChangeProviderConfig({ temperatureChange }),
  });
}

function providerScenarios(
  identity: ProcessIdentity,
  baseConfig?: unknown,
): readonly ProviderScenario<TemperatureChangeCalculationProviderConfig>[] {
  const current = normalizeTemperatureChangeProviderConfig(baseConfig ?? {}).temperatureChange;
  const currentScenario = scenario('current', '当前设置', current);
  const waterCooling = scenario('water-cooling', '水冷却', { materialId: 'Water', fromC: 95, toC: 25, heatMode: 'normal' });
  const waterHeating = scenario('water-heating', '水加热', { materialId: 'Water', fromC: 25, toC: 95, heatMode: 'normal' });
  const waterStable = scenario('water-stable', '水温度不变', { materialId: 'Water', fromC: 25, toC: 25, heatMode: 'normal' });
  const steamCooling = scenario('steam-cooling', '蒸汽冷却', { materialId: 'Steam', fromC: 200, toC: 125, heatMode: 'normal' });
  const direction = temperatureChangeProcessDirection(identity.processId);
  if (direction === 'heating') return Object.freeze([currentScenario, waterHeating, waterStable]);
  if (direction === 'cooling') return Object.freeze([currentScenario, waterCooling, waterStable, steamCooling]);
  return Object.freeze([
    currentScenario,
    waterCooling,
    waterHeating,
    waterStable,
    steamCooling,
    scenario('legacy-ignore-migration', '旧版忽略热量配置迁移', { materialId: 'Water', fromC: 95, toC: 25, heatMode: 'ignore' }),
    scenario('input-from-heat-complete', '输入温度由热量方程确定', {
      materialId: 'Water',
      fromC: 95,
      fromCMode: 'fromHeat',
      toC: 25,
      heatSide: 'output',
    }),
    scenario('output-from-heat-pending', '输出温度等待热量方程', {
      materialId: 'Water',
      fromC: 25,
      toCMode: 'fromHeat',
      heatSide: 'input',
    }),
    scenario('manual-temperature-pending', '手动温度尚未补全', {
      materialId: 'Steam',
      fromC: 200,
      heatSide: 'output',
    }),
  ]);
}

export const temperatureChangeCalculationProvider: CalculationProvider<TemperatureChangeCalculationProviderConfig> = Object.freeze({
  id: TEMPERATURE_CHANGE_CALCULATION_PROVIDER_ID,
  version: TEMPERATURE_CHANGE_CALCULATION_PROVIDER_VERSION,
  manifest: Object.freeze({
    label: '温度变化',
    owner: 'calculation-provider/temperature-change',
    maturity: 'native',
    evidencePolicy: Object.freeze({ mode: 'native-only' }),
  }),
  normalize: normalizeTemperatureChangeProviderConfig,
  evaluate: evaluateTemperatureChange,
  scenarios: providerScenarios,
});
