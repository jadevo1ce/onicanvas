import type { Node } from '@xyflow/react';
import type { AppNodeData } from '../types';

type AppNode = Node<AppNodeData>;

/** Prefer the nearest visible rendering; shared boundary aliases are not new entities. */
export function diagnosticNodeLocation(nodes: readonly AppNode[], nodeId: string, groupPath: string[] = []): {
  nodeId: string; groupPath: string[];
} | undefined {
  if (nodes.some(node => node.id === nodeId && !node.hidden)) return { nodeId, groupPath };
  for (const node of nodes) if (node.data.kind === 'group') {
    const found = diagnosticNodeLocation(node.data.subgraph.nodes as AppNode[], nodeId, [...groupPath, node.id]);
    if (found) return found;
  }
  return nodes.some(node => node.id === nodeId) ? { nodeId, groupPath } : undefined;
}

export function selectDiagnosticNode(nodes: readonly AppNode[], target: { nodeId: string; groupPath: string[] }, path: string[] = []): AppNode[] {
  return nodes.map(node => {
    const selected = node.id === target.nodeId && path.length === target.groupPath.length
      && path.every((id, index) => id === target.groupPath[index]);
    return {
      ...node, selected,
      ...(node.data.kind === 'group' ? { data: { ...node.data, subgraph: {
        ...node.data.subgraph, nodes: selectDiagnosticNode(node.data.subgraph.nodes as AppNode[], target, [...path, node.id]),
      } } } : {}),
    };
  });
}
