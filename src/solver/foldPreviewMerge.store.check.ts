import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import loadHighs from 'highs';
import { useStore, solveGraph, createSolveGraphRuntime, type AppNode } from '../store';
import { compileSystemGraph, projectSystemGraph, type SystemSourceGraph, type SystemSourceNode } from '../systems/systemGraph';
import { promoteSystemOpenMaterials, remapSystemMaterialPorts } from '../systems/systemGraphEdits';
import { decodeCanvasDocument } from '../persistence/canvasDocument';
import { createHighsProbeKernel } from './highsProbeKernel';
import { createHighsMipKernel } from './highsMipKernel';
import { setNumericProbeSolver } from '@engine-test/numericProbeBackend';
import { nativePublicationStats, setNativeIntegerSolver } from '@engine-test/nativeIntegerBackend';
import { observeLegacySolve, rattleOnly } from '@engine-test/rt/execution';
import { prepareNumericProbeSolver } from '../calculation/worker/workerBackend';

const originalText = readFileSync(new URL('../../docs/research/calculator-optimization/fold-sucrose-original.canvas.json', import.meta.url), 'utf8');
const original = JSON.parse(originalText) as SystemSourceGraph;
const st = () => useStore.getState();
const clone = <T,>(value: T): T => structuredClone(value);
const sameResult = (actual: unknown, expected: unknown, path = 'result'): void => {
  if (typeof actual === 'number' && typeof expected === 'number') {
    assert.ok(Math.abs(actual - expected) <= 1e-8 + Math.abs(expected) * 1e-10, `${path}: ${actual} != ${expected}`);
  } else if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    assert.equal(Array.isArray(actual), Array.isArray(expected), path);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), path);
    for (const key of Object.keys(expected)) sameResult((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key], `${path}.${key}`);
  } else assert.equal(actual, expected, path);
};
const model = (graph: SystemSourceGraph) => {
  const flat = compileSystemGraph(graph);
  return {
    nodes: flat.nodes.map((node) => ({ id: node.id, data: JSON.parse(JSON.stringify(node.data)) })).sort((a, b) => a.id.localeCompare(b.id)),
    edges: flat.edges.map(({ selected: _selected, hidden: _hidden, ...edge }) => edge).sort((a, b) => a.id.localeCompare(b.id)),
  };
};
const loadOriginal = () => {
  st().setAutoSolve(false);
  st().importCanvas(originalText);
  useStore.setState({ notice: null });
};
const materialIds = (graph: SystemSourceGraph, materialId: string) => compileSystemGraph(graph).nodes
  .filter((node) => node.data.kind === 'material' && node.data.materialId === materialId).map((node) => node.id);

const promoted = promoteSystemOpenMaterials(original);
assert.equal(JSON.stringify(original), originalText, 'Promotion must not mutate the shared archive');
assert.deepEqual(model(promoted), model(original), 'Exposing a hidden leaf changes ownership and layout only');
assert.deepEqual(promoteSystemOpenMaterials(promoted), promoted, 'Promotion is idempotent');
loadOriginal();
assert.deepEqual(materialIds(st().sourceGraph, 'Sucrose').sort(), ['mat_109', 'mat_42']);
assert.equal(st().nodes.find((node) => node.id === 'mat_109')?.hidden, false);
assert.ok(st().edges.some((edge) => edge.source === 'mat_109' && edge.target === 'grp_82' && edge.data?.fold));
const visibleInput = st().nodes.find((node) => node.id === 'mat_109')!;
assert.ok(visibleInput.data.kind === 'material' && visibleInput.data.externalPort === undefined);
const unmerged = clone({ nodes: st().nodes, edges: st().edges });

// The same sugar pair is safe to join only after opening the livestock system.
// An outside drag must preserve both ports, their connections, and the saved graph.
for (const [target, source] of [['mat_42', 'mat_109'], ['mat_109', 'mat_42']]) {
  loadOriginal();
  await Promise.resolve();
  useStore.setState({ historyPast: [], historyFuture: [], notice: null });
  const before = st().exportCanvas();
  st().beginHistoryBatch();
  st().mergeMaterialNodes(target, source);
  st().endHistoryBatch();
  assert.equal(st().exportCanvas(), before, 'An exterior drop must not close the sucrose loop');
  assert.deepEqual(materialIds(st().sourceGraph, 'Sucrose').sort(), ['mat_109', 'mat_42']);
  assert.ok(st().edges.some(edge => edge.source === 'mat_109' && edge.target === 'grp_82' && edge.data?.fold));
  assert.ok(st().edges.some(edge => edge.source === 'grp_82' && edge.target === 'mat_42' && edge.data?.fold));
  assert.equal(st().historyPast.length, 0, 'A rejected merge must not create an undo step');
  assert.ok(st().notice);
  st().importCanvas(st().exportCanvas());
  assert.equal(st().exportCanvas(), before, 'Reload must retain both sugar interfaces');
  st().unfoldGroup('grp_82');
  st().mergeMaterialNodes(target, source);
  assert.deepEqual(materialIds(st().sourceGraph, 'Sucrose'), [target], 'Unfolding exposes the actual connections for editing');
}

