import { createElectrolyzerSolverExample } from '../examples/electrolyzerSolver';
import { createLinearProcessExample } from '../examples/linearProcess';
import { buildEdgeCoverageReport, edgeCoverageReportToMarkdown } from './edgeCoverage';

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? '✅' : '❌'} ${name}${ok || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

const fullFormula = createLinearProcessExample();
const partialAdapter = createLinearProcessExample({
  omitScale: true,
  coverage: { level: 'partial', mode: 'adapter', missingMetricIds: ['process.scale'] },
});
const solver = createElectrolyzerSolverExample();
const report = buildEdgeCoverageReport([
  {
    edgeId: 'edge.oxygen-output',
    routeLabel: '电解器 → 氧气',
    metricId: fullFormula.document.metricId,
    metricLabel: fullFormula.document.title,
    evidence: { kind: 'formula', document: fullFormula.document },
  },
  {
    edgeId: 'edge.adapter-output',
    routeLabel: '旧过程 → 氧气',
    metricId: partialAdapter.document.metricId,
    metricLabel: partialAdapter.document.title,
    evidence: { kind: 'formula', document: partialAdapter.document },
  },
  {
    edgeId: 'edge.solver-scale',
    routeLabel: '氧气需求 → 电解器',
    metricId: solver.document.metricId,
    metricLabel: solver.document.title,
    evidence: { kind: 'solver', document: solver.document },
  },
  {
    edgeId: 'edge.not-migrated',
    routeLabel: '旧过程 → 污染水',
    metricId: 'legacy.polluted-water-output',
    metricLabel: '污染水产出量',
    reason: '尚未迁移到解释框架',
  },
], {
  resolveMetricLabel: (metricId) => (
    partialAdapter.engine.semantics.hasMetric(metricId)
      ? partialAdapter.engine.semantics.metric(metricId).label
      : undefined
  ),
});
const markdown = edgeCoverageReportToMarkdown(report);

check('覆盖率目录统计四条边', report.total === 4);
check('完整、部分、缺失三级状态被分别统计', report.byLevel.full === 2
  && report.byLevel.partial === 1 && report.byLevel.missing === 1);
check('原生、适配、未接入三种接入状态被分别统计', report.byMode.native === 2
  && report.byMode.adapter === 1 && report.byMode.none === 1);
check('公式链路和求解证据共用同一目录', report.byEvidenceKind.formula === 2
  && report.byEvidenceKind.solver === 1 && report.byEvidenceKind.none === 1);
check('完整证据比例为 50%', report.fullRatio === 0.5);
check('已有证据比例为 75%', report.explainableRatio === 0.75);
check('缺失指标转换为玩家名称', report.entries[1]?.missingMetricLabels[0] === '运行规模');
check('Markdown 只罗列覆盖事实', markdown.includes('完整证据：**2/4（50%）**')
  && markdown.includes('| 旧过程 → 氧气 | 氧气产出量 | 部分 | 公式链路 | 适配接入 | 缺少：运行规模 |'));
check('Markdown 不泄露边、指标或求解器内部 ID', !markdown.includes('edge.')
  && !markdown.includes('process.') && !markdown.includes('solver.') && !markdown.includes('legacy.'));

let mismatchCaught = false;
try {
  buildEdgeCoverageReport([{
    edgeId: 'edge.bad-binding',
    routeLabel: '错误过程 → 氧气',
    metricId: 'other.metric',
    metricLabel: '其他数值',
    evidence: { kind: 'formula', document: fullFormula.document },
  }]);
} catch {
  mismatchCaught = true;
}
check('边与证据指标不一致时立即失败', mismatchCaught);

if (failures > 0) process.exit(1);
console.log('\n计算边解释覆盖率检查全部通过 ✅');
