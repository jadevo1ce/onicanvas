import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import loadHighs from 'highs';
import { rattleOnly } from '@engine-test/rt/execution';
import { beginRattleFrame } from '@engine-test/rt/native';
import { createHighsMipKernel } from './highsMipKernel';
import { createNumericProbeSession } from '@engine-test/numericProbeBackend';
import { nativeIntegerProposal, setNativeIntegerSolver } from '@engine-test/nativeIntegerBackend';
import { lpMin } from '@engine-test/lp';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';

// Keep the original HiGHS controls in the two comparison realms. The
// default realm must exercise the same fixtures through the Worker factory.
const kernel = rattleOnly ? undefined : createHighsMipKernel(await loadHighs());
const begin = kernel?.begin ?? beginRattleFrame;
setNativeIntegerSolver(begin);
const reduced = JSON.parse(readFileSync(new URL('../../docs/research/calculator-optimization/results/native-mip-numeric-reproducer.json', import.meta.url), 'utf8'));
const input = structuredClone(reduced);
const scaled = nativeIntegerProposal(() => createNumericProbeSession(lpMin, reduced.groups)(reduced.A, reduced.b, reduced.c), 64)!;
assert.equal(scaled.result.status, 'optimal');
assert.deepEqual(reduced, input);
for (let i = 0; i < reduced.A.length; i++) {
  const row: number[] = reduced.A[i], x = scaled.result.x!;
  const value = row.reduce((sum, coefficient, j) => sum + coefficient * x[j], 0);
  const magnitude = Math.abs(reduced.b[i]) + row.reduce((sum, coefficient, j) => sum + Math.abs(coefficient * x[j]), 0);
  assert.ok(Math.abs(value - reduced.b[i]) <= 1e-8 + 1e-10 * magnitude);
}
for (const group of reduced.groups as number[][]) {
  const count = group.reduce((sum, index) => sum + scaled.result.x![index], 0);
  assert.ok(Math.abs(count - Math.round(count)) <= 1e-9);
}
const symmetric = JSON.parse(readFileSync(new URL('../../docs/research/calculator-optimization/results/native-mip-symmetry-reproducer.json', import.meta.url), 'utf8'));
const before = kernel?.stats();
const session = createNumericProbeSession(lpMin, symmetric.stages[0].groups);
const proof = nativeIntegerProposal(() => symmetric.stages.map((stage: typeof reduced) => {
  const result = session(stage.A, stage.b, stage.c);
  assert.equal(result.status, 'optimal');
  return result.value;
}), 32)!;
if (kernel && before) {
  const rattle = process.env.VITE_RATTLE_KERNEL === '1';
  assert.equal(kernel.stats().mipCalls - before.mipCalls, rattle ? 0 : 1);
  assert.equal(kernel.stats().mixedCalls - before.mixedCalls, rattle ? 1 : 0);
  assert.equal(kernel.stats().lpShortcuts - before.lpShortcuts, 2);
} else {
  assert.ok(scaled.spent > 0 && scaled.spent <= 64);
  assert.equal(scaled.result.value, 1.0277337904778485);
  assert.ok(proof.spent > 0 && proof.spent <= 32);
  assert.deepEqual(proof.result, [2, 0.5, 2]);
}

const graph: Graph = { drivers: [
  { id: 'two-recipes', discrete: true, recipes: [
    { id: 'a', rates: { A: 1 } }, { id: 'b', rates: { B: 1 } },
  ] },
], boundaries: [{ material: 'A', minExport: .5 }, { material: 'B', minExport: .5 }] };
for (const budget of [0, 1, 2, 4, 16, 512]) {
  setNativeIntegerSolver(undefined);
  const expected = solveIntMinMax(graph, { exactVerification: false, maxSearchNodes: budget });
  setNativeIntegerSolver(begin);
  const actual = solveIntMinMax(graph, { exactVerification: false, maxSearchNodes: budget });
  assert.equal(actual.status, expected.status);
  assert.equal(actual.integerSearch?.complete, expected.integerSearch?.complete);
  assert.equal(actual.verification?.complete, expected.verification?.complete);
  if (actual.integerSearch?.complete) {
    assert.equal(actual.scales.reduce((sum, scale) => sum + scale.value, 0), 1,
      'Integrality belongs to the recipe sum, not each recipe');
  }
}
let failures = 0;
setNativeIntegerSolver(() => { failures++; throw new Error('Simulated native failure'); });
const fractional = { ...graph, boundaries: graph.boundaries.map(boundary => ({ ...boundary, minExport: .75 })) };
const recovered = solveIntMinMax(fractional, { exactVerification: false, maxSearchNodes: 512 });
assert.equal(recovered.integerSearch?.complete, true);
assert.equal(recovered.verification?.complete, true);
assert.ok(failures > 0, 'The recovery test must actually exercise a failing native proposal');
failures = 0;
solveIntMinMax(fractional, { exactVerification: true });
assert.equal(failures, 0, 'Exact requests bypass native proposals');

