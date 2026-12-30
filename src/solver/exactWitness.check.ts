// VITE_RATTLE_KERNEL=0 or 1, node --import tsx src/solver/exactWitness.check.ts
import { strict as assert } from 'node:assert';
import { rationalApproximation } from '../explain/core/rational';
import { compileSourceBalance } from '../calculation/integration/sourceRational';
import { certifiedFace } from '@engine-test/exactFace';
import { solveMinMax, type Graph } from '@engine-test/linsolve';
import { lpMin } from '@engine-test/lp';
import { attachSourceBalance, attachSourceRhs } from '@engine-test/rt/mixedLocks';

const cert = { certifyOptimalFace: true, retainExactPrimal: true };
const rat = (n: number | bigint, d: number | bigint = 1) => ({ numerator: String(n), denominator: String(d) });
const fixed = (id: string, v: number) => ({ id, fixedCount: 1, recipes: [{ id, rates: { F: v } }] });

// A missing anchor cannot be replaced by a homogeneous direction, an
// independent subsystem with a solution, or a full set of pivot columns.
for (const pinned of [false, true]) {
  assert.equal(certifiedFace([[1]], [pinned ? 1 : -1], 1, new Set(pinned ? [0] : [])), undefined);
}
assert.equal(certifiedFace([[1, 1], [1, 1]], [1, 2], 2, new Set()), undefined);
const incompatible = [[1, -1, 0, 0], [1, -2, 0, 0]];
assert(attachSourceRhs(incompatible[0], 1e-8, rat(1, 100000000)));
assert.equal(certifiedFace(incompatible, [1e-8, 2e-8], 4, new Set()), undefined);
assert.throws(() => lpMin([], [1], [-1], cert), RangeError);
assert.throws(() => attachSourceBalance([1, 0], [1n, 1n]), RangeError);
assert.throws(() => attachSourceBalance([1, -1], [1n, 1n]), RangeError);
assert.throws(() => attachSourceBalance([1], []), RangeError);

// Adding an unsatisfied block must not collapse the ranges of unrelated
// ports or make a failed point available to the breakpoint planner.
for (const reverse of [false, true]) for (const sign of [-1, 1]) for (const partial of [false, true]) {
  const ids = ['A', 'B'];
  const drivers: Graph['drivers'] = [{
    id: 'D', fixedCount: 1024,
    recipes: ids.map(id => ({ id, rates: { [id]: sign * 2 ** -40 } })),
  }];
  if (partial) drivers.push(fixed('Supply', 1), fixed('Demand', -(1 + 5e-7)),
    { id: 'Drain', recipes: [{ id: 'Drain', rates: { F: -1 } }] });
  if (reverse) { drivers.reverse(); ids.reverse(); }
  const result = solveMinMax({
    drivers, boundaries: ids.map(material => ({ material, exportOnly: sign > 0, importOnly: sign < 0 })),
  }, { exactVerification: true });
  assert.equal(result.verification?.complete, !partial);
  if (partial) {
    assert(result.verification?.issues.some(issue => issue.reason === 'primal-infeasible'));
    assert(result.verification?.issues.every(issue => !issue.driverIds.includes('D')));
    const drain = result.scales.find(s => s.driver === 'Drain')!;
    assert.equal(drain.indeterminateReason, 'verification-incomplete');
    assert.equal(drain.range, undefined);
  }
  for (const id of ids) {
    const edge = result.edges.find(e => e.driver === 'D' && e.material === id)!;
    const port = result.externals.find(e => e.material === id)!;
    assert.equal(edge.dir, sign > 0 ? 'out' : 'in');
    for (const q of [edge, port]) {
      assert.equal(q.determined, false);
      assert.equal(q.indeterminateReason, 'multiple-solutions');
    }
    assert.equal(edge.range?.min, 0);
    assert.equal(edge.range?.max, 2 ** -30);
    assert(port.range?.min === Math.min(-sign * 2 ** -30, 0));
    assert(port.range?.max === Math.max(-sign * 2 ** -30, 0));
  }
}

