// 温度相变统一 Provider 回归：node --import tsx src/calculation/providers/thermalTransition.check.ts
import {
  hasCompleteEffectiveTransitionTemperature,
  transitionCalculationRecord,
  transitionForProcessId,
} from '../../data/heatModel';
import { processById, type Process } from '../../data/processes';
import type { TransitionNodeConfig } from '../../types';
import type {
  ExplainedPort,
  NativeCalculationEvidence,
  ProcessCalculationBundle,
} from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  THERMAL_TRANSITION_CALCULATION_PROVIDER_ID,
  THERMAL_TRANSITION_CALCULATION_PROVIDER_VERSION,
  currentThermalTransitionCalculation,
  normalizeThermalTransitionProviderConfig,
  thermalTransitionCalculationProvider,
  type ThermalTransitionCalculationProviderConfig,
} from './thermalTransition';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

function numberOf(port: ExplainedPort): number | undefined {
  return port.solverCoefficient.exact.kind === 'quantity'
    ? port.solverCoefficient.exact.value
    : undefined;
}

function expectedEvidenceKind(
  forced: boolean,
  row: Readonly<{ direction: 'input' | 'output'; materialId: string; pending?: boolean; index: number }>,
): NativeCalculationEvidence['kind'] {
  if (row.materialId === 'Heat') return 'formula';
  if (forced && row.direction === 'output' && row.index === 0) return 'formula';
  return 'direct';
}

function assertParity(
  process: Process,
  config: ThermalTransitionCalculationProviderConfig,
  bundle: ProcessCalculationBundle,
  scenarioId: string,
): readonly string[] {
  const record = transitionCalculationRecord(process, config.transition as TransitionNodeConfig);
  const expected = [
    ...record.inputs.map((port, index) => ({ ...port, index, direction: 'input' as const })),
    ...record.outputs.map((port, index) => ({ ...port, index, direction: 'output' as const })),
  ];
  const issues: string[] = [];
  if (expected.length !== bundle.visiblePorts.length) {
    issues.push(`port-count:${bundle.visiblePorts.length}!=${expected.length}`);
  }
  expected.forEach((row, index) => {
    const actual = bundle.visiblePorts[index];
    if (!actual) {
      issues.push(`missing:${row.direction}/${row.materialId}/${index}`);
      return;
    }
    if (actual.direction !== row.direction || actual.materialId !== row.materialId) {
      issues.push(`identity:${actual.direction}/${actual.materialId}!=${row.direction}/${row.materialId}`);
    }
    const value = numberOf(actual);
    if (row.pending) {
      if (actual.solverCoefficient.exact.kind !== 'unknown') issues.push(`pending-rate-not-unknown:${value}`);
    } else if (value == null || !near(value, row.rate)) issues.push(`rate:${value}!=${row.rate}`);
    const evidence = bundle.evidence.evidence(actual.playerValue.evidenceKey);
    const expectedKind = expectedEvidenceKind(record.meta.forced, row);
    if (evidence.kind !== expectedKind) issues.push(`evidence:${evidence.kind}!=${expectedKind}`);
    const expectedPartial = row.pending;
    if (evidence.coverage.mode !== 'native'
      || (expectedPartial ? evidence.coverage.level !== 'partial' : evidence.coverage.level !== 'full')) {
      issues.push(`native-coverage:${evidence.coverage.level}/${evidence.coverage.mode}`);
    }

    if (row.materialId === 'Heat') return;
    if (!actual.temperature) {
      issues.push(`temperature-missing:${row.direction}/${row.materialId}`);
      return;
    }
    const temperatureEvidence = bundle.evidence.evidence(actual.temperature.evidenceKey);
    const isKnown = row.direction === 'input'
      ? config.transition.fromCMode !== 'fromHeat' && Number.isFinite(config.transition.fromC)
      : config.transition.phaseCMode !== 'fromHeat'
        && (Number.isFinite(config.transition.phaseC) || record.meta.transition?.temp != null);
    if (isKnown) {
      const expectedTemperature = row.direction === 'input'
        ? record.meta.config.fromC
        : record.meta.config.phaseC;
      if (temperatureEvidence.kind !== 'formula'
        || actual.temperature.exact.kind !== 'quantity'
        || !near(actual.temperature.exact.value, expectedTemperature)) {
        issues.push(`temperature-formula:${row.direction}/${temperatureEvidence.kind}`);
      }
    } else if (temperatureEvidence.kind !== 'formula'
      || temperatureEvidence.coverage.level !== 'partial'
      || temperatureEvidence.coverage.mode !== 'native'
      || actual.temperature.exact.kind !== 'unknown') {
      issues.push(`temperature-pending-formula:${row.direction}/${temperatureEvidence.kind}`);
    }
  });
  return issues.map((issue) => `${process.id}/${scenarioId}/${issue}`);
}

