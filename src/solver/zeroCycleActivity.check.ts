import { strict as assert } from 'node:assert';
import loadHighs from 'highs';
import { rattleOnly } from '@engine-test/rt/execution';
import { beginRattleFrame } from '@engine-test/rt/native';
import { probeCycleActivity, solveIntMinMax, type Graph } from '@engine-test/linsolve';
import { analyzeZeroCycles } from '@engine-test/diagnostics/analyzeZeroCycles';
import { createHighsMipKernel } from './highsMipKernel';
import { setNativeIntegerSolver } from '@engine-test/nativeIntegerBackend';

const graph = (returned: number): Graph => ({ drivers: [
  { id: 'source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 10 } }] },
  { id: 'first', recipes: [{ id: 'first', rates: { A: -1, B: 1 } }] },
  { id: 'second', recipes: [{ id: 'second', rates: { B: -1, A: returned } }] },
], boundaries: [{ material: 'A', exportOnly: true }] });
const ids = ['first', 'second'];
assert.equal(probeCycleActivity(graph(0.5), ids), 'positive', 'A lossy loop can run from its source');
assert.equal(probeCycleActivity(graph(2), ids), 'unknown', 'An unbounded activity objective is never proof of zero activity');
const blocked = graph(0.5);
blocked.drivers[1].recipes[0].rates.C = -1;
assert.equal(probeCycleActivity(blocked, ids), 'zero-only', 'An unavailable closed input forces the loop idle');
const opened = structuredClone(blocked); opened.boundaries.push({ material: 'C', importOnly: true });
assert.equal(probeCycleActivity(opened, ids), 'positive', 'Declared imports remain available during diagnosis');
const capped = graph(0.5); capped.drivers[1].capCount = 0.2;
assert.equal(probeCycleActivity(capped, ids), 'positive', 'Continuous operation below one is still nonzero');
const tiny = structuredClone(capped); tiny.drivers[1].capCount = 1e-12;
assert.notEqual(probeCycleActivity(tiny, ids), 'zero-only', 'Numerical tolerance must not turn tiny feasible activity into a graph error');
const integer = structuredClone(capped); integer.drivers[1].discrete = true;
assert.equal(probeCycleActivity(integer, ids, 0), 'unknown', 'An uncompleted integer proof is not an error');
const infeasible = structuredClone(blocked); infeasible.drivers[1].fixedCount = 1;
assert.equal(probeCycleActivity(infeasible, ids), 'unknown', 'An infeasible domain must not be described as having a zero solution');
const large = structuredClone(blocked);
for (let i = 0; i < 260; i++) large.drivers.push({ id: `unused${i}`, recipes: [{ id: `unused${i}`, rates: {} }] });
assert.equal(probeCycleActivity(large, ids), 'unknown', 'Oversized proofs stay within the diagnostic budget');
const wide = structuredClone(blocked);
for (let i = 0; i < 170; i++) wide.drivers[1].recipes[0].rates[`unused${i}`] = 1;
assert.equal(probeCycleActivity(wide, ids), 'unknown', 'Oversized row domains are rejected before matrix allocation');

const options = { canvasMaterialIds: new Set(['A', 'B', 'C']), canvasProcessIds: new Set(['source', ...ids]) };
const result = solveIntMinMax(blocked, { exactVerification: false });
assert.equal(result.verification?.complete, true);
const diagnostic = analyzeZeroCycles(blocked, result, options);
assert.equal(diagnostic[0]?.code, 'solver.cycle-zero-only');
assert.ok(diagnostic[0]?.blocking);
assert.ok(diagnostic[0]?.subjects.some(subject => subject.nodeId === 'first'));
const before = JSON.stringify(blocked);
analyzeZeroCycles(blocked, result, options);
assert.equal(JSON.stringify(blocked), before, 'The diagnostic must not mutate the graph');
const unanchored = structuredClone(blocked); delete unanchored.drivers[0].fixedCount;
assert.deepEqual(analyzeZeroCycles(unanchored, result, options), [], 'A graph with no active goal is not broken');
const inputGoal = structuredClone(unanchored);
inputGoal.boundaries = [{ material: 'A', maxImport: 10, maximizeImport: true }];
assert.equal(analyzeZeroCycles(inputGoal, result, options)[0]?.code, 'solver.cycle-zero-only',
  'A declared input goal also activates diagnosis when none of its supply can be used');
const disabled = structuredClone(blocked); disabled.drivers[1].fixedCount = 0;
assert.deepEqual(analyzeZeroCycles(disabled, result, options), [], 'A deliberately stopped cycle is not broken');
assert.deepEqual(analyzeZeroCycles(blocked, { ...result, verification: { complete: false, issues: [] } }, options), []);
assert.deepEqual(analyzeZeroCycles(blocked, result, { ...options, maxProbes: 0 }), []);
const proofBudget = { remaining: 1 };
assert.equal(analyzeZeroCycles(blocked, result, { ...options, proofBudget }).length, 1);
assert.equal(proofBudget.remaining, 0);
assert.deepEqual(analyzeZeroCycles(blocked, result, { ...options, proofBudget }), []);
assert.equal(proofBudget.remaining, 0, 'The global diagnostic budget cannot become negative');
const idleHealthy = solveIntMinMax(capped, { exactVerification: false });
assert.deepEqual(analyzeZeroCycles(capped, idleHealthy, options), [], 'A zero optimal plan does not imply zero feasible activity');
const usedElsewhere = structuredClone(blocked);
usedElsewhere.drivers.push({ id: 'other-branch', fixedCount: 10, recipes: [{ id: 'other-branch', rates: { A: -1 } }] });
assert.deepEqual(analyzeZeroCycles(usedElsewhere, solveIntMinMax(usedElsewhere, { exactVerification: false }), options), [],
  'A source fully consumed elsewhere does not activate an optional idle loop');
const delivered = structuredClone(blocked); delivered.boundaries[0].minExport = 10;
assert.deepEqual(analyzeZeroCycles(delivered, solveIntMinMax(delivered, { exactVerification: false }), options), [],
  'Fulfilling an explicit output order is not unused supply');
const held = structuredClone(blocked); held.boundaries[0].surplusPolicy = 'hold';
held.boundaries[0].maxImport = 10; held.boundaries[0].maximizeImport = true;
assert.deepEqual(analyzeZeroCycles(held, solveIntMinMax(held, { exactVerification: false }), options), [],
  'An explicit stock policy is an intentional destination');

const mip = rattleOnly ? undefined : createHighsMipKernel(await loadHighs());
setNativeIntegerSolver(mip?.begin ?? beginRattleFrame);
try {
  assert.equal(probeCycleActivity(integer, ids), 'zero-only', 'Integer-only inactivity needs an integer proof');
  const healthyInteger = structuredClone(integer); healthyInteger.drivers[1].capCount = 2;
  assert.equal(probeCycleActivity(healthyInteger, ids), 'positive');
} finally { setNativeIntegerSolver(undefined); mip?.dispose(); }
setNativeIntegerSolver(() => ({ spent: 0, solve: () => { throw new Error('Diagnostic budget exhausted'); } }));
try { assert.equal(probeCycleActivity(integer, ids), 'unknown'); }
finally { setNativeIntegerSolver(undefined); }
console.log('Zero-cycle activity: original domain, positive/unbounded/zero, fractional and integer cases, budgets, inactive goals and non-mutation passed.');
