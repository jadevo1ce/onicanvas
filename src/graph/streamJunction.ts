/// <reference types="vite/client" />
import type { Edge } from '@xyflow/react';
import type { AppNode } from '../store';
import { processById } from '../data/processes';
import type { AppNodeData, MaterialNodeData, MaterialTemperatureConfig, ProcessNodeData } from '../types';
import { thermalMaterial } from '../data/heatModel';
import { converterRule, type ConverterRule } from '../data/streamRules';
import { fixedOutputC } from '../data/fixedStreamTemperature';
import { fluidPumpSpecForProcessId } from '../data/fluidPumpModel';
import { isIgnoredLinearFlowEdge } from '../diagnostics/analyzeTopology';

// Keep the experimental material model independent of the solver backend.
// The JS and Wasm implementations must see exactly the same graph.
export const streamsEnabled = (import.meta.env?.VITE_RATTLE_STREAMS
  ?? (globalThis as { process?: { env?: Record<string, string> } }).process?.env?.VITE_RATTLE_STREAMS) === '1';
export const isStreamInlet = (edge: Pick<Edge, 'data'>) => streamsEnabled && edge.data?.streamInlet === true;

// Source order must survive import, grouping and graph traversal order.
export function orderedInlets(edges: readonly Edge[], target: string) {
  return edges
    .filter((e) => e.target === target && isStreamInlet(e) && !isIgnoredLinearFlowEdge(e))
    .sort(
      (a, b) => Number(a.data?.streamIndex ?? 0) - Number(b.data?.streamIndex ?? 0) || a.id.localeCompare(b.id),
    );
}

export function canMixStream(materialId: string) {
  const material = thermalMaterial(materialId);
  return (
    material?.id === materialId &&
    (material.state === 'Liquid' || material.state === 'Gas') &&
    Number(material.specificHeatCapacity) > 0
  );
}

export function streamProcessRule(processId: string, output: string): (ConverterRule & { fixedC?: number }) | undefined {
  if (!streamsEnabled) return;
  if (processId === 'b:Electrolyzer#0' && (output === 'Oxygen' || output === 'Hydrogen')) {
    return { inputs: [['Water']], minimumC: 70 };
  }
  if (fluidPumpSpecForProcessId(processId) && canMixStream(output)) return { inputs: [[output]] };
  const fixedC = fixedOutputC(processId, output);
  if (fixedC != null) return { inputs: [], fixedC };
  const rule = converterRule(processId, output);
  // Desalinated water can be measured at the outlet. Keep the transfer
  // equation as well, so this observation also constrains the brine.
  if (rule && processId.startsWith('b:Desalinator#') && (output === 'Water' || output === 'DirtyWater'))
    return { ...rule, editable: true };
  return rule;
}

type GraphNode = { id: string; data: AppNodeData };
export function isMixture(inputs: readonly Edge[], data: MaterialNodeData) {
  if (!streamsEnabled) return false;
  // A legacy external source has no independent temperature here. Do
  // not move its authored value onto unrelated production edges.
  const port = data.externalPort;
  if ((port?.mode === 'pin' && port.value < 0) || (port?.mode === 'balance' && port.dir === 'in')) return false;
  if (data.transport || data.temperature?.mode === 'ignore' || data.testMaterial || !inputs.length) return false;
  if (inputs.every(isStreamInlet)) return true;
  return (
    inputs.length > 1 && canMixStream(data.materialId) && inputs.every((e) => isStreamInlet(e) || !e.data?.driver)
  );
}

