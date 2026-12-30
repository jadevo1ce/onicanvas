import {
  type DriverNode, type ComputationGraph as Graph, type Recipe, strictExecution as rattleOnly,
  checkedQuantities, closedWithdrawal, UnverifiedWithdrawal, type WithdrawalFeed, thermalFeedback,
  isUnavailable, type SourceRational, withVerification,
} from 'rattle-flow-engine';
import type { Edge } from '@xyflow/react';
import type { AppNode } from '../../store';
import type { MaterialNodeData } from '../../types';
import { canMixStream, isStreamInlet, processInlet, streamsEnabled } from '../../graph/streamJunction';
import { fluidPumpSpecForProcessId } from '../../data/fluidPumpModel';
import { temperatureChangeProcessDirection, thermalMaterial } from '../../data/heatModel';
import { standaloneGeyserTemperatures } from '../../utils/temperatureSource';
import { streamTopology } from './streamTemperature';

// Once installed, these coefficients are exact LP inputs and the original
// heat pin is gone. Preserve the same checked arithmetic as the capacity test.
const {
  addRational, compareRational, divideRational, multiplyRational, negateRational,
  rationalFromNumber: num, subtractRational,
} = checkedQuantities;

export type HeatFeedbackRow = Readonly<{
  id: string;
  kind: 'mix' | 'heat';
  nodeId: string;
  edgeIds: string[];
}>;

type Scalar = SourceRational | undefined;
const sub = (a: Scalar, b: Scalar) => a && b && subtractRational(a, b);
const mul = (a: Scalar, b: Scalar) => a && b && multiplyRational(a, b);
const div = (a: Scalar, b: Scalar) => a && b && divideRational(a, b);
type Term = { driver: DriverNode; coefficient: Scalar };
type Feed = { driver: DriverNode; temperature: number; rate: SourceRational };

/**
 * Append only identities in actual recipe scales. Work on the projected graph
 * before component partitioning, so min/max, branch bounds and the cache see
 * exactly the same equations. Leave all unresolved products to the thermal solve.
 */
