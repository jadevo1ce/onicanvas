import type { Edge } from '@xyflow/react';
import type { AppNode, SolverTrace } from '../store';
import type { FoldNodeData, ItemMaterialBinding, MaterialNodeData } from '../types';
import { itemMaterialIdentityKey } from '../data/itemPhaseModel';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { ignoredProcessFlowSummary } from './balanceSummary';

export type SelectedFlowEntry = {
  materialId: string;
  itemMaterial?: ItemMaterialBinding;
  displayName?: string;
  net: number;
  poolNodeId?: string;
};

export type SelectionBalanceScope = {
  active: boolean;
  flowEntries: SelectedFlowEntry[];
  powerNodes: AppNode[];
};

const scopeSelectable = (node: AppNode): boolean => (
  node.data.kind === 'process'
  || node.data.kind === 'material'
  || node.data.kind === 'group'
);

function childGraph(node: AppNode): { nodes: AppNode[]; edges: Edge[] } | undefined {
  if (node.data.kind !== 'group') return undefined;
  const subgraph = (node.data as FoldNodeData).subgraph;
  return {
    nodes: subgraph.nodes as AppNode[],
    edges: subgraph.edges as Edge[],
  };
}

function flattenGraph(nodes: AppNode[], edges: Edge[]): { nodes: AppNode[]; edges: Edge[] } {
  const flatNodes = [...nodes];
  const flatEdges = [...edges];
  for (const node of nodes) {
    const child = childGraph(node);
    if (!child) continue;
    const nested = flattenGraph(child.nodes, child.edges);
    flatNodes.push(...nested.nodes);
    flatEdges.push(...nested.edges);
  }
  return { nodes: flatNodes, edges: flatEdges };
}

function addProcessIds(node: AppNode, ids: Set<string>): void {
  if (node.data.kind === 'process') ids.add(node.id);
  const child = childGraph(node);
  if (!child) return;
  for (const nested of child.nodes) addProcessIds(nested, ids);
}

function selectedPowerRoots(nodes: AppNode[], processIds: Set<string>): AppNode[] {
  const roots: AppNode[] = [];
  for (const node of nodes) {
    if (node.selected) {
      addProcessIds(node, processIds);
      if (node.data.kind === 'process' || node.data.kind === 'group') roots.push(node);
      continue;
    }
    const child = childGraph(node);
    if (child) roots.push(...selectedPowerRoots(child.nodes, processIds));
  }
  return roots;
}

/**
 * 框选摘要按选中过程的实际边流量取净值：
 * 选区内同物质的生产/消费互相抵消，余量才是该区域相对图外的输入输出。
 */
export function selectionBalanceScope(
  nodes: AppNode[],
  edges: Edge[],
  solveTrace: SolverTrace,
): SelectionBalanceScope {
  const flat = flattenGraph(nodes, edges);
  const selectedCount = flat.nodes.filter((node) => node.selected && scopeSelectable(node)).length;
  if (selectedCount <= 1) return { active: false, flowEntries: [], powerNodes: nodes };

  const processIds = new Set<string>();
  const powerNodes = selectedPowerRoots(nodes, processIds);
  const nodeById = new Map(flat.nodes.map((node) => [node.id, node]));
  const flowByKey = new Map<string, SelectedFlowEntry>();
  const countedEdges = new Set<string>();

  for (const edge of flat.edges) {
    const sourceSelected = processIds.has(edge.source);
    const targetSelected = processIds.has(edge.target);
    if (sourceSelected === targetSelected) continue;

    const materialNodeId = sourceSelected ? edge.target : edge.source;
    const materialNode = nodeById.get(materialNodeId);
    if (materialNode?.data.kind !== 'material') continue;

    const solved = solveTrace.edges[edge.id];
    if (!solved?.determined || solved.value == null || !Number.isFinite(solved.value)) continue;
    if (countedEdges.has(edge.id)) continue;
    countedEdges.add(edge.id);

    const material = materialNode.data as MaterialNodeData;
    const identity = itemMaterialIdentityKey(material.materialId, material.itemMaterial);
    const key = identity;
    const current = flowByKey.get(key);
    const signed = sourceSelected ? Math.abs(solved.value) : -Math.abs(solved.value);
    flowByKey.set(key, {
      materialId: material.materialId,
      itemMaterial: material.itemMaterial,
      displayName: materialNodeDisplayName(material),
      net: (current?.net ?? 0) + signed,
    });
  }

  for (const entry of ignoredProcessFlowSummary(powerNodes, solveTrace)) {
    const key = itemMaterialIdentityKey(entry.materialId, entry.itemMaterial);
    const current = flowByKey.get(key);
    flowByKey.set(key, { ...entry, net: (current?.net ?? 0) + entry.net });
  }
  return {
    active: true,
    flowEntries: [...flowByKey.values()],
    powerNodes,
  };
}