// Direct process outputs share one visible destination. The setting belongs
// to this connection so it follows the producer through splits and reordering.
export function processInlet(edge: Edge, producer: ProcessNodeData, outlet: MaterialNodeData) {
  const rule = streamProcessRule(producer.processId, outlet.materialId);
  const locked =
    edge.data?.fixedProducerTemperature === true || processById.get(producer.processId)?.kind === 'geyser';
  const fixedC =
    locked && typeof edge.data?.temperatureC === 'number' && Number.isFinite(edge.data.temperatureC)
      ? edge.data.temperatureC
      : rule?.fixedC;
  const authored = edge.data?.inletTemperature as MaterialTemperatureConfig | undefined;
  const inherited =
    outlet.temperature?.mode === 'fixed' || outlet.temperature?.mode === 'variable'
      ? outlet.temperature
      : undefined;
  const config: MaterialTemperatureConfig =
    fixedC != null
      ? { mode: 'fixed', valueC: fixedC }
      : rule && !rule.editable
        ? { mode: 'solve' }
        : (authored ?? inherited ?? { mode: 'solve' });
  return { config, locked: fixedC != null || (!!rule && !rule.editable), rule };
}

export function streamOutlet(
  nodes: readonly GraphNode[],
  edges: readonly Edge[],
  id: string,
  data: MaterialNodeData,
) {
  if (!streamsEnabled || data.transport || data.temperature?.mode === 'ignore') return;
  const incoming = edges.filter((e) => e.target === id && !isIgnoredLinearFlowEdge(e));
  if (!incoming.length) return;
  if (isMixture(incoming, data))
    return {
      kind: 'mix' as const,
      incoming: incoming.every(isStreamInlet)
        ? orderedInlets(incoming, id)
        : incoming.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })),
    };
  if (incoming.length !== 1) return;
  const source = nodes.find((n) => n.id === incoming[0].source)?.data;
  if (source?.kind !== 'process') return;
  const rule = streamProcessRule(source.processId, data.materialId);
  if (rule) return { kind: 'process' as const, incoming, ...rule };
}

