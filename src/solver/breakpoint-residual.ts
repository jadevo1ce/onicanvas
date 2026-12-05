import type { Graph, Mat, SolveResult } from './linsolve';

const FLOW_TOL = 1e-7;

export interface ResidualSupplyCandidate {
  id: string;
  material: Mat;
  target: number;
  producerDriverIds: string[];
  consumerDriverIds: string[];
  /** Direct consumers that already use this finite source and must keep their certified scale. */
  protectedDriverIds: string[];
  /** Explicit terminal breakpoints that make consuming this source meaningful. */
  targetMaterials: Mat[];
  /** Materials on the certified source-to-terminal paths, excluding both ends. */
  pathMaterials: Mat[];
  eligibleDriverIds: string[];
}

export interface BreakpointResidualPlan {
  supplies: ResidualSupplyCandidate[];
  eligibleDriverIds: string[];
}

type Flow = { input: number; output: number };

function recipeFlow(
  recipe: Graph['drivers'][number]['recipes'][number],
  material: Mat,
): Flow {
  const gross = recipe.materialFlows?.[material];
  if (gross) return gross;
  const net = recipe.rates[material] ?? 0;
  return { input: Math.max(0, -net), output: Math.max(0, net) };
}

function addMember<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const members = map.get(key) ?? new Set<V>();
  members.add(value);
  map.set(key, members);
}

function hasDirectedCycle(nodes: ReadonlySet<string>, adjacency: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (node: string): boolean => {
    if (visiting.has(node)) return true;
    if (visited.has(node)) return false;
    visiting.add(node);
    for (const next of adjacency.get(node) ?? []) if (nodes.has(next) && visit(next)) return true;
    visiting.delete(node);
    visited.add(node);
    return false;
  };
  return [...nodes].some(visit);
}

/**
 * Finds finite, already-certified integer surplus that can move forward into an
 * explicit output breakpoint without crossing that breakpoint and feeding its
 * own source again. This is topology only: the caller keeps the finite source
 * at its certified integer scale while proposing an allocation, then accepts
 * it only when the regular LP/MILP core certifies the selected path integers
 * without changing unrelated drivers or imports.
 */
