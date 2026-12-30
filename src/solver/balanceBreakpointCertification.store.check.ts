// 大图认证状态回归：真实多解、数值近似并列、验证未完成不能共用一个黄色解释。
// 夹具由公开测试驱动 API 的源配置构造，不读取用户文件。
import { isDeepStrictEqual } from 'node:util';
import { createSolveGraphRuntime, solveGraph, useStore, type AppNode, type SolveGraphOptions, type SolveGraphResult } from '../store';
import type { ProcessNodeData } from '../types';
import { solveIntMinMax } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { buildPlayerCalculationDocumentForEdge } from '../explain/playerCalculationDocument';
import { localizedIndeterminateReason } from '../i18n/solverStatus';
import {
  balanceBreakpointCertificationCanvas,
  balanceBreakpointCertificationCycleCanvas,
  balanceBreakpointTrueTieCanvas,
} from './fixtures/balanceBreakpointCertification';

const state = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (value: number | undefined, expected: number, tolerance = 1e-7) => (
  value != null && Number.isFinite(value) && Math.abs(value - expected) <= tolerance
);
const processData = (nodes: readonly AppNode[], id: string) => (
  nodes.find((node) => node.id === id)?.data as ProcessNodeData | undefined
);
const sourceSnapshot = () => ({
  nodes: state().nodes.map((node) => node.data.kind === 'process'
    ? {
        id: node.id,
        processId: node.data.processId,
        pinned: node.data.pinned === true,
        count: node.data.pinned ? node.data.count : undefined,
        testDriver: node.data.testDriver,
      }
    : node.data.kind === 'material'
      ? { id: node.id, materialId: node.data.materialId, externalPort: node.data.externalPort }
      : { id: node.id, kind: node.data.kind })
    .sort((left, right) => left.id.localeCompare(right.id)),
  edges: state().edges.map(({ id, source, target }) => ({ id, source, target }))
    .sort((left, right) => left.id.localeCompare(right.id)),
});

for (const branches of [1, 16]) {
  for (const reversed of [false, true]) {
    const label = `${branches} 条支路${reversed ? '逆序' : '正序'}`;
    const document = balanceBreakpointCertificationCanvas(branches);
    if (reversed) {
      document.nodes.reverse();
      document.edges.reverse();
    }
    state().resetCanvas();
    state().setAutoSolve(false);
    state().importCanvas(JSON.stringify(document));
    const before = sourceSnapshot();
    const sourceNodes = structuredClone(state().nodes);
    const sourceEdges = structuredClone(state().edges);
    const projection = storeToLinear(sourceNodes, sourceEdges, { autoSlackOpenEnds: true });
    check(`${label}有效导入完整匿名图，必须用完条件逐节点投影`,
      state().nodes.length === 5 * branches + 1
        && projection.topologyIssues.length === 0
        && projection.graph.mustProcessMaterials?.length === 2 * branches
        && projection.graph.mustProcessMaterials.every(material => projection.graph.strictClosedMaterials?.includes(material))
        && projection.graph.boundaries.every(boundary => boundary.surplusPolicy !== 'all'));

    const core = solveIntMinMax(projection.graph);
    const finish = core.scales.find((scale) => scale.driver === 'finish-0');
    check(`${label}唯一最优量恢复完整认证，不受图规模或节点顺序影响`,
      core.status === 'determined'
        && core.integerSearch?.complete === true
        && core.verification?.complete === true
        && finish?.determined === true
        && near(finish.value, 10)
        && finish.indeterminateReason == null,
      { finish, verification: core.verification });
    check(`${label}唯一最优面的过程、边、净额和 gross 两侧均获得确定结果`,
      core.scales.every((quantity) => quantity.determined && quantity.indeterminateReason == null)
        && core.edges.every((quantity) => quantity.determined && quantity.indeterminateReason == null
          && (!quantity.materialFlow || (quantity.materialFlow.input.determined && quantity.materialFlow.output.determined)))
        && core.externals.every((quantity) => quantity.determined && quantity.indeterminateReason == null),
      { finish, verification: core.verification });

    state().calculateNow({ exactVerification: true });
    const trace = state().solveTrace.processes['finish-0'];
    check(`${label}Store 保留已确定整数与用户固定值，不把未验证传染给硬约束`,
      state().conflict == null
        && state().solveIncomplete == null
        && state().solveTrace.processes.anchor?.determined === true
        && near(state().solveTrace.processes.anchor.actualScale, 1)
        && Array.from({ length: branches }, (_, index) => `route-${index}`).every((id) => (
          state().solveTrace.processes[id]?.determined === true
            && near(state().solveTrace.processes[id].actualScale, 10)
            && processData(state().nodes, id)?.pinned !== true
        ))
        && isDeepStrictEqual(before, sourceSnapshot()),
      { status: state().solveTrace.status, trace, incomplete: state().solveIncomplete });
    check(`${label}Store 发布承接断点供给的10份加工，供给1000全部进入产品`,
      trace?.determined === true
        && near(trace.actualScale, 10)
        && near(processData(state().nodes, 'finish-0')?.count, 10)
        && trace.indeterminateReason == null
        && state().undetermined.length === 0
        && near(state().balance.find((entry) => entry.nodeId === 'cut-0')?.net, 0)
        && near(state().balance.find((entry) => entry.nodeId === 'product-0')?.net, 1000)
        && ['finish-0:edge:0', 'finish-0:edge:1'].every((id) => (
          state().solveTrace.edges[id]?.determined === true
            && near(state().solveTrace.edges[id]?.value, 1000)
        )),
      { trace, nodeReasons: state().solveTrace.nodeReasons, balance: state().balance });

    if (branches === 16 && !reversed) {
      const runtime = createSolveGraphRuntime();
      const cold = solveGraph(sourceNodes, sourceEdges, { exactVerification: true }, runtime);
      const warm = solveGraph(sourceNodes, sourceEdges, { exactVerification: true }, runtime);
      check('完整认证结果可以命中缓存，冷/热求解仍保留同一真实最优面',
        isDeepStrictEqual(cold.solveTrace, warm.solveTrace)
          && isDeepStrictEqual(cold.balance, warm.balance)
          && warm.incrementalSolve?.cacheHits === 1,
        { cold: cold.incrementalSolve, warm: warm.incrementalSolve, trace: warm.solveTrace.processes['finish-0'] });

      state().calculateNow({ maxIntegerSearchNodes: 0, exactVerification: true });
      const incomplete = state().solveIncomplete;
      check('整数预算不足仍单独返回待求，不得误归类为多解或认证失败',
        incomplete?.reason === 'integer-node-budget'
          && incomplete.nodeBudget === 0
          && state().conflict == null
          && state().undetermined.length === 0
          && Object.keys(state().solveTrace.processes).length === 0
          && state().balance.length === 0
          && processData(state().nodes, 'route-0')?.count == null,
        { incomplete: state().solveIncomplete, trace: state().solveTrace, balance: state().balance });
    }
  }
}

