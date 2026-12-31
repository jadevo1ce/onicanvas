// 独立分量增量缓存集成回归：node --import tsx src/solver/incrementalComponentCache.store.check.ts
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { Edge } from '@xyflow/react';
import {
  createSolveGraphRuntime,
  solveGraph,
  type AppNode,
  type SolveGraphOptions,
  type SolveGraphResult,
} from '../store';
import type { MaterialNodeData } from '../types';
import { strictExecution } from 'rattle-flow-engine';
import { balanceBreakpointCertificationCanvas, balanceBreakpointCertificationCycleCanvas } from './fixtures/balanceBreakpointCertification';

type CanvasFixture = {
  nodes: AppNode[];
  edges: Edge[];
};

type WorkerRequest = {
  id: number;
  nodes: AppNode[];
  edges: Edge[];
  options?: SolveGraphOptions;
};

type WorkerResponse =
  | { id: number; ok: true; result: SolveGraphResult }
  | { id: number; ok: false; error: string };

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};

const withoutIncrementalStats = (result: SolveGraphResult): SolveGraphResult => {
  const copy = structuredClone(result);
  delete copy.incrementalSolve;
  return copy;
};

const fixture = JSON.parse(readFileSync(
  new URL('./fixtures/incremental-two-burgers.canvas.json', import.meta.url),
  'utf8',
)) as CanvasFixture;

// 夹具来自真实画布；先执行一次无缓存求解，模拟导入后端口规范化并把动态端口
// 固定下来。后续每轮都使用上轮发布的 nodes/edges，和真实 Worker 调用方式一致。
const normalized = solveGraph(fixture.nodes, fixture.edges, { maxIntegerSearchNodes: 512 });
check('双汉堡夹具规范化后是可完整发布的健康画布',
  normalized.solveIncomplete == null && normalized.conflict == null,
  { incomplete: normalized.solveIncomplete, conflict: normalized.conflict });

const runtime = createSolveGraphRuntime();
const first = solveGraph(
  normalized.nodes,
  normalized.edges,
  { maxIntegerSearchNodes: 512 },
  runtime,
);
check('首次计算分别求解左右两个分量并写入缓存',
  first.incrementalSolve?.cacheHits === 0
    && first.incrementalSolve.cacheMisses === 2
    && first.incrementalSolve.solvedDriverCount === 38
    && first.incrementalSolve.reusedDriverCount === 0
    && first.incrementalSolve.components.every((component) => component.cache === 'miss'),
  first.incrementalSolve);

const repeated = solveGraph(
  first.nodes,
  first.edges,
  { maxIntegerSearchNodes: 512 },
  runtime,
);
check('输入未变化时左右两个分量全部复用，不再进入求解核心',
  repeated.incrementalSolve?.cacheHits === 2
    && repeated.incrementalSolve.cacheMisses === 0
    && repeated.incrementalSolve.solvedDriverCount === 0
    && repeated.incrementalSolve.reusedDriverCount === 38
    && repeated.incrementalSolve.components.every((component) => component.cache === 'hit'),
  repeated.incrementalSolve);

// 正式版只发布一套认证结果。旧布尔值和缺省调用应共享同一份已通过的回执。
const branch = balanceBreakpointCertificationCanvas(1);
const healthyRuntime = createSolveGraphRuntime();
for (const [exactVerification, hit] of [[false, false], [undefined, true], [true, strictExecution], [true, true], [false, true]] as const) {
  const answer = solveGraph(branch.nodes, branch.edges, { exactVerification }, healthyRuntime);
  check(`兼容参数 ${String(exactVerification)} 的健康分量${hit ? '命中' : '重新求解'}`,
    answer.solveTrace.status === 'determined' && answer.solveTrace.verification?.complete === true
      && answer.incrementalSolve?.cacheHits === Number(hit)
      && answer.incrementalSolve.cacheMisses === Number(!hit),
    answer.incrementalSolve);
}

