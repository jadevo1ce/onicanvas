import type { DuplicantConfig, DuplicantTraitId, ProcessNodeData } from '../types';

export const DUPLICANT_TRAITS = [
  { id: 'DiversLung', airDeltaGs: -25 },
  { id: 'MouthBreather', airDeltaGs: 100 },
  { id: 'DeeperDiversLungs', airDeltaGs: -50 },
  { id: 'CalorieBurner', airDeltaGs: 0 },
  { id: 'Flatulence', airDeltaGs: 0 },
] as const satisfies readonly { id: DuplicantTraitId; airDeltaGs: number }[];

export const BOTTOMLESS_STOMACH_KCAL_PER_CYCLE = 500;
// Build 744825: Flatulence emits 100 g, waits Normal(30,1) clamped to
// [10,40] seconds, then spends 3 seconds in the emission state. The clipping
// correction to the 30-second expectation is below floating-point precision.
export const FLATULENCE_MEAN_GS = 100 / 33;

export function fixedDuplicantPopulation(data: Pick<ProcessNodeData, 'count' | 'pinned'>): number | undefined {
  return data.pinned === true && Number.isSafeInteger(data.count) && data.count! > 0
    ? data.count : undefined;
}

export function normalizeDuplicantTraitCounts(value: unknown): Partial<Record<DuplicantTraitId, number>> {
  const input = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  return Object.fromEntries(DUPLICANT_TRAITS.flatMap(({ id }) => {
    const count = input[id];
    // Explicit zeros retain an enabled, empty trait module without adding effects.
    return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? [[id, count]] : [];
  }));
}

export function duplicantTraitStats(config?: Pick<DuplicantConfig, 'traitCounts'>, fixedPopulation?: number) {
  const counts = normalizeDuplicantTraitCounts(config?.traitCounts);
  const population = Number.isSafeInteger(fixedPopulation) && fixedPopulation! > 0 ? fixedPopulation : undefined;
  const configured = Object.keys(counts).length > 0;
  const overPopulation = population != null && Object.values(counts).some((count) => count! > population);
  const incompatible = population != null && (counts.DiversLung ?? 0) + (counts.MouthBreather ?? 0) > population;
  const active = population != null && !overPopulation && !incompatible;
  const fraction = (id: DuplicantTraitId) => active ? (counts[id] ?? 0) / population! : 0;
  return Object.freeze({
    counts, population, configured, active, overPopulation, incompatible,
    airDeltaGs: DUPLICANT_TRAITS.reduce((sum, trait) => sum + trait.airDeltaGs * fraction(trait.id), 0),
    extraKcalPerCycle: BOTTOMLESS_STOMACH_KCAL_PER_CYCLE * fraction('CalorieBurner'),
    naturalGasGs: FLATULENCE_MEAN_GS * fraction('Flatulence'),
    bottomlessFraction: fraction('CalorieBurner'),
  });
}

export function duplicantCaloriesPerCycle(base: number, multiplier: number, config?: DuplicantConfig, population?: number): number {
  return multiplier > 0 ? base * multiplier + duplicantTraitStats(config, population).extraKcalPerCycle : 0;
}

/** Average dining events across the two hunger groups; clamp each group before averaging. */
export function duplicantGarnishCalorieMultiplier(multiplier: number, config?: DuplicantConfig, population?: number): number {
  if (!(multiplier > 0)) return 0;
  const fraction = duplicantTraitStats(config, population).bottomlessFraction;
  return (1 - fraction) * Math.min(1, multiplier) + fraction * Math.min(1, multiplier + 0.5);
}
