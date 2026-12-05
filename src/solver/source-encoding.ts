import type { Graph, Mat } from './linsolve';

/**
 * Selects material rows that retain IEEE coefficients around a legacy boundary
 * whose original unit conversion cannot be replayed completely.
 *
 * This is a deterministic compilation rule, not a fallback chosen from solver
 * success or failure, and it never relaxes a certificate. Single-recipe integer
 * drivers are settlement boundaries from the start of the search. A user-fixed
 * single-recipe driver is also a boundary. Multiple recipes still have a free
 * allocation, so their shared driver must connect all participating materials.
 * Temporary solver counts, capacities and representative flows cannot change
 * this choice between an integer relaxation and its subsequent trials.
 *
 * The caller supplies only pins without valid retained input facts. A new input
 * whose source exceeds compilation budgets must instead remain unverified; it
 * cannot be silently downgraded to the less precise legacy value. This helper
 * neither interprets numeric pin values nor modifies the graph or its evidence.
 */
export function legacyBoundaryFlowMaterials(
  graph: Graph,
  rawPinMaterials: ReadonlySet<Mat>,
): Set<Mat> {
  const breakpoints = new Set(graph.boundaries
    .filter((boundary) => boundary.balanceBreakpoint)
    .map((boundary) => boundary.material));
  const driverMaterials = new Map<number, Set<Mat>>();
  const driversByMaterial = new Map<Mat, number[]>();
  graph.drivers.forEach((driver, index) => {
    const oneRecipe = driver.recipes.length === 1;
    const userFixed = driver.fixedCount != null && Number.isFinite(driver.fixedCount)
      && driver.fixedCountOrigin !== 'solver';
    if (oneRecipe && (driver.discrete || userFixed)) return;

    const materials = new Set<Mat>();
    for (const recipe of driver.recipes) {
      for (const [material, rate] of Object.entries(recipe.rates)) {
        // No flow tolerance: even a tiny nonzero coefficient is an incidence.
        if (rate !== 0) materials.add(material);
      }
      for (const [material, flow] of Object.entries(recipe.materialFlows ?? {})) {
        if (breakpoints.has(material) && (flow.input > 0 || flow.output > 0)) {
          materials.add(material);
        }
      }
    }
    driverMaterials.set(index, materials);
    for (const material of materials) {
      const peers = driversByMaterial.get(material) ?? [];
      peers.push(index);
      driversByMaterial.set(material, peers);
    }
  });

  const materials = new Set(rawPinMaterials);
  const pending = [...materials];
  const visitedDrivers = new Set<number>();
  for (let cursor = 0; cursor < pending.length; cursor++) {
    for (const driver of driversByMaterial.get(pending[cursor]) ?? []) {
      if (visitedDrivers.has(driver)) continue;
      visitedDrivers.add(driver);
      for (const material of driverMaterials.get(driver)!) {
        if (materials.has(material)) continue;
        materials.add(material);
        pending.push(material);
      }
    }
  }
  return materials;
}
