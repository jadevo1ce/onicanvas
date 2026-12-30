import {
  type Recipe, decimalSource, isUnavailable as isLegacySolveBlocked, strictExecution as rattleOnly,
  withVerification as withSolverScope, checkedQuantities, type SourceRational,
} from 'rattle-flow-engine';
import { transitionForProcessId } from '../../../data/heatModel';

const rationalFromIntegers = checkedQuantities.rationalFromIntegers;
const subtractRational = checkedQuantities.subtractRational;

// Projection runs before partitioning. Keep a refusal local to this
// recipe and require both fractions before publishing either output.
function shares(fraction: number) {
  try {
    return withSolverScope(() => {
      const secondary = decimalSource(fraction, true);
      const one = rationalFromIntegers(1n);
      const primary = one && secondary && subtractRational(one, secondary);
      if (primary && secondary) return { primary, secondary };
    });
  } catch (error) {
    if (!isLegacySolveBlocked(error)) throw error;
  }
}

/** A catalog mass split has one authored decimal. Derive both products
 * before rounding, even if a connected legacy pin has only an IEEE value.
 * Never infer a fraction from a displayed rate or an aggregate port. */
export function attachPhaseShares(
  processId: string,
  recipe: Recipe,
  resolveOutput: (materialId: string) => string | undefined,
): void {
  if (!processId.startsWith('t:')) return;
  const phase = transitionForProcessId(processId);
  const fraction = phase?.secondaryFraction;
  if (phase?.kind !== 'phase' || phase.itemSource || phase.outputRates || !phase.secondaryId ||
      fraction == null || !(fraction > 0 && fraction < 1)) return;
  const a = resolveOutput(phase.toId), b = resolveOutput(phase.secondaryId);
  if (a === b) return;

  // Match only isolated catalog ports against their existing numeric rates.
  const matches = (node: string, rate: number) =>
    recipe.rates[node] === rate && !recipe.materialFlows?.[node]?.input;
  const keepA = a && matches(a, 1 - fraction);
  const keepB = b && matches(b, fraction);
  if (!keepA && !keepB) return;
  const pair = shares(fraction);
  if (!pair) {
    if (rattleOnly) recipe.sourceRateUnavailable = true;
    return;
  }
  const mass: Record<string, SourceRational> = {};
  if (keepA) mass[a] = pair.primary;
  if (keepB) mass[b] = pair.secondary;
  const outputs = Object.keys(mass);
  if (!outputs.length) return;
  recipe.phaseOutputs = outputs;
  recipe.exactRates = { ...recipe.exactRates, ...mass };
  if (recipe.projectionRates) recipe.projectionRates = { ...recipe.projectionRates, ...mass };
}
