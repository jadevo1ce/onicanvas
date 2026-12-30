import { strict as assert } from 'node:assert';
import {
  FETCH_DRONE_ENERGY_PROCESS_ID, SWEEPY_ENERGY_PROCESS_ID, SWEEPY_NIGHT_SECONDS,
  normalizeRobotEnergyConfig, robotEnergyStats,
} from '../data/robotEnergyModel';
import { processById } from '../data/processes';
import { physicalKgForCatalogAmount } from '../data/itemUnitModel';
import { processPowerProfile, powerContributionForProcessNode } from '../data/powerModel';
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { robotEnergyCalculationProvider } from '../calculation/providers/robotEnergy';
import { catalogProviderConfig, processIdentity } from '../calculation/providers/processConfig';
import { buildBundleCoverageReport } from '../calculation/runtime';
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { driverKindOf } from '../components/detail/driverRegistry';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const near = (actual: number | undefined, expected: number) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
assert.deepEqual(normalizeRobotEnergyConfig({ utilization: -1 }), { battery: 'reusable', utilization: 0 });
assert.equal(normalizeRobotEnergyConfig({ utilization: Infinity }).utilization, 1);
assert.equal(normalizeRobotEnergyConfig({ utilization: 2 }).utilization, 1);
near(SWEEPY_NIGHT_SECONDS, 75);
// Default and legacy charging settings all resolve to the same day/night model.
for (const config of [undefined, {}, { utilization: 0 }, { utilization: 0.25 }, { utilization: 1 }, { battery: 'uranium' as const, utilization: NaN }]) {
  const stats = robotEnergyStats(SWEEPY_ENERGY_PROCESS_ID, config);
  near(stats.gridPowerW, 30);
  near(stats.energyKJPerCycle, 18);
  near(stats.nameplatePowerW, 240);
  near(stats.activeSecondsPerCycle, 75);
  assert.deepEqual(stats.config, { battery: 'reusable', utilization: 0.125 });
}

for (const id of [FETCH_DRONE_ENERGY_PROCESS_ID, SWEEPY_ENERGY_PROCESS_ID]) {
  const process = processById.get(id)!;
  assert.equal(driverKindOf(process), 'robotEnergy');
  const scenarios = robotEnergyCalculationProvider.scenarios(processIdentity(process), catalogProviderConfig(process));
  const runs = scenarios.map((scenario) => ({
    processId: id, scenarioId: scenario.scenarioId,
    bundle: robotEnergyCalculationProvider.evaluate({ identity: processIdentity(process), config: robotEnergyCalculationProvider.normalize(scenario.config), gameDataVersion: 'builtin', activeRecipeIds: [id] }),
  }));
  assert.ok(buildBundleCoverageReport(runs).entries.every((row) => row.mode === 'native' && row.level === 'full' && row.evidenceKind !== 'unexplained'));
  for (const run of runs) {
    const config = (run.bundle.normalizedConfig as { robotEnergy: ProcessNodeData['robotEnergy'] }).robotEnergy;
    const stats = robotEnergyStats(id, config);
    const power = run.bundle.metrics['robot-energy.average-power'].exact;
    assert.equal(power.kind, 'quantity');
    if (power.kind === 'quantity') near(power.value, stats.averagePowerW);
    if (id === SWEEPY_ENERGY_PROCESS_ID) {
      assert.equal(run.bundle.metrics['robot-energy.utilization'], undefined, 'Night charging must not be presented as a player setting');
      const night = run.bundle.metrics['robot-energy.night-seconds'].exact;
      assert.equal(night.kind, 'quantity');
      if (night.kind === 'quantity') near(night.value, 75);
      near(stats.averagePowerW, 30);
    }
    const data: ProcessNodeData = { kind: 'process', processId: id, recipeIds: [id], robotEnergy: config };
    near(processPowerProfile(process, data).consumedW, stats.gridPowerW);
    for (const port of run.bundle.visiblePorts) {
      const value = port.solverCoefficient.exact;
      assert.equal(value.kind, 'quantity');
      if (value.kind === 'quantity') near(value.value * 600 / (physicalKgForCatalogAmount(port.materialId, 1) * 1000), stats.batteriesPerCycle);
    }
  }
}
for (const battery of ['reusable', 'metal', 'uranium'] as const) {
  const stats = robotEnergyStats(FETCH_DRONE_ENERGY_PROCESS_ID, { battery });
  near(stats.batteriesPerCycle, 0.25);
  near(stats.energyKJPerCycle, 30);
  near(stats.gridPowerW, 0);
  // Uranium banks weigh 10 kg; reusable and metal banks weigh 20 kg.
  near(stats.inputs[0].rate, (battery === 'uranium' ? 2.5 : 5) * 1000 / 600);
  assert.equal(stats.outputs.length, battery === 'reusable' ? 1 : 0);
}