check('Provider ID 与版本稳定',
  thermalTransitionCalculationProvider.id === THERMAL_TRANSITION_CALCULATION_PROVIDER_ID
  && thermalTransitionCalculationProvider.version === THERMAL_TRANSITION_CALCULATION_PROVIDER_VERSION
  && THERMAL_TRANSITION_CALCULATION_PROVIDER_VERSION >= 2);

const water = processById.get('t:Water>Steam');
if (!water) throw new Error('Missing Water -> Steam transition fixture');
const normalizedCatalog = normalizeThermalTransitionProviderConfig(catalogProviderConfig(water, {
  transition: { fromC: 95 },
}));
check('目录快照可直接归一化为相变领域配置',
  normalizedCatalog.processId === water.id && normalizedCatalog.transition.fromC === 95,
  normalizedCatalog);

const transitionProcesses = [...processById.values()]
  .filter((process) => process.kind === 'transition')
  .sort((left, right) => left.id.localeCompare(right.id));
check('目录相变过程基线完整', transitionProcesses.length === 337, transitionProcesses.length);

const parityIssues: string[] = [];
const visibleLabels: string[] = [];
let evaluatedScenarios = 0;
let actualPorts = 0;
let directPorts = 0;
let formulaPorts = 0;
let unexplainedPorts = 0;
let formulaHeatPorts = 0;
let pendingHeatPorts = 0;
let partialFormulaPorts = 0;

for (const process of transitionProcesses) {
  const identity = processIdentity(process);
  const baseConfig = catalogProviderConfig(process);
  const scenarios = thermalTransitionCalculationProvider.scenarios(identity, baseConfig);
  if (scenarios.length < 5) parityIssues.push(`${process.id}/missing-major-scenarios`);
  for (const scenario of scenarios) {
    const config = thermalTransitionCalculationProvider.normalize(scenario.config);
    const bundle = thermalTransitionCalculationProvider.evaluate({
      identity,
      config,
      gameDataVersion: 'builtin-test',
      activeRecipeIds: [process.id],
    });
    parityIssues.push(...assertParity(process, config, bundle, scenario.scenarioId));
    evaluatedScenarios += 1;
    actualPorts += bundle.visiblePorts.length;
    for (const port of bundle.visiblePorts) {
      const evidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
      if (evidence.kind === 'direct') directPorts += 1;
      if (evidence.kind === 'formula') formulaPorts += 1;
      if (evidence.kind === 'unexplained') unexplainedPorts += 1;
      if (port.materialId === 'Heat' && evidence.kind === 'formula') formulaHeatPorts += 1;
      if (evidence.kind === 'formula' && evidence.coverage.level === 'partial') partialFormulaPorts += 1;
      if (port.materialId === 'Heat' && evidence.kind === 'formula' && evidence.coverage.level === 'partial') pendingHeatPorts += 1;
      const document = evidence.kind === 'formula'
        ? bundle.evidence.projectFormula(port.playerValue.evidenceKey)
        : undefined;
      if (document) {
        visibleLabels.push(document.title);
        visibleLabels.push(...document.steps.map((step) => step.title));
        visibleLabels.push(...document.facts.map((item) => item.label));
        if (document.coverage.mode !== 'native'
          || (evidence.coverage.level === 'full' && document.coverage.level !== 'full')) {
          parityIssues.push(`${process.id}/${scenario.scenarioId}/formula-document-coverage`);
        }
      }
    }
  }
}

check('337 个目录过程 × 5 个主要场景与旧相变端口身份及已知数值一致',
  parityIssues.length === 0 && evaluatedScenarios === 337 * 5,
  { evaluatedScenarios, issues: parityIssues.slice(0, 20) });
check('每个真实端口都进入 Bundle，且证据分类没有静默缺口',
  actualPorts > 0
  && directPorts > 0
  && formulaPorts > 0
  && unexplainedPorts === 0
  && actualPorts === directPorts + formulaPorts + unexplainedPorts,
  { actualPorts, directPorts, formulaPorts, unexplainedPorts });
check('温度完整与待求 Heat 都保留原生公式，待求值标为 partial/native',
  formulaHeatPorts > 0 && pendingHeatPorts > 0 && partialFormulaPorts >= pendingHeatPorts,
  { formulaHeatPorts, pendingHeatPorts, partialFormulaPorts });

const waterComplete = thermalTransitionCalculationProvider.scenarios(
  processIdentity(water),
  catalogProviderConfig(water),
).find((scenario) => scenario.scenarioId === 'complete-temperature');
if (!waterComplete) throw new Error('Missing complete-temperature scenario');
const waterBundle = thermalTransitionCalculationProvider.evaluate({
  identity: processIdentity(water),
  config: waterComplete.config,
  gameDataVersion: 'builtin-test',
  activeRecipeIds: [water.id],
});
const waterHeat = waterBundle.visiblePorts.find((port) => port.materialId === 'Heat');
const waterDocument = waterHeat
  ? waterBundle.evidence.projectFormula(waterHeat.playerValue.evidenceKey)
  : undefined;
