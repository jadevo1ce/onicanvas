// Public /c/burger snapshot (2026-10-17): the complete 77-node starship,
// including transport pools and integer decisions absent from burger-graph.json.
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { createSolveGraphRuntime, solveGraph, useStore } from '../store';

const assert = {
  ok(condition: unknown, detail = 'assertion failed') {
    if (!condition) throw new Error(detail);
  },
  equal(actual: unknown, expected: unknown) {
    if (!Object.is(actual, expected)) throw new Error(`Expected ${String(expected)}, got ${String(actual)}`);
  },
  deepStrictEqual(actual: unknown, expected: unknown, detail = 'results differ') {
    if (!isDeepStrictEqual(actual, expected)) throw new Error(detail);
  },
};

useStore.getState().setAutoSolve(false);
useStore.getState().importCanvas(readFileSync(new URL('./fixtures/burger-starship.canvas.json', import.meta.url), 'utf8'));
const { nodes, edges } = useStore.getState();
assert.equal(nodes.length, 77);
assert.equal(edges.length, 89);
const runtime = createSolveGraphRuntime();
const cold = solveGraph(nodes, edges, {}, runtime);
assert.ok(cold.solveTrace.status !== 'conflict');
assert.equal(cold.solveTrace.verification?.complete, true);
assert.equal(cold.conflict, null);
assert.equal(cold.solveIncomplete, null);
assert.equal(cold.incrementalSolve?.solvedDriverCount, 49);
assert.ok((cold.incrementalSolve?.components[0].integerBudgetCost ?? 0) > 0);
const duplicant = cold.nodes.find((node) => node.id === 'proc_1');
assert.equal(duplicant?.data.kind === 'process' ? duplicant.data.count : undefined, 8);
const warm = solveGraph(nodes, edges, {}, runtime);
assert.equal(warm.incrementalSolve?.cacheHits, 1);
const { incrementalSolve: _coldStats, ...coldResult } = cold;
const { incrementalSolve: _warmStats, ...warmResult } = warm;
assert.deepStrictEqual(warmResult, coldResult);
console.log('✅ Complete burger starship: determined, 49 drivers, completed integer search, cold/warm results strictly identical');
