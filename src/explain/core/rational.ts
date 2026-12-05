/**
 * Bounded exact arithmetic for declared units and replayable source formulas.
 * JSON-safe strings keep this metadata out of the display-number contract.
 */
export type SourceRational = Readonly<{ numerator: string; denominator: string }>;

const MAX_BITS = 4096;
const MAX_TEXT_LENGTH = 1240;
const MAX_GCD_STEPS = 4096;
const LIMIT = 1n << BigInt(MAX_BITS);
const bits = new DataView(new ArrayBuffer(8));
const abs = (value: bigint) => value < 0n ? -value : value;
const bounded = (value: bigint) => abs(value) < LIMIT;

export function rationalGcd(left: bigint, right: bigint): bigint | undefined {
  let a = abs(left), b = abs(right);
  for (let steps = 0; steps < MAX_GCD_STEPS; steps++) {
    if (b === 0n) return a;
    [a, b] = [b, a % b];
  }
  return undefined;
}

export function rationalFromIntegers(numerator: bigint, denominator = 1n): SourceRational | undefined {
  if (denominator === 0n || !bounded(numerator) || !bounded(denominator)) return undefined;
  if (numerator === 0n) return Object.freeze({ numerator: '0', denominator: '1' });
  const gcd = rationalGcd(numerator, denominator);
  if (gcd == null || gcd === 0n) return undefined;
  const sign = denominator < 0n ? -1n : 1n;
  return Object.freeze({ numerator: String(sign * numerator / gcd), denominator: String(sign * denominator / gcd) });
}

export function rationalParts(value: SourceRational): { numerator: bigint; denominator: bigint } | undefined {
  if (typeof value?.numerator !== 'string' || typeof value?.denominator !== 'string'
    || value.numerator.length > MAX_TEXT_LENGTH || value.denominator.length > MAX_TEXT_LENGTH
    || !/^-?\d+$/.test(value.numerator) || !/^\d+$/.test(value.denominator)) return undefined;
  const numerator = BigInt(value.numerator), denominator = BigInt(value.denominator);
  if (denominator === 0n || !bounded(numerator) || !bounded(denominator)) return undefined;
  return { numerator, denominator };
}

/** The represented IEEE-754 number, not a guessed decimal or nearby fraction. */
export function rationalFromNumber(value: number): SourceRational | undefined {
  if (!Number.isFinite(value)) return undefined;
  if (value === 0) return rationalFromIntegers(0n);
  bits.setFloat64(0, value, false);
  const high = bits.getUint32(0, false), low = bits.getUint32(4, false);
  const exponentBits = (high >>> 20) & 0x7ff;
  const fraction = (BigInt(high & 0xfffff) << 32n) | BigInt(low);
  const coefficient = exponentBits === 0 ? fraction : (1n << 52n) | fraction;
  const exponent = exponentBits === 0 ? -1074 : exponentBits - 1023 - 52;
  const numerator = (high >>> 31) === 0 ? coefficient : -coefficient;
  return exponent >= 0
    ? rationalFromIntegers(numerator << BigInt(exponent))
    : rationalFromIntegers(numerator, 1n << BigInt(-exponent));
}

/** Decimal rounding explicitly requested by a formula; never infer a fraction. */
export function roundRational(
  value: SourceRational,
  digits: number,
  mode: 'nearest' | 'floor' | 'ceil',
): SourceRational | undefined {
  const parts = rationalParts(value);
  if (!parts || !Number.isInteger(digits) || Math.abs(digits) > 300) return undefined;
  const factor = 10n ** BigInt(Math.abs(digits));
  const numerator = digits >= 0 ? parts.numerator * factor : parts.numerator;
  const denominator = digits >= 0 ? parts.denominator : parts.denominator * factor;
  let integer = numerator / denominator;
  let remainder = numerator % denominator;
  // BigInt division truncates towards zero. Work from floor for negative values
  // too, matching Math.round's ties towards positive infinity.
  if (remainder < 0n) { integer--; remainder += denominator; }
  if ((mode === 'ceil' && remainder > 0n)
    || (mode === 'nearest' && remainder * 2n >= denominator)) integer++;
  return digits >= 0
    ? rationalFromIntegers(integer, factor) : rationalFromIntegers(integer * factor);
}

export function addRational(left: SourceRational, right: SourceRational): SourceRational | undefined {
  const a = rationalParts(left), b = rationalParts(right);
  if (!a || !b) return undefined;
  const common = rationalGcd(a.denominator, b.denominator);
  if (common == null) return undefined;
  return rationalFromIntegers(
    a.numerator * (b.denominator / common) + b.numerator * (a.denominator / common),
    (a.denominator / common) * b.denominator,
  );
}

export function negateRational(value: SourceRational): SourceRational | undefined {
  const parsed = rationalParts(value);
  return parsed && rationalFromIntegers(-parsed.numerator, parsed.denominator);
}

export function subtractRational(left: SourceRational, right: SourceRational): SourceRational | undefined {
  const negative = negateRational(right);
  return negative && addRational(left, negative);
}

export function multiplyRational(left: SourceRational, right: SourceRational): SourceRational | undefined {
  const a = rationalParts(left), b = rationalParts(right);
  if (!a || !b) return undefined;
  const gcd1 = rationalGcd(a.numerator, b.denominator), gcd2 = rationalGcd(b.numerator, a.denominator);
  if (gcd1 == null || gcd2 == null) return undefined;
  return rationalFromIntegers(
    (a.numerator / gcd1) * (b.numerator / gcd2),
    (a.denominator / gcd2) * (b.denominator / gcd1),
  );
}

export function divideRational(left: SourceRational, right: SourceRational): SourceRational | undefined {
  const parsed = rationalParts(right);
  if (!parsed || parsed.numerator === 0n) return undefined;
  const reciprocal = rationalFromIntegers(parsed.denominator, parsed.numerator);
  return reciprocal && multiplyRational(left, reciprocal);
}

export function compareRational(left: SourceRational, right: SourceRational): -1 | 0 | 1 | undefined {
  const a = rationalParts(left), b = rationalParts(right);
  if (!a || !b) return undefined;
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

/** Only for a parity check/display approximation; never used to build a proof. */
export function rationalApproximation(value: SourceRational): number | undefined {
  const parsed = rationalParts(value);
  if (!parsed) return undefined;
  const approximation = Number(parsed.numerator) / Number(parsed.denominator);
  return Number.isFinite(approximation) ? approximation : undefined;
}
