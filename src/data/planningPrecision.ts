import { roundNumber } from '../utils/numberRounding';

/** Planning policy, not a claim that the game's original float was exact. */
export const PLANNING_SIGNIFICANT_DIGITS = 7;
export const PLANNING_PRECISION_LABEL = `规划精度：每周期用量保留${PLANNING_SIGNIFICANT_DIGITS}位有效数字`;

/**
 * Normalize catalog mass rates in kg/cycle before applying gameplay multipliers.
 * Never use this on user constraints, integer counts, or final solver residuals.
 * Keeping significant digits (rather than a fixed decimal step) preserves tiny
 * flows. Raw catalog JSON remains untouched and is retained in formula evidence.
 */
export function planningMassRate(rawRateGs: number): Readonly<{
  rateGs: number;
  amountPerCycleKg: number;
  roundingDigits: number;
}> {
  const cycleKg = rawRateGs * (600 / 1000);
  const roundingDigits = cycleKg === 0 ? 0
    : PLANNING_SIGNIFICANT_DIGITS - 1 - Math.floor(Math.log10(Math.abs(cycleKg)));
  if (!Number.isFinite(rawRateGs) || (rawRateGs !== 0 && cycleKg === 0)
    || !Number.isInteger(roundingDigits) || Math.abs(roundingDigits) > 300) {
    throw new Error('Catalog mass rate exceeds the supported planning precision range');
  }
  const amountPerCycleKg = roundNumber(cycleKg, roundingDigits);
  return { rateGs: amountPerCycleKg * (1000 / 600), amountPerCycleKg, roundingDigits };
}
