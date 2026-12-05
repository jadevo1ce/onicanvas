import type { AppNode, SolveGraphResult } from '../store';
import type { Edge } from '@xyflow/react';
import { CANVAS_FILE_VERSION } from '../persistence/canvasDocument';

const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};
const timers = new Map<number, () => void>();
let timerId = 0;
const schedule = (callback: () => void) => { timers.set(++timerId, callback); return timerId; };
(globalThis as { window?: unknown }).window = { localStorage: storage, setTimeout: schedule };
(globalThis as { localStorage?: unknown }).localStorage = storage;
const originalClearTimeout = globalThis.clearTimeout;
(globalThis as { clearTimeout: unknown }).clearTimeout = (id: number) => { timers.delete(id); };
type Request = { id: number; nodes: AppNode[]; edges: Edge[] };
const workers: DelayedWorker[] = [];
class DelayedWorker {
  requests: Request[] = [];
  terminated = false;
  listeners = new Map<string, (event: any) => void>();
  constructor() { workers.push(this); }
  addEventListener(type: string, listener: (event: any) => void) { this.listeners.set(type, listener); }
  postMessage(request: Request) { this.requests.push(request); }
  terminate() { this.terminated = true; }
  finish(request = this.requests.at(-1)!) {
    const result: SolveGraphResult = {
      nodes: request.nodes, edges: request.edges, balance: [], poolBalance: [], poolPorts: [],
      solveTrace: { status: 'determined', processes: {}, edges: {} },
      conflict: null, diagnostics: [], undetermined: [], solveIncomplete: null,
    };
    this.listeners.get('message')?.({ data: { id: request.id, ok: true, result } });
  }
  fail() { this.listeners.get('error')?.({ message: 'obsolete worker error' }); }
}
(globalThis as { Worker?: unknown }).Worker = DelayedWorker;
const { useStore } = await import('../store');
const state = () => useStore.getState();
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const runQueued = async () => {
  await flush();
  const pending = [...timers.values()]; timers.clear();
  for (const callback of pending) callback();
  await flush();
};
function check(label: string, condition: unknown): asserts condition {
  if (!condition) throw new Error(label);
  console.log(`✅ ${label}`);
}
const material = (id: string): AppNode => ({
  id, type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Water' },
});
state().resetCanvas();
useStore.setState({ nodes: [material('water')], edges: [], autoSolve: true, solveDirty: true });
state().calculateNow();
const first = workers.at(-1)!;
check('first calculation starts', state().solveStatus === 'running');
state().setExternalPort('water', { mode: 'pin', value: 10 });
check('editing while running cancels the obsolete worker and queues the latest graph', first.terminated && state().solveStatus === 'queued');
state().setExternalPort('water', { mode: 'pin', value: 20 });
await runQueued();
const second = workers.at(-1)!;
const secondRequest = second.requests.at(-1)!;
check('rapid edits become one latest request', workers.length === 2 && secondRequest.nodes[0].data.kind === 'material'
  && secondRequest.nodes[0].data.externalPort?.mode === 'pin' && secondRequest.nodes[0].data.externalPort.value === 20);
first.finish(); first.fail(); await flush();
check('late replies and errors cannot settle the newest request', state().solveStatus === 'running' && !second.terminated && state().notice == null);
state().onNodesChange([{ type: 'position', id: 'water', position: { x: 321, y: 45 } }, { type: 'select', id: 'water', selected: true }]);
check('moving and selecting keep the current calculation', !second.terminated && state().solveStatus === 'running');
second.finish(); await flush();
check('publication preserves latest position and selection', state().solveStatus === 'idle' && !state().solveDirty
  && state().nodes[0].position.x === 321 && state().nodes[0].selected);
state().setMaterialSurplusPolicy('water', 'hold');
await runQueued();
check('an idle worker is reused so component caches survive ordinary edits', workers.length === 2 && second.requests.length === 2);
state().deleteCanvasElements(['water'], []);
await runQueued();
const deletion = workers.at(-1)!;
second.finish(); await flush();
check('late result cannot resurrect a deleted node', state().nodes.length === 0);
deletion.finish(); await flush();
const newId = state().addMaterialNode('Oxygen', { x: 50, y: 10 });
await runQueued();
const addition = workers.at(-1)!;
check('adding a bare material schedules a fresh calculation', state().solveStatus === 'running'
  && addition.requests.at(-1)!.nodes.some((node) => node.id === newId));
state().importCanvas(JSON.stringify({ format: 'oni-canvas', version: CANVAS_FILE_VERSION,
  nodes: [material('imported')], edges: [], moduleLabels: {} }));
const imported = workers.at(-1)!;
addition.finish(); addition.fail(); await flush();
check('import while running cancels the old graph', state().nodes.length === 1 && state().nodes[0].id === 'imported' && state().solveStatus === 'running');
imported.finish(); await flush();
state().calculateNow();
const beforeUndo = imported.requests.at(-1)!;
state().undo();
check('undo remains available during calculation', imported.terminated && !state().nodes.some((node) => node.id === 'imported'));
imported.finish(beforeUndo); await flush();
check('stale result cannot undo the user undo', !state().nodes.some((node) => node.id === 'imported'));
const afterUndo = workers.at(-1)!;
afterUndo.finish(); await flush();
state().calculateNow();
const guarded = workers.at(-1)!;
useStore.setState({ nodes: [material('low-level-replacement')], edges: [] });
guarded.finish(); await flush();
check('input signature also rejects changes through the low-level store API', state().nodes[0].id === 'low-level-replacement' && state().solveDirty);
state().setAutoSolve(false);
state().resetCanvas();
globalThis.clearTimeout = originalClearTimeout;
console.log('Continuous editing worker checks passed.');
