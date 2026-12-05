export type NumericRoundingMode = 'nearest' | 'floor' | 'ceil';

/** Decimal rounding shared by labels, formula traces, and declared planning precision. */
export function roundNumber(
  value: number,
  digits: number,
  mode: NumericRoundingMode = 'nearest',
): number {
  const factor = 10 ** digits;
  const scaled = value * factor;
  if (mode === 'floor') return Math.floor(scaled) / factor;
  if (mode === 'ceil') return Math.ceil(scaled) / factor;
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4;
  return Math.round(scaled + tolerance) / factor;
}