// 不可通过硬零压缩的 90 行混合符号环，明确触发认证预算而非整数预算。
// 它数值上仍有最优代表点，但不得把缺失的最优面认证伪装成 0..Infinity 多解。
for (const reversed of [false, true]) {
  const label = `认证预算${reversed ? '逆序' : '正序'}`;
  const document = balanceBreakpointCertificationCycleCanvas();
  if (reversed) {
    document.nodes.reverse();
    document.edges.reverse();
  }
  state().resetCanvas();
  state().setAutoSolve(false);
  state().importCanvas(JSON.stringify(document));
  const sourceNodes = structuredClone(state().nodes);
  const sourceEdges = structuredClone(state().edges);
  const projection = storeToLinear(sourceNodes, sourceEdges, { autoSlackOpenEnds: true });
  const core = solveIntMinMax(projection.graph);
  const unknown = core.scales.filter((scale) => scale.driver.startsWith('leg-'));
  check(`${label}保留验证未完成的事实及原因，不冒称无解、真多解或近似并列`,
    core.status !== 'conflict'
      && core.integerSearch?.complete !== false
      && core.verification?.complete === false
      && core.verification.issues.some((issue) => issue.reason === 'budget' && issue.driverIds.includes('leg-0'))
      && unknown.length === 90
      && unknown.every((scale) => !scale.determined && scale.indeterminateReason === 'verification-incomplete'),
    { verification: core.verification, leg: unknown[0] });
  check(`${label}未验证边及 gross 方向都不带未经认证的最优范围`,
    core.edges.filter((edge) => edge.driver.startsWith('leg-')).every((edge) => (
      !edge.determined
        && edge.indeterminateReason === 'verification-incomplete'
        && edge.range == null
        && (!edge.materialFlow || [edge.materialFlow.input, edge.materialFlow.output].every((side) => (
          side.determined || (side.indeterminateReason === 'verification-incomplete' && side.range == null)
        )))
    ))
      && core.externals.every((entry) => entry.determined || (entry.indeterminateReason === 'verification-incomplete' && entry.range == null)),
    core.edges.find((edge) => edge.driver === 'leg-30'));

  state().calculateNow({ exactVerification: true });
  const trace = state().solveTrace;
  check(`${label}Store 清除未验证代表值，但保留可独立确认的固定 Anchor=1`,
    state().conflict == null
      && state().solveIncomplete == null
      && trace.verification?.complete === false
      && trace.processes.anchor?.determined === true
      && near(trace.processes.anchor.actualScale, 1)
      && near(processData(state().nodes, 'anchor')?.count, 1)
      && ['leg-0', 'leg-89'].every((id) => (
        trace.processes[id]?.determined === false
          && trace.processes[id]?.indeterminateReason === 'verification-incomplete'
          && trace.nodeReasons?.[id] === 'verification-incomplete'
          && trace.processes[id]?.actualScale == null
          && processData(state().nodes, id)?.count == null
      ))
      && state().balance.length === 0,
    { anchor: trace.processes.anchor, leg: trace.processes['leg-0'], balance: state().balance });
  check(`${label}未验证画布连线保持待验证，不残留数值/区间或误写整数耗尽状态`,
    ['leg-0:edge:0', 'leg-89:edge:1'].every((id) => (
      trace.edges[id]?.indeterminateReason === 'verification-incomplete'
        && trace.edges[id]?.value == null
        && trace.edges[id]?.range == null
    )) && state().solveIncomplete == null,
    { edge: trace.edges['leg-0:edge:0'], incomplete: state().solveIncomplete });

  if (!reversed) {
    const runtime = createSolveGraphRuntime();
    const cold = solveGraph(sourceNodes, sourceEdges, { exactVerification: true }, runtime);
    const retry = solveGraph(sourceNodes, sourceEdges, { exactVerification: true }, runtime);
    check('认证未完成结果不进入完成缓存，再次计算重新验证并保持同一解释',
      cold.incrementalSolve?.cacheHits === 0
        && retry.incrementalSolve?.cacheHits === 0
        && retry.incrementalSolve?.cacheMisses === 1
        && runtime.componentCache.size === 0
        && isDeepStrictEqual(cold.solveTrace, retry.solveTrace),
      { cold: cold.incrementalSolve, retry: retry.incrementalSolve, cacheSize: runtime.componentCache.size });
  }
}