const cases: Graph[] = [fractional, {
  drivers: [
    { id: 'X', discrete: true, recipes: [{ id: 'x', rates: { A: 1, B: 1, R: -1 } }] },
    { id: 'Y', discrete: true, recipes: [{ id: 'y', rates: { A: 1, B: 2, R: -5 } }] },
  ], boundaries: [{ material: 'A', minExport: 1, exportOnly: true }, { material: 'B', minExport: 4, exportOnly: true }, { material: 'R', maxImport: 9, importOnly: true }],
}, {
  drivers: [
    { id: 'Preferred', discrete: true, edgePriority: { Product: 9 }, recipes: [{ id: 'p', rates: { Product: 1 } }] },
    { id: 'Efficient', discrete: true, recipes: [{ id: 'e', rates: { Product: 2 } }] },
  ], boundaries: [{ material: 'Product', minExport: 2.5, exportOnly: true }],
}];
for (const reversed of [false, true]) cases.push({
  drivers: (reversed ? ['B', 'A'] : ['A', 'B']).map(id => ({ id, discrete: true, recipes: [{ id, rates: { P: 1 } }] })),
  boundaries: [{ material: 'P', minExport: 1.5, exportOnly: true, surplusPolicy: 'hold' }],
});
// Two integer allocations have equal utilization, reference distance and
// entity count. Preserve the existing deterministic choice in both node orders.
for (const reversed of [false, true]) {
  const drivers: Graph['drivers'] = [
    { id: 'sourceA', fixedCount: 1, recipes: [{ id: 'sA', rates: { A: 1 } }] },
    { id: 'sourceB', fixedCount: 1, recipes: [{ id: 'sB', rates: { B: 1 } }] },
    { id: 'UseA', discrete: true, recipes: [{ id: 'a', rates: { A: -1, C: -1, PA: 1 } }] },
    { id: 'UseB', discrete: true, recipes: [{ id: 'b', rates: { B: -1, C: -1, PB: 1 } }] },
  ];
  cases.push({ drivers: reversed ? drivers.reverse() : drivers, boundaries: [
    { material: 'A', balanceBreakpoint: true, exportOnly: true },
    { material: 'B', balanceBreakpoint: true, exportOnly: true },
    { material: 'C', maxImport: 1, importOnly: true },
    { material: 'PA', exportOnly: true }, { material: 'PB', exportOnly: true },
  ] });
}
for (const delta of [0, 5e-7, 1e-6]) cases.push({
  drivers: [
    { id: 'A', discrete: true, recipes: [{ id: 'a', rates: { Feed: -6, Waste: 1 } }] },
    { id: 'B', discrete: true, recipes: [{ id: 'b', rates: { Feed: -4 + delta, Waste: 1 } }] },
    { id: 'Z', discrete: true, recipes: [{ id: 'z', rates: { Feed: -2, Waste: 1 } }] },
  ], boundaries: [{ material: 'Feed', maxImport: 10, maximizeImport: true, importOnly: true }, { material: 'Waste' }],
});
const equal = (a: unknown, b: unknown, path = ''): void => {
  if (Object.is(a, b)) return;
  if (path.endsWith('.exploredNodes')) return;
  if (typeof a === 'number' && typeof b === 'number') {
    assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-8 + 1e-7 * Math.max(Math.abs(a), Math.abs(b)), path);
  } else if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], path + '.' + key);
    }
  } else assert.deepEqual(a, b, path);
};
for (const test of cases) {
  const before = structuredClone(test);
  setNativeIntegerSolver(undefined);
  const original = solveIntMinMax(test, { exactVerification: false });
  setNativeIntegerSolver(begin);
  equal(original, solveIntMinMax(test, { exactVerification: false }));
  assert.deepEqual(test, before);
}
setNativeIntegerSolver(undefined); kernel?.dispose();
console.log('Native MIP: reduced burger scaling, original equations, symmetric objective proof, grouped recipes, budgets and failure recovery passed.');
