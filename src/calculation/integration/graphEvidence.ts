import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData } from '../../types';
import { evaluateProcessNodeCalculations } from '../providers/registry';
import { rocketEngineModelById } from '../../data/rocketEngineModels';
import {
  edgeEvidenceRef,
  resolvePortEvidence,
  type EdgeEvidenceRef,
  type ExplainedPort,
  type ProcessCalculationBundle,
} from '../runtime';

export const EDGE_EVIDENCE_DATA_KEY = 'calculationEvidence';

type ProcessMaterialEdge = Readonly<{
  processNode: Node<AppNodeData>;
  processData: ProcessNodeData;
  materialData: MaterialNodeData;
  direction: 'input' | 'output';
}>;

export type GraphPortEvidenceResolution =
  | Readonly<{
      ok: true;
      nodeId: string;
      bundle: ProcessCalculationBundle;
      port: ExplainedPort;
    }>
  | Readonly<{
      ok: false;
      state: 'not-applicable' | 'missing' | 'stale' | 'ambiguous';
      reason:
        | 'not-process-material'
        | 'inactive-process'
        | 'provider-mismatch'
        | 'invalid-reference'
        | 'version-mismatch'
        | 'port-not-found'
        | 'evidence-not-found'
        | 'semantic-port-not-found'
        | 'semantic-port-ambiguous';
    }>;

function processMaterialEdge(
  nodes: readonly Node<AppNodeData>[],
  edge: Edge,
): ProcessMaterialEdge | null {
  const source = nodes.find((node) => node.id === edge.source);
  const target = nodes.find((node) => node.id === edge.target);
  if (!source || !target) return null;
  if (source.data.kind === 'process' && target.data.kind === 'material') {
    return Object.freeze({
      processNode: source,
      processData: source.data as ProcessNodeData,
      materialData: target.data as MaterialNodeData,
      direction: 'output',
    });
  }
  if (source.data.kind === 'material' && target.data.kind === 'process') {
    return Object.freeze({
      processNode: target,
      processData: target.data as ProcessNodeData,
      materialData: source.data as MaterialNodeData,
      direction: 'input',
    });
  }
  return null;
}

function sameItemMaterial(port: ExplainedPort, material: MaterialNodeData): boolean {
  if (!port.itemMaterial || !material.itemMaterial) return true;
  return port.itemMaterial.primaryElementId === material.itemMaterial.primaryElementId;
}

function isEvidenceRef(value: unknown): value is EdgeEvidenceRef {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<EdgeEvidenceRef>;
  return candidate.schemaVersion === 1
    && typeof candidate.nodeId === 'string'
    && typeof candidate.providerId === 'string'
    && Number.isInteger(candidate.providerVersion)
    && typeof candidate.portKey === 'string'
    && (candidate.groupPath == null || (Array.isArray(candidate.groupPath)
      && candidate.groupPath.every((item) => typeof item === 'string')));
}

export function edgeCalculationEvidenceRef(edge: Edge): EdgeEvidenceRef | undefined {
  const data = edge.data as Record<string, unknown> | undefined;
  const value = data?.[EDGE_EVIDENCE_DATA_KEY];
  if (!isEvidenceRef(value)) return undefined;
  return edgeEvidenceRef({
    nodeId: value.nodeId,
    providerId: value.providerId,
    providerVersion: value.providerVersion,
    portKey: value.portKey,
    ...(value.groupPath ? { groupPath: value.groupPath } : {}),
  });
}

function hasPersistedEvidenceValue(edge: Edge): boolean {
  const data = edge.data as Record<string, unknown> | undefined;
  return !!data && Object.prototype.hasOwnProperty.call(data, EDGE_EVIDENCE_DATA_KEY);
}

type Evaluated = ReturnType<typeof evaluateProcessNodeCalculations>;
type Evaluate = (data: ProcessNodeData) => Evaluated;

function distinctCandidates(
  context: ProcessMaterialEdge,
  bundles: Evaluated,
): readonly Readonly<{ bundle: ProcessCalculationBundle; port: ExplainedPort }>[] {
  const unique = new Map<string, Readonly<{ bundle: ProcessCalculationBundle; port: ExplainedPort }>>();
  for (const evaluated of bundles) {
    for (const port of evaluated.bundle.visiblePorts) {
      if (port.direction !== context.direction
        || port.materialId !== context.materialData.materialId
        || !sameItemMaterial(port, context.materialData)) continue;
      const key = `${evaluated.bundle.providerId}@${evaluated.bundle.providerVersion}/${port.portKey}`;
      if (!unique.has(key)) unique.set(key, Object.freeze({ bundle: evaluated.bundle, port }));
    }
  }
  return Object.freeze([...unique.values()]);
}

