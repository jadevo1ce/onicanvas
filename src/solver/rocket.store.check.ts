import { strict as assert } from 'node:assert';
import { useStore, allNodesDeep } from '../store';
import { createRocketModuleInstance, rocketStats } from '../data/rocketModel';
import { isRocketTravelMaterialId, rocketTravelMaterialId } from '../data/rocketIdentity';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { materialTemperaturePresentation } from '../utils/materialTemperaturePresentation';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const state = () => useStore.getState();
const near = (actual: number | undefined, expected: number) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const data = (id: string) => allNodesDeep(state().nodes).find((node) => node.id === id)!.data as ProcessNodeData;
const modules = () => [createRocketModuleInstance('SmallOxidizerTank', 'oxidizer-a'), createRocketModuleInstance('HabitatModuleSmall', 'nose-a')];
const portNode = (id: string, materialId: string) => {
  const edge = state().edges.find((entry) => (entry.target === id || entry.source === id)
    && state().nodes.some((node) => node.data.kind === 'material' && node.data.materialId === materialId
      && (node.id === entry.source || node.id === entry.target)));
  return edge ? state().nodes.find((node) => node.data.kind === 'material' && (node.id === edge.source || node.id === edge.target)) : undefined;
};

state().resetCanvas();
const id = state().addProcessNode('rocket:KeroseneEngineClusterSmall', { x: 0, y: 0 });
assert.ok(id);
assert.notEqual(data(id).pinned, true);
assert.equal(data(id).rocket!.pilotSkill, 20, 'New rockets default to pilot skill 20');
state().setRocketConfig(id, { pilotSkill: 0 });
state().setProcessCount(id, 1);
assert.equal(portNode(id, 'OxyRock'), undefined, 'A bare engine does not create a default oxidizer input');
assert.ok(state().conflict, 'An incomplete assembly must not publish solved supply');
assert.ok(state().diagnostics.some((entry) => entry.code === 'provider.rocket-configuration'
  && entry.evidence.some((evidence) => evidence.kind === 'rocket-configuration' && evidence.codes.includes('missing-nosecone'))));
assert.ok(state().diagnostics.every((entry) => entry.remedies.length === 0), 'An incomplete craft cannot be repaired by changing its count');
state().setRocketConfig(id, { modules: modules().reverse() });
assert.deepEqual(data(id).rocket!.modules, modules(), 'Configuration edits automatically move a misplaced nosecone to the top');
assert.equal(state().conflict, null);
// Adding a body module after the cap is one undoable, automatically ordered edit.
await Promise.resolve();
const beforeAssembly = structuredClone(data(id).rocket!);
state().setRocketConfig(id, { modules: [...beforeAssembly.modules, createRocketModuleInstance('BatteryModule', 'battery-a')] });
const afterAssembly = structuredClone(data(id).rocket!);
assert.deepEqual(afterAssembly.modules.map((module) => module.moduleId), ['SmallOxidizerTank', 'BatteryModule', 'HabitatModuleSmall']);
await Promise.resolve();
state().undo();
assert.deepEqual(data(id).rocket, beforeAssembly, 'Undo restores the original assembly and loads');
state().redo();
assert.deepEqual(data(id).rocket, afterAssembly, 'Redo restores automatic ordering as one edit');
state().undo();
const instance = data(id).rocket!.instanceId;
const distanceId = rocketTravelMaterialId(data(id).rocket!.engineId);
const travel = portNode(id, distanceId)!;
assert.ok(travel);
const petroleum = portNode(id, 'Petroleum')!;
near(state().balance.find((entry) => entry.nodeId === petroleum.id)?.flow, 232.5);
near(state().balance.find((entry) => entry.nodeId === travel.id)?.flow, 3.1 / 600);
near(rocketStats(data(id).rocket).enduranceCycles!, 10 / 3.1);
assert.equal(state().edges.filter((edge) => edge.source === id).length, 1);
const driver = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true }).graph.drivers.find((entry) => entry.id === id)!;
assert.equal(driver.fixedCount, 1);
assert.equal(driver.recipes.length, 1);
state().setProcessCount(id, 0.25);
assert.equal(data(id).count, 0.25);
near(state().balance.find((entry) => entry.nodeId === travel.id)?.flow, 3.1 / 600 / 4);
state().setProcessCount(id, 1);

