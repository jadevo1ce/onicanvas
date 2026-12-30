import { strict as assert } from 'node:assert';
import { solveMinMax, type Graph } from '@engine-test/linsolve';
import { lpMin } from '@engine-test/lp';

// These small balance systems produced both spurious rays and spurious finite
// bounds when cancellation left a tiny signed residue in a simplex column.
const cases = [
  { id: 511, A: [[1, 2, -1.5, -1, 1.5], [-1, 2, 1, 1, 0.5], [1, -0.5, -1, 1, -0.5]], b: [2.75, 5, 2.25] },
  { id: 781, A: [[-1.5, -1, 1, 1], [1.5, 1, -1, -0.5], [1.5, -1.5, -1, -0.5]], b: [-0.25, 1, -4] },
  { id: 3829, A: [[1.5, 2, 2, 2, -1], [-2, 1, -1.5, -1, 0.5], [-0.5, 1, -1.5, 1.5, 0.5]], b: [13, -8.25, 1.25] },
  { id: 3889, A: [[1.5, -0.5, 1.5, 1], [-1, 0.5, -1.5, 1.5]], b: [1.5, 1.5] },
  { id: 6193, A: [[-1.5, -1.5, 0, -1.5, 2], [-0.5, -1.5, 1.5, -1, 2]], b: [-3.25, 1.5] },
  { id: 6481, A: [[1.5, 1, -1.5, 0.5, 2], [-2, 0.5, 0, -0.5, -2], [1, 0, -0.5, 2, 2]], b: [4.5, -7.5, 8.25] },
];

// Independent oracle. Every input is a multiple of 1/4. Enumerate all
// nonsingular square column subsets over integers, including degenerate
// vertices with zero basic coordinates. The largest determinant is 4 by 4.
function det(a: bigint[][]): bigint {
  if (a.length === 1) return a[0][0];
  return a[0].reduce((sum, x, j) => sum + (j % 2 ? -x : x)
    * det(a.slice(1).map(row => row.filter((_, k) => k !== j))), 0n);
}

function vertices(A: number[][], b: number[]) {
  const n = A[0].length, points: number[][] = [];
  for (let mask = 1; mask < 1 << n; mask++) {
    const columns = A[0].flatMap((_, j) => mask & (1 << j) ? [j] : []);
    if (columns.length !== A.length) continue;
    const square = A.map(row => columns.map(j => BigInt(4 * row[j])));
    const denominator = det(square);
    if (!denominator) continue;
    const numerators = columns.map((_, k) =>
      det(square.map((row, i) => row.map((x, j) => j === k ? BigInt(4 * b[i]) : x))));
    if (numerators.some(x => x * denominator < 0n)) continue;
    const point = new Array<number>(n).fill(0);
    columns.forEach((j, k) => { point[j] = Number(numerators[k]) / Number(denominator); });
    points.push(point);
  }
  assert.ok(points.length);
  return points;
}

function graphFor(A: number[][], b: number[]): Graph {
  // The last driver is pinned to one, so internal balances impose A x = b.
  // Each recipe exports one unit. Its export credit cancels the running cost
  // of every continuous driver, leaving the whole feasible set optimal.
  const n = A[0].length;
  return {
    drivers: Array.from({ length: n + 1 }, (_, j) => {
      const rates = Object.fromEntries(A.map((row, i) => ['m' + i, j === n ? -b[i] : row[j]]));
      return {
        id: 'x' + j, recipes: [{ id: 'r' + j, rates: { ...rates, out: 1 } }],
        ...(j === n ? { fixedCount: 1 } : {}),
      };
    }),
    boundaries: [{ material: 'out', exportOnly: true, penalty: -1e-6, penaltyIn: 1e-6 }],
  };
}

type Quantity = {
  determined: boolean; value: number; indeterminateReason?: string;
  range?: { min: number; max: number };
};

function close(value: number, expected: number, label: string) {
  assert.ok(value === expected || Math.abs(value - expected) < 1e-9, `${label} expected ${expected}, got ${value}`);
}

