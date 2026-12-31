// Production Worker preparation and an edit to only one disconnected component.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { prepareFlowEngine, strictExecution } from 'rattle-flow-engine';
import { projectSystemGraph } from '../systems/systemGraph';
import { createSolveGraphRuntime, solveGraph, useStore, type AppNode, type SolveGraphResult } from '../store';

if (strictExecution) {
  prepareFlowEngine();
  const state = useStore.getState;
  state().setAutoSolve(false);
  state().importCanvas(readFileSync(
    new URL('./fixtures/incremental-two-burgers.canvas.json', import.meta.url), 'utf8',
  ));
  const { nodes, edges } = projectSystemGraph(state().sourceGraph);
  const project = ({ incrementalSolve, ...values }: SolveGraphResult) => ({
    values,
    charges: incrementalSolve!.components.map(c => [c.integerBudgetCost, c.fallbackBudgetCost]),
  });
  const runtime = createSolveGraphRuntime();
  const initial = solveGraph(nodes as AppNode[], edges, {}, runtime);
  assert.equal(initial.solveTrace.verification?.complete, true);
  assert.equal(initial.incrementalSolve?.cacheMisses, 2);
  const changed: AppNode[] = structuredClone(initial.nodes);
  const demand = changed.find(n => n.id === 'left-mat_175')?.data;
  if (demand?.kind !== 'material' || demand.externalPort?.mode !== 'pin') throw new Error('Missing burger pin');
  state().setExternalPort('left-mat_175', { mode: 'pin', value: demand.externalPort.value * 1.25 }, true);
  const replacement = projectSystemGraph(state().sourceGraph).nodes.find(n => n.id === 'left-mat_175');
  changed[changed.findIndex(n => n.id === 'left-mat_175')] = structuredClone(replacement) as AppNode;
  const edited = solveGraph(changed, initial.edges, { exactVerification: false }, runtime);
  assert.equal(edited.solveIncomplete, null);
  assert.equal(edited.solveTrace.verification?.complete, true);
  const events = edited.incrementalSolve!.components;
  assert.deepEqual(events.map(c => c.cache), ['miss', 'hit']);
  assert.equal(events[1].reusedDriverCount, 19);
  const [left, right] = events.map(c => c.integerBudgetCost);
  assert.notEqual(left, initial.incrementalSolve!.components[0].integerBudgetCost);
  assert.equal(right, initial.incrementalSolve!.components[1].integerBudgetCost);
  assert.deepEqual(project(edited), project(solveGraph(changed, initial.edges, { exactVerification: true }, createSolveGraphRuntime())));
  // Compare to a cold computation on either side of the replay threshold,
  // and when even a fully paid plan from another run no longer fits.
  const threshold = left + right * 2 + 80;
  assert.ok(threshold < 512);
  for (const limit of [threshold, threshold - 1, left + right - 1, 512]) {
    const opts = { maxIntegerSearchNodes: limit };
    const warm = solveGraph(changed, initial.edges, opts, runtime);
    const cold = solveGraph(changed, initial.edges, opts, createSolveGraphRuntime());
    assert.deepEqual(project(warm), project(cold));
    assert.equal(warm.incrementalSolve!.components[1].cache, limit >= threshold ? 'hit' : 'miss');
  }
  console.log('Verified independent component replay across lower, higher and insufficient allowances');
}
