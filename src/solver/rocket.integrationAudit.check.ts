import { strict as assert } from 'node:assert';
import { allNodesDeep, useStore } from '../store';
import { createRocketModuleInstance, rocketStats } from '../data/rocketModel';
import { rocketTravelMaterialId } from '../data/rocketIdentity';
import { storeToLinear } from '../calculation/integration/store-bridge';
import type { ProcessNodeData } from '../types';

const s = () => useStore.getState();
const data = (id: string) => allNodesDeep(s().nodes).find((node) => node.id === id)!.data as ProcessNodeData;
const material = (id: string) => s().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === id)!;
const near = (value: number | undefined, expected: number) => assert.ok(value != null && Math.abs(value - expected) < 1e-8, `${value} != ${expected}`);
const flow = (id: string) => s().balance.find((row) => row.nodeId === id)?.flow;
const configurationEvidence = (id: string) => s().diagnostics.flatMap((diagnostic) => diagnostic.evidence)
  .find((evidence) => evidence.kind === 'rocket-configuration' && evidence.processNodeId === id);
s().resetCanvas();
const rocket = s().addProcessNode('rocket:KeroseneEngineClusterSmall', { x: 0, y: 0 });
s().setProcessCount(rocket, 1);
s().setRocketConfig(rocket, { modules: [createRocketModuleInstance('SmallOxidizerTank', 'oxide'), createRocketModuleInstance('HabitatModuleSmall', 'nose')] });
const travelId = rocketTravelMaterialId(data(rocket).rocket!.engineId);
const travel = material(travelId); const petroleum = material('Petroleum');
const other = s().addProcessNode('rocket:CO2Engine', { x: 0, y: 700 });
s().setProcessCount(other, 1);
s().setRocketConfig(other, { modules: [createRocketModuleInstance('HabitatModuleSmall', 'other-nose')] });
const otherTravel = material(rocketTravelMaterialId(data(other).rocket!.engineId));
const otherFlow = flow(otherTravel.id)!;

// Missing a separate nosecone keeps a known pilot and nonzero rated coefficients.
// The zero capacity constraint, rather than erasing that recipe, blocks operation.
const authoredModules = data(rocket).rocket!.modules;
s().setRocketConfig(rocket, { modules: [createRocketModuleInstance('SmallOxidizerTank', 'oxide'), createRocketModuleInstance('HabitatModuleMedium', 'crew')] });
const noNose = storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true }).graph.drivers.find((driver) => driver.id === rocket)!;
assert.equal(noNose.fixedCount, 1); assert.equal(noNose.capCount, 0);
assert.ok(noNose.recipes[0]!.rates[travel.id]! > 0 && noNose.recipes[0]!.rates[petroleum.id]! < 0);
assert.equal(flow(travel.id), undefined); near(flow(otherTravel.id), otherFlow);
const noNoseEvidence = configurationEvidence(rocket);
assert.ok(noNoseEvidence?.kind === 'rocket-configuration' && noNoseEvidence.codes.includes('missing-nosecone'));
assert.equal(noNoseEvidence.missingPorts, false, 'Known ports stay connected for an incomplete assembly');
s().setRocketConfig(rocket, { modules: authoredModules });
near(flow(travel.id), 4.65 / 600);
assert.equal(configurationEvidence(rocket), undefined);

// A conflict's minimal core is NOT the set of all affected nodes. Readout UIs must
// consume the solved trace/balance, not certify a rocket just because its id is absent.
s().addSourceProcess(petroleum.id, 'b:OilRefinery#0');
const refinery = s().nodes.find((node) => node.data.kind === 'process' && node.data.processId === 'b:OilRefinery#0')!;
s().setProcessCount(refinery.id, 1);
const methane = material('Methane'); s().setExternalPort(methane.id, { mode: 'pin', value: 100 });
assert.ok(s().conflict && !s().conflict!.nodeIds.includes(rocket));
assert.equal(rocketStats(data(rocket).rocket).valid, true);
assert.notEqual(s().solveTrace.processes[rocket]?.determined, true);
assert.equal(flow(travel.id), undefined);
assert.equal(s().solveTrace.processes[other]?.determined, true);
near(flow(otherTravel.id), otherFlow);
// Configuration errors take precedence only while present. Repairing the craft
// must expose a remaining upstream conflict rather than clearing the component.
s().setRocketConfig(rocket, { modules: [authoredModules[0]!] });
assert.ok(configurationEvidence(rocket));
s().setRocketConfig(rocket, { modules: authoredModules });
assert.equal(configurationEvidence(rocket), undefined);
assert.ok(s().conflict && s().diagnostics.length > 0);
assert.notEqual(s().solveTrace.processes[rocket]?.determined, true);
assert.equal(flow(travel.id), undefined); near(flow(otherTravel.id), otherFlow);
s().setExternalPort(methane.id, null);
assert.equal(s().conflict, null); near(flow(travel.id), 4.65 / 600);