// Fuel is fixed, and tank-family edits reconcile the oxidizer input in one update.
state().setRocketConfig(id, { fuelMaterialId: 'Steam', modules: [createRocketModuleInstance('OxidizerTankLiquidCluster', 'liquid-oxide'), modules()[1]] });
assert.equal(data(id).rocket!.fuelMaterialId, 'Petroleum');
assert.equal(data(id).rocket!.oxidizerId, 'LiquidOxygen');
assert.ok(portNode(id, 'LiquidOxygen'));
assert.equal(portNode(id, 'OxyRock'), undefined);
assert.equal(portNode(id, distanceId)?.id, travel.id, 'Propellant changes retain the owned distance node');
state().setRocketConfig(id, { modules: modules() });
assert.equal(data(id).rocket!.oxidizerId, 'OxyRock');
state().setRocketConfig(id, { oxidizerId: 'Fertilizer' });
assert.ok(portNode(id, 'Fertilizer'));
assert.equal(portNode(id, 'LiquidOxygen'), undefined);
state().setRocketConfig(id, { oxidizerId: 'OxyRock' });
near(state().balance.find((entry) => entry.nodeId === travel.id)?.flow, 3.1 / 600);

// Empty installed tanks retain their input; removing the last tank removes only that input.
state().setRocketConfig(id, { loadMode: 'custom', modules: modules().map((row) => ({ ...row, loadAmount: 0 })) });
const emptyOxidizer = portNode(id, 'OxyRock')!;
assert.ok(emptyOxidizer);
assert.equal(rocketStats(data(id).rocket).rangeHex, 0);
state().setRocketConfig(id, { modules: [modules()[1]] });
assert.equal(portNode(id, 'OxyRock'), undefined);
assert.ok(!state().nodes.some((node) => node.id === emptyOxidizer.id), 'The detached automatic oxidizer card is removed');
assert.equal(portNode(id, 'Petroleum')?.id, petroleum.id);
assert.equal(portNode(id, distanceId)?.id, travel.id);
assert.ok(state().conflict, 'A missing tank still blocks the craft');
assert.ok(!state().balance.some((entry) => entry.nodeId === travel.id));
state().setRocketConfig(id, { loadMode: 'full', modules: modules() });
assert.ok(portNode(id, 'OxyRock'));
assert.equal(state().conflict, null);

// Previously saved bare engines may contain the old generated oxide edge.
const configured = state().exportCanvas();
const legacy = JSON.parse(configured);
legacy.nodes.find((node: { id: string }) => node.id === id).data.rocket.modules = [];
const legacyOxidizerId = portNode(id, 'OxyRock')!.id;
state().importCanvas(JSON.stringify(legacy));
assert.equal(portNode(id, 'OxyRock'), undefined);
assert.ok(!state().nodes.some((node) => node.id === legacyOxidizerId));
assert.equal(portNode(id, 'Petroleum')?.id, petroleum.id);
assert.equal(portNode(id, distanceId)?.id, travel.id);
const migrated = state().exportCanvas();
state().importCanvas(migrated);
assert.equal(state().exportCanvas(), migrated, 'Loading an already migrated bare engine is idempotent');
// An explicit material supply remains available even after its obsolete rocket edge is removed.
legacy.nodes.find((node: { id: string }) => node.id === legacyOxidizerId).data.externalPort = { mode: 'pin', value: -100 };
state().importCanvas(JSON.stringify(legacy));
assert.equal(portNode(id, 'OxyRock'), undefined);
assert.ok(state().nodes.some((node) => node.id === legacyOxidizerId && node.data.kind === 'material' && node.data.externalPort));
state().importCanvas(configured);

// Ordinary fixed travel demand scales one craft's utilization and all resource inputs.
state().setProcessCount(id, undefined);
state().setExternalPort(travel.id, { mode: 'pin', value: 1.178 / 600 });
assert.equal(state().conflict, null);
near(data(id).count, 0.38);
near(state().balance.find((entry) => entry.nodeId === petroleum.id)?.flow, 88.35);
near(state().balance.find((entry) => entry.nodeId === travel.id)?.flow, 1.178 / 600);
near(rocketStats(data(id).rocket).rangeHex, 10);
state().setExternalPort(travel.id, { mode: 'pin', value: 6.2 / 600 });
assert.ok(state().conflict, 'One craft cannot satisfy demand above its rated output');
state().setExternalPort(travel.id, { mode: 'pin', value: 1.55 / 600 });
near(data(id).count, 0.5);
state().setMaterialTemperature(travel.id, { mode: 'fixed', valueC: 100 });
assert.equal((state().nodes.find((node) => node.id === travel.id)!.data as MaterialNodeData).temperature, undefined);
state().setExternalPort(travel.id, null);
state().setProcessCount(id, 1);

const saved = state().exportCanvas();
state().resetCanvas(); state().importCanvas(saved);
assert.equal(data(id).rocket!.instanceId, instance);
assert.equal(state().conflict, null);
near(state().balance.find((entry) => entry.nodeId === travel.id)?.flow, 3.1 / 600);
assert.ok(state().edges.every((edge) => !(edge.data as Record<string, unknown>)?.pending));

