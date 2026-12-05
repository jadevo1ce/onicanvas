import {
  MANUAL_GENERATOR_PROCESS_ID,
  manualGeneratorStats,
} from '../../data/manualGeneratorModel';
import { processById } from '../../data/processes';
import { powerContributionForProcessNode, processPowerProfile } from '../../data/powerModel';
import { formatVisualExpression } from '../../explain/core';
import type { ProcessNodeData } from '../../types';
import { buildBundleCoverageReport } from '../runtime';
import { catalogProviderConfig, processIdentity } from './processConfig';
import {
  MANUAL_GENERATOR_CALCULATION_PROVIDER_ID,
  manualGeneratorCalculationProvider,
  normalizeManualGeneratorProviderConfig,
} from './manualGenerator';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const catalogProcess = processById.get(MANUAL_GENERATOR_PROCESS_ID);
if (!catalogProcess) throw new Error('Manual generator process is missing');

const normalized = normalizeManualGeneratorProviderConfig({
  nodeData: { manualGenerator: { utilization: 2 } },
});
check('Provider 归一化复用模型边界', normalized.manualGenerator.utilization === 1);
check('目录过程绑定人力发电机 Provider', catalogProcess.calculation.providerId === MANUAL_GENERATOR_CALCULATION_PROVIDER_ID);

const scenarios = manualGeneratorCalculationProvider.scenarios(
  processIdentity(catalogProcess),
  catalogProviderConfig(catalogProcess, { manualGenerator: { utilization: 0.4 } }),
);
check('场景覆盖停机、部分运行和满负荷', ['stopped', 'quarter', 'half', 'full'].every((id) => (
  scenarios.some((scenario) => scenario.scenarioId === id)
)));

const runs = scenarios.map((scenario) => ({
  scenarioId: scenario.scenarioId,
  bundle: manualGeneratorCalculationProvider.evaluate({
    identity: processIdentity(catalogProcess),
    config: manualGeneratorCalculationProvider.normalize(scenario.config),
    gameDataVersion: 'builtin',
    activeRecipeIds: [catalogProcess.id],
  }),
}));
for (const run of runs) {
  const utilization = (run.bundle.normalizedConfig as ReturnType<typeof normalizeManualGeneratorProviderConfig>)
    .manualGenerator.utilization;
  const stats = manualGeneratorStats({ utilization });
  const metric = (key: string) => run.bundle.metrics[key]?.exact;
  const numberOf = (key: string) => {
    const exact = metric(key);
    return exact?.kind === 'quantity' ? exact.value : undefined;
  };
  check(`${run.scenarioId} 平均功率对拍权威模型`, numberOf('manual-generator.average-power') === stats.averagePowerW);
  check(`${run.scenarioId} 人工占用对拍权威模型`, numberOf('manual-generator.average-duplicants') === stats.averageDuplicants);
  check(`${run.scenarioId} 人工时间对拍权威模型`, numberOf('manual-generator.labor-seconds-per-cycle') === stats.laborSecondsPerCycle);
  check(`${run.scenarioId} 周期电量对拍权威模型`, numberOf('manual-generator.energy-per-cycle') === stats.energyKJPerCycle);
  const nodeData: ProcessNodeData = {
    kind: 'process',
    processId: catalogProcess.id,
    recipeIds: [catalogProcess.id],
    count: 2,
    pinned: true,
    manualGenerator: { utilization },
  };
  const powerProfile = processPowerProfile(catalogProcess, nodeData);
  const contribution = powerContributionForProcessNode(catalogProcess, nodeData, {
    actualScale: 2,
    determined: true,
  });
  check(`${run.scenarioId} Provider 与电力账本单位功率一致`,
    powerProfile.generatedW === numberOf('manual-generator.average-power'));
  check(`${run.scenarioId} 两台总功率、电量和人工时间与电力账本一致`,
    utilization === 0
      ? contribution == null
      : contribution?.status === 'exact'
        && contribution.averageGeneratedW === stats.averagePowerW * 2
        && contribution.generatedKJPerCycle === stats.energyKJPerCycle * 2
        && contribution.activeUnitSecondsPerCycle === stats.laborSecondsPerCycle * 2,
    contribution);
  check(`${run.scenarioId} 无虚构物质端口`, run.bundle.visiblePorts.length === 0 && run.bundle.recipes.length === 0);
}

const report = buildBundleCoverageReport(runs.map((run) => Object.freeze({
  processId: catalogProcess.id,
  scenarioId: run.scenarioId,
  bundle: run.bundle,
})));
check('所有人力发电机证据均为原生完整证据', report.entries.length > 0 && report.entries.every((entry) => (
  entry.providerId === MANUAL_GENERATOR_CALCULATION_PROVIDER_ID
  && entry.level === 'full'
  && entry.mode === 'native'
  && entry.evidenceKind !== 'unexplained'
)));

const leaked = runs.flatMap((run) => run.bundle.evidence.allEvidence().flatMap((evidence) => {
  if (evidence.kind !== 'formula') return [];
  const document = run.bundle.evidence.projectFormula(evidence.key);
  if (!document) return [`${run.scenarioId}:missing-document`];
  const visible = [
    document.title,
    ...document.steps.flatMap((step) => [
      step.title,
      formatVisualExpression(step.symbolic),
      formatVisualExpression(step.substitution),
      step.ruleSourceLabel ?? '',
    ]),
    ...document.facts.flatMap((fact) => [fact.label, fact.sourceLabel]),
  ].join('\n');
  return /(?:providerId|processId|nodeData|manualGenerator|MANUAL_GENERATOR)/i.test(visible)
    ? [`${run.scenarioId}:${visible}`]
    : [];
}));
check('玩家公式不泄漏代码字段', leaked.length === 0, leaked);

console.log(failures === 0 ? '\n人力发电机 Provider 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