// 90 行压力环超出认证预算。保留固定锚点，撤下未证实的环流。
// 缺少完整证据时不能写入缓存，下次请求必须重新计算。
const certificationCycle = balanceBreakpointCertificationCycleCanvas();
const numericThenExactRuntime = createSolveGraphRuntime();
const numericBeforeExact = solveGraph(
  certificationCycle.nodes,
  certificationCycle.edges,
  { exactVerification: false },
  numericThenExactRuntime,
);
const exactAfterNumeric = solveGraph(
  certificationCycle.nodes,
  certificationCycle.edges,
  { exactVerification: true },
  numericThenExactRuntime,
);
check('未通过复核的分量不能因切换兼容参数而命中缓存',
  (strictExecution
    ? numericBeforeExact.solveTrace.status === 'underdetermined'
      && numericBeforeExact.solveTrace.verification?.complete === false
      && numericBeforeExact.solveTrace.verification.issues.some(issue => issue.reason === 'budget')
      && numericBeforeExact.solveTrace.processes.anchor?.actualScale === 1
      && numericBeforeExact.solveTrace.processes['leg-0']?.actualScale === undefined
      && numericBeforeExact.conflict == null
    : numericBeforeExact.solveTrace.status === 'determined'
      && numericBeforeExact.solveTrace.verification?.complete === true)
    && numericBeforeExact.incrementalSolve?.cacheHits === 0
    && numericBeforeExact.incrementalSolve?.cacheMisses === 1
    && exactAfterNumeric.solveTrace.status === 'underdetermined'
    && exactAfterNumeric.solveTrace.verification?.complete === false
    && exactAfterNumeric.incrementalSolve?.cacheHits === 0
    && exactAfterNumeric.incrementalSolve.cacheMisses === 1,
  {
    numeric: numericBeforeExact.incrementalSolve,
    exact: exactAfterNumeric.incrementalSolve,
    exactVerification: exactAfterNumeric.solveTrace.verification,
  });

// 反方向使用两分量健康画布，同时比较完整结果和每个分量的预算扣款。
const exactThenNumericRuntime = createSolveGraphRuntime();
const exactBeforeNumeric = solveGraph(
  normalized.nodes,
  normalized.edges,
  { maxIntegerSearchNodes: 512, exactVerification: true },
  exactThenNumericRuntime,
);
const numericAfterExact = solveGraph(
  normalized.nodes,
  normalized.edges,
  { maxIntegerSearchNodes: 512, exactVerification: false },
  exactThenNumericRuntime,
);
check('两分量的完整结果与预算扣款在旧参数切换后保持一致',
  exactBeforeNumeric.solveTrace.status === 'determined'
    && exactBeforeNumeric.solveTrace.verification?.complete === true
    && exactBeforeNumeric.incrementalSolve?.cacheHits === 0
    && exactBeforeNumeric.incrementalSolve.cacheMisses === 2
    && numericAfterExact.solveTrace.status === 'determined'
    && numericAfterExact.solveTrace.verification?.complete === true
    && numericAfterExact.incrementalSolve?.cacheHits === (strictExecution ? 2 : 0)
    && numericAfterExact.incrementalSolve.cacheMisses === (strictExecution ? 0 : 2)
    && (!strictExecution || (
      isDeepStrictEqual(withoutIncrementalStats(exactBeforeNumeric), withoutIncrementalStats(numericAfterExact))
      && isDeepStrictEqual(
        exactBeforeNumeric.incrementalSolve.components.map(c => [c.integerBudgetCost, c.fallbackBudgetCost]),
        numericAfterExact.incrementalSolve.components.map(c => [c.integerBudgetCost, c.fallbackBudgetCost]),
      )
    )),
  {
    exact: exactBeforeNumeric.incrementalSolve,
    numeric: numericAfterExact.incrementalSolve,
  });

const changedLeftNodes = repeated.nodes.map((node) => {
  if (node.id !== 'left-mat_175' || node.data.kind !== 'material') return node;
  const data = node.data as MaterialNodeData;
  if (data.externalPort?.mode !== 'pin') throw new Error('左侧汉堡夹具缺少固定输出');
  return {
    ...node,
    data: {
      ...data,
      externalPort: {
        ...data.externalPort,
        value: data.externalPort.value * 1.5,
      },
    },
  };
});
const changedLeft = solveGraph(
  changedLeftNodes,
  repeated.edges,
  { maxIntegerSearchNodes: 512 },
  runtime,
);
const changedLeftEvent = changedLeft.incrementalSolve?.components.find((component) => (
  component.driverIds.some((driverId) => driverId.startsWith('left-'))
));
const unchangedRightEvent = changedLeft.incrementalSolve?.components.find((component) => (
  component.driverIds.some((driverId) => driverId.startsWith('right-'))
));
check('只修改左侧汉堡需求时，仅左侧重算、右侧完整复用',
  changedLeft.solveIncomplete == null
    && changedLeft.conflict == null
    && changedLeft.incrementalSolve?.cacheHits === 1
    && changedLeft.incrementalSolve.cacheMisses === 1
    && changedLeftEvent?.cache === 'miss'
    && changedLeftEvent.solvedDriverCount === 19
    && unchangedRightEvent?.cache === 'hit'
    && unchangedRightEvent.reusedDriverCount === 19,
  changedLeft.incrementalSolve);

