import { strict as assert } from 'node:assert';
import { evaluateProcessCalculation } from '../calculation/providers/registry';
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { DATA_MINER_PROCESS_ID, dataMinerPorts, normalizeDataMinerConfig } from '../data/dataMinerModel';
import { powerSummaryForNodes } from '../data/powerModel';
import { processById } from '../data/processes';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { driverKindOf } from '../components/detail/driverRegistry';

const state = () => useStore.getState();
const process = processById.get(DATA_MINER_PROCESS_ID)!;
const near = (actual: number | undefined, expected: number) => {
  assert(actual != null && Math.abs(actual - expected) < 1e-8 * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);
};
assert.equal(driverKindOf(process), 'dataMiner');
assert.equal(process.calculation.providerId, 'data-miner');
for (const [temperatureC, expectedBanks] of [
  [-273.15, 16], [-263.15, 16], [-105.65, 8.9], [20, 3.235777777777778], [51.85, 1.8], [70, 1.8],
]) {
  const model = dataMinerPorts({ temperatureC });
  near(model.meta.banksPerCycle, expectedBanks);
  const bundle = evaluateProcessCalculation(process, { dataMiner: { temperatureC }, manualWork: { attributeLevel: 20, lit: true } });
  for (const port of bundle.visiblePorts) {
    const expected = (port.direction === 'input' ? model.inputs : model.outputs).find((p) => p.materialId === port.materialId)!;
    near(port.solverCoefficient.exact.kind === 'quantity' ? port.solverCoefficient.exact.value : undefined, expected.rate);
    const evidence = bundle.evidence.evidence(port.solverCoefficient.evidenceKey);
    assert.equal(evidence.kind, 'formula', 'Temperature must be represented by replayable formula evidence');
    assert.equal(evidence.coverage.level, 'full');
    assert(bundle.evidence.projectFormula(port.solverCoefficient.evidenceKey), 'Each port exposes its temperature derivation');
  }
}
assert.equal(normalizeDataMinerConfig({ temperatureC: NaN }).temperatureC, 20);
assert.equal(normalizeDataMinerConfig({ temperatureC: Infinity }).temperatureC, 20);
assert.equal(normalizeDataMinerConfig({ temperatureC: -500 }).temperatureC, -273.15);

state().resetCanvas();
state().setAutoSolve(false);
const id = state().addProcessNode(DATA_MINER_PROCESS_ID, { x: 0, y: 0 });
const data = () => state().nodes.find((n) => n.id === id)!.data as ProcessNodeData;
const materialNode = (materialId: string) => state().nodes.find((n) => n.data.kind === 'material' && n.data.materialId === materialId)!;
const plastic = materialNode('Polypropylene').id;
const banks = materialNode('OrbitalResearchDatabank').id;
assert.equal(data().dataMiner?.temperatureC, 20);
assert.equal(state().edges.length, 2, 'Palette placement creates the complete recipe');
state().setProcessCount(id, 1);
state().setProcessCount(id, undefined);
state().setExternalPort(banks, { mode: 'pin', value: 1000 / 600 });
for (const temperatureC of [-263.15, 20, 51.85]) {
  state().setDataMinerConfig(id, { temperatureC });
  const model = dataMinerPorts({ temperatureC });
  const { graph } = storeToLinear(state().nodes, state().edges, { autoSlackOpenEnds: true });
  const recipe = graph.drivers.find((d) => d.id === id)!.recipes[0];
  near(recipe.rates[plastic], -model.inputs[0].rate);
  near(recipe.rates[banks], model.outputs[0].rate);
  assert(recipe.exactRates?.[plastic] && recipe.exactRates[banks]);
  near(state().edges.find((e) => e.source === plastic)?.data?.rate as number, model.inputs[0].rate);
  near(state().edges.find((e) => e.target === banks)?.data?.rate as number, model.outputs[0].rate);
  state().calculateNow();
  assert.equal(state().conflict, null);
  near(state().solveTrace.processes[id].actualScale, 1 / model.meta.banksPerCycle);
  near(state().balance.find((b) => b.nodeId === plastic)?.net, -5000 / 600);
  near(powerSummaryForNodes(state().nodes, state().solveTrace.processes).consumedW, 1000 / model.meta.banksPerCycle);
  near(data().count, 1 / model.meta.banksPerCycle);
  assert.equal(data().pinned, false, 'Automatic quantity follows demand without a hidden cap');
}
const saved = state().exportCanvas();
state().resetCanvas();
state().importCanvas(saved);
assert.equal(data().dataMiner?.temperatureC, 51.85);
state().calculateNow();
near(state().solveTrace.processes[id].actualScale, 1 / 1.8);

// Old graphs lack a temperature config and may contain stale fixed-rate snapshots.
const legacy = JSON.parse(saved);
delete legacy.nodes.find((n: { id: string }) => n.id === id).data.dataMiner;
for (const e of legacy.edges) e.data.rate = 999;
state().importCanvas(JSON.stringify(legacy));
state().calculateNow();
near(state().solveTrace.processes[id].actualScale, 1 / 3.235777777777778);
near(state().edges.find((e) => e.source === plastic)?.data?.rate as number, dataMinerPorts().inputs[0].rate);

state().resetCanvas();
const anchor = state().addMaterialNode('OrbitalResearchDatabank', { x: 0, y: 0 });
const intent = materialPlacementIntents('OrbitalResearchDatabank', 'output').find((i) => i.process.id === DATA_MINER_PROCESS_ID)!;
assert(intent, 'The material directory exposes Data Miner production');
const placed = state().addMaterialPlacementIntent(anchor, intent);
assert(placed && state().edges.some((e) => e.source === placed && e.target === anchor), 'Material placement preserves the chosen anchor');
state().setDataMinerConfig(placed, { temperatureC: -263.15 });
state().setProcessCount(placed, 1);
state().calculateNow();
near(state().balance.find((b) => b.nodeId === anchor)?.flow, 16000 / 600);
near(powerSummaryForNodes(state().nodes, state().solveTrace.processes).consumedW, 1000);
console.log('Data Miner temperature, formula evidence, demand-driven power, persistence and material placement passed.');
