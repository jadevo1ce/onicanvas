import { strict as assert } from 'node:assert';
import type { SolveGraphResult } from '../store';

const page = new EventTarget();
let now = 0;
let latestDelay = 0;
const callbacks = new Map<number, () => void>();
let nextTimer = 0;
const timers = { performance: globalThis.performance, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
Object.assign(globalThis, {
  document: {}, window: page, performance: { now: () => now },
  setTimeout: (callback: () => void, delay: number) => { latestDelay = delay; callbacks.set(++nextTimer, callback); return nextTimer; },
  clearTimeout: (id: number) => { callbacks.delete(id); },
});
const workers: FakeWorker[] = [];
let deny = false;
class FakeWorker {
  terminated = false;
  request?: { id: number };
  listeners = new Map<string, (event: any) => void>();
  constructor() { if (deny) throw new Error('worker denied'); workers.push(this); }
  addEventListener(type: string, callback: (event: any) => void) { this.listeners.set(type, callback); }
  postMessage(request: { id: number }) { this.request = request; }
  terminate() { this.terminated = true; }
  finish(result: unknown = {}, id = this.request!.id) { this.listeners.get('message')?.({ data: { id, ok: true, result } }); }
}
Object.assign(globalThis, { Worker: FakeWorker });
const { solveGraphInWorker, cancelSolveGraphWorker, createSolveGraphChannel, prepareQueuedWorker, releaseQueuedWorker } = await import('../calculation/worker/solveGraphWorkerClient');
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
// Freeze the canvas for longer than the watchdog's entire budget.
// Only active time consumes it. Old replies and timer callbacks must
// not settle the replacement, even when the request id is unchanged.
const hide = () => page.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
const show = () => page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
const options = { exactVerification: true, maxIntegerSearchNodes: 17 };
const pending = solveGraphInWorker([], [], options).catch(error => error);
const old = workers.at(-1)!;
const expired = [...callbacks.values()][0];
options.maxIntegerSearchNodes = 512;
now += 1234;
hide(); hide();
assert(old.terminated);
assert.equal(callbacks.size, 0);
now += 120_000;
show(); show();
const resumed = workers.at(-1)!;
assert.deepEqual(resumed.request, old.request);
assert.deepEqual(resumed.request, { id: old.request!.id, nodes: [], edges: [],
  options: { exactVerification: true, maxIntegerSearchNodes: 17 } });
expired(); old.finish();
assert.equal(latestDelay, 60_000 - 1234);
assert.equal(callbacks.size, 1);
assert(!resumed.terminated);
now += 500;
hide(); now += 120_000; show();
assert.equal(latestDelay, 60_000 - 1734);
[...callbacks.values()][0]();
assert.match((await pending).message, /超时|timed out/);
assert.equal(callbacks.size, 0);

const answered = solveGraphInWorker([], []);
workers.at(-1)!.finish(result);
const unanswered = solveGraphInWorker([], []).catch(error => error);
hide();
deny = true;
show();
deny = false;
assert.equal(await answered, result);
assert.match((await unanswered).message, /worker denied/);
assert.equal(callbacks.size, 0);
hide();
const before = workers.length;
const queued = solveGraphInWorker([], []).catch(error => error);
assert.equal(workers.length, before);
cancelSolveGraphWorker();
const replacement = solveGraphInWorker([], []);
show();
assert.equal((await queued).name, 'SolveGraphWorkerCancelledError');
assert.equal(workers.length, before + 1);
assert.equal(callbacks.size, 1);
workers.at(-1)!.finish(result);
assert.equal(await replacement, result);
assert.equal(callbacks.size, 0);
const pair = [solveGraphInWorker([], []), solveGraphInWorker([], [])];
const last = workers.at(-1)!.request!.id;
const activeCanvas = workers.at(-1)!;
const preview = createSolveGraphChannel();
const trial = preview.solve([], []);
const independent = workers.at(-1)!;
assert(!activeCanvas.terminated);
assert.notEqual(independent, activeCanvas);
hide();
assert.equal(callbacks.size, 1);
assert(!independent.terminated);
show();
const both = workers.at(-1)!;
assert.equal(callbacks.size, 3);
both.finish('second', last);
both.finish('first', last - 1);
independent.finish(result);
assert.deepEqual(await Promise.all(pair), ['first', 'second']);
assert.equal(await trial, result);
assert.equal(callbacks.size, 0);
preview.cancel();

// A preview with no work and a construction failure both leave the
// warm canvas intact. A successful preview retires only the idle Worker.
const fresh = createSolveGraphChannel();
assert(!both.terminated);
deny = true;
assert.throws(() => fresh.solve([], []), /worker denied/);
deny = false;
assert(!both.terminated);
const firstTrial = fresh.solve([], []);
const trialWorker = workers.at(-1)!;
assert(both.terminated);
assert.notEqual(trialWorker, both);
trialWorker.finish(result);
assert.equal(await firstTrial, result);

// New edits can start while the exact preview is still pending. Neither
// late replies nor a follow-up inside the preview own the new canvas.
const afterPreview = solveGraphInWorker([], []);
const restarted = workers.at(-1)!;
assert.notEqual(restarted, both);
assert.notEqual(restarted, trialWorker);
both.finish({ stale: true }, restarted.request!.id);
assert.equal(callbacks.size, 1);
restarted.finish(result);
assert.equal(await afterPreview, result);
const exactTrial = fresh.solve([], [], { exactVerification: true });
assert(!restarted.terminated);
assert.equal(workers.at(-1), restarted);
trialWorker.finish(result);
assert.equal(await exactTrial, result);
fresh.cancel();
assert(trialWorker.terminated);
assert(!restarted.terminated);
assert.equal(callbacks.size, 0);
cancelSolveGraphWorker();

// Another document requests renderer space. Only an idle dispatched
// Worker can be retired. Neither a preload nor a queued message from
// a previous Worker may claim the replacement.
class Peer {
  static deny = false;
  static opened: Peer[] = [];
  closed = false;
  sent: unknown[] = [];
  onmessage?: (e: { data: unknown }) => void;
  constructor(readonly name: string) {
    if (Peer.deny) throw new Error('no BroadcastChannel');
    Peer.opened.push(this);
  }
  postMessage(value: unknown) { this.sent.push(value); }
  close() { this.closed = true; }
  signal(data: unknown = 0) { this.onmessage?.({ data }); }
}
Object.assign(page, { BroadcastChannel: Peer });
prepareQueuedWorker();
assert.equal(Peer.opened.length, 0);
const preloaded = workers.at(-1)!;
const simultaneous = [solveGraphInWorker([], []), solveGraphInWorker([], [])];
const owner = Peer.opened[0];
assert.deepEqual(owner.sent, [0]);
assert.equal(preloaded, workers.at(-1));
const lastId = preloaded.request!.id;
owner.signal();
preloaded.finish('earlier', lastId - 1);
owner.signal();
assert.equal(preloaded.terminated, false);
preloaded.finish('later', lastId);
assert.deepEqual(await Promise.all(simultaneous), ['earlier', 'later']);
owner.signal(1);
assert.equal(preloaded.terminated, false);
owner.signal();
assert.ok(preloaded.terminated && owner.closed);
prepareQueuedWorker();
const ready = workers.at(-1)!;
owner.signal();
assert.ok(!ready.terminated);
releaseQueuedWorker();
assert.ok(ready.terminated);
const restart = solveGraphInWorker([], []);
const next = workers.at(-1)!;
next.finish(result);
assert.equal(await restart, result);
owner.signal();
assert.ok(!next.terminated);
hide();
assert.ok(Peer.opened[1].closed && next.terminated);
show();
Peer.deny = true;
const withoutChannel = solveGraphInWorker([], []);
workers.at(-1)!.finish(result);
assert.equal(await withoutChannel, result);
cancelSolveGraphWorker();
assert.equal(callbacks.size, 0);
Object.assign(globalThis, timers);
console.log('Worker watchdog: hard timeout terminates the worker, retries start fresh, stale responses cannot publish, cancellation clears timers.');
