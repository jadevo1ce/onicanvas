import type { Graph, Mat, Recipe } from './linsolve';
import { stronglyConnectedComponents } from './diagnostics/stronglyConnected';

export interface BreakpointSupplyGroup {
  id: string;
  material: Mat;
  regionId: string;
  regionDriverIds: string[];
  producerDriverIds: string[];
  recipients: { regionId: string; regionDriverIds: string[]; consumerDriverIds: string[] }[];
}

export interface BreakpointCutPlan {
  layers: BreakpointSupplyGroup[][];
}

const compareId = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;

function hasFlow(recipe: Recipe, material: Mat, direction: 'input' | 'output'): boolean {
  const gross = recipe.materialFlows?.[material]?.[direction] ?? 0;
  const net = recipe.rates[material] ?? 0;
  return gross > 0 || (direction === 'input' ? net < 0 : net > 0);
}

function hasVariableConsumption(driver: Graph['drivers'][number], material: Mat): boolean {
  if (driver.fixedCount == null || driver.fixedCountOrigin === 'solver') return true;
  const inputRate = (recipe: Recipe) => recipe.materialFlows?.[material]?.input
    ?? Math.max(0, -(recipe.rates[material] ?? 0));
  const first = inputRate(driver.recipes[0]);
  return driver.recipes.some((recipe) => inputRate(recipe) !== first);
}

/**
 * Pure topology for the one-way discovery of breakpoint supply objectives.
 * Removing a breakpoint's material incidence only separates planning regions;
 * it does not remove a conservation equation or invent an external input.
 * A driver and its recipes, ordinary shared materials and virtual pool ledgers
 * remain together, including ports whose gross flow has a zero net coefficient.
 */