function checkRange(t: Quantity, min: number, max: number, label: string) {
  assert.equal(t.determined, min === max, label);
  assert.ok(Number.isFinite(t.value) && min - 1e-9 <= t.value && t.value <= max + 1e-9, label);
  if (min === max) return;
  assert.equal(t.indeterminateReason, 'multiple-solutions', label);
  assert.ok(t.range, label);
  close(t.range.min, min, label);
  close(t.range.max, max, label);
}

const variants = process.argv.includes('--stress') ? 8 : 1;
for (const { id, A: source, b: rhs } of cases) for (let mask = 0; mask < variants; mask++) {
  const sign = mask & 1 ? -1 : 1;
  const A = source.map(row => row.map(value => sign * value));
  const b = rhs.map(value => sign * value);
  if (mask & 2) { A.reverse(); b.reverse(); }
  if (mask & 4) A.forEach(row => row.reverse());
  const n = A[0].length;
  const points = vertices(A, b);
  // Every nonzero d >= 0 in the kernel scales to sum(d) = 1. This compact
  // section has a positive j-coordinate iff one of its vertices does.
  const rays = vertices([...A, A[0].map(() => 1)], [...b.map(() => 0), 1]);
  const minExport = Math.min(...points.map(point => point.reduce((s, x) => s + x, 1)));
  const graph = graphFor(A, b);
  for (const exactVerification of [true, false]) {
    const r = solveMinMax(graph, { exactVerification });
    const label = `${id} variant=${mask} exact=${exactVerification}`;
    assert.equal(r.status, 'underdetermined', label);
    assert.deepEqual(r.verification, { complete: true, issues: [] }, label);
    assert.equal(r.scales.length, n + 1, label);
    const scales = graph.drivers.map(driver => r.scales.find(t => t.driver === driver.id)!);
    for (const [j, driver] of graph.drivers.entries()) {
      const min = j === n ? 1 : Math.min(...points.map(point => point[j]));
      const max = j === n ? 1 : rays.some(d => d[j] > 0) ? Infinity : Math.max(...points.map(point => point[j]));
      checkRange(scales[j], min, max, `${label} ${driver.id}`);
      for (const [material, rate] of Object.entries(driver.recipes[0].rates)) {
        if (!rate) continue;
        const edge = r.edges.find(e => e.driver === driver.id && e.material === material);
        const name = `${label} ${driver.id} ${material}`;
        assert.ok(edge, name);
        assert.equal(edge.dir, rate > 0 ? 'out' : 'in', name);
        checkRange(edge, Math.abs(rate) * min, Math.abs(rate) * max, name);
        close(edge.value, Math.abs(rate) * scales[j].value, name);
      }
    }
    A.forEach((row, i) => close(row.reduce((s, a, j) => s + a * scales[j].value, 0), b[i], label));
    const outlet = r.externals.find(e => e.material === 'out');
    assert.ok(outlet, label);
    checkRange(outlet, -Infinity, -minExport, label);
    close(outlet.value, -scales.reduce((s, scale) => s + scale.value, 0), label);
  }
}

// On x0 = x1, reducing the first export credit makes the objective strictly
// increasing. Skipping this lock would expose a spurious unbounded interval.
for (const exactVerification of [true, false]) {
  const graph = graphFor([[1, -1]], [0]);
  graph.drivers[0].recipes[0].rates.out = 0.5;
  const r = solveMinMax(graph, { exactVerification });
  assert.equal(r.status, 'determined');
  assert.deepEqual(r.verification, { complete: true, issues: [] });
  checkRange(r.scales[0], 0, 0, 'first driver');
  checkRange(r.scales[1], 0, 0, 'second driver');
  checkRange(r.externals[0], -1, -1, 'outlet');
}

// These assertions are specific to the exact LP contract. A numerical
// query without certification has its own feasibility and pricing tolerances.
const certified = { certifyOptimalFace: true, retainExactPrimal: true };
function checkStatus(A: number[][], b: number[], c: number[], status: 'infeasible' | 'unbounded') {
  const label = JSON.stringify({ A, b, c });
  const result = lpMin(A, b, c, certified);
  assert.equal(result.status, status, label);
  assert.ok(status === 'unbounded' ? result.value === -Infinity : Number.isNaN(result.value), label);
  assert.equal(result.x, undefined, label);
  assert.equal(result.exactValues, undefined, label);
  // All these small rays fit the proposal budget after unit normalization.
  assert.equal(result.unboundedCertificateComplete, status === 'unbounded' ? true : undefined, label);
}