const movedNodes = changedLeft.nodes.map((node) => (
  node.id === 'left-proc_170'
    ? {
        ...node,
        position: {
          x: node.position.x + 137,
          y: node.position.y - 41,
        },
      }
    : node
));
const movedWarm = solveGraph(
  movedNodes,
  changedLeft.edges,
  { maxIntegerSearchNodes: 512 },
  runtime,
);
check('仅移动节点不会改变求解输入，左右两个分量仍全部命中',
  movedWarm.incrementalSolve?.cacheHits === 2
    && movedWarm.incrementalSolve.cacheMisses === 0
    && movedWarm.incrementalSolve.solvedDriverCount === 0
    && movedWarm.incrementalSolve.reusedDriverCount === 38,
  movedWarm.incrementalSolve);

const movedCold = solveGraph(movedNodes, changedLeft.edges, { maxIntegerSearchNodes: 512 });
check('增量复用与全量冷求解的公开结果完全一致',
  isDeepStrictEqual(withoutIncrementalStats(movedWarm), movedCold));

// 用首次冷求解的实际成本设置预算，只给第二分量留下 1 个搜索节点。
// 优先级可改变搜索路径，但命中缓存必须回放同样的成本，不能因缓存而绕过预算。
const firstComponentIntegerCost = first.incrementalSolve?.components[0]?.integerBudgetCost ?? 0;
const lowIntegerBudget = firstComponentIntegerCost + 1;
const lowBudgetWarm = solveGraph(
  repeated.nodes,
  repeated.edges,
  { maxIntegerSearchNodes: lowIntegerBudget },
  runtime,
);
const lowBudgetCold = solveGraph(
  repeated.nodes,
  repeated.edges,
  { maxIntegerSearchNodes: lowIntegerBudget },
);
check('整数缓存命中会回放搜索预算，低预算仍明确返回计算未完成',
  firstComponentIntegerCost > 0
    && lowBudgetWarm.solveIncomplete?.reason === 'integer-node-budget'
    && lowBudgetWarm.solveIncomplete.nodeBudget === lowIntegerBudget
    && lowBudgetWarm.solveIncomplete.exploredNodes === lowIntegerBudget
    && lowBudgetWarm.incrementalSolve?.cacheHits === 1
    && lowBudgetWarm.incrementalSolve.cacheMisses === 1
    && lowBudgetWarm.incrementalSolve.components[0]?.integerBudgetCost === firstComponentIntegerCost
    && lowBudgetWarm.incrementalSolve.components[0]?.cache === 'hit'
    && lowBudgetWarm.incrementalSolve.components[1]?.cache === 'miss',
  { incomplete: lowBudgetWarm.solveIncomplete, stats: lowBudgetWarm.incrementalSolve });
check('低预算下的缓存结果与全量冷求解仍完全一致',
  isDeepStrictEqual(withoutIncrementalStats(lowBudgetWarm), lowBudgetCold));

// 这张图恰好只有一个可检查的断点终点。即使随后找不到需要调整的设备，
// 打开第二阶段时也要有至少一个空闲节点。上面的 +1 可以命中，恰好用完则不能。
const noSpare = { maxIntegerSearchNodes: firstComponentIntegerCost };
const noSpareWarm = solveGraph(repeated.nodes, repeated.edges, noSpare, runtime);
const noSpareCold = solveGraph(repeated.nodes, repeated.edges, noSpare);
check('整数计费刚好用完时，缓存不能跳过断点第二阶段的启动检查',
  noSpareWarm.solveIncomplete?.reason === 'integer-node-budget'
    && noSpareWarm.solveIncomplete.exploredNodes === firstComponentIntegerCost
    && noSpareWarm.incrementalSolve?.components[0]?.cache === 'miss'
    && isDeepStrictEqual(withoutIncrementalStats(noSpareWarm), noSpareCold),
  { incomplete: noSpareWarm.solveIncomplete, stats: noSpareWarm.incrementalSolve });

