import { strict as assert } from 'node:assert';
import { useStore } from '../store';
import { ROCKET_ENGINES } from '../data/rocketCatalog';
import { createRocketModuleInstance, rocketStats } from '../data/rocketModel';
import { rocketTravelMaterialId } from '../data/rocketIdentity';
import { flowToGsWithSource } from '../data/flowSource';
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { resolveGraphPortEvidence } from '../calculation/integration/graphEvidence';
import type { ProcessNodeData } from '../types';
const s = () => useStore.getState();
const data = (id: string) => s().nodes.find((node) => node.id === id)!.data as ProcessNodeData;
const flow = (id: string) => s().balance.find((row) => row.nodeId === id)?.flow;
const near = (actual: number | undefined, expected: number) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const demand = (id: string, value: number) => {
  const node = s().nodes.find((node) => node.id === id)!;
  assert(node.data.kind === 'material');
  s().setExternalPort(id, { mode: 'pin', ...flowToGsWithSource(node.data.materialId, value) });
};
// Each travel resource can place only its own engine, with complete editable modules.
for (const engine of ROCKET_ENGINES) {
  s().resetCanvas();
  const material = rocketTravelMaterialId(engine.id);
  const output = s().addMaterialNode(material, { x: 300, y: 0 });
  const intent = materialPlacementIntents(material, 'output')[0]!;
  const craft = s().addMaterialPlacementIntent(output, intent);
  assert.ok(craft, `${engine.id}: ${s().notice}`);
  assert.equal(data(craft).rocket!.engineId, engine.id);
  assert(rocketStats(data(craft).rocket).valid);
  assert.notEqual(data(craft).pinned, true);
  demand(output, rocketStats(data(craft).rocket).speedHexPerCycle * 0.38);
  assert.equal(s().conflict, null);
  near(data(craft).count, 0.38);
  const edge = s().edges.find((edge) => edge.source === craft && edge.target === output)!;
  assert.ok(resolveGraphPortEvidence(s().nodes, edge).ok, engine.id);
  const saved = s().exportCanvas(); s().importCanvas(saved);
  near(data(craft).count, 0.38);
}
s().resetCanvas();
const material = rocketTravelMaterialId('KeroseneEngineClusterSmall');
function addCraft(y: number) {
  const output = s().addMaterialNode(material, { x: 400, y });
  const craft = s().addMaterialPlacementIntent(output, materialPlacementIntents(material, 'output')[0]!)!;
  assert.ok(craft);
  return { craft, output };
}
const a = addCraft(0), b = addCraft(400);
s().setRocketConfig(b.craft, { modules: [...data(b.craft).rocket!.modules, createRocketModuleInstance('BatteryModule', 'extra-battery')] });
s().setProcessCount(a.craft, 1); s().setProcessCount(b.craft, 2);
near(data(b.craft).count, 1);
const speedA = rocketStats(data(a.craft).rocket).speedHexPerCycle;
const speedB = rocketStats(data(b.craft).rocket).speedHexPerCycle;
assert.notEqual(speedA, speedB);
s().mergeMaterialNodes(a.output, b.output);
assert.equal(s().nodes.some((node) => node.id === b.output), false);
assert.equal(s().edges.filter((edge) => edge.target === a.output).length, 2);
assert.equal(s().conflict, null);
near(flow(a.output), (speedA + speedB) / 600);
for (const edge of s().edges.filter((edge) => edge.target === a.output)) assert.ok(resolveGraphPortEvidence(s().nodes, edge).ok);
// The same shared demand still reaches both configured craft with their own coefficients.
s().setProcessCount(b.craft, undefined);
demand(a.output, speedA + 0.5 * speedB);
near(data(b.craft).count, 0.5);
const hydrogen = s().addMaterialNode(rocketTravelMaterialId('HydrogenEngineCluster'), { x: 700, y: 0 });
s().mergeMaterialNodes(a.output, hydrogen);
assert.ok(s().nodes.some((node) => node.id === hydrogen), 'Different engine resources never merge');
s().deleteCanvasElements([hydrogen], []);
// Split and re-merge retains the demand on the original node.
s().splitEdge(s().edges.find((edge) => edge.source === b.craft && edge.target === a.output)!.id, 'target');
const separated = s().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === material && node.id !== a.output)!;
assert.ok(separated);
s().mergeMaterialNodes(a.output, separated.id);
near(data(b.craft).count, 0.5);
// Duplication is a normal standalone resource, not duplicated craft capacity.
s().onNodesChange([{ id: a.output, type: 'select', selected: true }]);
const [copy] = s().duplicateSelectedMaterialNodes(); assert.ok(copy);
s().deleteCanvasElements([copy!], []);
s().setExternalPort(a.output, null);
s().setProcessCount(b.craft, 1);
s().deleteCanvasElements([a.craft], []);
assert.ok(s().nodes.some((node) => node.id === a.output));
near(flow(a.output), speedB / 600);
// Shared logistics transports distance through the same material ledger.
s().setProcessCount(b.craft, undefined);
const sink = s().addMaterialNode(material, { x: 800, y: 500 });
s().setMaterialTransport(a.output, { channel: 'blue', role: 'deposit' });
s().setMaterialTransport(sink, { channel: 'blue', role: 'withdraw' });
demand(sink, speedB * 0.5);
assert.equal(s().conflict, null);
near(data(b.craft).count, 0.5);
near(flow(sink), speedB * 0.5 / 600);
const saved = s().exportCanvas(); s().importCanvas(saved);
near(data(b.craft).count, 0.5);
s().resetCanvas();
console.log('Rocket resource checks passed: all 8 engine sources, 0–1 utilization cap, exact demand, distinct assembly coefficients, merge/split, copy, deletion, transport and save/load.');
