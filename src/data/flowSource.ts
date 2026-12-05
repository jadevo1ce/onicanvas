import type { FlowValueSource } from '../types';
import {
  divideRational,
  multiplyRational,
  rationalFromNumber,
  type SourceRational,
} from '../explain/core/rational';
import { flowToGs, flowUnitOf, foodCaloriesPerKgOf, plants } from './database';
import { catalogCountedItemMassKg } from './itemUnitModel';
import { isLiveCritter, liveMassOf } from './liveCritter';

const CYCLE_SECONDS: SourceRational = { numerator: '600', denominator: '1' };
const GRAMS_PER_KILOGRAM: SourceRational = { numerator: '1000', denominator: '1' };
const PERCENT: SourceRational = { numerator: '100', denominator: '1' };
// The database also imports UI/source-graph helpers during initialization. Read
// this derived table only after a caller actually needs a growth conversion.
let maturitySeconds: Map<string, number> | undefined;
function maturitySecondsOf(materialId: string): number | undefined {
  maturitySeconds ??= new Map(plants.map((plant) => [plant.id, plant.produces?.cropDuration_s ?? 0]));
  return maturitySeconds.get(materialId);
}

const cycleMassToRate = (mass: SourceRational | undefined): SourceRational | undefined => {
  const grams = mass && multiplyRational(mass, GRAMS_PER_KILOGRAM);
  return grams && divideRational(grams, CYCLE_SECONDS);
};

/**
 * Replays the original display input and declared unit formula. Never infers a
 * decimal/fraction from an already converted rate or trusts an imported ratio.
 * A changed material, unit, value, or unsupported schema invalidates the source.
 */
export function flowSourceRational(
  materialId: string | undefined,
  value: number,
  source: unknown,
): SourceRational | undefined {
  if (!materialId || !Number.isFinite(value) || source == null || typeof source !== 'object') return undefined;
  const candidate = source as Partial<FlowValueSource>;
  if (candidate.schemaVersion !== 1 || candidate.materialId !== materialId
    || candidate.unit !== flowUnitOf(materialId)
    || typeof candidate.displayValue !== 'number' || !Number.isFinite(candidate.displayValue)
    || flowToGs(materialId, candidate.displayValue) !== value) return undefined;
  const display = rationalFromNumber(candidate.displayValue);
  if (!display) return undefined;
  switch (candidate.unit) {
    case 'distance': return divideRational(display, CYCLE_SECONDS);
    case 'g': return divideRational(display, CYCLE_SECONDS);
    case 'count': {
      const mass = rationalFromNumber(catalogCountedItemMassKg(materialId)
        ?? (isLiveCritter(materialId) ? liveMassOf(materialId) : 1));
      return mass && cycleMassToRate(multiplyRational(display, mass));
    }
    case 'kcal': {
      if (materialId === 'Food') return cycleMassToRate(display);
      const calories = foodCaloriesPerKgOf(materialId);
      const density = calories == null ? undefined : rationalFromNumber(calories);
      return density && cycleMassToRate(divideRational(display, density));
    }
    case 'growth': {
      // Keep the original crop duration fact; do not rationalize duration / 600.
      const seconds = maturitySecondsOf(materialId);
      const duration = seconds != null && seconds > 0 ? rationalFromNumber(seconds) : undefined;
      const cycles = duration && divideRational(duration, CYCLE_SECONDS);
      const proportion = divideRational(display, PERCENT);
      return cycles && proportion && cycleMassToRate(multiplyRational(proportion, cycles));
    }
    default: return cycleMassToRate(display); // kg, kJ/cycle and MDTU/cycle.
  }
}

/** Retains flowToGs's numeric contract and records the new input's source facts. */
export function flowToGsWithSource(materialId: string, displayValue: number): {
  value: number;
  source: FlowValueSource;
  exactValue?: SourceRational;
} {
  const value = flowToGs(materialId, displayValue);
  const source: FlowValueSource = { schemaVersion: 1, materialId, unit: flowUnitOf(materialId), displayValue };
  return { value, source, exactValue: flowSourceRational(materialId, value, source) };
}
