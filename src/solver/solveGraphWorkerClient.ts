import type { Edge } from '@xyflow/react';
import type { AppNode, SolveGraphOptions, SolveGraphResult } from '../store';
import { systemSourceFromView, type SystemSourceNode } from '../systems/systemGraph';
import { runtimeT } from '../i18n/runtime';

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
  timeout?: ReturnType<typeof setTimeout>;
};

export class SolveGraphWorkerCancelledError extends Error {
  constructor() {
    super('求解任务已取消');
    this.name = 'SolveGraphWorkerCancelledError';
  }
}

let worker: Worker | null = null;
let nextRequestId = 0;
const pending = new Map<number, PendingSolve>();

function rejectPending(error: Error) {
  for (const task of pending.values()) { clearTimeout(task.timeout); task.reject(error); }
  pending.clear();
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
  next.addEventListener('error', (event) => {
    if (worker !== next) return;
    const error = new Error(event.message || '后台求解线程异常');
    rejectPending(error);
    next.terminate();
    if (worker === next) worker = null;
  });
  return next;
}

export function solveGraphInWorker(nodes: AppNode[], edges: Edge[], options?: SolveGraphOptions): Promise<SolveGraphResult> {
  worker ??= createWorker();
  const id = ++nextRequestId;
  return new Promise<SolveGraphResult>((resolve, reject) => {
    const activeWorker = worker!;
    // Native time_limit is not a hard wall-clock bound in Wasm. The main thread
    // can always terminate a stalled solve without blocking editing or publishing
    // a partial point as a completed result. A retry creates a fresh worker.
    const timeout = typeof document === 'undefined' ? undefined : setTimeout(() => {
      if (worker !== activeWorker || !pending.has(id)) return;
      activeWorker.terminate(); worker = null;
      rejectPending(new Error(runtimeT('interaction', 'store.calculationTimedOut', '计算超时，请重试以重新启动求解线程。')));
    }, 60_000);
    pending.set(id, { resolve, reject, timeout });
    const source = systemSourceFromView(nodes, edges);
    const request: SolveRequest = { id, ...source, options };
    try {
      worker!.postMessage(request);
    } catch (error) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function cancelSolveGraphWorker() {
  if (!worker) return;
  worker.terminate();
  worker = null;
  rejectPending(new SolveGraphWorkerCancelledError());
}