// A fixed utilization cannot be silently reduced to fit an insufficient fuel supply.
state().setExternalPort(petroleum.id, { mode: 'pin', value: -100 });
assert.ok(state().conflict);
assert.notEqual(state().solveTrace.processes[id]?.determined, true);
assert.ok(!state().balance.some((entry) => entry.nodeId === travel.id));
state().setProcessCount(id, undefined);
assert.equal(state().conflict, null, 'Releasing utilization lets the declared fuel supply drive travel');
near(data(id).count, 100 / 232.5);
near(state().balance.find((entry) => entry.nodeId === petroleum.id)?.flow, 100);
state().setExternalPort(travel.id, null);
state().setExternalPort(petroleum.id, null);
state().setProcessCount(id, 1);
assert.equal(state().conflict, null);

// Exhaust recovery adds a temperature-locked material output and an independent Heat ledger.
state().setRocketConfig(id, {
  exhaustRecovery: true, exhaustEventMode: 'both', exhaustTravelDistance: 20,
  exhaustMissionInterval: 2, exhaustRecoveryRate: 0.5,
});
const exhaustModel = rocketStats(data(id).rocket).exhaust;
const exhaustMaterial = portNode(id, 'CarbonDioxide')!;
const exhaustHeat = portNode(id, 'Heat')!;
assert.ok(exhaustMaterial && exhaustHeat);
const exhaustEdge = state().edges.find((edge) => edge.source === id && edge.target === exhaustMaterial.id)!;
const heatEdge = state().edges.find((edge) => edge.source === id && edge.target === exhaustHeat.id)!;
assert.equal((exhaustEdge.data as { temperatureC?: number }).temperatureC, 990);
assert.equal((exhaustEdge.data as { fixedProducerTemperature?: boolean }).fixedProducerTemperature, true);
const exhaustTemperature = materialTemperaturePresentation(state().nodes, state().edges, exhaustMaterial.id, false);
assert.equal(exhaustTemperature.visible, true);
assert.equal(exhaustTemperature.valueC, 990, 'The exhaust product displays its spawn temperature on the canvas');
assert.equal((heatEdge.data as { thermalSide?: string }).thermalSide, '火箭尾焰回收热量');
near(state().balance.find((entry) => entry.nodeId === exhaustMaterial.id)?.flow, exhaustModel.recoveredKgPerCycle * 1000 / 600);
near(state().balance.find((entry) => entry.nodeId === exhaustHeat.id)?.flow, exhaustModel.recoveredHeatKDTUPerSecond);
const recoverySaved = state().exportCanvas();
state().importCanvas(recoverySaved);
assert.equal(data(id).rocket!.exhaustRecovery, true);
assert.equal((state().edges.find((edge) => edge.source === id && portNode(id, 'CarbonDioxide')?.id === edge.target)?.data as { temperatureC?: number }).temperatureC, 990);
state().setRocketConfig(id, { exhaustRecovery: false });
assert.equal(portNode(id, 'CarbonDioxide'), undefined);
assert.equal(portNode(id, 'Heat'), undefined);

// Configuration failure affects its own component; another independent rocket still solves.
const other = state().addProcessNode('rocket:CO2Engine', { x: 0, y: 700 });
state().setProcessCount(other, 1);
state().setRocketConfig(other, { modules: [createRocketModuleInstance('HabitatModuleSmall', 'nose-b')] });
assert.equal(state().conflict, null);
const otherTravel = portNode(other, rocketTravelMaterialId(data(other).rocket!.engineId))!;
state().setRocketConfig(id, { modules: [modules()[0]] });
assert.ok(!state().balance.some((entry) => entry.nodeId === travel.id));
assert.equal(state().solveTrace.processes[other]?.determined, true);
assert.ok(state().balance.some((entry) => entry.nodeId === otherTravel.id));
state().setRocketConfig(id, { modules: modules() });
assert.equal(state().conflict, null);

// Legacy callers cannot turn one engine process into another craft type.
const fixedConfig = structuredClone(data(id).rocket);
state().setRocketConfig(id, { engineId: 'BiodieselEngineCluster' });
assert.equal(data(id).processId, 'rocket:KeroseneEngineClusterSmall');
assert.deepEqual(data(id).rocket, fixedConfig);
near(state().balance.find((entry) => entry.nodeId === travel.id)?.flow, 3.1 / 600);
assert.equal(state().conflict, null);
state().deleteCanvasElements([id], []);
assert.ok(allNodesDeep(state().nodes).some((node) => node.data.kind === 'material' && node.data.materialId === distanceId), 'Ordinary travel resources survive removal of a producer');
assert.equal(allNodesDeep(state().nodes).filter((node) => node.data.kind === 'material' && isRocketTravelMaterialId(node.data.materialId)).length, 2);
assert.doesNotThrow(() => state().exportCanvas());
state().resetCanvas();
console.log('Rocket store checks passed: flow, fixed engine, fractional utilization capped at one craft, ordinary resource demand, save/load, shortage, invalidation, component isolation and deletion.');
