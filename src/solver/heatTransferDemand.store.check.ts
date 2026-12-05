// Heat demand must reach a heater through separate hot/cold heat-transfer ledgers.
import { strict as assert } from 'node:assert';
import { useStore } from '../store';

const st = () => useStore.getState();
const material = (id: string, materialId: string, temperatureC?: number) => ({
  id, type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId,
    ...(temperatureC == null ? {} : { temperature: { mode: 'fixed', valueC: temperatureC, heatSide: 'output' } }),
  },
});
const process = (id: string, processId: string, config: object) => ({
  id, type: 'process', position: { x: 100, y: 0 },
  data: { kind: 'process', processId, recipeIds: [processId], ...config },
});
const pump = (id: string) => process(id, 'b:LiquidConditioner#heatTransfer', {
  heatTransfer: { coolantId: 'Water', flowKgS: 10, inputTemperatureC: 20, packetMode: 'full', heatMode: 'normal' },
});
const heater = (id: string) => process(id, 'b:LiquidHeater#heat', { liquidTepidizer: { mode: 'normal' } });
// Synthetic equivalent of the reported CO2 graph; no private layout or snapshot metadata.
const archive = JSON.stringify({ format: 'oni-canvas', version: 13, moduleLabels: {}, nodes: [
  process('geyser', 'g:liquid_co2', { count: 1, pinned: true, geyser: {
    mode: 'quick', tuners: 0, activeAvgGs: 250, eruptionPct: 0.5, yearPct: 0.6,
  } }),
  material('liquid', 'LiquidCarbonDioxide'),
  process('phase', 't:LiquidCarbonDioxide>CarbonDioxide', { transition: {
    fromC: -55.1, fromCMode: 'manual', phaseC: 120, phaseCMode: 'manual', heatMode: 'normal',
  } }),
  material('gas-warm', 'CarbonDioxide', 120), material('phase-hot', 'Heat'), pump('phase-pump'),
  material('phase-cold', 'Heat'), heater('phase-heater'),
  process('warming', 'custom:TemperatureHeating#heat', { temperatureChange: { materialId: 'CarbonDioxide', heatMode: 'normal' } }),
  material('hot', 'Heat'), material('gas-hot', 'CarbonDioxide', 500), pump('pump'),
  material('cold', 'Heat'), heater('heater'),
], edges: [
  ['geyser-flow', 'geyser', 'liquid', 150], ['phase-in', 'liquid', 'phase', 1], ['phase-out', 'phase', 'gas-warm', 1],
  ['phase-heat', 'phase-hot', 'phase', 0.1481346], ['phase-pump-out', 'phase-pump', 'phase-hot', 585.06],
  ['phase-pump-in', 'phase-cold', 'phase-pump', 585.06], ['phase-heater-out', 'phase-heater', 'phase-cold', 975.36],
  ['warming-in', 'gas-warm', 'warming', 1], ['warming-heat', 'hot', 'warming', 0],
  ['warming-out', 'warming', 'gas-hot', 1], ['pump-out', 'pump', 'hot', 585.06],
  ['pump-in', 'cold', 'pump', 585.06], ['heater-out', 'heater', 'cold', 975.36],
].map(([id, source, target, rate]) => ({ id, source, target, type: 'rate', data: {
  rate, continuous: true, ...(id === 'warming-heat' ? { thermalPending: true } : {}),
} })) });
const load = (text = archive) => {
  st().resetCanvas(); st().setAutoSolve(false); st().importCanvas(text); st().calculateNow();
};
const scale = (id: string) => st().solveTrace.processes[id]?.actualScale;
const heatNet = (id: string) => st().balance.find(entry => entry.nodeId === id)?.net ?? 0;
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-6;
const heatBalanced = () => st().balance.every(entry => entry.materialId !== 'Heat' || near(entry.net, 0));
const heatDemand = 0.15 * 0.846 * (500 - 120), pumpRate = 585.06, heaterRate = 975.36;
const checkDemand = (demand: number, message: string) => {
  assert.equal(st().conflict, null, message);
  assert.equal(st().solveIncomplete, null, message);
  assert.ok(heatBalanced(), `${message}: ${JSON.stringify(st().balance)}`);
  assert.ok(near(scale('pump'), demand / pumpRate), `${message}: pump=${scale('pump')}`);
  assert.ok(near(scale('heater'), demand / heaterRate), `${message}: heater=${scale('heater')}`);
};
load();
checkDemand(heatDemand, 'Downstream heating demand starts the complete heat supply chain');
assert.ok(near(scale('phase-pump'), 22.22019 / pumpRate));
assert.ok(near(scale('phase-heater'), 22.22019 / heaterRate));
assert.ok(near(st().balance.find(entry => entry.nodeId === 'gas-hot')?.net, 150));
const saved = st().exportCanvas();
load(saved); st().calculateNow();
checkDemand(heatDemand, 'Save/reload and repeated calculation retain the heat balance');
st().setMaterialTemperature('gas-hot', { mode: 'fixed', valueC: 600 }); st().calculateNow();
checkDemand(0.15 * 0.846 * 480, 'Editing the final temperature updates both upstream devices');
st().setMaterialTemperature('gas-hot', { mode: 'fixed', valueC: 120 }); st().calculateNow();
checkDemand(0, 'A zero temperature difference keeps the supply chain idle');

// Propagation must work across several devices and independently of node/edge order.
const multiHop = JSON.parse(archive);
multiHop.nodes.push(material('relay-heat', 'Heat'), pump('relay-pump'));
multiHop.edges.find((edge: { id: string }) => edge.id === 'pump-out').target = 'relay-heat';
multiHop.edges.push(
  { id: 'relay-in', source: 'relay-heat', target: 'relay-pump', type: 'rate', data: { rate: pumpRate, continuous: true } },
  { id: 'relay-out', source: 'relay-pump', target: 'hot', type: 'rate', data: { rate: pumpRate, continuous: true } },
);
multiHop.nodes.reverse(); multiHop.edges.reverse(); load(JSON.stringify(multiHop));
checkDemand(heatDemand, 'Multiple relays in reversed serialization order');
assert.ok(near(scale('relay-pump'), heatDemand / pumpRate));

for (const id of ['pump', 'heater']) {
  load(); st().setProcessCount(id, 0.01);
  st().setMaterialSettlement('hot', 'all'); st().setMaterialSettlement('cold', 'all'); st().calculateNow();
  assert.ok(st().conflict, `${id}: fixed runtime must not be adjusted to conceal a shortage`);
}
load(); st().setProcessCount('pump', 1); st().setExternalPort('hot', { mode: 'pin', value: 0 }); st().calculateNow();
assert.ok(st().conflict, 'Fixed runtime with a closed heat constraint must still conflict');
const unpowered = JSON.parse(archive);
unpowered.nodes = unpowered.nodes.filter((node: { id: string }) => node.id !== 'heater');
unpowered.edges = unpowered.edges.filter((edge: { id: string }) => edge.id !== 'heater-out');
load(JSON.stringify(unpowered));
assert.ok(near(scale('pump'), 0), 'A transfer device cannot create heat without a source');
assert.ok(near(heatNet('hot'), -heatDemand));
console.log('Indirect heat demand: complete/multiple relays, reload, temperature edits, zero flow, fixed constraints and missing source passed.');
