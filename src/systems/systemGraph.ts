import type { Edge, Node, XYPosition } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData, ThermalPluginNodeData } from '../types';
import { isRetiredBiologicalHeatEdge } from '../data/retiredBiologicalHeat';
import { visibleMaterialInterfaceDirections } from '../materialInterfaces';

/** A port binds to one material owned by the containing graph. It owns no material data. */
export type SystemPortBinding = {
  id: string;
  materialNodeId: string;
  direction?: 'input' | 'output';
  position: XYPosition;
};

export type SystemInstanceData = Omit<FoldNodeData, 'kind' | 'subgraph'> & {
  kind: 'system';
  implementation: SystemSourceGraph & { ports: SystemPortBinding[] };
};

export type SystemSourceNode = Node<MaterialNodeData | ProcessNodeData | ThermalPluginNodeData | SystemInstanceData>;
export type SystemSourceGraph = { nodes: SystemSourceNode[]; edges: Edge[] };
export type SystemGraphView = { nodes: Node<AppNodeData>[]; edges: Edge[] };

const isFoldEdge = (edge: Edge) => edge.data?.fold === true;
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function sourceNodeFields<T extends Node>(node: T): T {
  const {
    selected: _selected, dragging: _dragging, hidden: _hidden,
    measured: _measured, width: _width, height: _height,
    initialWidth: _initialWidth, initialHeight: _initialHeight,
    resizing: _resizing, autoPlacement: _autoPlacement, ...source
  } = node as T & { autoPlacement?: unknown };
  return source as T;
}

function sourceEdge(edge: Edge): Edge {
  const { selected: _selected, hidden: _hidden, ...source } = edge;
  return source;
}

function solutionEdgeIndex(edges: readonly Edge[]): Map<string, Edge> {
  const indexed = new Map<string, Edge>();
  for (const edge of edges) {
    if (indexed.has(edge.id)) throw new Error(`Duplicate solved system edge: ${edge.id}`);
    indexed.set(edge.id, edge);
  }
  return indexed;
}

/**
 * Adapter for existing graph editing commands. Only owned nodes become source entities;
 * boundary renderings contribute port direction/layout, never external conditions or temperature.
 */
export function systemSourceFromView(nodes: readonly Node<AppNodeData>[], edges: readonly Edge[]): SystemSourceGraph {
  const visit = (items: readonly Node<AppNodeData>[], links: readonly Edge[], aliases: ReadonlySet<string>): SystemSourceGraph => ({
    nodes: items.filter((node) => !aliases.has(node.id)).map((node): SystemSourceNode => {
      const source = sourceNodeFields(node);
      if (node.data.kind === 'material') {
        const { foldPortDirection: _direction, ...data } = node.data;
        return { ...source, data };
      }
      if (node.data.kind !== 'group') return { ...source, data: node.data };
      const { kind: _kind, subgraph, ...data } = node.data;
      const boundaryIds = new Set(subgraph.boundaryNodeIds);
      const bindings = new Map(subgraph.ports?.map((port) => [port.materialNodeId, port]));
      const children = new Map(subgraph.nodes.map((child) => [child.id, child]));
      const implementation = visit(subgraph.nodes, subgraph.edges, boundaryIds);
      return {
        ...source,
        type: 'system',
        data: {
          ...data,
          kind: 'system',
          implementation: {
            ...implementation,
            ports: subgraph.boundaryNodeIds.map((materialNodeId) => {
              const child = children.get(materialNodeId);
              const binding = bindings.get(materialNodeId);
              const direction = child?.data.kind === 'material' ? child.data.foldPortDirection : binding?.direction;
              return {
                id: binding?.id ?? `port:${node.id}:${materialNodeId}`,
                materialNodeId,
                ...(direction ? { direction } : {}),
                position: { ...(child?.position ?? binding?.position ?? node.position) },
              };
            }),
          },
        },
      };
    }),
    edges: links.filter((edge) => !isFoldEdge(edge)).map(sourceEdge),
  });
  return visit(nodes, edges, new Set());
}

