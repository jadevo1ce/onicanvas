import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData } from './types';
import type { EdgeInspectionRef } from './explain/edgeCertificate';

export type DriverPortPolicy = {
  ratio: number;
  group?: string;
  short?: string;
  icon?: string;
  ignoredInput?: boolean;
  ignoredOutput?: boolean;
};

export const driverOf = (edge: Edge | undefined): DriverPortPolicy | undefined =>
  edge?.data?.driver as DriverPortPolicy | undefined;

export const isDriverEdgeIgnored = (edge: Edge): boolean => {
  const driver = driverOf(edge);
  return !!(driver?.ignoredInput || driver?.ignoredOutput);
};

/** A grouped conversion consumes its common source once, across all outputs. */
export function driverEdgeGroup(edges: readonly Edge[], edgeId: string): Edge[] {
  const edge = edges.find((item) => item.id === edgeId);
  if (!edge || !driverOf(edge)) return [];
  const group = driverOf(edge)?.group;
  return group ? edges.filter((item) => item.source === edge.source && driverOf(item)?.group === group) : [edge];
}

export function setDriverPortPolicy(
  nodes: Node<AppNodeData>[], edges: Edge[], ref: EdgeInspectionRef,
  direction: 'input' | 'output', nodeId: string, ignored: boolean,
): { nodes: Node<AppNodeData>[]; edges: Edge[] } {
  const [head, ...tail] = ref.groupPath ?? [];
  if (head) return {
    nodes: nodes.map((node) => node.id === head && node.data.kind === 'group' ? {
      ...node, data: { ...node.data, subgraph: { ...node.data.subgraph, ...setDriverPortPolicy(
        node.data.subgraph.nodes, node.data.subgraph.edges, { ...ref, groupPath: tail }, direction, nodeId, ignored,
      ) } },
    } : node), edges,
  };
  const group = driverEdgeGroup(edges, ref.edgeId);
  const selected = new Set(group.filter((edge) => direction === 'input' ? edge.source === nodeId : edge.target === nodeId).map((edge) => edge.id));
  return { nodes, edges: edges.map((edge) => {
    if (!selected.has(edge.id)) return edge;
    const driver = { ...driverOf(edge)! };
    const key = direction === 'input' ? 'ignoredInput' : 'ignoredOutput';
    if (ignored) driver[key] = true;
    else delete driver[key];
    return { ...edge, data: { ...edge.data, driver } };
  }) };
}

/** Keep source records for restoration; hide only the unused visual endpoints. */
export function projectDriverPortVisibility<N extends Node<AppNodeData>>(nodes: readonly N[], edges: readonly Edge[]) {
  const ignoredNodes = new Set<string>();
  const visibleIncident = new Set<string>();
  for (const edge of edges) {
    const driver = driverOf(edge);
    if (driver?.ignoredInput) ignoredNodes.add(edge.source);
    if (driver?.ignoredOutput) ignoredNodes.add(edge.target);
    if (!isDriverEdgeIgnored(edge)) {
      visibleIncident.add(edge.source);
      visibleIncident.add(edge.target);
    }
  }
  return {
    nodes: nodes.map((node) => {
      const material = node.data.kind === 'material' ? node.data : undefined;
      const hidden = ignoredNodes.has(node.id) && !visibleIncident.has(node.id)
        && !material?.externalPort && !material?.transport && !material?.foldPortDirection;
      return hidden ? { ...node, hidden: true } : node;
    }),
    edges: edges.map((edge) => isDriverEdgeIgnored(edge) ? { ...edge, hidden: true } : edge),
  };
}

export function ignoredDriverGroups(nodes: readonly Node<AppNodeData>[], edges: readonly Edge[], groupPath: string[] = []): Array<{
  ref: EdgeInspectionRef; sourceMaterialId: string; label?: string; count: number;
}> {
  const groups: ReturnType<typeof ignoredDriverGroups> = [];
  const seen = new Set<string>();
  for (const edge of edges) {
    if (!isDriverEdgeIgnored(edge) || seen.has(edge.id)) continue;
    const group = driverEdgeGroup(edges, edge.id);
    group.forEach((item) => seen.add(item.id));
    const source = nodes.find((node) => node.id === edge.source);
    if (source?.data.kind !== 'material') continue;
    groups.push({ ref: { edgeId: edge.id, groupPath }, sourceMaterialId: source.data.materialId, label: driverOf(edge)?.short,
      count: Number(group.some((item) => driverOf(item)?.ignoredInput)) + group.filter((item) => driverOf(item)?.ignoredOutput).length });
  }
  for (const node of nodes) if (node.data.kind === 'group') {
    groups.push(...ignoredDriverGroups(node.data.subgraph.nodes, node.data.subgraph.edges, [...groupPath, node.id]));
  }
  return groups;
}
