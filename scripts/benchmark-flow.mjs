// Run from the application root with node --import tsx scripts/benchmark-flow.mjs [samples] [cases...]
// Like a persistent Worker, prepare the engine once. Isolate canvases with
// separate runtimes and keep fixture I/O, cloning and assertions out of timings.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { prepareFlowEngine } from 'rattle-flow-engine';
import { useStore, createSolveGraphRuntime, solveGraph } from '../src/store.ts';
import { compileSystemGraph, projectSystemGraph } from '../src/systems/systemGraph.ts';

const research = 'docs/research/calculator-optimization/';
const fixtures = 'src/solver/fixtures/';
const cases = new Map([
  ['arbor', [research + 'arbor-services', 'proc_553']],
  ['water', [research + 'net-water-loop', 'proc_1228']],
  ['crop', [research + 'crop-surplus-original', 'mat_3']],
  ['starship', [fixtures + 'burger-starship', 'proc_1']],
  ['twin', [fixtures + 'incremental-two-burgers', 'left-mat_175']],
  ['residual', [fixtures + 'balance-breakpoint-residual-fallback', 'proc_1110']],
  ['sucrose', [research + 'fold-sucrose-original', 'proc_218']],
  ['milk', [fixtures + 'balance-breakpoint-integer-residual-milk', 'proc_695']],
]);
const samples = Number(process.argv[2] ?? 3);
assert.ok(Number.isSafeInteger(samples) && samples > 0, 'Expected a positive sample count');
const names = process.argv.length > 3 ? process.argv.slice(3) : [...cases.keys()];
const state = useStore.getState;
const graph = () => compileSystemGraph(state().sourceGraph);
const snapshot = () => structuredClone(projectSystemGraph(state().sourceGraph));
function pair(name) {
  assert.ok(cases.has(name), 'Unknown benchmark ' + name);
  const [path, id] = cases.get(name);
  state().setAutoSolve(false);
  state().importCanvas(readFileSync(path + '.canvas.json', 'utf8'));
  if (name === 'arbor') {
    const water = graph().nodes.find(n => n.data.kind === 'material' && n.data.materialId === 'DirtyWater');
    state().setMaterialSettlement(water.id, 'all');
  }
  const before = snapshot();
  const { data } = graph().nodes.find(n => n.id === id);
  if (data.kind === 'process') {
    assert.ok(data.pinned && data.count > 0);
    state().setProcessCount(id, data.count + 1);
  } else {
    assert.ok(data.externalPort.mode === 'pin' && data.externalPort.value > 0);
    state().setExternalPort(id, { mode: 'pin', value: data.externalPort.value * 1.25 }, true);
  }
  const after = snapshot();
  assert.notDeepEqual(before.nodes, after.nodes, name);
  return { name, before, id, replacement: after.nodes.find(n => n.id === id) };
}
const inputs = names.map(pair);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function run({ name, before, id, replacement }, round) {
  const runtime = createSolveGraphRuntime();
  let previous;
  // Real edits start with the last published topology, including dynamic
  // ports which an old import may not have contained.
  let source = before;
  for (const phase of ['first', 'edit', 'repeat']) {
    const { nodes, edges } = structuredClone(source);
    if (phase === 'edit') {
      const index = nodes.findIndex(n => n.id === id);
      assert.notEqual(index, -1);
      nodes[index] = structuredClone(replacement);
    }
    const start = performance.now();
    const response = solveGraph(nodes, edges, {}, runtime);
    const ms = performance.now() - start;
    source = { nodes: response.nodes, edges: response.edges };
    const { incrementalSolve: timing, ...value } = response;
    const { status, verification } = value.solveTrace;
    const digest = hash(value);
    if (phase === 'repeat') assert.equal(digest, previous, name + ' changed on replay');
    previous = digest;
    if (round > 0) console.log(JSON.stringify({
      name, phase, round, ms: +ms.toFixed(3), status, verified: verification?.complete === true,
      incomplete: value.solveIncomplete?.reason ?? null, digest,
      hits: timing.cacheHits, misses: timing.cacheMisses,
      charges: timing.components.map(c => c.integerBudgetCost),
    }));
  }
}

prepareFlowEngine();
for (let round = 0; round <= samples; round++) {
  for (const input of inputs) run(input, round);
}
