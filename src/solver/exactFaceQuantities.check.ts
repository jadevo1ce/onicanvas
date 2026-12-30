// VITE_RATTLE_KERNEL=0 and 1, node --import tsx src/solver/exactFaceQuantities.check.ts
import { strict as assert } from 'node:assert';
import { solveMinMax, solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

type Quantity = Pick<SolveResult['edges'][number], 'value' | 'determined' | 'indeterminateReason' | 'range'>;
const rational = (n: number | bigint, d: number | bigint) => ({ numerator: String(n), denominator: String(d) });
const edge = (r: SolveResult, material: string, driver = 'D') =>
  r.edges.find(e => e.driver === driver && e.material === material);
const external = (r: SolveResult, material: string) => r.externals.find(e => e.material === material);

function solve(graph: Graph, label: string, run = solveMinMax) {
  const r = run(graph, { exactVerification: true });
  assert.deepEqual(r.verification, { complete: true, issues: [] }, label);
  return r;
}

function fixed(q: Quantity | undefined, value: number, label: string) {
  assert.ok(q, label);
  assert.equal(q.determined, true, label);
  assert.equal(q.indeterminateReason, undefined, label);
  assert.ok(q.value === value, `${label} expected ${value}, got ${q.value}`);
}

function incomplete(q: Quantity | undefined, label: string) {
  assert.ok(q, label);
  assert.equal(q.determined, false, label);
  assert.equal(q.indeterminateReason, 'verification-incomplete', label);
  assert.equal(q.range, undefined, label);
  return q;
}

function range(q: Quantity | undefined, min: number, max: number, label: string, reason = 'multiple-solutions') {
  assert.ok(q, label);
  assert.equal(q.determined, false, label);
  assert.equal(q.indeterminateReason, reason, label);
  assert.ok(q.range, label);
  const strict = q.range.optimal ?? q.range;
  assert.ok(q.range.min <= strict.min && strict.max <= q.range.max, label + ' display bounds');
  // All endpoints below have an exactly known binary64 image. Either zero
  // sign is fine, but a tolerance could erase the interval under test.
  assert.ok(strict.min === min && strict.max === max,
    `${label} expected [${min}, ${max}], got [${strict.min}, ${strict.max}]`);
  assert.ok(min <= q.value && q.value <= max, `${label} witness ${q.value} outside [${min}, ${max}]`);
}

// Mixing the recipes continuously reaches zero, even if one endpoint is
// below the UI tolerance. On the same side of zero that endpoint survives.
for (const tiny of [2 ** -30, 2 ** -70, Number.MIN_VALUE]) for (const sign of [-1, 1]) {
  for (const crosses of [true, false]) {
    const a = sign * tiny, b = crosses ? -sign : sign;
    const label = `signed flow ${a}, ${b}`;
    const r = solve({
      drivers: [{ id: 'D', fixedCount: 1, reportRangeFor: 'A', recipes: [
        { id: 'small', rates: { A: a } }, { id: 'unit', rates: { A: b } },
      ] }],
      boundaries: [{ material: 'A', penalty: 0, penaltyIn: 0 }],
    }, label);
    range(edge(r, 'A'), crosses ? 0 : tiny, 1, label);
    range(external(r, 'A'), Math.min(-a, -b), Math.max(-a, -b), label + ' external');
  }
}

// The balance is x/d + y = 1, with an idle recipe taking up the remaining
// scale. Neither the sign nor which recipe is basic can change that identity.
for (const d of [3, 49]) for (const sign of [-1, 1]) for (const reverse of [false, true]) {
  const label = `sourced balance ${sign}/${d}, reverse=${reverse}`;
  const recipes: Graph['drivers'][number]['recipes'] = [
    { id: 'fraction', rates: { A: sign / d }, exactRates: { A: rational(sign, d) } },
    { id: 'unit', rates: { A: sign } },
    { id: 'idle', rates: { B: 1 } },
  ];
  const r = solve({
    drivers: [
      { id: 'D', fixedCount: d, reportRangeFor: 'A', recipes: reverse ? recipes.reverse() : recipes },
      { id: 'Goal', fixedCount: 1, recipes: [{ id: 'other', rates: { A: -sign } }] },
    ],
    boundaries: [{ material: 'B', exportOnly: true, penalty: 0 }],
    strictClosedMaterials: ['A'],
  }, label);
  fixed(edge(r, 'A'), 1, label);
  range(edge(r, 'B'), 0, d - 1, label + ' idle');
}

// x/3 - y is identically zero, including when rounding the first coefficient
// before multiplying by x would manufacture a visible, nonzero range.
for (const size of [1, 2 ** 40]) {
  const label = `sourced zero at ${size}`;
  const r = solve({
    drivers: [{ id: 'D', fixedCount: size, recipes: [
      { id: 'positive', rates: { A: 1 / 3 }, exactRates: { A: rational(1, 3) } },
      { id: 'negative', rates: { A: -1 } }, { id: 'idle', rates: {} },
    ] }],
    boundaries: [], strictClosedMaterials: ['A'],
  }, label);
  fixed(edge(r, 'A'), 0, label);
  range(r.scales.find(s => s.recipe === 'positive'), 0, 3 * size / 4, label + ' positive');
}

// A source pin is an exact RHS. Multiplying its rounded placeholder by 49
// instead would return 0.9999999999999999 on the edge but 1 at the port.
for (const sign of [-1, 1]) {
  const label = `source count times ${sign * 49}`;
  const r = solve({
    drivers: [{ id: 'D', fixedCount: 1 / 49, exactFixedCount: rational(1, 49),
      recipes: [{ id: 'p', rates: { A: sign * 49 } }] }],
    boundaries: [{ material: 'A', penalty: 0, penaltyIn: 0 }],
  }, label);
  fixed(edge(r, 'A'), 1, label);
  fixed(external(r, 'A'), -sign, label + ' external');
}

// A boundary without replayable units deliberately keeps its IEEE row.
// The edge and external must query the same equation in either encoding.
for (const legacy of [false, true]) {
  const label = `boundary coefficient encoding, legacy=${legacy}`;
  const r = solve({
    drivers: [{ id: 'D', fixedCount: 49, recipes: [
      { id: 'p', rates: { A: 1 / 49 }, exactRates: { A: rational(1, 49) } },
    ] }],
    boundaries: [{ material: 'A', maxImport: 10, ...(legacy ? {} : { exactLimit: rational(10, 1) }) }],
  }, label);
  const value = legacy ? (1 / 49) * 49 : 1;
  fixed(edge(r, 'A'), value, label);
  fixed(external(r, 'A'), -value, label + ' external');
}

function supplyGroup() {
  return {
    id: 'supply', material: 'A', regionId: 'local',
    regionDriverIds: ['D'], producerDriverIds: ['D'], recipients: [],
  };
}

// A one-sided breakpoint derives its active side from the signed rate.
// Gross pairs, when supplied, have their own input and output coefficients.
for (const sign of [-1, 1]) for (const explicit of [false, true]) {
  const label = `breakpoint flow, sign=${sign}, explicit=${explicit}`;
  const input = 1 + (sign < 0 ? 1 / 49 : 0), output = 1 + (sign > 0 ? 1 / 49 : 0);
  const r = solve({
    drivers: [{ id: 'D', fixedCount: 49, recipes: [{
      id: 'p', rates: { A: sign / 49 }, exactRates: { A: rational(sign, 49) },
      ...(explicit ? { materialFlows: { A: { input, output } } } : {}),
    }] }],
    boundaries: [{ material: 'A', balanceBreakpoint: true }],
    breakpointSupplies: [],
    breakpointSupplyQueries: sign < 0 ? [] : [supplyGroup()],
  }, label);
  if (sign > 0) {
    // A downstream lock must inherit 49 * (1/49), including its exact source.
    const transfer = r.breakpointSupplyFlows?.find(f => f.id === 'supply');
    fixed(transfer, 1, label + ' supply');
    assert.deepEqual(transfer?.exactValue, rational(1, 1), label + ' supply');
  }
  const port = edge(r, 'A');
  fixed(port, 1, label);
  fixed(port?.materialFlow?.input, explicit ? input * 49 : Math.max(0, -sign), label + ' input');
  fixed(port?.materialFlow?.output, explicit ? output * 49 : Math.max(0, sign), label + ' output');
}

// A and B have identical numeric coefficients. Only A equals the pinned
// total. B's distinct endpoints have the same public binary64 approximation.
// Three recipes leave two free coordinates, so one line cannot determine
// the range of the sourced quantity.
for (const size of [2, 3]) for (const reverse of [false, true]) {
  const label = `same numeric query, distinct sources, size=${size}, reverse=${reverse}`;
  const d = 1n << 54n;
  const rates = reverse ? { B: 1, A: 1 } : { A: 1, B: 1 };
  const r = solve({
    drivers: [{ id: 'D', fixedCount: 1, recipes: [
      { id: 'extra', rates, exactRates: { B: rational(d + 1n, d) } },
      ...Array.from({ length: size - 1 }, (_, i) => ({ id: String(i), rates })),
    ] }],
    boundaries: ['A', 'B'].map(material => ({ material, penalty: 0, exportOnly: true })),
  }, label);
  fixed(edge(r, 'A'), 1, label + ' A');
  range(edge(r, 'B'), 1, 1, label + ' B');
  range(external(r, 'B'), -1, -1, label + ' external');
}

// The three variable outputs share endpoint witnesses. Their amount units,
// constant shifts and orientations differ. Reusing a projected value would
// give the wrong range even if the correct endpoint vectors were chosen.
for (const reverse of [false, true]) {
  const label = `proportional projections, reverse=${reverse}`;
  const recipes = [1, 2].map(i => ({
    id: String(i), rates: { A: i / 3, B: (7 - 2 * i) / 3, C: -i },
    exactRates: { A: rational(i, 3), B: rational(7 - 2 * i, 3) },
  }));
  const r = solve({
    drivers: [{ id: 'D', fixedCount: 3, recipes: reverse ? recipes.reverse() : recipes }],
    boundaries: ['A', 'B', 'C'].map(material => ({ material, penalty: 0, penaltyIn: 0 })),
  }, label);
  range(edge(r, 'A'), 1, 2, label + ' A');
  range(edge(r, 'B'), 3, 5, label + ' B');
  range(edge(r, 'C'), 3, 6, label + ' C');
  range(external(r, 'A'), -2, -1, label + ' external A');
  range(external(r, 'B'), -5, -3, label + ' external B');
  range(external(r, 'C'), 3, 6, label + ' external C');
}

// The two exact scales 1/2 ± 2^-55 round to the same double. Rounding
// separately before computing the net flow would turn a unit transfer into 0.
for (const sign of [-1, 1]) for (const run of [solveMinMax, solveIntMinMax]) {
  const label = `net cancellation, sign=${sign}, ${run.name}`;
  const r = solve({
    drivers: [
      { id: 'D', fixedCount: 1, recipes: [
        { id: 'p', rates: { A: 2 ** 54 } }, { id: 'q', rates: { A: -(2 ** 54) } },
      ] },
      { id: 'Goal', fixedCount: 1, recipes: [{ id: 'other', rates: { A: -sign } }] },
    ],
    boundaries: [], strictClosedMaterials: ['A'],
  }, label, run);
  const transfer = edge(r, 'A'), goal = edge(r, 'A', 'Goal');
  fixed(transfer, 1, label);
  fixed(goal, 1, label + ' goal');
  assert.equal(transfer?.dir, sign > 0 ? 'out' : 'in', label);
  assert.equal(goal?.dir, sign > 0 ? 'in' : 'out', label);
}

// Discreteness applies to the integer search, not to its LP relaxation.
for (const exponent of [30, 40]) {
  const label = `continuous relaxation 2^-${exponent}`;
  const graph: Graph = {
    drivers: [
      { id: 'D', discrete: true, recipes: [{ id: 'p', rates: { A: 2 ** exponent } }] },
      { id: 'Goal', fixedCount: 1, recipes: [{ id: 'q', rates: { A: -1 } }] },
    ],
    boundaries: [], strictClosedMaterials: ['A'],
  };
  const r = solve(graph, label);
  fixed(r.scales.find(s => s.driver === 'D'), 2 ** -exponent, label);
  fixed(edge(r, 'A'), 1, label + ' output');
  assert.equal(solveIntMinMax(graph, { exactVerification: true }).status, 'conflict', label);
}

// A known count cannot certify a rate with missing or stale provenance.
// The inactive hint must never turn into 3 * 2 = 6 units of reported flow.
for (const source of [undefined, rational(2, 1), rational(9, 0)]) {
  const label = `invalid required source ${source?.numerator ?? 'missing'}`;
  const r = solveMinMax({
    drivers: [{ id: 'D', fixedCount: 3, recipes: [{
      id: 'p', rates: { A: 1 / 3 }, requiresExactRates: true,
      ...(source ? { exactRates: { A: source } } : {}),
    }] }],
    boundaries: [{ material: 'A', exportOnly: true, penalty: 0 }],
  }, { exactVerification: true });
  assert.equal(r.verification?.complete, false, label);
  assert.ok(r.verification?.issues.some(i => i.reason === 'source-balance-unverified'
    && i.driverIds.includes('D') && i.materialIds.includes('A')), label);
  for (const q of [edge(r, 'A'), external(r, 'A')]) {
    assert.notEqual(Math.abs(incomplete(q, label).value), 6, label);
  }
}

// Even a legacy boundary cannot substitute a rounded user-facing rate for
// missing required evidence when constructing a downstream breakpoint lock.
for (const legacy of [false, true]) {
  const label = `unverified breakpoint source, legacy=${legacy}`;
  const r = solveMinMax({
    drivers: [{ id: 'D', fixedCount: 49, recipes: [
      { id: 'p', rates: { A: 1 / 49 }, requiresExactRates: true },
    ] }],
    boundaries: [{ material: 'A', balanceBreakpoint: true, ...(legacy ? { maxImport: 5 } : {}) }],
    breakpointSupplies: [], breakpointSupplyQueries: [supplyGroup()],
  }, { exactVerification: true });
  assert.equal(r.verification?.complete, false, label);
  const port = edge(r, 'A'), supply = r.breakpointSupplyFlows?.find(f => f.id === 'supply');
  incomplete(port, label + ' net');
  incomplete(port?.materialFlow?.output, label + ' output');
  incomplete(supply, label + ' supply');
  assert.equal(supply?.exactValue, undefined, label);
}

// An unrelated, missing source must stay visible as an issue. It cannot
// change the quantities on a component whose exact LP face remains available.
function withIssue(graph: Graph, partial: boolean, label: string) {
  if (!partial) return solve(graph, label);
  const r = solveMinMax({
    drivers: [...graph.drivers, { id: 'Fault', fixedCount: 1, recipes: [
      { id: 'missing', rates: { F: 1 }, requiresExactRates: true },
    ] }],
    boundaries: [...graph.boundaries, { material: 'F', exportOnly: true }],
  }, { exactVerification: true });
  assert.equal(r.verification?.complete, false, label);
  assert.ok(r.verification?.issues.some(i => i.reason === 'source-balance-unverified'
    && i.driverIds.includes('Fault') && i.materialIds.includes('F')), label);
  incomplete(external(r, 'F'), label + ' fault');
  return r;
}

for (const partial of [false, true]) for (const reverse of [false, true]) {
  const label = `partial=${partial}, reverse=${reverse}`;
  const ids = reverse ? ['B', 'A'] : ['A', 'B'];
  const small = withIssue({
    drivers: [{ id: 'D', fixedCount: 1024, recipes: ids.map(id => ({ id, rates: { [id]: 2 ** -40 } })) }],
    boundaries: ids.map(material => ({ material, exportOnly: true })),
  }, partial, label);
  for (const id of ids) {
    range(edge(small, id), 0, 2 ** -30, label + ' small ' + id);
    range(external(small, id), -(2 ** -30), 0, label + ' small external ' + id);
  }

  // A and B tie. C costs an extra 5e-8 and widens the display range.
  // Only the wide face can cross zero when C consumes four units.
  for (const c of [4, -4]) {
    const scenario = `${label}, C=${c}`;
    const recipes = ['A', 'B', 'C'].map((id, i) => ({ id, rates: { [id]: 1, W: [1, 2, c][i] } }));
    if (reverse) recipes.reverse();
    const tied = withIssue({
      drivers: [{ id: 'D', fixedCount: 1, recipes }],
      boundaries: [
        ...recipes.map(({ id }) => ({ material: id, penalty: 0.001 + (id === 'C' ? 5e-8 : 0), exportOnly: true })),
        { material: 'W', penalty: 0, penaltyIn: 0, exportOnly: c > 0 },
      ],
    }, partial, scenario);
    const w = edge(tied, 'W'), port = external(tied, 'W');
    range(w, 1, 2, scenario + ' W');
    range(port, -2, -1, scenario + ' W external');
    assert.equal(w?.range?.min, c > 0 ? 1 : 0, scenario + ' display W lower');
    assert.equal(w?.range?.max, 4, scenario + ' display W upper');
    assert.equal(port?.range?.min, c > 0 ? -4 : -2, scenario + ' display external lower');
    assert.equal(port?.range?.max, c > 0 ? -1 : 4, scenario + ' display external upper');
    range(edge(tied, 'C'), 0, 1, scenario + ' near tie', 'near-tie');
  }
}

console.log('Exact quantities preserve source units, signed ranges, witnesses and independent certified components.');
