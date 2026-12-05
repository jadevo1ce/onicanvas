import {
  rationalFromNumber,
  rationalGcd,
  rationalParts,
  rationalApproximation,
  type SourceRational,
} from '../../explain/core/rational';

export type { SourceRational } from '../../explain/core/rational';

const MAX_TERMS = 512;
const MAX_INTERMEDIATE = 1n << 4096n;
// Integer exactness alone is insufficient for the floating simplex. Bound both
// absolute row magnitude and amplification; large unsupported rows stay unknown.
const MAX_COEFFICIENT = 1_000_000_000n;
const MAX_AMPLIFICATION = 10_000;
const abs = (value: bigint) => value < 0n ? -value : value;

/**
 * Compile a complete source-derived material equation to exact integer doubles.
 * `sourceTerms` must enumerate every recipe coefficient in this row, including
 * undefined when its source cannot be replayed. Other columns are structural LP
 * terms (such as +/-1 for external flow), retained as their original doubles.
 * RHS remains the original number unless its original-unit source is supplied.
 * A source RHS must be provided by a verified conversion, never guessed from
 * the rounded g/s value of a saved pin.
 */
export function integerizeSourceEquation(
  row: readonly number[],
  rhs: number,
  sourceTerms: ReadonlyMap<number, SourceRational | undefined>,
  sourceRhs?: SourceRational,
): { row: number[]; rhs: number } | undefined {
  if (row.length > MAX_TERMS || (sourceTerms.size === 0 && sourceRhs == null) || !Number.isFinite(rhs)
    || row.some((value) => !Number.isFinite(value))) return undefined;
  if (sourceRhs != null) {
    const sourceValue = rationalApproximation(sourceRhs);
    if (sourceValue == null || Math.abs(sourceValue - rhs)
      > 512 * Number.EPSILON * Math.max(1, Math.abs(rhs))) return undefined;
  }
  for (const [index, value] of sourceTerms) {
    if (!Number.isInteger(index) || index < 0 || index >= row.length || value == null) return undefined;
    const sourceValue = rationalApproximation(value);
    // Reject stale/mis-mapped metadata. This only admits/rejects a complete
    // source proof; the equation itself is never rounded within this guard.
    if (sourceValue == null || Math.abs(sourceValue - row[index])
      > 512 * Number.EPSILON * Math.max(1, Math.abs(row[index]))) return undefined;
  }
  const values = [...row.map((value, index) => sourceTerms.has(index)
    ? sourceTerms.get(index) : rationalFromNumber(value)), sourceRhs ?? rationalFromNumber(rhs)];
  const parsed = values.map((value) => value && rationalParts(value));
  if (parsed.some((value) => value == null)) return undefined;
  let commonDenominator = 1n;
  for (const value of parsed) {
    const common = rationalGcd(commonDenominator, value!.denominator);
    if (common == null) return undefined;
    commonDenominator = commonDenominator / common * value!.denominator;
    if (commonDenominator >= MAX_INTERMEDIATE) return undefined;
  }
  const integers = parsed.map((value) => value!.numerator * (commonDenominator / value!.denominator));
  if (integers.some((value) => abs(value) >= MAX_INTERMEDIATE)) return undefined;
  let commonFactor = 0n;
  for (const value of integers) {
    const factor = rationalGcd(commonFactor, value);
    if (factor == null) return undefined;
    commonFactor = factor;
  }
  if (commonFactor === 0n) commonFactor = 1n;
  const reduced = integers.map((value) => value / commonFactor);
  if (reduced.some((value) => abs(value) > MAX_COEFFICIENT)) return undefined;
  // Safe integers are exactly representable, so lpMin's existing IEEE contract
  // certifies precisely this source equation, without accepting a residual.
  const numbers = reduced.map(Number);
  const originalMagnitude = Math.max(Math.abs(rhs), ...row.map(Math.abs));
  const compiledMagnitude = Math.max(...numbers.map(Math.abs));
  if (compiledMagnitude > MAX_AMPLIFICATION * Math.max(originalMagnitude, Number.MIN_VALUE)) return undefined;
  return { row: numbers.slice(0, row.length), rhs: numbers[row.length] };
}
