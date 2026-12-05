import type { Edge } from '@xyflow/react';
import type { AppNode } from '../store';
import type { FoldNodeData } from '../types';
import { resolveCanvasDeletion } from './canvasDeletion';

let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};

const material = (id: string, hidden = false): AppNode => ({
  id, type: 'material', position: { x: 0, y: 0 }, hidden,
  data: { kind: 'material', materialId: 'Water' },
});
const process = (id: string, hidden = false): AppNode => ({
  id, type: 'process', position: { x: 0, y: 0 }, hidden,
  data: { kind: 'process', processId: 'test-process' },
});
const group = (id: string, boundaryNodeIds: string[]): AppNode => ({
  id, type: 'foldnode', position: { x: 0, y: 0 },
  data: {
    kind: 'group', name: id,
    subgraph: { nodes: boundaryNodeIds.map((boundaryId) => material(boundaryId)), edges: [], boundaryNodeIds },
  } as FoldNodeData,
});
const edge = (id: string, source: string, target: string, fold = false): Edge => ({
  id, source, target, type: 'rate', data: fold ? { fold: true } : undefined,
});

const exclusiveNodes = [material('exclusive'), group('fold', ['exclusive'])];
const exclusiveEdges = [edge('fold-edge', 'fold', 'exclusive', true)];
const exclusive = resolveCanvasDeletion(exclusiveNodes, exclusiveEdges, new Set(['fold']));
check('删除折叠驱动会真正删除卡片而不是请求展开',
  exclusive.kind === 'delete' && exclusive.nodes.some((node) => node.id === 'fold'));
check('删除折叠驱动会清理仅供它使用的边界物质与视觉边',
  exclusive.kind === 'delete'
    && exclusive.nodes.some((node) => node.id === 'exclusive')
    && exclusive.edges.some((candidate) => candidate.id === 'fold-edge'));

const latentNodes = [material('latent', true), group('latent-fold', ['latent'])];
const latent = resolveCanvasDeletion(latentNodes, [], new Set(['latent-fold']));
check('删除折叠驱动也会清理没有视觉边的隐藏边界物质',
  latent.kind === 'delete' && latent.nodes.some((node) => node.id === 'latent'));

const sharedNodes = [material('shared'), group('shared-fold', ['shared']), process('consumer')];
const sharedEdges = [edge('shared-fold-edge', 'shared-fold', 'shared', true), edge('consumer-edge', 'shared', 'consumer')];
const shared = resolveCanvasDeletion(sharedNodes, sharedEdges, new Set(['shared-fold']));
check('删除折叠驱动会保留仍被其他驱动使用的共享物质',
  shared.kind === 'delete'
    && !shared.nodes.some((node) => node.id === 'shared')
    && !shared.edges.some((candidate) => candidate.id === 'consumer-edge'));

const blocked = resolveCanvasDeletion(sharedNodes, sharedEdges, new Set(['shared']));
check('单独删除折叠驱动的边界物质仍会被拦截',
  blocked.kind === 'blocked' && blocked.survivingDriverId === 'shared-fold');

const crusherNodes = [material('urchin'), process('crusher'), material('diamond')];
const crusherEdges = [edge('urchin-crusher', 'urchin', 'crusher'), edge('crusher-diamond', 'crusher', 'diamond')];
const crusher = resolveCanvasDeletion(crusherNodes, crusherEdges, new Set(['crusher']));
check('删除普通驱动会清理其独占输入输出物质',
  crusher.kind === 'delete'
    && crusher.nodes.length === 3
    && crusher.nodes.some((node) => node.id === 'urchin')
    && crusher.nodes.some((node) => node.id === 'diamond')
    && crusher.edges.length === 2);

const sharedInputNodes = [material('shared-input'), process('deleted-driver'), process('surviving-driver')];
const sharedInputEdges = [
  edge('deleted-input', 'shared-input', 'deleted-driver'),
  edge('surviving-input', 'shared-input', 'surviving-driver'),
];
const sharedInput = resolveCanvasDeletion(sharedInputNodes, sharedInputEdges, new Set(['deleted-driver']));
check('删除普通驱动会保留仍被其他真实驱动使用的物质',
  sharedInput.kind === 'delete'
    && !sharedInput.nodes.some((node) => node.id === 'shared-input')
    && !sharedInput.edges.some((candidate) => candidate.id === 'surviving-input'));

const danglingNodes = [material('dangling-input'), process('dangling-driver'), material('dangling-output')];
const danglingEdges = [
  edge('dangling-input-driver', 'dangling-input', 'dangling-driver'),
  edge('dangling-driver-output', 'dangling-driver', 'dangling-output'),
  edge('stale-input-edge', 'missing-input-driver', 'dangling-input'),
  edge('stale-output-edge', 'dangling-output', 'missing-output-driver'),
];
const dangling = resolveCanvasDeletion(danglingNodes, danglingEdges, new Set(['dangling-driver']));
check('不可见的悬空边不会阻止独占物质随驱动删除',
  dangling.kind === 'delete'
    && dangling.nodes.length === 3
    && dangling.edges.length === 4);

const hiddenSharedNodes = [material('hidden-shared'), process('visible-driver'), process('hidden-driver', true)];
const hiddenSharedEdges = [
  edge('visible-edge', 'hidden-shared', 'visible-driver'),
  { ...edge('hidden-valid-edge', 'hidden-shared', 'hidden-driver'), hidden: true },
];
const hiddenShared = resolveCanvasDeletion(hiddenSharedNodes, hiddenSharedEdges, new Set(['visible-driver']));
check('连接真实隐藏驱动的有效边仍会保留共享物质',
  hiddenShared.kind === 'delete'
    && !hiddenShared.nodes.some((node) => node.id === 'hidden-shared')
    && !hiddenShared.edges.some((candidate) => candidate.id === 'hidden-valid-edge'));

console.log(failures === 0 ? '\n画布删除策略全部通过 ✅' : `\n${failures} 项失败 ❌`);
if (failures > 0) process.exitCode = 1;