const waterTerms = [
  ...(waterDocument?.steps.map((step) => step.title) ?? []),
  ...(waterDocument?.facts.map((item) => item.label) ?? []),
].join('|');
check('Heat 文档完整列出相变温度、输入温度、归一化质量和比热容',
  !!waterDocument
  && waterDocument.steps.length >= 3
  && ['相变触发温度', '实际输入温度', '归一化输入系数', '比热容']
    .every((term) => waterTerms.includes(term)),
  { steps: waterDocument?.steps.map((step) => step.title), facts: waterDocument?.facts.map((item) => item.label) });

const forcedProcess = transitionProcesses.find((process) => process.id.startsWith('tf:'));
if (!forcedProcess) throw new Error('Missing forced transition fixture');
const forcedBundle = thermalTransitionCalculationProvider.evaluate({
  identity: processIdentity(forcedProcess),
  config: normalizeThermalTransitionProviderConfig(catalogProviderConfig(forcedProcess)),
  gameDataVersion: 'builtin-test',
  activeRecipeIds: [forcedProcess.id],
});
const forcedOutput = forcedBundle.visiblePorts.find((port) => port.direction === 'output' && port.materialId !== 'Heat');
const forcedEvidence = forcedOutput ? forcedBundle.evidence.evidence(forcedOutput.playerValue.evidenceKey) : undefined;
const forcedDocument = forcedOutput
  ? forcedBundle.evidence.projectFormula(forcedOutput.playerValue.evidenceKey)
  : undefined;
check('强制相变不是固定配方，主产物系数由条件公式给出',
  forcedEvidence?.kind === 'formula'
  && !!forcedDocument
  && forcedDocument.steps.some((step) => step.conditions.some((item) => item.label.includes('强制相变') && item.value)),
  forcedDocument?.steps.map((step) => ({ title: step.title, conditions: step.conditions })));

check('玩家可见公式术语不泄漏 Provider、字段或过程内部 ID',
  visibleLabels.length > 0
  && visibleLabels.every((label) => !label.includes('thermal-transition.')
    && !label.includes('t:')
    && !label.includes('tf:')
    && !label.includes('.data')),
  visibleLabels.filter((label) => label.includes('thermal-transition.') || label.includes('t:') || label.includes('tf:')).slice(0, 20));

const immutable = currentThermalTransitionCalculation(water.id, { fromC: 95 });
check('Provider 复用的相变计算记录不可变',
  Object.isFrozen(immutable)
  && Object.isFrozen(immutable.config)
  && Object.isFrozen(immutable.config.transition)
  && Object.isFrozen(immutable.record)
  && Object.isFrozen(immutable.record.inputs)
  && Object.isFrozen(immutable.record.outputs)
  && Object.isFrozen(immutable.record.meta)
  && Object.isFrozen(immutable.record.meta.config)
  && (!immutable.record.meta.transition || Object.isFrozen(immutable.record.meta.transition))
  && immutable.record.inputs.every(Object.isFrozen)
  && immutable.record.outputs.every(Object.isFrozen));

const naturalMultiOutput = transitionProcesses.find((process) => process.outputs.length > 1 && !process.id.startsWith('tf:'));
if (!naturalMultiOutput) throw new Error('Missing multi-output transition fixture');
const naturalRecord = transitionCalculationRecord(naturalMultiOutput, {});
check('双产物质量分配仍完全来自游戏相变事实',
  near(naturalRecord.outputs.reduce((sum, port) => sum + port.rate, 0), 1)
  && transitionForProcessId(naturalMultiOutput.id)?.secondaryId != null);

const pendingRecord = transitionCalculationRecord(water, {});
check('目录默认缺少输入温度时保留待求 Heat 关系',
  !hasCompleteEffectiveTransitionTemperature(water.id, {})
  && pendingRecord.inputs.some((port) => port.materialId === 'Heat' && port.pending && port.rate === 0));

console.log('\n温度相变 Provider 覆盖统计');
console.log(JSON.stringify({
  processes: transitionProcesses.length,
  scenarios: evaluatedScenarios,
  actualPorts,
  directPorts,
  nativeFormulaPorts: formulaPorts,
  explicitUnexplainedPorts: unexplainedPorts,
  formulaHeatPorts,
  pendingHeatPorts,
  partialFormulaPorts,
}, null, 2));

if (failures > 0) process.exit(1);
console.log('\n温度相变 Provider 专项检查全部通过 ✅');
