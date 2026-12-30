import { strict as assert } from 'node:assert';
import { CANVAS_FILE_FORMAT, CANVAS_FILE_VERSION } from './canvasDocument';
import { CANVAS_PERSIST_KEY } from './canvasStorageKey';
import { getPersistenceStorageFailure } from './storageHealth';
import type { AppNode, SolveGraphResult } from '../store';

// Two same-origin documents share the durable slot. Only the first document's
// timers and workers resume after back/forward navigation.
const records = new Map<string, string>();
const storage = {
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => { records.set(key, value); },
  removeItem: (key: string) => { records.delete(key); },
};
const timers = new Map<number, () => void>();
let timer = 0;
const schedule = (callback: () => void) => { timers.set(++timer, callback); return timer; };
const page = Object.assign(new EventTarget(), { localStorage: storage, setTimeout: schedule });
const transition = (type: string) => page.dispatchEvent(Object.assign(new Event(type), { persisted: true }));
type Request = { id: number; nodes: AppNode[] };
const workers: WorkerFixture[] = [];
class WorkerFixture {
  request!: Request;
  listeners = new Map<string, (event: any) => void>();
  terminated = false;
  constructor() { workers.push(this); }
  addEventListener(type: string, listener: (event: any) => void) { this.listeners.set(type, listener); }
  postMessage(request: Request) { this.request = request; }
  terminate() { this.terminated = true; }
  finish() {
    const { id, nodes } = this.request;
    // Publication may fill defaults in the persisted source in addition
    // to updating the transient status, so comparing equal bytes alone fails.
    const result: SolveGraphResult = {
      nodes: nodes.map(n => ({ ...n, data: { ...n.data, temperature: { mode: 'fixed' as const, valueC: 22 } } })),
      edges: [], balance: [], poolBalance: [], poolPorts: [], diagnostics: [], undetermined: [],
      solveTrace: { status: 'determined', processes: {}, edges: {} }, conflict: null, solveIncomplete: null,
    };
    this.listeners.get('message')!({ data: { id, ok: true, result } });
  }
}
Object.assign(globalThis, { window: page, localStorage: storage, Worker: WorkerFixture,
  clearTimeout: (id: number) => { timers.delete(id); } });
const { useStore } = await import('../store');
const state = useStore.getState;
const saved = () => records.get(CANVAS_PERSIST_KEY)!;
const newer = (id: string) => {
  const value = JSON.parse(saved());
  value.state.nodes[0].id = id;
  const text = JSON.stringify(value);
  records.set(CANVAS_PERSIST_KEY, text);
  return text;
};
const dispatch = () => {
  assert.equal(timers.size, 1);
  const [callback] = timers.values();
  timers.clear();
  callback();
  assert.equal(state().solveStatus, 'running');
  return workers.at(-1)!;
};

await useStore.persist.rehydrate();
assert.equal(saved(), undefined);
const water = state().addMaterialNode('Water', { x: 0, y: 0 });
await Promise.resolve();
const original = saved();
assert.equal(JSON.parse(original).state.nodes[0].id, water);
transition('pagehide');
const fresh = newer('another-document');
const { clearActiveCanvasCache } = await import('./bootstrapCanvasPersistence');
assert.equal(clearActiveCanvasCache(original), false, 'a stale recovery cannot remove a new save');
const peek = await useStore.persist.getOptions().storage?.getItem(CANVAS_PERSIST_KEY);
assert.deepEqual(peek, JSON.parse(fresh), 'inspection must not grant permission to replace the save');
transition('pageshow');
const first = dispatch();
assert.equal(saved(), fresh, 'restored debounce must not overwrite a newer document');
transition('pagehide');
transition('pageshow');
const replacement = workers.at(-1)!;
assert(first.terminated && replacement !== first);
first.finish();
replacement.finish();
await Promise.resolve();
assert.equal(state().solveStatus, 'idle');
assert.equal(state().solveDirty, false);
assert.equal(state().nodes[0].id, water);
state().onNodesChange([{ type: 'select', id: water, selected: true }]);
assert.equal(saved(), fresh, 'late normalization and selection must not overwrite the new source');
assert.equal(getPersistenceStorageFailure(), null, 'no local edit to warn about');

// The other tab undid its edit. This document may safely write again.
records.set(CANVAS_PERSIST_KEY, original);
state().setAutoSolve(false);
const canvas = (id: string) => JSON.stringify({ format: CANVAS_FILE_FORMAT, version: CANVAS_FILE_VERSION,
  nodes: [{ id, type: 'material', position: { x: 0, y: 0 }, data: { kind: 'material', materialId: 'Oxygen' } }],
  edges: [], moduleLabels: {} });
state().importCanvas(canvas('current'));
assert.equal(JSON.parse(saved()).state.nodes[0].id, 'current');
assert.equal(getPersistenceStorageFailure(), null);

// A second page may also clear the slot. Background work must not
// recreate a deleted save or acquire the right to write to a new one.
const beforeClear = saved();
state().calculateNow();
records.delete(CANVAS_PERSIST_KEY);
workers.at(-1)!.finish();
await Promise.resolve();
assert.equal(saved(), undefined);
assert.equal(getPersistenceStorageFailure(), null);
records.set(CANVAS_PERSIST_KEY, beforeClear);

// Another document changes the same slot while this manual calculation runs.
state().calculateNow();
const manual = workers.at(-1)!;
const edited = newer('latest');
manual.listeners.get('error')!({ message: 'worker stopped' });
await Promise.resolve(); await Promise.resolve();
assert.equal(state().solveStatus, 'idle');
assert.equal(saved(), edited);
assert.equal(getPersistenceStorageFailure(), null);
state().importCanvas(canvas('local-import'));
assert.equal(saved(), edited, 'explicit import must not silently replace a conflicting document');
assert.equal(JSON.parse(state().exportCanvas()).nodes[0].id, 'local-import');
assert.equal(getPersistenceStorageFailure()?.reason, 'conflict', 'the user must know the new edit is in memory only');
state().undo();
assert.equal(state().nodes[0].id, 'current');
assert.equal(saved(), edited);
state().redo();
assert.equal(state().nodes[0].id, 'local-import');
assert.equal(saved(), edited);
console.log('Back/forward and late worker replies preserve the current save and conflicting local edits.');
