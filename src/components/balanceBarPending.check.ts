// 自动求解排队/取消后仍可能保留旧账本；实际渲染不能把它当作当前物质汇总。
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Edge } from '@xyflow/react';
import { BalanceBar } from './BalanceBar';
import { selectionBalanceScope } from './balanceScope';
import { flowLabel, nameOf } from '../data/database';
import { TEST_DRIVER_PROCESS_ID } from '../data/testNodes';
import { i18n, initializeI18n } from '../i18n';
import { useStore, type AppNode, type SolveGraphOptions } from '../store';
import type { SystemSourceGraph } from '../systems/systemGraph';
import { storeToLinear } from '../calculation/integration/store-bridge';
import type { MaterialTransport } from '../types';

await initializeI18n();
await i18n.changeLanguage('en');

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const st = () => useStore.getState();
const near = (value: number | undefined, expected: number) => value != null && Math.abs(value - expected) < 1e-8;
const BLUE = '#3f8fd8', RED = '#e85f5c';
const material = (id: string, materialId: string, transport?: MaterialTransport): AppNode => ({
  id, type: 'material', position: { x: 0, y: 0 },
  data: { kind: 'material', materialId, ...(transport ? { transport } : {}) },
});
const consumer = (id: string, discrete = false): AppNode => ({
  id, type: 'process', position: { x: 300, y: 0 },
  data: {
    kind: 'process', processId: TEST_DRIVER_PROCESS_ID,
    ...(discrete ? {} : { pinned: true, count: 1 }),
    testDriver: {
      schemaVersion: 1, name: id, discrete,
      ports: [{ id: 'in', direction: 'input', amount: 600 }, { id: 'out', direction: 'output', amount: 600 }],
    },
  },
});
const edge = (id: string, source: string, target: string, port: string): Edge => ({
  id, source, target, type: 'rate', data: { rate: 1000, continuous: true, testPort: { id: port } },
});
const sourceOnly = (discrete = false): { nodes: AppNode[]; edges: Edge[] } => {
  const product = material('product', 'Diamond');
  if (discrete && product.data.kind === 'material') product.data.externalPort = { mode: 'pin', value: 1000 };
  return {
    nodes: [material('draw', 'Water', { channel: BLUE, role: 'withdraw' }),
      material('empty-send', 'Water'), product, consumer('consumer', discrete)],
    edges: [edge('in', 'draw', 'consumer', 'in'), edge('out', 'consumer', 'product', 'out')],
  };
};
const load = (graph: ReturnType<typeof sourceOnly>) => {
  st().resetCanvas();
  st().setAutoSolve(false);
  useStore.setState(graph);
};
const selectConsumer = (selected: boolean) => st().onNodesChange([
  { id: 'consumer', type: 'select', selected }, { id: 'draw', type: 'select', selected },
]);

// Zustand SSR 使用 initial snapshot；将实际公开操作生成的状态传给组件，并同步恢复。
const renderCurrent = () => {
  const initial = useStore.getInitialState();
  const keys = ['tool', 'balance', 'poolBalance', 'nodes', 'edges', 'solveTrace',
    'solveDirty', 'solveStatus', 'solveIncomplete'] as const;
  const saved = Object.fromEntries(keys.map((key) => [key, initial[key]]));
  const current = st();
  Object.assign(initial, Object.fromEntries(keys.map((key) => [key, current[key]])));
  try { return renderToStaticMarkup(createElement(BalanceBar)); }
  finally { Object.assign(initial, saved); }
};
const showsMaterial = (html: string, materialId: string, value: number) => (
  html.includes(`title="${nameOf(materialId)} ${flowLabel(materialId, value)}"`)
);
const hasMaterialItems = (html: string) => /class="[^"]*\boni-balance-item\b/.test(html);
const checkBothScopesHidden = (phase: string) => {
  selectConsumer(false);
  check(`${phase}：全画布不显示旧物质输入或输出`, !hasMaterialItems(renderCurrent()));
  selectConsumer(true);
  const scope = selectionBalanceScope(st().nodes, st().edges, st().solveTrace);
  const html = renderCurrent();
  check(`${phase}：选区也不显示旧物质流量，但保留选区标记`,
    scope.active && html.includes('oni-balance-scope') && !hasMaterialItems(html));
};

load(sourceOnly());
st().calculateNow();
check('真实无送入池先完成求解，已认证自动输入1000',
  st().solveTrace.verification?.complete === true && !st().solveDirty
  && st().poolBalance[0]?.autoInput?.determined === true
  && near(st().poolBalance[0]?.autoInput?.value, 1000));
const completeCanvas = renderCurrent();
check('完整结果在全画布显示水输入和钻石输出',
  showsMaterial(completeCanvas, 'Water', 1000) && showsMaterial(completeCanvas, 'Diamond', 1000));
selectConsumer(true);
const completeSelection = renderCurrent();
check('完整结果在真实选区按已求边流量显示输入输出',
  selectionBalanceScope(st().nodes, st().edges, st().solveTrace).active
  && showsMaterial(completeSelection, 'Water', 1000) && showsMaterial(completeSelection, 'Diamond', 1000));
