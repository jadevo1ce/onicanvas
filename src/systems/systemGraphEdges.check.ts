import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData } from '../types';
import { CANVAS_FILE_VERSION, decodeCanvasDocument, repairRecoverableCanvasCacheGraph, repairSystemSourceCacheGraph } from '../persistence/canvasDocument';
import { repairSystemEdgeCopies } from '../persistence/repairSystemEdgeCopies';
import { applySystemGraphSolution, applySystemGraphTopologySolution, compileSystemGraph, projectSystemGraph, systemSourceFromView, type SystemSourceGraph } from './systemGraph';
import { foldSystemGraph, unfoldSystemGraph } from './systemGraphEdits';

const check = (value: unknown, message: string): void => { if (!value) throw new Error(message); };
const same = (a: unknown, b: unknown, message: string) => check(JSON.stringify(a) === JSON.stringify(b), message);
const throws = (action: () => unknown, message: string) => {
  let rejected = false;
  try { action(); } catch { rejected = true; }
  check(rejected, message);
};
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const material = (id: string, materialId: string): SystemSourceGraph['nodes'][number] => ({
  id, position: { x: 0, y: 0 }, type: 'material', data: { kind: 'material', materialId },
});
const base: SystemSourceGraph = {
  nodes: [material('egg', 'HatchEgg'), material('shell', 'EggShell'), material('meat', 'Meat'), {
    id: 'hatch', position: { x: 300, y: 0 }, type: 'process', data: { kind: 'process', processId: 'test' },
  }],
  edges: [
    { id: 'lay', source: 'hatch', target: 'egg' },
    { id: 'shed', source: 'hatch', target: 'shell' },
    { id: 'cull-shell', source: 'egg', target: 'shell', data: { driver: { group: 'cull:HatchEgg#egg', ratio: 0.5 } } },
    { id: 'cull-meat', source: 'egg', target: 'meat', data: { driver: { group: 'cull:HatchEgg#egg', ratio: 1.6 } } },
  ],
};
const ports = ['egg', 'shell'].map((id) => ({ id: `port:folded:${id}`, materialNodeId: id, position: { x: 0, y: 0 } }));
const shell = { id: 'folded', type: 'system', position: { x: 0, y: 0 }, data: { kind: 'system' as const, name: 'Folded' } };
const edgeFacts = (graph: SystemSourceGraph) => compileSystemGraph(graph).edges
  .map(({ selected: _selected, hidden: _hidden, ...edge }) => edge).sort((a, b) => a.id.localeCompare(b.id));
let graph = clone(base);
for (let iteration = 0; iteration < 30; iteration++) {
  graph = foldSystemGraph(graph, new Set(['hatch']), shell, ports);
  const inner = graph.nodes.find((node) => node.id === shell.id)!;
  check(inner.data.kind === 'system' && inner.data.implementation.edges.length === 2,
    'Only edges incident to owned members move inside');
  same(graph.edges.map((edge) => edge.id), ['cull-shell', 'cull-meat'], 'Boundary conversions stay outside exactly once');
  same(edgeFacts(graph), edgeFacts(base), 'Folding preserves every real connection and grouped output');
  same(edgeFacts(systemSourceFromView(projectSystemGraph(graph).nodes, projectSystemGraph(graph).edges)), edgeFacts(base),
    'Projection and source reconstruction preserve unique edge ownership');
  graph = unfoldSystemGraph(graph, shell.id);
  same(edgeFacts(graph), edgeFacts(base), 'Unfolding is an ownership transfer without multiplication');
}
const folded = foldSystemGraph(clone(base), new Set(['hatch']), shell, ports);
const nested = foldSystemGraph(folded, new Set(['folded']), {
  ...shell, id: 'outer', data: { kind: 'system', name: 'Outer' },
}, ports.map((port) => ({ ...port, id: `outer:${port.id}` })));
same(edgeFacts(nested), edgeFacts(base), 'Nested scopes forward references without copying edges');
same(edgeFacts(unfoldSystemGraph(nested, 'outer')), edgeFacts(base), 'Unfolding an outer scope retains inner ownership');