const state = () => useStore.getState();
const data = (id: string) => state().nodes.find((node) => node.id === id)!.data as ProcessNodeData;
const ports = (id: string) => state().edges.flatMap((edge) => {
  const direction = edge.target === id ? 'input' : edge.source === id ? 'output' : undefined;
  if (!direction) return [];
  const nodeId = direction === 'input' ? edge.source : edge.target;
  const material = state().nodes.find((node) => node.id === nodeId)?.data;
  return material?.kind === 'material' ? [{ nodeId, direction, materialId: material.materialId }] : [];
});
state().resetCanvas();
const flydo = state().addProcessNode(FETCH_DRONE_ENERGY_PROCESS_ID, { x: 0, y: 0 });
assert.equal(data(flydo).count, 1);
assert.equal(data(flydo).pinned, true);
assert.deepEqual(ports(flydo).map((port) => port.materialId).sort(), ['Electrobank', 'EmptyElectrobank']);
state().setProcessCount(flydo, 8);
const balance = (materialId: string) => state().balance.find((row) => row.materialId === materialId)?.net;
near(balance('Electrobank'), -2 * 20_000 / 600);
near(balance('EmptyElectrobank'), 2 * 20_000 / 600);
const graph = storeToLinear(state().nodes, state().edges).graph;
const driver = graph.drivers.find((entry) => entry.id === flydo)!;
assert.equal(driver.fixedCount, 8);

state().setRobotEnergyConfig(flydo, { battery: 'uranium', utilization: 0.5 });
assert.deepEqual(ports(flydo).map((port) => port.materialId), ['DisposableElectrobank_UraniumOre']);
near(balance('DisposableElectrobank_UraniumOre'), -10_000 / 600);
state().setRobotEnergyConfig(flydo, { battery: 'reusable', utilization: 0 });
assert.equal(ports(flydo).length, 2);
near(balance('Electrobank') ?? 0, 0);
assert.ok(state().edges.filter((edge) => edge.source === flydo || edge.target === flydo)
  .every((edge) => (edge.data as { rate?: number }).rate === 0 && state().solveTrace?.edges[edge.id]?.value === 0));
assert.equal(data(flydo).count, 8);

