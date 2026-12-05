import type { Edge } from '@xyflow/react';
import type { AppNode } from '../store';
import type { ProcessNodeData } from '../types';
import { processById } from './processes';

export function hasSavedBiologicalHeat(data: ProcessNodeData): boolean {
  return !!(data.critter?.temperature?.enabled || data.plant?.temperature?.enabled
    || data.biologicalHeatEstimate?.enabled || data.retiredThermalPlugins?.length);
}

export function isRetiredBiologicalHeatEdge(edge: Pick<Edge, 'data'>): boolean {
  return edge.data?.retiredBiologicalHeat === true;
}

/** Old biological ports are document data only. Wheezewort's operational
 * cooling input was already a real Heat port independent of body temperature. */
export function markRetiredBiologicalHeatEdges(nodes: readonly AppNode[], edges: Edge[]): Edge[] {
  if (edges.length === 0) return edges;
  const byId = new Map(nodes.map((node) => [node.id, node.data]));
  let changed = false;
  const marked = edges.map((edge) => {
    if (edge.data?.fold || edge.data?.boundary || edge.type === 'association') return edge;
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    const input = source?.kind === 'material' && source.materialId === 'Heat';
    const output = target?.kind === 'material' && target.materialId === 'Heat';
    const processData = input ? target : output ? source : undefined;
    const process = processData?.kind === 'process' ? processById.get(processData.processId) : undefined;
    const retire = processData?.kind === 'process'
      && (process?.kind === 'critter' ? !!processData.critter?.temperature
        : process?.kind === 'plant' && !(input && process.entityId === 'ColdBreather') && !!processData.plant?.temperature);
    if (retire === isRetiredBiologicalHeatEdge(edge)) return edge;
    changed = true;
    const { retiredBiologicalHeat: _old, ...data } = edge.data ?? {};
    return { ...edge, data: retire ? { ...data, retiredBiologicalHeat: true } : data };
  });
  return changed ? marked : edges;
}
