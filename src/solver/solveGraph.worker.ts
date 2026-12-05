import { prepareNumericProbeSolver } from './loadHighsProbe';
import type { Edge } from '@xyflow/react';
import { projectSystemGraph, type SystemSourceNode } from '../systems/systemGraph';
import {
  createSolveGraphRuntime,
  solveGraph,
  type AppNode,
  type SolveGraphOptions,
  type SolveGraphResult,
} from '../store';

type SolveRequest = {
  id: number;
  nodes: SystemSourceNode[];
  edges: Edge[];
  options?: SolveGraphOptions;
};

type SolveResponse =
  | { id: number; ok: true; result: SolveGraphResult }
  | { id: number; ok: false; error: string };

type WorkerScope = {
  addEventListener: (type: 'message', listener: (event: MessageEvent<SolveRequest>) => void) => void;
  postMessage: (response: SolveResponse) => void;
};

const scope = globalThis as unknown as WorkerScope;
// 普通编辑复用同一个 Worker，因此运行时缓存会跨连续计算保留；取消、导入或重置
// 会终止 Worker，缓存随线程一起清空，不会跨画布泄漏。
const solveRuntime = createSolveGraphRuntime();

const solveRequest = (event: MessageEvent<SolveRequest>) => {
  const { id, nodes, edges, options } = event.data;
  try {
    const view = projectSystemGraph({ nodes, edges });
    scope.postMessage({ id, ok: true, result: solveGraph(view.nodes as AppNode[], view.edges, options, solveRuntime) });
  } catch (error) {
    scope.postMessage({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

scope.addEventListener('message', (event) => {
  // Node-based protocol checks keep their synchronous dispatcher; browser requests
  // wait for the same native backend for every graph size.
  const ready = !('WorkerGlobalScope' in globalThis) || event.data.options?.exactVerification === true
    ? undefined : prepareNumericProbeSolver(event.data.nodes);
  if (ready) void ready.then(() => solveRequest(event));
  else solveRequest(event);
});
