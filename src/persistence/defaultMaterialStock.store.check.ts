const assert = {
  ok(value: unknown, message = 'Expected a truthy value') { if (!value) throw new Error(message); },
  equal(a: unknown, b: unknown, message = 'Values differ') { if (a !== b) throw new Error(message); },
  deepEqual(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('Objects differ'); },
};
import { useStore } from '../store';
import { CANVAS_FILE_FORMAT, CANVAS_FILE_VERSION } from './canvasDocument';
import { compileSystemGraph } from '../systems/systemGraph';
import { supportsMaterialSurplusPolicy, materialSettlement } from '../utils/materialSurplusPolicy';

const state = () => useStore.getState();
state().setAutoSolve(false);
state().importCanvas(JSON.stringify({ format: CANVAS_FILE_FORMAT, version: CANVAS_FILE_VERSION,
  nodes: [], edges: [], moduleLabels: {} }));
const water = state().addMaterialNode('Water', { x: 0, y: 0 });
const test = state().addTestMaterialNode({ x: 0, y: 200 });
state().addTestDriverNode({ x: 300, y: 200 });
state().addDestProcess(water, 'b:Electrolyzer#0');
const materials = () => state().nodes.filter((node) => node.data.kind === 'material');
const material = (id: string) => {
  const data = state().nodes.find((node) => node.id === id)?.data;
  if (data?.kind !== 'material') throw new Error(`Missing material ${id}`);
  return data;
};
assert.ok(materials().length > 4);
assert.ok(materials().every((node) => node.data.kind === 'material'
  && (!supportsMaterialSurplusPolicy(node.data) || materialSettlement(node.data) === 'normal')),
'ordinary materials, attached ports and test ports retain the ordinary rule');
assert.equal(materialSettlement(material(test)), 'normal');
state().setMaterialSurplusPolicy(water, 'all');
state().setExternalPort(water, { mode: 'pin', value: 100 });
assert.equal(material(water).settlement, 'all');
state().setMaterialSurplusPolicy(water, 'hold');
assert.deepEqual(material(water).externalPort, { mode: 'pin', value: 100 });
state().setMaterialSurplusPolicy(water, 'all');
state().setMaterialSurplusPolicy(water, null);
assert.equal(material(water).settlement, 'normal',
'cancelling a rule explicitly restores ordinary handling');
const heat = state().addMaterialNode('Heat', { x: 0, y: 400 });
state().setMaterialSurplusPolicy(heat, 'all');
assert.equal(material(heat).settlement, 'all', 'Heat uses the same authored settlement as other resources');

// Cutting a shared hub creates a separate default pool, not a copied hard use-all constraint.
const outgoing = state().edges.find((edge) => edge.source === water)!;
state().addDestProcess(water, 'b:CO2Scrubber#0');
assert.ok(outgoing && state().edges.filter((edge) => edge.source === water).length >= 2);
state().setMaterialSurplusPolicy(water, 'all');
const before = new Set(state().nodes.map((node) => node.id));
state().splitEdge(outgoing.id, 'source');
const cut = state().nodes.find((node) => !before.has(node.id) && node.data.kind === 'material');
assert.equal(cut?.data.kind === 'material' ? materialSettlement(cut.data) : undefined, 'normal');
assert.equal(material(water).settlement, 'all');

for (const [id, expected] of [
  ['MimikaTending', 'breakpoint'], ['SweetleTending', 'breakpoint'],
  ['GrubgrubTending', 'breakpoint'], ['FarmStationTools', 'breakpoint'],
  ['PowerStationTools', 'breakpoint'],
  ['HatchEgg', 'all'], ['MosquitoEgg', 'all'], ['FlushToiletUse', 'all'],
  ['AtmoSuitRepair', 'all'], ['Butterfly', 'normal'], ['Fertilizer', 'normal'],
  ['DirtyWater', 'normal'], ['MosquitoBite', 'normal'],
] as const) {
  const node = state().addMaterialNode(id, { x: 800, y: 200 });
  assert.equal(materialSettlement(material(node)), expected, id + ' has its catalog default');
  state().setMaterialSettlement(node, 'normal');
}
const saved = state().exportCanvas();
assert.equal(JSON.parse(saved).version, CANVAS_FILE_VERSION);
state().importCanvas(saved);
for (const node of compileSystemGraph(state().sourceGraph).nodes) if (node.data.kind === 'material') {
  assert.ok(!supportsMaterialSurplusPolicy(node.data) || ['normal', 'breakpoint', 'all'].includes(materialSettlement(node.data)));
}
assert.ok(state().nodes.filter(node => node.position.x === 800 && node.data.kind === 'material')
  .every(node => node.data.kind === 'material' && materialSettlement(node.data) === 'normal'), 'cancelled defaults survive reload');
const authored = state().addMaterialNode('Water', { x: 1000, y: 0 });
const ordinary = state().addMaterialNode('Water', { x: 1200, y: 0 });
state().setMaterialSettlement(authored, 'breakpoint');
state().mergeMaterialNodes(authored, ordinary);
assert.ok(!state().nodes.some(node => node.id === ordinary));
assert.equal(materialSettlement(material(authored)), 'breakpoint', 'Merging an untouched ordinary node preserves the configured breakpoint');
const cancelled = state().addMaterialNode('Water', { x: 1200, y: 0 });
state().setMaterialSettlement(cancelled, 'normal');
state().mergeMaterialNodes(authored, cancelled);
assert.ok(state().nodes.some(node => node.id === cancelled), 'Explicitly cancelled handling is not overwritten by a merge');
console.log('ordinary creation, independent quantities, splitting and settlement round-trip passed');
