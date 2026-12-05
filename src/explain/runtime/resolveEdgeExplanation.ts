import type { Edge } from '@xyflow/react';
import {
  edgeCalculationEvidenceRef,
  resolveGraphPortEvidence,
} from '../../calculation/integration/graphEvidence';
import type { AppNode, SolverTrace } from '../../store';
import { formatCalculationValue } from '../core';
import type { EdgeCertificateError, EdgeInspectionRef } from '../edgeCertificate';
import { classifyEdgeSemantic, locateGraphAtPath } from '../edgeCertificate';
import {
  buildEdgeSelectionPresentation,
  type EdgeSelectionPresentation,
} from '../edgePresentation';
import { explainCanvasEdge } from '../integration/canvasEdge';
import {
  buildPlayerCalculationDocumentForEdge,
  type PlayerCalculationDocument,
} from '../playerCalculationDocument';
import { TEST_DRIVER_PROCESS_ID } from '../../data/testNodes';
import { runtimeT } from '../../i18n/runtime';
import type {
  EdgeExplanationCoverage,
  EdgeExplanationStatus,
  ResolvedEdgeExplanation,
} from './types';

const FALLBACK_ICON = '/oni-icons/ui/tool/box.png';
const PROVIDER_EVIDENCE_WITHOUT_DOCUMENT = 'provider-evidence-without-document' as const;

const edgeText = (key: string, fallbackZhCN: string): string => (
  runtimeT('calculation', `edgeExplanation.${key}`, fallbackZhCN)
);

export type ResolveEdgeExplanationInput = Readonly<{
  nodes: readonly AppNode[];
  edges: readonly Edge[];
  ref: EdgeInspectionRef;
  solveTrace?: SolverTrace;
}>;

function stableRef(ref: EdgeInspectionRef): EdgeInspectionRef {
  return Object.freeze({
    edgeId: ref.edgeId,
    ...(ref.groupPath ? { groupPath: Object.freeze([...ref.groupPath]) } : {}),
  });
}

function unavailablePresentation(state: 'missing' | 'stale'): EdgeSelectionPresentation {
  const stale = state === 'stale';
  return Object.freeze({
    sourceName: stale
      ? edgeText('presentation.originalConnection', '原连接')
      : edgeText('presentation.currentConnection', '当前连接'),
    targetName: stale
      ? edgeText('presentation.unavailable', '已失效')
      : edgeText('presentation.evidenceMissing', '证据缺失'),
    sourceIcon: FALLBACK_ICON,
    targetIcon: FALLBACK_ICON,
    route: stale
      ? edgeText('presentation.staleRoute', '原连接 → 已失效')
      : edgeText('presentation.missingRoute', '当前连接 → 证据缺失'),
    shortName: stale
      ? edgeText('title.connectionUnavailable', '连接已失效')
      : edgeText('title.formulaMissing', '公式缺失'),
  });
}

function staleSummary(error: EdgeCertificateError): string {
  if (error.code === 'edge-not-found') return edgeText('summary.edgeNotFound', '当前边已经不存在。');
  if (error.code === 'endpoint-not-found') return edgeText('summary.endpointNotFound', '当前边的端点已经不存在。');
  if (error.code === 'group-not-found' || error.code === 'group-path-not-group' || error.code === 'invalid-fold-subgraph') {
    return edgeText('summary.foldPathChanged', '当前边所在的折叠路径已经变化。');
  }
  return edgeText('summary.referenceUnavailable', '当前边引用已经失效。');
}

function unavailable(
  ref: EdgeInspectionRef,
  state: 'missing' | 'stale',
  summary: string,
  presentation = unavailablePresentation(state),
  title = state === 'stale'
    ? edgeText('title.connectionUnavailable', '连接已失效')
    : edgeText('title.formulaEvidenceMissing', '公式证据缺失'),
): ResolvedEdgeExplanation {
  return Object.freeze({
    ref: stableRef(ref),
    status: state,
    coverage: Object.freeze({ level: 'missing', mode: 'none', reason: summary }),
    presentation,
    evidence: Object.freeze({
      kind: 'unavailable',
      provenance: 'none',
      state,
      title,
      summary,
    }),
  });
}