/**
 * A Provider version bump does not necessarily change a port's meaning.
 * Rebind only when the persisted stable portKey still resolves uniquely on the
 * same node/provider and still matches the edge's material semantics. The
 * former rocket v1 provider may also split into its exact engine's provider.
 */
function compatibleCurrentEvidenceRef(
  context: ProcessMaterialEdge,
  persistedRef: EdgeEvidenceRef,
  evaluate: Evaluate,
): EdgeEvidenceRef | undefined {
  if (persistedRef.nodeId !== context.processNode.id) return undefined;
  const matches = new Map<string, EdgeEvidenceRef>();
  let evaluated: Evaluated;
  try {
    evaluated = evaluate(context.processData);
  } catch {
    // Evidence is derived. A temporarily unavailable provider (for example
    // during a dev reload) must not abort restoration of the authored graph.
    return undefined;
  }
  for (const { bundle } of evaluated) {
    const splitRocketModel = persistedRef.providerId === 'rocket' && persistedRef.providerVersion === 1
      && context.processData.rocket != null
      && rocketEngineModelById.get(context.processData.rocket.engineId)?.providerId === bundle.providerId;
    if (!splitRocketModel && (bundle.providerId !== persistedRef.providerId
      || bundle.providerVersion <= persistedRef.providerVersion)) continue;
    const port = bundle.visiblePorts.find((candidate) => candidate.portKey === persistedRef.portKey);
    if (!port
      || port.direction !== context.direction
      || port.materialId !== context.materialData.materialId
      || !sameItemMaterial(port, context.materialData)) continue;
    const candidateRef = edgeEvidenceRef({
      nodeId: persistedRef.nodeId,
      providerId: bundle.providerId,
      providerVersion: bundle.providerVersion,
      portKey: port.portKey,
      ...(persistedRef.groupPath ? { groupPath: persistedRef.groupPath } : {}),
    });
    if (!resolvePortEvidence(bundle, candidateRef).ok) continue;
    matches.set(`${bundle.providerId}@${bundle.providerVersion}/${port.portKey}`, candidateRef);
  }
  return matches.size === 1 ? [...matches.values()][0] : undefined;
}

/** Resolves a process/material edge by persisted portKey first, semantic fallback second. */
export function resolveGraphPortEvidence(
  nodes: readonly Node<AppNodeData>[],
  edge: Edge,
  preferredRef?: EdgeEvidenceRef | null,
): GraphPortEvidenceResolution {
  return resolveEdge(nodes, edge, preferredRef, evaluateProcessNodeCalculations);
}

function resolveEdge(
  nodes: readonly Node<AppNodeData>[],
  edge: Edge,
  preferredRef: EdgeEvidenceRef | null | undefined,
  evaluate: Evaluate,
): GraphPortEvidenceResolution {
  const context = processMaterialEdge(nodes, edge);
  if (!context) return Object.freeze({ ok: false, state: 'not-applicable', reason: 'not-process-material' });

  const persistedRef = preferredRef === undefined ? edgeCalculationEvidenceRef(edge) : preferredRef;
  if (preferredRef === undefined && hasPersistedEvidenceValue(edge) && !persistedRef) {
    return Object.freeze({ ok: false, state: 'stale', reason: 'invalid-reference' });
  }

  const evaluated = evaluate(context.processData);
  if (evaluated.length === 0) return Object.freeze({ ok: false, state: 'missing', reason: 'inactive-process' });

  if (persistedRef) {
    if (persistedRef.nodeId !== context.processNode.id) {
      return Object.freeze({ ok: false, state: 'stale', reason: 'provider-mismatch' });
    }
    const sameProvider = evaluated.filter(({ bundle }) => bundle.providerId === persistedRef.providerId);
    if (sameProvider.length === 0) return Object.freeze({ ok: false, state: 'stale', reason: 'provider-mismatch' });
    const sameVersion = sameProvider.filter(({ bundle }) => bundle.providerVersion === persistedRef.providerVersion);
    if (sameVersion.length === 0) return Object.freeze({ ok: false, state: 'stale', reason: 'version-mismatch' });
    for (const { bundle } of sameVersion) {
      const resolution = resolvePortEvidence(bundle, persistedRef);
      if (resolution.ok) {
        if (resolution.port.direction !== context.direction
          || resolution.port.materialId !== context.materialData.materialId
          || !sameItemMaterial(resolution.port, context.materialData)) {
          return Object.freeze({ ok: false, state: 'stale', reason: 'port-not-found' });
        }
        return Object.freeze({
          ok: true,
          nodeId: context.processNode.id,
          bundle,
          port: resolution.port,
        });
      }
      if (resolution.reason === 'evidence-not-found') {
        return Object.freeze({ ok: false, state: 'missing', reason: 'evidence-not-found' });
      }
    }
    return Object.freeze({ ok: false, state: 'stale', reason: 'port-not-found' });
  }

  const candidates = distinctCandidates(context, evaluated);
  if (candidates.length === 0) {
    return Object.freeze({ ok: false, state: 'missing', reason: 'semantic-port-not-found' });
  }
  if (candidates.length > 1) {
    return Object.freeze({ ok: false, state: 'ambiguous', reason: 'semantic-port-ambiguous' });
  }
  return Object.freeze({
    ok: true,
    nodeId: context.processNode.id,
    bundle: candidates[0].bundle,
    port: candidates[0].port,
  });
}

