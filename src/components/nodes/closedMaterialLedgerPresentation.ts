import type { Edge } from '@xyflow/react';
import type { AppNode } from '../../store';
import type { MaterialNodeData } from '../../types';
import { isRealMaterialLedgerEdge, materialLedgerIsClosed } from '../../graph/materialLedgerTopology';

export type ClosedMaterialLedgerState = 'valid' | 'pending' | 'conflict';

type ClosedMaterialLedgerStatus = Readonly<{
  solveDirty: boolean;
  conflicted: boolean;
}>;

/**
 * A material is closed only when this graph layer has both an internal source and sink and no
 * canvas settlement or folded-system interface. The state deliberately follows the graph layer
 * rendered by React Flow, so a nested boundary alias is not mistaken for a private closed ledger.
 */
export function closedMaterialLedgerState(
  _nodes: readonly AppNode[],
  edges: readonly Edge[],
  nodeId: string,
  data: MaterialNodeData,
  status: ClosedMaterialLedgerStatus,
): ClosedMaterialLedgerState | null {
  if (data.externalPort != null || data.foldPortDirection != null) return null;
  let hasInternalSource = false;
  let hasInternalSink = false;
  for (const edge of edges) {
    if (!isRealMaterialLedgerEdge(edge)) continue;
    if (edge.target === nodeId) hasInternalSource = true;
    if (edge.source === nodeId) hasInternalSink = true;
    if (hasInternalSource && hasInternalSink) break;
  }
  if (!materialLedgerIsClosed(data, hasInternalSource, hasInternalSink)) return null;
  // A failed solve may also keep solveDirty=true to hide stale values. The explicit conflict state
  // is more informative and must win over the generic pending mask.
  if (status.conflicted) return 'conflict';
  if (status.solveDirty) return 'pending';
  return 'valid';
}

/** True when an edge value is only a local deduction inside a failed closed ledger. */
export function edgeTouchesConflictedClosedLedger(
  nodes: readonly AppNode[],
  edges: readonly Edge[],
  edge: Pick<Edge, 'source' | 'target' | 'data'>,
  conflictedNodeIds: ReadonlySet<string>,
): boolean {
  if (!isRealMaterialLedgerEdge(edge)) return false;
  if (!conflictedNodeIds.has(edge.source) && !conflictedNodeIds.has(edge.target)) return false;
  const endpointIds = new Set([edge.source, edge.target]);
  return nodes.some((node) => {
    if (!endpointIds.has(node.id) || !conflictedNodeIds.has(node.id) || node.data.kind !== 'material') return false;
    return closedMaterialLedgerState(
      nodes,
      edges,
      node.id,
      node.data as MaterialNodeData,
      { solveDirty: false, conflicted: true },
    ) === 'conflict';
  });
}
