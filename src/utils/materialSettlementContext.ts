import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, MaterialNodeData, MaterialSettlement } from '../types';
import { isRetiredBiologicalHeatEdge } from '../data/retiredBiologicalHeat';
import { driverOf } from '../driverPortState';
import { compileSystemGraph, systemSourceFromView } from '../systems/systemGraph';
import { transportRoleOf } from '../transportGraph';
import { materialSettlement } from './materialSurplusPolicy';

type Nodes = readonly Node<AppNodeData>[];
const cache = new WeakMap<Nodes, WeakMap<readonly Edge[], ReturnType<typeof buildContext>>>();

function buildContext(nodes: Nodes, edges: readonly Edge[]) {
  // Fold interfaces are views of the same stock, not additional sources/sinks.
  const graph = nodes.some(node => node.data.kind === 'group')
    ? compileSystemGraph(systemSourceFromView(nodes, edges)) : { nodes, edges };
  const incoming = new Set<string>();
  const outgoing = new Set<string>();
  const materialIds = new Set(graph.nodes.filter(node => node.data.kind === 'material').map(node => node.id));
  const ignoredGroupInputs = new Map<string, Set<string>>();
  // Grouped conversions share one input per source stock. The bridge ignores
  // that input when any active member marks it ignored, including imported
  // saves whose member flags differ. Keep each output's policy independent.
  for (const edge of graph.edges) {
    const driver = driverOf(edge);
    if (!driver?.group || !driver.ignoredInput || edge.type === 'association'
      || edge.data?.fold || edge.data?.boundary || edge.data?.pending || edge.data?.thermalPending
      || !materialIds.has(edge.source) || !materialIds.has(edge.target)) continue;
    const sources = ignoredGroupInputs.get(driver.group) ?? new Set<string>();
    sources.add(edge.source);
    ignoredGroupInputs.set(driver.group, sources);
  }
  for (const edge of graph.edges) {
    if (isRetiredBiologicalHeatEdge(edge) || edge.type === 'association' || edge.data?.fold || edge.data?.boundary || edge.data?.pending) continue;
    // Thermal-pending links still express a real destination. Similarly an
    // ignored conversion port does not erase its other, active output/input.
    const driver = driverOf(edge);
    const ignoredInput = driver?.ignoredInput
      || (driver?.group && ignoredGroupInputs.get(driver.group)?.has(edge.source));
    if (!ignoredInput) outgoing.add(edge.source);
    if (!driver?.ignoredOutput) incoming.add(edge.target);
  }
  for (const node of graph.nodes) if (node.data.kind === 'material') {
    const role = transportRoleOf(node.data);
    if (role === 'deposit') outgoing.add(node.id);
    if (role === 'withdraw') incoming.add(node.id);
  }
  const isIntermediate = (id: string) => incoming.has(id) && outgoing.has(id);
  const settlement = (id: string, data: MaterialNodeData): MaterialSettlement => (
    isIntermediate(id) ? materialSettlement(data) : 'normal'
  );
  const externalPort = (id: string, data: MaterialNodeData) => (
    data.externalPort?.mode === 'balance' && !isIntermediate(id) ? undefined : data.externalPort
  );
  return { isIntermediate, settlement, externalPort };
}

/** Stored intent survives disconnect/reconnect; only two-sided stocks apply it.
 * Topology, never a solved rate/count, decides whether a resource is two-sided.
 * Shared by solver and canvas; memoized once per graph snapshot, not per node. */
export function materialSettlementContext(nodes: Nodes, edges: readonly Edge[]) {
  let byEdges = cache.get(nodes);
  if (!byEdges) cache.set(nodes, byEdges = new WeakMap());
  let context = byEdges.get(edges);
  if (!context) byEdges.set(edges, context = buildContext(nodes, edges));
  return context;
}
