import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, MaterialNodeData } from '../types';

type LedgerNode = Pick<Node<AppNodeData>, 'id' | 'data'>;
type LedgerEdge = Pick<Edge, 'source' | 'target' | 'data'>;

/** Fold interface edges only draw a collapsed system; they are not flows in this graph layer. */
export function isRealMaterialLedgerEdge(edge: Pick<Edge, 'data'>): boolean {
  return !(edge.data as { fold?: boolean } | undefined)?.fold;
}

/** Closed-ledger result validity is a graph semantic, independent of node layout. */
export function materialLedgerIsClosed(
  data: MaterialNodeData,
  hasInternalSource: boolean,
  hasInternalSink: boolean,
): boolean {
  return data.externalPort == null && data.foldPortDirection == null
    && hasInternalSource && hasInternalSink;
}

/**
 * Build once per rendered graph layer (or auto-placement pass), not once per edge.
 * There is deliberately no reference cache: callers that mutate test/working graphs in place
 * must still see the current topology and boundary declarations on their next invocation.
 */
export function closedMaterialLedgerNodeIds(
  nodes: readonly LedgerNode[],
  edges: readonly LedgerEdge[],
): ReadonlySet<string> {
  const sources = new Set<string>();
  const sinks = new Set<string>();
  for (const edge of edges) {
    if (!isRealMaterialLedgerEdge(edge)) continue;
    sources.add(edge.target);
    sinks.add(edge.source);
  }
  return new Set(nodes.flatMap((node) => (
    node.data.kind === 'material'
    && materialLedgerIsClosed(node.data, sources.has(node.id), sinks.has(node.id))
      ? [node.id]
      : []
  )));
}

/** Display-only metadata; callers spread it AFTER persisted edge data to overwrite stale flags. */
export function closedMaterialLedgerEdgeFlags(
  edge: Pick<Edge, 'source' | 'target'>,
  closedNodeIds: ReadonlySet<string>,
): { sourceClosedLedger: boolean; targetClosedLedger: boolean } {
  return {
    sourceClosedLedger: closedNodeIds.has(edge.source),
    targetClosedLedger: closedNodeIds.has(edge.target),
  };
}
