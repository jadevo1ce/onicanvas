import { strict as assert } from 'node:assert';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';

// The continuous ideal uses 1/(a + b*r) farms. One is the closest feasible
// integer, so both routes share every objective before sink priority.
const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1]];
function solve(order: number[], exactVerification: boolean, a: number, b: number, r: number, closed?: 'A' | 'B') {
  const drivers: Graph['drivers'] = [
    { id: 'Demand', fixedCount: 1, recipes: [{ id: 'eat', rates: { Food: -1 } }] },
    { id: 'Farm', discrete: true, recipes: [{ id: 'grow', rates: { A: a, B: b } }] },
    { id: 'PoolA', recipes: [{ id: 'viaA', rates: { A: -1, Food: 1 } }] },
    { id: 'PoolB', recipes: [{ id: 'viaB', rates: { B: -1, Food: r } }] },
  ];
  const graph: Graph = {
    drivers: order.map(i => drivers[i]),
    boundaries: [],
    strictClosedMaterials: closed ? ['Food', closed] : ['Food'],
  };
  const result = solveIntMinMax(graph, { exactVerification });
  const label = JSON.stringify({ order, exactVerification, a, b, r, closed });
  assert.equal(result.integerSearch?.complete, true, label);
  assert.deepEqual(result.verification, { complete: true, issues: [] }, label);
  assert.equal(result.conflict, undefined, label);
  const scale = (id: string) => result.scales.find(s => s.driver === id)!;
  const outlet = (id: string) => result.externals.find(e => e.material === id);
  for (const id of ['Farm', 'Demand']) {
    assert.equal(scale(id).determined, true, label);
    assert.equal(scale(id).value, 1, label);
  }
  assert.ok(result.externals.every(e => (e.material === 'A' || e.material === 'B') && e.value <= 0), label);
  if (closed) assert.equal(outlet(closed), undefined, label);
  const u = scale('PoolA').value, v = scale('PoolB').value;
  const wasteA = -(outlet('A')?.value ?? 0), wasteB = -(outlet('B')?.value ?? 0);
  assert.ok(Math.abs(u + r * v - 1) < 1e-10, label);
  assert.ok(Math.abs(u + wasteA - a) < 1e-10 && Math.abs(v + wasteB - b) < 1e-12, label);
  return { result, label, scale, outlet, u, v, wasteA, wasteB };
}