function legacyCoverage(document: PlayerCalculationDocument): {
  status: EdgeExplanationStatus;
  coverage: EdgeExplanationCoverage;
  reason: string;
} {
  if (document.status === 'needs-input') {
    const reason = document.missingInputs[0]
      ?? edgeText('legacy.insufficientConditions', '当前条件不足以得到唯一公式结果。');
    return {
      status: 'missing',
      coverage: Object.freeze({ level: 'missing', mode: 'adapter', reason }),
      reason,
    };
  }
  if (document.coverage === 'relationship-only') {
    const reason = edgeText('legacy.relationshipOnly', '当前只有关系事实，尚未接入可回放公式。');
    return {
      status: 'missing',
      coverage: Object.freeze({ level: 'missing', mode: 'adapter', reason }),
      reason,
    };
  }
  const reason = document.coverage === 'final-scaling-only'
    ? edgeText('legacy.finalScalingOnly', '当前只确认最终缩放关系，上游计算尚未迁移为原生证据。')
    : edgeText('legacy.compatibilityAdapter', '当前推导来自兼容解释器，尚未迁移为可回放的原生证据。');
  return {
    status: 'partial',
    coverage: Object.freeze({ level: 'partial', mode: 'adapter', reason }),
    reason,
  };
}

function resolveProviderEvidence(args: Readonly<{
  nodes: readonly AppNode[];
  edge: Edge;
  ref: EdgeInspectionRef;
  presentation: EdgeSelectionPresentation;
}>): ResolvedEdgeExplanation | typeof PROVIDER_EVIDENCE_WITHOUT_DOCUMENT | null {
  const sourceNode = args.nodes.find((node) => node.id === args.edge.source);
  const targetNode = args.nodes.find((node) => node.id === args.edge.target);
  if (!sourceNode || !targetNode) return null;

  const semantic = classifyEdgeSemantic(args.edge, sourceNode, targetNode);
  if (semantic !== 'material-flow' && semantic !== 'thermal') return null;

  const persistedRef = edgeCalculationEvidenceRef(args.edge);
  if (persistedRef?.groupPath && args.ref.groupPath
    && (persistedRef.groupPath.length !== args.ref.groupPath.length
      || persistedRef.groupPath.some((id, index) => id !== args.ref.groupPath?.[index]))) {
    return unavailable(
      args.ref,
      'stale',
      edgeText('provider.foldPathChanged', '当前公式引用所在的折叠路径已经变化。'),
      args.presentation,
      edgeText('title.formulaReferenceUnavailable', '公式引用已失效'),
    );
  }

  let resolution;
  try {
    resolution = resolveGraphPortEvidence(args.nodes, args.edge);
  } catch {
    return PROVIDER_EVIDENCE_WITHOUT_DOCUMENT;
  }

  if (!resolution.ok) {
    if (resolution.state === 'stale') {
      const summary = resolution.reason === 'invalid-reference'
        ? edgeText('provider.invalidReference', '当前边保存了无法识别的公式引用格式，需要由对应版本重新绑定。')
        : resolution.reason === 'version-mismatch'
        ? edgeText('provider.versionMismatch', '计算模型版本已经变化，当前边保存的公式引用需要重新绑定。')
        : edgeText('provider.portChanged', '当前边保存的公式端口已经变化，公式引用需要重新绑定。');
      return unavailable(
        args.ref,
        'stale',
        summary,
        args.presentation,
        edgeText('title.formulaReferenceUnavailable', '公式引用已失效'),
      );
    }
    if (!persistedRef) {
      return resolution.state === 'not-applicable' ? null : PROVIDER_EVIDENCE_WITHOUT_DOCUMENT;
    }
    if (resolution.state === 'missing') {
      return unavailable(
        args.ref,
        'missing',
        edgeText('provider.evidenceUnavailable', '当前公式端口存在，但证据暂时无法读取。'),
        args.presentation,
      );
    }
    return null;
  }

  const { bundle, port } = resolution;

  let evidence;
  try {
    evidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
  } catch {
    return null;
  }

  if (evidence.kind === 'formula' && evidence.coverage.mode === 'native') {
    const document = bundle.evidence.projectFormula(port.playerValue.evidenceKey);
    if (!document) return null;
    return Object.freeze({
      ref: stableRef(args.ref),
      status: document.coverage.level === 'full' ? 'resolved' : document.coverage.level === 'partial' ? 'partial' : 'missing',
      coverage: Object.freeze({ level: document.coverage.level, mode: 'native' }),
      presentation: args.presentation,
      evidence: Object.freeze({
        kind: 'formula',
        provenance: 'native',
        document,
        valueLabel: formatCalculationValue(port.playerValue.display),
      }),
    });
  }

  if (evidence.kind === 'direct' && evidence.coverage.level === 'full' && evidence.coverage.mode === 'native') {
    return Object.freeze({
      ref: stableRef(args.ref),
      status: 'resolved',
      coverage: Object.freeze({ level: 'full', mode: 'native' }),
      presentation: args.presentation,
      evidence: Object.freeze({
        kind: 'direct',
        provenance: 'native',
        metricId: evidence.metricId,
        label: evidence.label,
        value: evidence.display,
        valueLabel: formatCalculationValue(evidence.display),
        sourceId: evidence.sourceId,
        sourceLabel: evidence.sourceLabel,
        sourceKind: evidence.sourceKind,
      }),
    });
  }

  // Solver and unexplained evidence have no edge document yet. The legacy
  // document may still be shown as adapter context, but must never be promoted
  // back to native after the Provider explicitly classified this value.
  return PROVIDER_EVIDENCE_WITHOUT_DOCUMENT;
}

