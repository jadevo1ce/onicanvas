import { strict as assert } from 'node:assert';
import type { Graph, SolveResult } from '@engine-test/linsolve';
import { analyzeProcessingBlockers } from '@engine-test/diagnostics/analyzeProcessingBlockers';
import { analyzeSolverConflict } from '@engine-test/diagnostics/analyzeSolverConflict';

const base: Graph = {
  drivers: [
    { id: 'farm', recipes: [{ id: 'farm', rates: { feed: -1, egg: 0.9, fat: 1 }, materialFlows: { egg: { input: 0.1, output: 1 } } }] },
    { id: 'press', recipes: [{ id: 'press', rates: { fat: -1, meal: 1 } }] },
    { id: 'people', fixedCount: 20, recipes: [{ id: 'people', rates: { meal: -1 } }] },
  ], boundaries: [{ material: 'feed' }], strictClosedMaterials: ['egg'], mustProcessMaterials: ['egg'],
};
const options = (graph: Graph) => ({
  canvasMaterialIds: new Set(graph.drivers.flatMap(driver => driver.recipes.flatMap(recipe => Object.keys(recipe.rates)))),
  canvasProcessIds: new Set(graph.drivers.map(driver => driver.id)),
});
const diagnose = (graph: Graph) => analyzeProcessingBlockers(graph, options(graph));
const original = JSON.stringify(base);
const diagnostics = diagnose(base);
assert.equal(diagnostics[0]?.code, 'solver.processing-blocked');
assert.deepEqual(diagnostics[0]?.checks, [{ nodeId: 'egg', setting: 'all', confidence: 'confirmed' }]);
assert.deepEqual(diagnostics[0]?.subjects, [{ nodeId: 'egg', role: 'cause' }]);
assert.equal(JSON.stringify(base), original, 'Inspection is read-only');
const conflict: SolveResult = { status: 'conflict', scales: [], edges: [], externals: [],
  conflict: { driverIds: ['people'], materialIds: [], phase: 'continuous' } };
const stats = { counterfactualSolves: 0 }, budget = { remaining: 12 };
assert.deepEqual(analyzeSolverConflict(base, conflict, { ...options(base), stats, probeBudget: budget }), diagnostics);
assert.equal(stats.counterfactualSolves, 0); assert.equal(budget.remaining, 12);

const mutate = (change: (graph: Graph) => void) => { const graph = structuredClone(base); change(graph); return graph; };
assert.deepEqual(diagnose(mutate(graph => { delete graph.drivers[2].fixedCount; })), [], 'Idle optional branches are valid');
assert.deepEqual(diagnose(mutate(graph => { graph.drivers[2].fixedCountOrigin = 'solver'; })), [], 'Search locks are not user goals');
assert.deepEqual(diagnose(mutate(graph => { graph.boundaries.push({ material: 'fat' }); })), [], 'Authorized imports bypass the idle farm');
assert.deepEqual(diagnose(mutate(graph => { graph.drivers[0].recipes.push({ id: 'alternative', rates: { feed: -1, fat: 1 } }); })), [], 'One blocked recipe does not disable alternative production');
assert.deepEqual(diagnose(mutate(graph => { graph.drivers.push({ id: 'cull', recipes: [{ id: 'cull', rates: { egg: -1, fat: 1 } }] }); })), [], 'An actual net consumer makes all-processing possible');
assert.deepEqual(diagnose(mutate(graph => { graph.drivers[0].fixedCount = 0; })), [], 'Intentional shutdown is not blamed on Process All');
assert.deepEqual(diagnose(mutate(graph => { graph.strictClosedMaterials = []; })), [], 'An open stock row cannot force production to zero');
assert.deepEqual(analyzeProcessingBlockers(base, { ...options(base), excludedMaterials: new Set(['egg']) }), [], 'Pending thermal rows are not partial proofs');
assert.deepEqual(analyzeProcessingBlockers(base, { ...options(base), excludedMaterials: new Set(['fat']) }), [], 'Propagation stops at unknown sidecar material rows');
const delivery = mutate(graph => { graph.drivers.pop(); graph.boundaries.push({ material: 'meal', minExport: 10 }); });
assert.equal(diagnose(delivery)[0]?.code, 'solver.processing-blocked', 'Explicit deliveries are goals too');
const two = mutate(graph => {
  graph.drivers.push({ id: 'salt-source', recipes: [{ id: 'salt-source', rates: { egg2: 1, salt: 1 } }] });
  graph.drivers[2].recipes[0].rates.salt = -1;
  graph.strictClosedMaterials = [...graph.strictClosedMaterials!, 'egg2'];
  graph.mustProcessMaterials = [...graph.mustProcessMaterials!, 'egg2'];
});
assert.deepEqual(diagnose(two)[0]?.checks?.map(check => check.nodeId), ['egg', 'egg2'], 'Independent blocked inputs are both visible');
const reversed = structuredClone(two); reversed.drivers.reverse();
for (const driver of reversed.drivers) driver.recipes.reverse();
assert.deepEqual(diagnose(reversed), diagnose(two), 'Import order must not select a different explanation');
assert.deepEqual(diagnose(mutate(graph => { graph.drivers[0].recipes[0].rates.egg = NaN; })), [], 'Invalid coefficients are never proofs');
assert.deepEqual(diagnose(mutate(graph => {
  graph.drivers[0].recipes[0].rates.egg = 1e-16;
  graph.drivers[0].recipes[0].materialFlows!.egg = { input: 1, output: 1 };
})), [], 'A floating-point net-zero return is not evidence of forced shutdown');
const review = mutate(graph => {
  graph.strictClosedMaterials = []; graph.mustProcessMaterials = [];
  graph.boundaries = [{ material: 'feed', maxImport: 1, importOnly: true, maximizeImport: true, directionOrigin: 'user' }];
});
const reviewStats = { counterfactualSolves: 0 };
const reviewDiagnostic = analyzeSolverConflict(review, conflict, {
  ...options(review), probeBudget: { remaining: 0 }, stats: reviewStats,
})[0];
assert.equal(reviewDiagnostic.code, 'solver.unknown-infeasible');
assert.deepEqual(reviewDiagnostic.checks, [
  { nodeId: 'feed', setting: 'supply', confidence: 'review' },
  { nodeId: 'people', setting: 'quantity', confidence: 'review' },
]);
assert.equal(reviewStats.counterfactualSolves, 0);
assert.deepEqual(reviewDiagnostic.remedies, [], 'A review target is not an automatically applicable fix');
console.log('Lightweight processing blockers: graph proofs, alternative routes, goals, pending rows, order and zero additional solves passed.');
