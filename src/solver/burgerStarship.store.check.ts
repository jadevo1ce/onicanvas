// Public /c/burger snapshot (2026-10-17): the complete 77-node starship,
// including transport pools and integer decisions absent from burger-graph.json.
// The historical --exact invocation and a default solve share one verified cache.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createSolveGraphRuntime, solveGraph, useStore } from '../store';

useStore.getState().setAutoSolve(false);
useStore.getState().importCanvas(readFileSync(new URL('./fixtures/burger-starship.canvas.json', import.meta.url), 'utf8'));
const { nodes, edges } = useStore.getState();
assert.equal(nodes.length, 77);
assert.equal(edges.length, 89);
const before = structuredClone({ nodes, edges });
const runtime = createSolveGraphRuntime();
const options = process.argv.includes('--exact') ? { exactVerification: true } : {};
const cold = solveGraph(nodes, edges, options, runtime);
const trace = cold.solveTrace;
assert.equal(trace.status, 'underdetermined');
assert.equal(trace.verification?.complete, true);
assert.deepEqual(trace.verification.issues, []);
assert.equal(cold.conflict, null);
assert.equal(cold.solveIncomplete, null);
assert.deepEqual([...cold.undetermined].sort(), ['mat_142', 'mat_71']);
assert.deepEqual(trace.nodeReasons, { mat_71: 'multiple-solutions', mat_142: 'multiple-solutions' });
const duplicant = cold.nodes.find((node) => node.id === 'proc_1');
assert.equal(duplicant?.data.kind === 'process' ? duplicant.data.count : undefined, 8);
assert.equal(trace.processes.proc_1.determined, true);
assert.equal(trace.processes.proc_1.actualScale, 8);

// The two producers and the consumer have fixed rates. Only the split
// between deposits can move. An undetermined port's value is a placeholder.
const ports = cold.poolPorts.filter(port => port.materialId === 'DirtyWater');
assert.equal(ports.length, 3);
const pools = cold.poolBalance.filter(pool => pool.materialId === 'DirtyWater');
assert.equal(pools.length, 1);
const [pool] = pools;
assert.equal(pool.determined, false);
assert.equal(pool.indeterminateReason, 'multiple-solutions');
assert.equal(pool.autoInput, undefined);
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${expected} g/s, got ${actual} g/s`);
function fixedFlow(nodeId: string, side: 'source' | 'target', expected: number) {
  const links = cold.edges.filter(edge => edge[side] === nodeId);
  assert.equal(links.length, 1, nodeId);
  const flow = trace.edges[links[0].id];
  assert.ok(flow.determined && flow.value != null, nodeId);
  near(flow.value, expected);
  return flow.value;
}
const generator = fixedFlow('mat_71', 'target', 625);
const toilets = fixedFlow('mat_142', 'target', 156);
const demand = fixedFlow('mat_161', 'source', 700);
const surplus = generator + toilets - demand;
near(surplus, 81);
const withdrawal = ports.find(port => port.matNodeId === 'mat_161');
assert.ok(withdrawal?.determined);
assert.equal(withdrawal.poolNodeId, pool.poolNodeId);
assert.equal(withdrawal.role, 'withdraw');
assert.equal(withdrawal.range, undefined);
near(withdrawal.value, demand);
const consumer = cold.balance.find(entry => entry.nodeId === 'mat_161');
assert.ok(consumer && consumer.flow != null);
near(consumer.flow, demand);
near(consumer.net, 0);

function deposit(nodeId: string, supply: number) {
  const port = ports.find(port => port.matNodeId === nodeId);
  assert.ok(port?.range, `${nodeId} must publish its feasible interval`);
  assert.equal(port.poolNodeId, pool.poolNodeId);
  assert.equal(port.role, 'deposit');
  assert.equal(port.determined, false);
  assert.equal(port.indeterminateReason, 'multiple-solutions');
  near(port.range.min, supply - surplus);
  near(port.range.max, supply);
  return port.range;
}
const fromGenerator = deposit('mat_71', generator);
const fromToilets = deposit('mat_142', toilets);
near(fromGenerator.min + fromToilets.max, withdrawal.value);
near(fromGenerator.max + fromToilets.min, withdrawal.value);

const warm = solveGraph(nodes, edges, { exactVerification: !options.exactVerification }, runtime);
const { incrementalSolve: first, ...coldResult } = cold;
const { incrementalSolve: repeat, ...warmResult } = warm;
assert.ok(first && repeat);
assert.equal(first.cacheMisses, 1);
assert.equal(first.cacheHits, 0);
assert.equal(first.solvedDriverCount, 49);
assert.equal(first.reusedDriverCount, 0);
assert.ok(first.components[0].integerBudgetCost > 0);
assert.equal(repeat.cacheHits, 1);
assert.equal(repeat.cacheMisses, 0);
assert.equal(repeat.solvedDriverCount, 0);
assert.equal(repeat.reusedDriverCount, 49);
assert.equal(repeat.components[0].integerBudgetCost, first.components[0].integerBudgetCost);
assert.equal(repeat.components[0].fallbackBudgetCost, first.components[0].fallbackBudgetCost);
assert.deepStrictEqual(warmResult, coldResult);
assert.deepStrictEqual({ nodes, edges }, before);
console.log('✅ Burger starship: 8 duplicants, 81 g/s shared surplus, both deposit ranges verified, 49 drivers reused');
