import { isStreamInlet, streamOutlet, processInlet, streamsEnabled } from '../graph/streamJunction';
import type { Edge } from '@xyflow/react';
import {
  canTemperatureChangeMaterial,
  isTemperatureChangeProcessId,
  normalizeTemperatureChangeNodeConfig,
  normalizeTransitionNodeConfig,
} from '../data/heatModel';
import { processById } from '../data/processes';
import type { AppNodeData, MaterialNodeData, MaterialTemperatureConfig, ProcessNodeData } from '../types';
import { displayedMaterialTemperatureInfo, standaloneGeyserTemperatures, type MaterialTemperatureSourceKind } from './temperatureSource';

export type MaterialTemperatureGraphNode = {
  id: string;
  data: AppNodeData;
};

export type MaterialTemperatureContext = {
  active: boolean;
  /** Directly connected, heat-enabled temperature process nodes. */
  processNodeIds: readonly string[];
};

export type HiddenMaterialTemperaturePresentation = {
  visible: false;
  reason: 'missing-material' | 'unsupported-material' | 'no-active-thermal-context';
};

export type VisibleMaterialTemperaturePresentation = {
  visible: true;
  /** User-facing configuration category. `derived` is an internal/default source. */
  variant: 'solve' | 'fixed' | 'variable' | 'derived' | 'ignored';
  /** A resolved presentation always has `valueC`; pending presentations never expose a stale value. */
  status: 'pending' | 'resolved';
  valueC?: number;
  minimumC?: number;
  variableId?: string;
  variableName?: string;
  source?: MaterialTemperatureSourceKind | MaterialTemperatureConfig['defaultSource'];
  editable: boolean;
  /** True when a previous solve exists but is intentionally hidden because the graph is dirty. */
  stale: boolean;
  /** Semantic color role; default/derived temperatures are displayed as determined fixed values. */
  tone: 'pending' | 'fixed' | 'variable' | 'muted';
  processNodeIds: readonly string[];
};

export type MaterialTemperaturePresentation =
  | HiddenMaterialTemperaturePresentation
  | VisibleMaterialTemperaturePresentation;

