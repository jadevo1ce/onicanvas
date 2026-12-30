import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
import { strict as assert } from 'node:assert';
import { canvasMaterialFlowSummary } from '../components/balanceSummary';
import { selectionBalanceScope } from '../components/balanceScope';
import { fluidPumpProcessId } from '../data/fluidPumpModel';
import { POWER_STATION_TOOLS_MATERIAL_ID } from '../data/generatorTuneModel';
import { processById } from '../data/processes';
import { projectProcessNodeProviderPorts } from '../calculation/integration/providerProjection';
import { decodeCanvasDocument } from '../persistence/canvasDocument';
import { findNodeDeep, useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';
import type { IgnoredProcessPort, ProcessNodeData } from '../types';

const s = () => useStore.getState();
const reset = () => { s().resetCanvas(); s().setAutoSolve(true); };
const data = (id: string) => findNodeDeep(s().nodes, id)!.data as ProcessNodeData;
const summary = (materialId: string) => canvasMaterialFlowSummary(s().nodes, s().balance, s().poolBalance, s().solveTrace)
  .find((entry) => entry.materialId === materialId)?.net ?? 0;
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) <= 1e-7 * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);
const material = (id: string) => {
  const node = findNodeDeep(s().nodes, id);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
const portEdge = (id: string, port: IgnoredProcessPort) => s().edges.find((edge) => port.direction === 'input'
  ? edge.target === id && material(edge.source) === port.materialId
  : edge.source === id && material(edge.target) === port.materialId);

// Dynamic critter output: hidden from graph, accounted without changing scale.
reset();
const hatch = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Hatch')!;
const id = s().addProcessNode(hatch.id, { x: 0, y: 0 });
s().setCritterConfig(id, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' });
s().setProcessCount(id, 6);
const coal: IgnoredProcessPort = { materialId: 'Carbon', direction: 'output' };
const baseline = summary('Carbon');
const coalNodeId = portEdge(id, coal)!.target;
s().setProcessPortIgnored(id, coal, true);
assert.equal(portEdge(id, coal), undefined);
assert.equal(findNodeDeep(s().nodes, coalNodeId), undefined);
near(data(id).count!, 6);
near(summary('Carbon'), baseline);
assert.ok(data(id).ignoredPorts?.length);
const projection = storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true });
assert.ok(projection.ignoredPortRates?.some((row) => row.port.materialId === 'Carbon'));
assert.ok(projection.graph.drivers.every((driver) => driver.recipes.every((recipe) => Object.keys(recipe.rates).every((key) => !key.includes('\u0000ignored:')))));

// Changing config and repeating solve must not resurrect ignored topology.
s().setCritterConfig(id, { ...data(id).critter!, happiness: 9 });
s().solve();
assert.equal(portEdge(id, coal), undefined);
near(summary('Carbon'), baseline);

// Save/import and undo/redo preserve the user's port policy.
const saved = s().exportCanvas();
decodeCanvasDocument(saved);
s().setProcessPortIgnored(id, coal, false);
assert.ok(portEdge(id, coal));
s().undo();
assert.equal(portEdge(id, coal), undefined);
s().redo();
assert.ok(portEdge(id, coal));
s().importCanvas(saved);
assert.equal(portEdge(id, coal), undefined);
near(summary('Carbon'), baseline);

// Inputs are independent; ignoring food removes the actual constraint but retains its ledger.
const dirt: IgnoredProcessPort = { materialId: 'Dirt', direction: 'input' };
const foodBaseline = summary('Dirt');
s().setProcessPortIgnored(id, dirt, true);
assert.equal(portEdge(id, dirt), undefined);
near(summary('Dirt'), foodBaseline);
assert.equal(s().conflict, null);

// Same material on both sides: ignore exactly one direction, never fall back to the opposite port.
reset();
const pump = s().addProcessNode(fluidPumpProcessId('LiquidPump', 'Water'), { x: 0, y: 0 });
s().addRecipeToProcess(pump, fluidPumpProcessId('LiquidPump', 'Water'));
s().setProcessCount(pump, 1);
const waterIn: IgnoredProcessPort = { materialId: 'Water', direction: 'input' };
const waterOut: IgnoredProcessPort = { materialId: 'Water', direction: 'output' };
s().setProcessPortIgnored(pump, waterIn, true);
assert.equal(portEdge(pump, waterIn), undefined);
assert.ok(portEdge(pump, waterOut));
near(summary('Water'), 0);
s().setProcessPortIgnored(pump, waterIn, false);
assert.ok(portEdge(pump, waterIn));
assert.notEqual(portEdge(pump, waterIn)!.source, portEdge(pump, waterOut)!.target);

// Capacity mode must use actual operation, not the larger installed count.
reset();
const electrolyzer = s().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
s().addRecipeToProcess(electrolyzer, 'b:Electrolyzer#0');
s().setProcessCount(electrolyzer, 10);
s().setProcessCount(electrolyzer, undefined);
const oxygen = portEdge(electrolyzer, { materialId: 'Oxygen', direction: 'output' })!;
s().setExternalPort(oxygen.target, { mode: 'pin', value: 888 });
s().setProcessPortIgnored(electrolyzer, { materialId: 'Hydrogen', direction: 'output' }, true);
near(s().solveTrace.processes[electrolyzer].actualScale!, 1);
near(summary('Hydrogen'), 112);

