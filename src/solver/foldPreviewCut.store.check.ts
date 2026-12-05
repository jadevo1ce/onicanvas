import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { useStore, type AppNode } from '../store';
import { compileSystemGraph } from '../systems/systemGraph';
import { decodeCanvasDocument } from '../persistence/canvasDocument';

const s = () => useStore.getState();
s().setAutoSolve(false);
const flat = () => compileSystemGraph(s().sourceGraph);
const sugars = () => flat().nodes.filter(n => n.data.kind === 'material' && n.data.materialId === 'Sucrose');
const fixture = readFileSync(new URL('../../docs/research/calculator-optimization/fold-sucrose-original.canvas.json', import.meta.url), 'utf8');
s().importCanvas(fixture);
s().mergeMaterialNodes('mat_42', 'mat_109', ['grp_82']);
assert.equal(sugars().length, 1);
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const before = s().exportCanvas();
const oldEdges = flat().edges.length;
const oldProcesses = flat().nodes.filter(n => n.data.kind === 'process');
s().setTool('cut');
s().activateEdge({ edgeId: 'e_110', groupPath: ['grp_82'] });
const newSugar = flat().edges.find(e => e.id === 'e_110')!.source;
assert.notEqual(newSugar, 'mat_42');
assert.equal(sugars().length, 2);
assert.equal(flat().edges.find(e => e.id === 'e_43')!.target, 'mat_42');
assert.equal(flat().edges.length, oldEdges, 'Cutting changes ownership, not recipe edge counts');
assert.deepEqual(flat().nodes.filter(n => n.data.kind === 'process'), oldProcesses);
assert.equal(s().historyPast.length, 1);
const after = s().exportCanvas();
decodeCanvasDocument(after);
s().undo(); assert.equal(s().exportCanvas(), before);
s().redo(); assert.equal(s().exportCanvas(), after);
s().importCanvas(after); assert.equal(flat().edges.find(e => e.id === 'e_110')!.source, newSugar);
s().activateEdge({ edgeId: 'e_110', groupPath: ['grp_124'] });
assert.equal(s().exportCanvas(), after, 'An edge in another path must not be cut');

// A shared input belongs outside both nested systems. Cut exactly the inner
// consumer, keeping its sibling and the original authored quantity intact.
function nested() {
  s().resetCanvas();
  const water = s().addMaterialNode('Water', { x: 0, y: 0 });
  s().setExternalPort(water, { mode: 'pin', value: -1000 });
  s().addDestProcess(water, 'b:Electrolyzer#0');
  s().addDestProcess(water, 'b:CO2Scrubber#0');
  const electrolyzer = s().nodes.find(n => n.data.kind === 'process' && n.data.processId === 'b:Electrolyzer#0')!.id;
  const oxygen = s().nodes.find(n => n.data.kind === 'material' && n.data.materialId === 'Oxygen')!.id;
  const edge = s().edges.find(e => e.source === water && e.target === electrolyzer)!.id;
  useStore.setState({ nodes: s().nodes.map(n => ({ ...n, selected: n.id === electrolyzer || n.id === oxygen })) });
  const inner = s().foldSelection('inner')!;
  const wire = JSON.parse(s().exportCanvas());
  s().importCanvas(JSON.stringify({ ...wire, nodes: [{ id: 'outer', type: 'foldnode', position: { x: 0, y: 0 },
    data: { kind: 'system', name: 'outer', implementation: { nodes: wire.nodes, edges: wire.edges, ports: [] } },
  }], edges: [] }));
  return { water, inner, edge };
}
for (const foldEdge of [false, true]) {
  const { water, inner, edge } = nested();
  const outer = s().nodes.find(n => n.id === 'outer')!;
  assert.ok(outer.data.kind === 'group');
  const folded = outer.data.subgraph.edges.find(e => e.source === water && e.target === inner && e.data?.fold)!;
  assert.ok(folded);
  const edgeCount = flat().edges.length;
  s().setTool('cut');
  s().activateEdge({ edgeId: foldEdge ? folded.id : edge, groupPath: foldEdge ? ['outer'] : ['outer', inner] });
  const source = flat().edges.find(e => e.id === edge)!.source;
  assert.notEqual(source, water);
  assert.equal(flat().edges.length, edgeCount);
  const owner = flat().nodes.find(n => n.id === water)!;
  assert.ok(owner.data.kind === 'material');
  assert.deepEqual(owner.data.externalPort, { mode: 'pin', value: -1000 });
  assert.ok(flat().edges.some(e => e.source === water), 'The outside sibling keeps the old water');
  const newOwner = flat().nodes.find(n => n.id === source)!;
  assert.ok(newOwner.data.kind === 'material'); assert.equal(newOwner.data.externalPort, undefined);
  const saved = s().exportCanvas(); decodeCanvasDocument(saved); s().importCanvas(saved);
  const view = s().nodes.find(n => n.id === 'outer')!.data;
  assert.ok(view.kind === 'group');
  const innerView = (view.subgraph.nodes as AppNode[]).find(n => n.id === inner)!.data;
  assert.ok(innerView.kind === 'group');
  assert.ok(innerView.subgraph.boundaryNodeIds.includes(source));
  assert.ok(!innerView.subgraph.boundaryNodeIds.includes(water), 'The detached old binding does not remain as a ghost port');
}

// Grouped conversions consume one input for all products. Cutting their input
// moves the whole recipe, while an explicit output cut changes just that end.
const m = (id: string, materialId: string) => ({ id, type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId } });
const grouped = JSON.stringify({ format: 'oni-canvas', version: 17, moduleLabels: {}, nodes: [{
  id: 'grouped', type: 'foldnode', position: { x: 0, y: 0 }, data: { kind: 'system', name: 'grouped', implementation: {
    nodes: [m('in', 'Water'), m('out-a', 'Dirt'), m('out-b', 'CarbonDioxide'), m('other', 'Oxygen'), m('sand', 'Sand')], ports: [],
    edges: [['one', 'in', 'out-a', 'recipe'], ['two', 'in', 'out-b', 'recipe'], ['three', 'in', 'other', 'other'],
      ['four', 'sand', 'out-a', 'extra']].map(([id, source, target, group]) => ({ id, source, target, type: 'rate', data: { driver: { ratio: 1, group } } })),
  } },
}], edges: [] });
s().importCanvas(grouped); s().activateEdge({ edgeId: 'one', groupPath: ['grouped'] }, 'source');
let graph = flat();
assert.notEqual(graph.edges.find(e => e.id === 'one')!.source, 'in');
assert.equal(graph.edges.find(e => e.id === 'one')!.source, graph.edges.find(e => e.id === 'two')!.source);
assert.equal(graph.edges.find(e => e.id === 'three')!.source, 'in');
s().importCanvas(grouped); s().activateEdge({ edgeId: 'one', groupPath: ['grouped'] }, 'target');
graph = flat();
assert.notEqual(graph.edges.find(e => e.id === 'one')!.target, 'out-a');
assert.equal(graph.edges.find(e => e.id === 'four')!.target, 'out-a');
assert.equal(graph.edges.find(e => e.id === 'two')!.source, 'in');
console.log('Scoped scissors: sucrose, undo/redo, reload, nested/shared boundaries, nested system edges and grouped conversion ends passed.');
