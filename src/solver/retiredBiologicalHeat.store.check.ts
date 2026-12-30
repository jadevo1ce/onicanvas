import { strict as assert } from 'node:assert';
import { useStore, solveGraph } from '../store';
import { compileSystemGraph } from '../systems/systemGraph';
import { projectProcessNodeProviderPorts } from '../calculation/integration/providerProjection';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import { processById } from '../data/processes';
import { isRetiredBiologicalHeatEdge } from '../data/retiredBiologicalHeat';
import { storeToLinear } from '../calculation/integration/store-bridge';
import type { AppNode } from '../store';

const state = useStore.getState;
const graph = () => compileSystemGraph(state().sourceGraph);
const plan = (id: string) => graph().nodes.find((node) => node.id === id)!;
const hatch = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Hatch')!;
const wheezewort = [...processById.values()].find((process) => process.kind === 'plant' && process.entityId === 'ColdBreather')!;
const template = {
  enabled: true, mode: 'rough', fromC: 25, toC: 9, environmentId: 'Oxygen',
  environmentC: 9, replacementCycles: 100, cellMassKg: 1,
} as const;
const estimate = { enabled: true, mediumId: 'Oxygen', environmentC: 20, adult: false, juvenile: true, products: ['Carbon'] };
const rate = { rate: 0.035, label: '0.035 kDTU/s' };
const edges = [
  { id: 'retired-edge', source: 'animal', target: 'heat', type: 'rate', data: rate },
  { id: 'native-cooling-edge', source: 'heat', target: 'cooling', type: 'rate', data: { rate: 610 } },
];
const node = (id: string, processId: string, data: Record<string, unknown>, x: number) => ({
  id, type: 'process', position: { x, y: 0 }, data: { kind: 'process', processId, pinned: true, count: 3, ...data },
});
const archived = (id: string) => graph().edges.find((edge) => edge.id === id);

state().setAutoSolve(false);
for (const mode of ['rough', 'precise'] as const) {
  const temperature = { ...template, mode };
  state().importCanvas(JSON.stringify({
    format: 'oni-canvas', version: 18, moduleLabels: {},
    nodes: [
      node('animal', hatch.id, { critter: { ...DEFAULT_CRITTER_CONFIG, temperature }, biologicalHeatEstimate: estimate }, 0),
      node('cooling', wheezewort.id, { plant: { ...DEFAULT_PLANT_CONFIG, temperature } }, 400),
      { id: 'heat', type: 'material', position: { x: 200, y: 0 }, data: { kind: 'material', materialId: 'Heat' } },
    ], edges,
  }));
  const check = () => {
    const flat = graph();
    const subject = plan('animal').data;
    assert.equal(subject.kind, 'process');
    assert.deepEqual(subject.critter?.temperature, temperature);
    assert.deepEqual(subject.biologicalHeatEstimate, estimate);
    assert.equal(subject.count, 3);
    assert.equal(subject.pinned, true);
    assert.ok(!projectProcessNodeProviderPorts(subject).some(({ port }) => port.materialId === 'Heat'));
    const thermal = plan('cooling').data;
    assert.equal(thermal.kind, 'process');
    assert.ok(projectProcessNodeProviderPorts(thermal).some(({ port }) => port.materialId === 'Heat' && port.direction === 'input'));
    const retired = archived('retired-edge')!;
    assert.ok(isRetiredBiologicalHeatEdge(retired));
    assert.equal(retired.source, 'animal');
    assert.equal(retired.target, 'heat');
    assert.deepEqual(retired.data, { ...rate, retiredBiologicalHeat: true });
    assert.ok(!isRetiredBiologicalHeatEdge(archived('native-cooling-edge')!));
    const linear = storeToLinear(flat.nodes as AppNode[], flat.edges);
    assert.equal(linear.topologyIssues.length, 0);
    const solved = solveGraph(state().nodes, state().edges);
    assert.equal(solved.solveTrace.edges['retired-edge'], undefined);
    assert.ok(solved.solveTrace.edges['native-cooling-edge']);
    // With no active producer left, the ordinary open-end policy sources the
    // demand externally. It must never attribute the input to the archived edge.
    const heat = solved.balance.find((entry) => entry.nodeId === 'heat');
    assert.ok(heat && heat.net < 0 && !heat.hasProducer, JSON.stringify(heat));
    assert.equal(Math.abs(heat.net), heat.flow);
  };
  check();
  useStore.setState({ nodes: state().nodes.map((entry) => ({ ...entry, selected: entry.id === 'animal' || entry.id === 'heat' })) });
  assert.ok(state().foldSelection('Old heat inside a system'));
  check();
  state().setCritterConfig('animal', { ...DEFAULT_CRITTER_CONFIG, tame: false });
  check();
  state().setPlantConfig('cooling', { ...DEFAULT_PLANT_CONFIG, wild: true });
  assert.deepEqual((plan('cooling').data as import('../types').ProcessNodeData).plant?.temperature, temperature);
  state().importCanvas(state().exportCanvas());
  check();
}

const thermalPlugin = { mode: 'temperature', fromC: 27, toC: 12, durationCycles: 150,
  body: { massKg: 300 }, environment: { materialId: 'Oxygen', temperatureC: 12, cellMassKg: 1 } };
const oldLink = { id: 'old-association', type: 'association', source: 'animal', target: 'old-plugin', data: { association: { role: 'subject' } } };
state().importCanvas(JSON.stringify({
  format: 'oni-canvas', version: 18, moduleLabels: {},
  nodes: [
    node('animal', hatch.id, { critter: DEFAULT_CRITTER_CONFIG }, 0),
    { id: 'old-plugin', type: 'plugin', position: { x: 200, y: 0 }, data: { kind: 'plugin', pluginType: 'thermal', config: thermalPlugin } },
  ], edges: [oldLink],
}));
for (let iteration = 0; iteration < 2; iteration++) {
  const data = plan('animal').data;
  assert.equal(data.kind, 'process');
  assert.equal(data.critter?.temperature?.fromC, 27);
  assert.deepEqual(data.retiredThermalPlugins?.[0]?.node.data.config, thermalPlugin);
  assert.deepEqual(data.retiredThermalPlugins?.[0]?.links, [oldLink]);
  assert.ok(!projectProcessNodeProviderPorts(data).some(({ port }) => port.materialId === 'Heat'));
  assert.ok(!graph().nodes.some((node) => node.data.kind === 'material' && node.data.materialId === 'Heat'));
  state().importCanvas(state().exportCanvas());
}
console.log('Rough and precise heat edges are archival in the editor, solver, folded graphs and export. Plugin data and native cooling remain readable.');
