import { OXYLITE_FORGE_SCENARIO_ID, OXYLITE_REFINERY_RECIPE_ID, oxyliteRefineryPortFactor } from '../../data/oxyliteRefineryModel';
import { processById, type ProcPort, type Process } from '../../data/processes';
import { formatCalculationValue, formatVisualExpression } from '../../explain/core';
import {
  containsHan,
  localizeCalculationDocument,
  localizeMetricLabel,
  localizeSourceLabel,
} from '../../explain/presentationLocalization';
import {
  buildBundleCoverageReport,
  buildBundleCoverageSnapshot,
  sameBundleCoverageSnapshot,
  type BundleCoverageReport,
  type BundleCoverageSnapshot,
  type EvaluatedCoverageScenario,
  type ExplainedPort,
  type ProcessCalculationContext,
} from '../runtime';
import coverageBaselineRaw from './catalogCoverageBaseline.json';
import { CALCULATION_PROVIDER_IDS } from './ids';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { STATIC_RECIPE_DERIVED_PORT_KEYS } from './staticRecipeCatalog';
import {
  builtInCalculationProviders,
  builtInCalculationRuntime,
  evaluateProcessCalculation,
} from './registry';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function numberOf(port: ExplainedPort): number | undefined {
  return port.solverCoefficient.exact.kind === 'quantity'
    ? port.solverCoefficient.exact.value
    : undefined;
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-9 * scale;
}

/** Catalog ports are a minimum contract. Dynamic Providers may expose extra ports. */
function missingCatalogPorts(process: Process, ports: readonly ExplainedPort[]): readonly string[] {
  const unused = new Set(ports.map((_, index) => index));
  const missing: string[] = [];
  const consume = (expected: ProcPort, direction: 'input' | 'output') => {
    const match = [...unused].find((index) => {
      const candidate = ports[index];
      const value = numberOf(candidate);
      return candidate.direction === direction
        && candidate.materialId === expected.materialId
        && value != null
        && near(value, expected.rate);
    });
    if (match == null) missing.push(`${direction}/${expected.materialId}/${expected.rate}`);
    else unused.delete(match);
  };
  process.inputs.forEach((port) => consume(port, 'input'));
  process.outputs.forEach((port) => consume(port, 'output'));
  return Object.freeze(missing);
}

const processes = [...processById.values()];
const registeredIds = new Set(builtInCalculationProviders.all().map((provider) => provider.id));
check('所有内置 Provider ID 都已注册', CALCULATION_PROVIDER_IDS.every((id) => registeredIds.has(id)), {
  missing: CALCULATION_PROVIDER_IDS.filter((id) => !registeredIds.has(id)),
});

const SCENARIOS_PER_COVERAGE_SHARD = 96;
const CACHED_BUNDLES_PER_COVERAGE_SHARD = 144;
let defaultRunCount = 0;
let scenarioRunCount = 0;
const coverageShards: BundleCoverageReport[] = [];
const scenarioRuns: EvaluatedCoverageScenario[] = [];
const evaluationErrors: string[] = [];
const missingPorts: string[] = [];
const missingSemanticPorts: string[] = [];

function missingCatalogPortIdentities(process: Process, ports: readonly ExplainedPort[]): readonly string[] {
  const unused = new Set(ports.map((_, index) => index));
  const missing: string[] = [];
  const consume = (expected: ProcPort, direction: 'input' | 'output') => {
    const match = [...unused].find((index) => {
      const candidate = ports[index];
      return candidate.direction === direction && candidate.materialId === expected.materialId;
    });
    if (match == null) missing.push(`${direction}/${expected.materialId}`);
    else unused.delete(match);
  };
  process.inputs.forEach((port) => consume(port, 'input'));
  process.outputs.forEach((port) => consume(port, 'output'));
  return Object.freeze(missing);
}

