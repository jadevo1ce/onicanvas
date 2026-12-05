import { compileSystemGraph, type SystemSourceGraph, type SystemInstanceData } from './systemGraph';
import { decodeCanvasDocument, CANVAS_FILE_VERSION } from '../persistence/canvasDocument';
import { selectedNodesDeep, useStore, type AppNode } from '../store';
import type { MaterialNodeData } from '../types';
import { foldSystemContentRevision, withBuiltinSystemOrigin } from '../data/userSystemTemplates';

const assert = {
  ok: (value: unknown, message = 'expected a truthy value') => { if (!value) throw new Error(message); },
  equal: (actual: unknown, expected: unknown, message = 'values differ') => {
    if (!Object.is(actual, expected)) throw new Error(`${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`);
  },
  notEqual: (actual: unknown, expected: unknown) => { if (Object.is(actual, expected)) throw new Error('values must differ'); },
  deepEqual: (actual: unknown, expected: unknown, message = 'structures differ') => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message);
  },
  throws: (action: () => unknown, pattern: RegExp) => {
    try { action(); } catch (error) {
      if (error instanceof Error && pattern.test(error.message)) return;
      throw error;
    }
    throw new Error('expected validation to reject the document');
  },
};

const state = () => useStore.getState();
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const allNodes = (graph: SystemSourceGraph): SystemSourceGraph['nodes'] => graph.nodes.flatMap((node) => (
  node.data.kind === 'system' ? [node, ...allNodes(node.data.implementation)] : [node]
));
const system = (id: string) => state().sourceGraph.nodes.find((node) => node.id === id)?.data as SystemInstanceData;
const selected = () => state().nodes.filter((node) => node.selected).map((node) => node.id);
const template = 'steam-turbine-aquatuner-power';

state().resetCanvas();
const heat = state().addMaterialNode('Heat', { x: 20, y: 30 });
useStore.setState({ nodes: state().nodes.map((node) => ({ ...node, selected: node.id === heat })) });
let commits = 0;
const unsubscribe = useStore.subscribe(() => { commits += 1; });
const first = state().addBuiltinSystemForMaterial(template, heat, 'dest')!;
unsubscribe();
assert.ok(first);
assert.equal(commits, 1, 'placing and connecting publishes one completed transaction');
assert.deepEqual(selected(), [first], 'placement replaces the previous selection');
assert.equal(system(first).kind, 'system');
assert.equal(system(first).implementation.nodes.some((node) => node.id === heat), false);
assert.equal(allNodes(state().sourceGraph).filter((node) => node.id === heat).length, 1);
assert.equal(system(first).implementation.ports[0].materialNodeId, heat);
assert.equal(system(first).implementation.ports[0].direction, 'input');
assert.equal((state().sourceGraph.nodes.find((node) => node.id === heat)!.data as MaterialNodeData).externalPort, undefined);
assert.equal(JSON.stringify(state().sourceGraph).includes('subgraph'), false);
assert.equal(JSON.stringify(state().sourceGraph).includes('"selected"'), false);

const firstPortId = system(first).implementation.ports[0].id;
state().setExternalPort(heat, { mode: 'pin', value: -100 });
const second = state().addBuiltinSystemForMaterial(template, heat, 'dest')!;
assert.ok(second);
assert.equal(allNodes(state().sourceGraph).filter((node) => node.id === heat).length, 1);
assert.notEqual(system(second).implementation.ports[0].id, firstPortId);
assert.equal(system(first).implementation.ports[0].id, firstPortId, 'binding identity survives another connection');
assert.equal(system(second).implementation.ports[0].materialNodeId, heat);

// A projected boundary is not another writable material owner.
useStore.setState({ nodes: state().nodes.map((node) => {
  if (node.id !== first || node.data.kind !== 'group') return node;
  return { ...node, data: { ...node.data, subgraph: { ...node.data.subgraph, nodes: node.data.subgraph.nodes.map((child) => (
    child.id === heat ? { ...child, data: { ...child.data, externalPort: { mode: 'pin', value: -999 } } } : child
  )) } } } as AppNode;
}) });
assert.deepEqual((state().sourceGraph.nodes.find((node) => node.id === heat)!.data as MaterialNodeData).externalPort,
  { mode: 'pin', value: -100 });

// Selecting an internal rendering never selects its external material during solve.
state().deselectAll();
useStore.setState({ nodes: state().nodes.map((node) => {
  if (node.id !== first || node.data.kind !== 'group') return node;
  return { ...node, data: { ...node.data, subgraph: { ...node.data.subgraph, nodes: node.data.subgraph.nodes.map((child) => (
    { ...child, selected: child.id === heat }
  )) } } };
}) });
const beforeSelectionSolve = JSON.stringify(state().sourceGraph);
state().calculateNow();
assert.deepEqual(selected(), []);
const selectedGroup = state().nodes.find((node) => node.id === first)!;
assert.ok(selectedGroup.data.kind === 'group' && selectedGroup.data.subgraph.nodes.find((node) => node.id === heat)?.selected);
assert.equal(system(first).implementation.ports[0].id, firstPortId);
state().deselectAll();
assert.equal(JSON.stringify(state().sourceGraph), beforeSelectionSolve, 'selection does not enter source state');

