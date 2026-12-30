import { streamMixture, heatWeights } from 'rattle-flow-engine';
import type { Edge } from '@xyflow/react';
import type { AppNode } from '../../store';
import type { MaterialTemperatureConfig } from '../../types';
import { canMixStream, streamsEnabled, streamProcessRule, processInlet, isMixture } from '../../graph/streamJunction';
import { thermalMaterial } from '../../data/heatModel';
import { isIgnoredLinearFlowEdge } from '../../diagnostics/analyzeTopology';

type StreamTerm = { id: string; fraction: number };
export type StreamRelation = { output: string; sources: StreamTerm[]; minimumC?: number; fixedC?: number };

// A process output feeding a common inventory needs its own temperature
// unknown, but no extra material or device in the mass/placement graph.
export function streamTopology(nodes: AppNode[], edges: Edge[]) {
  const byId = new Map(nodes.map((n) => [n.id, n.data]));
  const incoming = new Map<string, Edge[]>();
  for (const edge of streamsEnabled ? edges : []) {
    if (isIgnoredLinearFlowEdge(edge)) continue;
    const list = incoming.get(edge.target) ?? [];
    list.push(edge);
    incoming.set(edge.target, list);
  }
  const mixed = new Set<string>();
  const byEdge = new Map<string, string>();
  const inlets = new Map<string, MaterialTemperatureConfig>();
  for (const [target, inputs] of incoming) {
    const d = byId.get(target);
    if (d?.kind !== 'material' || !isMixture(inputs, d)) continue;
    mixed.add(target);
    for (const edge of inputs) {
      const src = byId.get(edge.source);
      if (src?.kind !== 'process') continue;
      const id = 'stream-inlet:' + edge.id;
      byEdge.set(edge.id, id);
      inlets.set(id, processInlet(edge, src, d).config);
    }
  }
  return { byId, incoming, mixed, byEdge, inlets };
}

