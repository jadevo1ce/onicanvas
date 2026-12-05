type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue => !!value && typeof value === 'object' && !Array.isArray(value);

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (record(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'undefined';
}

/**
 * Recover the historical fold/unfold bug at file/cache entrances only. Identical
 * material-to-material records with the same ID describe one connection. Parent
 * records win over boundary copies; different IDs or different definitions are
 * never merged. Full graph validation must still run on the result.
 */
export function repairSystemEdgeCopies(nodes: unknown[], edges: unknown[]): { nodes: unknown[]; edges: unknown[] } {
  const seen = new Map<string, { definition: RecordValue; signature?: string; materialEndpoints: boolean }>();
  const visit = (
    items: unknown[], links: unknown[], parentMaterials: ReadonlySet<string>,
    bindings: readonly unknown[] = [], depth = 0,
  ): { nodes: unknown[]; edges: unknown[] } => {
    const materials = new Set(items.filter((node) => record(node) && record(node.data)
      && node.data.kind === 'material').map((node) => (node as RecordValue).id as string));
    for (const id of bindings) if (typeof id === 'string' && parentMaterials.has(id)) materials.add(id);
    const nextEdges = links.filter((edge) => {
      if (!record(edge) || typeof edge.id !== 'string') return true;
      const { selected: _selected, hidden: _hidden, ...definition } = edge;
      const materialEndpoints = typeof edge.source === 'string' && typeof edge.target === 'string'
        && materials.has(edge.source) && materials.has(edge.target) && !(record(edge.data) && edge.data.fold === true);
      const first = seen.get(edge.id);
      if (first && materialEndpoints && first.materialEndpoints) {
        first.signature ??= stableJson(first.definition);
        if (first.signature === stableJson(definition)) return false;
      }
      // A conflicting definition remains present so validation rejects it.
      if (!first) seen.set(edge.id, { definition, materialEndpoints });
      return true;
    });
    const nextNodes = items.map((node) => {
      if (depth >= 24 || !record(node) || !record(node.data)) return node;
      const field = node.data.kind === 'system' ? 'implementation' : node.data.kind === 'group' ? 'subgraph' : undefined;
      if (!field) return node;
      const child = node.data[field];
      if (!record(child) || !Array.isArray(child.nodes) || !Array.isArray(child.edges)) return node;
      const ports = Array.isArray(child.ports) ? child.ports : [];
      const childBindings = field === 'implementation'
        ? ports.map((port) => record(port) ? port.materialNodeId : undefined)
        : Array.isArray(child.boundaryNodeIds) ? child.boundaryNodeIds : [];
      const repaired = visit(child.nodes, child.edges, materials, childBindings, depth + 1);
      if (repaired.nodes === child.nodes && repaired.edges === child.edges) return node;
      return { ...node, data: { ...node.data, [field]: { ...child, ...repaired } } };
    });
    return {
      nodes: nextNodes.every((node, index) => node === items[index]) ? items : nextNodes,
      edges: nextEdges.length === links.length ? links : nextEdges,
    };
  };
  return visit(nodes, edges, new Set());
}
