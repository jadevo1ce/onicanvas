import { strict as assert } from 'node:assert';
import loadHighs from 'highs';
import { solveFinite, type FiniteModel } from '@engine-test/finite-kernel';
import { finiteProposal } from '@engine-test/finite-proposal';
import { createHighsMipKernel } from './highsMipKernel';
import { lpMin } from '@engine-test/lp';

const model: FiniteModel = {
  upper: [1, 1, 1],
  rows: [
    { coefficients: [1, 1, 0], low: 1, high: 1 },
    { coefficients: [0, 1, -1], low: 0, high: 0 },
  ],
  goals: [[1, 1, 0], [0, 0, -1], [-1, 0, 0]],
};
assert.deepEqual(solveFinite(model, 8), { status: 'optimal', counts: [0, 1, 1], costs: [1, -1, 0] });
for (const budget of [0, 1, 7]) assert.deepEqual(solveFinite(model, budget), { status: 'incomplete' });
const pin = (v: number) => ({ upper: [4, 5], rows: [{ coefficients: [-3, -4], low: v, high: v }], goals: [[1, 3]] });
assert.deepEqual(solveFinite(pin(-20), 30), { status: 'optimal', counts: [4, 2], costs: [10] });
assert.deepEqual(solveFinite(pin(20), 30), { status: 'infeasible' });
assert.equal(solveFinite(pin(-20.1), 30), undefined);
assert.equal(solveFinite({ ...model, upper: [65536, 0, 0] }, 10), undefined);
assert.equal(solveFinite({ ...model, goals: [[1, 1]] }, 8), undefined);
assert.deepEqual(solveFinite({ upper: [], rows: [], goals: [] }, 1), { status: 'optimal', counts: [], costs: [] });
const A = [[2, 3, 1]], b = [7], c = [-3, -5, 0], groups = [[0], [1]];
const active = process.env.VITE_RATTLE_ONLY !== '0' || process.env.VITE_RATTLE_KERNEL === '1';
assert.equal(finiteProposal(A, b, c, [[0, 1]], 256), undefined);
assert.equal(finiteProposal(A, b, c, groups, 95), undefined);
assert.equal(finiteProposal([[2, -1]], b, [-1, 0], groups, 1000), undefined);
const solver = createHighsMipKernel(await loadHighs());
try {
  const result = solver.begin(128).solve(A, b, c, groups, () => lpMin(A, b, c));
  assert.equal(result.status, 'optimal');
  assert.equal(result.value, -11);
  assert.equal(solver.stats().finiteCalls, Number(active));
} finally {
  solver.dispose();
}
console.log('Bounded integer search and native fallback passed', solver.stats());
