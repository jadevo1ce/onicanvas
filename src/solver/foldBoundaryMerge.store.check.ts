// 折叠系统共享边界合并回归：
// pnpm exec tsx src/solver/foldBoundaryMerge.store.check.ts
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

const fixtureText = readFileSync(
  new URL('../../docs/audit/fixtures/fold-boundary-merge-v7.json', import.meta.url),
  'utf8',
);
const fixture = decodeCanvasDocument(fixtureText);
const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};

const reset = () => useStore.setState({
  nodes: structuredClone(fixture.nodes) as AppNode[],
  edges: structuredClone(fixture.edges) as Edge[],
  balance: [], poolBalance: [], poolPorts: [], conflict: null, diagnostics: [], undetermined: [],
  historyPast: [], historyFuture: [], notice: null, autoSolve: false, solveDirty: false,
});

const directionIn = (groupId: string, materialId: string) => {
  const group = st().nodes.find((node) => node.id === groupId);
  if (group?.data.kind !== 'group') return undefined;
  const child = (group.data as FoldNodeData).subgraph.nodes.find((node) => node.id === materialId);
  return child?.data.kind === 'material'
    ? (child.data as MaterialNodeData).foldPortDirection
    : undefined;
};
const rootPort = (materialId: string) => {
  const node = st().nodes.find((candidate) => candidate.id === materialId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).externalPort : undefined;
};

reset();
st().mergeMaterialNodes('mat_19', 'mat_34');
const forwardPort = rootPort('mat_19');
check('共享边界合并保留每张系统自己的方向',
  directionIn('grp_29', 'mat_19') === 'input'
  && directionIn('grp_44', 'mat_19') === 'output',
  `A=${directionIn('grp_29', 'mat_19')} B=${directionIn('grp_44', 'mat_19')}`);
check('固定结算从被合并节点迁移到保留的共享根物质',
  forwardPort?.mode === 'pin' && forwardPort.value === -1000,
  `port=${JSON.stringify(forwardPort)}`);
check('合并后删除旧根身份且两张系统都改用新身份',
  !st().nodes.some((node) => node.id === 'mat_34')
  && ((st().nodes.find((node) => node.id === 'grp_29')?.data as FoldNodeData).subgraph.boundaryNodeIds.includes('mat_19'))
  && ((st().nodes.find((node) => node.id === 'grp_44')?.data as FoldNodeData).subgraph.boundaryNodeIds.includes('mat_19')));

reset();
st().mergeMaterialNodes('mat_34', 'mat_19');
const reversePort = rootPort('mat_34');
check('反向拖动得到相同的方向与结算语义',
  directionIn('grp_29', 'mat_34') === 'input'
  && directionIn('grp_44', 'mat_34') === 'output'
  && reversePort?.mode === 'pin'
  && reversePort.value === -1000,
  `A=${directionIn('grp_29', 'mat_34')} B=${directionIn('grp_44', 'mat_34')} port=${JSON.stringify(reversePort)}`);

reset();
st().setExternalPort('mat_19', { mode: 'balance', dir: 'out' });
st().mergeMaterialNodes('mat_19', 'mat_34');
check('两个不同的全画布结算不会被静默挑选其一',
  st().nodes.some((node) => node.id === 'mat_19')
  && st().nodes.some((node) => node.id === 'mat_34')
  && rootPort('mat_19')?.mode === 'balance'
  && rootPort('mat_34')?.mode === 'pin'
  && !!st().notice,
  `notice=${st().notice}`);

if (failures > 0) process.exit(1);
console.log('\n折叠系统共享边界合并回归全部通过 ✅');
