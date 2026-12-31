import type { Edge } from '@xyflow/react';
import type { AppNode, SolveGraphOptions, SolveGraphResult } from '../../store';
import { systemSourceFromView, type SystemSourceNode } from '../../systems/systemGraph';
import { runtimeT } from '../../i18n/runtime';

type SolveRequest = {
  id: number;
  nodes: SystemSourceNode[];
  edges: Edge[];
  options?: SolveGraphOptions;
};

type SolveResponse =
  | { id: number; ok: true; result: SolveGraphResult }
  | { id: number; ok: false; error: string };

type PendingSolve = {
  resolve: (result: SolveGraphResult) => void;
  reject: (error: Error) => void;
  request?: SolveRequest;
  remaining: number;
  started?: number;
  timeout?: ReturnType<typeof setTimeout>;
};

export class SolveGraphWorkerCancelledError extends Error {
  constructor() {
    super('求解任务已取消');
    this.name = 'SolveGraphWorkerCancelledError';
  }
}

/** A preview has its own cache, cancellation and watchdog. A timed-out
 * trial must never terminate the user's main canvas calculation. */
export function createSolveGraphChannel() {
  return createChannel(false, canvasChannel.releaseIdleWorker);
}

function createChannel(canvas: boolean, onOpen?: () => void) {
  const canPark = canvas && typeof window !== 'undefined' && typeof window.addEventListener === 'function'
    && typeof structuredClone === 'function';
  let parked = false;
  let worker: Worker | null = null;
  let prepared: Worker | null = null;
  let nextRequestId = 0;
  let presence: BroadcastChannel | undefined;
  const pending = new Map<number, PendingSolve>();

  function rejectPending(error: Error) {
    for (const task of pending.values()) { clearTimeout(task.timeout); task.reject(error); }
    pending.clear();
  }

  // A second tab can share the first tab's renderer. Dropping references to
  // Wasm memories in an idle Worker does not release its reservations until
  // that Worker collects. Retire the idle Worker itself before the new one
  // fills its pool. Announce once per real dispatching Worker, never for a
  // preload. No canvas data, user identifiers or commands cross tabs.
  function announce(active: Worker) {
    if (presence || typeof window === 'undefined' || typeof window.BroadcastChannel !== 'function') return;
    try {
      presence = new window.BroadcastChannel('flow:worker-demand:v1');
      presence.onmessage = event => {
        if (event.data === 0 && active === worker) releaseIdleWorker();
      };
      presence.postMessage(0);
    } catch {
      presence?.close();
      presence = undefined;
    }
  }

  function retireActiveWorker() {
    presence?.close();
    presence = undefined;
    worker?.terminate();
    worker = null;
  }

  function createWorker(): Worker {
    const next = new Worker(new URL('./solveGraph.worker.ts', import.meta.url), { type: 'module' });
    next.addEventListener('message', (event: MessageEvent<SolveResponse>) => {
      if (worker !== next) return;
      const task = pending.get(event.data.id);
      if (!task) return;
      clearTimeout(task.timeout);
      pending.delete(event.data.id);
      if (event.data.ok) task.resolve(event.data.result);
      else task.reject(new Error(event.data.error));
    });
    const fail = (message?: string) => {
      if (prepared === next) return releaseQueuedWorker();
      if (worker !== next) return;
      retireActiveWorker();
      rejectPending(new Error(message || '后台求解线程异常'));
    };
    next.addEventListener('error', (event) => {
      if (prepared === next) event.preventDefault?.();
      fail(event.message);
    });
    next.addEventListener('messageerror', () => fail());
    return next;
  }

  // Start only the module load during an existing automatic edit timer.
  // No request, graph snapshot, deadline or solver budget exists yet.
  function prepareQueuedWorker() {
    if (parked || worker || prepared) return;
    try {
      prepared = createWorker();
    } catch {
      // Dispatch will attempt normal construction and report any failure.
    }
  }

  function releaseQueuedWorker() {
    const next = prepared;
    prepared = null;
    next?.terminate();
  }

  function dispatch(id: number, task: PendingSolve) {
    const active = worker;
    if (!active || !task.request) return;
    if (typeof document !== 'undefined') {
      // Keep the original watchdog's active-time limit across page restores.
      const expire = () => {
        if (worker !== active || pending.get(id) !== task) return;
        retireActiveWorker();
        rejectPending(new Error(runtimeT('interaction', 'store.calculationTimedOut', '计算超时，请重试以重新启动求解线程。')));
      };
      if (task.remaining <= 0) return expire();
      task.started = performance.now();
      task.timeout = setTimeout(expire, task.remaining);
    }
    try {
      active.postMessage(task.request);
      announce(active);
      if (!canPark) task.request = undefined;
    } catch (error) {
      clearTimeout(task.timeout);
      pending.delete(id);
      task.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  function solveGraphInWorker(nodes: AppNode[], edges: Edge[], options?: SolveGraphOptions): Promise<SolveGraphResult> {
    if (!parked && !worker) {
      worker = prepared ?? createWorker();
      onOpen?.();
    }
    prepared = null;
    const id = ++nextRequestId;
    return new Promise<SolveGraphResult>((resolve, reject) => {
      const task: PendingSolve = { resolve, reject, remaining: 60_000 };
      pending.set(id, task);
      try {
        const request: SolveRequest = { id, ...systemSourceFromView(nodes, edges), options };
        // Keep exactly the message sent, even if the caller mutates its inputs.
        task.request = canPark ? structuredClone(request) : request;
      } catch (error) {
        pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      if (pending.has(id)) dispatch(id, task);
    });
  }

  // A preview and a populated canvas Worker can exhaust the renderer's
  // Wasm address space before the preview constructs its first instance.
  // A new preview or a peer Worker may retire only an idle instance.
  // Keep unanswered requests, parked deadlines and queued preloads intact.
  function releaseIdleWorker() {
    if (!worker || pending.size || parked) return;
    retireActiveWorker();
  }

  function cancelSolveGraphWorker() {
    releaseQueuedWorker();
    if (!worker && !pending.size) return;
    retireActiveWorker();
    rejectPending(new SolveGraphWorkerCancelledError());
  }

  // A cached page can share its renderer with the next one. Release its
  // Wasm heaps and retain only unanswered requests. A normal background
  // tab, an explicit cancellation and a preview have separate lifetimes.
  if (canPark) {
    window.addEventListener('pagehide', event => {
      if (!event.persisted || parked) return;
      parked = true;
      releaseQueuedWorker();
      retireActiveWorker();
      const now = performance.now();
      for (const task of pending.values()) {
        clearTimeout(task.timeout);
        if (task.started !== undefined) task.remaining -= now - task.started;
      }
    });
    window.addEventListener('pageshow', event => {
      if (!event.persisted || !parked) return;
      parked = false;
      if (!pending.size) return;
      try {
        worker = createWorker();
      } catch (error) {
        rejectPending(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      for (const [id, task] of pending) dispatch(id, task);
    });
  }
  return { solve: solveGraphInWorker, cancel: cancelSolveGraphWorker, prepareQueuedWorker, releaseQueuedWorker, releaseIdleWorker };
}

const canvasChannel = createChannel(true);
export const {
  solve: solveGraphInWorker, cancel: cancelSolveGraphWorker, prepareQueuedWorker, releaseQueuedWorker,
} = canvasChannel;
