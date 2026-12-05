import type { CalculationDocument, TraceCoverage } from './model';
import type { SolverEvidenceDocument } from './solverEvidence';

export type EdgeExplanationEvidence =
  | Readonly<{ kind: 'formula'; document: CalculationDocument }>
  | Readonly<{ kind: 'solver'; document: SolverEvidenceDocument }>;

export type ExplainableEdge = Readonly<{
  /** Internal graph identity. It is retained for tooling and never rendered in the player report. */
  edgeId: string;
  /** Player-facing route, for example “绒羽兔养殖 → 肉”. */
  routeLabel: string;
  metricId: string;
  metricLabel: string;
  evidence?: EdgeExplanationEvidence;
  reason?: string;
}>;

export type EdgeCoverageMode = TraceCoverage['mode'] | 'none';
export type EdgeEvidenceKind = EdgeExplanationEvidence['kind'] | 'none';

export type EdgeCoverageEntry = Readonly<{
  edgeId: string;
  routeLabel: string;
  metricId: string;
  metricLabel: string;
  level: TraceCoverage['level'];
  mode: EdgeCoverageMode;
  evidenceKind: EdgeEvidenceKind;
  missingMetricIds: readonly string[];
  missingMetricLabels: readonly string[];
  reason?: string;
}>;

export type EdgeCoverageReport = Readonly<{
  entries: readonly EdgeCoverageEntry[];
  total: number;
  byLevel: Readonly<Record<TraceCoverage['level'], number>>;
  byMode: Readonly<Record<EdgeCoverageMode, number>>;
  byEvidenceKind: Readonly<Record<EdgeEvidenceKind, number>>;
  fullRatio: number;
  explainableRatio: number;
}>;

export type EdgeCoverageReportOptions = Readonly<{
  /** Resolves internal metric ids to player labels. Unknown ids are deliberately not exposed. */
  resolveMetricLabel?: (metricId: string) => string | undefined;
}>;

function ensurePlayerLabel(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${field} requires a player-facing label`);
  return normalized;
}

function evidenceCoverage(evidence: EdgeExplanationEvidence): TraceCoverage {
  return evidence.document.coverage;
}

export function buildEdgeCoverageReport(
  edges: readonly ExplainableEdge[],
  options: EdgeCoverageReportOptions = {},
): EdgeCoverageReport {
  const edgeIds = new Set<string>();
  const entries: EdgeCoverageEntry[] = edges.map((edge) => {
    if (!edge.edgeId.trim()) throw new Error('Edge id is required');
    if (edgeIds.has(edge.edgeId)) throw new Error(`Duplicate edge id: ${edge.edgeId}`);
    edgeIds.add(edge.edgeId);
    const routeLabel = ensurePlayerLabel(edge.routeLabel, 'Edge route');
    const metricLabel = ensurePlayerLabel(edge.metricLabel, 'Edge metric');
    if (!edge.metricId.trim()) throw new Error('Edge metric id is required');

    if (!edge.evidence) {
      return Object.freeze({
        edgeId: edge.edgeId,
        routeLabel,
        metricId: edge.metricId,
        metricLabel,
        level: 'missing',
        mode: 'none',
        evidenceKind: 'none',
        missingMetricIds: Object.freeze([]),
        missingMetricLabels: Object.freeze([]),
        reason: edge.reason?.trim() || '尚未建立计算证据',
      });
    }

    if (edge.reason) throw new Error(`Edge ${edge.edgeId} cannot contain evidence and a missing reason at the same time`);
    if (edge.evidence.document.metricId !== edge.metricId) {
      throw new Error(`Edge ${edge.edgeId} evidence metric does not match its declared metric`);
    }
    const coverage = evidenceCoverage(edge.evidence);
    const missingMetricIds = Object.freeze([...new Set(coverage.missingMetricIds ?? [])]);
    const missingMetricLabels = Object.freeze(missingMetricIds.map((metricId) => (
      options.resolveMetricLabel?.(metricId)?.trim() || '未登记项目'
    )));
    return Object.freeze({
      edgeId: edge.edgeId,
      routeLabel,
      metricId: edge.metricId,
      metricLabel,
      level: coverage.level,
      mode: coverage.mode,
      evidenceKind: edge.evidence.kind,
      missingMetricIds,
      missingMetricLabels,
      ...(coverage.level === 'full'
        ? {}
        : { reason: missingMetricLabels.length > 0 ? `缺少：${missingMetricLabels.join('、')}` : '计算证据尚不完整' }),
    });
  });

  const byLevel: Record<TraceCoverage['level'], number> = { full: 0, partial: 0, missing: 0 };
  const byMode: Record<EdgeCoverageMode, number> = { native: 0, adapter: 0, none: 0 };
  const byEvidenceKind: Record<EdgeEvidenceKind, number> = { formula: 0, solver: 0, none: 0 };
  for (const entry of entries) {
    byLevel[entry.level] += 1;
    byMode[entry.mode] += 1;
    byEvidenceKind[entry.evidenceKind] += 1;
  }
  const total = entries.length;
  return Object.freeze({
    entries: Object.freeze(entries),
    total,
    byLevel: Object.freeze(byLevel),
    byMode: Object.freeze(byMode),
    byEvidenceKind: Object.freeze(byEvidenceKind),
    fullRatio: total === 0 ? 0 : byLevel.full / total,
    explainableRatio: total === 0 ? 0 : (byLevel.full + byLevel.partial) / total,
  });
}

const LEVEL_LABEL: Record<TraceCoverage['level'], string> = {
  full: '完整',
  partial: '部分',
  missing: '缺失',
};

const MODE_LABEL: Record<EdgeCoverageMode, string> = {
  native: '原生计算',
  adapter: '适配接入',
  none: '未接入',
};

const EVIDENCE_LABEL: Record<EdgeEvidenceKind, string> = {
  formula: '公式链路',
  solver: '求解证据',
  none: '无',
};

function percent(value: number): string {
  const rounded = Math.round(value * 1000) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function tableCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function edgeCoverageReportToMarkdown(report: EdgeCoverageReport): string {
  const lines = [
    '# 计算边解释覆盖率',
    '',
    `完整证据：**${report.byLevel.full}/${report.total}（${percent(report.fullRatio)}）**`,
    '',
    `已有证据：**${report.byLevel.full + report.byLevel.partial}/${report.total}（${percent(report.explainableRatio)}）**`,
    '',
    '| 计算边 | 数值 | 覆盖状态 | 证据类型 | 接入方式 | 缺失事实 |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const entry of report.entries) {
    lines.push(`| ${tableCell(entry.routeLabel)} | ${tableCell(entry.metricLabel)} | ${LEVEL_LABEL[entry.level]} | ${EVIDENCE_LABEL[entry.evidenceKind]} | ${MODE_LABEL[entry.mode]} | ${tableCell(entry.reason ?? '—')} |`);
  }
  return lines.join('\n').trimEnd();
}
