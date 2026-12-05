import { strict as assert } from 'node:assert';
import type { SolveGraphResult } from '../store';

const callbacks = new Map<number, () => void>();
let nextTimer = 0;
const timers = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
Object.assign(globalThis, {
  document: {},
  setTimeout: (callback: () => void) => { callbacks.set(++nextTimer, callback); return nextTimer; },
  clearTimeout: (id: number) => { callbacks.delete(id); },
});
const workers: FakeWorker[] = [];
class FakeWorker {
  terminated = false;
  request?: { id: number };
  listeners = new Map<string, (event: any) => void>();
  constructor() { workers.push(this); }
  addEventListener(type: string, callback: (event: any) => void) { this.listeners.set(type, callback); }
  postMessage(request: { id: number }) { this.request = request; }
  terminate() { this.terminated = true; }
  finish(result: unknown = {}) { this.listeners.get('message')?.({ data: { id: this.request!.id, ok: true, result } }); }
}
Object.assign(globalThis, { Worker: FakeWorker });
const { solveGraphInWorker, cancelSolveGraphWorker } = await import('./solveGraphWorkerClient');
const stalled = solveGraphInWorker([], []).then(() => { throw new Error('Stalled point was published'); }, error => error);
const first = workers[0];
assert.equal(callbacks.size, 1);
[...callbacks.values()][0]();
assert.match((await stalled).message, /超时|timed out/);
assert.equal(first.terminated, true);
assert.equal(callbacks.size, 0);
const retried = solveGraphInWorker([], []);
assert.equal(workers.length, 2);
first.finish({ obsolete: true });
const result = { marker: 'fresh' } as unknown as SolveGraphResult;
workers[1].finish(result);
assert.equal(await retried, result);
assert.equal(callbacks.size, 0);
const cancelled = solveGraphInWorker([], []).catch(error => error);
cancelSolveGraphWorker();
assert.equal((await cancelled).name, 'SolveGraphWorkerCancelledError');
assert.equal(callbacks.size, 0);
Object.assign(globalThis, timers);
console.log('Worker watchdog: hard timeout terminates the worker, retries start fresh, stale responses cannot publish, cancellation clears timers.');
