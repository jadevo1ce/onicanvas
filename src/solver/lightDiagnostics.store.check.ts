import { strict as assert } from 'node:assert';
import type { Edge } from '@xyflow/react';
import { useStore, solveGraph, createSolveGraphRuntime, selectedNodesDeep, type AppNode } from '../store';
import { TEST_DRIVER_PROCESS_ID, testMaterialIdForNode } from '../data/testNodes';
import { presentDiagnostic } from '../diagnostics/presentDiagnostic';
import { diagnosticNodeLocation, selectDiagnosticNode } from '../diagnostics/nodeInspection';
import { initializeI18n, i18n } from '../i18n';

const s = () => useStore.getState(), code = 'solver.processing-blocked';
const nodes: AppNode[] = ['feed', 'egg', 'fat', 'meal', 'handled', 'waste'].map((id, index) => ({
  id, type: 'material', position: { x: index * 200, y: 100 },
  data: { kind: 'material', materialId: testMaterialIdForNode(id),
    testMaterial: { schemaVersion: 1, name: id }, ...(id === 'egg' || id === 'handled' ? { settlement: 'all' } : {}) },
}));
const edges: Edge[] = [];
for (const [id, rates, fixedCount] of [
  ['farm', [['feed', -1], ['egg', 0.9], ['fat', 1], ['handled', 1]], undefined],
  // A terminal egg is now an ordinary output. Use a real intermediate egg
  // stock with a return path that produces more than it consumes: this is
  // still provably unable to process the surplus, rather than just unlinked.
  ['egg-return', [['egg', -1], ['egg', 2]], undefined],
  ['cull', [['handled', -1], ['waste', 1]], undefined],
  ['press', [['fat', -1], ['meal', 1]], undefined],
  ['people', [['meal', -1]], 20],
] as const) {
  const entries = rates;
  const ports = entries.map(([, rate], index) => ({ id: `${id}:${index}`,
    direction: rate < 0 ? 'input' as const : 'output' as const, amount: Math.abs(rate) * 0.6 }));
  nodes.push({ id, type: 'process', position: { x: id === 'farm' ? 200 : 600, y: 400 }, data: {
    kind: 'process', processId: TEST_DRIVER_PROCESS_ID,
    testDriver: { schemaVersion: 1, name: id, discrete: false, ports },
    ...(fixedCount != null ? { pinned: true, count: fixedCount } : {}),
  } });
  entries.forEach(([material, rate], index) => edges.push({ id: `${id}:edge:${index}`, type: 'rate',
    source: rate < 0 ? material : id, target: rate < 0 ? id : material,
    data: { testPort: { id: ports[index].id }, rate: Math.abs(rate), continuous: true },
  }));
}
const fixture = JSON.stringify({ format: 'oni-canvas', version: 17, nodes, edges });
s().setAutoSolve(false); s().importCanvas(fixture); s().calculateNow();
assert.equal(s().diagnostics[0]?.code, code);
assert.deepEqual(s().diagnostics[0]?.subjects.map(subject => subject.nodeId), ['egg']);
assert.ok(!s().solveTrace.materialSurplusIssues?.some(issue => issue.material === 'handled'),
  'An all-processing row with a consumer is not highlighted as a confirmed cause');
const initial = s().exportCanvas(), runtime = createSolveGraphRuntime();
const cold = solveGraph(s().nodes, s().edges, {}, runtime);
const warm = solveGraph(s().nodes, s().edges, {}, runtime);
assert.deepEqual(cold.diagnostics, warm.diagnostics); assert.deepEqual(cold.conflict, warm.conflict);
assert.ok(runtime.conflictDiagnosticCache!.stats().hits > 0, 'Repeated conflicts reuse the diagnostic, not another set of probes');
assert.equal(s().exportCanvas(), initial);
const presentation = presentDiagnostic(s().diagnostics[0], s().nodes);
assert.equal(presentation.title, '全部处理缺少去处');
assert.ok(presentation.detail.includes('people 20'));
assert.ok(presentation.checks?.[0].detail.includes('farm'));
assert.deepEqual(presentation.remedies, []);
await initializeI18n(); await i18n.changeLanguage('en');
const english = presentDiagnostic(s().diagnostics[0], s().nodes);
assert.equal(english.title, 'Process All Needs a Destination');
assert.ok(!/[\u3400-\u9fff]/u.test(JSON.stringify(english)));
await i18n.changeLanguage('zh-CN');

await Promise.resolve(); useStore.setState({ historyPast: [], historyFuture: [] });
s().setMaterialSettlement('egg', 'normal'); s().calculateNow();
assert.equal(s().conflict, null); assert.equal(s().solveTrace.processes.people.actualScale, 20);
s().undo(); s().calculateNow(); assert.equal(s().diagnostics[0]?.code, code);
s().redo(); s().calculateNow(); assert.equal(s().conflict, null);
s().importCanvas(initial); s().calculateNow(); assert.equal(s().diagnostics[0]?.code, code);
useStore.setState({ nodes: s().nodes.map(node => ({ ...node, selected: node.id === 'farm' || node.id === 'egg' })) });
const group = s().foldSelection('Inspection regression'); assert.ok(group);
s().calculateNow(); assert.equal(s().diagnostics[0]?.code, code);
const foldedDiagnostic = structuredClone(s().diagnostics);
const beforeNavigation = s().exportCanvas(), dirty = s().solveDirty, history = s().historyPast.length;
assert.ok(s().inspectDiagnosticNode('egg', true));
assert.deepEqual(selectedNodesDeep(s().nodes).map(node => node.id), ['egg']);
assert.deepEqual(s().diagnosticFocus?.groupPath, diagnosticNodeLocation(s().nodes, 'egg')?.groupPath);
assert.equal(s().exportCanvas(), beforeNavigation, 'Opening settings is not a document edit');
assert.equal(s().solveDirty, dirty); assert.equal(s().historyPast.length, history);
assert.equal(s().inspectDiagnosticNode('missing', true), false);
s().importCanvas(s().exportCanvas()); s().calculateNow();
assert.deepEqual(s().diagnostics, foldedDiagnostic);
s().unfoldGroup(group); s().calculateNow(); assert.equal(s().diagnostics[0]?.code, code);
const shell = (id: string, children: AppNode[]): AppNode => ({ id, type: 'group', position: { x: 0, y: 0 },
  data: { kind: 'group', name: id, subgraph: { nodes: children, edges: [], boundaryNodeIds: [] } } });
const egg = nodes.find(node => node.id === 'egg')!;
const nested = [shell('outer', [shell('inner', [egg])])];
const target = diagnosticNodeLocation(nested, 'egg')!;
assert.deepEqual(target.groupPath, ['outer', 'inner']);
assert.deepEqual(selectedNodesDeep(selectDiagnosticNode(nested, target)).map(node => node.id), ['egg']);
const shared = [egg, ...nested];
const owned = diagnosticNodeLocation(shared, 'egg')!;
assert.deepEqual(owned.groupPath, [], 'A shared boundary prefers its visible parent rendering');
assert.equal(selectedNodesDeep(selectDiagnosticNode(shared, owned)).length, 1, 'Boundary aliases never create multiple selection panels');
console.log('Light diagnostics: full flow, no graph mutation, cold/warm cache, undo/redo, reload, nested navigation and localized inspection passed.');