// Same fluid, same phase, so c cancels. Pinning total throughput does not
// determine a mixture unless the individual inlet contributions are known.
export function streamRelations(
  topology: ReturnType<typeof streamTopology>,
  flow: (edge: Edge) => number | undefined,
  known: (id: string) => number | undefined,
  keyOf: (id: string) => string,
  attempt: <T>(output: string, work: () => T) => T | undefined = (_, work) => work(),
) {
  const { byId, incoming, mixed, byEdge } = topology;
  const result: StreamRelation[] = [];
  function processRelation(edge: Edge, output: string, materialId: string) {
    const process = byId.get(edge.source);
    if (process?.kind !== 'process') return;
    // A merged driver can withdraw several alternatives simultaneously.
    // Its first recipe name alone would silently discard the other feeds.
    const base = process.processId.replace(/(#\d+):[^:]+$/, '$1');
    const sameFamily = process.recipeIds && process.recipeIds.length > 1
      && process.recipeIds.every(id => id.startsWith(base + ':'));
    const rule = streamProcessRule(sameFamily ? base : process.processId, materialId);
    if (!rule) return;
    const emitted = flow(edge);
    if (emitted === 0) return;
    if (rule.fixedC != null) {
      if (emitted != null && emitted > 0) result.push({ output, sources: [], fixedC: rule.fixedC });
      return;
    }
    const ports = incoming.get(edge.source) ?? [];
    const ids: string[] = [], mass: number[] = [], capacity: number[] = [];
    for (const choices of rule.inputs) {
      const start = ids.length;
      for (const port of ports) {
        const md = byId.get(port.source);
        if (md?.kind !== 'material' || !choices.includes(md.materialId)) continue;
        const amount = flow(port);
        if (amount === 0) continue;
        if (md.temperature?.mode === 'ignore') return;
        // A single-source transfer needs no mixture ratio. Multi-port
        // conversions must use the actual withdrawals, including any
        // split between equivalent materials within one recipe slot.
        if (amount == null || !Number.isFinite(amount) || amount < 0) {
          if (rule.inputs.length !== 1 || choices.length !== 1 || ports.length !== 1 || amount != null) return;
          if (materialId !== md.materialId && process.processId !== 'b:Electrolyzer#0') return;
        }
        ids.push(port.source);
        mass.push(amount ?? 1);
        capacity.push(thermalMaterial(md.materialId)?.specificHeatCapacity ?? 0);
      }
      if (ids.length === start) return;
    }
    const weights = ids.length === 1 ? [1] : attempt(output, () => heatWeights(mass, capacity, true));
    if (!weights) return;
    result.push({ output, sources: ids.map((id, i) => ({ id, fraction: weights[i] })), minimumC: rule.minimumC });
  }
  for (const [output, inputs] of incoming) {
    const d = byId.get(output);
    if (d?.kind !== 'material' || d.transport || d.temperature?.mode === 'ignore') continue;
    const port = d.externalPort;
    if (port && ((port.mode === 'pin' && port.value < 0) || (port.mode === 'balance' && port.dir === 'in')))
      continue;
    if (mixed.has(output) && canMixStream(d.materialId)) {
      const sources = inputs
        .map((e) => {
          const id = byEdge.get(e.id);
          if (id) processRelation(e, id, d.materialId);
          return { id: id ?? e.source, amount: flow(e) };
        })
        .filter((s) => s.amount !== 0);
      if (
        !sources.length ||
        sources.some((s) => {
          if (s.amount != null && (!Number.isFinite(s.amount) || s.amount < 0)) return true;
          if (topology.inlets.has(s.id)) return false;
          const src = byId.get(s.id);
          return src?.kind !== 'material' || src.materialId !== d.materialId || src.temperature?.mode === 'ignore';
        })
      )
        continue;
      const terms = attempt(output, () => streamMixture(sources, known, keyOf));
      if (terms) result.push({ output, sources: terms });
    } else if (inputs.length === 1) processRelation(inputs[0], output, d.materialId);
  }
  return result;
}

// Legacy saves can specify a single water temperature even with several
// producers. Use it as the starting setting on each editable inlet. When
// cutting a connection, transfer its own setting back to the single material.
export function normalizeInletTemperatures(nodes: AppNode[], edges: Edge[]) {
  if (!streamsEnabled) return { nodes, edges };
  const topology = streamTopology(nodes, edges);
  const replace = new Map<string, MaterialTemperatureConfig | undefined>();
  const next = edges.map((e) => {
    const target = topology.byId.get(e.target);
    if (target?.kind !== 'material') return e;
    const id = topology.byEdge.get(e.id);
    const config = e.data?.inletTemperature as MaterialTemperatureConfig | undefined;
    if (id) {
      const original = target.temperature;
      if (original?.mode !== 'fixed' && original?.mode !== 'variable' &&
          !(original?.mode === 'solve' && original.editedAt != null)) return e;
      replace.set(e.target, undefined);
      // A join may have given an unedited inlet a bare solve placeholder.
      // Preserve explicit per-inlet settings and process rules when a legacy
      // shared setting (including the heat direction) is authored or loaded.
      if (config && (config.mode !== 'solve' || config.editedAt != null || config.heatSide != null)) return e;
      const source = topology.byId.get(e.source);
      if (source?.kind !== 'process' || processInlet(e, source, target).locked) return e;
      return { ...e, data: { ...e.data, inletTemperature: { ...original } } };
    }
    if (!config || topology.incoming.get(e.target)?.length !== 1 || isIgnoredLinearFlowEdge(e)) return e;
    replace.set(e.target, config);
    const { inletTemperature: _config, inletSolvedC: _solved, ...data } = e.data ?? {};
    return { ...e, data };
  });
  if (!replace.size) return { nodes, edges };
  return {
    nodes: nodes.map((n) =>
      n.data.kind === 'material' && replace.has(n.id)
        ? { ...n, data: { ...n.data, temperature: replace.get(n.id) } }
        : n,
    ),
    edges: next,
  };
}
