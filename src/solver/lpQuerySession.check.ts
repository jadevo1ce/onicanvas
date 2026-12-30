// A cached preparation must be observationally identical to independent LPs.
import { throws } from 'node:assert';
import { isDeepStrictEqual } from 'node:util';
import { createLpQuerySession, lpMin } from '@engine-test/lp';

const assert = {
  ok(condition: unknown, detail = 'assertion failed') {
    if (!condition) throw new Error(detail);
  },
  equal(actual: unknown, expected: unknown) {
    if (!Object.is(actual, expected)) throw new Error(`Expected ${String(expected)}, got ${String(actual)}`);
  },
  deepStrictEqual(actual: unknown, expected: unknown, detail = 'results differ') {
    if (!isDeepStrictEqual(actual, expected)) throw new Error(detail);
  },
};

let comparisons = 0;
function compare(A: number[][], b: number[], objectives: number[][]) {
  for (const order of [objectives, [...objectives].reverse()]) {
    const query = createLpQuerySession(A, b, objectives[0].length);
    for (const c of [...order, ...order]) {
      const result = query(c);
      assert.deepStrictEqual(result, lpMin(A, b, c), JSON.stringify({ A, b, c }));
      // Published vectors must never alias the retained preparation.
      result.x?.fill(123456);
      result.forcedZeroIndices?.fill(123456);
      comparisons++;
    }
  }
}

compare([[1, 1]], [2], [[1, 0], [0, 1], [-1, 0], [0, 0]]);
compare([[1, 0]], [1], [[0, -1], [1, 0], [0, 1], [0, -5e-8]]);
compare([[1], [1]], [1, 2], [[1], [-1], [0]]);
compare([[1, 1], [2, 2], [0, 0]], [2, 4, 0], [[1, 0], [0, 1], [0, 0]]);
compare([[1, 2, 0, 0], [0, -1, 1, 0], [0, 0, 1, 1]], [0, 0, 7],
  [[100, -99, 42, 3], [-1, -1, -1, -1], [0, 0, 0, 0]]);
compare([[-1e-8, 0], [1, 1]], [5e-7, 1], [[0, -1], [-1, 0], [0, 0]]);
compare([[1e9, 1e-4], [1e9, 0]], [6e-4, 5e-4], [[0, 0], [0, 1], [1, 0]]);
compare([], [], [[1, 1], [-1, 0], [0, 0]]);
compare([[]], [0], [[]]);
compare([[1, 1]], [0], [[1, 1], [-1, 0], [0, 0]]);

const A = [[1, 1]], b = [2], objective = [0, 1];
const query = createLpQuerySession(A, b, 2);
// Mutate caller-owned inputs before the first query and again after preparation.
A[0][0] = 3; b[0] = 5;
assert.deepStrictEqual(query(objective), lpMin([[1, 1]], [2], objective));
A.push([1, 0]); b.push(1); objective.reverse();
assert.deepStrictEqual(query(objective), lpMin([[1, 1]], [2], objective));
const changed = createLpQuerySession(A, b, 2);
assert.deepStrictEqual(changed(objective), lpMin(A, b, objective));
assert.deepStrictEqual(query(objective), lpMin([[1, 1]], [2], objective));
// Invalid queries cannot poison a previously prepared session.
for (const c of [[NaN, 0], [Infinity, 0], [0], [0, 1, 2]]) {
  if (c.length === 2) assert.deepStrictEqual(query(c), lpMin([[1, 1]], [2], c));
  else for (const solve of [() => query(c), () => lpMin([[1, 1]], [2], c)]) {
    throws(solve, { name: 'RangeError', message: 'Inconsistent LP dimensions' });
  }
  assert.deepStrictEqual(query([0, 1]), lpMin([[1, 1]], [2], [0, 1]));
}
const invalid = createLpQuerySession([[NaN]], [1], 1);
assert.deepStrictEqual(invalid([1]), lpMin([[NaN]], [1], [1]));
assert.deepStrictEqual(invalid([-1]), lpMin([[NaN]], [1], [-1]));

let seed = 123456789;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const integer = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));
for (let sample = 0; sample < 300; sample++) {
  const n = integer(2, 5), m = integer(1, 4);
  const point = Array.from({ length: n }, () => integer(0, 4));
  const matrix = Array.from({ length: m }, () => Array.from({ length: n }, () => integer(-4, 4)));
  if (sample % 3 === 0) matrix.push([...matrix[0]]);
  const rhs = matrix.map((row) => row.reduce((sum, value, i) => sum + value * point[i], 0));
  if (sample % 5 === 0) rhs[0] += 0.1;
  compare(matrix, rhs, Array.from({ length: 4 }, () => Array.from({ length: n }, () => integer(-3, 3))));
}

// Independent oracle: enumerate the exact rational vertices of bounded 2-D
// polygons. All numerators, denominators and cross-products are small integers,
// so feasibility and ordering below are exact in IEEE doubles. This does not
// use simplex, Phase 1, or the uncached solver to decide the expected answer.
let oracleCases = 0;
for (let sample = 0; sample < 200; sample++) {
  const constraints = [[1, 0, integer(1, 10)], [0, 1, integer(1, 10)],
    [integer(-3, 5), integer(-3, 5), integer(-4, 25)]];
  const inequalities = [...constraints, [-1, 0, 0], [0, -1, 0]];
  const vertices: { x: number; y: number; d: number }[] = [];
  for (let i = 0; i < inequalities.length; i++) for (let j = i + 1; j < inequalities.length; j++) {
    const [a, b, c] = inequalities[i], [e, f, g] = inequalities[j];
    const det = a * f - b * e;
    if (det === 0) continue;
    const sign = Math.sign(det), d = Math.abs(det);
    const x = sign * (c * f - b * g), y = sign * (a * g - c * e);
    if (inequalities.every(([p, q, h]) => p * x + q * y <= h * d)) vertices.push({ x, y, d });
  }
  const matrix = constraints.map(([a, b], i) => [a, b, ...constraints.map((_, j) => Number(i === j))]);
  const rhs = constraints.map((row) => row[2]);
  const minimize = createLpQuerySession(matrix, rhs, 5);
  for (let objectiveIndex = 0; objectiveIndex < 4; objectiveIndex++) {
    const c = [integer(-6, 6), integer(-6, 6), 0, 0, 0];
    const result = minimize(c);
    if (vertices.length === 0) {
      assert.equal(result.status, 'infeasible');
    } else {
      const candidates = vertices.map(({ x, y, d }) => ({ numerator: c[0] * x + c[1] * y, d }));
      const best = candidates.reduce((left, right) => (
        left.numerator * right.d <= right.numerator * left.d ? left : right
      ));
      assert.equal(result.status, 'optimal');
      assert.ok(Math.abs(result.value - best.numerator / best.d) <= 1e-8);
      assert.ok(result.x?.every((value) => value >= 0));
      assert.ok(matrix.every((row, i) => Math.abs(row.reduce((sum, v, j) => sum + v * result.x![j], 0) - rhs[i]) <= 1e-8));
    }
    oracleCases++;
  }
}
console.log(`✅ LP query sessions: ${comparisons} strict comparisons, ${oracleCases} independent exact-vertex cases, input/result/session isolation`);