// 统一断点求解后，此分量消耗 3 个主搜索节点，不再执行外补资格探针。
// 缓存仍须重放主搜索预算，不能用历史结果绕过较小的预算。
const fallbackFixture = JSON.parse(readFileSync(
  new URL('./fixtures/balance-breakpoint-integer-binding-cap.canvas.json', import.meta.url),
  'utf8',
)) as CanvasFixture;
const normalizedFallback = solveGraph(
  fallbackFixture.nodes,
  fallbackFixture.edges,
  { maxIntegerSearchNodes: 512 },
);
const fallbackRuntime = createSolveGraphRuntime();
const fallbackFirst = solveGraph(
  normalizedFallback.nodes,
  normalizedFallback.edges,
  { maxIntegerSearchNodes: 512 },
  fallbackRuntime,
);
const fallbackRepeated = solveGraph(
  fallbackFirst.nodes,
  fallbackFirst.edges,
  { maxIntegerSearchNodes: 512 },
  fallbackRuntime,
);
const fallbackEvent = fallbackRepeated.incrementalSolve?.components[0];
check('断点整数分量重放主搜索成本，外补资格探针成本为零',
  fallbackRepeated.incrementalSolve?.cacheHits === 1
    && fallbackRepeated.incrementalSolve.cacheMisses === 0
    && fallbackEvent?.cache === 'hit'
    && fallbackEvent.integerBudgetCost === 3
    && fallbackEvent.fallbackBudgetCost === 0,
  fallbackRepeated.incrementalSolve);

const fallbackLowBudgetWarm = solveGraph(
  fallbackRepeated.nodes,
  fallbackRepeated.edges,
  { maxIntegerSearchNodes: 2 },
  fallbackRuntime,
);
const fallbackLowBudgetCold = solveGraph(
  fallbackRepeated.nodes,
  fallbackRepeated.edges,
  { maxIntegerSearchNodes: 2 },
);
check('反事实预算不足时拒绝缓存命中，不用已存结果绕过未完成状态',
  fallbackLowBudgetWarm.solveIncomplete?.reason === 'integer-node-budget'
    && fallbackLowBudgetWarm.solveIncomplete.nodeBudget === 2
    && fallbackLowBudgetWarm.solveIncomplete.exploredNodes === 2
    && fallbackLowBudgetWarm.incrementalSolve?.cacheHits === 0
    && fallbackLowBudgetWarm.incrementalSolve.cacheMisses === 1
    && fallbackLowBudgetWarm.incrementalSolve.components[0]?.cache === 'miss',
  { incomplete: fallbackLowBudgetWarm.solveIncomplete, stats: fallbackLowBudgetWarm.incrementalSolve });
check('反事实低预算的温缓存与冷求解公开结果完全一致',
  isDeepStrictEqual(withoutIncrementalStats(fallbackLowBudgetWarm), fallbackLowBudgetCold));

// 真实 Worker 必须持有模块级 runtime；若每个 message 都新建缓存，第二次请求会再次
// 出现两个 miss。用同一模块连续派发两次，验证实际浏览器执行入口而不只测纯函数。
let requestListener: ((event: MessageEvent<WorkerRequest>) => void) | undefined;
const workerResponses: WorkerResponse[] = [];
(globalThis as unknown as {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<WorkerRequest>) => void,
  ) => void;
}).addEventListener = (_type, listener) => { requestListener = listener; };
(globalThis as unknown as {
  postMessage: (response: WorkerResponse) => void;
}).postMessage = (response) => { workerResponses.push(response); };

await import('../calculation/worker/solveGraph.worker');
check('真实 Worker 模块注册 message 入口', !!requestListener);

requestListener?.({
  data: {
    id: 1,
    nodes: normalized.nodes,
    edges: normalized.edges,
    options: { maxIntegerSearchNodes: 512 },
  },
} as MessageEvent<WorkerRequest>);
const workerFirst = workerResponses.find((response) => response.id === 1);
check('真实 Worker 首次请求求解两个分量',
  workerFirst?.ok === true
    && workerFirst.result.incrementalSolve?.cacheHits === 0
    && workerFirst.result.incrementalSolve.cacheMisses === 2,
  workerFirst);

if (workerFirst?.ok) {
  requestListener?.({
    data: {
      id: 2,
      nodes: workerFirst.result.nodes,
      edges: workerFirst.result.edges,
      options: { maxIntegerSearchNodes: 512 },
    },
  } as MessageEvent<WorkerRequest>);
}
const workerSecond = workerResponses.find((response) => response.id === 2);
check('真实 Worker 的缓存跨连续请求存活，第二次完整复用',
  workerSecond?.ok === true
    && workerSecond.result.incrementalSolve?.cacheHits === 2
    && workerSecond.result.incrementalSolve.cacheMisses === 0
    && workerSecond.result.incrementalSolve.solvedDriverCount === 0
    && workerSecond.result.incrementalSolve.reusedDriverCount === 38,
  workerSecond);

console.log(failures === 0
  ? '\n独立分量增量缓存集成回归全部通过 ✅'
  : `\n独立分量增量缓存集成回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
