import type { Boundary, DriverNode, Graph, Mat, Recipe } from './linsolve';
import { stronglyConnectedComponents } from './diagnostics/stronglyConnected';

const FLOW_TOL = 1e-9;

/**
 * A preference to move an automatic surplus through one unambiguous converter.
 * Each objective has its own unit (equivalent converter scale). Its target is
 * zero, not a weight to trade against another material or another chain.
 */
export interface SerialSpillObjective {
  driverId: string;
  upstream: Mat;
  downstream: Mat;
  inputRate: number;
  outputRate: number;
  coefficients: ReadonlyMap<Mat, number>;
}

type MaterialFlow = { input: number; output: number };

function recipeFlows(recipe: Recipe): Map<Mat, MaterialFlow> {
  const materials = new Set([
    ...Object.keys(recipe.rates),
    ...Object.keys(recipe.materialFlows ?? {}),
  ]);
  const flows = new Map<Mat, MaterialFlow>();
  for (const material of materials) {
    const net = recipe.rates[material] ?? 0;
    const flow = recipe.materialFlows?.[material]
      ?? { input: Math.max(0, -net), output: Math.max(0, net) };
    flows.set(material, flow);
  }
  return flows;
}

function isAutomaticSpill(boundary: Boundary | undefined): boundary is Boundary {
  return !!boundary
    && boundary.directionOrigin === 'solver'
    && boundary.exportOnly === true
    && !boundary.importOnly
    && !boundary.balanceBreakpoint
    && !boundary.maximizeImport
    && boundary.maxImport == null
    && boundary.minExport == null
    && boundary.fixedValue == null
    && boundary.priority == null
    && (boundary.exportPriority ?? 5) === 1;
}

/**
 * Finds narrow serial preferences; the caller enables them only in breakpoint
 * settlement, after locking the existing source/sink priorities and before the
 * small machine-cost objective.
 *
 * These are structural candidates, not certified preferences. The caller must
 * first verify the local direction: increase this converter, reduce its input
 * spill, and increase its output spill, leaving every other process unchanged.
 * It must preserve the existing business-optimal face and not increase the
 * non-machine costs. Otherwise zero could be achieved by redistributing an
 * upstream shared resource instead of advancing this converter.
 *
 * The returned array has no ordering semantics. Accept only a jointly feasible,
 * certified set of zero targets. If targets conflict, do not pick a subset by
 * array order or add their coefficients into a cross-chain weighted objective.
 * This helper neither closes any boundary nor fixes a process to an earlier
 * representative value.
 */
export function serialSpillObjectives(graph: Graph): SerialSpillObjective[] {
  const boundaryByMaterial = new Map<Mat, Boundary>();
  for (const boundary of graph.boundaries) {
    // Match solveMinMax's first-boundary-wins convention.
    if (!boundaryByMaterial.has(boundary.material)) boundaryByMaterial.set(boundary.material, boundary);
  }

  const flowByDriver = new Map<DriverNode, Map<Mat, MaterialFlow>[]>();
  const producers = new Map<Mat, Set<DriverNode>>();
  const consumers = new Map<Mat, Set<DriverNode>>();
  const adjacency = new Map<string, Set<string>>();
  const materialKey = (material: Mat) => `material\u0000${material}`;
  const driverKey = (driver: DriverNode) => `driver\u0000${driver.id}`;
  const link = (from: string, to: string) => {
    const next = adjacency.get(from) ?? new Set<string>();
    next.add(to);
    adjacency.set(from, next);
    if (!adjacency.has(to)) adjacency.set(to, new Set());
  };
  const addParticipant = (map: Map<Mat, Set<DriverNode>>, material: Mat, driver: DriverNode) => {
    const rows = map.get(material) ?? new Set<DriverNode>();
    rows.add(driver);
    map.set(material, rows);
  };
  for (const driver of graph.drivers) {
    const recipes = driver.recipes.map(recipeFlows);
    flowByDriver.set(driver, recipes);
    for (const flows of recipes) for (const [material, flow] of flows) {
      if (!Number.isFinite(flow.input) || !Number.isFinite(flow.output)
        || flow.input < 0 || flow.output < 0) return [];
      if (flow.input > FLOW_TOL) {
        addParticipant(consumers, material, driver);
        link(materialKey(material), driverKey(driver));
      }
      if (flow.output > FLOW_TOL) {
        addParticipant(producers, material, driver);
        link(driverKey(driver), materialKey(material));
      }
    }
  }

  const componentByNode = new Map<string, number>();
  stronglyConnectedComponents(adjacency).forEach((component, index) => {
    component.forEach((node) => componentByNode.set(node, index));
  });
  const isOrdinaryParticipant = (driver: DriverNode, material: Mat) => (
    !driver.id.endsWith(':pool')
    && driver.recipes.length === 1
    && driver.recipes[0].priority == null
    && driver.edgePriority?.[material] == null
  );
  const hasUniqueParticipants = (material: Mat) => {
    const sources = producers.get(material);
    const sinks = consumers.get(material);
    return sources?.size === 1 && sinks?.size === 1
      && [...sources, ...sinks].every((driver) => isOrdinaryParticipant(driver, material));
  };

  const objectives: SerialSpillObjective[] = [];
  for (const driver of graph.drivers) {
    // A capacity or fixed count can block the local transfer; a recipe choice,
    // co-input, or coproduct may compete with another route. Leave those alone.
    if (driver.discrete || driver.fixedCount != null || driver.capCount != null
      || driver.recipes.length !== 1 || driver.recipes[0].priority != null
      || Object.keys(driver.edgePriority ?? {}).length > 0 || driver.id.endsWith(':pool')) continue;
    const flows = flowByDriver.get(driver)![0];
    const inputs = [...flows].filter(([, flow]) => flow.input > FLOW_TOL);
    const outputs = [...flows].filter(([, flow]) => flow.output > FLOW_TOL);
    if (inputs.length !== 1 || outputs.length !== 1) continue;
    const [upstream, input] = inputs[0];
    const [downstream, output] = outputs[0];
    if (upstream === downstream || upstream.startsWith('pool:') || downstream.startsWith('pool:')) continue;
    const upstreamBoundary = boundaryByMaterial.get(upstream);
    const downstreamBoundary = boundaryByMaterial.get(downstream);
    if (!isAutomaticSpill(upstreamBoundary) || !isAutomaticSpill(downstreamBoundary)) continue;
    // Do not override differently priced exits, including custom solver graphs.
    if (upstreamBoundary.penalty !== downstreamBoundary.penalty
      || upstreamBoundary.penaltyIn !== downstreamBoundary.penaltyIn) continue;
    if (!hasUniqueParticipants(upstream) || !hasUniqueParticipants(downstream)) continue;
    if (componentByNode.get(materialKey(upstream)) === componentByNode.get(materialKey(downstream))) continue;

    objectives.push({
      driverId: driver.id,
      upstream,
      downstream,
      inputRate: input.input,
      outputRate: output.output,
      coefficients: new Map([[upstream, 1 / input.input]]),
    });
  }
  return objectives;
}
