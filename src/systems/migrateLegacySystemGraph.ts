import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData } from '../types';
import { foldSystemContentRevision, withBuiltinSystemOrigin } from '../data/userSystemTemplates';
import { projectSystemGraph, systemSourceFromView, type SystemSourceGraph } from './systemGraph';

/** Rebase only pristine builtins when migration changes view ordering/metadata. */
export function migrateLegacySystemGraph(nodes: Node<AppNodeData>[], edges: Edge[]): SystemSourceGraph {
  const pristine = new Set<string>();
  const collect = (items: Node<AppNodeData>[]) => {
    for (const node of items) {
      if (node.data.kind !== 'group') continue;
      const origin = node.data.systemOrigin;
      if (origin?.source === 'builtin' && foldSystemContentRevision(node.data) === origin.baselineRevision) {
        pristine.add(node.id);
      }
      collect(node.data.subgraph.nodes);
    }
  };
  collect(nodes);
  const view = projectSystemGraph(systemSourceFromView(nodes, edges));
  const rebase = (items: Node<AppNodeData>[]): Node<AppNodeData>[] => items.map((node) => {
    if (node.data.kind !== 'group') return node;
    let data = { ...node.data, subgraph: { ...node.data.subgraph, nodes: rebase(node.data.subgraph.nodes) } };
    if (pristine.has(node.id) && data.systemOrigin?.source === 'builtin') {
      data = withBuiltinSystemOrigin(data, data.systemOrigin.templateId);
    }
    return { ...node, data };
  });
  return systemSourceFromView(rebase(view.nodes), view.edges);
}
