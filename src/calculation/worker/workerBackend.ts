import type { SystemSourceNode } from '../../systems/systemGraph';
import { prepareFlowEngine } from 'rattle-flow-engine';

let ready: Promise<void> | undefined;

// Send presence only. The bounded wait affects the very first solve, and
// a late reply can still retire idle instances before the next request.
function announceWorker(): Promise<void> {
  if (!('DedicatedWorkerGlobalScope' in globalThis) || typeof BroadcastChannel !== 'function')
    return Promise.resolve();
  try {
    const channel = new BroadcastChannel('flow:worker-pool:v1');
    return new Promise(resolve => {
      const done = setTimeout(resolve, 16);
      channel.onmessage = event => {
        if (event.data !== 0 && event.data !== 1) return;
        prepareFlowEngine({ sharedRenderer: true });
        if (event.data === 0) channel.postMessage(1);
        clearTimeout(done);
        resolve();
      };
      try { channel.postMessage(0); }
      catch { channel.close(); clearTimeout(done); resolve(); }
    });
  } catch { return Promise.resolve(); }
}

/** Set up the worker's Rattle frame once. Failed kernels cannot register another backend. */
export function prepareNumericProbeSolver(_nodes: readonly SystemSourceNode[]): Promise<void> {
  if (!ready) {
    prepareFlowEngine();
    ready = announceWorker();
  }
  return ready;
}