// Removing a required edge must not reduce the recipe to a free distance source.
const inputEdge = s().edges.find((edge) => edge.source === petroleum.id && edge.target === rocket)!;
s().deleteCanvasElements([], [inputEdge.id]);
const blocked = storeToLinear(s().nodes, s().edges, { autoSlackOpenEnds: true }).graph.drivers.find((driver) => driver.id === rocket)!;
assert.equal(blocked.fixedCount, 1); assert.equal(blocked.capCount, 0);
assert.equal(flow(travel.id), undefined); near(flow(otherTravel.id), otherFlow);
const disconnectedEvidence = configurationEvidence(rocket);
assert.ok(disconnectedEvidence?.kind === 'rocket-configuration' && disconnectedEvidence.missingPorts);
assert.deepEqual(disconnectedEvidence.codes, [], 'A missing connection does not invent a configuration error');
s().setRocketConfig(rocket, {});
assert.equal(s().conflict, null); near(flow(travel.id), 4.65 / 600);
assert.equal(configurationEvidence(rocket), undefined);

// A setting update must replace current coefficients, not create a second owner.
s().setRocketConfig(rocket, { pilotSkill: 10 });
near(flow(travel.id), 3.875 / 600);
assert.equal(allNodesDeep(s().nodes).filter((node) => node.data.kind === 'material' && node.data.materialId === travelId).length, 1);
const updatedEdge = s().edges.find((edge) => edge.source === rocket && edge.target === travel.id)!;
near((updatedEdge.data as { rate?: number }).rate, 3.875 / 600);

// Other engine types are separate nodes, with independent inventory and output.
const largeRocket = s().addProcessNode('rocket:KeroseneEngineCluster', { x: 0, y: 1400 });
s().setProcessCount(largeRocket, 1);
s().setRocketConfig(largeRocket, { loadMode: 'custom', engineFuelAmount: 450, pilotSkill: 20,
  modules: [createRocketModuleInstance('LiquidFuelTankCluster', 'external-fuel'), ...authoredModules] });
const largeTravel = material(rocketTravelMaterialId(data(largeRocket).rocket!.engineId));
assert.equal(rocketStats(data(largeRocket).rocket).fuelLoaded, 900);
assert.equal(configurationEvidence(largeRocket), undefined);
assert.equal(s().conflict, null);
near(flow(largeTravel.id), 4.5 / 600);
s().setRocketConfig(largeRocket, { engineId: 'KeroseneEngineClusterSmall', pilotSkill: 0 });
assert.equal(data(largeRocket).processId, 'rocket:KeroseneEngineCluster');
assert.equal(data(largeRocket).rocket!.engineId, 'KeroseneEngineCluster');
near(flow(largeTravel.id), 3 / 600);
assert.equal(rocketStats(data(rocket).rocket).fuelLoaded, 450);
near(flow(travel.id), 3.875 / 600);

// Updating a hidden member keeps its resource identity. Removing the fold preserves
// the shared boundary and the independently solved craft.
s().onNodesChange([{ id: rocket, type: 'select', selected: true }, { id: petroleum.id, type: 'select', selected: true }]);
const group = s().foldSelection('rocket audit'); assert.ok(group);
s().setRocketConfig(rocket, { pilotSkill: 0, engineId: 'CO2Engine' });
assert.equal(data(rocket).rocket!.engineId, 'KeroseneEngineClusterSmall');
near(flow(travel.id), 3.1 / 600);
assert.equal(rocketTravelMaterialId(data(rocket).rocket!.engineId), travelId);
s().deleteCanvasElements([group!], []);
assert.ok(allNodesDeep(s().nodes).some((node) => node.data.kind === 'material' && node.data.materialId === travelId));
assert.ok(allNodesDeep(s().nodes).some((node) => node.id === other));
near(flow(otherTravel.id), otherFlow);
assert.doesNotThrow(() => s().exportCanvas());
s().resetCanvas();
console.log('Rocket integration audit: upstream core omission, current solved-state invalidation, disconnected input cap, stable updated coefficients, independent components, folded updates and owner-specific deletion.');
