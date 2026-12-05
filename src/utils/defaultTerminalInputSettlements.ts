import { processById, recipeIdsOf } from '../data/processes';
import { isServiceRequestResource } from '../data/virtualResources';
import { isIgnoredLinearFlowEdge } from '../solver/diagnostics/analyzeTopology';
import type { SystemSourceGraph, SystemSourceNode } from '../systems/systemGraph';
import type { MaterialNodeData } from '../types';
import { defaultMaterialSettlement, materialSettlement, supportsMaterialSurplusPolicy } from './materialSurplusPolicy';

/** Choose an initial boundary for unconfigured inputs of terminal equipment.
 * Inspect the whole source graph: a shared port can also serve production inside
 * another system. Never cut that common pool merely because it feeds a sink. */
export function withDefaultTerminalInputSettlements(graph: SystemSourceGraph): SystemSourceGraph {
  const nodes = new Map<string, SystemSourceNode>();
  const edges: SystemSourceGraph['edges'] = [];
  const collect = (source: SystemSourceGraph) => {
    edges.push(...source.edges);
    for (const node of source.nodes) {
      nodes.set(node.id, node);
      if (node.data.kind === 'system') collect(node.data.implementation);
    }
  };
  collect(graph);
  const automatic = new Set([...nodes.values()].filter(node => node.data.kind === 'material'
    && node.data.settlementSource === 'default' && node.data.settlement === 'breakpoint'
    && defaultMaterialSettlement(node.data) === 'normal'
    && (!node.data.externalPort || node.data.externalPort.mode === 'balance')).map(node => node.id));
  const catalogBreakpoints = new Set([...nodes.values()].filter(node => node.data.kind === 'material'
    && node.data.settlementSource === 'default' && node.data.settlement === 'breakpoint'
    && defaultMaterialSettlement(node.data) === 'breakpoint'
    && (!node.data.externalPort || node.data.externalPort.mode === 'balance')).map(node => node.id));
  const candidates = new Set([...nodes.values()].filter(node => {
    if (node.data.kind !== 'material') return false;
    const data = node.data;
    return (automatic.has(node.id) || (data.settlement == null && data.surplusPolicy == null
      && !data.externalPort && materialSettlement(data) === 'normal')) && !data.transport
      && !data.testMaterial && !isServiceRequestResource(data.materialId)
      && supportsMaterialSurplusPolicy(data);
  }).map(node => node.id));
  if (!candidates.size && !automatic.size && !catalogBreakpoints.size) return graph;

  const terminals = new Set([...nodes.values()].filter(node => {
    if (node.data.kind !== 'process') return false;
    const recipes = recipeIdsOf(node.data).map(id => processById.get(id));
    // Electric generators have an actual product even when no material exits.
    // A bare, unconfigured driver or an ignored output is not a terminal recipe.
    return recipes.length > 0 && recipes.every(recipe => recipe?.kind === 'building'
      && recipe.inputs.length > 0 && recipe.outputs.length === 0 && (recipe.powerGenerated ?? 0) <= 0);
  }).map(node => node.id));
  const consumed = new Set<string>();
  const produced = new Set<string>();
  const hasConsumer = new Set<string>();
  for (const edge of edges) {
    if (isIgnoredLinearFlowEdge(edge)) continue;
    hasConsumer.add(edge.source);
    if (nodes.get(edge.target)?.data.kind === 'material') {
      terminals.delete(edge.source);
      produced.add(edge.target);
    }
  }
  for (const edge of edges) {
    if (isIgnoredLinearFlowEdge(edge) || !candidates.has(edge.source)) continue;
    if (terminals.has(edge.target)) consumed.add(edge.source);
    else candidates.delete(edge.source);
  }
  const selected = new Set([...consumed].filter(id => candidates.has(id)));
  for (const id of catalogBreakpoints) selected.add(id);
  const changes = new Map<string, MaterialNodeData>();
  for (const id of new Set([...selected, ...automatic])) {
    const data = nodes.get(id)!.data as MaterialNodeData;
    if (selected.has(id)) {
      // Preserve the ordinary external source only while this is an input-only
      // endpoint. Connecting a producer must not invent new outside supply.
      const externalPort = data.transport || produced.has(id) || !hasConsumer.has(id)
        ? undefined : { mode: 'balance' as const, dir: 'in' as const };
      const direction = data.externalPort?.mode === 'balance' ? data.externalPort.dir : undefined;
      if (data.settlementSource === 'default' && (direction ?? null) === (externalPort?.dir ?? null)) continue;
      changes.set(id, { ...data, settlement: 'breakpoint', settlementSource: 'default', externalPort });
    } else {
      // Adding a productive branch makes this a common supply again. Recompute
      // only untouched defaults; authored normal/breakpoint/all never changes.
      const { settlement: _mode, settlementSource: _source, externalPort: _port, ...ordinary } = data;
      changes.set(id, ordinary);
    }
  }
  if (!changes.size) return graph;
  const apply = (source: SystemSourceGraph): SystemSourceGraph => ({
    ...source,
    nodes: source.nodes.map(node => {
      if (node.data.kind === 'system') return { ...node, data: { ...node.data,
        implementation: { ...apply(node.data.implementation), ports: node.data.implementation.ports },
      } };
      return changes.has(node.id) ? { ...node, data: changes.get(node.id)! } : node;
    }),
  });
  return apply(graph);
}
