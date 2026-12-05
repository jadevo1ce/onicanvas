import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData } from '../types';

export type GraphModule = {
  id: string;
  memberIds: string[];
};

function isModuleEdge(edge: Edge): boolean {
  const data = edge.data as { fold?: boolean; boundary?: boolean } | undefined;
  return !data?.fold && !data?.boundary;
}

export function buildGraphModules(nodes: Node<AppNodeData>[], edges: Edge[]): GraphModule[] {
  const nodeIds = new Set(nodes.filter((n) => !n.hidden).map((n) => n.id));
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) adj.set(id, []);
  for (const edge of edges) {
    if (!isModuleEdge(edge) || !nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    adj.get(edge.source)!.push(edge.target);
    adj.get(edge.target)!.push(edge.source);
  }

  const seen = new Set<string>();
  const modules: GraphModule[] = [];
  for (const node of nodes) {
    if (node.hidden || seen.has(node.id)) continue;
    const stack = [node.id];
    const memberIds: string[] = [];
    seen.add(node.id);
    while (stack.length) {
      const cur = stack.pop()!;
      memberIds.push(cur);
      for (const next of adj.get(cur) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        stack.push(next);
      }
    }
    memberIds.sort();
    modules.push({ id: `module:${memberIds.join('|')}`, memberIds });
  }

  return modules.sort((a, b) => {
    const apos = moduleSortPoint(a.memberIds, nodes);
    const bpos = moduleSortPoint(b.memberIds, nodes);
    return apos.y - bpos.y || apos.x - bpos.x || a.id.localeCompare(b.id);
  });
}

function moduleSortPoint(memberIds: string[], nodes: Node<AppNodeData>[]) {
  const members = new Set(memberIds);
  let x = Infinity;
  let y = Infinity;
  for (const node of nodes) {
    if (!members.has(node.id)) continue;
    x = Math.min(x, node.position.x);
    y = Math.min(y, node.position.y);
  }
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
}
