import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, MaterialNodeData } from '../types';
import { processById } from './processes';
import { SWEETLE_TENDING_ID } from './virtualResources';
import { isProcessPortIgnored } from '../processPortState';
import { isIgnoredLinearFlowEdge } from '../solver/diagnostics/analyzeTopology';
import { transportPoolKeyOf, transportRoleOf } from '../transportGraph';

/** Receives the compiled graph, so shared system interfaces have their real material identity. */
export function sweetlesTendingGrubfruit(nodes: readonly Node<AppNodeData>[], edges: readonly Edge[]): ReadonlySet<string> {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const materials = new Map(nodes.flatMap((node) => node.data.kind === 'material' && node.data.materialId === SWEETLE_TENDING_ID ? [[node.id, node.data] as const] : []));
  const activeEdges = edges.filter((edge) => !isIgnoredLinearFlowEdge(edge));
  const reachable = new Set<string>();
  for (const edge of activeEdges) {
    if (!materials.has(edge.source)) continue;
    const plant = nodeById.get(edge.target);
    if (plant?.data.kind !== 'process' || plant.data.plant?.pollination !== 'sweetle') continue;
    const process = processById.get(plant.data.processId);
    if (!process || !['WormPlant', 'SuperWormPlant'].includes(process.entityId)
      || isProcessPortIgnored(plant.data, { materialId: SWEETLE_TENDING_ID, direction: 'input' })) continue;
    reachable.add(edge.source);
  }
  const deposits = new Map<string, string[]>();
  for (const [id, material] of materials) {
    const pool = transportPoolKeyOf(material);
    if (pool && transportRoleOf(material) === 'deposit') deposits.set(pool, [...(deposits.get(pool) ?? []), id]);
  }
  const pending = [...reachable];
  const visitedPools = new Set<string>();
  while (pending.length) {
    const material = materials.get(pending.pop()!) as MaterialNodeData;
    if (transportRoleOf(material) !== 'withdraw') continue;
    const pool = transportPoolKeyOf(material);
    if (!pool || visitedPools.has(pool)) continue;
    visitedPools.add(pool);
    for (const id of deposits.get(pool) ?? []) if (!reachable.has(id)) { reachable.add(id); pending.push(id); }
  }
  const result = new Set<string>();
  for (const edge of activeEdges) {
    if (!reachable.has(edge.target)) continue;
    const sweetle = nodeById.get(edge.source);
    if (sweetle?.data.kind !== 'process' || !sweetle.data.critter?.provideTending
      || processById.get(sweetle.data.processId)?.entityId !== 'DivergentBeetle'
      || isProcessPortIgnored(sweetle.data, { materialId: SWEETLE_TENDING_ID, direction: 'output' })) continue;
    result.add(sweetle.id);
  }
  return result;
}
