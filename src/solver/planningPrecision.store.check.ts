import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// Regression from https://onicanvas.com/s/7hnkBnPlVPnn5bVe1Vrn6Q.
import { isDeepStrictEqual } from 'node:util';
import { createSolveGraphRuntime, solveGraph, useStore } from '../store';
import { projectProcessNodeProviderRecipes } from '../calculation/integration/solverProjection';
import type { ProcessNodeData } from '../types';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';
import fixture from './fixtures/planning-precision-maki.canvas.json';

const assert = {
  ok(value: boolean) { if (!value) throw new Error('Planning graph assertion failed'); },
  equal(actual: unknown, expected: unknown, label = '') {
    if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
  },
  notEqual(actual: unknown, expected: unknown, label = '') {
    if (actual === expected) throw new Error(`${label}: unexpected ${actual}`);
  },
  deepEqual(actual: unknown, expected: unknown) {
    if (!isDeepStrictEqual(actual, expected)) throw new Error('Planning graph results differ');
  },
};

const state = () => useStore.getState();
state().resetCanvas();
state().setAutoSolve(false);
state().importCanvas(JSON.stringify(fixture));
state().calculateNow();
const nodes = structuredClone(state().nodes);
const edges = structuredClone(state().edges);
const before = JSON.stringify({ nodes, edges });
const runtime = createSolveGraphRuntime();
const cold = solveGraph(nodes, edges, {}, runtime);
const warm = solveGraph(nodes, edges, {}, runtime);

const checkSolved = (result: typeof cold) => {
  assert.ok(result.conflict == null);
  assert.ok(result.solveIncomplete == null);
  assert.equal(result.solveTrace.status, 'determined');
  assert.equal(result.solveTrace.verification?.complete, true);
  for (const [id, count] of Object.entries({
    proc_655: 6, proc_664: 3, proc_688: 6, proc_695: 8,
    proc_716: 4, proc_734: 1, proc_742: 3,
  })) assert.equal(result.solveTrace.processes[id]?.actualScale, count, id);
  assert.equal(result.balance.find((entry) => entry.nodeId === 'mat_718')?.net, 0);
  assert.equal(result.edges.find((edge) => edge.id === 'e_719')?.data?.rate, 25);
  for (const id of ['proc_716', 'proc_734', 'proc_742']) {
    assert.notEqual((result.nodes.find((node) => node.id === id)?.data as ProcessNodeData).pinned, true);
  }
};
checkSolved(cold);
checkSolved(warm);
assert.equal(warm.incrementalSolve?.cacheHits, 1);
assert.deepEqual(cold.solveTrace, warm.solveTrace);
assert.deepEqual(cold.balance, warm.balance);
assert.equal(JSON.stringify({ nodes, edges }), before);

const exported = state().exportCanvas();
state().resetCanvas();
state().setAutoSolve(false);
state().importCanvas(exported);
state().calculateNow();
checkSolved(solveGraph(state().nodes, state().edges));

const dirtRecipes = (id: string) => projectProcessNodeProviderRecipes(
  nodes.find((node) => node.id === id)!.data as ProcessNodeData,
  (port) => port.materialId === 'Dirt' ? 'dirt' : undefined,
).map((recipe, index) => ({ ...recipe, id: `${id}:${index}` }));
const graph: Graph = {
  drivers: [
    { id: 'mealwood', fixedCount: 4, discrete: true, recipes: dirtRecipes('proc_716') },
    { id: 'pip', fixedCount: 3, discrete: true, recipes: dirtRecipes('proc_742') },
  ],
  boundaries: [{ material: 'dirt', exportOnly: true, directionOrigin: 'user' }],
};
const balanced = solveIntMinMax(graph);
assert.equal(balanced.status, 'determined');
assert.equal(balanced.verification?.complete, true);
const shortage = solveIntMinMax({ ...graph, drivers: [graph.drivers[0], { ...graph.drivers[1], fixedCount: 2 }] });
assert.notEqual(shortage.status, 'determined', 'a real 20kg/cycle deficit must not be rounded away');
const redundant = solveIntMinMax({ ...graph, drivers: [graph.drivers[0], { ...graph.drivers[1], fixedCount: 4 }] });
assert.equal(redundant.status, 'determined');
assert.equal(redundant.verification?.complete, true);
assert.ok(Math.abs(Math.abs(redundant.externals.find((entry) => entry.material === 'dirt')!.value!) - 100 / 3) < 1e-10);
console.log('分享寿司图恢复完整认证：4株、3鼠、1树，泥土净零；缓存、旧存档、真实缺料与冗余通过 ✅');