// Disconnecting a shared port retains the other process but stops propagation.
reset();
const producer = s().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
s().addRecipeToProcess(producer, 'b:Electrolyzer#0');
s().setProcessCount(producer, 1);
const hydrogen: IgnoredProcessPort = { materialId: 'Hydrogen', direction: 'output' };
const sharedHydrogen = portEdge(producer, hydrogen)!.target;
s().addDestProcess(sharedHydrogen, 'b:HydrogenGenerator#0');
const consumer = s().nodes.find((node) => node.data.kind === 'process' && node.id !== producer)!;
s().setMaterialSurplusPolicy(sharedHydrogen, 'all');
assert.ok(s().solveTrace.processes[consumer.id].actualScale! > 0);
s().setProcessPortIgnored(producer, hydrogen, true);
assert.ok(findNodeDeep(s().nodes, sharedHydrogen));
assert.ok(s().edges.some((edge) => edge.source === sharedHydrogen && edge.target === consumer.id));
assert.equal(s().solveTrace.processes[consumer.id].actualScale, undefined);
near(summary('Hydrogen'), 112);
s().setProcessPortIgnored(producer, hydrogen, false);
assert.equal(portEdge(producer, hydrogen)?.target, sharedHydrogen);
assert.ok(s().solveTrace.processes[consumer.id].actualScale! > 0);
s().setProcessPortIgnored(producer, hydrogen, true);

// Reconfiguration while auto-solve is off still cannot recreate a hidden port.
s().setAutoSolve(false);
s().removeRecipeFromProcess(producer, 'b:Electrolyzer#0');
s().addRecipeToProcess(producer, 'b:Electrolyzer#0');
assert.equal(portEdge(producer, hydrogen), undefined);
s().setAutoSolve(true);

// Multiple recipes report their own actual scales, including ignored inputs.
reset();
const purifier = s().addProcessNode('b:WaterPurifier#0:Sand', { x: 0, y: 0 });
s().addRecipeToProcess(purifier, 'b:WaterPurifier#0:Sand');
s().addRecipeToProcess(purifier, 'b:WaterPurifier#0:Regolith');
s().setProcessCount(purifier, 2);
const ignoredSand: IgnoredProcessPort = { materialId: 'Sand', direction: 'input' };
s().setProcessPortIgnored(purifier, ignoredSand, true);
const rates = projectProcessNodeProviderPorts(data(purifier));
const sandRate = rates.find((row) => row.port.materialId === 'Sand')!.rate;
const sandScale = s().solveTrace.processes[purifier].recipes.find((row) => row.key.endsWith(':Sand'))!;
assert.ok(sandScale.determined);
near(summary('Sand'), -sandRate * sandScale.value);
assert.equal(portEdge(purifier, ignoredSand), undefined);

// Selected scopes and nested systems include ignored flows exactly once.
useStore.setState({ nodes: s().nodes.map((node) => ({ ...node, selected: true })) });
const selected = selectionBalanceScope(s().nodes, s().edges, s().solveTrace);
near(selected.flowEntries.find((entry) => entry.materialId === 'Sand')!.net, summary('Sand'));
const group = s().foldSelection('Port test')!;
assert.ok(group);
s().setProcessPortIgnored(purifier, ignoredSand, false);
s().setProcessPortIgnored(purifier, ignoredSand, true);
assert.ok(data(purifier).ignoredPorts?.length);
near(summary('Sand'), -sandRate * sandScale.value);
const nestedSaved = s().exportCanvas();
s().importCanvas(nestedSaved);
assert.ok(data(purifier).ignoredPorts?.length);
near(summary('Sand'), -sandRate * sandScale.value);

// Pending results do not invent a total from a displayed count.
reset();
const unknown = s().addProcessNode('b:Electrolyzer#0', { x: 0, y: 0 });
s().addRecipeToProcess(unknown, 'b:Electrolyzer#0');
s().setProcessPortIgnored(unknown, { materialId: 'Hydrogen', direction: 'output' }, true);
assert.equal(s().solveTrace.processes[unknown].ignoredFlows?.length ?? 0, 0);
near(summary('Hydrogen'), 0);

// A fully ignored fixed driver still reports its flows without creating materials.
s().setProcessCount(unknown, 1);
for (const port of projectProcessNodeProviderPorts(data(unknown))) {
  s().setProcessPortIgnored(unknown, port.port, true);
}
assert.equal(s().nodes.length, 1);
assert.equal(s().edges.length, 0);
near(summary('Hydrogen'), 112);
near(summary('Oxygen'), 888);
near(summary('Water'), -1000);
const invalid = JSON.parse(s().exportCanvas());
invalid.nodes[0].data.ignoredPorts = [{ materialId: 'Water', direction: 'sideways' }];
assert.throws(() => decodeCanvasDocument(JSON.stringify(invalid)));

// Maintenance belongs to installed capacity, even before selecting a fuel recipe.
reset();
const tuned = s().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
s().setProcessCount(tuned, 3);
s().setGeneratorTuneConfig(tuned, { enabled: true, tunerMachinery: 0 });
const chipFlow = summary(POWER_STATION_TOOLS_MATERIAL_ID);
assert.ok(chipFlow < 0);
s().setProcessPortIgnored(tuned, { materialId: POWER_STATION_TOOLS_MATERIAL_ID, direction: 'input' }, true);
near(summary(POWER_STATION_TOOLS_MATERIAL_ID), chipFlow);

console.log('Ignored ports: topology, propagation, summary, history, persistence, directions, capacity, recipes and systems passed.');
