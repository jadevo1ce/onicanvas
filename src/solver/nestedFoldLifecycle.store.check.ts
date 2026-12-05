// 嵌套折叠生命周期回归：
// pnpm exec tsx src/solver/nestedFoldLifecycle.store.check.ts
import { readFileSync } from 'node:fs';
import type { Edge } from '@xyflow/react';
import type { FoldNodeData, MaterialNodeData } from '../types';
import type { AppNode } from '../store';

const storage = new Map<string, string>();
const localStorageShim = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
  key: (index: number) => [...storage.keys()][index] ?? null,
  get length() { return storage.size; },
};
(globalThis as { localStorage?: unknown }).localStorage = localStorageShim;
(globalThis as { window?: unknown }).window = { localStorage: localStorageShim };

const { useStore } = await import('../store');
const { decodeCanvasDocument } = await import('../persistence/canvasDocument');
const fixture = decodeCanvasDocument(readFileSync(
  new URL('../../docs/audit/fixtures/fold-nested-lifecycle-v7.json', import.meta.url),
  'utf8',
));
const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};

const groupChild = (nodes: readonly AppNode[], groupId: string): AppNode | undefined =>
  nodes.find((node) => node.id === groupId && node.data.kind === 'group');
const childNodesOf = (group: AppNode | undefined): AppNode[] =>
  group?.data.kind === 'group' ? (group.data as FoldNodeData).subgraph.nodes as AppNode[] : [];
const childEdgesOf = (group: AppNode | undefined): Edge[] =>
  group?.data.kind === 'group' ? (group.data as FoldNodeData).subgraph.edges : [];

const resetFixture = (nodes = structuredClone(fixture.nodes) as AppNode[]) => {
  useStore.setState({
    nodes,
    edges: structuredClone(fixture.edges) as Edge[],
    balance: [], poolBalance: [], poolPorts: [], conflict: null, diagnostics: [], undetermined: [],
    historyPast: [], historyFuture: [], notice: null, autoSolve: false, solveDirty: false,
    solveStatus: 'idle', previewGroup: null, userSystemTemplates: [],
  });
};

// 深层边先写入一个不可能由求解器生成的旧展示值。旧实现只回写第一层子图，
// 因而计算完成后这个值仍会残留在内层系统。
const staleNodes = structuredClone(fixture.nodes) as AppNode[];
const staleOuter = groupChild(staleNodes, 'audit_outer_group');
const staleInner = groupChild(childNodesOf(staleOuter), 'grp_88');
const staleEdge = childEdgesOf(staleInner).find((edge) => edge.id === 'e_81');
if (staleEdge) staleEdge.data = { ...(staleEdge.data ?? {}), label: '__STALE_NESTED_EDGE__' };
resetFixture(staleNodes);
st().calculateNow();

const solvedOuter = groupChild(st().nodes, 'audit_outer_group');
const solvedInner = groupChild(childNodesOf(solvedOuter), 'grp_88');
const solvedEdge = childEdgesOf(solvedInner).find((edge) => edge.id === 'e_81');
const solvedRootHeat = st().nodes.find((node) => node.id === 'mat_86');
const solvedInnerHeat = childNodesOf(solvedInner).find((node) => node.id === 'mat_86');
check('求解结果会递归回写到第二层折叠子图',
  (solvedEdge?.data as { label?: string } | undefined)?.label !== '__STALE_NESTED_EDGE__',
  `label=${JSON.stringify((solvedEdge?.data as { label?: string } | undefined)?.label)}`);
check('递归回写不污染根物质，并保留每层自己的接口方向',
  solvedRootHeat?.data.kind === 'material'
  && (solvedRootHeat.data as MaterialNodeData).foldPortDirection == null
  && solvedInnerHeat?.data.kind === 'material'
  && (solvedInnerHeat.data as MaterialNodeData).foldPortDirection === 'input');

// 在外层系统画中画中展开内层系统：外层卡片仍存在，内层成员和真实边只提升一层，
// 内层系统自己的折叠视觉边消失，外层公共 Heat 接口继续存在。
resetFixture();
st().unfoldGroup('grp_88', ['audit_outer_group']);
const unfoldedOuter = groupChild(st().nodes, 'audit_outer_group');
const unfoldedNodes = childNodesOf(unfoldedOuter);
const unfoldedEdges = childEdgesOf(unfoldedOuter);
check('可以只展开指定 groupPath 下的内层系统',
  !!unfoldedOuter
  && !groupChild(unfoldedNodes, 'grp_88')
  && unfoldedNodes.some((node) => node.id === 'proc_75')
  && st().nodes.some((node) => node.id === 'audit_outer_group'));
check('内层真实边提升到父系统，内层视觉边被删除',
  unfoldedEdges.some((edge) => edge.id === 'e_81')
  && !unfoldedEdges.some((edge) => (
    (edge.data as { fold?: boolean } | undefined)?.fold
    && (edge.source === 'grp_88' || edge.target === 'grp_88')
  )));
check('嵌套展开保留父系统边界且手动模式进入待求',
  (unfoldedOuter?.data.kind === 'group'
    && (unfoldedOuter.data as FoldNodeData).subgraph.boundaryNodeIds.includes('mat_86'))
  && st().nodes.some((node) => node.id === 'mat_86')
  && st().solveDirty);

resetFixture();
st().renameGroup('grp_88', '嵌套保存回归系统');
const nestedTemplateId = st().saveFoldAsUserSystem('grp_88', ['audit_outer_group']);
const nestedTemplate = st().userSystemTemplates.find((template) => template.id === nestedTemplateId);
check('嵌套系统可按所在 groupPath 独立保存到系统库',
  !!nestedTemplate
  && nestedTemplate.name === '嵌套保存回归系统'
  && nestedTemplate.publicPorts.some((port) => (
    port.materialId === 'Heat' && port.direction === 'input'
  )));

if (failures > 0) process.exit(1);
console.log('\n嵌套折叠生命周期回归全部通过 ✅');
