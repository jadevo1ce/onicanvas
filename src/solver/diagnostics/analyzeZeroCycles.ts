import type { AppDiagnostic } from '../../diagnostics/types';
import { fitsCycleActivityProbeBudget, probeCycleActivity, type Graph, type SolveResult } from '../linsolve';
import { stronglyConnectedComponents } from './stronglyConnected';

/** Diagnose only a completed, inactive cycle reached by an actual supply.
 * Queries retain the final permitted surplus outlets, never integer-plan locks
 * or previous objective equalities. A failed/budgeted proof remains silent. */
export function analyzeZeroCycles(graph: Graph, result: SolveResult, options: {
  canvasMaterialIds: ReadonlySet<string>;
  canvasProcessIds: ReadonlySet<string>;
  maxProbes?: number;
  integerBudget?: number;
  proofBudget?: { remaining: number };
}): AppDiagnostic[] {
  if (result.status === 'conflict' || result.integerSearch?.complete === false
    || result.verification?.complete !== true) return [];
  if (!fitsCycleActivityProbeBudget(graph)) return [];
  const scales = new Map<string, number>();
  for (const scale of result.scales) {
    if (!scale.determined || !Number.isFinite(scale.value) || scale.indeterminateReason) return [];
    scales.set(scale.driver, (scales.get(scale.driver) ?? 0) + scale.value);
  }
  const materialKey = (id: string) => `m:${id}`, driverKey = (id: string) => `d:${id}`;
  const adjacency = new Map<string, Set<string>>();
  const link = (from: string, to: string) => {
    if (!adjacency.has(from)) adjacency.set(from, new Set());
    if (!adjacency.has(to)) adjacency.set(to, new Set());
    adjacency.get(from)!.add(to);
  };
  for (const driver of graph.drivers) for (const recipe of driver.recipes) {
    for (const [material, rate] of Object.entries(recipe.rates)) {
      if (rate < 0) link(materialKey(material), driverKey(driver.id));
      if (rate > 0) link(driverKey(driver.id), materialKey(material));
    }
  }
  const supplyRoots: string[] = [];
  for (const driver of graph.drivers) if (driver.fixedCount != null && driver.fixedCount > 1e-9
    && driver.fixedCountOrigin !== 'solver' && (scales.get(driver.id) ?? 0) > 1e-9) supplyRoots.push(driverKey(driver.id));
  const unusedInputs: string[] = [];
  for (const boundary of graph.boundaries) if (boundary.surplusPolicy !== 'hold'
    && (boundary.maximizeImport || (boundary.penaltyIn ?? 0) < 0)
    && (boundary.maxImport ?? boundary.fixedValue ?? 0) > 1e-9) {
    const used = result.externals.find(external => external.material === boundary.material)?.value ?? 0;
    if (Math.max(0, used) < (boundary.maxImport ?? boundary.fixedValue!) - 1e-9) unusedInputs.push(materialKey(boundary.material));
  }
  const reachFrom = (roots: string[]) => {
    const reached = new Set<string>(), pending = [...roots];
    for (let index = 0; index < pending.length; index++) {
      const key = pending[index];
      if (reached.has(key)) continue;
      reached.add(key);
      for (const next of adjacency.get(key) ?? []) pending.push(next);
    }
    return reached;
  };
  const supplyReach = reachFrom(supplyRoots);
  // A source already consumed by another branch does not request that every
  // optional cycle run. Start only from an actual unused output or input goal.
  const boundaryByMaterial = new Map(graph.boundaries.map(boundary => [boundary.material, boundary]));
  const unusedOutputs = result.externals.filter(external => {
    const boundary = boundaryByMaterial.get(external.material);
    if (boundary?.balanceBreakpoint || boundary?.surplusPolicy === 'hold') return false;
    const delivered = boundary?.minExport ?? Math.max(0, -(boundary?.fixedValue ?? 0));
    return -external.value - delivered > 1e-9 && supplyReach.has(materialKey(external.material));
  }).map(external => materialKey(external.material));
  const reached = reachFrom([...unusedOutputs, ...unusedInputs]);
  if (!reached.size) return [];
  const drivers = new Map(graph.drivers.map(driver => [driverKey(driver.id), driver]));
  const materials = new Map([...adjacency.keys()].filter(key => key.startsWith('m:')).map(key => [key, key.slice(2)]));
  const declared = new Set(graph.boundaries.map(boundary => boundary.material));
  const closed = new Set(graph.strictClosedMaterials ?? []);
  const outlets = result.externals.filter(external => !declared.has(external.material));
  if (outlets.some(external => closed.has(external.material) || external.value > 1e-9)) return [];
  const domain: Graph = { ...graph, boundaries: [...graph.boundaries, ...outlets.map(external => ({
    material: external.material, exportOnly: true, directionOrigin: 'solver' as const,
  }))] };
  let remaining = options.maxProbes ?? 3;
  const diagnostics: AppDiagnostic[] = [];
  const componentKey = (component: string[]) => component.filter(key => {
    const driver = drivers.get(key);
    return driver ? options.canvasProcessIds.has(driver.id)
      : options.canvasMaterialIds.has(materials.get(key) ?? '');
  }).sort().join('|');
  const components = stronglyConnectedComponents(adjacency)
    .map(component => component.sort()).sort((left, right) => componentKey(left).localeCompare(componentKey(right)));
  for (const component of components) {
    if (component.length < 2 || !component.some(key => reached.has(key))) continue;
    const members = component.flatMap(key => drivers.has(key) ? [drivers.get(key)!] : []);
    if (!members.length || members.some(driver => !scales.has(driver.id) || scales.get(driver.id) !== 0
      || driver.fixedCount === 0 || driver.capCount === 0)) continue;
    if (!members.some(driver => options.canvasProcessIds.has(driver.id))) continue;
    if (remaining-- <= 0) break;
    if (options.proofBudget && options.proofBudget.remaining-- <= 0) {
      options.proofBudget.remaining = 0;
      break;
    }
    const driverIds = members.map(driver => driver.id).sort();
    if (probeCycleActivity(domain, driverIds, options.integerBudget) !== 'zero-only') continue;
    const materialIds = component.flatMap(key => materials.has(key) ? [materials.get(key)!] : []);
    const visibleDrivers = driverIds.filter(id => options.canvasProcessIds.has(id));
    const visibleMaterials = materialIds.filter(id => options.canvasMaterialIds.has(id)).sort();
    diagnostics.push({
      id: `solver.cycle-zero-only:${visibleDrivers.join('|')}`,
      code: 'solver.cycle-zero-only', source: 'solver', severity: 'error', blocking: true,
      subjects: [...visibleDrivers.map(nodeId => ({ nodeId, role: 'cause' as const })),
        ...visibleMaterials.map(nodeId => ({ nodeId, role: 'cycle-member' as const }))],
      evidence: [{ kind: 'cycle', materialNodeIds: visibleMaterials, driverIds: visibleDrivers }],
      remedies: [],
    });
  }
  return diagnostics.sort((left, right) => left.id.localeCompare(right.id));
}
