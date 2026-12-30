import { strict as assert } from 'node:assert';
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
const page = new EventTarget();
(globalThis as { window?: unknown }).window = Object.assign(page, { localStorage: storage, setTimeout: schedule });
(globalThis as { localStorage?: unknown }).localStorage = storage;
const originalClearTimeout = globalThis.clearTimeout;
(globalThis as { clearTimeout: unknown }).clearTimeout = (id: number) => { timers.delete(id); };
type Request = { id: number; nodes: AppNode[]; edges: Edge[] };
const workers: DelayedWorker[] = [];
let denyOnce = false;
class DelayedWorker {
  requests: Request[] = [];
  terminated = false;
  listeners = new Map<string, (event: any) => void>();
  constructor() {
    if (denyOnce) { denyOnce = false; throw new Error('startup unavailable'); }
    workers.push(this);
  }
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
// A queued automatic edit can load the module, but must not send a request,
// spend a request id or hold an unused worker if the queue goes away.
const queue = () => {
  state().resetCanvas();
  useStore.setState({ nodes: [material('queued')], edges: [], autoSolve: true, solveDirty: true });
  state().solve();
};
queue();
const unclaimed = workers.at(-1)!;
check('automatic edits can load the worker without dispatch', !unclaimed.terminated
  && unclaimed.requests.length === 0 && timers.size === 1 && state().solveStatus === 'queued');
state().setAutoSolve(false);
check('disabling automatic solving releases the unused worker', unclaimed.terminated && !timers.size);
queue();
const abandoned = workers.at(-1)!;
await flush();
useStore.setState({ solveStatus: 'idle' });
await runQueued();
check('a skipped timer cannot leave a worker resident', abandoned.terminated && abandoned.requests.length === 0);
queue();
const failedLoad = workers.at(-1)!;
let prevented = false;
const beforeNotice = state().notice;
failedLoad.listeners.get('error')?.({ message: 'load failed', preventDefault: () => { prevented = true; } });
check('a failed early load is silent until dispatch', prevented && failedLoad.terminated
  && state().notice === beforeNotice && state().solveStatus === 'queued');
await runQueued();
const retried = workers.at(-1)!;
check('dispatch recreates a failed worker and sends exactly one request', retried !== failedLoad
  && retried.requests.length === 1 && state().solveStatus === 'running');
const retryId = retried.requests[0].id;
retried.finish();
await flush();
denyOnce = true;
queue();
check('a constructor failure still leaves the scheduled request queued', !denyOnce && state().solveStatus === 'queued');
await runQueued();
const afterFailure = workers.at(-1)!;
check('loading and cancelling never consume request ids', afterFailure.requests[0]?.id === retryId + 1);
afterFailure.finish();
await flush();
queue();
const earlyClick = workers.at(-1)!;
state().calculateNow();
await runQueued();
check('manual submission claims the worker without waiting or double dispatch', !earlyClick.terminated
  && workers.at(-1) === earlyClick && earlyClick.requests.length === 1 && !timers.size);
earlyClick.finish();
await flush();

// A restored page keeps its timers and promises, but it need not keep
// a second copy of the solver's Wasm heaps while another page is active.
const hide = () => page.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
const show = () => page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
const restore = () => { hide(); show(); };
page.dispatchEvent(new Event('visibilitychange'));
check('backgrounding a tab keeps its cache', !earlyClick.terminated);
restore();
check('restoring a solved page neither recreates its idle worker nor marks it dirty',
  earlyClick.terminated && workers.at(-1) === earlyClick && state().solveStatus === 'idle'
  && !state().solveDirty && !timers.size);
queue();
const preload = workers.at(-1)!;
restore();
check('a parked edit drops its unclaimed preload but keeps the scheduled request',
  preload.terminated && !preload.requests.length && state().solveStatus === 'queued' && timers.size === 1);
await runQueued();
const running = workers.at(-1)!;
hide();
check('a pending edit keeps its logical request but releases its worker',
  running !== preload && running.terminated && running.requests.length === 1
  && running.requests[0].id === earlyClick.requests[0].id + 1 && state().solveStatus === 'running');
show();
const resumed = workers.at(-1)!;
assert.deepEqual(resumed.requests, running.requests);
running.finish(); running.fail(); await flush();
check('only the restored thread can publish', resumed !== running && !resumed.terminated && state().solveStatus === 'running');
resumed.finish(); await flush();
check('the resumed response publishes once', state().solveStatus === 'idle' && !state().solveDirty);
state().setAutoSolve(false);
state().setExternalPort('queued', { mode: 'pin', value: 7 });
restore();
check('manual mode remains dirty until explicitly requested',
  resumed.terminated && workers.at(-1) === resumed && state().solveStatus === 'idle' && !timers.size && state().solveDirty);
state().calculateNow();
const manual = workers.at(-1)!;
restore();
const retry = workers.at(-1)!;
assert.deepEqual(retry.requests, manual.requests);
manual.fail(); await flush();
check('a late error from the released worker cannot cancel a manual solve',
  manual.terminated && !retry.terminated && retry.requests.length === 1 && state().solveStatus === 'running');
retry.finish(); await flush();
check('restored manual work publishes once', !state().autoSolve && !state().solveDirty && state().solveStatus === 'idle');
queue();
await runQueued();
const replaced = workers.at(-1)!;
hide();
state().setAutoSolve(false);
show();
replaced.finish(); await flush();
check('explicit cancellation while parked prevents replay and publication',
  replaced.terminated && workers.at(-1) === replaced && state().solveStatus === 'idle' && state().solveDirty);
state().resetCanvas();
globalThis.clearTimeout = originalClearTimeout;
console.log('Continuous editing worker checks passed.');
