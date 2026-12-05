// 浏览器 Worker 协议回归：预算选项必须送进后台线程，incomplete 回包必须保持画布待求。
import type { Edge } from '@xyflow/react';
import type { AppNode, SolveGraphOptions, SolveGraphResult } from '../store';

const storageValues = new Map<string, string>();
const storage = {
  getItem: (key: string) => storageValues.get(key) ?? null,
  setItem: (key: string, value: string) => { storageValues.set(key, value); },
  removeItem: (key: string) => { storageValues.delete(key); },
  clear: () => storageValues.clear(),
  key: (index: number) => [...storageValues.keys()][index] ?? null,
  get length() { return storageValues.size; },
};

type WorkerRequest = {
  id: number;
  nodes: AppNode[];
  edges: Edge[];
  options?: SolveGraphOptions;
};
type WorkerResponse = { id: number; ok: true; result: SolveGraphResult };
let postedRequest: WorkerRequest | undefined;

class CompletingWorker {
  private messageListener?: (event: MessageEvent<WorkerResponse>) => void;

  addEventListener(type: string, listener: (event: MessageEvent<WorkerResponse>) => void) {
    if (type === 'message') this.messageListener = listener;
  }

  postMessage(request: WorkerRequest) {
    postedRequest = request;
    const result: SolveGraphResult = {
      nodes: [
        ...request.nodes,
        {
          id: 'mat_700',
          type: 'material',
          position: { x: 200, y: 0 },
          data: { kind: 'material', materialId: 'Oxygen' },
        },
      ],
      edges: request.edges,
      balance: [],
      poolBalance: [],
      poolPorts: [],
      solveTrace: { status: 'determined', processes: {}, edges: {} },
      conflict: null,
      diagnostics: [],
      undetermined: [],
      solveIncomplete: {
        reason: 'integer-node-budget',
        exploredNodes: 0,
        nodeBudget: request.options?.maxIntegerSearchNodes ?? 512,
      },
    };
    queueMicrotask(() => this.messageListener?.({
      data: { id: request.id, ok: true, result },
    } as MessageEvent<WorkerResponse>));
  }

  terminate() {}
}

(globalThis as { window?: unknown }).window = { localStorage: storage, setTimeout, clearTimeout };
(globalThis as { localStorage?: unknown }).localStorage = storage;
(globalThis as { Worker?: unknown }).Worker = CompletingWorker;

const { useStore, EMPTY_SOLVER_TRACE } = await import('../store');
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

useStore.setState({
  nodes: [{
    id: 'mat-worker',
    type: 'material',
    position: { x: 0, y: 0 },
    data: { kind: 'material', materialId: 'Water' },
  }],
  edges: [],
  balance: [],
  poolBalance: [],
  poolPorts: [],
  solveTrace: EMPTY_SOLVER_TRACE,
  conflict: null,
  diagnostics: [],
  undetermined: [],
  autoSolve: true,
  solveDirty: true,
  solveStatus: 'idle',
  solveIncomplete: null,
  notice: null,
});

useStore.getState().calculateNow({ maxIntegerSearchNodes: 0 });
check('后台请求期间仍保持 running + 待求',
  useStore.getState().solveStatus === 'running' && useStore.getState().solveDirty);
check('整数搜索节点预算通过 Worker 请求传递', postedRequest?.options?.maxIntegerSearchNodes === 0);

await new Promise<void>((resolve) => setTimeout(resolve, 0));
const completed = useStore.getState();
check('Worker incomplete 回包不会把画布标成已完成',
  completed.solveStatus === 'idle'
  && completed.solveDirty
  && completed.solveIncomplete?.reason === 'integer-node-budget');
check('Worker incomplete 回包不生成冲突或派生数值',
  completed.conflict == null
  && completed.balance.length === 0
  && Object.keys(completed.solveTrace.processes).length === 0);
check('Worker incomplete 会留下明确但可识别的本次提示',
  completed.notice?.startsWith('整数搜索达到 ') === true);
useStore.getState().calculateNow({ maxIntegerSearchNodes: 0 });
check('重新启动后台求解会立即清除上一轮 incomplete 状态和提示',
  useStore.getState().solveStatus === 'running'
  && useStore.getState().solveIncomplete == null
  && useStore.getState().notice == null);
useStore.getState().setAutoSolve(false);
check('运行中关闭自动计算后不会残留上一轮 incomplete 提示',
  useStore.getState().solveStatus === 'idle'
  && useStore.getState().solveDirty
  && useStore.getState().solveIncomplete == null
  && useStore.getState().notice == null);
const nextMaterialId = useStore.getState().addMaterialNode('CarbonDioxide', { x: 400, y: 0 });
check('Worker 新建端口写回后会推进主线程 id 分配器',
  Number(nextMaterialId.match(/_(\d+)$/)?.[1] ?? 0) > 700
  && useStore.getState().nodes.filter((node) => node.id === nextMaterialId).length === 1);

console.log(failures === 0
  ? '\n整数搜索预算 Worker 回归全部通过 ✅'
  : `\n整数搜索预算 Worker 回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
