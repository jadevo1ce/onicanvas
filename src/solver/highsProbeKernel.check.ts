// Native search probes must preserve the LP problem and its certified publication path.
import { strict as assert } from 'node:assert';
import loadHighs from 'highs';
import { createHighsProbeKernel } from './highsProbeKernel';
import { createLpStageSession, lpMin } from '@engine-test/lp';
import { createNumericProbeSession, setNumericProbeSolver } from '@engine-test/numericProbeBackend';

const highs = await loadHighs();
const kernel = createHighsProbeKernel(highs, 0);
let seed = 0x5763a9;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-7 + Math.max(Math.abs(a), Math.abs(b)) * 1e-7, `${a} != ${b}`);
let compared = 0;
for (let sample = 0; sample < 120; sample++) {
  const vars = 6 + sample % 5, rows = 3 + sample % 3;
  const A = Array.from({ length: rows }, (_, i) => [
    ...Array.from({ length: vars }, () => Math.floor(random() * 9) / 4),
    ...Array.from({ length: rows }, (_, j) => Number(i === j)),
  ]);
  const b = Array.from({ length: rows }, () => 2 + Math.floor(random() * 12));
  const c = [...Array.from({ length: vars }, () => -1 - Math.floor(random() * 7) / 8), ...new Array(rows).fill(0)];
  for (const objective of [c, c.map(v => -v)]) {
    const original = structuredClone({ A, b, c: objective });
    const expected = lpMin(A, b, objective);
    const native = kernel.solve(A, b, objective);
    if (expected.status === 'optimal') assert.ok(native, 'Well-conditioned optimum should use the native backend');
    const actual = native ?? lpMin(A, b, objective);
    assert.equal(actual.status, expected.status);
    if (actual.status === 'optimal') {
      near(actual.value, expected.value);
      A.forEach((row, i) => near(row.reduce((sum, value, j) => sum + value * actual.x![j], 0), b[i]));
    }
    assert.deepEqual({ A, b, c: objective }, original);
    compared++;
  }
}
// Repeated model changes test retained bases: append/delete rows, alter coefficients and RHS.
for (const [A, b, c] of [
  [[[1, 1]], [4], [-1, 0]],
  [[[1, 1], [1, 0]], [4, 2], [-1, 0]],
  [[[2, 1]], [4], [0, -1]],
] as [number[][], number[], number[]][]) {
  const actual = kernel.solve(A, b, c)!;
  assert.equal(actual.status, 'optimal'); near(actual.value, lpMin(A, b, c).value);
}
assert.equal(kernel.solve([[1]], [-1], [1]), undefined, 'Infeasibility requires the original kernel');
assert.equal(kernel.solve([[1, -1]], [0], [-1, 0]), undefined, 'Unboundedness requires the original kernel');
assert.equal(kernel.solve([[1e-12]], [1], [1]), undefined, 'Coefficients at the native drop threshold must fall back');
assert.equal(kernel.solve([[1e-14]], [1], [1]), undefined, 'Tiny coefficients must retain the original solver');
assert.equal(kernel.solve([[NaN]], [1], [1]), undefined);
assert.equal(kernel.solve([[1]], [1e20], [1]), undefined);
assert.equal(kernel.solve([[1]], [1], [1e20]), undefined);

let accelerated = 0;
setNumericProbeSolver((A, b, c) => { accelerated++; return kernel.solve(A, b, c); });
const query = createNumericProbeSession(createLpStageSession());
const A = [[1, 1]], b = [4], c = [-1, 0];
near(query(A, b, c).value, -4);
assert.equal(accelerated, 1);
assert.equal(query([[1]], [-1], [1]).status, 'infeasible');
assert.equal(query([[1, -1]], [0], [-1, 0]).status, 'unbounded');
assert.equal(accelerated, 3);
const certified = query(A, b, c, { certifyOptimalFace: true });
assert.equal(accelerated, 3, 'Exact verification must never enter the numeric backend');
assert.equal(certified.optimalFaceCertificateComplete, true);
query(A, b, c, { retainExactPrimal: true });
assert.equal(accelerated, 3, 'Exact primal requests must retain the original kernel');
setNumericProbeSolver(undefined);
near(query(A, b, c).value, -4);
assert.equal(accelerated, 3);
kernel.dispose();

let nativeFailures = 0;
const failedKernel = createHighsProbeKernel({ ...highs, createModel: () => {
  nativeFailures++; throw new Error('Simulated native initialization failure');
} }, 0);
setNumericProbeSolver(failedKernel.solve);
near(query(A, b, c).value, -4);
near(query(A, b, c).value, -4);
assert.equal(nativeFailures, 1, 'A failed native backend must fall back without repeated exceptions');
setNumericProbeSolver(undefined);
const smallKernel = createHighsProbeKernel(highs);
assert.equal(smallKernel.solve(A, b, c), undefined, 'Small LPs must stay on the original path');
smallKernel.dispose(); failedKernel.dispose();
console.log(`Native probe parity: ${compared} objective comparisons, model updates, infeasible/unbounded and native-failure fallback, small LPs, original inputs and exact-verification isolation passed.`);