function isTestDriverPortEdge(nodes: readonly AppNode[], edge: Edge): boolean {
  const testPortId = (edge.data as { testPort?: { id?: unknown } } | undefined)?.testPort?.id;
  if (typeof testPortId !== 'string') return false;
  const sourceNode = nodes.find((node) => node.id === edge.source);
  const targetNode = nodes.find((node) => node.id === edge.target);
  return [sourceNode, targetNode].some((node) => (
    node?.data.kind === 'process'
    && node.data.processId === TEST_DRIVER_PROCESS_ID
    && node.data.testDriver != null
  ));
}

/**
 * Resolve one selected edge into the unified runtime contract.
 * Native executable evidence wins. Everything else is deliberately marked as
 * legacy adapter, missing, or stale; no displayed label is promoted to proof.
 */
export function resolveEdgeExplanation({
  nodes,
  edges,
  ref,
  solveTrace,
}: ResolveEdgeExplanationInput): ResolvedEdgeExplanation {
  const located = locateGraphAtPath(nodes, edges, ref);
  if (!located.ok) return unavailable(ref, 'stale', staleSummary(located.error));

  const edge = located.location.edges.find((candidate) => candidate.id === ref.edgeId);
  if (!edge) return unavailable(ref, 'stale', edgeText('summary.edgeNotFound', '当前边已经不存在。'));

  const presentation = buildEdgeSelectionPresentation(nodes, edges, ref);
  if (!presentation) {
    return unavailable(
      ref,
      'stale',
      edgeText('summary.edgeOrEndpointNotFound', '当前边或其端点已经不存在。'),
    );
  }

  const providerExplanation = resolveProviderEvidence({
    nodes: located.location.nodes,
    edge,
    ref,
    presentation,
  });
  if (providerExplanation && providerExplanation !== PROVIDER_EVIDENCE_WITHOUT_DOCUMENT) {
    return providerExplanation;
  }

  // Test drivers are user-authored and intentionally have no static Provider.
  // Their port config is nevertheless a complete native formula source, so a
  // Provider "without document" result must not suppress that evidence path.
  if (providerExplanation !== PROVIDER_EVIDENCE_WITHOUT_DOCUMENT
    || isTestDriverPortEdge(located.location.nodes, edge)) {
    try {
      const native = explainCanvasEdge(located.location.nodes, edge, located.location.edges);
      if (native.document && native.coverage.level === 'full' && native.coverage.mode === 'native') {
        return Object.freeze({
          ref: stableRef(ref),
          status: 'resolved',
          coverage: Object.freeze({ level: 'full', mode: 'native' }),
          presentation,
          evidence: Object.freeze({
            kind: 'formula',
            provenance: 'native',
            document: native.document,
            valueLabel: native.valueLabel,
          }),
        });
      }
    } catch {
      // Compatibility resolution below remains authoritative during migration.
    }
  }

  const legacy = buildPlayerCalculationDocumentForEdge(nodes, edges, ref, solveTrace);
  if (!legacy.ok) return unavailable(ref, 'stale', staleSummary(legacy.error), presentation);
  const mapped = legacyCoverage(legacy.document);
  return Object.freeze({
    ref: stableRef(ref),
    status: mapped.status,
    coverage: mapped.coverage,
    presentation,
    evidence: Object.freeze({
      kind: 'legacy',
      provenance: 'adapter',
      document: legacy.document,
      reason: mapped.reason,
    }),
  });
}
