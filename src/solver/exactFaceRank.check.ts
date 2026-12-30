// Run with VITE_RATTLE_KERNEL=0 and 1 under node --import tsx.
import { strict as assert } from 'node:assert';
import { solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

function solve(graph: Graph, label: string) {
  const result = solveIntMinMax(graph, { exactVerification: true });
  assert.deepEqual(result.verification, { complete: true, issues: [] }, label);
  assert.equal(result.status, 'underdetermined', label);
  return result;
}

type Quantity = SolveResult['scales' | 'edges' | 'externals'][number];
function multiple(item: Quantity | undefined, min: number, max: number, label: string) {
  assert.ok(item, label);
  assert.equal(item.determined, false, label);
  assert.equal(item.indeterminateReason, 'multiple-solutions', label);
  assert.ok(item.range, label);
  const close = (x: number, y: number) => Math.abs(x - y) <= 4 * Number.EPSILON * Math.abs(y);
  const strict = item.range.optimal ?? item.range;
  assert.ok(close(strict.min, min) && close(strict.max, max),
    `${label} expected [${min}, ${max}], got [${strict.min}, ${strict.max}]`);
}

// Both balances say x = 2y + 6z. With x+y+z = 1, the endpoints are
// (2/3,1/3,0) and (6/7,0,1/7). All recipes carry the same unit cost.
// Changing units may amplify floating elimination errors but cannot add a pivot.
for (const unit of [1, 10_000_000]) {
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
    const label = `dependent balances, unit=${unit}, order=${order}`;
    const recipes = order.map(i => {
      const t = [-1, 2, 6][i] * unit;
      return { id: ['x', 'y', 'z'][i], rates: { A: 15 * t, B: 14 * t } };
    });
    const result = solve({ drivers: [{ id: 'D', fixedCount: 1, recipes }], boundaries: [] }, label);
    const scale = (id: string) => result.scales.find(s => s.recipe === id);
    multiple(scale('x'), 2 / 3, 6 / 7, label + ' x');
    multiple(scale('y'), 0, 1 / 3, label + ' y');
    multiple(scale('z'), 0, 1 / 7, label + ' z');
    assert.equal(result.edges.length, 2, label);
    assert.ok(result.edges.every(edge => edge.determined), label);
  }
}

// With p+q fixed, total exports are fixed too. Either material can account
// for all or none of that total. At n=24 only the rate falls below the
// elimination threshold. At n=40 the exact width 2^-30 also falls below
// the numerical display cutoff. Both endpoint values are binary64 exact.
for (const n of [23, 24, 40]) for (const reverseRecipes of [false, true]) for (const reversePorts of [false, true]) {
  const label = `rate=2^-${n}, reverse recipes=${reverseRecipes}, reverse ports=${reversePorts}`;
  const rate = 2 ** -n, count = 1024, total = count * rate;
  const recipes = ['A', 'B'].map(id => ({ id, rates: { [id]: rate } }));
  const boundaries = ['A', 'B'].map(material => ({ material, exportOnly: true }));
  if (reverseRecipes) recipes.reverse();
  if (reversePorts) boundaries.reverse();
  const result = solve({ drivers: [{ id: 'D', fixedCount: count, recipes }], boundaries }, label);
  for (const id of ['A', 'B']) {
    multiple(result.scales.find(s => s.recipe === id), 0, count, label + ' scale ' + id);
    multiple(result.edges.find(e => e.material === id), 0, total, label + ' edge ' + id);
    multiple(result.externals.find(e => e.material === id), -total, 0, label + ' port ' + id);
  }
}

// A and B are exactly tied. C is a near tie only. W has different
// values on A and B, but its maximum on the optimum is 2, never 4.
for (const reverse of [false, true]) {
  const recipes = ['A', 'B', 'C'].map((id, i) => ({ id, rates: { [id]: 1, W: 1 << i } }));
  const boundaries = [
    ...recipes.map(({ id }) => ({ material: id, penalty: 0.001 + (id === 'C' ? 5e-8 : 0), exportOnly: true })),
    { material: 'W', penalty: 0, exportOnly: true },
  ];
  if (reverse) { recipes.reverse(); boundaries.reverse(); }
  const result = solve({ drivers: [{ id: 'D', fixedCount: 1, recipes }], boundaries }, 'near tie alongside a true tie');
  assert.equal(result.scales.find(s => s.recipe === 'C')?.indeterminateReason, 'near-tie');
  multiple(result.edges.find(e => e.material === 'W'), 1, 2, 'strict outputs');
  multiple(result.externals.find(e => e.material === 'W'), -2, -1, 'strict exports');
  assert.deepEqual(result.edges.find(e => e.material === 'W')?.range,
    { min: 1, max: 4, optimal: { min: 1, max: 2 } });
  assert.deepEqual(result.externals.find(e => e.material === 'W')?.range,
    { min: -4, max: -1, optimal: { min: -2, max: -1 } });
}

console.log('Exact optimal face ranges survive dependent rows, near ties and small rates.');