// A confluence preserves the source identities (and hence their pins, variable
// memberships, edit history and branch flows). No second mass solver is needed:
// the existing 1:1 material drivers meter the amount actually reaching the join.
export function joinStreamSupplies(
  nodes: AppNode[],
  edges: Edge[],
  target: AppNode,
  source: AppNode,
  different: boolean,
  nextId: (prefix: string) => string,
): { nodes: AppNode[]; edges: Edge[] } | undefined {
  if (!streamsEnabled || target.data.kind !== 'material' || source.data.kind !== 'material') return;
  const { materialId } = target.data;
  if (!canMixStream(materialId) || source.data.materialId !== materialId) return;
  const active = edges.filter((e) => !isIgnoredLinearFlowEdge(e));
  const sources = [target, source];
  const feeds = (node: AppNode) => active.filter((e) => e.target === node.id);
  const downstream = (node: AppNode) => active.filter((e) => e.source === node.id);
  // Duplicate ports on a single recipe require the original port repair
  // (including its settlement conflict check), not a new supply junction.
  const targets = new Set(downstream(target).map((e) => e.target));
  if (downstream(source).some((e) => targets.has(e.target))) return;
  const joins = sources.filter((n) => n.data.kind === 'material' && isMixture(feeds(n), n.data));
  const independent = (n: AppNode) => {
    if (n.data.kind !== 'material') return false;
    const d = n.data;
    if (
      d.transport ||
      d.testMaterial ||
      d.itemMaterial ||
      d.foldPortDirection ||
      d.temperature?.mode === 'ignore' ||
      d.settlement === 'breakpoint'
    )
      return false;
    if (d.externalPort) {
      const port = d.externalPort;
      return port.mode === 'pin' ? port.value <= 0 : port.mode === 'balance' && port.dir === 'in';
    }
    if (feeds(n).length) return true;
    return d.temperature?.mode === 'fixed' && (!!d.temperature.editedAt || !downstream(n).length);
  };
  if (!sources.every(independent)) return;
  if (
    !different &&
    !joins.length &&
    !sources.some(
      (n) =>
        n.data.kind === 'material' &&
        (n.data.externalPort ||
          n.data.temperature?.mode === 'fixed' ||
          n.data.temperature?.mode === 'variable' ||
          streamOutlet(nodes, edges, n.id, n.data)),
    )
  )
    return;
  // Never short-circuit two states of the same conversion or consume a join
  // through one of its own legs.
  for (const [a, b] of [
    [target, source],
    [source, target],
  ]) {
    const next = new Set(downstream(a).map((e) => e.target));
    if (next.has(b.id) || feeds(b).some((e) => next.has(e.source))) return;
  }
  // If both sides already have ordinary production edges, keep them on
  // the original material. Splitting and rejoining must not insert extra
  // inventory nodes, or turn the two inlet values into an outlet constraint.
  const direct = new Map<string, MaterialTemperatureConfig>();
  const byId = new Map(nodes.map((n) => [n.id, n.data]));
  const settlement = target.data.settlement ?? source.data.settlement;
  const directOnly = sources.every((node) => {
    if (node.data.kind !== 'material' || node.data.externalPort || !feeds(node).length) return false;
    const material = node.data;
    return feeds(node).every((edge) => {
      const producer = byId.get(edge.source);
      if (producer?.kind !== 'process') return false;
      const { config, locked, rule } = processInlet(edge, producer, material);
      // Keep distinct transmission legs for unobserved pumps. An "all"
      // policy must cover the whole production, with no upstream surplus.
      if (rule && locked && settlement !== 'all') return false;
      // A bare "solve" placeholder can shadow a later shared setting.
      // Leave unset inlets unset. Preserve a single producer's explicit
      // direction, but never copy a mixture's solved value to its sources.
      if (!locked && !edge.data?.inletTemperature) {
        const t = material.temperature;
        if (t && config === t) direct.set(edge.id, t);
        else if (t?.mode === 'solve' && t.editedAt != null && feeds(node).length === 1)
          direct.set(edge.id, { mode: 'solve', heatSide: t.heatSide, editedAt: t.editedAt });
      }
      return true;
    });
  });
  if (directOnly) {
    // This path removes an inventory. Keep its authored settlement just as
    // in the ordinary merge. Incompatible policies are rejected upstream.
    const merged = nodes
      .filter((n) => n !== source)
      .map((n) => (n === target ? { ...n, data: { ...n.data, temperature: undefined,
        settlement, settlementSource: undefined } } : n));
    const connected = edges.map((edge) => {
      if (edge.target !== source.id && edge.source !== source.id && !direct.has(edge.id)) return edge;
      const config = direct.get(edge.id);
      return {
        ...edge,
        source: edge.source === source.id ? target.id : edge.source,
        target: edge.target === source.id ? target.id : edge.target,
        ...(config ? { data: { ...edge.data, inletTemperature: config } } : {}),
      };
    });
    return { nodes: merged, edges: connected };
  }
  const outlet: AppNode = joins[0] ?? {
    id: nextId('mat'),
    type: 'material',
    position: { ...target.position },
    data: { kind: 'material', materialId },
  };
  const branches = sources.filter((n) => n !== outlet);
  const prior = feeds(outlet).filter(isStreamInlet);
  // A merge feeds consumers from the common inventory in either drag
  // direction. A bypass can still be drawn explicitly after the merge.
  const branchIds = new Set(branches.map(n => n.id));
  const rerouted = edges.map((e) =>
    branchIds.has(e.source) && !isStreamInlet(e) && !isIgnoredLinearFlowEdge(e)
      ? { ...e, source: outlet.id }
      : e,
  );
  const lastIndex = Math.max(0, ...prior.map((e) => Number(e.data?.streamIndex ?? 0)));
  const added = branches.map(
    (n, i): Edge => ({
      id: nextId('e'),
      type: 'rate',
      source: n.id,
      target: outlet.id,
      data: { streamInlet: true, streamIndex: lastIndex + i + 1, continuous: true, driver: { ratio: 1 } },
    }),
  );
  const updated = nodes.map((n) => {
    const index = branches.indexOf(n);
    if (index < 0) return n;
    const position = { x: outlet.position.x - 240, y: outlet.position.y + (prior.length + index - 0.5) * 132 };
    return { ...n, position, selected: false };
  });
  return { nodes: joins.length ? updated : [...updated, outlet], edges: [...rerouted, ...added] };
}
