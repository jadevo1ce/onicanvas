import { quantities, type SourceRational } from 'rattle-flow-engine';
import { replaySourceQuantity } from '../sourceFormula';
import { evaluateProcessCalculation } from '../../providers/registry';
import { plants } from '../../../data/database';
import {
  FOREST_TREE_BRANCH_GROWTH_CYCLES, VINE_BRANCH_GROWTH_CYCLES,
  OXY_CORAL_LIME_SECONDS_PER_KG, OXY_CORAL_SALT_WATER_SECONDS_PER_KG,
  CRITTER_TRAP_HYDROGEN_SECONDS_PER_KG, CRITTER_TRAP_WATER_SECONDS_PER_KG,
  isForestTreePlant, isOxyCoralPlant, isVineMotherPlant, plantNaturalDropWaitCycles, plantPorts,
  type PlantConfig, type PlantPort, type PlantPortCalculation, type PlantPorts,
} from '../../../data/plantModel';
import { processById } from '../../../data/processes';

const addRational = quantities.addRational;
const divideRational = quantities.divideRational;
const multiplyRational = quantities.multiplyRational;
const rationalApproximation = quantities.rationalApproximation;
const fact = quantities.rationalFromNumber;

type Rate = SourceRational | undefined;
type Port = Pick<PlantPort, 'materialId' | 'rate'>;
const mul = (a: Rate, b: Rate): Rate => a && b && multiplyRational(a, b);
const div = (a: Rate, b: Rate): Rate => a && b && divideRational(a, b);
const add = (a: Rate, b: Rate): Rate => a && b && addRational(a, b);
const duration = (id: string): number => plants.find(p => p.id === id)?.produces?.cropDuration_s;

// The direct-rate provider has already divided 1 kg by its consumption time.
// Replaying the rounded g/s as a fact would make 5 kg of lime per cycle
// strictly larger than the same amount produced by a parrotfish.
// Likewise twelve digesting traps supply exactly five hydrogen generators.
function perKilogram(port: PlantPort, source: SourceRational, seconds: number): Rate {
  const calc = port.calculation;
  if (!seconds || calc.kind !== 'direct-rate' || calc.source !== 'game-data'
    || calc.unitId !== 'g/second/process' || calc.rate !== 1000 / seconds || port.rate !== calc.rate) return;
  const direct = fact(calc.rate);
  if (!direct || direct.numerator !== source.numerator || direct.denominator !== source.denominator) return;
  return div(fact(1000), fact(seconds));
}

function growthSpeed(calc: Extract<PlantPortCalculation, { kind: 'branch-harvest-output' | 'harvest-output' }>) {
  const boost = add(add(fact(calc.baseGrowthMultiplier), fact(calc.farmStationGrowthBonus)),
    fact(calc.pollinationGrowthBonus));
  const speed = mul(boost, fact(calc.wildGrowthMultiplier));
  return calc.kind === 'harvest-output'
    ? div(mul(speed, fact(calc.productiveFraction)), fact(calc.maturityTimeMultiplier)) : speed;
}

// The provider treats some derived frequencies as numeric facts. Replace
// only that factor in the replayed product, retaining its original units,
// multipliers and yields. The duration comes directly from the plant model.
function withDuration(
  id: string, config: PlantConfig, port: PlantPort, meta: PlantPorts['meta'], source: SourceRational,
): Rate {
  let calc = port.calculation;
  if (calc.kind === 'parallel-sum') {
    // Apply a common factor only when every component uses it.
    const first = calc.terms[0];
    if (first?.kind === 'harvest-output' && calc.terms.every(term => term.kind === 'harvest-output'
      && term.baseHarvestsPerCycle === first.baseHarvestsPerCycle)) calc = first;
    else if (first?.kind === 'event-rate' && calc.terms.every(term => term.kind === 'event-rate'
      && term.eventsPerCycle === first.eventsPerCycle)) calc = first;
    else return source;
  }
  const cycles = isForestTreePlant(id) ? FOREST_TREE_BRANCH_GROWTH_CYCLES
    : isVineMotherPlant(id) ? VINE_BRANCH_GROWTH_CYCLES : undefined;
  if (calc.kind === 'branch-harvest-output') {
    if (!cycles || calc.baseBranchEventsPerCycle !== 1 / cycles) return;
    return div(source, mul(fact(calc.baseBranchEventsPerCycle), fact(cycles)));
  }
  if (calc.kind === 'event-rate' && cycles) {
    // Natural drops use the same growth factors as harvesting. Mature
    // waiting time is added once per event and receives no speed bonus.
    const manual = plantPorts(id, { ...config, harvestMode: 'manual' });
    const branch = manual.outputs[0]?.calculation;
    if (branch?.kind !== 'branch-harvest-output') return;
    const period = add(div(fact(cycles), growthSpeed(branch)), fact(plantNaturalDropWaitCycles(id, config)));
    const frequency = div(fact(branch.branchCount), period);
    return mul(div(source, fact(calc.eventsPerCycle)), frequency);
  }
  if (calc.kind === 'harvest-output') {
    const seconds = duration(id);
    if (!(seconds > 0) || calc.baseHarvestsPerCycle !== 600 / seconds) return;
    const perEvent = div(source, fact(calc.baseHarvestsPerCycle));
    // Growth output uses the duration in cycles as its amount per event.
    // This factor cancels the reciprocal duration before either is rounded.
    if (config.output === 'growth' && port.materialId === id && calc.baseAmountPerHarvestKg === seconds / 600) {
      return div(perEvent, fact(calc.baseAmountPerHarvestKg));
    }
    return mul(perEvent, div(fact(600), fact(seconds)));
  }
  if (calc.kind === 'event-rate' && meta.seaTree && meta.seaTreeBranches && meta.harvestCycleCycles) {
    const frequency = div(fact(meta.seaTreeBranches), fact(meta.harvestCycleCycles));
    return mul(div(source, fact(calc.eventsPerCycle)), frequency);
  }
  if (calc.kind === 'event-rate' && meta.harvestMode === 'natural' && calc.eventsPerCycle === meta.harvestPerCycle) {
    // Ordinary crops expose the original growth factors on their growth port.
    // No such port means a specialized lifecycle, so keep its native replay.
    const growth = plantPorts(id, { ...config, output: 'growth' }).outputs.find(p => p.materialId === id)?.calculation;
    if (growth?.kind !== 'harvest-output') return source;
    const seconds = duration(id);
    if (!(seconds > 0) || growth.baseHarvestsPerCycle !== 600 / seconds) return;
    const period = add(div(div(fact(seconds), fact(600)), growthSpeed(growth)), fact(plantNaturalDropWaitCycles(id, config)));
    return div(div(source, fact(calc.eventsPerCycle)), period);
  }
  return source;
}

