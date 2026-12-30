import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import loadHighs from 'highs';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';
import { createHighsProbeKernel } from './highsProbeKernel';
import { createHighsMipKernel } from './highsMipKernel';
import { setNumericProbeSolver } from '@engine-test/numericProbeBackend';
import { setNativeIntegerSolver } from '@engine-test/nativeIntegerBackend';

// Wasm runs synchronously; only the parent can enforce a hard test deadline if
// a future backend regression again ignores its internal time limit.
if (!process.argv.includes('--oracle-child')) {
  const child = spawnSync(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), '--oracle-child'],
    { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  process.stdout.write(child.stdout ?? ''); process.stderr.write(child.stderr ?? '');
  assert.equal(child.status, 0, `Bounded oracle did not finish successfully: ${child.error ?? child.signal ?? child.status}`);
  process.exit(0);
}

// Independent finite enumeration: no LP, graph compiler, objective helpers or
// solver-produced baseline participates in deciding whether a vector is legal.
// Multi-driver general graphs check feasibility, not an invented count-first
// objective: production preserves supply and continuous-plan preferences first.
type Case = { name: string; graph: Graph; objective?: 'feed' | 'count' };
let seed = 0x531ca11;
const integer = (lo: number, hi: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return lo + seed % (hi - lo + 1);
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-7;
function net(graph: Graph, counts: number[]) {
  const values = new Map<string, number>();
  graph.drivers.forEach((driver, i) => Object.entries(driver.recipes[0].rates).forEach(([m, rate]) => {
    values.set(m, (values.get(m) ?? 0) + rate * counts[i]);
  }));
  return values;
}
function legal(graph: Graph, counts: number[]): boolean {
  if (graph.drivers.some((d, i) => counts[i] < -1e-7 || counts[i] > d.capCount! + 1e-7
    || !near(counts[i], Math.round(counts[i])) || (d.fixedCount != null && !near(counts[i], d.fixedCount)))) return false;
  const flows = net(graph, counts);
  for (const material of new Set([...flows.keys(), ...graph.boundaries.map(b => b.material)])) {
    const value = flows.get(material) ?? 0;
    const boundary = graph.boundaries.find(b => b.material === material);
    if (!boundary) { if (!near(value, 0)) return false; continue; }
    if (boundary.exportOnly && value < -1e-7) return false;
    if (boundary.importOnly && value > 1e-7) return false;
    if (boundary.maxImport != null && value < -boundary.maxImport - 1e-7) return false;
    if (boundary.minExport != null && value < boundary.minExport - 1e-7) return false;
  }
  return true;
}
function enumerate(graph: Graph): number[][] {
  const result: number[][] = [], counts: number[] = [];
  const visit = (i: number) => {
    if (i === graph.drivers.length) { if (legal(graph, counts)) result.push([...counts]); return; }
    const d = graph.drivers[i];
    for (let count = d.fixedCount ?? 0; count <= (d.fixedCount ?? d.capCount!); count++) {
      counts[i] = count; visit(i + 1);
    }
  };
  visit(0); return result;
}
const cases: Case[] = [];
for (let i = 0; i < 160; i++) {
  const drivers = Array.from({ length: integer(2, 4) }, (_, j) => ({
    id: `d${j}`, discrete: true, capCount: integer(1, 4),
    ...(i % 5 === 0 && j === 0 ? { fixedCount: integer(0, 1) } : {}),
    recipes: [{ id: `r${j}`, rates: { Feed: -integer(1, 4), A: integer(0, 4), B: integer(0, 4) } }],
  }));
  cases.push({ name: `branch-${i}`, graph: { drivers, boundaries: [
    { material: 'Feed', maxImport: integer(1, 18), importOnly: true },
    { material: 'A', minExport: integer(1, 12), exportOnly: true },
    { material: 'B', minExport: integer(1, 12), exportOnly: true },
  ] } });
}
for (let i = 0; i < 80; i++) {
  const amount = integer(1, 12), ratio = integer(1, 4);
  cases.push({ name: `closed-cycle-${i}`, graph: {
    drivers: [
      { id: 'source', fixedCount: 1, discrete: true, capCount: 1, recipes: [{ id: 's', rates: { X: amount } }] },
      { id: 'forward', discrete: true, capCount: 4, recipes: [{ id: 'f', rates: { X: -ratio, Y: 2 } }] },
      { id: 'recycle', discrete: true, capCount: 4, recipes: [{ id: 'r', rates: { Y: -3, X: 1, Product: 1 } }] },
    ], boundaries: [{ material: 'Product', minExport: i % 3, exportOnly: true }],
    strictClosedMaterials: ['X', 'Y'], mustProcessMaterials: ['X', 'Y'],
  } });
}
for (let i = 0; i < 80; i++) {
  cases.push({ name: `supply-${i}`, objective: 'feed', graph: {
    drivers: Array.from({ length: 3 }, (_, j) => ({ id: `d${j}`, discrete: true, capCount: 4,
      recipes: [{ id: `r${j}`, rates: { Feed: -integer(1, 8), Product: integer(1, 3) } }] })),
    boundaries: [{ material: 'Feed', maxImport: integer(1, 24), maximizeImport: true, importOnly: true },
      { material: 'Product', exportOnly: true }],
  } });
  cases.push({ name: `single-count-${i}`, objective: 'count', graph: {
    drivers: [{ id: 'producer', discrete: true, capCount: 6,
      recipes: [{ id: 'p', rates: { Feed: -1, A: integer(1, 5), B: integer(1, 5) } }] }],
    boundaries: [{ material: 'Feed', importOnly: true },
      { material: 'A', minExport: integer(1, 20), exportOnly: true },
      { material: 'B', minExport: integer(1, 20), exportOnly: true }],
  } });
}
cases.push({ name: 'presolve-stall', graph: JSON.parse(readFileSync(new URL('./fixtures/mip-presolve-stall.json', import.meta.url), 'utf8')).graph });
const highs = await loadHighs(), lp = createHighsProbeKernel(highs), mip = createHighsMipKernel(highs);
let feasible = 0, impossible = 0, comparisons = 0;
const failures: unknown[] = [];
try {
  for (const test of cases) {
    const candidates = enumerate(test.graph), input = structuredClone(test.graph);
    if (candidates.length) feasible++; else impossible++;
    for (const native of [false, true]) {
      console.log(`Oracle ${test.name}: ${native ? 'native' : 'original'}`);
      setNumericProbeSolver(native ? lp.solve : undefined);
      setNativeIntegerSolver(native ? mip.begin : undefined);
      try {
        const result = solveIntMinMax(test.graph, { exactVerification: false, maxSearchNodes: 4096 });
        assert.deepEqual(test.graph, input, 'Input mutation');
        assert.equal(result.status === 'conflict', candidates.length === 0, 'Finite feasibility disagreement');
        if (candidates.length) {
          assert.notEqual(result.integerSearch?.complete, false, 'Budget exhausted on bounded graph');
          assert.equal(result.verification?.complete, true, 'Unverified result');
          const counts = test.graph.drivers.map(d => result.scales.filter(s => s.driver === d.id).reduce((sum, s) => sum + s.value, 0));
          assert.ok(legal(test.graph, counts), `Illegal published vector ${counts}`);
          if (test.objective === 'feed') assert.ok(near(-net(test.graph, counts).get('Feed')!,
            Math.max(...candidates.map(c => -net(test.graph, c).get('Feed')!))), 'Supply target is not globally maximal');
          if (test.objective === 'count') assert.ok(near(counts[0], Math.min(...candidates.map(c => c[0]))), 'Single producer is not minimal');
        }
        comparisons++;
      } catch (error) {
        failures.push({ name: test.name, native, graph: test.graph, candidates, error: String(error) });
      }
    }
  }
  // Two recipes may run fractionally while their shared entity count is integer.
  for (let n = 1; n <= 8; n++) for (const fraction of [.25, .5, .75]) {
    const graph: Graph = { drivers: [{ id: 'mixed', discrete: true, capCount: 8,
      recipes: [{ id: 'a', rates: { A: 1 } }, { id: 'b', rates: { B: 1 } }] }],
      boundaries: [{ material: 'A', minExport: n - fraction, exportOnly: true },
        { material: 'B', minExport: fraction, exportOnly: true }] };
    const result = solveIntMinMax(graph, { exactVerification: false });
    assert.equal(result.status, 'determined');
    assert.ok(near(result.scales.reduce((sum, s) => sum + s.value, 0), n));
    assert.ok(result.scales.some(s => !near(s.value, Math.round(s.value))));
  }
  assert.ok(feasible > 100 && impossible > 20, 'Generator must exercise both sides');
  assert.ok(mip.stats().mipCalls > 0, 'Native route must actually enter MIP');
  console.log(JSON.stringify({ seed: '0x531ca11', cases: cases.length, feasible, impossible, comparisons, groupedRecipeCases: 24, native: mip.stats(), failures }, null, 2));
  assert.equal(failures.length, 0, 'Independent bounded oracle failed; complete cases printed above');
} finally {
  setNumericProbeSolver(undefined); setNativeIntegerSolver(undefined); lp.dispose(); mip.dispose();
}
