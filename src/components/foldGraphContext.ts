import type { Edge } from '@xyflow/react';
import type { AppNode } from '../store';
import type { AppNodeData, FoldNodeData, ProcessNodeData } from '../types';

export type FoldGraphContext = Readonly<{
  nodes: readonly AppNode[];
  edges: readonly Edge[];
  groupPath: readonly string[];
}>;

export type FoldProcessMember = Readonly<{
  node: AppNode & { data: ProcessNodeData };
  ownerGroupId: string;
  groupPath: readonly string[];
  canvasVisible: boolean;
}>;

/** Resolve one persisted graph layer. groupPath contains group ids from root to the layer owner. */
export function foldGraphAtPath(
  nodes: readonly AppNode[],
  edges: readonly Edge[],
  groupPath: readonly string[],
): FoldGraphContext | undefined {
  let scopedNodes = nodes;
  let scopedEdges = edges;
  const resolvedPath: string[] = [];
  for (const groupId of groupPath) {
    const group = scopedNodes.find((node) => node.id === groupId && node.data.kind === 'group');
    if (!group || group.data.kind !== 'group') return undefined;
    const subgraph = (group.data as FoldNodeData).subgraph;
    scopedNodes = subgraph.nodes as AppNode[];
    scopedEdges = subgraph.edges;
    resolvedPath.push(groupId);
  }
  return { nodes: scopedNodes, edges: scopedEdges, groupPath: resolvedPath };
}

export function foldNodeAtPath(
  nodes: readonly AppNode[],
  edges: readonly Edge[],
  containingGroupPath: readonly string[],
  nodeId: string,
): AppNode | undefined {
  return foldGraphAtPath(nodes, edges, containingGroupPath)?.nodes.find((node) => node.id === nodeId);
}

/**
 * React Flow only passes a node id and data object to node renderers. Boundary aliases may reuse an id,
 * so an exact data-object match is preferred when locating the graph layer that owns the rendered copy.
 */
export function foldGraphContainingNodeData(
  nodes: readonly AppNode[],
  edges: readonly Edge[],
  nodeId: string,
  nodeData: AppNodeData,
): FoldGraphContext | undefined {
  const visit = (
    scopedNodes: readonly AppNode[],
    scopedEdges: readonly Edge[],
    groupPath: readonly string[],
  ): FoldGraphContext | undefined => {
    if (scopedNodes.some((node) => node.id === nodeId && node.data === nodeData)) {
      return { nodes: scopedNodes, edges: scopedEdges, groupPath };
    }
    for (const node of scopedNodes) {
      if (node.data.kind !== 'group') continue;
      const subgraph = (node.data as FoldNodeData).subgraph;
      const found = visit(
        subgraph.nodes as AppNode[],
        subgraph.edges,
        [...groupPath, node.id],
      );
      if (found) return found;
    }
    return undefined;
  };

  const exact = visit(nodes, edges, []);
  if (exact) return exact;

  // Compatibility fallback for callers that reconstructed data objects. New recursive documents require
  // globally unique non-boundary ids, so the first graph-layer match remains deterministic for normal nodes.
  const visitById = (
    scopedNodes: readonly AppNode[],
    scopedEdges: readonly Edge[],
    groupPath: readonly string[],
  ): FoldGraphContext | undefined => {
    if (scopedNodes.some((node) => node.id === nodeId)) return { nodes: scopedNodes, edges: scopedEdges, groupPath };
    for (const node of scopedNodes) {
      if (node.data.kind !== 'group') continue;
      const subgraph = (node.data as FoldNodeData).subgraph;
      const found = visitById(subgraph.nodes as AppNode[], subgraph.edges, [...groupPath, node.id]);
      if (found) return found;
    }
    return undefined;
  };
  return visitById(nodes, edges, []);
}

/** All descendants, including nested group nodes, for conflict and pending aggregation. */
export function foldDescendantNodeIds(data: FoldNodeData): string[] {
  const ids: string[] = [];
  const visit = (items: readonly AppNode[]) => {
    for (const node of items) {
      ids.push(node.id);
      if (node.data.kind === 'group') {
        visit((node.data as FoldNodeData).subgraph.nodes as AppNode[]);
      }
    }
  };
  visit(data.subgraph.nodes as AppNode[]);
  return ids;
}

/** Flatten the driver summary while preserving the direct owner used by the visibility action. */
export function foldProcessMembers(data: FoldNodeData, rootGroupId: string): FoldProcessMember[] {
  const members: FoldProcessMember[] = [];
  const visit = (
    ownerData: FoldNodeData,
    ownerGroupId: string,
    groupPath: readonly string[],
    ancestorsVisible: boolean,
  ) => {
    const hidden = new Set(ownerData.canvasHiddenNodeIds ?? []);
    for (const node of ownerData.subgraph.nodes as AppNode[]) {
      const visible = ancestorsVisible && !hidden.has(node.id);
      if (node.data.kind === 'process') {
        members.push({
          node: node as AppNode & { data: ProcessNodeData },
          ownerGroupId,
          groupPath,
          canvasVisible: visible,
        });
        continue;
      }
      if (node.data.kind === 'group') {
        visit(node.data as FoldNodeData, node.id, [...groupPath, node.id], visible);
      }
    }
  };
  visit(data, rootGroupId, [rootGroupId], true);
  return members;
}