const dock = state().addProcessNode(SWEEPY_ENERGY_PROCESS_ID, { x: 400, y: 0 });
assert.deepEqual(data(dock).robotEnergy, { battery: 'reusable', utilization: 0.125 });
state().setProcessCount(dock, 2);
// Programmatic attempts to set an old manual fraction cannot change the model.
state().setRobotEnergyConfig(dock, { utilization: 0.25 });
assert.equal(ports(dock).length, 0);
const dockProcess = processById.get(SWEEPY_ENERGY_PROCESS_ID)!;
const contribution = powerContributionForProcessNode(dockProcess, data(dock), { actualScale: 2, determined: true });
assert.equal(contribution?.status, 'exact');
if (contribution?.status === 'exact') {
  near(contribution.averageConsumedW, 60);
  near(contribution.consumedKJPerCycle, 36);
  near(contribution.profile.nameplateConsumedW, 240);
}
state().setRobotEnergyConfig(flydo, { battery: 'metal', utilization: 0.4 });
const saved = state().exportCanvas();
state().importCanvas(saved);
assert.deepEqual(data(flydo).robotEnergy, { battery: 'metal', utilization: 0.4 });
assert.deepEqual(data(dock).robotEnergy, { battery: 'reusable', utilization: 0.125 });
assert.equal(ports(dock).length, 0);
assert.equal(ports(flydo)[0].materialId, 'DisposableElectrobank_RawMetal');
// Imported canvases must calculate correctly before opening their detail panel.
const legacyCanvas = JSON.parse(saved);
legacyCanvas.nodes.find((node: { id: string }) => node.id === dock).data.robotEnergy = { battery: 'metal', utilization: 1 };
state().importCanvas(JSON.stringify(legacyCanvas));
near(processPowerProfile(dockProcess, data(dock)).consumedW, 30);
const legacyBundle = evaluateProcessCalculation(dockProcess, data(dock));
const legacyPower = legacyBundle.metrics['robot-energy.average-power'].exact;
assert.equal(legacyPower.kind, 'quantity');
if (legacyPower.kind === 'quantity') near(legacyPower.value, 30);
state().setProcessCount(dock, 0);
const stopped = powerContributionForProcessNode(dockProcess, data(dock), { actualScale: 0, determined: true });
near(stopped?.averageConsumedW, 0);
near(stopped?.consumedKJPerCycle, 0);

// A charger supplies eight continuously powered Flydos in a closed bank loop.
state().resetCanvas();
const fleet = state().addProcessNode(FETCH_DRONE_ENERGY_PROCESS_ID, { x: 0, y: 0 });
state().setProcessCount(fleet, 8);
const full = ports(fleet).find((port) => port.materialId === 'Electrobank')!.nodeId;
const empty = ports(fleet).find((port) => port.materialId === 'EmptyElectrobank')!.nodeId;
const charger = state().addBareDriver(full, 'b:ElectrobankCharger#0', 'source')!;
state().addRecipeToProcess(charger, 'b:ElectrobankCharger#0');
const otherEmpty = ports(charger).find((port) => port.materialId === 'EmptyElectrobank')!.nodeId;
if (otherEmpty !== empty) state().mergeMaterialNodes(empty, otherEmpty);
state().solve();
assert.equal(state().conflict, null);
near(data(charger).count, 1);
near(balance('Electrobank'), 0);
near(balance('EmptyElectrobank'), 0);
const chargerPower = processPowerProfile(processById.get('b:ElectrobankCharger#0')!, data(charger));
near(chargerPower.consumedW, 480);
near(processPowerProfile(processById.get(FETCH_DRONE_ENERGY_PROCESS_ID)!, data(fleet)).consumedW, 0);
assert.equal(evaluateProcessCalculation(dockProcess).visiblePorts.length, 0);

// Both bank input and empty-bank output provide usable material-menu entry points.
for (const [materialId, side] of [['Electrobank', 'dest'], ['EmptyElectrobank', 'source']] as const) {
  state().resetCanvas();
  const anchor = state().addMaterialNode(materialId, { x: 0, y: 0 });
  const robot = state().addBareDriver(anchor, FETCH_DRONE_ENERGY_PROCESS_ID, side)!;
  assert.equal(ports(robot).length, 2);
  assert.ok(ports(robot).some((port) => port.nodeId === anchor));
}
for (const [materialId, battery] of [['DisposableElectrobank_RawMetal', 'metal'], ['DisposableElectrobank_UraniumOre', 'uranium']] as const) {
  state().resetCanvas();
  const anchor = state().addMaterialNode(materialId, { x: 0, y: 0 });
  const intent = materialPlacementIntents(materialId, 'input').find((entry) => entry.providerId === 'robot-energy')!;
  assert.ok(intent);
  const robot = state().addMaterialPlacementIntent(anchor, intent)!;
  assert.ok(robot);
  assert.equal(data(robot).robotEnergy?.battery, battery);
  assert.deepEqual(ports(robot).map((port) => [port.nodeId, port.materialId]), [[anchor, materialId]]);
}
console.log('Robot energy checks passed: banks, units, native evidence, Flydo powered time, standard day/night estimate, peak power, legacy save/load and charger loop.');