for (const reversed of [false, true]) {
  const document = balanceBreakpointTrueTieCanvas();
  if (reversed) {
    document.nodes.reverse();
    document.edges.reverse();
  }
  state().resetCanvas();
  state().setAutoSolve(false);
  state().importCanvas(JSON.stringify(document));
  state().calculateNow({ exactVerification: true });
  const trace = state().solveTrace;
  check(`${reversed ? '逆序' : '正序'}Store 的真实等价路线仍明确标记为多解，并保留可验证区间`,
    trace.status === 'underdetermined'
      && trace.verification?.complete === true
      && ['left', 'right'].every((id) => (
        state().undetermined.includes(id)
          && trace.nodeReasons?.[id] === 'multiple-solutions'
          && trace.processes[id]?.indeterminateReason === 'multiple-solutions'
      ))
      && ['left:edge:1', 'right:edge:1'].every((id) => (
        trace.edges[id]?.indeterminateReason === 'multiple-solutions'
          && near(trace.edges[id]?.range?.min, 0)
          && near(trace.edges[id]?.range?.max, 1000)
      )),
    trace);
}

// 使用真正 Worker 入口及 structuredClone 消息副本，验证状态跨线程仍完整。
type WorkerRequest = {
  id: number;
  nodes: AppNode[];
  edges: ReturnType<typeof balanceBreakpointCertificationCanvas>['edges'];
  options?: SolveGraphOptions;
};
type WorkerResponse =
  | { id: number; ok: true; result: SolveGraphResult }
  | { id: number; ok: false; error: string };