export function deriveBreakpointResidualPlan(graph: Graph, result: SolveResult): BreakpointResidualPlan {
  if (result.status !== 'determined' || result.verification?.complete !== true) {
    return { supplies: [], eligibleDriverIds: [] };
  }
  const breakpointMaterials = new Set<Mat>();
  const seenBoundaries = new Set<Mat>();
  for (const boundary of graph.boundaries) {
    if (seenBoundaries.has(boundary.material)) continue;
    seenBoundaries.add(boundary.material);
    // A cut that minimizes imports is still a valid surplus destination. The
    // residual pass separately caps every import at its certified base value.
    if (boundary.balanceBreakpoint && (boundary.exportOnly || boundary.minimizeImport)) {
      breakpointMaterials.add(boundary.material);
    }
  }
  if (breakpointMaterials.size === 0) return { supplies: [], eligibleDriverIds: [] };

  const driverById = new Map(graph.drivers.map((driver) => [driver.id, driver]));
  const producers = new Map<Mat, Set<string>>();
  const consumers = new Map<Mat, Set<string>>();
  const allProducers = new Map<Mat, Set<string>>();
  const allConsumers = new Map<Mat, Set<string>>();
  const inputMaterials = new Map<string, Set<Mat>>();
  const outputMaterials = new Map<string, Set<Mat>>();
  for (const driver of graph.drivers) {
    const allMaterials = new Set(driver.recipes.flatMap((recipe) => [
      ...Object.keys(recipe.rates),
      ...Object.keys(recipe.materialFlows ?? {}),
    ]));
    for (const material of allMaterials) {
      if (driver.recipes.some((recipe) => recipeFlow(recipe, material).input > FLOW_TOL)) {
        addMember(allConsumers, material, driver.id);
      }
      if (driver.recipes.some((recipe) => recipeFlow(recipe, material).output > FLOW_TOL)) {
        addMember(allProducers, material, driver.id);
      }
    }
    // Hidden transport ledgers and recipe choices need joint evidence that a
    // scalar post-integer budget cannot represent. Leave those to the main pass.
    if (driver.id.endsWith(':pool') || driver.recipes.length !== 1) continue;
    const inputs = new Set<Mat>(), outputs = new Set<Mat>();
    const materials = new Set([
      ...Object.keys(driver.recipes[0].rates),
      ...Object.keys(driver.recipes[0].materialFlows ?? {}),
    ]);
    for (const material of materials) {
      const flow = recipeFlow(driver.recipes[0], material);
      if (flow.input > FLOW_TOL) {
        inputs.add(material);
        addMember(consumers, material, driver.id);
      }
      if (flow.output > FLOW_TOL) {
        outputs.add(material);
        addMember(producers, material, driver.id);
      }
    }
    inputMaterials.set(driver.id, inputs);
    outputMaterials.set(driver.id, outputs);
  }

  const externalByMaterial = new Map(result.externals.map((external) => [external.material, external]));
  const surplus = new Map<Mat, number>();
  for (const external of result.externals) {
    if (external.determined && external.value < -FLOW_TOL) surplus.set(external.material, -external.value);
  }
  if (surplus.size === 0) return { supplies: [], eligibleDriverIds: [] };

  const combined = new Map<Mat, {
    producerDriverIds: Set<string>;
    consumerDriverIds: Set<string>;
    targetMaterials: Set<Mat>;
    pathMaterials: Set<Mat>;
    eligibleDriverIds: Set<string>;
  }>();

  for (const target of [...breakpointMaterials].sort()) {
    const reverseMaterials = new Set<Mat>([target]);
    const reverseDrivers = new Set<string>();
    const frontier = new Set<Mat>();
    const pending: Mat[] = [target];
    for (let index = 0; index < pending.length; index++) {
      const material = pending[index];
      if (material !== target && (surplus.has(material) || breakpointMaterials.has(material))) {
        if (surplus.has(material)) frontier.add(material);
        continue;
      }
      for (const driverId of producers.get(material) ?? []) {
        if (reverseDrivers.has(driverId)) continue;
        reverseDrivers.add(driverId);
        for (const input of inputMaterials.get(driverId) ?? []) {
          if (reverseMaterials.has(input)) continue;
          reverseMaterials.add(input);
          pending.push(input);
        }
      }
    }

    const targetCandidates: Array<{
      source: Mat;
      producerDriverIds: string[];
      consumerDriverIds: string[];
      protectedDriverIds: string[];
      pathMaterials: Mat[];
      eligibleDriverIds: string[];
    }> = [];
    for (const source of [...frontier].sort()) {
      if (graph.strictClosedMaterials?.includes(source)) continue;
      const adjacency = new Map<string, Set<string>>();
      const link = (from: string, to: string) => {
        addMember(adjacency, from, to);
        if (!adjacency.has(to)) adjacency.set(to, new Set());
      };
      const materialKey = (material: Mat) => `material\0${material}`;
      const driverKey = (driver: string) => `driver\0${driver}`;
      for (const material of reverseMaterials) {
        if (material === target) continue;
        if (breakpointMaterials.has(material) && material !== source) continue;
        for (const driverId of consumers.get(material) ?? []) {
          if (reverseDrivers.has(driverId)) link(materialKey(material), driverKey(driverId));
        }
      }
      for (const driverId of reverseDrivers) for (const material of outputMaterials.get(driverId) ?? []) {
        if (reverseMaterials.has(material)) link(driverKey(driverId), materialKey(material));
      }

      const reachable = new Set<string>([materialKey(source)]);
      const queue = [...reachable];
      for (let index = 0; index < queue.length; index++) {
        const node = queue[index];
        if (node === materialKey(target)) continue;
        for (const next of adjacency.get(node) ?? []) if (!reachable.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
      if (!reachable.has(materialKey(target)) || hasDirectedCycle(reachable, adjacency)) continue;
      const eligibleDriverIds = [...reachable]
        .filter((node) => node.startsWith('driver\0'))
        .map((node) => node.slice('driver\0'.length))
        .sort();
      const pathMaterials = [...reachable]
        .filter((node) => node.startsWith('material\0'))
        .map((node) => node.slice('material\0'.length))
        .filter((material) => material !== source && material !== target)
        .sort();
      if (eligibleDriverIds.length === 0) continue;
      const consumerDriverIds = eligibleDriverIds.filter((driverId) => (
        recipeFlow(driverById.get(driverId)!.recipes[0], source).input > FLOW_TOL
      ));
      const producerDriverIds = [...allProducers.get(source) ?? []].sort();
      const protectedDriverIds = [...allConsumers.get(source) ?? []]
        .filter((driverId) => !consumerDriverIds.includes(driverId))
        .sort();
      if (consumerDriverIds.length === 0 || producerDriverIds.length === 0
        || [...producerDriverIds, ...protectedDriverIds]
          .some((id) => driverById.get(id)?.recipes.length !== 1)) continue;
      if (producerDriverIds.some((id) => {
        const driver = driverById.get(id)!;
        return !driver.discrete && !(driver.fixedCount != null && driver.fixedCountOrigin !== 'solver');
      })) continue;

      // A frozen total only preserves a driver's contribution when every
      // involved scale is certified. The conservative first pass therefore
      // leaves recipe-choice and unresolved protected branches to the main solve.
      const frozenIds = new Set([...producerDriverIds, ...protectedDriverIds]);
      if ([...frozenIds].some((driverId) => {
        const scales = result.scales.filter((scale) => scale.driver === driverId);
        return scales.length !== 1 || !scales[0].determined || !Number.isFinite(scales[0].value);
      })) continue;

      let currentConsumption = 0;
      let consumptionDetermined = true;
      for (const driverId of consumerDriverIds) {
        const edge = result.edges.find((candidate) => candidate.driver === driverId && candidate.material === source);
        if (!edge || !edge.determined || (edge.materialFlow && !edge.materialFlow.input.determined)) {
          consumptionDetermined = false;
          break;
        }
        currentConsumption += edge.materialFlow?.input.value ?? (edge.dir === 'in' ? edge.value : 0);
      }
      const external = externalByMaterial.get(source);
      if (!consumptionDetermined || !external?.determined) continue;
      const targetAmount = currentConsumption + (surplus.get(source) ?? 0);
      if (!(targetAmount > currentConsumption + FLOW_TOL) || !Number.isFinite(targetAmount)) continue;

      targetCandidates.push({
        source, producerDriverIds, consumerDriverIds, protectedDriverIds, pathMaterials, eligibleDriverIds,
      });
    }
    // Multiple independent frontiers need a joint projection of their complete
    // optimal face. A scalar budget for each representative value could duplicate
    // shared capacity, so the conservative first pass leaves that target alone.
    if (targetCandidates.length !== 1) continue;
    const candidate = targetCandidates[0];
    const entry = combined.get(candidate.source) ?? {
      producerDriverIds: new Set<string>(),
      consumerDriverIds: new Set<string>(),
      targetMaterials: new Set<Mat>(),
      pathMaterials: new Set<Mat>(),
      eligibleDriverIds: new Set<string>(),
    };
    candidate.producerDriverIds.forEach((id) => entry.producerDriverIds.add(id));
    candidate.consumerDriverIds.forEach((id) => entry.consumerDriverIds.add(id));
    entry.targetMaterials.add(target);
    candidate.pathMaterials.forEach((material) => entry.pathMaterials.add(material));
    candidate.eligibleDriverIds.forEach((id) => entry.eligibleDriverIds.add(id));
    combined.set(candidate.source, entry);
  }

  const supplies = [...combined].sort(([left], [right]) => left.localeCompare(right)).flatMap(([material, entry]) => {
    const consumerDriverIds = [...entry.consumerDriverIds].sort();
    const protectedDriverIds = [...allConsumers.get(material) ?? []]
      .filter((driverId) => !entry.consumerDriverIds.has(driverId))
      .sort();
    let currentConsumption = 0;
    for (const driverId of consumerDriverIds) {
      const edge = result.edges.find((candidate) => candidate.driver === driverId && candidate.material === material)!;
      currentConsumption += edge.materialFlow?.input.value ?? edge.value;
    }
    const stableScale = (driverId: string): number => {
      const value = result.scales.find((scale) => scale.driver === driverId)!.value;
      const nearestInteger = Math.round(value);
      return Math.abs(value - nearestInteger) <= FLOW_TOL ? nearestInteger : value;
    };
    const produced = [...entry.producerDriverIds].reduce((sum, driverId) => (
      sum + stableScale(driverId)
        * recipeFlow(driverById.get(driverId)!.recipes[0], material).output
    ), 0);
    const protectedConsumption = protectedDriverIds.reduce((sum, driverId) => (
      sum + stableScale(driverId)
        * recipeFlow(driverById.get(driverId)!.recipes[0], material).input
    ), 0);
    const target = produced - protectedConsumption;
    return target > currentConsumption + FLOW_TOL ? [{
      id: `integer-residual:${JSON.stringify(material)}`,
      material,
      target,
      producerDriverIds: [...entry.producerDriverIds].sort(),
      consumerDriverIds,
      protectedDriverIds,
      targetMaterials: [...entry.targetMaterials].sort(),
      pathMaterials: [...entry.pathMaterials].sort(),
      eligibleDriverIds: [...entry.eligibleDriverIds].sort(),
    }] : [];
  });
  return {
    supplies,
    eligibleDriverIds: [...new Set(supplies.flatMap((supply) => supply.eligibleDriverIds))].sort(),
  };
}