const missingFormulaDocuments: string[] = [];
const leakedPresentationTerms: string[] = [];
const leakedEnglishPresentation: string[] = [];
const reviewedEvidence = new WeakSet<object>();
const internalPresentation = /(?:\b(?:providerId|providerVersion|portKey|recipeKey|recipeIds|processId|nodeData|processNode)\b|\bedge\.data\b|\b(?:c|p|b|t|tf):[A-Za-z])/i;
function reviewNativeEvidence(scenarios: readonly EvaluatedCoverageScenario[]): void {
  for (const run of scenarios) {
    for (const evidence of run.bundle.evidence.allEvidence()) {
      if (evidence.coverage.mode !== 'native' || reviewedEvidence.has(evidence)) continue;
      reviewedEvidence.add(evidence);
      if (evidence.kind === 'formula') {
        const document = run.bundle.evidence.projectFormula(evidence.key);
        if (!document) {
          missingFormulaDocuments.push(`${run.bundle.providerId}/${run.processId}/${run.scenarioId}/${evidence.key}`);
          continue;
        }
        const visibleText = [
          document.title,
          ...document.steps.flatMap((step) => [
            step.title,
            formatVisualExpression(step.symbolic),
            formatVisualExpression(step.substitution),
            step.ruleSourceLabel ?? '',
            step.displayRounding?.label ?? '',
            ...step.conditions.flatMap((item) => [item.label, item.sourceLabel]),
          ]),
          ...document.facts.flatMap((fact) => [fact.label, fact.sourceLabel]),
        ];
        for (const text of visibleText) {
          if (internalPresentation.test(text)) {
            leakedPresentationTerms.push(`${run.bundle.providerId}/${run.processId}/${run.scenarioId}: ${text}`);
          }
        }
        const englishDocument = localizeCalculationDocument(document, 'en');
        const englishVisibleText = [
          englishDocument.title,
          formatCalculationValue(englishDocument.result, { locale: 'en' }),
          formatCalculationValue(englishDocument.displayResult, { locale: 'en' }),
          ...englishDocument.steps.flatMap((step) => [
            step.title,
            formatVisualExpression(step.symbolic, 0, { locale: 'en' }),
            formatVisualExpression(step.substitution, 0, { locale: 'en' }),
            formatCalculationValue(step.exactResult, { locale: 'en' }),
            formatCalculationValue(step.displayResult, { locale: 'en' }),
            step.ruleSourceLabel ?? '',
            step.displayRounding?.label ?? '',
            ...step.conditions.flatMap((item) => [item.label, item.sourceLabel]),
          ]),
          ...englishDocument.facts.flatMap((fact) => [
            fact.label,
            formatCalculationValue(fact.value, { locale: 'en' }),
            fact.sourceLabel,
          ]),
        ];
        for (const text of englishVisibleText) {
          if (containsHan(text) || internalPresentation.test(text)) {
            leakedEnglishPresentation.push(`${run.bundle.providerId}/${run.processId}/${run.scenarioId}: ${text}`);
          }
        }
      } else if (evidence.kind === 'direct') {
        for (const text of [evidence.label, evidence.sourceLabel]) {
          if (internalPresentation.test(text)) {
            leakedPresentationTerms.push(`${run.bundle.providerId}/${run.processId}/${run.scenarioId}: ${text}`);
          }
        }
        const englishVisibleText = [
          localizeMetricLabel(evidence.metricId, evidence.label, 'en'),
          formatCalculationValue(evidence.display, { locale: 'en' }),
          localizeSourceLabel(evidence.sourceId, evidence.sourceLabel, 'en'),
        ];
        for (const text of englishVisibleText) {
          if (containsHan(text) || internalPresentation.test(text)) {
            leakedEnglishPresentation.push(`${run.bundle.providerId}/${run.processId}/${run.scenarioId}: ${text}`);
          }
        }
      }
    }
  }
}

function flushScenarioCoverage(): void {
  if (scenarioRuns.length > 0) {
    reviewNativeEvidence(scenarioRuns);
    coverageShards.push(buildBundleCoverageReport(scenarioRuns));
    scenarioRunCount += scenarioRuns.length;
    scenarioRuns.length = 0;
  }
  // A shard ends between complete processes. Runtime cache keys include processId,
  // so later processes cannot reuse a bundle from an earlier shard.
  builtInCalculationRuntime.clear();
}

