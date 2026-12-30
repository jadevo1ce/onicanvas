// Lexicographic stages may reuse preparation only while their ordered domain
// is unchanged. Compare every result to independent, uncached LP calls.
import { throws } from 'node:assert';
import { isDeepStrictEqual } from 'node:util';
import { createLpStageSession, lpMin, type LpMinOptions } from '@engine-test/lp';

let comparisons = 0;
const check = (session: ReturnType<typeof createLpStageSession>, A: number[][], b: number[],
  c: number[], options: LpMinOptions = {}) => {
  const expected = lpMin(A, b, c, options);
  const actual = session(A, b, c, options);
  if (!isDeepStrictEqual(actual, expected)) throw new Error(`Stage result differs: ${JSON.stringify({ A, b, c, options })}`);
  comparisons++;
  // A caller may edit a published result before the next stage.
  actual.x?.fill(123456);
  actual.forcedZeroIndices?.fill(123456);
  actual.certifiedZeroIndices?.fill(123456);
  return expected;
};

const stage = createLpStageSession();
const A = [[1, 1], [1, 1]], b = [2, 3];
for (const c of [[1, 0], [0, 1], [-1, -1], [0, 0]]) check(stage, A, b, c);
// Repair an infeasible domain in place, then add/remove an objective lock.
b[1] = 2;
for (const c of [[1, 0], [0, 1]]) check(stage, A, b, c);
A.push([1, 0]); b.push(0);
check(stage, A, b, [0, 1]);
A.pop(); b.pop();
check(stage, A, b, [0, 1]);
// Same dimensions, different coefficients, RHS, row order and column order.
A[0][0] = 2;
check(stage, A, b, [1, 0]);
b[0] = 3;
check(stage, A, b, [1, 0]);
A.reverse(); b.reverse();
check(stage, A, b, [0, 1]);
A.forEach((row) => row.reverse());
check(stage, A, b, [1, 0]);
check(stage, [[1, 0]], [1], [0, -1]); // Phase-2 unboundedness cannot poison preparation.
check(stage, [[1, 0]], [1], [1, 0]);
check(stage, [[1, -0]], [1], [1, 0]);
check(stage, [[1, 0]], [1], [1, 0]);
check(stage, [[1, 1, 1]], [2], [1, 0, -1]);
check(stage, [], [], [-1]);
check(stage, [[]], [0], []);

// Switching certification modes must use the requested path and preserve all
// certificate fields. Invalid calls cannot populate or consume preparation.
for (const options of [{}, { certifyOptimalFace: true }, { certifyOptimalFace: true, retainExactPrimal: true },
  { retainExactPrimal: true }, { certifyOptimalFace: false, retainExactPrimal: false }, {}]) {
  check(stage, [[1, 1]], [2], [1, 0], options);
}
for (const c of [[NaN, 0], [Infinity, 0], [0], [0, 1, 2]]) {
  if (c.length === 2) check(stage, [[1, 1]], [2], c);
  else for (const solve of [() => stage([[1, 1]], [2], c), () => lpMin([[1, 1]], [2], c)]) {
    throws(solve, { name: 'RangeError', message: 'Inconsistent LP dimensions' });
  }
  check(stage, [[1, 1]], [2], [0, 1]);
}
const missingCost = new Array<number>(2);
for (const solve of [stage, lpMin]) throws(() => solve([[1, 1]], [2], missingCost), RangeError);
check(stage, [[1, 1]], [2], [0, 1]);
for (const matrix of [[[NaN]], [[Infinity]]]) {
  check(stage, matrix, [1], [1]);
  check(stage, [[1]], [1], [1]);
}
const missingRow = [new Array<number>(1)];
for (const solve of [stage, lpMin]) throws(() => solve(missingRow, [1], [1]), RangeError);
check(stage, [[1]], [1], [1]);
check(stage, [[1]], [NaN], [1]);
check(stage, [[1]], [Infinity], [1]);

let seed = 987654321;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const integer = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));
for (let sample = 0; sample < 150; sample++) {
  const session = createLpStageSession();
  const n = integer(2, 6), m = integer(1, 5);
  const point = Array.from({ length: n }, () => integer(0, 4));
  const matrix = Array.from({ length: m }, () => Array.from({ length: n }, () => integer(-4, 4)));
  const rhs = matrix.map((row) => row.reduce((sum, value, j) => sum + value * point[j], 0));
  for (let revision = 0; revision < 4; revision++) {
    for (let objective = 0; objective < 4; objective++) {
      check(session, matrix, rhs, Array.from({ length: n }, () => integer(-3, 3)));
    }
    // Equal-size edits defeat identity-only or dimension-only cache keys.
    matrix[0][revision % n] += 1;
    rhs[0] += revision % 2;
  }
}
console.log(`✅ LP stage sessions: ${comparisons} strict comparisons, domain mutation, failure recovery, mode and input isolation`);