for (const order of orders) for (const exact of [true, false]) {
  // With a=b=r=1 all points u+v=1 have one unit of total waste and
  // identical running cost. Either outlet can be zero at a vertex.
  const tie = solve(order, exact, 1, 1, 1);
  assert.equal(tie.result.status, 'underdetermined', tie.label);
  const equal = (x: number, y: number) => exact ? x === y : Math.abs(x - y) < 1e-12;
  for (const id of ['A', 'B']) {
    const pool = tie.scale('Pool' + id);
    const spill = tie.outlet(id);
    assert.ok(spill, tie.label);
    assert.equal(pool.determined, false, tie.label);
    assert.equal(spill.determined, false, tie.label);
    assert.equal(pool.indeterminateReason, 'multiple-solutions', tie.label);
    assert.equal(spill.indeterminateReason, 'multiple-solutions', tie.label);
    assert.ok(pool.range && equal(pool.range.min, 0) && equal(pool.range.max, 1), tie.label);
    assert.ok(spill.range && equal(spill.range.min, -1) && equal(spill.range.max, 0), tie.label);
  }
  // Either explicit closure is binding and selects its own unique endpoint.
  for (const closed of ['A', 'B'] as const) {
    const point = solve(order, exact, 1, 1, 1, closed);
    assert.equal(point.result.status, 'determined', point.label);
    assert.ok(point.u === (closed === 'A' ? 1 : 0), point.label);
    assert.ok(point.v === (closed === 'B' ? 1 : 0), point.label);
  }

  // Here the cheaper route consumes all A. Only a certified zero may
  // disappear from the display, while B remains a genuine positive spill.
  const unique = solve(order, exact, 1, 0.25, 2);
  assert.equal(unique.result.status, 'determined', unique.label);
  assert.equal(unique.outlet('B')?.value, -0.25, unique.label);
  if (exact) assert.equal(unique.outlet('A'), undefined, unique.label);
  else assert.ok(unique.outlet('A')?.value === 0, unique.label);

  // At a=2, u+r*v=1 gives total spill 1+b+(r-1)*v. Both outlets have
  // equal priority, so v=0 is strictly best for r>1. Closing B forces
  // v=b and increases waste even when b is below the old 1e-6 cutoff.
  for (const [b, r] of [[5e-7, 200_000], [2 ** -21, 2 ** 18], [1e-6, 200_000], [2 ** -19, 2 ** 18]]) {
    const best = solve(order, exact, 2, b, r);
    const forced = solve(order, exact, 2, b, r, 'B');
    assert.equal(best.result.status, 'determined', best.label);
    assert.equal(forced.result.status, 'determined', forced.label);
    assert.ok(best.outlet('B')?.determined, best.label);
    assert.ok(Math.abs(best.wasteB - b) < b * 1e-8, best.label);
    assert.ok(Math.abs(best.u - 1) < 1e-10 && Math.abs(best.v) < 1e-12, best.label);
    assert.ok(Math.abs(forced.v - b) < b * 1e-8, forced.label);
    const extra = forced.wasteA - (best.wasteA + best.wasteB);
    assert.ok(extra > 0 && Math.abs(extra - (r - 1) * b) < 1e-10, best.label);
  }
}
// The raw binary64 seed rate divided by three exceeds 8 * (5/18) by
// 1/10133099161583616. The displayed Food value can round to zero despite
// this real surplus. Supplying the exact seed rate closes both outlets.
for (const mode of ['binary64', 'exact', 'user'] as const) {
  const graph: Graph = {
    drivers: [
      { id: 'Demand', fixedCount: 8, recipes: [{ id: 'eat', rates: { Food: -5 / 18 },
        exactRates: { Food: { numerator: '-5', denominator: '18' } } }] },
      { id: 'Farm', discrete: true, recipes: [{ id: 'grow', rates: { Seed: 20 / 3 },
        exactRates: mode === 'binary64' ? undefined : { Seed: { numerator: '20', denominator: '3' } } }] },
      { id: 'Cook', recipes: [{ id: 'bake', rates: { Seed: -120, Food: 40 },
        exactRates: { Seed: { numerator: '-120', denominator: '1' }, Food: { numerator: '40', denominator: '1' } } }] },
    ],
    boundaries: mode === 'user' ? [{ material: 'Food', exportOnly: true, directionOrigin: 'user' }] : [],
  };
  const result = solveIntMinMax(graph, { exactVerification: true });
  assert.equal(result.integerSearch?.complete, true, mode);
  assert.deepEqual(result.verification, { complete: true, issues: [] }, mode);
  assert.equal(result.status, 'determined', mode);
  assert.deepEqual(result.externals.map(e => e.material), mode === 'exact' ? [] : ['Food'], mode);
  if (mode === 'user') assert.ok(result.externals[0].value === 0);
}

// For one plant, converting x in [1, 40] always spills 39*k in total.
// Main charges 1e-6 per converter, so x=1 is strictly best. With k=100
// this is only 1e-8 per unit of the auxiliary Dirt outlet.
for (const k of [1, 100]) for (const sourced of [false, true]) {
  const recipe = (id: string, rates: Record<string, number>) => ({
    id, rates,
    exactRates: sourced ? Object.fromEntries(Object.entries(rates).map(([material, rate]) =>
      [material, { numerator: String(rate), denominator: '1' }])) : undefined,
  });
  const graph: Graph = {
    drivers: [
      { id: 'Plant', discrete: true, recipes: [recipe('grow', { Sand: 40 * k })] },
      { id: 'Process', recipes: [recipe('compost', { Sand: -k, Dirt: k })] },
      { id: 'Demand', fixedCount: 1, recipes: [recipe('use', { Dirt: -k })] },
    ],
    boundaries: [],
  };
  for (const exactVerification of [true, false]) {
    const result = solveIntMinMax(graph, { exactVerification });
    const label = JSON.stringify({ k, sourced, exactVerification });
    assert.equal(result.integerSearch?.complete, true, label);
    assert.deepEqual(result.verification, { complete: true, issues: [] }, label);
    assert.equal(result.status, 'determined', label);
    assert.equal(result.scales.length, 3, label);
    assert.ok(result.scales.every(s => s.determined && s.value === 1), label);
    assert.equal(result.externals.find(e => e.material === 'Sand')?.value, -39 * k, label);
    assert.ok((result.externals.find(e => e.material === 'Dirt')?.value ?? 0) === 0, label);
  }
}

console.log('✅ 整数余量口保留完整最优面、严格更优的微小余量和显式闭合条件');
