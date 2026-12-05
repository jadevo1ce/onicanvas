import type { AppDiagnostic } from '../../diagnostics/types';
import type { Graph, SolverConstraintRef } from '../linsolve';

/** A closed, positive-only material row forces its producing recipes to zero.
 * Propagate only unavailable inputs, retaining a reason for every disabled recipe.
 * Optional idle branches and alternative recipes must not become graph errors.
 * This is a bounded graph proof, never an additional LP/MIP solve. */
export function analyzeProcessingBlockers(graph: Graph, options: {
  canvasMaterialIds: ReadonlySet<string>;
  canvasProcessIds: ReadonlySet<string>;
  excludedMaterials?: ReadonlySet<string>;
}): AppDiagnostic[] {
  const closed = new Set(graph.strictClosedMaterials ?? []);
  const candidates = (graph.mustProcessMaterials ?? []).filter(id => closed.has(id)
    && options.canvasMaterialIds.has(id) && !options.excludedMaterials?.has(id));
  if (!candidates.length) return [];
  const recipes = graph.drivers.flatMap(driver => driver.recipes.map(recipe => ({ driver, recipe })));
  if (recipes.length > 512) return [];
  const producers = new Map<string, number[]>(), consumers = new Map<string, number[]>();
  const uncertain = new Set<string>();
  let entries = 0;
  for (let index = 0; index < recipes.length; index++) {
    for (const [material, rate] of Object.entries(recipes[index].recipe.rates)) {
      if (++entries > 8192 || !Number.isFinite(rate)) return [];
      if (rate === 0 || options.excludedMaterials?.has(material)) continue;
      const gross = recipes[index].recipe.materialFlows?.[material];
      if (Math.abs(rate) <= 1e-10 * Math.max(1, (gross?.input ?? 0) + (gross?.output ?? 0))) uncertain.add(material);
      const map = rate > 0 ? producers : consumers;
      if (!map.has(material)) map.set(material, []);
      map.get(material)!.push(index);
    }
  }
  // Net-zero self returns can carry a floating-point remainder. They do not
  // prove a forced shutdown; leave those rows to the ordinary solver.
  for (const material of uncertain) { producers.delete(material); consumers.delete(material); }
  const disabled = new Map<number, Set<string>>();
  for (let index = 0; index < recipes.length; index++) {
    const { driver } = recipes[index];
    if (driver.fixedCount === 0 || driver.capCount === 0) disabled.set(index, new Set());
  }
  const roots = new Map<string, number[]>();
  for (const material of candidates) {
    if (uncertain.has(material)) continue;
    const positive = producers.get(material) ?? [];
    if (!positive.length || consumers.get(material)?.length
      || positive.every(index => disabled.has(index))) continue;
    roots.set(material, positive);
    for (const index of positive) {
      if (!disabled.has(index)) disabled.set(index, new Set());
      disabled.get(index)!.add(material);
    }
  }
  if (!roots.size) return [];
  // First boundary per material is the kernel's normalization contract.
  const boundaries = new Map<string, Graph['boundaries'][number]>();
  for (const boundary of graph.boundaries) if (!boundaries.has(boundary.material)) boundaries.set(boundary.material, boundary);
  const canImport = (material: string) => {
    if (closed.has(material)) return false;
    const boundary = boundaries.get(material);
    if (!boundary) return false;
    // A planning breakpoint may still authorize a later conditional input.
    if (boundary.balanceBreakpoint) return true;
    const limit = boundary.maxImport ?? (boundary.minExport != null ? -boundary.minExport : boundary.fixedValue);
    return !boundary.exportOnly && (limit == null || limit > 0);
  };
  const available = new Map([...producers].map(([material, indices]) => [material,
    indices.filter(index => !disabled.has(index)).length]));
  const pending = [...new Set([...producers.keys(), ...consumers.keys()])]
    .filter(material => !canImport(material) && (available.get(material) ?? 0) === 0);
  const unavailableReasons = (material: string) => new Set((producers.get(material) ?? [])
    .flatMap(index => [...(disabled.get(index) ?? [])]));
  for (let cursor = 0; cursor < pending.length; cursor++) {
    const material = pending[cursor];
    const reasons = unavailableReasons(material);
    for (const index of consumers.get(material) ?? []) {
      if (disabled.has(index)) continue;
      disabled.set(index, new Set(reasons));
      for (const [output, rate] of Object.entries(recipes[index].recipe.rates)) {
        if (rate <= 0 || uncertain.has(output) || options.excludedMaterials?.has(output)) continue;
        const count = (available.get(output) ?? 0) - 1;
        available.set(output, count);
        if (count === 0 && !canImport(output)) pending.push(output);
      }
    }
  }
  const implicated = new Set<string>();
  const constraints: SolverConstraintRef[] = [];
  for (const driver of graph.drivers) {
    if (!(driver.fixedCount != null && driver.fixedCount > 0) || driver.fixedCountOrigin === 'solver'
      || !options.canvasProcessIds.has(driver.id)) continue;
    const indices = recipes.flatMap((entry, index) => entry.driver === driver ? [index] : []);
    if (!indices.length || indices.some(index => !disabled.has(index))) continue;
    const reasons = new Set(indices.flatMap(index => [...disabled.get(index)!]));
    // A mandatory consumer can be blocked independently by several inputs.
    for (const index of indices) for (const [material, rate] of Object.entries(recipes[index].recipe.rates)) {
      if (rate < 0 && !options.excludedMaterials?.has(material) && !canImport(material)
        && (available.get(material) ?? 0) === 0) for (const reason of unavailableReasons(material)) reasons.add(reason);
    }
    if (!reasons.size) continue;
    for (const reason of reasons) implicated.add(reason);
    constraints.push({ id: `driver:${driver.id}:fixed-count`, kind: 'fixed-process-count',
      driverId: driver.id, value: driver.fixedCount, origin: 'user' });
  }
  for (const boundary of boundaries.values()) {
    const demand = boundary.minExport ?? Math.max(0, -(boundary.fixedValue ?? 0));
    if (!(demand > 0) || options.excludedMaterials?.has(boundary.material)
      || (available.get(boundary.material) ?? 0) > 0 || !options.canvasMaterialIds.has(boundary.material)) continue;
    const reasons = unavailableReasons(boundary.material);
    if (!reasons.size) continue;
    for (const reason of reasons) implicated.add(reason);
    constraints.push({ id: `boundary:${boundary.material}:fixed`, kind: 'fixed-boundary',
      material: boundary.material, value: -demand, origin: 'user' });
  }
  const materials = [...implicated].sort();
  if (!materials.length) return [];
  constraints.sort((left, right) => left.id.localeCompare(right.id));
  return [{
    id: `solver.processing-blocked:${materials.join('|')}`, code: 'solver.processing-blocked',
    source: 'solver', severity: 'error', blocking: true,
    subjects: materials.map(nodeId => ({ nodeId, role: 'cause' })),
    evidence: [{ kind: 'constraints', constraints }, ...materials.map(materialNodeId => ({
      kind: 'processing-blocker' as const, materialNodeId,
      producerDriverIds: [...new Set(roots.get(materialNodeId)!.map(index => recipes[index].driver.id))]
        .filter(id => options.canvasProcessIds.has(id)).sort(),
    }))],
    checks: materials.map(nodeId => ({ nodeId, setting: 'all', confidence: 'confirmed' })),
    remedies: [],
  }];
}
