import { strict as assert } from 'node:assert';
import { canvasMaterialFlowSummary } from '../components/balanceSummary';
import { flowToGs } from '../data/database';
import { driverEdgeGroup, driverOf, projectDriverPortVisibility } from '../driverPortState';
import { decodeCanvasDocument } from '../persistence/canvasDocument';
import { useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';

const s = () => useStore.getState();
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const summary = (materialId: string) => canvasMaterialFlowSummary(s().nodes, s().balance, s().poolBalance, s().solveTrace)
  .find((entry) => entry.materialId === materialId)?.net ?? 0;

s().resetCanvas();
s().setAutoSolve(true);
const egg = s().addMaterialNode('PuftEgg', { x: 0, y: 0 });
s().addEggConversion(egg, 'cull:PuftEgg');
s().setExternalPort(egg, { mode: 'pin', value: -flowToGs('PuftEgg', 8) });
const materialId = (nodeId: string) => { const data = s().nodes.find((node) => node.id === nodeId)?.data; return data?.kind === 'material' ? data.materialId : undefined; };
const shellEdge = s().edges.find((edge) => materialId(edge.target) === 'EggShell')!;
assert.ok(shellEdge);
const otherProduct = s().edges.find(edge => edge.source === egg && edge.target !== shellEdge.target)!;
const otherRatio = (otherProduct.data as { driver: { ratio: number } }).driver.ratio;
s().setExternalPort(otherProduct.target, { mode: 'pin', value: flowToGs('PuftEgg', 8) * otherRatio });
const ref = { edgeId: shellEdge.id, groupPath: [] };
const original = new Map(canvasMaterialFlowSummary(s().nodes, s().balance, s().poolBalance, s().solveTrace).map((entry) => [entry.materialId, entry.net]));
const input = summary('PuftEgg');
const shell = summary('EggShell');
assert.ok(shell > 0);
await Promise.resolve();

s().setDriverPortIgnored(ref, 'output', shellEdge.target, true);
assert.equal(driverOf(s().edges.find((edge) => edge.id === ref.edgeId)!)?.ignoredOutput, true);
near(summary('EggShell'), shell);
near(summary('PuftEgg'), input);
const projected = projectDriverPortVisibility(s().nodes, s().edges);
assert.equal(projected.edges.find((edge) => edge.id === ref.edgeId)?.hidden, true);
assert.equal(projected.nodes.find((node) => node.id === shellEdge.target)?.hidden, true);
const linear = storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true });
assert.ok(linear.graph.drivers.every((driver) => driver.recipes.every((recipe) => recipe.rates[shellEdge.target] == null)));
assert.equal(linear.ignoredDriverPortRates?.length, 1);
assert.equal(driverEdgeGroup(s().edges, ref.edgeId).length, 2);

const saved = s().exportCanvas();
decodeCanvasDocument(saved);
await Promise.resolve();
s().setDriverPortIgnored(ref, 'output', shellEdge.target, false);
await Promise.resolve();
s().undo();
assert.equal(driverOf(s().edges.find((edge) => edge.id === ref.edgeId)!)?.ignoredOutput, true);
s().redo();
assert.equal(driverOf(s().edges.find((edge) => edge.id === ref.edgeId)!)?.ignoredOutput, undefined);
s().importCanvas(saved);
near(summary('EggShell'), shell);
await Promise.resolve();

// Ignoring the shared input removes it once for the entire conversion. The
// remaining output demand determines the conversion without consuming the egg.
s().setDriverPortIgnored(ref, 'output', shellEdge.target, false);
const output = driverEdgeGroup(s().edges, ref.edgeId).find((edge) => edge.id !== ref.edgeId)!;
const outputMaterial = materialId(output.target)!;
const outputAmount = original.get(outputMaterial)!;
s().setExternalPort(output.target, { mode: 'pin', value: outputAmount });
s().setDriverPortIgnored(ref, 'input', egg, true);
assert.ok(driverEdgeGroup(s().edges, ref.edgeId).every((edge) => driverOf(edge)?.ignoredInput));
const withoutInput = storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true });
assert.ok(withoutInput.graph.drivers.every((driver) => driver.recipes.every((recipe) => recipe.rates[egg] == null)));
assert.equal(withoutInput.ignoredDriverPortRates?.filter((entry) => entry.port.direction === 'input').length, 1);
near(summary('PuftEgg'), input);
near(summary('EggShell'), shell);

// Nested conversion settings survive folding and a save/import round trip.
const groupId = 'ignored-driver-test-group';
useStore.setState({ nodes: [{ id: groupId, type: 'foldnode', position: { x: 0, y: 0 }, data: {
  kind: 'group', name: 'Ignored conversion',
  subgraph: { nodes: s().nodes, edges: s().edges, boundaryNodeIds: [] },
} }], edges: [] });
const nestedRef = { edgeId: ref.edgeId, groupPath: [groupId] };
s().setDriverPortIgnored(nestedRef, 'output', shellEdge.target, true);
const groupNode = s().nodes.find((node) => node.id === groupId)!;
assert.equal(groupNode.data.kind, 'group');
if (groupNode.data.kind === 'group') {
  assert.equal(driverOf(groupNode.data.subgraph.edges.find((edge) => edge.id === ref.edgeId)!)?.ignoredOutput, true);
}
s().importCanvas(s().exportCanvas());
near(summary('EggShell'), shell);

// A standalone conversion uses the same policy. With both ends ignored there
// is no determined operation to report, and restoring one end recalculates it.
s().resetCanvas();
useStore.setState({ nodes: [
  { id: 'single-source', type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Oxygen', externalPort: { mode: 'pin', value: -100 } } },
  { id: 'single-target', type: 'material', position: { x: 300, y: 0 }, data: { kind: 'material', materialId: 'Hydrogen' } },
], edges: [{ id: 'single-driver', type: 'rate', source: 'single-source', target: 'single-target', data: { driver: { ratio: 0.5 } } }] });
s().solve();
near(summary('Hydrogen'), 50);
const singleRef = { edgeId: 'single-driver' };
s().setDriverPortIgnored(singleRef, 'output', 'single-target', true);
near(summary('Hydrogen'), 50);
s().setDriverPortIgnored(singleRef, 'input', 'single-source', true);
assert.equal(s().solveTrace.ignoredDriverFlows?.length ?? 0, 0);
s().setDriverPortIgnored(singleRef, 'input', 'single-source', false);
near(summary('Hydrogen'), 50);
s().setDriverPortIgnored(singleRef, 'output', 'single-target', false);
s().addDestProcess('single-target', 'b:HydrogenGenerator#0');
const consumer = s().nodes.find((node) => node.data.kind === 'process')!;
assert.ok(s().solveTrace.processes[consumer.id].actualScale! > 0);
s().setDriverPortIgnored(singleRef, 'output', 'single-target', true);
assert.equal(s().solveTrace.processes[consumer.id].actualScale, undefined);
near(summary('Hydrogen'), 50);
console.log('Ignored driver ports: grouped input/output, graph visibility, reporting, undo/redo, persistence and nested settings passed.');