export function buildBreakpointCutPlan(graph: Graph): BreakpointCutPlan {
  const breakpointMaterials = new Set(graph.boundaries
    .filter((boundary) => boundary.balanceBreakpoint)
    .map((boundary) => boundary.material));
  if (breakpointMaterials.size === 0 || graph.drivers.length === 0) return { layers: [] };

  const drivers = [...graph.drivers].sort((left, right) => compareId(left.id, right.id));
  const driverById = new Map(drivers.map((driver) => [driver.id, driver]));
  const parent = drivers.map((_, index) => index);
  const root = (index: number): number => {
    let current = index;
    while (parent[current] !== current) current = parent[current];
    while (parent[index] !== index) {
      const next = parent[index];
      parent[index] = current;
      index = next;
    }
    return current;
  };
  const union = (left: number, right: number) => {
    const first = root(left), second = root(right);
    if (first !== second) parent[Math.max(first, second)] = Math.min(first, second);
  };

  const producerIndices = new Map<Mat, Set<number>>();
  const consumerIndices = new Map<Mat, Set<number>>();
  const firstDriverByMaterial = new Map<Mat, number>();
  drivers.forEach((driver, index) => {
    for (const recipe of driver.recipes) {
      const materials = new Set([...Object.keys(recipe.rates), ...Object.keys(recipe.materialFlows ?? {})]);
      for (const material of materials) {
        const input = hasFlow(recipe, material, 'input');
        const output = hasFlow(recipe, material, 'output');
        if (!input && !output) continue;
        for (const [active, target] of [[input, consumerIndices], [output, producerIndices]] as const) {
          if (!active) continue;
          const members = target.get(material) ?? new Set<number>();
          members.add(index);
          target.set(material, members);
        }
        if (breakpointMaterials.has(material)) continue;
        const first = firstDriverByMaterial.get(material);
        if (first == null) firstDriverByMaterial.set(material, index);
        else union(first, index);
      }
    }
  });

  const membersByRoot = new Map<number, string[]>();
  drivers.forEach((driver, index) => {
    const region = root(index);
    const members = membersByRoot.get(region) ?? [];
    members.push(driver.id);
    membersByRoot.set(region, members);
  });
  const regionIdByRoot = new Map([...membersByRoot].map(([region, members]) => [
    region, `breakpoint-region:${JSON.stringify(members)}`,
  ]));
  const membersByRegionId = new Map([...membersByRoot].map(([region, members]) => [regionIdByRoot.get(region)!, members]));
  const regionOf = (index: number) => regionIdByRoot.get(root(index))!;
  const regionIds = [...regionIdByRoot.values()].sort(compareId);
  const byRegion = (indices: ReadonlySet<number> | undefined): Map<string, string[]> => {
    const result = new Map<string, string[]>();
    for (const index of indices ?? []) {
      const region = regionOf(index);
      const members = result.get(region) ?? [];
      members.push(drivers[index].id);
      result.set(region, members);
    }
    for (const members of result.values()) members.sort(compareId);
    return result;
  };

  const groups: BreakpointSupplyGroup[] = [];
  const adjacency = new Map(regionIds.map((region) => [region, new Set<string>()]));
  for (const material of [...breakpointMaterials].sort(compareId)) {
    const producers = byRegion(producerIndices.get(material));
    const consumers = byRegion(consumerIndices.get(material));
    for (const [regionId, producerDriverIds] of [...producers].sort(([left], [right]) => compareId(left, right))) {
      const recipients = [...consumers]
        .filter(([recipient]) => recipient !== regionId)
        .sort(([left], [right]) => compareId(left, right))
        .map(([recipient, consumerDriverIds]) => ({
          regionId: recipient,
          regionDriverIds: membersByRegionId.get(recipient)!,
          consumerDriverIds,
        }));
      // A breakpoint inside one remaining region is only a local settlement
      // point. Its own production must not become a new supply driver for it.
      if (recipients.length === 0) continue;
      const variableRecipients = recipients.filter((recipient) => recipient.consumerDriverIds.some((id) => (
        hasVariableConsumption(driverById.get(id)!, material)
      )));
      // A fixed consumption amount cannot inherit a new utilization goal.
      // Keep it in shared allocation when another recipient can still vary,
      // but do not let its return edge turn that dependency graph into a cycle.
      // Other variable consumers in the same region remain active.
      if (variableRecipients.length === 0) continue;
      groups.push({
        id: `breakpoint-supply:${JSON.stringify([material, regionId])}`,
        material, regionId, regionDriverIds: membersByRegionId.get(regionId)!, producerDriverIds, recipients,
      });
      for (const recipient of variableRecipients) adjacency.get(regionId)!.add(recipient.regionId);
    }
  }
  if (groups.length === 0) return { layers: [] };
  for (const [region, next] of adjacency) adjacency.set(region, new Set([...next].sort(compareId)));

  const supplyRoots = new Set<string>();
  const demandRoots = new Set<string>();
  drivers.forEach((driver, index) => {
    if (driver.fixedCount != null && driver.fixedCountOrigin !== 'solver') supplyRoots.add(regionOf(index));
  });
  for (const boundary of graph.boundaries) {
    const input = boundary.maxImport ?? boundary.fixedValue;
    if (boundary.maximizeImport && input != null && input > 0) {
      for (const index of consumerIndices.get(boundary.material) ?? []) supplyRoots.add(regionOf(index));
    }
    const demand = boundary.minExport ?? (boundary.fixedValue == null ? undefined : -boundary.fixedValue);
    if (demand != null && demand > 0) {
      for (const index of producerIndices.get(boundary.material) ?? []) demandRoots.add(regionOf(index));
    }
  }

  const components = stronglyConnectedComponents(adjacency)
    .map((members) => members.sort(compareId))
    .sort((left, right) => compareId(left[0], right[0]));
  const componentByRegion = new Map<string, number>();
  components.forEach((members, index) => members.forEach((region) => componentByRegion.set(region, index)));
  const offsets = new Map<string, number>();
  const heights = components.map((members, component) => {
    const supplied = members.filter((region) => supplyRoots.has(region));
    const demanded = members.filter((region) => demandRoots.has(region));
    const seeds = supplied.length > 0 ? supplied : demanded;
    // A rootless cycle has no direction in which to infer a fresh driver.
    // Keep it in one probe layer instead of picking an arbitrary member.
    if (seeds.length === 0) {
      members.forEach((region) => offsets.set(region, 0));
      return 0;
    }
    const pending = [...seeds];
    seeds.forEach((region) => offsets.set(region, 0));
    for (let index = 0; index < pending.length; index++) {
      const region = pending[index];
      for (const next of adjacency.get(region) ?? []) {
        if (componentByRegion.get(next) !== component || offsets.has(next)) continue;
        offsets.set(next, offsets.get(region)! + 1);
        pending.push(next);
      }
    }
    return Math.max(...members.map((region) => offsets.get(region)!));
  });

  const downstream = components.map(() => new Set<number>());
  const indegree = components.map(() => 0);
  for (const [region, nextRegions] of adjacency) {
    const from = componentByRegion.get(region)!;
    for (const next of nextRegions) {
      const to = componentByRegion.get(next)!;
      if (from === to || downstream[from].has(to)) continue;
      downstream[from].add(to);
      indegree[to]++;
    }
  }
  const bases = components.map(() => 0);
  const ready = indegree.flatMap((degree, index) => degree === 0 ? [index] : []);
  for (let cursor = 0; cursor < ready.length; cursor++) {
    const component = ready[cursor];
    for (const next of [...downstream[component]].sort((left, right) => left - right)) {
      // Finish every layer of an upstream SCC before probing the next SCC.
      // A downstream demand pin therefore never jumps ahead of real supply.
      bases[next] = Math.max(bases[next], bases[component] + heights[component] + 1);
      if (--indegree[next] === 0) ready.push(next);
    }
  }

  const layers: BreakpointSupplyGroup[][] = [];
  for (const group of groups) {
    const layer = bases[componentByRegion.get(group.regionId)!] + offsets.get(group.regionId)!;
    (layers[layer] ??= []).push(group);
  }
  // Recipients can point back to an earlier layer. They remain valid final
  // consumers, but must not trigger another discovery pass for its source cap.
  return { layers: layers.filter(Boolean).map((layer) => layer.sort((left, right) => compareId(left.id, right.id))) };
}
