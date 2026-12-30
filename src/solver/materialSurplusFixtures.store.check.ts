import { strict as assert } from 'node:assert';
import loadHighs from 'highs';
import { createSolveGraphRuntime, solveGraph, useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { createHighsProbeKernel } from './highsProbeKernel';
import { createHighsMipKernel } from './highsMipKernel';
import { setNumericProbeSolver } from '@engine-test/numericProbeBackend';
import { setNativeIntegerSolver } from '@engine-test/nativeIntegerBackend';
import { materialSettlement } from '../utils/materialSurplusPolicy';
import foodFixture from '../../docs/research/calculator-optimization/crop-surplus-original.canvas.json';
import waterFixture from '../../docs/research/calculator-optimization/net-water-loop.canvas.json';
import arborFixture from '../../docs/research/calculator-optimization/arbor-services.canvas.json';

const highs = await loadHighs(), lp = createHighsProbeKernel(highs), mip = createHighsMipKernel(highs);
setNumericProbeSolver(lp.solve); setNativeIntegerSolver(mip.begin);
const near = (actual: number | undefined, expected: number) => assert.ok(
  actual != null && Math.abs(actual - expected) < 1e-5, `${actual} != ${expected}`);
function load(fixture: unknown) {
  useStore.getState().setAutoSolve(false);
  useStore.getState().importCanvas(JSON.stringify(fixture));
  const state = useStore.getState();
  return structuredClone({ nodes: state.nodes, edges: state.edges });
}
const food = load(foodFixture);
const graph = storeToLinear(food.nodes, food.edges, { autoSlackOpenEnds: true }).graph;
assert.ok(graph.boundaries.every(boundary => boundary.surplusPolicy !== 'hold'), 'Ordinary materials do not gain stock outlets');
const micronutrients = food.nodes.find(node => node.data.kind === 'material' && node.data.materialId === 'FarmStationTools')!;
assert.equal(micronutrients.data.kind === 'material' && materialSettlement(micronutrients.data), 'breakpoint');
assert.ok(graph.boundaries.some(boundary => boundary.material === micronutrients.id && boundary.balanceBreakpoint));
const before = structuredClone(graph);
const foodResult = solveGraph(food.nodes, food.edges);
const cooked = foodResult.solveTrace;
assert.equal(foodResult.conflict, null); assert.equal(foodResult.solveIncomplete, null);
assert.equal(cooked.verification?.complete, true);
const requested = graph.boundaries.filter(boundary => (boundary.minExport ?? 0) > 0);
assert.equal(requested.length, 12);
for (const boundary of requested) {
  const pointOutput = foodResult.edges.reduce((sum, edge) => {
    if (edge.source !== boundary.material && edge.target !== boundary.material) return sum;
    const flow = cooked.edges[edge.id]?.value;
    assert.ok(flow != null, 'The verified representative plan retains its edge values');
    return sum + (edge.target === boundary.material ? flow : -flow);
  }, 0);
  assert.ok(pointOutput >= boundary.minExport! - 1e-6, 'Every authored food request is fulfilled in the verified plan');
}
for (const processId of ['p:PrickleFlower', 'p:ColdWheat']) {
  const node = food.nodes.find(candidate => candidate.data.kind === 'process' && candidate.data.processId === processId)!;
  near(cooked.processes[node.id]?.actualScale, 8);
}
assert.deepEqual(graph, before);
console.log('Real food graph: twelve original requests, eight bristle blossoms/eight sleet wheat, default micronutrient breakpoint and no input mutation passed.');

const arbor = load(arborFixture);
for (const node of arbor.nodes) if (node.data.kind === 'material' && node.data.materialId === 'DirtyWater') node.data.settlement = 'all';
const arborGraph = storeToLinear(arbor.nodes, arbor.edges, { autoSlackOpenEnds: true }).graph;
for (const materialId of ['FlushToiletUse', 'WashSinkUse', 'ShowerUse', 'SodaFountainUse']) {
  const node = arbor.nodes.find(candidate => candidate.data.kind === 'material' && candidate.data.materialId === materialId);
  if (node) {
    assert.ok(arborGraph.strictClosedMaterials?.includes(node.id));
    assert.ok(arborGraph.mustProcessMaterials?.includes(node.id));
    assert.ok(!arborGraph.boundaries.some(boundary => boundary.material === node.id), 'Closed requests need no external variables');
  }
}
const runtime = createSolveGraphRuntime();
const result = solveGraph(arbor.nodes, arbor.edges, {}, runtime);
assert.equal(result.conflict, null); assert.equal(result.solveIncomplete, null);
for (const processId of ['d:standard', 'b:WashSink#0', 'b:Shower#0', 'b:SodaFountain#0', 'b:FlushToilet#0']) {
  const node = arbor.nodes.find(candidate => candidate.data.kind === 'process' && candidate.data.processId === processId)!;
  near(result.solveTrace.processes[node.id]?.actualScale, 50);
}
const dirty = arbor.nodes.find(node => node.data.kind === 'material' && node.data.materialId === 'DirtyWater')!;
near(result.solveTrace.materialSurplusBalances?.find(value => value.material === dirty.id)?.surplus, 0);
near(result.solveTrace.processes.proc_595?.actualScale, 23);
const warm = solveGraph(arbor.nodes, arbor.edges, {}, runtime);
const { incrementalSolve: _coldStats, ...coldOutput } = result;
const { incrementalSolve: _warmStats, ...warmOutput } = warm;
assert.deepEqual(warmOutput, coldOutput);
console.log('Real arbor cycle: fifty users and every declared service, twenty-three trees, all sewage processed, closed request ledgers and cache parity passed.');

const water = load(waterFixture);
const pool = water.nodes.find(node => node.id === 'mat_1229')!;
assert.equal(pool.data.kind, 'material');
if (pool.data.kind === 'material') pool.data.settlement = 'all';
const independent = water.nodes.find(node => node.id === 'mat_1330')!;
assert.equal(independent.data.kind === 'material' && materialSettlement(independent.data), 'normal');
const waterResult = solveGraph(water.nodes, water.edges);
assert.equal(waterResult.conflict, null); assert.equal(waterResult.solveIncomplete, null);
near(waterResult.solveTrace.materialSurplusBalances?.find(value => value.material === pool.id)?.surplus, 0);
assert.equal(waterResult.nodes.find(node => node.id === independent.id)?.data.kind, 'material');
console.log('Real water loop: local all-processing affects only the selected node; same-named pools keep independent settings.');
setNumericProbeSolver(undefined); setNativeIntegerSolver(undefined); lp.dispose(); mip.dispose();