export function addHeatFeedbackRows(graph: Graph, nodes: AppNode[], edges: Edge[],
    refused?: Set<string>): HeatFeedbackRow[] {
  if (!streamsEnabled) return [];
  const rows: HeatFeedbackRow[] = [];
  const { byId, incoming, mixed } = streamTopology(nodes, edges);
  const geysers = standaloneGeyserTemperatures(nodes, edges);
  const drivers = new Map(graph.drivers.map(d => [d.id, d]));
  const boundaries = new Map(graph.boundaries.map(b => [b.material, b]));
  const closed = new Set(graph.strictClosedMaterials);
  const used = new Set([...byId.keys(), ...drivers.keys(), ...boundaries.keys(), ...closed]);
  const incidences = new Map<string, Set<DriverNode>>();
  for (const driver of graph.drivers) for (const recipe of driver.recipes) {
    for (const key of [...Object.keys(recipe.rates), ...Object.keys(recipe.materialFlows ?? {})]) {
      used.add(key);
      if (!recipe.rates[key] && !recipe.materialFlows?.[key]) continue;
      const set = incidences.get(key) ?? new Set();
      set.add(driver);
      incidences.set(key, set);
    }
  }
  const material = (id: string): MaterialNodeData | undefined => {
    const d = byId.get(id);
    return d?.kind === 'material' && !d.transport && !d.testMaterial && d.temperature?.mode !== 'ignore'
      ? d : undefined;
  };
  const fixed = (id: string) => {
    const t = material(id)?.temperature;
    return geysers.get(id) ?? (t?.mode === 'fixed' && Number.isFinite(t.valueC) ? t.valueC : undefined);
  };
  const single = (id: string) => {
    const d = drivers.get(id);
    if (d?.recipes.length !== 1 || d.discrete) return;
    // Keep authored evidence failures on the original graph. A rounded
    // count or rate cannot be promoted into an exact feedback equation.
    if (rattleOnly && (d.recipes[0].sourceRateUnavailable ||
        (d.fixedCount != null && d.fixedCountOrigin !== 'solver' && d.sourceCountUnavailable))) return;
    return d;
  };
  const outputRate = (r: Recipe, id: string): Scalar => {
    const amount = r.rates[id];
    if (!(amount > 0) || r.materialFlows?.[id]) return;
    return r.exactRates?.[id] ?? (r.requiresExactRates ? undefined : num(amount));
  };

  // A transaction avoids partially writing an equation if any source,
  // coefficient, or synthetic identifier is unusable.
  function insert(kind: HeatFeedbackRow['kind'], nodeId: string, ports: Edge[], terms: Term[], rhs: Scalar,
      preferClosed?: string) {
    const id = 'thermal-row:' + kind + ':' + nodeId;
    const pin = id + ':fixed';
    if (!rhs || used.has(id) || used.has(pin)) return;
    const totals = new Map<DriverNode, SourceRational>();
    for (const { driver, coefficient } of terms) {
      if (!coefficient) return;
      const prev = totals.get(driver);
      const sum = prev ? addRational(prev, coefficient) : coefficient;
      if (!sum) return;
      totals.set(driver, sum);
    }
    // Fully fixed rows are already checked at the actual solved flows.
    if (terms.every(({ driver }) => driver.fixedCount != null)) return;
    const constant = negateRational(rhs);
    if (!constant) return;
    const anchor: DriverNode = { id: pin, fixedCount: 1, recipes: [{ id: pin, rates: {} }] };
    if (constant.numerator !== '0') totals.set(anchor, constant);
    const columns = Array.from(totals, ([driver, exact]) => ({
      recipe: driver.recipes[0], fixed: driver.fixedCount != null, exact,
    }));
    const projected = thermalFeedback(columns);
    if (!projected) return;
    for (const [i, { recipe, exact }] of columns.entries()) {
      const value = projected[i];
      if (exact.numerator === '0') continue;
      recipe.rates[id] = value;
      recipe.exactRates = { ...recipe.exactRates, [id]: exact };
    }
    if (totals.has(anchor)) graph.drivers.push(anchor);
    if (preferClosed) closed.add(preferClosed);
    closed.add(id);
    used.add(id);
    used.add(pin);
    if (kind === 'heat') graph.boundaries = graph.boundaries.filter(b => b.material !== nodeId);
    rows.push({ id, kind, nodeId, edgeIds: ports.map(e => e.id) });
  }

  // Import into the junction itself would add an unmodelled temperature.
  // A leaf delivery or a strictly export-only outlet can only remove mixture.
  function hasNoImport(id: string) {
    const b = boundaries.get(id);
    const m = material(id);
    return m && m.settlement !== 'breakpoint' && !b?.balanceBreakpoint
      && (!m.externalPort || (m.externalPort.mode === 'pin' && m.externalPort.value >= 0))
      && (!b || b.exportOnly || (b.minExport != null && b.minExport >= 0));
  }
  function pumpInput(edge: Edge, fluid: string) {
    const producer = byId.get(edge.source);
    const ports = incoming.get(edge.source);
    if (producer?.kind !== 'process' || !fluidPumpSpecForProcessId(producer.processId)
      || ports?.length !== 1 || material(ports[0].source)?.materialId !== fluid) return;
    return fixed(ports[0].source);
  }
  function feeds(id: string): Feed[] | undefined {
    const pool = material(id);
    if (!pool || !mixed.has(id) || !hasNoImport(id) || !canMixStream(pool.materialId)) return;
    const result: Feed[] = [];
    const seen = new Set<DriverNode>();
    for (const edge of incoming.get(id) ?? []) {
      const driver = single(isStreamInlet(edge) ? edge.id + ':driver' : edge.source);
      if (!driver || seen.has(driver)) return;
      const source = byId.get(edge.source);
      const rate = outputRate(driver.recipes[0], id);
      if (!rate) return;
      let temperature: number | undefined;
      if (isStreamInlet(edge)) {
        if (material(edge.source)?.materialId !== pool.materialId) return;
        temperature = fixed(edge.source);
        const upstream = incoming.get(edge.source);
        if (temperature == null && upstream?.length === 1 && hasNoImport(edge.source))
          temperature = pumpInput(upstream[0], pool.materialId);
      } else if (source?.kind === 'process') {
        const { config, locked } = processInlet(edge, source, pool);
        // An inherited pool observation is not a separate measurement of an inlet.
        temperature = config.mode === 'fixed' && (locked || edge.data?.inletTemperature != null)
          ? config.valueC : pumpInput(edge, pool.materialId);
      }
      if (temperature == null || !Number.isFinite(temperature)) return;
      result.push({ driver, temperature, rate });
      seen.add(driver);
    }
    // An invisible provider would invalidate even the fixed-temperature row.
    for (const d of incidences.get(id) ?? []) {
      if (d.recipes.some(r => r.materialFlows?.[id] || (r.rates[id] > 0 && !seen.has(d)))) return;
    }
    return result.length ? result : undefined;
  }

  // A failed row cannot authorize an LP without that constraint. A mixture
  // touches its material's linear component. A side ledger may instead join
  // several otherwise independent processes, so defer all its incident IDs.
  function project(id: string, work: () => void, heatEdges?: readonly Edge[]) {
    if (!rattleOnly || !refused) return work();
    try { withVerification(work); }
    catch (error) {
      if (!isUnavailable(error)) throw error;
      refused.add(id);
      for (const edge of heatEdges ?? []) refused.add(edge.source === id ? edge.target : edge.source);
    }
  }
  for (const id of mixed) {
    const target = fixed(id);
    if (target == null) continue;
    project(id, () => {
      const inputs = feeds(id);
      if (!inputs) return;
      insert('mix', id, incoming.get(id)!, inputs.map(({ driver, temperature, rate }) => ({
        driver, coefficient: mul(rate, sub(num(temperature), num(target))),
      })), num(0));
    });
  }

  const byHeat = new Map<string, Edge[]>();
  const outlets = new Map<string, Edge[]>();
  for (const e of edges) {
    const key = material(e.source)?.materialId === 'Heat' ? e.source
      : material(e.target)?.materialId === 'Heat' ? e.target : undefined;
    const map = key ? byHeat : outlets;
    const id = key ?? e.source;
    const ports = map.get(id) ?? [];
    ports.push(e);
    map.set(id, ports);
  }
  // Guard the optional no-spill trial. An unrelated source, a required
  // delivery, or another consumer would invalidate this local projection.
  function isolatedWithdrawal(inlet: string, exit: string, inputs: Feed[], duty: SourceRational,
      intensity: (t: number) => Scalar) {
    const freeEnd = (id: string) => {
      const b = boundaries.get(id);
      return b && Object.keys(b).every(k => k === 'material') && incidences.get(id)?.size === 1;
    };
    if (!freeEnd(exit) || inputs.length !== 2 || boundaries.has(inlet) ||
        incidences.get(inlet)?.size !== 3) return false;
    const sources: { intensity: SourceRational; rate: SourceRational; count: Scalar; mayRetain: boolean }[] = [];
    const links = incoming.get(inlet)!;
    for (const [i, feed] of inputs.entries()) {
      const link = links[i], retain = isStreamInlet(link);
      const upstream = retain ? incoming.get(link.source) : undefined;
      if (retain && (upstream?.length !== 1 || boundaries.has(link.source) || closed.has(link.source)
        || incidences.get(link.source)?.size !== 2 || feed.driver.fixedCount != null
        || feed.driver.capCount != null || feed.driver.edgePriority)) return false;
      const pumpEdge = retain ? upstream![0] : link;
      const pump = single(pumpEdge.source);
      const source = incoming.get(pumpEdge.source);
      if (!pump || pump.capCount != null || pump.edgePriority || source?.length !== 1 ||
          !freeEnd(source[0].source) || Object.keys(pump.recipes[0].rates).length !== 2 ||
          pumpInput(pumpEdge, material(inlet)!.materialId) !== feed.temperature) return false;
      const rate = outputRate(pump.recipes[0],pumpEdge.target);
      const d = intensity(feed.temperature);
      if (!rate || !d) return false;
      const count = pump.fixedCount != null ? pump.exactFixedCount ?? num(pump.fixedCount) : undefined;
      if (pump.fixedCount != null && !count) return false;
      sources.push({ intensity: d, rate, count, mayRetain: retain });
    }
    // Both tests need a nonzero load and matching direction. Only the
    // two metered inventories can certify excess with a zero intensity.
    const negative = duty.numerator.startsWith('-');
    if (duty.numerator === '0' || sources.some(f => f.intensity.numerator.startsWith('-') !== negative))
      return false;
    if (sources.some(f => f.intensity.numerator === '0') && sources.some(f => !f.mayRetain || !f.count))
      return false;
    const amounts: WithdrawalFeed[] = [];
    for (const { intensity, rate, count, mayRetain } of sources) {
      const supply = count && multiplyRational(rate, count);
      if (count && !supply) {
        if (rattleOnly) throw new UnverifiedWithdrawal('supply');
        return false;
      }
      amounts.push({ intensity, supply, mayRetain });
    }
    // A free pump and a fixed pump can achieve zero surplus only if
    // the fixed amount can be used in full. Do not open a spill here.
    if (amounts.some(f => !f.supply)) for (const f of amounts) f.mayRetain = false;
    if (closedWithdrawal(amounts,duty)) return true;
    // With both metered inventories isolated and capped, every partial
    // withdrawal uses at most each outlet's full contribution. Enforce
    // the same heat equation for a proven excess instead of dropping it.
    const capped = amounts.filter((f): f is Required<WithdrawalFeed> =>
      f.mayRetain && !!f.supply && !f.supply.numerator.startsWith('-'));
    if (capped.length !== 2) return false;
    let available = num(0);
    for (const feed of capped) {
      const part = multiplyRational(feed.intensity, feed.supply);
      available = available && part && addRational(available, part);
    }
    const order = available && compareRational(duty, available);
    if (order === undefined && rattleOnly) throw new UnverifiedWithdrawal('capacity');
    return order === (negative ? -1 : 1);
  }
  function addHeat(id: string, ports: Edge[]) {
    const heat = material(id)!;
    const boundary = boundaries.get(id);
    if (heat.settlement === 'breakpoint' || incidences.has(id)
      || ports.some(e => !e.data?.thermalPending || e.data.pending || e.data.fold)) return;
    const pin = heat.externalPort;
    if (pin) {
      if (pin.mode !== 'pin' || !Number.isFinite(pin.value) || !boundary || boundary.balanceBreakpoint) return;
    } else if (boundary || !ports.some(e => e.source === id) || !ports.some(e => e.target === id)) return;
    // Inserting a heat row removes its boundary. Preserve missing source
    // evidence for the publication check instead of promoting the rounded pin.
    if (rattleOnly && boundary?.authoredLimit && !boundary.exactLimit) return;
    const duty = boundary?.exactLimit ? negateRational(boundary.exactLimit) : num(pin?.value ?? 0);
    if (!duty) return;
    const terms: Term[] = [];
    let rhs: Scalar = duty;
    let preferClosed: string | undefined;
    const complete = ports.every(edge => {
      const procId = edge.source === id ? edge.target : edge.source;
      const d = byId.get(procId);
      const driver = single(procId);
      if (!driver || d?.kind !== 'process' || d.temperatureChange?.heatMode === 'ignore'
        || d.temperatureChange?.fromCMode === 'fromHeat' || d.temperatureChange?.toCMode === 'fromHeat') return false;
      const direction = temperatureChangeProcessDirection(d.processId);
      if (direction !== 'heating' && direction !== 'cooling') return false;
      const from = incoming.get(procId), to = outlets.get(procId);
      if (from?.length !== 1 || to?.length !== 1) return false;
      const inlet = from[0].source, exit = to[0].target;
      const fluid = material(inlet)?.materialId;
      if (!fluid || material(exit)?.materialId !== fluid || incoming.get(exit)?.length !== 1
        || mixed.has(exit) || driver.recipes[0].materialFlows?.[inlet] || driver.recipes[0].materialFlows?.[exit]
        || driver.recipes[0].rates[inlet] !== -1 || driver.recipes[0].rates[exit] !== 1) return false;
      const capacity = thermalMaterial(fluid)?.specificHeatCapacity;
      const end = fixed(exit);
      if (!capacity || capacity < 0 || end == null) return false;
      const intensity = (start: number) => div(mul(num(capacity), sub(num(start), num(end))), num(1000));
      const inputs = feeds(inlet);
      const start = fixed(inlet) ?? (inputs?.every(f => f.temperature === inputs[0].temperature)
        ? inputs[0].temperature : undefined);
      if (start != null) {
        // Equal hard upper/lower bounds already fix the only flow. Preserve
        // the thermal equation's localized diagnostics on those constant rows.
        const cap = boundaries.get(inlet)?.maxImport;
        if (ports.length === 1 && cap != null && cap === boundaries.get(exit)?.minExport
          && incidences.get(inlet)?.size === 1 && incidences.get(exit)?.size === 1) return false;
        terms.push({ driver, coefficient: intensity(start) });
        return true;
      }
      if (!inputs) return false;
      if (ports.length === 1 && driver.fixedCount != null && driver.fixedCount > 0) {
        // Known *withdrawal* C, even if some inflow spills or is split off:
        // sum_i q_i (C c (T_i - T_out)/1000 - Q) = 0.
        const count = driver.exactFixedCount ?? num(driver.fixedCount);
        rhs = num(0);
        for (const feed of inputs) terms.push({ driver: feed.driver,
          coefficient: mul(feed.rate, sub(mul(count, intensity(feed.temperature)), duty)) });
        return true;
      }
      // Replacing the withdrawal by total inflow requires a hard, exclusive
      // material balance. An ordinary internal node can open a solver spill.
      if (!closed.has(inlet) || boundaries.has(inlet)
        || incidences.get(inlet)?.size !== inputs.length + 1) {
        if (ports.length === 1 && driver.fixedCount == null && driver.capCount == null &&
            !driver.edgePriority && isolatedWithdrawal(inlet, exit, inputs, duty, intensity)) {
          preferClosed = inlet;
          for (const feed of inputs) terms.push({driver:feed.driver,
            coefficient:mul(feed.rate,intensity(feed.temperature))});
          return true;
        }
        // Known inlet rates fix the intensive property, even if the amount
        // taken from the pool is free. An upstream pump count cannot stand in
        // for the actual stream-inlet driver in this calculation.
        let mass: Scalar = num(0), energy: Scalar = num(0);
        for (const feed of inputs) {
          if (feed.driver.fixedCount == null) return false;
          const amount = mul(feed.rate, feed.driver.exactFixedCount ?? num(feed.driver.fixedCount));
          const contribution = mul(amount, intensity(feed.temperature));
          if (!amount || !contribution || !mass || !energy) return false;
          mass = addRational(mass, amount);
          energy = addRational(energy, contribution);
        }
        terms.push({ driver, coefficient: div(energy, mass) });
        return true;
      }
      for (const feed of inputs) terms.push({ driver: feed.driver,
        coefficient: mul(feed.rate, intensity(feed.temperature)) });
      return true;
    });
    if (complete) insert('heat', id, ports, terms, rhs, preferClosed);
  }
  for (const [id, ports] of byHeat) project(id, () => addHeat(id, ports), ports);
  if (rows.length) graph.strictClosedMaterials = [...closed];
  return rows;
}
