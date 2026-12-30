import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

const assert = {
  ok(value: unknown, message = 'Expected a truthy value') { if (!value) throw new Error(message); },
  equal(actual: unknown, expected: unknown, message = 'Values differ') {
    if (actual !== expected) throw new Error(`${message}: ${String(actual)} != ${String(expected)}`);
  },
};

const near = (actual: number, expected: number, label: string) => assert.ok(
  Math.abs(actual - expected) < 1e-5, `${label}: ${actual} != ${expected}`);
const count = (result: SolveResult, id: string) => result.scales.filter((value) => value.driver === id)
  .reduce((sum, value) => sum + value.value, 0);
const stock = (result: SolveResult, id: string) => result.materialSurplusBalances!.find((value) => value.material === id)!;
const fixedSource = { id: 'source', fixedCount: 1, fixedCountOrigin: 'user' as const,
  recipes: [{ id: 'source', rates: { A: 100 } }] };
const process = { id: 'process', recipes: [{ id: 'process', rates: { A: -1, B: 0.8 } }] };
const base: Graph = { drivers: [fixedSource, process], boundaries: [
  { material: 'A', exportOnly: true, surplusPolicy: 'hold' },
  { material: 'B', exportOnly: true },
] };
const numeric = (graph: Graph) => solveMinMax(graph, { exactVerification: false });

const held = numeric(base);
assert.equal(held.status, 'determined'); near(count(held, 'process'), 0, 'hold does not drive processing');
near(stock(held, 'A').surplus, 100, 'hold stock');
const all = numeric({ ...base, boundaries: [
  { material: 'A', minExport: 20, exportOnly: true, surplusPolicy: 'all' },
  { material: 'B', exportOnly: true },
] });
assert.equal(all.status, 'determined'); near(count(all, 'process'), 80, 'delivery and all coexist');
near(stock(all, 'A').actualExport, 20, 'delivery reserved'); near(stock(all, 'A').surplus, 0, 'all leaves no extra');
const deliveryAndStock = numeric({ ...base, boundaries: [
  { material: 'A', minExport: 20, exportOnly: true, surplusPolicy: 'hold' },
  { material: 'B', exportOnly: true, surplusPolicy: 'hold' },
] });
near(stock(deliveryAndStock, 'A').actualExport, 20, 'hold preserves reserved delivery');
near(count(deliveryAndStock, 'process'), 0, 'delivery does not force optional processing');
near(stock(deliveryAndStock, 'A').surplus, 80, 'delivery remainder held here');
const cap: Graph = { drivers: [process], boundaries: [
  { material: 'A', maxImport: 100, importOnly: true, surplusPolicy: 'all' },
  { material: 'B', exportOnly: true },
] };
const capped = numeric(cap); near(count(capped, 'process'), 0, 'all never forces an input cap');
near(stock(capped, 'A').actualImport, 0, 'unused allowance is not imported');
const drivenCap = numeric({ ...cap, boundaries: cap.boundaries.map(boundary => boundary.material === 'A'
  ? { ...boundary, maximizeImport: true } : boundary) });
near(count(drivenCap, 'process'), 100, 'all preserves an explicitly declared supply-utilization goal');
const blockedAll = numeric({ drivers: [fixedSource], boundaries: [{ material: 'A', exportOnly: true, surplusPolicy: 'all' }] });
assert.equal(blockedAll.status, 'conflict', 'mandatory inflow without a destination must fail');
assert.ok(blockedAll.conflict?.materialIds.includes('A'), 'must-use stock is highlighted with conflicting conditions');
assert.equal(blockedAll.materialSurplusIssues?.[0]?.reason, 'must-use-conflict');

const protectedDemand = numeric({ ...base, boundaries: [
  { material: 'A', exportOnly: true, surplusPolicy: 'hold' },
  { material: 'B', minExport: 8, exportOnly: true },
] });
near(count(protectedDemand, 'process'), 10, 'hold cannot inflate an explicit output quantity');
near(stock(protectedDemand, 'A').surplus, 90, 'unrequested product is not invented');