type WorkerListener = (event: MessageEvent<WorkerRequest>) => void;
const workerScope = globalThis as unknown as {
  addEventListener?: (type: string, listener: WorkerListener) => void;
  postMessage?: (response: WorkerResponse) => void;
};
const previousListener = workerScope.addEventListener;
const previousPostMessage = workerScope.postMessage;
let workerListener: WorkerListener | undefined;
const workerResponses: WorkerResponse[] = [];
workerScope.addEventListener = (type, listener) => { if (type === 'message') workerListener = listener; };
workerScope.postMessage = (response) => workerResponses.push(structuredClone(response));
const requestWorker = (request: WorkerRequest) => {
  if (!workerListener) throw new Error('真实 Worker 入口没有注册消息监听器');
  workerListener({ data: structuredClone(request) } as MessageEvent<WorkerRequest>);
  return workerResponses.find((response) => response.id === request.id);
};
try {
  await import('../calculation/worker/solveGraph.worker');
  const cycle = balanceBreakpointCertificationCycleCanvas();
  const first = requestWorker({ id: 1, nodes: cycle.nodes, edges: cycle.edges, options: { exactVerification: true } });
  const second = requestWorker({ id: 2, nodes: cycle.nodes, edges: cycle.edges, options: { exactVerification: true } });
  check('真实 Worker 入口透传 verification-incomplete，重算不会从缓存恢复未经认证的数值',
    first?.ok === true && second?.ok === true
      && first.result.solveIncomplete == null
      && second.result.solveTrace.verification?.complete === false
      && second.result.solveTrace.processes['leg-0']?.indeterminateReason === 'verification-incomplete'
      && second.result.solveTrace.processes['leg-0']?.actualScale == null
      && second.result.balance.length === 0
      && second.result.incrementalSolve?.cacheHits === 0,
    second?.ok ? { trace: second.result.solveTrace.processes['leg-0'], stats: second.result.incrementalSolve } : second);
  const tie = balanceBreakpointTrueTieCanvas();
  const multiple = requestWorker({ id: 3, nodes: tie.nodes, edges: tie.edges, options: { exactVerification: true } });
  check('真实 Worker 入口保留已认证多解，不把 multiple-solutions 换成验证失败',
    multiple?.ok === true
      && multiple.result.solveTrace.verification?.complete === true
      && multiple.result.solveTrace.processes.left?.indeterminateReason === 'multiple-solutions'
      && near(multiple.result.solveTrace.edges['left:edge:1']?.range?.max, 1000),
    multiple?.ok ? multiple.result.solveTrace.processes.left : multiple);
  const integer = balanceBreakpointCertificationCanvas(16);
  const incomplete = requestWorker({
    id: 4,
    nodes: integer.nodes,
    edges: integer.edges,
    options: { maxIntegerSearchNodes: 0, exactVerification: true },
  });
  check('真实 Worker 入口仍将整数耗尽与多解/认证失败分开，且不发布半成品',
    incomplete?.ok === true
      && incomplete.result.solveIncomplete?.reason === 'integer-node-budget'
      && Object.keys(incomplete.result.solveTrace.processes).length === 0
      && incomplete.result.balance.length === 0
      && incomplete.result.undetermined.length === 0,
    incomplete?.ok ? incomplete.result.solveIncomplete : incomplete);
} finally {
  if (previousListener) workerScope.addEventListener = previousListener;
  else delete workerScope.addEventListener;
  if (previousPostMessage) workerScope.postMessage = previousPostMessage;
  else delete workerScope.postMessage;
}

// 解释页面逐量消费求解合同：同一过程中的未知选择不能覆盖已独立认证的边。
state().resetCanvas();
state().setAutoSolve(false);
const oxygenId = state().addMaterialNode('Oxygen', { x: 0, y: 0 });
state().addSourceProcess(oxygenId, 'b:Electrolyzer#0');
const electrolyzer = state().nodes.find((node) => node.data.kind === 'process');
if (!electrolyzer) throw new Error('解释合同回归缺少电解器');
state().setProcessCount(electrolyzer.id, 1);
state().calculateNow();
const oxygenEdge = state().edges.find((edge) => edge.source === electrolyzer.id && edge.target === oxygenId);
if (!oxygenEdge || !state().solveTrace.edges[oxygenEdge.id]?.determined) throw new Error('解释合同回归缺少已认证氧气边');
for (const reason of ['multiple-solutions', 'near-tie', 'verification-incomplete'] as const) {
  // 模拟多配方父过程的选择未定、但某共同产物已经单独认证的合法侧车状态。
  const trace = structuredClone(state().solveTrace);
  trace.processes[electrolyzer.id] = { determined: false, indeterminateReason: reason, recipes: [] };
  const document = buildPlayerCalculationDocumentForEdge(state().nodes, state().edges, { edgeId: oxygenEdge.id }, trace);
  check(`已确定的边不会继承父过程${reason}的未定解释`,
    document.ok && !document.document.caveats.includes(localizedIndeterminateReason(reason)!),
    document.ok ? document.document.caveats : document);
}
const unknownTrace = structuredClone(state().solveTrace);
unknownTrace.processes[electrolyzer.id] = {
  determined: false, indeterminateReason: 'verification-incomplete', recipes: [],
};
unknownTrace.edges[oxygenEdge.id] = {
  determined: false, indeterminateReason: 'verification-incomplete', basis: 'single-recipe',
};
const unknownDocument = buildPlayerCalculationDocumentForEdge(state().nodes, state().edges, { edgeId: oxygenEdge.id }, unknownTrace);
check('边本身未完成认证时说明验证原因，不能把状态改称真实多解',
  unknownDocument.ok
    && unknownDocument.document.caveats.includes(localizedIndeterminateReason('verification-incomplete')!)
    && !unknownDocument.document.caveats.includes(localizedIndeterminateReason('multiple-solutions')!),
  unknownDocument.ok ? unknownDocument.document.caveats : unknownDocument);

state().resetCanvas();
console.log(failures === 0
  ? '\n平衡断点认证状态 Store 回归全部通过 ✅'
  : `\n平衡断点认证状态 Store 回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
