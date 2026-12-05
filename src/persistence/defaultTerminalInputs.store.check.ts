import { strict as assert } from 'node:assert';
import { useStore, solveGraph } from '../store';
import { materialSettlement } from '../utils/materialSurplusPolicy';
import { compileSystemGraph } from '../systems/systemGraph';
import { DEFAULT_BIONIC_CONFIG } from '../data/processes';

const s = () => useStore.getState();
s().setAutoSolve(false);
const flat = () => compileSystemGraph(s().sourceGraph).nodes;
const material = (id: string) => {
  const node = flat().find(n => n.id === id);
  assert.ok(node?.data.kind === 'material', `Missing material ${id}`);
  return node.data;
};
const port = (process: string, materialId: string) => {
  const graph = compileSystemGraph(s().sourceGraph);
  const edge = graph.edges.find(e => e.target === process && graph.nodes.some(n => n.id === e.source
    && n.data.kind === 'material' && n.data.materialId === materialId));
  assert.ok(edge, `Missing ${materialId} input`);
  return edge.source;
};
const settlement = (id: string) => materialSettlement(material(id));
const add = (recipe: string) => {
  const process = s().addProcessNode(recipe, { x: 600, y: 200 });
  s().addRecipeToProcess(process, recipe);
  return process;
};

s().resetCanvas();
const chip = s().addMaterialNode('PowerStationTools', { x: 0, y: 0 });
assert.equal(settlement(chip), 'breakpoint');
s().setMaterialSettlement(chip, 'normal');
s().importCanvas(s().exportCanvas());
assert.equal(settlement(chip), 'normal', 'Cancelling the chip default survives reload');

s().resetCanvas();
const tuned = add('b:HydrogenGenerator#0');
s().setGeneratorTuneConfig(tuned, { enabled: true, tunerMachinery: 0 });
const transportedChip = port(tuned, 'PowerStationTools');
assert.ok(material(transportedChip).externalPort?.mode === 'balance');
s().setMaterialTransport(transportedChip, { channel: 'chips', role: 'withdraw' });
assert.equal(settlement(transportedChip), 'breakpoint');
assert.equal(material(transportedChip).externalPort, undefined, 'Transport must not gain unlimited local supply from a default');
s().setExternalPort(transportedChip, { mode: 'pin', value: -10 }, true);
assert.deepEqual(material(transportedChip).externalPort, { mode: 'pin', value: -10 }, 'Authored local supply remains independent of transport');

s().resetCanvas();
let soda = add('b:SodaFountain#0');
let water = port(soda, 'Water');
const carbon = port(soda, 'CarbonDioxide');
assert.equal(settlement(water), 'breakpoint');
assert.equal(settlement(carbon), 'breakpoint');
assert.equal(settlement(port(soda, 'SodaFountainUse')), 'all', 'Service requests remain mandatory');
const inlet = material(water).externalPort;
assert.ok(inlet?.mode === 'balance');
assert.equal(inlet.dir, 'in', 'An open input retains its original outside source');
s().addSourceProcess(water, 'b:WaterPurifier#0:Sand');
assert.equal(settlement(water), 'breakpoint');
assert.equal(material(water).externalPort, undefined, 'Connecting a producer adds no outside supply permission');
s().addDestProcess(water, 'b:Electrolyzer#0');
assert.equal(settlement(water), 'normal', 'Building a shared productive branch also works in the reverse order');
s().setMaterialSettlement(water, 'normal');
s().setMaterialSettlement(carbon, 'all');
s().setDuplicantFacilityConfig(soda, { lit: true });
s().importCanvas(s().exportCanvas());
assert.equal(settlement(water), 'normal', 'Editing the equipment must not reinstate a cancelled default');
assert.equal(settlement(carbon), 'all', 'Authored all-processing takes precedence');

// A common water node must remain connected to its productive branch, including
// when the soda machine is later moved inside a folded system.
s().resetCanvas();
water = s().addMaterialNode('Water', { x: 0, y: 0 });
s().addDestProcess(water, 'b:Electrolyzer#0');
s().addDestProcess(water, 'b:SodaFountain#0');
soda = s().nodes.find(n => n.data.kind === 'process' && n.data.processId === 'b:SodaFountain#0')!.id;
assert.equal(settlement(water), 'normal', 'Adding a terminal branch must not cut the common supply');
const inner = new Set([soda, port(soda, 'CarbonDioxide'), port(soda, 'SodaFountainUse')]);
useStore.setState({ nodes: s().nodes.map(n => ({ ...n, selected: inner.has(n.id) })) });
assert.ok(s().foldSelection('末端器械'));
const saved = s().exportCanvas();
s().importCanvas(saved);
assert.equal(settlement(water), 'normal', 'Shared inputs are checked across folded boundaries');
assert.equal(settlement(port(soda, 'CarbonDioxide')), 'breakpoint');

s().resetCanvas();
const generator = add('b:HydrogenGenerator#0');
assert.equal(settlement(port(generator, 'Hydrogen')), 'normal', 'Electricity is an output');
const sink = add('b:MassiveHeatSink#0');
assert.equal(settlement(port(sink, 'Heat')), 'breakpoint', 'The rule also covers non-service terminal equipment');

// Two quantities express separate needs: ten people still get ten drinks,
// while their excess CO2 need not increase drinks or population.
s().resetCanvas();
const people = s().addProcessNode('d:standard', { x: 0, y: 0 });
s().setProcessCount(people, 10);
s().setDuplicantConfig(people, { services: { drinkMode: 'soda' } });
const use = s().nodes.find(n => n.data.kind === 'material' && n.data.materialId === 'SodaFountainUse')!.id;
s().addDestProcess(use, 'b:SodaFountain#0');
soda = s().nodes.find(n => n.data.kind === 'process' && n.data.processId === 'b:SodaFountain#0')!.id;
assert.equal(settlement(port(soda, 'CarbonDioxide')), 'breakpoint');
const result = solveGraph(s().nodes, s().edges);
assert.equal(result.conflict, null);
assert.equal(result.solveIncomplete, null);
assert.ok(Math.abs(result.solveTrace.processes[people].actualScale! - 10) < 1e-6);
assert.ok(Math.abs(result.solveTrace.processes[soda].actualScale! - 10) < 1e-6);

// Default highlighting must not turn an automatically created port into an
// authored orphan. This distinction also survives saving and reopening.
s().resetCanvas();
const bionic = s().addProcessNode('d:bionic', { x: 0, y: 0 });
s().setBionicConfig(bionic, { ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 150 });
const generatedChip = flat().find(n => n.data.kind === 'material' && n.data.materialId === 'PowerStationTools')!.id;
s().importCanvas(s().exportCanvas());
s().setBionicConfig(bionic, { ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 0 });
assert.ok(!flat().some(n => n.id === generatedChip), 'Disabling production removes an unused default port after reload');
s().setBionicConfig(bionic, { ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 150 });
const authoredChip = flat().find(n => n.data.kind === 'material' && n.data.materialId === 'PowerStationTools')!.id;
s().setMaterialSettlement(authoredChip, 'breakpoint');
s().setBionicConfig(bionic, { ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 0 });
assert.ok(flat().some(n => n.id === authoredChip), 'An explicitly retained breakpoint remains visible');
console.log('Microchip and terminal-equipment defaults: shared supplies, nested systems, explicit overrides, persistence and ten drinks for ten people passed.');