selectConsumer(false);
st().setAutoSolve(true);

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
let queuedTimers = 0;
// 排队时可先加载模块。区分未收到请求的预加载实例和实际执行求解的实例。
type Request = SystemSourceGraph & { id: number; options?: SolveGraphOptions };
const workers: PendingWorker[] = [];
class PendingWorker {
  readonly requests: Request[] = [];
  terminations = 0;
  constructor() { workers.push(this); }
  addEventListener() {}
  postMessage(request: Request) { this.requests.push(structuredClone(request)); }
  terminate() { this.terminations++; }
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {
  // 只拦截调度，不伪造求解状态；状态均由 setMaterialTransport/calculateNow 更新。
  setTimeout: () => { queuedTimers++; return 987654321; },
} });
Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: PendingWorker });
try {
  st().setMaterialTransport('empty-send', { channel: BLUE, role: 'deposit' });
  const closed = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
  check('添加零流量送入端后实际进入排队，当前池已关闭但旧autoInput仍在内存',
    queuedTimers === 1 && st().solveStatus === 'queued' && st().solveDirty
    && closed.strictClosedMaterials?.length === 1
    && !closed.boundaries.some((boundary) => boundary.material.startsWith('pool:'))
    && near(st().poolBalance[0]?.autoInput?.value, 1000));
  const prepared = workers[0];
  check('排队时只预加载一个Worker，尚未发出求解请求',
    workers.length === 1 && prepared.requests.length === 0 && prepared.terminations === 0);
  checkBothScopesHidden('自动求解排队');
  check('门禁确实遮蔽仍保留的选区流量，没有依赖清空旧trace才通过',
    selectionBalanceScope(st().nodes, st().edges, st().solveTrace).flowEntries.length === 2);

  st().setAutoSolve(false);
  check('排队时关闭自动模式，状态回到idle但仍待求且旧账本未清空',
    !st().autoSolve && st().solveStatus === 'idle' && st().solveDirty
    && near(st().poolBalance[0]?.autoInput?.value, 1000));
  check('取消排队只释放预加载实例，不触发求解',
    workers.length === 1 && prepared.requests.length === 0 && prepared.terminations === 1);
  checkBothScopesHidden('取消排队后待求');

  st().setAutoSolve(true);
  const running = workers[1], request = running?.requests[0];
  const sent = request?.nodes.find(node => node.id === 'empty-send')?.data;
  check('重新启用自动模式实际发出Worker请求并进入running',
    workers.length === 2 && running !== prepared && running.terminations === 0
    && prepared.requests.length === 0 && running.requests.length === 1 && request.id === 1
    && st().solveStatus === 'running' && st().solveDirty);
  check('首次请求包含关闭池的送入端，沿用默认整数预算',
    sent?.kind === 'material' && sent.transport?.role === 'deposit' && sent.transport.channel === BLUE
    && request.options?.maxIntegerSearchNodes === undefined);
  checkBothScopesHidden('后台运行中');
  st().setAutoSolve(true);
  st().calculateNow({ maxIntegerSearchNodes: 0 });
  check('运行时重复启用自动模式或手动计算不会重复派发或替换当前请求',
    workers.length === 2 && running.requests.length === 1 && running.requests[0] === request
    && running.terminations === 0 && st().solveStatus === 'running' && st().solveDirty);
  st().setAutoSolve(false);
  check('取消运行会终止Worker，旧物质汇总仍被待求状态遮蔽',
    workers.length === 2 && prepared.terminations === 1 && prepared.requests.length === 0
    && running.terminations === 1 && running.requests.length === 1
    && !st().autoSolve && st().solveStatus === 'idle' && st().solveDirty
    && near(st().poolBalance[0]?.autoInput?.value, 1000) && !hasMaterialItems(renderCurrent()));
  checkBothScopesHidden('取消运行后待求');
} finally {
  st().setAutoSolve(false);
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalWorker) Object.defineProperty(globalThis, 'Worker', originalWorker);
  else Reflect.deleteProperty(globalThis, 'Worker');
}

selectConsumer(false);
st().setMaterialTransport('empty-send', null);
st().calculateNow();
check('取消送入并重新完成计算后，物质汇总恢复显示',
  !st().solveDirty && st().solveStatus === 'idle' && showsMaterial(renderCurrent(), 'Water', 1000));

load(sourceOnly(true));
st().calculateNow({ maxIntegerSearchNodes: 0 });
check('真实整数预算耗尽不显示尚未完成的物质汇总',
  st().solveIncomplete?.reason === 'integer-node-budget' && !hasMaterialItems(renderCurrent()));

const partial = sourceOnly();
partial.nodes.push(material('bad-send', 'Water', { channel: RED, role: 'deposit' }),
  material('bad-draw', 'Water', { channel: RED, role: 'withdraw' }), material('bad-product', 'Diamond'), consumer('bad-consumer'));
partial.edges.push(edge('bad-in', 'bad-draw', 'bad-consumer', 'in'), edge('bad-out', 'bad-consumer', 'bad-product', 'out'));
load(partial);
st().calculateNow();
check('独立红池冲突时，完成求解的健康蓝池输入仍显示',
  st().conflict != null && !st().solveDirty && st().solveStatus === 'idle'
  && showsMaterial(renderCurrent(), 'Water', 1000));
// UI 独立检查整体认证标志：它不能替代已经由 solver 局部发布的健康账本。
useStore.setState({ solveTrace: { ...st().solveTrace, verification: {
  complete: false, issues: [{ reason: 'budget', driverIds: ['bad-consumer'], materialIds: ['bad-draw'] }],
} } });
check('全局验证未完成不额外隐藏已发布的健康物质账本', showsMaterial(renderCurrent(), 'Water', 1000));

st().resetCanvas();
st().setAutoSolve(true);
if (failures) throw new Error(`${failures} balance bar pending checks failed`);
console.log('\n顶部物质汇总待求门禁回归全部通过 ✅');
