// 折叠系统共享边界剪开回归：
// pnpm exec tsx src/solver/foldBoundarySplit.store.check.ts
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
  new URL('../../docs/audit/fixtures/fold-boundary-split-v7.json', import.meta.url),
  'utf8',
));
const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};

useStore.setState({
  nodes: structuredClone(fixture.nodes) as AppNode[],
  edges: structuredClone(fixture.edges) as Edge[],
  balance: [], poolBalance: [], poolPorts: [], conflict: null, diagnostics: [], undetermined: [],
  historyPast: [], historyFuture: [], notice: null, autoSolve: false, solveDirty: false,
});

st().splitEdge('fold:grp_61:mat_49:out');
const groupA = st().nodes.find((node) => node.id === 'grp_59');
const groupB = st().nodes.find((node) => node.id === 'grp_61');
const groupBData = groupB?.data.kind === 'group' ? groupB.data as FoldNodeData : undefined;
const newBoundaryId = groupBData?.subgraph.boundaryNodeIds.find((id) => id !== 'mat_66');
const originalRoot = st().nodes.find((node) => node.id === 'mat_49');
const newRoot = newBoundaryId ? st().nodes.find((node) => node.id === newBoundaryId) : undefined;
const newChild = newBoundaryId
  ? groupBData?.subgraph.nodes.find((node) => node.id === newBoundaryId)
  : undefined;
const originalPort = originalRoot?.data.kind === 'material'
  ? (originalRoot.data as MaterialNodeData).externalPort
  : undefined;
const newPort = newRoot?.data.kind === 'material'
  ? (newRoot.data as MaterialNodeData).externalPort
  : undefined;

check('剪开一张系统卡片后生成新的独立边界身份',
  !!newBoundaryId
  && newBoundaryId !== 'mat_49'
  && groupA?.data.kind === 'group'
  && (groupA.data as FoldNodeData).subgraph.boundaryNodeIds.includes('mat_49')
  && !groupBData?.subgraph.boundaryNodeIds.includes('mat_49'));
check('固定供给只留在原共享根物质而不复制到新边界',
  originalPort?.mode === 'pin'
  && originalPort.value === -1000
  && newPort == null,
  `original=${JSON.stringify(originalPort)} new=${JSON.stringify(newPort)}`);
check('局部接口方向只保留在被剪开系统的子图副本',
  newChild?.data.kind === 'material'
  && (newChild.data as MaterialNodeData).foldPortDirection === 'output'
  && newRoot?.data.kind === 'material'
  && (newRoot.data as MaterialNodeData).foldPortDirection == null
  && st().edges.some((edge) => (
    (edge.data as { fold?: boolean } | undefined)?.fold
    && edge.source === 'grp_61'
    && edge.target === newBoundaryId
  )),
  `child=${JSON.stringify(newChild?.data)} root=${JSON.stringify(newRoot?.data)}`);
check('手动求解模式下剪开后立即得到完整结构并进入待求',
  !st().autoSolve && st().solveDirty && !!newRoot && !!newChild);

if (failures > 0) process.exit(1);
console.log('\n折叠系统共享边界剪开回归全部通过 ✅');