const compiled = compileSystemGraph(state().sourceGraph);
assert.equal(new Set(compiled.nodes.map((node) => node.id)).size, compiled.nodes.length);
assert.equal(compiled.nodes.some((node) => node.data.kind === 'group'), false);
assert.equal(compiled.edges.some((edge) => edge.data?.fold), false);
const serialized = state().exportCanvas();
const wire = JSON.parse(serialized);
assert.equal(wire.version, CANVAS_FILE_VERSION);
assert.equal(wire.nodes.find((node: { id: string }) => node.id === first).data.kind, 'system');
assert.equal(serialized.includes('"subgraph"'), false);
state().importCanvas(serialized);
assert.equal(system(first).implementation.ports[0].id, firstPortId);
assert.equal(allNodes(state().sourceGraph).filter((node) => node.id === heat).length, 1);

const legacy = { format: 'oni-canvas', version: 7, nodes: clone(state().nodes), edges: clone(state().edges), moduleLabels: {} };
state().importCanvas(JSON.stringify(legacy));
assert.equal(JSON.parse(state().exportCanvas()).version, CANVAS_FILE_VERSION);
assert.equal(allNodes(state().sourceGraph).filter((node) => node.id === heat).length, 1);
assert.deepEqual((state().sourceGraph.nodes.find((node) => node.id === heat)!.data as MaterialNodeData).externalPort,
  { mode: 'pin', value: -100 }, 'migration preserves user-authored external conditions');

const invalid = JSON.parse(state().exportCanvas());
invalid.nodes.find((node: { id: string }) => node.id === first).data.implementation.ports[0].materialNodeId = 'missing';
assert.throws(() => decodeCanvasDocument(JSON.stringify(invalid)), /端口/);
const duplicate = JSON.parse(state().exportCanvas());
duplicate.nodes.find((node: { id: string }) => node.id === first).data.implementation.nodes.push(clone(duplicate.nodes.find((node: { id: string }) => node.id === heat)));
assert.throws(() => decodeCanvasDocument(JSON.stringify(duplicate)), /重复/);

const beforeUnfold = compileSystemGraph(state().sourceGraph);
state().unfoldGroup(first);
const afterUnfold = compileSystemGraph(state().sourceGraph);
assert.deepEqual(afterUnfold.nodes.map((node) => node.id).sort(), beforeUnfold.nodes.map((node) => node.id).sort());
assert.deepEqual(afterUnfold.edges.map((edge) => [edge.id, edge.source, edge.target]).sort(),
  beforeUnfold.edges.map((edge) => [edge.id, edge.source, edge.target]).sort());
assert.deepEqual((state().sourceGraph.nodes.find((node) => node.id === heat)!.data as MaterialNodeData).externalPort,
  { mode: 'pin', value: -100 });
assert.equal(system(second).implementation.ports[0].materialNodeId, heat);

// A browser's first asynchronous solve must not mark a pristine template modified.
state().resetCanvas();
state().setAutoSolve(false);
const manualHeat = state().addMaterialNode('Heat', { x: 40, y: 80 });
const manualSystem = state().addBuiltinSystemForMaterial('steam-turbine-self-cooling', manualHeat, 'dest')!;
const pristine = () => {
  const node = state().nodes.find((item) => item.id === manualSystem)!;
  return node.data.kind === 'group'
    && foldSystemContentRevision(node.data) === node.data.systemOrigin?.baselineRevision;
};
assert.ok(pristine());
state().calculateNow();
assert.ok(pristine(), 'first solve only adds derived configuration');
const oldNodes = clone(state().nodes).map((node) => {
  if (node.id !== manualSystem || node.data.kind !== 'group') return node;
  const { kind, ...data } = node.data;
  return { ...node, data: withBuiltinSystemOrigin({ kind, ...data }, 'steam-turbine-self-cooling') };
});
state().importCanvas(JSON.stringify({ format: 'oni-canvas', version: 7, nodes: oldNodes, edges: state().edges, moduleLabels: {} }));
assert.ok(pristine(), 'legacy serialization ordering does not mark a migrated builtin modified');
state().renameGroup(manualSystem, '自定义自冷系统');
state().importCanvas(JSON.stringify({ format: 'oni-canvas', version: 7, nodes: state().nodes, edges: state().edges, moduleLabels: {} }));
state().calculateNow();
assert.equal(pristine(), false, 'solving does not erase an authored modification');
const selectInnerHeat = () => useStore.setState({ nodes: state().nodes.map((node) => (
  node.id !== manualSystem || node.data.kind !== 'group' ? { ...node, selected: false } : {
    ...node, selected: false,
    data: { ...node.data, subgraph: { ...node.data.subgraph, nodes: node.data.subgraph.nodes.map((child) => (
      { ...child, selected: child.id === manualHeat }
    )) } },
  }
)) });
state().setPreviewGroup(manualSystem);
selectInnerHeat();
state().onNodesChange([{ type: 'select', id: manualHeat, selected: true }]);
assert.deepEqual(selectedNodesDeep(state().nodes).map((node) => node.id), [manualHeat],
  'selecting the outer material clears its inner rendering selection');
selectInnerHeat();
state().setPreviewGroup(null);
assert.equal(selectedNodesDeep(state().nodes).length, 0, 'closing a system clears invisible internal selection');
state().setAutoSolve(true);

console.log('System ownership, atomic placement, scoped selection, compilation and migration: PASS');
