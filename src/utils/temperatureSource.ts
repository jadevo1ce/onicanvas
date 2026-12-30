import type { Edge } from '@xyflow/react';
import type { AppNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { processById } from '../data/processes';
import { streamsEnabled } from '../graph/streamJunction';
import { isIgnoredLinearFlowEdge } from '../diagnostics/analyzeTopology';
import {
  hasTemperatureChangeFromC,
  hasTransitionFromC,
  isTemperatureChangeProcessId,
  temperatureChangeProcessDirection,
  normalizeTemperatureChangeNodeConfig,
  normalizeTransitionNodeConfig,
  transitionNodePorts,
} from '../data/heatModel';

type GraphNode = { id: string; data: AppNodeData };
/** Only a sole geyser supply fixes the inventory itself. At a junction it fixes just its own inlet. */
export function standaloneGeyserTemperatures(nodes: readonly GraphNode[], edges: readonly Edge[]) {
  const result = new Map<string, number>();
  if (!streamsEnabled) return result;
  const seen = new Set<string>();
  const byId = new Map(nodes.map((n) => [n.id, n.data]));
  for (const edge of edges) {
    if (isIgnoredLinearFlowEdge(edge)) continue;
    if (seen.has(edge.target)) {
      result.delete(edge.target);
      continue;
    }
    seen.add(edge.target);
    const temp = edge.data?.temperatureC;
    if (edge.data?.fixedProducerTemperature !== true || typeof temp !== 'number' || !Number.isFinite(temp)) continue;
    const producer = byId.get(edge.source);
    const material = byId.get(edge.target);
    if (producer?.kind !== 'process' || processById.get(producer.processId)?.kind !== 'geyser'
      || material?.kind !== 'material' || material.transport || material.testMaterial || material.temperature?.mode === 'ignore') continue;
    const port = material.externalPort;
    if ((port?.mode === 'pin' && port.value < 0) || (port?.mode === 'balance' && port.dir === 'in')) continue;
    result.set(edge.target, temp);
  }
  return result;
}

export type MaterialTemperatureSourceKind = 'fixed' | 'solved' | 'variable' | 'producer' | 'temperature-change' | 'transition' | 'edge';
export type DisplayedMaterialTemperatureInfo = { valueC: number; source: MaterialTemperatureSourceKind };

function isFixedTemperatureProducer(processId: string | undefined, edgeFixed: boolean): boolean {
  if (edgeFixed) return true;
  const proc = processId ? processById.get(processId) : undefined;
  return proc?.kind === 'geyser';
}

/** Returns undefined for non-thermal processes, otherwise whether the process
 * currently participates in temperature/Heat semantics. */
function thermalProcessHeatEnabled(data: ProcessNodeData): boolean | undefined {
  if (isTemperatureChangeProcessId(data.processId)) {
    return normalizeTemperatureChangeNodeConfig(data.temperatureChange).heatMode !== 'ignore';
  }
  const process = processById.get(data.processId);
  if (process?.kind !== 'transition') return undefined;
  return normalizeTransitionNodeConfig(process.id, data.transition).heatMode !== 'ignore';
}

export function materialIdOfGraphNode(nodes: GraphNode[], nodeId: string): string | undefined {
  const node = nodes.find((n) => n.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
}

export function fixedMaterialTemperatureFromProducers(
  nodes: GraphNode[],
  edges: Edge[],
  materialNodeId: string,
  ignoreProcessId?: string,
): number | undefined {
  return fixedMaterialTemperatureInfoFromProducers(nodes, edges, materialNodeId, ignoreProcessId)?.valueC;
}

export function fixedMaterialTemperatureInfoFromProducers(
  nodes: GraphNode[],
  edges: Edge[],
  materialNodeId: string,
  ignoreProcessId?: string,
): DisplayedMaterialTemperatureInfo | undefined {
  const materialId = materialIdOfGraphNode(nodes, materialNodeId);
  if (!materialId) return undefined;
  const materialNode = nodes.find((n) => n.id === materialNodeId);
  const materialTemperature = materialNode?.data.kind === 'material' ? (materialNode.data as MaterialNodeData).temperature : undefined;
  // default 只是相变/温度变化同步到物质状态的可编辑预设，不是外部固定温度。
  // 把 default 当成 fixed 会让过程读回自己写入的预设，进而把自己的温度控件锁住。
  if (materialTemperature?.mode === 'fixed' && typeof materialTemperature.valueC === 'number') {
    return { valueC: materialTemperature.valueC, source: 'fixed' };
  }
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    if (edge.target !== materialNodeId || edge.source === ignoreProcessId) continue;
    const edgeData = edge.data as { temperatureC?: number; fixedProducerTemperature?: boolean } | undefined;
    const edgeTemperature = edgeData?.temperatureC;
    const sourceNode = nodeById.get(edge.source);
    const pd = sourceNode?.data.kind === 'process' ? sourceNode.data as ProcessNodeData : undefined;
    if (pd && thermalProcessHeatEnabled(pd) === false) continue;
    if (typeof edgeTemperature === 'number') {
      if (!isFixedTemperatureProducer(pd?.processId, edgeData?.fixedProducerTemperature === true)) continue;
      return { valueC: edgeTemperature, source: 'producer' };
    }
  }
  return undefined;
}

export function displayedMaterialTemperatureInfo(
  nodes: GraphNode[],
  edges: Edge[],
  materialNodeId: string,
  materialId: string,
): DisplayedMaterialTemperatureInfo | undefined {
  const materialNode = nodes.find((n) => n.id === materialNodeId);
  const materialTemperature = materialNode?.data.kind === 'material' ? (materialNode.data as MaterialNodeData).temperature : undefined;
  if (materialTemperature?.mode === 'ignore') return undefined;
  if ((materialTemperature?.mode === 'fixed' || materialTemperature?.mode === 'solve' || materialTemperature?.mode === 'variable' || materialTemperature?.mode === 'default') && typeof materialTemperature.valueC === 'number') {
    return {
      valueC: materialTemperature.valueC,
      source: materialTemperature.mode === 'fixed'
        ? 'fixed'
        : materialTemperature.mode === 'variable'
          ? 'variable'
          : materialTemperature.mode === 'default'
            ? materialTemperature.defaultSource ?? 'producer'
            : 'solved',
    };
  }
  const fixed = fixedMaterialTemperatureInfoFromProducers(nodes, edges, materialNodeId);
  if (fixed != null) return fixed;

  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  for (const edge of edges) {
    if (edge.source !== materialNodeId) continue;
    const edgeTemperature = (edge.data as { temperatureC?: number } | undefined)?.temperatureC;
    const targetNode = nodeById.get(edge.target);
    const targetProcessData = targetNode?.data.kind === 'process' ? targetNode.data as ProcessNodeData : undefined;
    if (targetProcessData && thermalProcessHeatEnabled(targetProcessData) === false) continue;
    if (typeof edgeTemperature === 'number') return { valueC: edgeTemperature, source: 'edge' };
  }

  for (const edge of edges) {
    const procId = edge.source === materialNodeId ? edge.target : edge.target === materialNodeId ? edge.source : undefined;
    if (!procId) continue;
    const procNode = nodeById.get(procId);
    if (!procNode || procNode.data.kind !== 'process') continue;
    const pd = procNode.data as ProcessNodeData;
    if (temperatureChangeProcessDirection(pd.processId) === 'legacy') {
      const cfg = normalizeTemperatureChangeNodeConfig(pd.temperatureChange);
      if (cfg.heatMode !== 'ignore' && edge.target === procId && materialId === cfg.materialId && hasTemperatureChangeFromC(pd.temperatureChange)) return { valueC: cfg.fromC, source: 'temperature-change' };
    } else {
      const proc = processById.get(pd.processId);
      if (proc?.kind !== 'transition') continue;
      const cfg = normalizeTransitionNodeConfig(proc.id, pd.transition);
      const ports = transitionNodePorts(proc, cfg);
      if (cfg.heatMode !== 'ignore' && edge.target === procId && materialId === ports.meta.inputMaterialId && hasTransitionFromC(pd.transition)) return { valueC: cfg.fromC, source: 'transition' };
    }
  }

  return undefined;
}

export function displayedMaterialTemperature(
  nodes: GraphNode[],
  edges: Edge[],
  materialNodeId: string,
  materialId: string,
): number | undefined {
  return displayedMaterialTemperatureInfo(nodes, edges, materialNodeId, materialId)?.valueC;
}

export function materialHasThermalTemperatureContext(
  nodes: GraphNode[],
  edges: Edge[],
  materialNodeId: string,
): boolean {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    if (edge.source === materialNodeId || edge.target === materialNodeId) {
      const temperatureC = (edge.data as { temperatureC?: number } | undefined)?.temperatureC;
      if (typeof temperatureC === 'number' && Number.isFinite(temperatureC)) {
        const processNodeId = edge.source === materialNodeId ? edge.target : edge.source;
        const processNode = nodeById.get(processNodeId);
        const processData = processNode?.data.kind === 'process' ? processNode.data as ProcessNodeData : undefined;
        // Keep objective temperatures from geysers/buildings, but never let a
        // stale edge from an ignored thermal process reactivate temperature semantics.
        if (!processData || thermalProcessHeatEnabled(processData) !== false) return true;
      }
    }
    const procId = edge.source === materialNodeId ? edge.target : edge.target === materialNodeId ? edge.source : undefined;
    if (!procId) continue;
    const procNode = nodeById.get(procId);
    if (!procNode || procNode.data.kind !== 'process') continue;
    const pd = procNode.data as ProcessNodeData;
    if (thermalProcessHeatEnabled(pd) === true) return true;
  }
  return false;
}

export function materialStateTemperatureInfo(
  nodes: GraphNode[],
  edges: Edge[],
  materialNodeId: string,
  materialId: string,
): DisplayedMaterialTemperatureInfo | undefined {
  const info = displayedMaterialTemperatureInfo(nodes, edges, materialNodeId, materialId);
  if (!info) return undefined;
  if (info.source === 'producer' || info.source === 'edge') {
    return materialHasThermalTemperatureContext(nodes, edges, materialNodeId) ? info : undefined;
  }
  return info;
}

export function materialStateTemperature(
  nodes: GraphNode[],
  edges: Edge[],
  materialNodeId: string,
  materialId: string,
): number | undefined {
  return materialStateTemperatureInfo(nodes, edges, materialNodeId, materialId)?.valueC;
}
