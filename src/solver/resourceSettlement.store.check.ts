import { strict as assert } from 'node:assert';
import { useStore, solveGraph } from '../store';
import { library } from '../data/library';
import { supportsMaterialSurplusPolicy } from '../utils/materialSurplusPolicy';
import { specificHeatCapacityOf } from '../data/heatModel';

const s = () => useStore.getState();
s().setAutoSolve(false);
const calculate = () => solveGraph(s().nodes, s().edges);
const mat = (id: string) => s().nodes.find(n => n.id === id)?.data;
const edge = (id: string, materialId: string, direction: 'input' | 'output') => {
  const found = s().edges.find(e => direction === 'output'
    ? e.source === id && mat(e.target)?.kind === 'material' && (mat(e.target) as { materialId: string }).materialId === materialId
    : e.target === id && mat(e.source)?.kind === 'material' && (mat(e.source) as { materialId: string }).materialId === materialId);
  assert.ok(found, `${id} lacks ${direction} ${materialId}`);
  return direction === 'output' ? found.target : found.source;
};
const near = (actual: number | undefined, expected: number) => assert.ok(
  actual != null && Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const net = (result: ReturnType<typeof calculate>, id: string) => result.balance.find(b => b.nodeId === id)?.net;
const expectAllConflict = (result: ReturnType<typeof calculate>, id: string) => {
  assert.ok(result.conflict?.nodeIds.includes(id));
  assert.ok(result.solveTrace.materialSurplusIssues?.some(i => i.material === id && i.reason === 'must-use-conflict'));
};
for (const material of Object.values(library.materials)) {
  assert.ok(supportsMaterialSurplusPolicy({ kind: 'material', materialId: material.id }), `${material.id} should expose the same controls`);
}
assert.equal(supportsMaterialSurplusPolicy({ kind: 'material', materialId: 'pool:internal-ledger' }), false);

s().resetCanvas();
const heater = s().addProcessNode('b:LiquidHeater#heat', { x: 0, y: 0 });
s().addRecipeToProcess(heater, 'b:LiquidHeater#heat'); s().setProcessCount(heater, 1);
const heat = edge(heater, 'Heat', 'output');
near(net(calculate(), heat), 975.36);
s().setMaterialSettlement(heat, 'all');
assert.equal(calculate().conflict, null); near(net(calculate(), heat), 975.36);
s().setMaterialSettlement(heat, 'breakpoint');
let result = calculate(); assert.equal(result.conflict, null); near(net(result, heat), 975.36);
s().setMaterialSettlement(heat, 'all'); s().addDestProcess(heat, 'b:MassiveHeatSink#0');
const sink = s().edges.find(e => e.source === heat)!.target;
result = calculate(); assert.equal(result.conflict, null);
near(result.solveTrace.processes[sink]?.actualScale, 975.36 / 80); near(net(result, heat), 0);
s().setProcessCount(sink, 1); expectAllConflict(calculate(), heat);
// An explicit delivery is still allowed: "all" forbids additional surplus.
s().setExternalPort(heat, { mode: 'pin', value: 975.36 - 80 }, true);
result = calculate(); assert.equal(result.conflict, null); near(net(result, heat), 0);
const saved = s().exportCanvas(); s().importCanvas(saved);
const restored = mat(heat);
assert.equal(restored?.kind === 'material' && restored.settlement, 'all');
assert.equal(calculate().conflict, null);

function temperatureGraph(direction: 'Heating' | 'Cooling', unknown = false) {
  s().resetCanvas();
  const input = s().addMaterialNode('Water', { x: 0, y: 0 });
  const process = s().addBareDriver(input, `custom:Temperature${direction}#heat`, 'dest');
  assert.ok(process);
  s().setTemperatureChangeConfig(process, { materialId: 'Water' });
  const output = edge(process, 'Water', 'output');
  const heat = edge(process, 'Heat', direction === 'Cooling' ? 'output' : 'input');
  const fromC = direction === 'Cooling' ? 80 : 20;
  s().setMaterialTemperature(input, { mode: 'fixed', valueC: fromC });
  s().setMaterialTemperature(output, unknown ? { mode: 'solve', editedAt: 1 }
    : { mode: 'fixed', valueC: direction === 'Cooling' ? 20 : 80 });
  s().setExternalPort(input, { mode: 'pin', value: -1000 });
  s().setExternalPort(output, { mode: 'pin', value: 1000 });
  return { input, output, heat, process };
}
let graph = temperatureGraph('Cooling');
near(net(calculate(), graph.heat), 60 * specificHeatCapacityOf('Water'));
s().setMaterialSettlement(graph.heat, 'all');
assert.equal(calculate().conflict, null); near(net(calculate(), graph.heat), 60 * specificHeatCapacityOf('Water'));
s().setMaterialSettlement(graph.heat, 'breakpoint'); result = calculate();
assert.equal(result.conflict, null); near(net(result, graph.heat), 60 * specificHeatCapacityOf('Water'));
s().setMaterialSettlement(graph.heat, 'all'); s().addDestProcess(graph.heat, 'b:MassiveHeatSink#0');
const thermalSink = s().edges.find(e => e.source === graph.heat)!.target;
result = calculate(); assert.equal(result.conflict, null); near(net(result, graph.heat), 0);
near(result.solveTrace.processes[thermalSink]?.actualScale, 60 * specificHeatCapacityOf('Water') / 80);

// No heat destination: a dormant setting must not invent a zero-heat condition
// or solve an otherwise unknown outlet temperature.
graph = temperatureGraph('Cooling', true);
const ordinary = calculate();
s().setMaterialSettlement(graph.heat, 'all'); result = calculate();
assert.deepEqual(result.nodes.find(n => n.id === graph.output)?.data,
  ordinary.nodes.find(n => n.id === graph.output)?.data);
assert.deepEqual(result.balance, ordinary.balance);

// An input-only node still permits its ordinary external source.
graph = temperatureGraph('Heating'); s().setMaterialSettlement(graph.heat, 'all');
result = calculate(); assert.equal(result.conflict, null);
near(result.balance.find(b => b.nodeId === graph.heat)?.externalInput, 60 * specificHeatCapacityOf('Water'));

// Do not close an incomplete linear row before an unknown coolant can absorb a
// fixed heater's output. Temperature and the complete ledger must agree.
graph = temperatureGraph('Heating', true);
s().addSourceProcess(graph.heat, 'b:LiquidHeater#heat');
const supply = s().edges.find(e => e.target === graph.heat && mat(e.source)?.kind === 'process')!.source;
s().setProcessCount(supply, .1); s().setMaterialSettlement(graph.heat, 'all');
result = calculate(); assert.equal(result.conflict, null); near(net(result, graph.heat), 0);
const warmed = result.nodes.find(n => n.id === graph.output)?.data;
assert.ok(warmed?.kind === 'material'); near(warmed.temperature?.valueC, 20 + 97.536 / specificHeatCapacityOf('Water'));
near(result.solveTrace.processes[supply]?.actualScale, .1);
console.log('Uniform resource settlement: heat sources, sinks, conflicts, pins, temperature solving and persistence passed.');
