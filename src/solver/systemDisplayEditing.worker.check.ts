import type { Edge } from '@xyflow/react';
import type { AppNode, SolveGraphResult } from '../store';
import type { FoldNodeData } from '../types';
import { withBuiltinSystemOrigin } from '../data/userSystemTemplates';
import { projectSystemGraph, type SystemSourceNode } from '../systems/systemGraph';
import { solveInputKey } from '../calculation/worker/solveInputKey';

const storage = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
};
const timers = new Map<number, () => void>();
let timerId = 0;
(globalThis as { window?: unknown }).window = {
  localStorage,
  setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId; },
};
(globalThis as { localStorage?: unknown }).localStorage = localStorage;
const originalClearTimeout = globalThis.clearTimeout;
(globalThis as { clearTimeout: unknown }).clearTimeout = (id: number) => { timers.delete(id); };
type Request = { id: number; nodes: SystemSourceNode[]; edges: Edge[] };
const workers: DelayedWorker[] = [];
class DelayedWorker {
  request?: Request;
  terminated = false;
  listeners = new Map<string, (event: any) => void>();
  constructor() { workers.push(this); }
  addEventListener(type: string, callback: (event: any) => void) { this.listeners.set(type, callback); }
  postMessage(request: Request) { this.request = structuredClone(request); }
  terminate() { this.terminated = true; }
  finish() {
    const request = this.request!;
    const view = projectSystemGraph(request);
    const result: SolveGraphResult = {
      nodes: view.nodes as AppNode[], edges: view.edges,
      balance: [], poolBalance: [], poolPorts: [],
      solveTrace: { status: 'determined', processes: {}, edges: {} },
      conflict: null, diagnostics: [], undetermined: [], solveIncomplete: null,
    };
    this.listeners.get('message')?.({ data: { id: request.id, ok: true, result } });
  }
}
(globalThis as { Worker?: unknown }).Worker = DelayedWorker;
const { useStore } = await import('../store');
const state = () => useStore.getState();
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const check = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
  console.log(`✅ ${message}`);
};
const inner: AppNode = {
  id: 'inner', type: 'foldnode', position: { x: 10, y: 10 },
  data: { kind: 'group', name: 'Inner', foldNameMode: 'default', subgraph: {
    nodes: [{ id: 'member', type: 'material', position: { x: 20, y: 20 },
      data: { kind: 'material', materialId: 'Water' } }],
    edges: [], boundaryNodeIds: [],
  } },
};
const outer: AppNode = {
  id: 'outer', type: 'foldnode', position: { x: 0, y: 0 },
  data: withBuiltinSystemOrigin({
    kind: 'group', name: 'Outer', subgraph: { nodes: [inner], edges: [], boundaryNodeIds: [] },
  }, 'steam-turbine-self-cooling'),
};
state().resetCanvas();
useStore.setState({ nodes: [outer], edges: [], autoSolve: true, solveDirty: true });
state().calculateNow();
const worker = workers.at(-1)!;
const originalKey = solveInputKey(state().sourceGraph);
state().renameGroup('outer', 'My outer');
state().renameGroup('inner', 'My inner');
state().setFoldMemberCanvasVisible('outer', 'inner', false);
state().setFoldMemberCanvasVisible('inner', 'member', false);
await flush();
check(!worker.terminated && workers.length === 1 && state().solveStatus === 'running' && timers.size === 0,
  'renaming and hiding nested system summaries preserve the running worker and its cache');
check(solveInputKey(state().sourceGraph) === originalKey, 'system display edits keep the authored calculation key');
worker.finish(); await flush();
const publishedOuter = state().nodes.find((node) => node.id === 'outer')!.data as FoldNodeData;
const publishedInner = publishedOuter.subgraph.nodes.find((node) => node.id === 'inner')!.data as FoldNodeData;
check(state().solveStatus === 'idle' && !state().solveDirty, 'the original calculation can publish normally');
check(publishedOuter.name === 'My outer' && publishedOuter.systemOrigin?.nameMode === 'custom'
  && publishedOuter.canvasHiddenNodeIds?.join(',') === 'inner',
  'publication preserves the current built-in name mode and summary visibility');
check(publishedInner.name === 'My inner' && publishedInner.foldNameMode === 'custom'
  && publishedInner.canvasHiddenNodeIds?.join(',') === 'member',
  'publication preserves nested ordinary system names and summary visibility');
check(workers.length === 1 && !worker.terminated, 'display-only edits leave the reusable worker alive');
state().setAutoSolve(false); state().resetCanvas();
globalThis.clearTimeout = originalClearTimeout;
