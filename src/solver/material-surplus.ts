import type { Boundary, Graph, SolveResult } from './linsolve';
const demand = (boundary: Boundary) => Math.max(0, boundary.minExport ?? -(boundary.fixedValue ?? 0));

/** Public accounting uses actual net external flow, never input allowance + flow. */
export function withMaterialSurplusBalances(graph: Graph, result: SolveResult): SolveResult {
  const selected = graph.boundaries.filter((boundary) => boundary.surplusPolicy);
  for (const material of graph.mustProcessMaterials ?? []) if (!selected.some(boundary => boundary.material === material)) {
    selected.push({ material, surplusPolicy: 'all' });
  }
  if (!selected.length) return result;
  const external = new Map(result.externals.map((value) => [value.material, value]));
  const closed = new Set(graph.strictClosedMaterials ?? []);
  // The existing IIS deletes user pins, not stock equations. Include these
  // associated hard stock conditions as conservative context, never as a claim
  // that each one independently caused the conflict or belongs to a minimum IIS.
  const conflictingStock = result.status === 'conflict'
    ? selected.filter((boundary) => boundary.surplusPolicy === 'all') : [];
  return {
    ...result,
    ...(conflictingStock.length ? {
      conflict: {
        driverIds: result.conflict?.driverIds ?? [], ...result.conflict,
        materialIds: [...new Set([...(result.conflict?.materialIds ?? []),
          ...conflictingStock.map((boundary) => boundary.material)])],
      },
      materialSurplusIssues: [
        ...(result.materialSurplusIssues ?? []),
        ...conflictingStock.map((boundary) => ({ material: boundary.material, reason: 'must-use-conflict' as const })),
      ],
    } : {}),
    materialSurplusBalances: selected.map((boundary) => {
      const flow = external.get(boundary.material);
      const requestedExport = demand(boundary);
      const actualImport = Math.max(0, flow?.value ?? 0);
      const totalOutput = Math.max(0, -(flow?.value ?? 0));
      return {
        material: boundary.material, policy: boundary.surplusPolicy!, requestedExport,
        actualExport: Math.min(requestedExport, totalOutput), actualImport,
        surplus: Math.max(0, totalOutput - requestedExport),
        determined: result.status !== 'conflict' && (flow?.determined === true || closed.has(boundary.material))
          && result.verification?.complete !== false && result.integerSearch?.complete !== false,
      };
    }),
  };
}