for (const [target, source] of [['mat_42', 'mat_109'], ['mat_109', 'mat_42']]) {
  loadOriginal();
  await Promise.resolve();
  useStore.setState({ historyPast: [], historyFuture: [] });
  const before = st().exportCanvas();
  const pinnedBefore = model(st().sourceGraph).nodes.filter((node) => node.data.kind === 'process' && node.data.pinned);
  st().beginHistoryBatch();
  st().mergeMaterialNodes(target, source, ['grp_82']);
  st().endHistoryBatch();
  assert.equal(st().notice, null);
  assert.deepEqual(materialIds(st().sourceGraph, 'Sucrose'), [target]);
  const flat = compileSystemGraph(st().sourceGraph);
  assert.equal(flat.edges.find((edge) => edge.id === 'e_43')?.target, target);
  assert.equal(flat.edges.find((edge) => edge.id === 'e_110')?.source, target);
  assert.equal(flat.edges.length, compileSystemGraph(original).edges.length);
  assert.deepEqual(model(st().sourceGraph).nodes.filter((node) => node.data.kind === 'process' && node.data.pinned), pinnedBefore);
  const after = st().exportCanvas();
  decodeCanvasDocument(after);
  assert.equal(st().historyPast.length, 1, 'One scoped drag is one undo step');
  st().undo();
  assert.equal(st().exportCanvas(), before);
  st().redo();
  assert.equal(st().exportCanvas(), after);
  st().importCanvas(after);
  assert.deepEqual(materialIds(st().sourceGraph, 'Sucrose'), [target]);
}

// The scope is authoritative: an unrelated open preview cannot merge root materials.
loadOriginal();
const beforeWrongScope = st().exportCanvas();
st().mergeMaterialNodes('mat_42', 'mat_109', ['grp_124']);
assert.equal(st().exportCanvas(), beforeWrongScope);
for (const kind of ['quantity', 'temperature', 'settlement'] as const) {
  loadOriginal();
  if (kind === 'quantity') {
    st().setExternalPort('mat_42', { mode: 'pin', value: 100 }, true);
    st().setExternalPort('mat_109', { mode: 'pin', value: 200 }, true);
  } else if (kind === 'settlement') {
    st().setMaterialSettlement('mat_42', 'breakpoint');
    st().setMaterialSettlement('mat_109', 'all');
  } else {
    useStore.setState({ nodes: st().nodes.map((node) => ['mat_42', 'mat_109'].includes(node.id)
      ? { ...node, data: { ...node.data, temperature: { mode: 'fixed', valueC: node.id === 'mat_42' ? 20 : 80 } } } as AppNode : node) });
  }
  const before = st().exportCanvas();
  st().mergeMaterialNodes('mat_42', 'mat_109', ['grp_82']);
  assert.equal(st().exportCanvas(), before, `${kind} conflicts must not partially merge or move material owners`);
  assert.ok(st().notice);
}

