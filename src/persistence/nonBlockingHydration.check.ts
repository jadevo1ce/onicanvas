import { CANVAS_PERSIST_KEY } from './canvasStorageKey';
// 浏览器 hydrate 不得在“正在校验画布数据”阶段同步执行完整求解。
// 用不回包的 Worker 夹具验证：源图恢复后 hydrate 已结束，求解保持 running，等待后台结果。

const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
  clear: () => values.clear(),
  key: (index: number) => [...values.keys()][index] ?? null,
  get length() { return values.size; },
};

let postedRequests = 0;
let terminatedWorkers = 0;
class PendingWorker {
  addEventListener() {}
  postMessage() { postedRequests += 1; }
  terminate() { terminatedWorkers += 1; }
}

(globalThis as { window?: unknown }).window = {
  localStorage: storage,
  setTimeout,
  clearTimeout,
};
(globalThis as { localStorage?: unknown }).localStorage = storage;
(globalThis as { Worker?: unknown }).Worker = PendingWorker;

const { useStore } = await import('../store');

let failures = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};

useStore.getState().setAutoSolve(false);
useStore.getState().addMaterialNode('Water', { x: 0, y: 0 });
const persisted = JSON.parse(values.get(CANVAS_PERSIST_KEY)!) as {
  state: { autoSolve?: boolean };
};
persisted.state.autoSolve = true;

useStore.setState({
  nodes: [],
  edges: [],
  balance: [],
  solveDirty: false,
  solveStatus: 'idle',
});
values.set(CANVAS_PERSIST_KEY, JSON.stringify(persisted));
await useStore.persist.rehydrate();

const restored = useStore.getState();
check('hydrate 在 Worker 未回包时仍能完成', useStore.persist.hasHydrated());
check('hydrate 已恢复可渲染源图', restored.nodes.length === 1);
check('自动求解已交给 Worker', postedRequests === 1 && restored.solveStatus === 'running');
check('后台结果返回前保持待求', restored.solveDirty && restored.balance.length === 0);

let invalidImportRejected = false;
try {
  restored.importCanvas('{');
} catch {
  invalidImportRejected = true;
}
check('失败导入不会取消当前后台任务', invalidImportRejected
  && useStore.getState().solveStatus === 'running'
  && terminatedWorkers === 0);

restored.setAutoSolve(false);
check('关闭自动计算可终止启动任务', terminatedWorkers === 1 && useStore.getState().solveStatus === 'idle');

console.log(failures === 0 ? '\n非阻塞启动恢复全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
