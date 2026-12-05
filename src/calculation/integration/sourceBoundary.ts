import {
  addRational,
  compareRational,
  multiplyRational,
  rationalFromIntegers,
  rationalFromNumber,
  rationalParts,
  type SourceRational,
} from '../../explain/core/rational';
import { integerizeSourceEquation } from './sourceRational';

export type SourceBoundaryEncoding =
  | { kind: 'direct'; row: [number, number, number]; rhs: number }
  | { kind: 'factored'; factor: number; sign: 1 | -1; parts: number[] };

const MAX_FACTOR = 10_000n;
const MAX_PARTS = 4;
const CHUNK_BITS = 53;
const CHUNK_MASK = (1n << BigInt(CHUNK_BITS)) - 1n;

/**
 * Encodes an explicitly sourced boundary without guessing a fraction from its
 * rounded rate. A factored result means factor * source = sign * sum(parts).
 * Each positive part is an exactly represented IEEE dyadic, suitable for one
 * fixed auxiliary variable. Unsupported ranges/budgets remain unverified.
 */
export function compileSourceBoundary(value: number, source: SourceRational): SourceBoundaryEncoding | undefined {
  if (!Number.isFinite(value)) return undefined;
  const integer = integerizeSourceEquation([1, -1, 1], value, new Map(), source);
  if (integer) return { kind: 'direct', row: [integer.row[0], integer.row[1], integer.row[2]], rhs: integer.rhs };

  const original = rationalFromNumber(value);
  if (original && compareRational(source, original) === 0) {
    // Large exact dyadics need no clearing of denominators in the first place.
    return { kind: 'direct', row: [1, -1, 1], rhs: value };
  }
  const parsed = rationalParts(source);
  const normalized = parsed && rationalFromIntegers(parsed.numerator, parsed.denominator);
  const ratio = normalized && rationalParts(normalized);
  if (!ratio || ratio.numerator === 0n) return undefined;
  const sign: 1 | -1 = ratio.numerator < 0n ? -1 : 1;
  let numerator = ratio.numerator < 0n ? -ratio.numerator : ratio.numerator;
  let odd = ratio.denominator;
  let denominatorExponent = 0;
  while ((odd & 1n) === 0n) { odd >>= 1n; denominatorExponent++; }
  if (odd > MAX_FACTOR) return undefined;

  const parts: number[] = [];
  let sum = rationalFromIntegers(0n)!;
  for (let offset = 0; numerator !== 0n; offset += CHUNK_BITS) {
    let chunk = numerator & CHUNK_MASK;
    numerator >>= BigInt(CHUNK_BITS);
    if (chunk === 0n) continue;
    if (parts.length === MAX_PARTS) return undefined;
    let exponent = offset - denominatorExponent;
    // Normalize before converting: a trailing power of two may bring a
    // subnormal part back into the representable range without rounding.
    while ((chunk & 1n) === 0n) { chunk >>= 1n; exponent++; }
    if (exponent < -1074 || exponent > 1023) return undefined;
    const part = Number(chunk) * 2 ** exponent;
    if (!(part > 0) || !Number.isFinite(part)) return undefined;
    const expected = exponent >= 0
      ? rationalFromIntegers(chunk << BigInt(exponent))
      : rationalFromIntegers(chunk, 1n << BigInt(-exponent));
    const represented = rationalFromNumber(part);
    if (!expected || !represented || compareRational(expected, represented) !== 0) return undefined;
    const nextSum = addRational(sum, represented);
    if (!nextSum) return undefined;
    sum = nextSum;
    parts.push(part);
  }
  const factor = Number(odd);
  const signedFactor = rationalFromIntegers(BigInt(sign) * odd);
  const expectedSum = signedFactor && multiplyRational(source, signedFactor);
  if (!expectedSum || compareRational(sum, expectedSum) !== 0) return undefined;

  // A parity guard only; no approximation is used to build the encoded row.
  // Divide parts separately so a representable source with a larger factored
  // numerator need not overflow just to check its numeric provenance.
  parts.reverse();
  const approximate = sign * parts.reduce((total, part) => total + part / factor, 0);
  if (!Number.isFinite(approximate) || approximate === 0
    || Math.abs(approximate - value) > 512 * Number.EPSILON * Math.max(1, Math.abs(value))) return undefined;
  return { kind: 'factored', factor, sign, parts };
}