const mat = (id: string): SystemSourceNode => ({ id, type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' } });
const process = (id: string): SystemSourceNode => ({ id, type: 'process', position: { x: 100, y: 0 }, data: {
  kind: 'process', processId: `test:${id}`, testDriver: { schemaVersion: 1, name: id, discrete: false, ports: [] },
} });
const system = (id: string, graph: SystemSourceGraph): SystemSourceNode => ({ id, type: 'system', position: { x: 300, y: 0 }, data: {
  kind: 'system', name: id, implementation: { ...graph, ports: [] },
} });
const closed: SystemSourceGraph = { nodes: [mat('a'), mat('b'), process('p1'), process('p2'), process('p3'), process('p4')],
  edges: [['p1', 'a'], ['a', 'p2'], ['p3', 'b'], ['b', 'p4']].map(([source, target], index) => ({ id: `closed-${index}`, source, target, data: { rate: 1, continuous: true } })) };
const nested: SystemSourceGraph = { nodes: [system('outer', { nodes: [system('inner', closed)], edges: [] })], edges: [] };
// Direction belongs to each system. Opposing directions only cancel when their two ports become one.
const directional = clone(nested);
const directionalOuter = directional.nodes[0];
assert.ok(directionalOuter.data.kind === 'system');
const directionalInner = directionalOuter.data.implementation.nodes[0];
assert.ok(directionalInner.data.kind === 'system');
directional.nodes.push(mat('a'), mat('b'));
directionalInner.data.implementation.nodes = directionalInner.data.implementation.nodes.filter((node) => !['a', 'b'].includes(node.id));
directionalOuter.data.implementation.ports = [
  { id: 'outer-port', materialNodeId: 'a', direction: 'output', position: { x: 8, y: 9 } },
  { id: 'outer-drop', materialNodeId: 'b', direction: 'output', position: { x: 10, y: 11 } },
];
directionalInner.data.implementation.ports = [
  { id: 'inner-keep', materialNodeId: 'a', direction: 'input', position: { x: 1, y: 2 } },
  { id: 'inner-drop', materialNodeId: 'b', direction: 'output', position: { x: 3, y: 4 } },
];
// Apply the same outside/inside rule at each nested level, including interfaces
// whose direction is inferred rather than explicitly declared.
for (const direction of ['input', 'output', undefined] as const) {
  const graph = clone(directional);
  const outerNode = graph.nodes[0];
  assert.ok(outerNode.data.kind === 'system');
  const innerNode = outerNode.data.implementation.nodes[0];
  assert.ok(innerNode.data.kind === 'system');
  innerNode.data.implementation.ports[1].direction = direction;
  for (const groupPath of [[], ['outer']]) {
    for (const [target, source] of [['a', 'b'], ['b', 'a']]) {
      const projection = projectSystemGraph(graph);
      useStore.setState({ nodes: projection.nodes as AppNode[], edges: projection.edges, notice: null });
      const before = st().exportCanvas();
      st().mergeMaterialNodes(target, source, groupPath);
      assert.equal(st().exportCanvas(), before, `Protect ports outside ${groupPath.join('/') || 'root'}`);
      assert.ok(st().notice);
    }
  }
  const projection = projectSystemGraph(graph);
  useStore.setState({ nodes: projection.nodes as AppNode[], edges: projection.edges, notice: null });
  st().mergeMaterialNodes('a', 'b', ['outer', 'inner']);
  assert.deepEqual(materialIds(st().sourceGraph, 'Water'), ['a'], 'Opening the owning system permits the intentional merge');
}
const remapped = remapSystemMaterialPorts(directional, 'a', 'b');
const remappedOuter = remapped.nodes[0];
assert.ok(remappedOuter.data.kind === 'system');
assert.deepEqual(remappedOuter.data.implementation.ports, [{ id: 'outer-port', materialNodeId: 'a', direction: 'output', position: { x: 8, y: 9 } }]);
const remappedInner = remappedOuter.data.implementation.nodes[0];
assert.ok(remappedInner.data.kind === 'system');
assert.deepEqual(remappedInner.data.implementation.ports, [{ id: 'inner-keep', materialNodeId: 'a', direction: undefined, position: { x: 1, y: 2 } }]);
const view = projectSystemGraph(nested);
useStore.setState({ nodes: view.nodes as AppNode[], edges: view.edges, notice: null, autoSolve: false });
st().mergeMaterialNodes('a', 'b', ['outer', 'inner']);
assert.deepEqual(materialIds(st().sourceGraph, 'Water'), ['a']);
assert.equal(st().sourceGraph.nodes.length, 1, 'Closed private pools remain inside their nested owner');
assert.equal(compileSystemGraph(st().sourceGraph).edges.length, 4);
decodeCanvasDocument(st().exportCanvas());

// A private intermediate may merge into an ancestor's shared port, in either drag direction.
for (const [target, source] of [['a', 'b'], ['b', 'a']]) {
  const shared = clone(nested);
  const outerNode = shared.nodes[0];
  assert.ok(outerNode.data.kind === 'system');
  const innerNode = outerNode.data.implementation.nodes[0];
  assert.ok(innerNode.data.kind === 'system');
  innerNode.data.implementation.nodes = innerNode.data.implementation.nodes.filter((node) => node.id !== 'a');
  shared.nodes.push(mat('a'));
  for (const node of [outerNode, innerNode]) {
    assert.ok(node.data.kind === 'system');
    node.data.implementation.ports.push({ id: `stable-${node.id}`, materialNodeId: 'a', position: { x: 18, y: 24 } });
  }
  const sharedView = projectSystemGraph(shared);
  useStore.setState({ nodes: sharedView.nodes as AppNode[], edges: sharedView.edges, notice: null });
  st().mergeMaterialNodes(target, source, ['outer', 'inner']);
  assert.deepEqual(materialIds(st().sourceGraph, 'Water'), ['a'], 'Ancestor-owned identity survives either drop direction');
  assert.ok(st().sourceGraph.nodes.some((node) => node.id === 'a'));
  const serialized = st().exportCanvas();
  assert.ok(serialized.includes('stable-outer') && serialized.includes('stable-inner'));
  assert.equal(compileSystemGraph(st().sourceGraph).edges.length, 4);
  decodeCanvasDocument(serialized);
}

const leafGraph: SystemSourceGraph = { nodes: [system('outer', { nodes: [system('inner', {
  nodes: [mat('leaf'), process('consumer')], edges: [{ id: 'consume', source: 'leaf', target: 'consumer' }],
})], edges: [] })], edges: [] };
const exposed = promoteSystemOpenMaterials(leafGraph);
assert.deepEqual(model(exposed), model(leafGraph));
const exposedView = projectSystemGraph(exposed);
assert.ok(exposedView.nodes.some((node) => node.id === 'leaf' && !node.hidden));
assert.ok(exposedView.edges.some((edge) => edge.source === 'leaf' && edge.target === 'outer'));
const outer = exposedView.nodes.find((node) => node.id === 'outer')!;
assert.ok(outer.data.kind === 'group' && outer.data.subgraph.edges.some((edge) => edge.source === 'leaf' && edge.target === 'inner'));
console.log('Scoped merging: real archive, both drag directions, undo/redo, reload, conflicts, private pools and recursive leaf exposure passed.');

// Complete numeric comparison on the real 8-system graph.
function compareSolves() {
  const baseline = solveGraph(unmerged.nodes, unmerged.edges, {}, createSolveGraphRuntime());
  loadOriginal();
  st().mergeMaterialNodes('mat_42', 'mat_109');
  const rejectedExteriorMerge = solveGraph(st().nodes, st().edges, {}, createSolveGraphRuntime());
  sameResult(rejectedExteriorMerge.solveTrace, baseline.solveTrace);
  sameResult(rejectedExteriorMerge.balance, baseline.balance);
  assert.equal(rejectedExteriorMerge.conflict, baseline.conflict);
  assert.deepEqual(rejectedExteriorMerge.diagnostics, baseline.diagnostics);
  loadOriginal();
  st().mergeMaterialNodes('mat_42', 'mat_109', ['grp_82']);
  const folded = solveGraph(st().nodes, st().edges, {}, createSolveGraphRuntime());
  const foldedModel = model(st().sourceGraph);
  st().unfoldGroup('grp_82');
  assert.deepEqual(model(st().sourceGraph), foldedModel);
  const unfolded = solveGraph(st().nodes, st().edges, {}, createSolveGraphRuntime());
  for (const result of [baseline, folded, unfolded]) {
    assert.equal(result.conflict, null);
    assert.equal(result.solveIncomplete, null);
    assert.equal(result.solveTrace.verification?.complete, true);
    assert.deepEqual(result.diagnostics, []);
    assert.equal(result.solveTrace.processes.proc_4?.actualScale, 9);
    assert.equal(result.solveTrace.processes.proc_239?.actualScale, 24);
  }
  assert.equal(baseline.solveTrace.processes.proc_3?.actualScale, 73);
  assert.equal(folded.solveTrace.processes.proc_3?.actualScale, 2);
  assert.ok(Math.abs(folded.balance.find((entry) => entry.nodeId === 'mat_42')!.net * 0.6 - 28.4) < 1e-8);
  sameResult(unfolded.solveTrace, folded.solveTrace);
  sameResult([...unfolded.balance].sort((a, b) => a.nodeId.localeCompare(b.nodeId)),
    [...folded.balance].sort((a, b) => a.nodeId.localeCompare(b.nodeId)));
  console.log('Real graph: 9 sweetles remain fixed; merging sucrose changes 73 seals to 2, with 28.4 kg/cycle surplus; folded and unfolded full results match.');
}

// Keep the historical injected acceleration case in every configuration.
const highs = await loadHighs(), lp = createHighsProbeKernel(highs), mip = createHighsMipKernel(highs);
setNumericProbeSolver(lp.solve); setNativeIntegerSolver(mip.begin);
try {
  compareSolves();
} finally {
  setNumericProbeSolver(undefined); setNativeIntegerSolver(undefined); lp.dispose(); mip.dispose();
}

if (rattleOnly) {
  const routes: string[] = [];
  const stop = observeLegacySolve((route) => routes.push(route));
  const previous = nativePublicationStats();
  try {
    await prepareNumericProbeSolver(original.nodes);
    compareSolves();
    assert.deepEqual(routes, []);
    assert.ok(nativePublicationStats().accepted > previous.accepted, 'Worker accepted a Rattle integer proposal');
  } finally {
    stop();
    setNativeIntegerSolver(undefined);
  }
}
