// Cut endpoints inherit existing stock without importing to consume it. A real
// downstream requirement may instead settle a shortage at that same breakpoint.
import { strict as assert } from 'node:assert';
import { solveGraph, createSolveGraphRuntime, useStore } from '../store';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { anonymousCanvasBuilder } from './fixtures/balanceBreakpointCertification';
import { addEmptyUpstreamBranches } from './fixtures/emptyBreakpointUpstream';

const near = (actual: number | undefined, expected: number) => {
  assert.ok(actual != null && Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
};
const cases = [
  { a: 10, b: 5, rateA: 1, rateB: 1, discrete: false, demand: undefined, count: 5, netA: 5, netB: 0 },
  { a: 10, b: 5, rateA: 1, rateB: 1, discrete: true, demand: undefined, count: 5, netA: 5, netB: 0 },
  { a: 10, b: 5, rateA: 1, rateB: 1, discrete: false, demand: 10, count: 10, netA: 0, netB: -5 },
  { a: 10, b: 5, rateA: 1, rateB: 1, discrete: true, demand: 10, count: 10, netA: 0, netB: -5 },
  { a: 720, b: 10, rateA: 140, rateB: 3, discrete: true, demand: undefined, count: 3, netA: 300, netB: 1 },
];
const state = () => useStore.getState();
const authoredFacts = () => ({
  nodes: state().nodes.map(node => node.data.kind === 'material'
    ? { id: node.id, data: node.data }
    : { id: node.id, kind: node.data.kind, pinned: node.data.kind === 'process' && node.data.pinned,
        count: node.data.kind === 'process' && node.data.pinned ? node.data.count : undefined }),
  edges: state().edges.map(edge => ({ id: edge.id, source: edge.source, target: edge.target })),
});
state().setAutoSolve(false);
for (const test of cases) for (const reversed of [false, true]) {
  const builder = anonymousCanvasBuilder();
  builder.addMaterial('A', true); builder.addMaterial('B', true); builder.addMaterial('Product');
  builder.addDriver('source-A', { A: test.a }, { fixed: true });
  builder.addDriver('source-B', { B: test.b }, { fixed: true });
  builder.addDriver('processor', { A: -test.rateA, B: -test.rateB, Product: 1 }, { discrete: test.discrete });
  if (test.demand != null) builder.addDriver('consumer', { Product: -test.demand }, { fixed: true });
  const document = builder.document();
  if (reversed) { document.nodes.reverse(); document.edges.reverse(); }
  const original = structuredClone(document);
  const runtime = createSolveGraphRuntime();
  const result = solveGraph(document.nodes, document.edges, {}, runtime);
  assert.equal(result.conflict, null);
  assert.equal(result.solveTrace.status, 'determined');
  assert.equal(result.solveTrace.verification?.complete, true);
  near(result.solveTrace.processes.processor?.actualScale, test.count);
  const net = (id: string) => result.balance.find(entry => entry.nodeId === id)?.net ?? 0;
  near(net('A'), test.netA); near(net('B'), test.netB);
  assert.deepEqual(document, original);
  const warm = solveGraph(document.nodes, document.edges, {}, runtime);
  near(warm.solveTrace.processes.processor?.actualScale, test.count);
  assert.deepEqual(warm.balance, result.balance);
  assert.ok((warm.incrementalSolve?.cacheHits ?? 0) > 0);

  const graph = storeToLinear(document.nodes, document.edges, { autoSlackOpenEnds: true }).graph;
  for (const material of ['A', 'B']) {
    const boundary = graph.boundaries.find(entry => entry.material === material)!;
    assert.equal(boundary.exportOnly, undefined, 'A breakpoint is not a default export-only boundary');
    assert.equal(boundary.minimizeImport, true);
  }
  state().importCanvas(JSON.stringify(document));
  const authored = structuredClone(authoredFacts());
  state().calculateNow();
  assert.equal(state().conflict, null);
  near(state().solveTrace.processes.processor?.actualScale, test.count);
  assert.deepEqual(authoredFacts(), authored, 'Derived supply never becomes an authored fixed quantity');
  console.log(`✅ ${test.discrete ? 'integer' : 'continuous'} demand=${test.demand ?? 'none'} ${reversed ? 'reverse' : 'forward'}: ${test.count}`);
}

// One real demand, no two-anchor or locked-cycle qualification. The upstream
// branch is structurally present but cannot supply its stock.
const builder = anonymousCanvasBuilder();
builder.addMaterial('stock', true); builder.addMaterial('Product');
builder.addDriver('make', { stock: -1, Product: 1 });
const oneAnchor = builder.document();
addEmptyUpstreamBranches(oneAnchor.nodes, oneAnchor.edges);
const product = oneAnchor.nodes.find(node => node.id === 'Product')!;
if (product.data.kind === 'material') product.data.externalPort = { mode: 'pin', value: 3 };
const singleDemand = solveGraph(oneAnchor.nodes, oneAnchor.edges);
assert.equal(singleDemand.conflict, null);
near(singleDemand.solveTrace.processes.make?.actualScale, 3);
near(singleDemand.balance.find(entry => entry.nodeId === 'stock')?.net, -3);

// Explicit direction and supply limits remain hard even when a cut can settle
// other shortages. Integer rounding cannot violate a written cap.
const limited: Graph = {
  drivers: [{ id: 'make', discrete: true, recipes: [{ id: 'make', rates: { A: -1, Product: 1 } }] }],
  boundaries: [
    { material: 'A', balanceBreakpoint: true, maxImport: 1.5, maximizeImport: true },
    { material: 'Product', minExport: 2, exportOnly: true },
  ],
};
assert.equal(solveIntMinMax(limited).status, 'conflict');
const strict = { ...limited, boundaries: [
  { material: 'A', balanceBreakpoint: true, minimizeImport: true, exportOnly: true },
  { material: 'Product', minExport: 1, exportOnly: true },
] };
assert.equal(solveIntMinMax(strict).status, 'conflict');
console.log('✅ one-demand shortage, written cap and explicit direction remain correct');