// The determinant is -1 for all k. Both the displayed primal vector
// and the scalar used by branch selection must come from the certificate.
for (const k of [40_000_000, 50_000_000, 70_000_000]) for (const y of [1, 2, 3, 4]) {
  const A = [[k, k + 1], [k + 1, k + 2]], b = A.map(([a, c]) => a + y * c);
  for (const retainExactPrimal of [false, true]) {
    const r = lpMin(A, b, [1, -1], { ...cert, retainExactPrimal });
    assert(r.optimalFaceCertificateComplete);
    assert.deepEqual(r.x, [1, y]);
    assert.equal(r.value, 1 - y);
    assert.deepEqual(r.exactValues, retainExactPrimal ? [rat(1), rat(y)] : undefined);
  }
  const graph: Graph = {
    drivers: [0, 1, 2].map(j => ({
      id: 'x' + j, recipes: [{ id: 'r' + j, rates: {
        a: A[0][j] ?? -b[0], b: A[1][j] ?? -b[1], out: j === 0 ? 1 : 0,
      } }], ...(j === 2 ? { fixedCount: 1 } : {}),
    })),
    boundaries: [{ material: 'out', exportOnly: true, penalty: 1, penaltyIn: 1e-6 }],
  };
  const p = solveMinMax(graph, { exactVerification: true });
  assert.deepEqual(p.scales.map(s => s.value), [1, y, 1]);
  assert(p.verification?.complete);
  const key = Object.getOwnPropertySymbols(p).find(s => s.description === 'solver.lexicographicObjective')!;
  assert.equal(Reflect.get(p, key).main, 1 + (y + 2) * 1e-6);
}

const L = 1n << 53n;
assert.equal(rationalApproximation(rat(L+1n, L+3n)), 1 - 2 ** -52);
assert.equal(rationalApproximation(rat(-L-1n, L+3n)), -1 + 2 ** -52);
const sourceRow = [2 ** 28, 2 ** 28 + 2 ** -24];
assert(attachSourceRhs(sourceRow, 2 ** 28, rat((1n << 54n) + 1n, 1n << 26n)));
const mixed = lpMin([[2 ** 28, 2 ** 28], sourceRow], [2 ** 28, 2 ** 28], [1, -1], cert);
assert.deepEqual(mixed.x, [0.75, 0.25]);
assert.equal(mixed.value, 0.5);

for (const bits of [54n, 100n, 300n, 1000n]) {
  // Both x and y round to D, but their difference is -1.
  const D = 1n << bits, row = [-1, 1];
  const lock = compileSourceBalance(row, new Map([[0, rat(-D-1n, D)]]));
  assert(lock?.kind === 'wide');
  attachSourceBalance(row, lock.coefficients);
  lock.coefficients[0] = -1n;
  const r = lpMin([row, [1, -1]], [0, -1], [1, -1], cert);
  assert(r.optimalFaceCertificateComplete);
  assert.deepEqual(r.exactValues, [rat(D), rat(D+1n)]);
  assert.equal(r.value, -1);
  // A tiny coefficient difference still decides whether the canvas is
  // feasible. x=1, y=1+1/D, z=1, and there is no external supply.
  const s = 2 ** 26;
  const g: Graph = {
    drivers: [
      { id: 'x', recipes: [{ id: 'x', rates: { a: -s, b: s }, exactRates: { a: rat(-D-1n, D / BigInt(s)) } }] },
      { id: 'y', recipes: [{ id: 'y', rates: { a: s, b: -s } }] },
      { id: 'z', fixedCount: 1, recipes: [{ id: 'z', rates: { b: s / Number(D) } }] },
    ], boundaries: [],
  };
  const result = solveMinMax(g, { exactVerification: true });
  assert(result.verification?.complete);
  assert.equal(result.status, 'determined');
  assert.deepEqual(result.scales.map(s => s.value), [1, 1, 1]);
}

// A tiny homogeneous row can contradict a second affine equation.
// The numerically improving direction alone says nothing about the base.
for (const exponent of [30, 128, 256, 1023, 1074]) {
  const u = 2 ** -exponent;
  for (const conflict of [true, false]) {
    const A = [[u, -u], [1, -1]];
    const r = lpMin(A, [0, conflict ? 1 : 0], [-1, 0], cert);
    assert.equal(r.status, conflict ? 'infeasible' : 'unbounded');
    assert(conflict ? r.infeasibleCertificateComplete : r.unboundedCertificateComplete);
  }
}

// A positive change of column units must preserve infinite directions
// as well as finite optima, including when a priced column is rescaled.
for (const power of [24, 40, 80, 400, 1000]) {
  const a = 2 ** -power;
  const A = [[a, 0, 1, -1, 0, 0], [0, a, 0, 0, 1, -1], [1, 1, 0, 0, 0, 0]];
  const b = [0, 0, 1024];
  const r = lpMin(A, b, [-1, 0, 0, 0, 0, 0], cert);
  assert(r.optimalFaceCertificateComplete);
  assert.deepEqual(r.x, [1024, 0, 0, 1024 * a, 0, 0]);
  const unlimited = lpMin(A, b, [0, 0, -1, 0, 0, 0], cert);
  assert.equal(unlimited.status, 'unbounded');
  assert(unlimited.unboundedCertificateComplete);
}
console.log('Certified independent ranges, primal values, prices, mixed supports, units and directions passed.');
