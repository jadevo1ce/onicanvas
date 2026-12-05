import type { Edge } from '@xyflow/react';
import type { AppNode, SolverTrace } from '../../store';
import type {
  FoldNodeData,
  MaterialNodeData,
  TemperatureChangeNodeConfig,
} from '../../types';
import {
  materialTemperaturePresentation,
  type VisibleMaterialTemperaturePresentation,
} from '../../utils/materialTemperaturePresentation';

export type TemperatureChangeSummaryEndpoint = Pick<
  VisibleMaterialTemperaturePresentation,
  'status' | 'valueC' | 'variant' | 'variableName' | 'source'
> & {
  materialNodeId: string;
  materialId: string;
};

export type TemperatureChangeSummaryState = {
  input?: TemperatureChangeSummaryEndpoint;
  output?: TemperatureChangeSummaryEndpoint;
  /** Heat edge whose solved trace contains the actual total heat flow. */
  heatEdgeId?: string;
  /** Config projected from the material-owned temperatures visible in this solve. */
  effectiveConfig: TemperatureChangeNodeConfig;
};

export type TemperatureChangeSolvedTotals = {
  flowGs?: number;
  heatKDTUPerS?: number;
};

export type TemperatureChangeSummaryPhase =
  | 'ignored'
  | 'stale'
  | 'missing-both-temperatures'
  | 'missing-input-temperature'
  | 'missing-output-temperature'
  | 'direction-mismatch'
  | 'waiting-flow'
  | 'solved';

type GraphSlice = { nodes: AppNode[]; edges: Edge[] };

/**
 * Read solved totals from the final solver trace. A determined zero-throughput
 * process also has a determined zero heat total even when the solver omits a
 * redundant zero-valued Heat edge trace.
 */
export function temperatureChangeSolvedTotals(
  solveDirty: boolean,
  process: SolverTrace['processes'][string] | undefined,
  heat: SolverTrace['edges'][string] | undefined,
  temperaturesComplete: boolean,
  directionMismatch: boolean,
): TemperatureChangeSolvedTotals {
  if (
    solveDirty
    || !process?.determined
    || process.actualScale == null
    || !Number.isFinite(process.actualScale)
    || process.actualScale < -1e-9
  ) {
    return {};
  }

  const flowGs = process.actualScale <= 1e-9 ? 0 : process.actualScale;
  if (!temperaturesComplete || directionMismatch) return { flowGs };
  if (flowGs === 0) return { flowGs, heatKDTUPerS: 0 };
  if (heat?.determined && heat.value != null && Number.isFinite(heat.value)) {
    return { flowGs, heatKDTUPerS: Math.abs(heat.value) };
  }
  return { flowGs };
}

/**
 * Keep explanation wording driven by one explicit state order. In particular,
 * a dirty fixed-to-fixed configuration is stale rather than already solved.
 */
export function temperatureChangeSummaryPhase(input: {
  heatEnabled: boolean;
  solveDirty: boolean;
  hasInputTemperature: boolean;
  hasOutputTemperature: boolean;
  directionMismatch: boolean;
  heatRequired: boolean;
  heatValue?: number;
}): TemperatureChangeSummaryPhase {
  if (!input.heatEnabled) return 'ignored';
  if (input.solveDirty) return 'stale';
  if (!input.hasInputTemperature && !input.hasOutputTemperature) return 'missing-both-temperatures';
  if (!input.hasInputTemperature) return 'missing-input-temperature';
  if (!input.hasOutputTemperature) return 'missing-output-temperature';
  if (input.directionMismatch) return 'direction-mismatch';
  if (input.heatRequired && input.heatValue == null) return 'waiting-flow';
  return 'solved';
}

function graphContainingNode(
  nodes: AppNode[],
  edges: Edge[],
  nodeId: string,
): GraphSlice | undefined {
  if (nodes.some((node) => node.id === nodeId)) return { nodes, edges };
  for (const node of nodes) {
    if (node.data.kind !== 'group') continue;
    const subgraph = (node.data as FoldNodeData).subgraph;
    const found = graphContainingNode(subgraph.nodes as AppNode[], subgraph.edges, nodeId);
    if (found) return found;
  }
  return undefined;
}

function materialIdOf(nodes: AppNode[], nodeId: string): string | undefined {
  const node = nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material'
    ? (node.data as MaterialNodeData).materialId
    : undefined;
}

function endpointPresentation(
  graph: GraphSlice,
  materialNodeId: string | undefined,
  solveDirty: boolean,
): TemperatureChangeSummaryEndpoint | undefined {
  if (!materialNodeId) return undefined;
  const materialId = materialIdOf(graph.nodes, materialNodeId);
  if (!materialId) return undefined;
  const presentation = materialTemperaturePresentation(
    graph.nodes,
    graph.edges,
    materialNodeId,
    solveDirty,
  );
  if (!presentation.visible) return undefined;
  return {
    materialNodeId,
    materialId,
    status: presentation.status,
    variant: presentation.variant,
    ...(presentation.valueC == null ? {} : { valueC: presentation.valueC }),
    ...(presentation.variableName ? { variableName: presentation.variableName } : {}),
    ...(presentation.source ? { source: presentation.source } : {}),
  };
}

/**
 * Temperature configuration now belongs to material nodes. Driver details use
 * this projection so a solved/fixed/variable endpoint is described from the
 * same state shown on the canvas, while stale solve results remain pending.
 */
export function temperatureChangeSummaryState(
  nodes: AppNode[],
  edges: Edge[],
  processNodeId: string,
  config: TemperatureChangeNodeConfig,
  solveDirty: boolean,
): TemperatureChangeSummaryState {
  if (config.heatMode === 'ignore') {
    return {
      effectiveConfig: { ...config, fromC: undefined, toC: undefined },
    };
  }

  const graph = graphContainingNode(nodes, edges, processNodeId);
  if (!graph) {
    return {
      effectiveConfig: { ...config, fromC: undefined, toC: undefined },
    };
  }

  const inputEdge = graph.edges.find((edge) => (
    edge.target === processNodeId
    && materialIdOf(graph.nodes, edge.source) === config.materialId
  ));
  const outputEdges = graph.edges.filter((edge) => (
    edge.source === processNodeId
    && materialIdOf(graph.nodes, edge.target) !== 'Heat'
  ));
  const preferredOutputEdge = outputEdges.find((edge) => (
    materialIdOf(graph.nodes, edge.target) === config.materialId
  )) ?? outputEdges[0];
  const heatEdge = graph.edges.find((edge) => (
    (edge.source === processNodeId && materialIdOf(graph.nodes, edge.target) === 'Heat')
    || (edge.target === processNodeId && materialIdOf(graph.nodes, edge.source) === 'Heat')
  ));

  const input = endpointPresentation(graph, inputEdge?.source, solveDirty);
  const output = endpointPresentation(graph, preferredOutputEdge?.target, solveDirty);
  const fromC = input?.status === 'resolved' ? input.valueC : undefined;
  const toC = output?.status === 'resolved' ? output.valueC : undefined;

  return {
    ...(input ? { input } : {}),
    ...(output ? { output } : {}),
    ...(heatEdge ? { heatEdgeId: heatEdge.id } : {}),
    effectiveConfig: {
      ...config,
      fromC,
      toC,
    },
  };
}