// Recheck against the current model, including factors that could change
// without changing the displayed rate. Recursion is bounded by the model.
function sameFacts(expected: unknown, actual: unknown): boolean {
  if (Object.is(expected, actual)) return true;
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object'
    || Array.isArray(expected) !== Array.isArray(actual)) return false;
  const keys = Object.keys(expected);
  return keys.length === Object.keys(actual).length
    && keys.every(key => Object.hasOwn(actual, key)
      && sameFacts((expected as Record<string, unknown>)[key], (actual as Record<string, unknown>)[key]));
}

/** Unsigned source values keyed by the very ports used by the bridge.
 * Shared ports in irrigation recipes keep their identity. Missing evidence
 * leaves that port on the ordinary numeric path. */
export function plantSourceRates(
  plantId: string, config: PlantConfig, ports: PlantPorts,
): ReadonlyMap<Port, SourceRational> {
  const result = new Map<Port, SourceRational>();
  const process = processById.get(`p:${plantId}`);
  if (!process || process.kind !== 'plant' || process.entityId !== plantId) return result;
  const bundle = evaluateProcessCalculation(process, { plant: config });
  const expected = plantPorts(plantId, config);
  const evidence = new Map(bundle.visiblePorts.map(port => [port.portKey, port]));
  for (const direction of ['input', 'output'] as const) {
    const side = direction === 'input' ? 'inputs' : 'outputs';
    for (const [index, port] of ports[side].entries()) {
      const canonical = expected[side][index];
      if (!canonical || canonical.materialId !== port.materialId || !Object.is(port.rate, canonical.rate)
        || !sameFacts(canonical.calculation, port.calculation)) continue;
      const explained = evidence.get(`plant/${direction}/${port.materialId}/material/${index}`);
      if (!explained || explained.direction !== direction || explained.materialId !== port.materialId) continue;
      const source = replaySourceQuantity(explained.solverCoefficient, bundle.evidence);
      if (!source) continue;
      const seconds = direction === 'input' && isOxyCoralPlant(plantId) && !config.wild
        ? port.materialId === 'Lime' ? OXY_CORAL_LIME_SECONDS_PER_KG
          : port.materialId === 'SaltWater' ? OXY_CORAL_SALT_WATER_SECONDS_PER_KG : undefined
        : plantId === 'CritterTrapPlant'
          ? direction === 'output' && port.materialId === 'Hydrogen' ? CRITTER_TRAP_HYDROGEN_SECONDS_PER_KG
            : direction === 'input' && port.materialId === 'DirtyWater' && !config.wild ? CRITTER_TRAP_WATER_SECONDS_PER_KG : undefined
          : undefined;
      const value = seconds ? perKilogram(canonical, source.value, seconds)
        : withDuration(plantId, config, canonical, expected.meta, source.value);
      const approx = value && rationalApproximation(value);
      if (!value || approx == null || !Number.isFinite(port.rate)
        || Math.abs(approx - port.rate) > 512 * Number.EPSILON * Math.max(1, Math.abs(port.rate))) continue;
      result.set(port, value);
    }
  }
  return result;
}
