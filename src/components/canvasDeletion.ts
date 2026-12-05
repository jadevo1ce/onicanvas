import type { Edge } from '@xyflow/react';
import type { AppNode } from '../store';
import type { FoldNodeData } from '../types';

export type CanvasDeletionResolution =
  | { kind: 'reject' }
  | { kind: 'blocked'; materialNodeId: string; survivingDriverId: string }
  | { kind: 'delete'; nodes: AppNode[]; edges: Edge[] };

const isDriverNode = (node: AppNode) => node.data.kind === 'process' || node.data.kind === 'group';

/**
 * Resolve React Flow's requested node deletion into the graph-level deletion we actually allow.
 * A folded group is a custom driver: deleting it removes the group instead of unfolding it, and
 * cleans up only the boundary materials that no surviving driver still uses.
 */
export function resolveCanvasDeletion(
  nodes: readonly AppNode[],
  edges: readonly Edge[],
  requestedNodeIds: ReadonlySet<string>,
): CanvasDeletionResolution {
  if (requestedNodeIds.size === 0) return { kind: 'reject' };

  const del = new Set(requestedNodeIds);
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const driverIds = new Set(nodes.filter(isDriverNode).map((node) => node.id));
  // Imported/previously edited graphs can contain an edge whose other endpoint has already gone.
  // React Flow cannot render such an edge, and it must not keep an otherwise orphaned material alive.
  const validEdges = edges.filter((edge) => nodeById.has(edge.source) && nodeById.has(edge.target));
  const boundaryOwners = new Map<string, Set<string>>();
  for (const node of nodes) {
    if (node.data.kind !== 'group') continue;
    for (const boundaryId of (node.data as FoldNodeData).subgraph.boundaryNodeIds) {
      const owners = boundaryOwners.get(boundaryId) ?? new Set<string>();
      owners.add(node.id);
      boundaryOwners.set(boundaryId, owners);
    }
  }

  const other = (edge: Edge, nodeId: string) => (
    edge.source === nodeId ? edge.target : edge.target === nodeId ? edge.source : null
  );
  const adjacentNodeIds = (nodeId: string) => validEdges
    .map((edge) => other(edge, nodeId))
    .filter((id): id is string => id != null);
  const driverGroupKey = (edge: Edge) => {
    const group = (edge.data as { driver?: { group?: string } } | undefined)?.driver?.group;
    return group ? `${group}|${edge.source}` : null;
  };

  const requestedDrivers = nodes.filter((node) => del.has(node.id) && isDriverNode(node));
  if (requestedDrivers.length > 0) {
    const deletedGroupBoundaryIds = new Set(requestedDrivers
      .filter((node) => node.data.kind === 'group')
      .flatMap((node) => (node.data as FoldNodeData).subgraph.boundaryNodeIds));

    for (const node of nodes) {
      if (node.data.kind !== 'material' || del.has(node.id)) continue;
      const touchesDeletedDriver = adjacentNodeIds(node.id).some((id) => del.has(id))
        || deletedGroupBoundaryIds.has(node.id);
      if (!touchesDeletedDriver) continue;
      const hasAliveEdge = adjacentNodeIds(node.id).some((id) => !del.has(id));
      const hasAliveFoldOwner = [...(boundaryOwners.get(node.id) ?? [])].some((id) => !del.has(id));
      if (!hasAliveEdge && !hasAliveFoldOwner) del.add(node.id);
    }
  }

  // Materials are driver-owned ports. Deleting one while a normal or folded driver survives would
  // leave that driver structurally incomplete, so reject the whole operation just like before.
  for (const nodeId of del) {
    const node = nodeById.get(nodeId);
    if (node?.data.kind !== 'material') continue;
    const survivingEdgeDriver = adjacentNodeIds(nodeId).find((id) => driverIds.has(id) && !del.has(id));
    const survivingFoldOwner = [...(boundaryOwners.get(nodeId) ?? [])].find((id) => !del.has(id));
    const survivingDriverId = survivingEdgeDriver ?? survivingFoldOwner;
    if (survivingDriverId) return { kind: 'blocked', materialNodeId: nodeId, survivingDriverId };
  }

  const deletedDriverGroups = new Set<string>();
  for (const edge of edges) {
    if (!(del.has(edge.source) || del.has(edge.target))) continue;
    const key = driverGroupKey(edge);
    if (key) deletedDriverGroups.add(key);
  }

  return {
    kind: 'delete',
    nodes: nodes.filter((node) => del.has(node.id)),
    edges: edges.filter((edge) => {
      if (del.has(edge.source) || del.has(edge.target)) return true;
      const key = driverGroupKey(edge);
      return key != null && deletedDriverGroups.has(key);
    }),
  };
}
