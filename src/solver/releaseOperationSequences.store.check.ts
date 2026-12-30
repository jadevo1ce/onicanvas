import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import loadHighs from 'highs';
import { useStore, solveGraph, createSolveGraphRuntime, type SolveGraphResult } from '../store';
import { compileSystemGraph } from '../systems/systemGraph';
import { createHighsProbeKernel } from './highsProbeKernel';
import { createHighsMipKernel } from './highsMipKernel';
import { setNumericProbeSolver } from '@engine-test/numericProbeBackend';
import { setNativeIntegerSolver } from '@engine-test/nativeIntegerBackend';

const st = () => useStore.getState();
const fixtures = [
  ['food', '../../docs/research/calculator-optimization/crop-surplus-original.canvas.json'],
  ['arbor', '../../docs/research/calculator-optimization/arbor-services.canvas.json'],
  ['water', '../../docs/research/calculator-optimization/net-water-loop.canvas.json'],
  ['burger', './fixtures/burger-starship.canvas.json'],
  ['sucrose', '../../docs/research/calculator-optimization/fold-sucrose-merged.canvas.json'],
] as const;
const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const compare = (actual: unknown, expected: unknown, path = 'result'): void => {
  if (Object.is(actual, expected)) return;
  if (typeof actual === 'number' && typeof expected === 'number') {
    assert.ok(Number.isFinite(actual) && Number.isFinite(expected)
      && Math.abs(actual - expected) <= 1e-8 + 1e-9 * Math.max(Math.abs(actual), Math.abs(expected)), `${path}: ${actual} != ${expected}`);
  } else if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    assert.equal(Array.isArray(actual), Array.isArray(expected), path);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), path);
    for (const key of Object.keys(expected)) compare((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], `${path}.${key}`);
  } else assert.deepEqual(actual, expected, path);
};
// View positions, selections, folded render edges and performance counters are
// deliberately excluded. Every published numeric ledger and diagnostic remains.
const published = (r: SolveGraphResult) => json({
  trace: r.solveTrace,
  balance: [...r.balance].sort((a, b) => a.nodeId.localeCompare(b.nodeId)),
  poolBalance: [...r.poolBalance].sort((a, b) => `${a.poolNodeId}/${a.materialId}`.localeCompare(`${b.poolNodeId}/${b.materialId}`)),
  poolPorts: [...r.poolPorts].sort((a, b) => a.edgeId.localeCompare(b.edgeId)),
  conflict: r.conflict, diagnostics: r.diagnostics,
  undetermined: [...r.undetermined].sort(), incomplete: r.solveIncomplete,
});
const highs = await loadHighs(), lp = createHighsProbeKernel(highs), mip = createHighsMipKernel(highs);
setNumericProbeSolver(lp.solve); setNativeIntegerSolver(mip.begin);
let solves = 0, roundTrips = 0;
try {
  for (const [name, file] of fixtures) {
    st().setAutoSolve(false);
    st().importCanvas(readFileSync(new URL(file, import.meta.url), 'utf8'));
    if (name === 'arbor') for (const node of compileSystemGraph(st().sourceGraph).nodes) {
      if (node.data.kind === 'material' && node.data.materialId === 'DirtyWater') st().setMaterialSettlement(node.id, 'all');
    }
    const saved = st().exportCanvas(), runtime = createSolveGraphRuntime();
    const solve = (cold = false) => {
      const before = st().exportCanvas();
      const result = solveGraph(st().nodes, st().edges, {}, cold ? createSolveGraphRuntime() : runtime);
      assert.equal(st().exportCanvas(), before, `${name}: solve mutated input`);
      solves++;
      return published(result);
    };
    const baseline = solve();
    assert.equal(baseline.conflict, null, name);
    assert.equal(baseline.incomplete, null, name);
    assert.equal(baseline.trace.verification?.complete, true, name);
    compare(solve(), baseline, `${name}.warm`);
    const restore = async () => {
      st().importCanvas(saved); await Promise.resolve();
      useStore.setState({ historyPast: [], historyFuture: [] });
    };
    const roundTrip = async (label: string, change: () => void) => {
      await restore();
      st().beginHistoryBatch(); change(); st().endHistoryBatch();
      assert.equal(st().historyPast.length, 1, `${name}.${label}: history batch`);
      const changed = solve();
      compare(changed, solve(true), `${name}.${label}.warm-cold`);
      st().undo(); compare(solve(), baseline, `${name}.${label}.undo`);
      st().redo(); compare(solve(), changed, `${name}.${label}.redo`);
      st().undo(); compare(solve(), baseline, `${name}.${label}.second-undo`);
      roundTrips++;
    };
    const flat = compileSystemGraph(st().sourceGraph);
    const demand = flat.nodes.find(node => node.data.kind === 'material' && node.data.externalPort?.mode === 'pin' && node.data.externalPort.value > 0);
    const pinned = flat.nodes.find(node => node.data.kind === 'process' && node.data.pinned && (node.data.count ?? 0) > 0);
    if (demand?.data.kind === 'material' && demand.data.externalPort?.mode === 'pin') {
      const value = demand.data.externalPort.value;
      await roundTrip('quantity', () => st().setExternalPort(demand.id, { mode: 'pin', value: value * 1.25 }, true));
    } else {
      assert.ok(pinned?.data.kind === 'process' && pinned.data.count != null, `${name}: editable quantity`);
      const count = pinned.data.count;
      await roundTrip('quantity', () => st().setProcessCount(pinned.id, count + 1));
    }
    const material = flat.nodes.find(node => node.data.kind === 'material' && node.data.settlement !== 'all'
      && flat.edges.some(edge => edge.source === node.id) && flat.edges.some(edge => edge.target === node.id));
    assert.ok(material, `${name}: intermediate material`);
    await roundTrip('process-all', () => st().setMaterialSettlement(material.id, 'all'));
    await restore();
    const rootProcess = st().nodes.find(node => node.data.kind === 'process');
    assert.ok(rootProcess, `${name}: root process to delete`);
    await roundTrip('delete', () => st().deleteCanvasElements([rootProcess.id], []));
    await restore();
    st().importCanvas(st().exportCanvas()); compare(solve(), baseline, `${name}.save-reload`);
    // Unfold nested systems recursively, then fold all visible ordinary nodes.
    while (st().nodes.some(node => node.data.kind === 'group')) {
      st().unfoldGroup(st().nodes.find(node => node.data.kind === 'group')!.id);
    }
    compare(solve(true), baseline, `${name}.unfold`);
    useStore.setState({ nodes: st().nodes.map(node => ({ ...node, selected: true })) });
    const group = st().foldSelection('Regression enclosure');
    assert.ok(group, `${name}: can fold graph`);
    compare(solve(true), baseline, `${name}.fold`);
    st().importCanvas(st().exportCanvas()); compare(solve(true), baseline, `${name}.folded-save-reload`);
    st().unfoldGroup(group); compare(solve(true), baseline, `${name}.unfold-again`);
    console.log(`${name}: quantity/settings undo-redo, warm-cold, save-reload and recursive fold round trips passed.`);
  }
  console.log(JSON.stringify({ realGraphs: fixtures.length, roundTrips, solves, native: mip.stats() }));
} finally {
  setNumericProbeSolver(undefined); setNativeIntegerSolver(undefined); lp.dispose(); mip.dispose();
}