/** Compile owned entities once. UI aliases, system cards and visual connections are absent. */
export function compileSystemGraph(graph: SystemSourceGraph): SystemGraphView {
  const nodes: Node<AppNodeData>[] = [];
  const edges: Edge[] = [];
  const ids = new Set<string>();
  const edgeIds = new Set<string>();
  const visit = (scope: SystemSourceGraph) => {
    for (const node of scope.nodes) {
      if (ids.has(node.id)) throw new Error(`Duplicate system entity: ${node.id}`);
      ids.add(node.id);
      if (node.data.kind === 'system') visit(node.data.implementation);
      else nodes.push({ ...node, data: node.data, selected: false, hidden: false });
    }
    for (const edge of scope.edges) {
      if (edgeIds.has(edge.id)) throw new Error(`Duplicate system edge: ${edge.id}`);
      if (isFoldEdge(edge)) throw new Error(`Visual edge cannot own system connectivity: ${edge.id}`);
      edgeIds.add(edge.id);
      edges.push({ ...edge, selected: false, hidden: false });
    }
  };
  visit(graph);
  return { nodes, edges };
}

/** Rebuild views from their owner. The previous view supplies UI state, never material data. */
export function projectSystemGraph(
  graph: SystemSourceGraph,
  previous?: SystemGraphView,
  balance: ReadonlyMap<string, number> = new Map(),
): SystemGraphView {
  const allEdges = compileSystemGraph(graph).edges.filter((edge) => !isRetiredBiologicalHeatEdge(edge));
  const visit = (
    scope: SystemSourceGraph,
    previousScope?: SystemGraphView,
    ports: readonly SystemPortBinding[] = [],
    parentMaterials: ReadonlyMap<string, Node<AppNodeData>> = new Map(),
  ): SystemGraphView => {
    const previousNodes = new Map(previousScope?.nodes.map((node) => [node.id, node]));
    const previousEdges = new Map(previousScope?.edges.map((edge) => [edge.id, edge]));
    const ui = (node: Node<AppNodeData>, localPosition = node.position): Node<AppNodeData> => {
      const old = previousNodes.get(node.id);
      return {
        ...node,
        position: localPosition,
        selected: old?.selected ?? false,
        ...(old?.dragging !== undefined ? { dragging: old.dragging } : {}),
        ...(old?.measured ? { measured: old.measured } : {}),
        ...(old?.width !== undefined ? { width: old.width } : {}),
        ...(old?.height !== undefined ? { height: old.height } : {}),
        ...(old && 'autoPlacement' in old ? { autoPlacement: old.autoPlacement } : {}),
      };
    };
    const materials = new Map(parentMaterials);
    for (const node of scope.nodes) {
      if (node.data.kind === 'material') materials.set(node.id, { ...node, data: node.data });
    }
    const nodes = scope.nodes.map((node): Node<AppNodeData> => {
      if (node.data.kind !== 'system') return ui({ ...node, data: node.data });
      const { implementation, kind: _kind, ...data } = node.data;
      const old = previousNodes.get(node.id);
      const oldGraph = old?.data.kind === 'group' ? old.data.subgraph : undefined;
      const child = visit(implementation, oldGraph, implementation.ports, materials);
      return ui({
        ...node,
        type: 'foldnode',
        data: {
          ...data, kind: 'group',
          subgraph: {
            ...child,
            boundaryNodeIds: implementation.ports.map((port) => port.materialNodeId),
            ports: implementation.ports,
          },
        },
      });
    });
    for (const port of ports) {
      const material = parentMaterials.get(port.materialNodeId);
      if (!material || material.data.kind !== 'material') throw new Error(`Missing system port material: ${port.materialNodeId}`);
      nodes.push(ui({
        ...material,
        data: { ...material.data, ...(port.direction ? { foldPortDirection: port.direction } : {}) },
      }, port.position));
    }
    const edges = scope.edges.map((edge) => ({ ...edge, selected: previousEdges.get(edge.id)?.selected ?? false }));
    const visible = new Set<string>();
    const managed = new Set<string>();
    for (const node of scope.nodes) {
      if (node.data.kind !== 'system') continue;
      const implementation = node.data.implementation;
      const internalEdges = compileSystemGraph(implementation).edges.filter((edge) => !isRetiredBiologicalHeatEdge(edge));
      const internalIds = new Set(internalEdges.map((edge) => edge.id));
      for (const port of implementation.ports) {
        const material = materials.get(port.materialNodeId);
        if (!material || material.data.kind !== 'material') throw new Error(`Missing system port material: ${port.materialNodeId}`);
        const id = port.materialNodeId;
        managed.add(id);
        const produced = internalEdges.some((edge) => edge.target === id);
        const consumed = internalEdges.some((edge) => edge.source === id);
        const outside = allEdges.some((edge) => !internalIds.has(edge.id) && (edge.source === id || edge.target === id));
        const externalPort = material.data.externalPort;
        const value = externalPort?.mode === 'pin' ? externalPort.value : balance.get(id) ?? 0;
        const directions = port.direction
          ? { input: port.direction === 'input', output: port.direction === 'output' }
          : visibleMaterialInterfaceDirections(externalPort, value, produced, consumed, outside);
        for (const direction of ['input', 'output'] as const) {
          if (!directions[direction]) continue;
          visible.add(id);
          const input = direction === 'input';
          edges.push({
            id: `fold:${node.id}:${id}:${input ? 'in' : 'out'}`,
            source: input ? id : node.id, target: input ? node.id : id,
            type: 'rate', data: { fold: true }, selected: false,
          });
        }
      }
    }
    const realIncident = new Set(scope.edges.flatMap((edge) => [edge.source, edge.target]));
    return {
      nodes: nodes.map((node) => managed.has(node.id)
        ? { ...node, hidden: !visible.has(node.id) && !realIncident.has(node.id) }
        : { ...node, hidden: false }),
      edges,
    };
  };
  return visit(graph, previous);
}

