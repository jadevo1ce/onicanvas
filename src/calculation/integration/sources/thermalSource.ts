import { quantities, type SourceRational } from 'rattle-flow-engine';
import {
  replaySourceQuantity, replayThermalSourceQuantity, type SourceFormulaCoefficient,
} from '../sourceFormula';
import { evaluateProcessCalculation } from '../../providers/registry';
import type { TemperatureChangeCalculationProviderConfig } from '../../providers/temperatureChange';
import type { ThermalTransitionCalculationProviderConfig } from '../../providers/thermalTransition';
import type { CalculatedQuantity, ExplainedPort, ProcessCalculationBundle } from '../../runtime';
import {
  specificHeatCapacityOf, temperatureChangeNodePorts, transitionNodePorts,
  transitionThermalMaterialId, type TemperatureStep,
} from '../../../data/heatModel';
import { processById, type Process } from '../../../data/processes';
import type { CalculationTrace } from '../../../explain/core/model';

const addRational = quantities.addRational;
const compareRational = quantities.compareRational;
const divideRational = quantities.divideRational;
const multiplyRational = quantities.multiplyRational;
const rationalFromNumber = quantities.rationalFromNumber;
const subtractRational = quantities.subtractRational;

type Field = 'fromC' | 'toC' | 'phaseC';
export type ThermalFormula = Readonly<{
  processId: string;
  materialId: string;
  flow: CalculatedQuantity;
  input: CalculatedQuantity;
  output: CalculatedQuantity;
  outputField: 'phaseC' | 'toC';
  heat: CalculatedQuantity;
  direction: ExplainedPort['direction'];
  trace: CalculationTrace;
  missing: readonly Field[];
  solver: readonly Field[];
  missingMetricIds: readonly string[];
  missingSpecificHeat: boolean;
}>;
type BoundFormula = { formula: ThermalFormula; bundle: ProcessCalculationBundle; port: ExplainedPort };
export type ThermalSource =
  | { kind: 'invalid' }
  | (BoundFormula & { kind: 'pending' | 'basis' })
  | (BoundFormula & { kind: 'coefficient'; source: SourceFormulaCoefficient });
const invalid = Object.freeze({ kind: 'invalid' as const });
const heatUnit = 'kDTU/second/process';

// Sign belongs to the port. A positive magnitude is derived from the mass
// flow (g/s), the catalog specific heat (kDTU/kg/°C) and the two temperatures.
function sensible(
  direction: ExplainedPort['direction'], flowGs: number, capacity: number,
  from: SourceRational | undefined, to: SourceRational | undefined,
) {
  if (!from || !to || !(capacity > 0) || !(flowGs > 0)) return;
  const difference = direction === 'input' ? subtractRational(to, from) : subtractRational(from, to);
  const flow = rationalFromNumber(flowGs), shc = rationalFromNumber(capacity);
  const product = flow && shc && multiplyRational(flow, shc);
  const heat = product && difference && multiplyRational(product, difference);
  return heat && divideRational(heat, rationalFromNumber(1000)!);
}

function segmentedHeat(direction: ExplainedPort['direction'], steps: readonly TemperatureStep[]) {
  let total = rationalFromNumber(0);
  for (const step of steps) {
    const heat = sensible(direction, step.flowGs, step.specificHeatCapacity,
      rationalFromNumber(step.fromC), rationalFromNumber(step.toC));
    if (!total || !heat || BigInt(heat.numerator) < 0n) return;
    total = addRational(total, heat);
  }
  return total;
}

/** Preserve the actual variable bindings on unfinished Heat relations. The
 * model's pending 0 and inverse-solve basis 1 are never physical rates. */