function shouldAttemptBind(edge: Edge): boolean {
  const data = edge.data as Record<string, unknown> | undefined;
  return !data?.pending
    && !data?.fold
    && !data?.boundary;
}

/**
 * Adds only stable pointers to persisted edge data. Traces and calculated
 * values remain runtime output and are never serialized into the canvas.
 */
export function bindCalculationEvidenceRefs(
  nodes: readonly Node<AppNodeData>[],
  edges: readonly Edge[],
  processNodeId: string,
  groupPath?: readonly string[],
  options: Readonly<{ replaceExisting?: boolean }> = {},
): readonly Edge[] {
  // One binding pass uses the same process configuration for its edges.
  // Never retain a failed evaluation, or share a result with a later edit.
  let last: { data: ProcessNodeData; bundles: Evaluated } | undefined;
  const evaluate = (data: ProcessNodeData): Evaluated => {
    if (last?.data === data) return last.bundles;
    const bundles = evaluateProcessNodeCalculations(data);
    last = { data, bundles };
    return bundles;
  };
  return Object.freeze(edges.map((edge) => {
    if ((edge.source !== processNodeId && edge.target !== processNodeId) || !shouldAttemptBind(edge)) return edge;
    if (options.replaceExisting === false && hasPersistedEvidenceValue(edge)) {
      const persistedRef = edgeCalculationEvidenceRef(edge);
      const context = processMaterialEdge(nodes, edge);
      const rebound = persistedRef && context
        ? compatibleCurrentEvidenceRef(context, persistedRef, evaluate)
        : undefined;
      if (!rebound) return edge;
      return Object.freeze({
        ...edge,
        data: {
          ...(edge.data as Record<string, unknown> | undefined),
          [EDGE_EVIDENCE_DATA_KEY]: rebound,
        },
      });
    }
    let resolution: GraphPortEvidenceResolution;
    try {
      resolution = resolveEdge(nodes, edge, null, evaluate);
    } catch {
      resolution = Object.freeze({ ok: false, state: 'missing', reason: 'semantic-port-not-found' });
    }
    const data = { ...(edge.data as Record<string, unknown> | undefined) };
    if (!resolution.ok) {
      if (!(EDGE_EVIDENCE_DATA_KEY in data)) return edge;
      delete data[EDGE_EVIDENCE_DATA_KEY];
      return Object.freeze({ ...edge, data });
    }
    data[EDGE_EVIDENCE_DATA_KEY] = edgeEvidenceRef({
      nodeId: processNodeId,
      providerId: resolution.bundle.providerId,
      providerVersion: resolution.bundle.providerVersion,
      portKey: resolution.port.portKey,
      ...(groupPath ? { groupPath } : {}),
    });
    return Object.freeze({ ...edge, data });
  }));
}

export type EvidenceBoundGraph = Readonly<{
  nodes: readonly Node<AppNodeData>[];
  edges: readonly Edge[];
}>;

/**
 * Adds missing stable refs throughout root and folded graphs. A stale Provider
 * version is upgraded only when its exact semantic port remains uniquely valid.
 */
export function bindMissingCalculationEvidenceRefs(
  nodes: readonly Node<AppNodeData>[],
  edges: readonly Edge[],
  groupPath: readonly string[] = [],
): EvidenceBoundGraph {
  let boundEdges = edges;
  for (const node of nodes) {
    if (node.data.kind !== 'process') continue;
    boundEdges = bindCalculationEvidenceRefs(nodes, boundEdges, node.id, groupPath, { replaceExisting: false });
  }
  const boundNodes = nodes.map((node) => {
    if (node.data.kind !== 'group') return node;
    const data = node.data as FoldNodeData;
    const nested = bindMissingCalculationEvidenceRefs(
      data.subgraph.nodes,
      data.subgraph.edges,
      [...groupPath, node.id],
    );
    return Object.freeze({
      ...node,
      data: Object.freeze({
        ...data,
        subgraph: Object.freeze({
          ...data.subgraph,
          nodes: [...nested.nodes],
          edges: [...nested.edges],
        }),
      }),
    });
  });
  return Object.freeze({ nodes: Object.freeze(boundNodes), edges: boundEdges });
}
