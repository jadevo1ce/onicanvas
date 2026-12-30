// Independent oracle: an invertible triangular system has exactly the chosen
// positive solution. Permutations, redundant rows and power-of-two scaling
// exercise refactor pivots and every four-element loop remainder.
import { lpMin } from '@engine-test/lp';

let cases = 0;
const widths = new Set<number>();
for (let n = 1; n <= 12; n++) for (let extra = 0; extra < 3; extra++) {
  const rows = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (
    i === j ? 1 : j < i ? (i + j) % 3 : 0
  )));
  for (let i = 0; i < extra; i++) rows.push(rows[0].map((value, j) => value + rows[n - 1][j]));
  rows.reverse();
  const A = rows.map((row, i) => row.reverse().map((value) => value * 2 ** ((i % 3 - 1) * 16) * (i % 2 ? -1 : 1)));
  const expected = Array.from({ length: n }, (_, i) => i % 4 + 1);
  const b = A.map((row) => row.reduce((sum, value, j) => sum + value * expected[j], 0));
  widths.add((2 * A.length + n + 1) % 4);
  for (const sign of [-1, 1]) {
    const c = expected.map((_, i) => sign * (i % 2 ? -(i + 1) : i + 1));
    const value = c.reduce((sum, coefficient, i) => sum + coefficient * expected[i], 0);
    for (const exact of [false, true]) {
      const result = lpMin(A, b, c, { certifyOptimalFace: exact, retainExactPrimal: exact });
      if (result.status !== 'optimal' || !result.x
        || result.x.some((x, i) => Math.abs(x - expected[i]) > 1e-8)
        || Math.abs(result.value - value) > 1e-8) throw new Error(`Unique solution changed: ${JSON.stringify({ n, extra, sign, exact, result })}`);
      if (exact && (result.optimalFaceCertificateComplete !== true || !result.exactValues
        || result.exactValues.some((x, i) => !x || BigInt(x.numerator) !== BigInt(expected[i]) * BigInt(x.denominator)))) {
        throw new Error(`Exact unique-solution certificate changed: ${JSON.stringify({ n, extra, sign, result })}`);
      }
      cases++;
    }
  }
}
if (widths.size !== 4) throw new Error('Missing augmented-width remainders');
console.log(`✅ Refactor precision: ${cases} independent unique-solution cases, all loop remainders, permutations, redundant rows and scaled coefficients`);