export function classifyThermalSource(
  process: Process, bundle: ProcessCalculationBundle, port: ExplainedPort,
): ThermalSource {
  const transition = bundle.providerId === 'thermal-transition' && bundle.providerVersion === 2;
  const change = bundle.providerId === 'temperature-change' && bundle.providerVersion === 3;
  if ((!transition && !change) || processById.get(process.id) !== process
    || process.calculation.providerId !== bundle.providerId || port.role !== 'heat' || port.materialId !== 'Heat'
    || !bundle.recipes.some(recipe => recipe.ports.includes(port))) return invalid;
  try {
    const q = port.solverCoefficient;
    const evidence = bundle.evidence.evidence(q.evidenceKey);
    if (evidence.kind !== 'formula' || evidence.coverage.mode !== 'native' || evidence.trace.coverage.mode !== 'native'
      || evidence.key !== q.key || evidence.trace.metricId !== q.key || evidence.trace.result !== q.exact
      || bundle.metrics[q.key] !== q || evidence.trace.coverage.level !== evidence.coverage.level) return invalid;

    const phase = transition ? bundle.normalizedConfig as ThermalTransitionCalculationProviderConfig : undefined;
    const temperature = change ? bundle.normalizedConfig as TemperatureChangeCalculationProviderConfig : undefined;
    if (phase && phase.processId !== process.id) return invalid;
    const plan = phase ? transitionNodePorts(process, phase.transition)
      : temperatureChangeNodePorts(temperature!.temperatureChange, process.id);
    const modelPort = (port.direction === 'input' ? plan.inputs : plan.outputs).find(p => p.materialId === 'Heat');
    if (!modelPort || !q.key.startsWith(`${bundle.providerId}.heat.${port.direction}.`)) return invalid;
    const { config } = plan.meta;
    const materialId = 'materialId' in config ? config.materialId
      : transitionThermalMaterialId(process.id) ?? process.inputs[0].materialId;
    const flow = bundle.metrics[transition ? 'thermal-transition.port.input.material.rate' : 'temperature-change.material.input-rate'];
    if (flow.exact.kind !== 'quantity' || flow.exact.unit.id !== 'g/second/process' || flow.exact.value !== 1) return invalid;
    const input = bundle.metrics[transition ? 'thermal-transition.temperature.input.result' : 'temperature-change.temperature.input'];
    const output = transition
      ? bundle.metrics['thermal-transition.temperature.phase.result'] ?? bundle.metrics['thermal-transition.temperature.phase.default']
      : bundle.metrics['temperature-change.temperature.output'];
    const outputField = transition ? 'phaseC' : 'toC';
    const solver: Field[] = [], missing: Field[] = [];
    if (config.fromCMode === 'fromHeat') solver.push('fromC');
    if (('phaseCMode' in config ? config.phaseCMode : config.toCMode) === 'fromHeat') solver.push(outputField);
    if (input.exact.kind === 'unknown') missing.push('fromC');
    else if (input.exact.value !== config.fromC || input.exact.unit.id !== 'celsius') return invalid;
    if (output.exact.kind === 'unknown') missing.push(outputField);
    else if (output.exact.value !== ('phaseC' in config ? config.phaseC : config.toC)
      || output.exact.unit.id !== 'celsius') return invalid;
    const formula: ThermalFormula = Object.freeze({
      processId: process.id, materialId, flow, input, output, outputField, heat: q,
      direction: port.direction, trace: evidence.trace,
      missing: Object.freeze(missing), solver: Object.freeze(solver),
      missingSpecificHeat: bundle.metrics['thermal-transition.heat.specific-capacity']?.exact.kind === 'unknown',
      missingMetricIds: Object.freeze([...(evidence.coverage.missingMetricIds ?? [])]),
    });
    if (q.exact.kind === 'unknown') {
      if (q.exact.unitId !== heatUnit || evidence.coverage.level !== 'partial' || !modelPort.pending
        || modelPort.rate !== 0 || !formula.missingMetricIds.length || (!missing.length && !formula.missingSpecificHeat)) return invalid;
      return { kind: 'pending', formula, bundle, port };
    }
    if (evidence.coverage.level !== 'full' || q.exact.unit.id !== heatUnit
      || !Number.isFinite(q.exact.value) || missing.length || formula.missingSpecificHeat) return invalid;
    if (modelPort.pending || solver.length) {
      if (!change || !solver.length || !modelPort.pending || modelPort.rate !== 1 || q.exact.value !== 1
        || q.key !== `temperature-change.heat.${port.direction}.solver-basis`) return invalid;
      return { kind: 'basis', formula, bundle, port };
    }

    // Apply the public model's admission threshold to its original rate.
    // Certificate arithmetic below is exact and never uses a rounded delta.
    if (!(modelPort.rate > 1e-9) || !Number.isFinite(modelPort.rate)) return invalid;
    const segments = 'plan' in plan.meta && plan.meta.plan.phaseChanged
      ? plan.meta.plan.steps.filter((step): step is TemperatureStep => step.kind === 'temperature') : undefined;
    const source = replayThermalSourceQuantity(q, bundle.evidence, segments);
    if (!source) return invalid;
    const expected = segments ? segmentedHeat(port.direction, segments)
      : sensible(port.direction, flow.exact.value, specificHeatCapacityOf(materialId),
        replaySourceQuantity(input, bundle.evidence)?.value, replaySourceQuantity(output, bundle.evidence)?.value);
    if (!expected || BigInt(expected.numerator) <= 0n || compareRational(source.value, expected) !== 0) return invalid;
    return { kind: 'coefficient', formula, source, bundle, port };
  } catch {
    // Stale identities and incomplete projectors are not evidence.
    return invalid;
  }
}

/** Preview a new, explicitly manual setting for an unresolved temperature.
 * Preserve every known input. Never promote a graph solver result to a fact.
 * Re-evaluate the real provider because the Heat port can disappear, change
 * direction or split into several sensible-heat segments. */
export function resolveThermalSource(
  process: Process, bundle: ProcessCalculationBundle, port: ExplainedPort, manual: Partial<Record<Field, number>>,
): ThermalSource | { kind: 'inactive'; reason: 'zero-or-threshold' | 'missing-specific-heat' } {
  const current = classifyThermalSource(process, bundle, port);
  if ((current.kind !== 'pending' && current.kind !== 'basis') || !manual || typeof manual !== 'object') return invalid;
  const { formula } = current;
  const allowed = new Set([...formula.missing, ...formula.solver]);
  const fields = Object.keys(manual) as Field[];
  if (!fields.length || fields.some(key => !allowed.has(key) || !Number.isFinite(manual[key]))) return invalid;
  const patch = Object.fromEntries(fields.flatMap(key => [[key, manual[key]], [key + 'Mode', 'manual']]));
  try {
    const setting = bundle.providerId === 'thermal-transition'
      ? { transition: { ...(bundle.normalizedConfig as ThermalTransitionCalculationProviderConfig).transition, ...patch } }
      : { temperatureChange: { ...(bundle.normalizedConfig as TemperatureChangeCalculationProviderConfig).temperatureChange, ...patch } };
    const next = evaluateProcessCalculation(process, setting);
    const heat = next.recipes[0]?.ports.find(p => p.materialId === 'Heat');
    if (!heat) return { kind: 'inactive', reason: formula.missingSpecificHeat ? 'missing-specific-heat' : 'zero-or-threshold' };
    return classifyThermalSource(process, next, heat);
  } catch {
    return invalid;
  }
}