/** Numeric solver results update the sole owner; UI state is projected separately. */
export function applySystemGraphSolution(graph: SystemSourceGraph, solved: SystemGraphView): SystemSourceGraph {
  const nodes = new Map(solved.nodes.map((node) => [node.id, node]));
  const edges = solutionEdgeIndex(solved.edges);
  const visit = (scope: SystemSourceGraph): SystemSourceGraph => ({
    nodes: scope.nodes.map((node) => node.data.kind === 'system'
      ? { ...node, data: { ...node.data, implementation: { ...node.data.implementation, ...visit(node.data.implementation) } } }
      : { ...node, data: (nodes.get(node.id)?.data as MaterialNodeData | ProcessNodeData | ThermalPluginNodeData | undefined) ?? node.data }),
    edges: scope.edges.map((edge) => sourceEdge(edges.get(edge.id) ?? edge)),
  });
  return visit(graph);
}

/**
 * Restore a flat solve that may replace thermal ports, not just their values.
 * Real edges stay with their process; a material has one owner and descendant
 * systems refer to it through ports. This is needed after global transport
 * projection, where thermal reconciliation no longer has the original scopes.
 */
export function applySystemGraphTopologySolution(graph: SystemSourceGraph, solved: SystemGraphView): SystemSourceGraph {
  const before = compileSystemGraph(graph);
  const solvedNodes = new Map(solved.nodes.map((node) => [node.id, node]));
  const solvedEdges = solutionEdgeIndex(solved.edges);
  const topologyUnchanged = before.nodes.length === solved.nodes.length
    && before.edges.length === solved.edges.length
    && before.nodes.every((node) => solvedNodes.has(node.id))
    && before.edges.every((edge) => {
      const result = solvedEdges.get(edge.id);
      return result?.source === edge.source && result.target === edge.target;
    });
  if (topologyUnchanged) return applySystemGraphSolution(graph, solved);

  type Scope = { graph: SystemSourceGraph; parent?: Scope; systemId?: string; depth: number; ports: Map<string, SystemPortBinding> };
  const nodeOwners = new Map<string, Scope>();
  const edgeOwners = new Map<string, Scope>();
  const systemScopes = new Map<string, Scope>();
  const collect = (source: SystemSourceGraph, parent?: Scope, systemId?: string): Scope => {
    const scope: Scope = { graph: source, parent, systemId, depth: (parent?.depth ?? -1) + 1, ports: new Map() };
    for (const node of source.nodes) {
      nodeOwners.set(node.id, scope);
      if (node.data.kind === 'system') {
        const child = collect(node.data.implementation, scope, node.id);
        child.ports = new Map(node.data.implementation.ports.map((port) => [port.materialNodeId, port]));
        systemScopes.set(node.id, child);
      }
    }
    for (const edge of source.edges) edgeOwners.set(edge.id, scope);
    return scope;
  };
  const root = collect(graph);
  const commonScope = (left: Scope, right: Scope): Scope => {
    while (left.depth > right.depth) left = left.parent!;
    while (right.depth > left.depth) right = right.parent!;
    while (left !== right) { left = left.parent!; right = right.parent!; }
    return left;
  };
  const realEdges = solved.edges.filter((edge) => !isFoldEdge(edge));
  const incidentScopes = new Map<string, Scope[]>();
  const produced = new Set<string>(), consumed = new Set<string>();
  for (const edge of realEdges) {
    const processId = [edge.source, edge.target].find((id) => solvedNodes.get(id)?.data.kind === 'process');
    const scope = (processId ? nodeOwners.get(processId) : undefined)
      ?? edgeOwners.get(edge.id) ?? root;
    edgeOwners.set(edge.id, scope);
    for (const id of [edge.source, edge.target]) {
      const scopes = incidentScopes.get(id) ?? [];
      scopes.push(scope);
      incidentScopes.set(id, scopes);
    }
    produced.add(edge.target);
    consumed.add(edge.source);
  }
  for (const node of solved.nodes) {
    const scopes = incidentScopes.get(node.id) ?? [];
    let owner = nodeOwners.get(node.id);
    if (!owner) {
      // Match scoped port reconciliation: new open ends are public at each
      // enclosing level; genuinely internal intermediates remain inside.
      const publicMaterial = node.data.kind === 'material'
        && (node.data.externalPort != null || produced.has(node.id) !== consumed.has(node.id));
      owner = publicMaterial || scopes.length === 0 ? root : scopes.reduce(commonScope);
    }
    if (node.data.kind === 'material') {
      for (const scope of scopes) owner = commonScope(owner, scope);
    }
    nodeOwners.set(node.id, owner);
  }
  const expose = (materialId: string, scope: Scope) => {
    const material = solvedNodes.get(materialId);
    const owner = nodeOwners.get(materialId);
    if (material?.data.kind !== 'material' || !owner) return;
    for (let current = scope; current !== owner && current.parent; current = current.parent) {
      if (!current.ports.has(materialId)) current.ports.set(materialId, {
        id: `port:${current.systemId}:${materialId}`,
        materialNodeId: materialId,
        position: { ...material.position },
      });
    }
  };
  for (const scope of systemScopes.values()) {
    for (const [materialId] of scope.ports) {
      const owner = nodeOwners.get(materialId);
      if (solvedNodes.get(materialId)?.data.kind !== 'material' || !owner
        || owner === scope || commonScope(owner, scope) !== owner) {
        scope.ports.delete(materialId);
      } else expose(materialId, scope);
    }
  }
  for (const edge of realEdges) {
    const scope = edgeOwners.get(edge.id)!;
    expose(edge.source, scope);
    expose(edge.target, scope);
  }
  const assignedNodes = new Map<Scope, SystemSourceNode[]>();
  for (const node of solved.nodes) {
    if (node.data.kind !== 'material' && node.data.kind !== 'process' && node.data.kind !== 'plugin') continue;
    const scope = nodeOwners.get(node.id)!;
    let data = node.data;
    if (data.kind === 'material') {
      const { foldPortDirection: _viewDirection, ...materialData } = data;
      data = materialData;
    }
    const items = assignedNodes.get(scope) ?? [];
    items.push({ ...sourceNodeFields(node), data } as SystemSourceNode);
    assignedNodes.set(scope, items);
  }
  const assignedEdges = new Map<Scope, Edge[]>();
  for (const edge of realEdges) {
    const scope = edgeOwners.get(edge.id)!;
    const items = assignedEdges.get(scope) ?? [];
    items.push(sourceEdge(edge));
    assignedEdges.set(scope, items);
  }
  const rebuild = (scope: Scope): SystemSourceGraph => {
    const remaining = new Map((assignedNodes.get(scope) ?? []).map((node) => [node.id, node]));
    const nodes: SystemSourceNode[] = [];
    for (const node of scope.graph.nodes) {
      if (node.data.kind === 'system') {
        const child = systemScopes.get(node.id)!;
        nodes.push({ ...node, data: { ...node.data, implementation: { ...rebuild(child), ports: [...child.ports.values()] } } });
      } else if (remaining.has(node.id)) {
        nodes.push(remaining.get(node.id)!);
        remaining.delete(node.id);
      }
    }
    return { nodes: [...nodes, ...remaining.values()], edges: assignedEdges.get(scope) ?? [] };
  };
  return rebuild(root);
}

/** Detached wire snapshot. Graph views and their selection are never serialized. */
export function snapshotSystemGraph(graph: SystemSourceGraph): SystemSourceGraph {
  return clone(graph);
}