function checkOptimum(A: number[][], b: number[], c: number[], point: number[]) {
  const label = JSON.stringify({ A, b, c });
  const result = lpMin(A, b, c, certified);
  assert.equal(result.status, 'optimal', label);
  assert.equal(result.optimalFaceCertificateComplete, true, label);
  assert.equal(result.unboundedCertificateComplete, undefined, label);
  assert.equal(result.value, point.reduce((sum, x, j) => sum + x * c[j], 0), label);
  assert.deepEqual(result.x, point, label);
  assert.deepEqual(result.exactValues, point.map(x => ({ numerator: String(x), denominator: '1' })), label);
}

for (const t of [2 ** -50, 1e-8, Number.MIN_VALUE]) {
  // The free z-axis always gives a negative-cost direction. Subtracting
  // the second row from the first forces y = -t in the first system.
  // Swapping the RHS gives a feasible base (3t,t,0) for the same ray.
  const rows = [[1, -1, 0], [1, -2, 0]];
  checkStatus(rows, [t, 2 * t], [0, 0, -1], 'infeasible');
  checkStatus(rows, [2 * t, t], [0, 0, -1], 'unbounded');
  // Reverse the rows, negate one and move the ray to the first column.
  const changed = [[0, -1, 2], [0, 1, -1]];
  checkStatus(changed, [-2 * t, t], [-1, 0, 0], 'infeasible');
  checkStatus(changed, [-t, 2 * t], [-1, 0, 0], 'unbounded');
  // No pair of rows detects this contradiction. Summing the first m-1
  // differences gives x0 - xLast = (m-1)t. The final row x0 - 2xLast = mt
  // forces xLast < 0, while setting its RHS to zero gives xLast = (m-1)t.
  for (const m of [3, 5]) {
    const chain = Array.from({ length: m }, (_, i) => {
      const row = new Array<number>(m + 1).fill(0);
      if (i < m - 1) { row[i] = 1; row[i + 1] = -1; }
      else { row[0] = 1; row[m - 1] = -2; }
      return row;
    });
    const differences = new Array<number>(m - 1).fill(t);
    const cost = [...new Array<number>(m).fill(0), -1];
    checkStatus(chain, [...differences, m * t], cost, 'infeasible');
    checkStatus(chain, [...differences, 0], cost, 'unbounded');
  }
  checkStatus([[1, -1, 0], [-1, 1, 0]], [t, -2 * t], [0, 0, -1], 'infeasible');
  checkStatus([[1, 0]], [-t], [0, -1], 'infeasible');
  checkStatus([[-1, 0]], [t], [0, -1], 'infeasible');
  checkStatus([[0]], [t], [-1], 'infeasible');
  checkStatus([], [], [-t], 'unbounded');
  checkStatus([[0]], [0], [-t], 'unbounded');
  checkOptimum([[t]], [2 * t], [-1], [2]);
  checkOptimum([[-t]], [-2 * t], [-1], [2]);
}

// A positive nonzero pivot bounds the second coordinate, however small.
// With the opposite sign the direction (eps,1) is feasible indefinitely.
const eps = Number.EPSILON;
for (const sign of [1, -1]) {
  checkOptimum([[sign, sign * eps]], [sign], [0, -1], [0, 1 / eps]);
  checkStatus([[sign, -sign * eps]], [sign], [0, -1], 'unbounded');
}
checkOptimum([[1, -1], [1, -1 - eps]], [1, 1], [0, -1], [1, 0]);
checkStatus([[1, -1]], [0], [1, -1 - eps], 'unbounded');
checkStatus([[1, 0]], [1], [0, -1], 'unbounded');
checkOptimum([[1, -1]], [0], [1, -1 + eps], [0, 0]);
console.log(`LP ray checks passed on ${cases.length * variants} balanced graphs, a strict objective and certified tiny LPs.`);