function finiteValue(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * Finds only direct, effective thermal-process connections.
 *
 * A leftover material temperature config and ordinary edges carrying only a
 * `temperatureC` annotation are deliberately ignored. A producer that locks
 * its output temperature explicitly is an active read-only context. Heat
 * materials and other materials without usable thermal properties are excluded.
 */
export function materialTemperatureContext(
  nodes: readonly MaterialTemperatureGraphNode[],
  edges: readonly Edge[],
  materialNodeId: string,
): MaterialTemperatureContext {
  const materialNode = nodes.find((node) => node.id === materialNodeId);
  if (!materialNode || materialNode.data.kind !== 'material') {
    return { active: false, processNodeIds: [] };
  }
  const materialData = materialNode.data as MaterialNodeData;
  if (materialData.testMaterial || !canTemperatureChangeMaterial(materialData.materialId)) {
    return { active: false, processNodeIds: [] };
  }

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const processNodeIds = new Set<string>();
  for (const edge of edges) {
    const processNodeId = edge.source === materialNodeId
      ? edge.target
      : edge.target === materialNodeId ? edge.source : undefined;
    if (!processNodeId) continue;
    const processNode = nodeById.get(processNodeId);
    if (!processNode || processNode.data.kind !== 'process') continue;
    const processData = processNode.data as ProcessNodeData;
    const edgeData = edge.data as { temperatureC?: number; fixedProducerTemperature?: boolean } | undefined;
    if (edge.target === materialNodeId && edgeData?.fixedProducerTemperature === true
      && typeof edgeData.temperatureC === 'number' && Number.isFinite(edgeData.temperatureC)) {
      processNodeIds.add(processNodeId);
      continue;
    }

    if (isTemperatureChangeProcessId(processData.processId)) {
      if (normalizeTemperatureChangeNodeConfig(processData.temperatureChange).heatMode !== 'ignore') {
        processNodeIds.add(processNodeId);
      }
      continue;
    }

    const process = processById.get(processData.processId);
    if (process?.kind !== 'transition') continue;
    if (normalizeTransitionNodeConfig(process.id, processData.transition).heatMode !== 'ignore') {
      processNodeIds.add(processNodeId);
    }
  }

  return {
    active: processNodeIds.size > 0,
    processNodeIds: [...processNodeIds],
  };
}

function presentationForConfig(
  config: MaterialTemperatureConfig,
  solveDirty: boolean,
  processNodeIds: readonly string[],
): VisibleMaterialTemperaturePresentation {
  const storedValue = finiteValue(config.valueC);
  const stale = solveDirty
    && (config.mode === 'solve' || config.mode === 'variable')
    && storedValue != null;
  const valueC = stale ? undefined : storedValue;
  const status = valueC == null ? 'pending' as const : 'resolved' as const;

  if (config.mode === 'fixed') {
    return {
      visible: true,
      variant: 'fixed',
      status,
      ...(valueC == null ? {} : { valueC }),
      source: 'fixed',
      editable: true,
      stale: false,
      tone: 'fixed',
      processNodeIds,
    };
  }
  if (config.mode === 'variable') {
    return {
      visible: true,
      variant: 'variable',
      status,
      ...(valueC == null ? {} : { valueC }),
      ...(config.variableId ? { variableId: config.variableId } : {}),
      ...(config.variableName ? { variableName: config.variableName } : {}),
      source: 'variable',
      editable: true,
      stale,
      tone: 'variable',
      processNodeIds,
    };
  }
  if (config.mode === 'default') {
    return {
      visible: true,
      variant: 'derived',
      status,
      ...(valueC == null ? {} : { valueC }),
      ...(config.defaultSource ? { source: config.defaultSource } : {}),
      editable: false,
      stale: false,
      tone: 'fixed',
      processNodeIds,
    };
  }
  if (config.mode === 'ignore') {
    return {
      visible: true,
      variant: 'ignored',
      status: 'pending',
      editable: false,
      stale: false,
      tone: 'muted',
      processNodeIds,
    };
  }
  return {
    visible: true,
    variant: 'solve',
    status,
    ...(valueC == null ? {} : { valueC }),
    source: 'solved',
    editable: true,
    stale,
    tone: 'pending',
    processNodeIds,
  };
}

export function processInletPresentation(edge: Edge, producer: AppNodeData, target: AppNodeData, solveDirty: boolean) {
  if(producer.kind!=='process'||target.kind!=='material')return;
  const {config,locked,rule}=processInlet(edge,producer,target);
  const solved = typeof edge.data?.inletSolvedC==='number' ? edge.data.inletSolvedC : undefined;
  const valueC = config.mode==='fixed'?config.valueC:solveDirty?undefined:solved;
  const presentation = presentationForConfig({...config,valueC},solveDirty,[edge.source]);
  return {...presentation,config,minimumC:rule?.minimumC,editable:!locked,
    source:locked?'producer' as const:presentation.source};
}

/**
 * Produces translation-free UI state for both the material node and its detail
 * editor. Visibility is gated before any stored/legacy temperature value is
 * consulted, so disconnected stale values cannot leak back onto the canvas.
 */
export function materialTemperaturePresentation(
  nodes: readonly MaterialTemperatureGraphNode[],
  edges: readonly Edge[],
  materialNodeId: string,
  solveDirty: boolean,
): MaterialTemperaturePresentation {
  const materialNode = nodes.find((node) => node.id === materialNodeId);
  if (!materialNode || materialNode.data.kind !== 'material') {
    return { visible: false, reason: 'missing-material' };
  }
  const materialData = materialNode.data as MaterialNodeData;
  if (materialData.testMaterial || !canTemperatureChangeMaterial(materialData.materialId)) {
    return { visible: false, reason: 'unsupported-material' };
  }
  const context = materialTemperatureContext(nodes, edges, materialNodeId);
  const stream = streamOutlet(nodes, edges, materialNodeId, materialData);
  const config = materialData.temperature;
  // A saved user setting still belongs to the material if the geyser is disconnected later.
  if (streamsEnabled && config && context.active && !stream) {
    const valueC = standaloneGeyserTemperatures(nodes, edges).get(materialNodeId);
    if (valueC != null) return {
      visible: true, variant: 'derived', status: 'resolved', valueC,
      editable: false, source: 'producer', tone: 'fixed', stale: false, processNodeIds: context.processNodeIds,
    };
  }
  if (stream && config?.mode !== 'fixed' && config?.mode !== 'variable') {
    const valueC = solveDirty ? undefined : stream.kind === 'process' && stream.fixedC != null
      && stream.incoming[0]?.data?.fixedProducerTemperature ? stream.fixedC
      : config?.mode === 'solve' ? finiteValue(config.valueC) : undefined;
    return {
      visible: true, variant: 'derived', status: valueC == null ? 'pending' : 'resolved',
      valueC, minimumC: stream.kind === 'process' ? stream.minimumC : undefined,
      editable: stream.kind === 'process' && !!stream.editable, source: 'producer', tone: valueC == null ? 'pending' : 'fixed',
      processNodeIds: context.processNodeIds, stale: solveDirty,
    };
  }
  const authored = streamsEnabled && !!config?.editedAt && (config.mode === 'fixed' || config.mode === 'variable' || config.mode === 'solve');
  if (!context.active && !authored && !edges.some(e => e.source === materialNodeId && isStreamInlet(e))) {
    return { visible: false, reason: 'no-active-thermal-context' };
  }

  if (materialData.temperature) {
    return presentationForConfig(materialData.temperature, solveDirty, context.processNodeIds);
  }

  // Compatibility bridge for canvases whose temperatures still live on the
  // adjacent process/edge. New material-owned configs bypass this branch.
  const legacy = displayedMaterialTemperatureInfo(
    [...nodes],
    [...edges],
    materialNodeId,
    materialData.materialId,
  );
  const legacyValue = finiteValue(legacy?.valueC);
  if (legacyValue != null) {
    const variant = legacy?.source === 'fixed'
      ? 'fixed' as const
      : legacy?.source === 'solved'
        ? 'solve' as const
        : legacy?.source === 'variable'
          ? 'variable' as const
          : 'derived' as const;
    const dirtySolved = solveDirty && (variant === 'solve' || variant === 'variable');
    return {
      visible: true,
      variant,
      status: dirtySolved ? 'pending' : 'resolved',
      ...(!dirtySolved ? { valueC: legacyValue } : {}),
      ...(legacy?.source ? { source: legacy.source } : {}),
      editable: variant !== 'derived',
      stale: dirtySolved,
      tone: variant === 'fixed' || variant === 'derived'
        ? 'fixed'
        : variant === 'variable' ? 'variable' : 'pending',
      processNodeIds: context.processNodeIds,
    };
  }

  return {
    visible: true,
    variant: 'solve',
    status: 'pending',
    editable: true,
    stale: false,
    tone: 'pending',
    processNodeIds: context.processNodeIds,
  };
}