const cycle: Graph = { drivers: [fixedSource, process,
  { id: 'return', recipes: [{ id: 'return', rates: { B: -1, A: 0.8 } }] }], boundaries: [
  { material: 'A', exportOnly: true, surplusPolicy: 'all' },
  { material: 'B', exportOnly: true, surplusPolicy: 'all' },
] };
const circular = numeric(cycle);
assert.equal(circular.status, 'determined'); near(count(circular, 'process'), 2500 / 9, 'joint real cyclic balance');
near(count(circular, 'return'), 2000 / 9, 'return counted once');
const idleCycle = numeric({ ...cycle, boundaries: cycle.boundaries.map((boundary) => ({
  ...boundary, surplusPolicy: 'hold',
})) });
near(count(idleCycle, 'process'), 0, 'default stock does not activate a return loop');
near(stock(idleCycle, 'A').surplus, 100, 'fixed inflow remains visible at its own pool');
const lossless = numeric({ ...cycle, drivers: [fixedSource,
  { id: 'p', recipes: [{ id: 'p', rates: { A: -1, B: 1 } }] },
  { id: 'q', recipes: [{ id: 'q', rates: { B: -1, A: 1 } }] }], });
assert.equal(lossless.status, 'conflict', 'lossless closed cycle cannot dispose an inflow');

const branched = numeric({ ...base, drivers: [fixedSource, { ...process, capCount: 30 },
  { id: 'alternative', recipes: [{ id: 'alternative', rates: { A: -1, C: 0.5 } }] }],
  boundaries: [{ material: 'A', exportOnly: true, surplusPolicy: 'all' },
    { material: 'B', exportOnly: true, surplusPolicy: 'hold' },
    { material: 'C', exportOnly: true, surplusPolicy: 'hold' }] });
assert.equal(branched.status, 'underdetermined', 'equally valid branches require allocation without inventing user preference');
near(count(branched, 'process') + count(branched, 'alternative'), 100, 'branches jointly consume mandatory stock');
near(stock(branched, 'A').surplus, 0, 'branch balance has no remainder');
const discrete = solveIntMinMax({ drivers: [{ id: 'farm', discrete: true,
  recipes: [{ id: 'farm', rates: { F: 3, A: 2 } }] }], boundaries: [
  { material: 'F', minExport: 10, exportOnly: true, surplusPolicy: 'hold' },
  { material: 'A', exportOnly: true, surplusPolicy: 'hold' },
] }, { exactVerification: false });
assert.equal(discrete.integerSearch?.complete, true);
near(count(discrete, 'farm'), 4, 'integer plan can have unavoidable output remainder');
near(stock(discrete, 'A').surplus, 8, 'integer coproduct retained');
near(stock(discrete, 'F').requestedExport, 10, 'integer demand is unchanged');
near(stock(discrete, 'F').surplus, 2, 'integer excess is separate from requested delivery');

const recycling = (capAmount: number, policy: 'hold' | 'all'): Graph => ({
  drivers: [
    { id: 'production', recipes: [{ id: 'production', rates: { W: -1000, D: 800, F: 1 } }] },
    { id: 'recycle', recipes: [{ id: 'recycle', rates: { D: -100000, W: 75000 } }] },
  ], boundaries: [
    { material: 'W', maxImport: capAmount, importOnly: true },
    { material: 'F', minExport: 10, exportOnly: true, surplusPolicy: 'hold' },
    { material: 'D', exportOnly: true, surplusPolicy: policy },
  ],
});
const enoughWater = numeric(recycling(10000, 'hold'));
near(count(enoughWater, 'recycle'), 0, 'hold does not recycle merely to save mass-valued imports');
near(stock(enoughWater, 'D').surplus, 8000, 'hold retains waste when water suffices');
const scarceWater = numeric(recycling(6000, 'hold'));
near(count(scarceWater, 'recycle'), 4 / 75, 'hold still permits processing needed for hard demand');
const reuseWater = numeric(recycling(10000, 'all'));
near(count(reuseWater, 'production'), 10, 'recovery cannot grow its coproduct source');
near(count(reuseWater, 'recycle'), 0.08, 'finite waste can replace existing imports');
near(stock(reuseWater, 'D').surplus, 0, 'actual imported water decreases while waste is consumed');
near(reuseWater.externals.find((flow) => flow.material === 'W')!.value, 4000, 'return is counted once');
console.log('material surplus: default hold / must use all, deliveries, input caps, feedback and integer checks passed');

const efficient = solveIntMinMax({ drivers: [
  { id: 'many', discrete: true, recipes: [{ id: 'many', rates: { A: 1 } }] },
  { id: 'few', discrete: true, recipes: [{ id: 'few', rates: { A: 10, F: -1 } }] },
], boundaries: [
  { material: 'A', minExport: 10, exportOnly: true, surplusPolicy: 'hold' },
  { material: 'F', importOnly: true, surplusPolicy: 'hold' },
] }, { exactVerification: false });
near(count(efficient, 'few'), 1, 'stock handling preserves preference for fewer integer entities');
near(count(efficient, 'many'), 0, 'zero-input source is not a reason to inflate the entity count');
