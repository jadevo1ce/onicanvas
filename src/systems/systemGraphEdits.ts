import type { Node } from '@xyflow/react';
import { compileSystemGraph, type SystemInstanceData, type SystemPortBinding, type SystemSourceGraph } from './systemGraph';

/** Remove a former reference only after its last actual use in that system was
 * cut. The material owner and intentionally unconnected interface declarations
 * remain intact, including references used by a deeper nested system. */
export function pruneDetachedSystemPorts(before: SystemSourceGraph, after: SystemSourceGraph): SystemSourceGraph {
  const previous = new Map<string, Set<string>>();
  const collect = (graph: SystemSourceGraph, remember: boolean): { graph: SystemSourceGraph; used: Set<string> } => {
    const used = new Set(graph.edges.flatMap(edge => [edge.source, edge.target]));
    const nodes = graph.nodes.map(node => {
      if (node.data.kind !== 'system') return node;
      const child = collect(node.data.implementation, remember);
      for (const id of child.used) used.add(id);
      if (remember) { previous.set(node.id, child.used); return node; }
      const old = previous.get(node.id);
      const ports = node.data.implementation.ports.filter(port => !old?.has(port.materialNodeId) || child.used.has(port.materialNodeId));
      return { ...node, data: { ...node.data, implementation: { ...child.graph, ports } } };
    });
    return { graph: { ...graph, nodes }, used };
  };
  collect(before, true);
  return collect(after, false).graph;
}

/** Expose existing one-sided material ledgers without inventing external conditions.
 * Ownership moves outwards; every enclosing system keeps a reference and its local position. */
export function promoteSystemOpenMaterials(graph: SystemSourceGraph): SystemSourceGraph {
  const flat = compileSystemGraph(graph);
  const produced = new Set(flat.edges.map((edge) => edge.target));
  const consumed = new Set(flat.edges.map((edge) => edge.source));
  const open = (node: SystemSourceGraph['nodes'][number]) => node.data.kind === 'material'
    && produced.has(node.id) !== consumed.has(node.id);
  const visit = (scope: SystemSourceGraph, root: boolean): {
    graph: SystemSourceGraph; lifted: SystemSourceGraph['nodes'];
  } => {
    const promoted: SystemSourceGraph['nodes'] = [];
    const nodes = scope.nodes.map((node) => {
      if (node.data.kind !== 'system') return node;
      const child = visit(node.data.implementation, false);
      const ports = [...node.data.implementation.ports];
      for (const [index, material] of child.lifted.entries()) {
        ports.push({ id: `port:${node.id}:${material.id}`, materialNodeId: material.id, position: { ...material.position } });
        promoted.push({ ...material, position: {
          x: node.position.x + (consumed.has(material.id) ? -260 : 320),
          y: node.position.y + index * 92,
        } });
      }
      return { ...node, data: { ...node.data, implementation: { ...child.graph, ports } } };
    });
    const all = [...nodes, ...promoted];
    return {
      graph: { ...scope, nodes: root ? all : all.filter((node) => !open(node)) },
      lifted: root ? [] : all.filter(open),
    };
  };
  return visit(graph, true).graph;
}

/** Remap bindings before merging entity ownership. Per-system positions and stable port ids survive. */
export function remapSystemMaterialPorts(graph: SystemSourceGraph, keepId: string, dropId: string): SystemSourceGraph {
  return { ...graph, nodes: graph.nodes.map((node) => {
    if (node.data.kind !== 'system') return node;
    const implementation = node.data.implementation;
    const keep = implementation.ports.find((port) => port.materialNodeId === keepId);
    const drop = implementation.ports.find((port) => port.materialNodeId === dropId);
    const ports = implementation.ports.flatMap((port) => {
      if (port.materialNodeId !== keepId && port.materialNodeId !== dropId) return [port];
      if (keep && port === drop) return [];
      const direction = keep?.direction && drop?.direction && keep.direction !== drop.direction
        ? undefined : keep?.direction ?? drop?.direction;
      return [{ ...port, materialNodeId: keepId, direction }];
    });
    return { ...node, data: { ...node.data, implementation: {
      ...remapSystemMaterialPorts(implementation, keepId, dropId), ports,
    } } };
  }) };
}

export function systemMaterialOwnerDepth(graph: SystemSourceGraph, materialId: string, depth = 0): number {
  for (const node of graph.nodes) {
    if (node.id === materialId && node.data.kind === 'material') return depth;
    if (node.data.kind === 'system') {
      const found = systemMaterialOwnerDepth(node.data.implementation, materialId, depth + 1);
      if (found >= 0) return found;
    }
  }
  return -1;
}

type SystemShell = Node<Omit<SystemInstanceData, 'implementation'>>;

/** Move ownership, never copy connectivity from the projected boundary renderings. */
export function foldSystemGraph(
  graph: SystemSourceGraph,
  members: ReadonlySet<string>,
  shell: SystemShell,
  ports: readonly SystemPortBinding[],
): SystemSourceGraph {
  compileSystemGraph(graph);
  const owned = new Map(graph.nodes.map((node) => [node.id, node]));
  if (!members.size || [...members].some((id) => !owned.has(id)) || owned.has(shell.id)) {
    throw new Error('Invalid system ownership transfer');
  }
  const bindings = new Set(ports.map((port) => port.materialNodeId));
  if (bindings.size !== ports.length || new Set(ports.map((port) => port.id)).size !== ports.length
    || ports.some((port) => members.has(port.materialNodeId)
      || owned.get(port.materialNodeId)?.data.kind !== 'material')) {
    throw new Error('System boundaries must remain owned by the parent');
  }
  const inside: SystemSourceGraph['edges'] = [];
  const outside: SystemSourceGraph['edges'] = [];
  for (const edge of graph.edges) {
    if (members.has(edge.source) || members.has(edge.target)) {
      if (![edge.source, edge.target].every((id) => members.has(id) || bindings.has(id))) {
        throw new Error(`Missing system boundary for edge: ${edge.id}`);
      }
      inside.push(edge);
    } else outside.push(edge);
  }
  const result: SystemSourceGraph = {
    nodes: [...graph.nodes.filter((node) => !members.has(node.id)), {
      ...shell,
      data: { ...shell.data, implementation: {
        nodes: graph.nodes.filter((node) => members.has(node.id)), edges: inside, ports: [...ports],
      } },
    }],
    edges: outside,
  };
  compileSystemGraph(result);
  return result;
}

/** Release the sole owners into the parent; port bindings are references, not nodes. */
export function unfoldSystemGraph(graph: SystemSourceGraph, systemId: string): SystemSourceGraph {
  compileSystemGraph(graph);
  const system = graph.nodes.find((node) => node.id === systemId);
  if (system?.data.kind !== 'system') return graph;
  const result: SystemSourceGraph = {
    nodes: [...graph.nodes.filter((node) => node.id !== systemId), ...system.data.implementation.nodes],
    edges: [...graph.edges, ...system.data.implementation.edges],
  };
  compileSystemGraph(result);
  return result;
}
