import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData } from './types';

type AppNode = Node<AppNodeData>;
type EdgeLike = Pick<Edge, 'id' | 'source' | 'target' | 'data'>;

function isFlowEdge(edge: EdgeLike): boolean {
  const d = edge.data as {
    boundary?: boolean;
    fold?: boolean;
    pending?: boolean;
    thermalPending?: boolean;
  } | undefined;
  return !d?.boundary && !d?.fold && !d?.pending && !d?.thermalPending;
}

function nodeMap(nodes: AppNode[]): Map<string, AppNode> {
  return new Map(nodes.map((n) => [n.id, n]));
}

function processProducerCount(edges: Edge[], byId: Map<string, AppNode>, materialNodeId: string): number {
  return new Set(edges.flatMap((e) => {
    if (!isFlowEdge(e) || e.target !== materialNodeId) return [];
    return byId.get(e.source)?.data.kind === 'process' ? [e.source] : [];
  })).size;
}

function processConsumerCount(edges: Edge[], byId: Map<string, AppNode>, materialNodeId: string): number {
  return new Set(edges.flatMap((e) => {
    if (!isFlowEdge(e) || e.source !== materialNodeId) return [];
    return byId.get(e.target)?.data.kind === 'process' ? [e.target] : [];
  })).size;
}

export function edgePriorityCompetitionSide(nodes: AppNode[], edges: Edge[], edge: EdgeLike): 'producer' | 'consumer' | null {
  if (!isFlowEdge(edge)) return null;
  const byId = nodeMap(nodes);
  const source = byId.get(edge.source);
  const target = byId.get(edge.target);
  if (!source || !target) return null;

  if (source.data.kind === 'process' && target.data.kind === 'material') {
    return processProducerCount(edges, byId, target.id) >= 2 ? 'producer' : null;
  }
  if (source.data.kind === 'material' && target.data.kind === 'process') {
    return processConsumerCount(edges, byId, source.id) >= 2 ? 'consumer' : null;
  }
  return null;
}

export function isMeaningfulEdgePriority(nodes: AppNode[], edges: Edge[], edge: EdgeLike): boolean {
  return edgePriorityCompetitionSide(nodes, edges, edge) != null;
}

export function meaningfulEdgePriorityIds(nodes: AppNode[], edges: Edge[]): Set<string> {
  const ids = new Set<string>();
  for (const edge of edges) if (isMeaningfulEdgePriority(nodes, edges, edge)) ids.add(edge.id);
  return ids;
}