const duplicate = clone(folded);
const system = duplicate.nodes.find((node) => node.data.kind === 'system')!;
if (system.data.kind !== 'system') throw new Error('Missing system');
const duplicatedEdge = clone(base.edges[2]);
duplicate.edges.push(clone(duplicatedEdge), clone(duplicatedEdge), clone(duplicatedEdge));
system.data.implementation.edges.push(...Array.from({ length: 4 }, () => clone(duplicatedEdge)));
throws(() => compileSystemGraph(duplicate), 'The compiler rejects duplicate edge IDs before solving or saving');
const duplicateSolution = compileSystemGraph(base);
duplicateSolution.edges.push(clone(duplicateSolution.edges[0]));
throws(() => applySystemGraphSolution(base, duplicateSolution), 'Numeric results cannot silently hide duplicate edges in a map');
throws(() => applySystemGraphTopologySolution(base, duplicateSolution), 'Topology results cannot silently hide duplicate edges in a map');
const original = JSON.stringify(duplicate);
const repaired = repairSystemEdgeCopies(duplicate.nodes, duplicate.edges);
same(JSON.stringify(duplicate), original, 'Historical recovery never mutates the supplied graph');
same(edgeFacts(repaired as SystemSourceGraph), edgeFacts(base), 'Recovery restores exactly one copy of all grouped outputs');
same(repairSystemEdgeCopies(repaired.nodes, repaired.edges), repaired, 'Recovery is idempotent');

const wire = (g: { nodes: unknown[]; edges: unknown[] }) => JSON.stringify({ format: 'oni-canvas', version: CANVAS_FILE_VERSION, ...g });
const decoded = decodeCanvasDocument(wire(duplicate));
same(edgeFacts(systemSourceFromView(decoded.nodes as Node<AppNodeData>[], decoded.edges as Edge[])), edgeFacts(base), 'File import repairs historical copies');
same(edgeFacts(repairSystemSourceCacheGraph(duplicate.nodes, duplicate.edges)), edgeFacts(base), 'Current cache recovery repairs before projection');
const legacyView = projectSystemGraph(folded);
const legacyGroup = legacyView.nodes.find((node) => node.data.kind === 'group')!;
if (legacyGroup.data.kind !== 'group') throw new Error('Missing legacy group');
legacyGroup.data.subgraph.edges.push(clone(duplicatedEdge));
const legacyRepaired = repairRecoverableCanvasCacheGraph(legacyView.nodes, legacyView.edges);
same(edgeFacts(systemSourceFromView(legacyRepaired.nodes as Node<AppNodeData>[], legacyRepaired.edges as Edge[])), edgeFacts(base),
  'Legacy cache recovery repairs material boundary copies');

for (const change of [
  (edge: Edge) => { edge.target = 'meat'; },
  (edge: Edge) => { edge.data = { driver: { group: 'other', ratio: 0.5 } }; },
  (edge: Edge) => { edge.data = { driver: { group: 'cull:HatchEgg#egg', ratio: 99 } }; },
]) {
  const conflict = clone(duplicate);
  const inner = conflict.nodes.find((node) => node.data.kind === 'system')!;
  if (inner.data.kind !== 'system') throw new Error('Missing system');
  change(inner.data.implementation.edges.find((edge) => edge.id === duplicatedEdge.id)!);
  throws(() => decodeCanvasDocument(wire(conflict)), 'Conflicting definitions are rejected, never arbitrarily selected');
}
const parallel = clone(base);
parallel.edges.push({ ...clone(duplicatedEdge), id: 'independent-driver' });
check(repairSystemEdgeCopies(parallel.nodes, parallel.edges).edges.length === parallel.edges.length,
  'Separate IDs remain separate even when their endpoints and rates match');
const processDuplicate = clone(base);
processDuplicate.edges.push(clone(base.edges[0]));
throws(() => decodeCanvasDocument(wire(processDuplicate)), 'Recovery remains limited to historical material conversion copies');
const reordered = clone(base);
reordered.edges.push({ data: { driver: { ratio: 0.5, group: 'cull:HatchEgg#egg' } },
  target: 'shell', source: 'egg', id: 'cull-shell', hidden: true, selected: true });
same(edgeFacts(repairSystemEdgeCopies(reordered.nodes, reordered.edges) as SystemSourceGraph), edgeFacts(base),
  'Object key order and transient selection do not change a connection definition');
const beforeFailedEdit = JSON.stringify(base);
throws(() => foldSystemGraph(base, new Set(['hatch']), shell, []), 'An undeclared crossing boundary cannot be dropped');
same(JSON.stringify(base), beforeFailedEdit, 'Failed edits preserve the original graph');
console.log('System edge ownership, 30 fold/unfold cycles, nesting and historical recovery: PASS');