for (const process of processes) {
  try {
    const bundle = evaluateProcessCalculation(process);
    defaultRunCount += 1;
    const catalogSnapshotIsAuthoritative = bundle.providerId === 'static-recipe';
    if (catalogSnapshotIsAuthoritative) {
      const missing = missingCatalogPorts(process, bundle.visiblePorts);
      missingPorts.push(...missing.map((port) => `${process.id}/${port}`));
    }

    const provider = builtInCalculationProviders.get(process.calculation.providerId);
    const baseConfig = catalogProviderConfig(process);
    const scenarios = provider.scenarios(processIdentity(process), baseConfig);
    const declaredPorts: ExplainedPort[] = [...bundle.visiblePorts];
    if (scenarios.length === 0) evaluationErrors.push(`${process.id}: no declared scenarios`);
    for (const scenario of scenarios) {
      const context: ProcessCalculationContext<unknown> = Object.freeze({
        identity: processIdentity(process),
        config: scenario.config,
        gameDataVersion: 'builtin',
        activeRecipeIds: scenario.activeRecipeIds ?? [process.id],
        ...(scenario.graphContext ? { graphContext: scenario.graphContext } : {}),
      });
      const scenarioBundle = builtInCalculationRuntime.evaluate(process.calculation.providerId, context);
      declaredPorts.push(...scenarioBundle.visiblePorts);
      scenarioRuns.push(Object.freeze({
        processId: process.id,
        scenarioId: scenario.scenarioId,
        bundle: scenarioBundle,
      }));
    }
    const missingIdentities = missingCatalogPortIdentities(process, declaredPorts);
    missingSemanticPorts.push(...missingIdentities.map((port) => `${process.id}/${port}`));
  } catch (error) {
    evaluationErrors.push(`${process.id}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (scenarioRuns.length >= SCENARIOS_PER_COVERAGE_SHARD
    || builtInCalculationRuntime.size >= CACHED_BUNDLES_PER_COVERAGE_SHARD) {
    flushScenarioCoverage();
  }
}
flushScenarioCoverage();

check('目录中的每个过程都能通过统一 Registry 求值', evaluationErrors.length === 0, evaluationErrors.slice(0, 20));
check('每个 Provider 的声明场景集合都覆盖目录端口身份',
  missingSemanticPorts.length === 0,
  missingSemanticPorts.slice(0, 20));
check('固定配方的目录端口都能找到同值求解器系数', missingPorts.length === 0, missingPorts.slice(0, 20));

const coverageCount = (field: 'total' | 'full' | 'partial' | 'missing' | 'native' | 'adapter'): number =>
  coverageShards.reduce((total, shard) => total + shard[field], 0);
const report: BundleCoverageReport = Object.freeze({
  entries: Object.freeze(coverageShards.flatMap((shard) => shard.entries)),
  total: coverageCount('total'),
  full: coverageCount('full'),
  partial: coverageCount('partial'),
  missing: coverageCount('missing'),
  native: coverageCount('native'),
  adapter: coverageCount('adapter'),
  unexplainedKeys: Object.freeze(coverageShards.flatMap((shard) => shard.unexplainedKeys)),
});
const staticEntries = report.entries.filter((entry) => entry.providerId === 'static-recipe');
const staticDerivedExplainedPortKeys = new Set(STATIC_RECIPE_DERIVED_PORT_KEYS.map((key) => {
  const [processId, direction, materialId, index] = key.split('/');
  return `${processId}/${direction}/${materialId}/material/${index}`;
}));
const isOxyliteForgeDerivedPort = (scenarioId: string, portKey: string): boolean => {
  if (scenarioId !== OXYLITE_FORGE_SCENARIO_ID) return false;
  const [recipeId, direction, materialId] = portKey.split('/');
  return recipeId === OXYLITE_REFINERY_RECIPE_ID && (direction === 'input' || direction === 'output')
    && oxyliteRefineryPortFactor(recipeId, direction, materialId, { fabricatorSupport: true }) !== 1;
};
const critterEntries = report.entries.filter((entry) => entry.providerId === 'critter');
const critterFormula = critterEntries.filter((entry) => entry.evidenceKind === 'formula');
const critterDebt = critterEntries.filter((entry) => entry.evidenceKind === 'unexplained');

check('固定配方与节点级调校维护边都具有原生可回放证据', staticEntries.length > 0 && staticEntries.every((entry) => (
  entry.level === 'full'
  && entry.mode === 'native'
  && (entry.subject.kind === 'metric'
    ? entry.evidenceKind !== 'unexplained'
    : entry.subject.valueRole === 'player-value'
      ? entry.evidenceKind === 'formula'
      : entry.subject.portKey.includes('/generator-tune') || staticDerivedExplainedPortKeys.has(entry.subject.portKey)
        || isOxyliteForgeDerivedPort(entry.scenarioId, entry.subject.portKey)
        ? entry.evidenceKind === 'formula'
        : entry.evidenceKind === 'direct')
)));
check('蛋类原生公式已进入全目录覆盖报告', critterFormula.length > 0 && critterFormula.every((entry) => (
  entry.level === 'full' && entry.mode === 'native'
)), { formulaEntries: critterFormula.length });
check('小动物全部端口均已进入统一 Provider 原生证据', critterEntries.length > 0
  && critterDebt.length === 0
  && critterEntries.every((entry) => entry.level === 'full' && entry.mode === 'native'),
{ debtEntries: critterDebt.length, nativeEntries: critterEntries.length });
const catalogDebt = report.entries.filter((entry) => (
  entry.evidenceKind === 'unexplained' || entry.mode === 'adapter' || entry.level === 'missing'
));
check('全目录不存在 unexplained、adapter 或 missing 计算债务',
  catalogDebt.length === 0,
  catalogDebt.slice(0, 20).map((entry) => entry.key));
const publicProviderIssues = builtInCalculationProviders.all()
  .flatMap((provider) => {
    const entries = report.entries.filter((entry) => entry.providerId === provider.id);
    if (entries.length === 0) return [`${provider.id}: no coverage entries`];
    return entries
      .filter((entry) => entry.level === 'missing'
        || entry.mode === 'adapter'
        || entry.evidenceKind === 'unexplained')
      .map((entry) => entry.key);
  });
check('所有公开 Provider 的声明场景均为非 missing 原生证据',
  publicProviderIssues.length === 0,
  publicProviderIssues.slice(0, 20));
const representedProcessIds = new Set(report.entries.map((entry) => entry.processId));
const publicProcessesWithoutEvidence = processes
  .filter((process) => !representedProcessIds.has(process.id));
check('每个公开过程至少产生一个端口或节点指标证据',
  publicProcessesWithoutEvidence.length === 0,
  publicProcessesWithoutEvidence.map((process) => `${process.id}/${process.calculation.providerId}`).slice(0, 20));
check('覆盖键在所有 Provider/过程/场景/端口/角色之间唯一', report.total === new Set(report.entries.map((entry) => entry.key)).size);

check('每条原生公式证据都能投影为玩家文档', missingFormulaDocuments.length === 0, missingFormulaDocuments.slice(0, 20));
check('全目录玩家文档不显示代码变量或内部过程 ID', leakedPresentationTerms.length === 0, leakedPresentationTerms.slice(0, 20));
check('全目录英文玩家文档不显示中文或内部过程 ID',
  leakedEnglishPresentation.length === 0,
  leakedEnglishPresentation.slice(0, 20));

const coverageSnapshot = buildBundleCoverageSnapshot(report, builtInCalculationProviders.all());
const coverageBaseline = coverageBaselineRaw as unknown as BundleCoverageSnapshot;
const printingCoverageBaseline = process.env.CALCULATION_COVERAGE_PRINT_BASELINE === '1';
if (printingCoverageBaseline) {
  console.log(`__CALCULATION_COVERAGE_BASELINE__${JSON.stringify(coverageSnapshot)}`);
} else {
  check('覆盖基线使用当前 schema', coverageBaseline.schemaVersion === 2, coverageBaseline.schemaVersion);
  check('端口、公开指标、证据、Provider 版本与 manifest 精确匹配审查基线',
    sameBundleCoverageSnapshot(coverageBaseline, coverageSnapshot),
    {
      expected: coverageBaseline,
      actual: coverageSnapshot,
      refresh: 'pnpm coverage:baseline',
    });
}

const summary = Object.fromEntries(CALCULATION_PROVIDER_IDS.map((providerId) => {
  const entries = report.entries.filter((entry) => entry.providerId === providerId);
  return [providerId, {
    total: entries.length,
    native: entries.filter((entry) => entry.mode === 'native').length,
    missing: entries.filter((entry) => entry.level === 'missing').length,
  }];
}));

console.log(`\n目录默认求值：${defaultRunCount} 个过程；声明场景：${scenarioRunCount} 次；证据角色：${report.total} 项`);
console.log(JSON.stringify(summary, null, 2));
if (failures > 0) process.exit(1);
console.log('\n统一 Provider 全目录覆盖检查全部通过 ✅');
