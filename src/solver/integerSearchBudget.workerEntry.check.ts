// Worker 入口回归：真实 solveGraph.worker 派发必须把节点预算传给 solveGraph，而不只测试 client 请求形状。
import type { Edge } from '@xyflow/react';
import { EMPTY_SOLVER_TRACE, useStore, type AppNode, type SolveGraphOptions, type SolveGraphResult } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
useStore.setState({
  nodes: [],
  edges: [],
  balance: [],
  poolBalance: [],
  poolPorts: [],
  solveTrace: EMPTY_SOLVER_TRACE,
  conflict: null,
  diagnostics: [],
  undetermined: [],
  autoSolve: false,
  solveDirty: false,
  solveStatus: 'idle',
  solveIncomplete: null,
});

const dewPalmId = st().addProcessNode('p:DewPalm', { x: 0, y: 0 });
st().setPlantConfig(dewPalmId, { wild: false, mutation: null });
const palmWood = st().nodes.find((node) => (
  node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === 'PalmWood'
))!;
st().setExternalPort(palmWood.id, { mode: 'pin', value: 200 });

type Request = { id: number; nodes: AppNode[]; edges: Edge[]; options?: SolveGraphOptions };
type Response = { id: number; ok: true; result: SolveGraphResult } | { id: number; ok: false; error: string };
let requestListener: ((event: MessageEvent<Request>) => void) | undefined;
const responses: Response[] = [];
(globalThis as unknown as {
  addEventListener: (type: 'message', listener: (event: MessageEvent<Request>) => void) => void;
}).addEventListener = (_type, listener) => { requestListener = listener; };
(globalThis as unknown as { postMessage: (response: Response) => void }).postMessage = (response) => { responses.push(response); };

await import('../calculation/worker/solveGraph.worker');

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
check('真实 Worker 模块注册 message 入口', !!requestListener);

requestListener?.({
  data: { id: 1, nodes: st().nodes, edges: st().edges, options: { maxIntegerSearchNodes: 0 } },
} as MessageEvent<Request>);
const incompleteResponse = responses.find((response) => response.id === 1);
check('Worker 入口把 0 节点预算传入并返回 incomplete 元数据',
  incompleteResponse?.ok === true
  && incompleteResponse.result.solveIncomplete?.nodeBudget === 0
  && incompleteResponse.result.solveIncomplete.exploredNodes === 0,
  incompleteResponse);
const incompleteProcess = incompleteResponse?.ok
  ? incompleteResponse.result.nodes.find((node) => node.id === dewPalmId)?.data as ProcessNodeData | undefined
  : undefined;
check('真实 Worker 回包不包含连续松弛台数或平衡',
  incompleteProcess?.count == null
  && incompleteResponse?.ok === true
  && incompleteResponse.result.balance.length === 0);

requestListener?.({
  data: { id: 2, nodes: st().nodes, edges: st().edges, options: { maxIntegerSearchNodes: 512 } },
} as MessageEvent<Request>);
const completeResponse = responses.find((response) => response.id === 2);
const completeProcess = completeResponse?.ok
  ? completeResponse.result.nodes.find((node) => node.id === dewPalmId)?.data as ProcessNodeData | undefined
  : undefined;
check('相同 Worker 入口在足额预算下返回完整 2 株结果',
  completeResponse?.ok === true
  && completeResponse.result.solveIncomplete == null
  && completeProcess?.count === 2,
  completeResponse);

// 真实 Worker 的模块级 idCounter 与主线程隔离。用一组未经过 store 分配器的高位节点占满
// mat_1..mat_512；旧实现会在 fromHeat 恢复 Water 端口时撞上其中一个已有 id。
const inverseWater = st().addMaterialNode('Water', { x: 600, y: 0 });
const inverseProcess = st().addBareDriver(inverseWater, 'custom:TemperatureChange#heat', 'dest');
if (!inverseProcess) throw new Error('failed to add worker inverse temperature process');
st().setTemperatureChangeConfig(inverseProcess, {
  materialId: 'Water',
  fromC: 20,
  toC: 200,
  heatSide: 'input',
});
const materialIdOf = (nodes: AppNode[], nodeId: string) => {
  const node = nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const manualSteamOutput = st().edges.find((edge) => (
  edge.source === inverseProcess && materialIdOf(st().nodes, edge.target) === 'Steam'
));
useStore.setState({
  nodes: st().nodes.map((node) => (
    node.id === inverseProcess && node.data.kind === 'process'
      ? {
          ...node,
          data: {
            ...node.data,
            temperatureChange: {
              ...(node.data as ProcessNodeData).temperatureChange,
              toC: 200,
              toCMode: 'fromHeat' as const,
            },
          },
        }
      : node
  )),
});
const occupiedIds = new Set(st().nodes.map((node) => node.id));
const collisionSentinels: AppNode[] = [];
for (let index = 1; index <= 512; index++) {
  const id = `mat_${index}`;
  if (occupiedIds.has(id)) continue;
  collisionSentinels.push({
    id,
    type: 'material',
    position: { x: 2000 + index, y: 0 },
    data: { kind: 'material', materialId: 'Oxygen' },
  });
}
const isolatedWorkerNodes = [...st().nodes, ...collisionSentinels];
requestListener?.({
  data: {
    id: 3,
    nodes: isolatedWorkerNodes,
    edges: st().edges,
    options: { maxIntegerSearchNodes: 0 },
  },
} as MessageEvent<Request>);
const isolatedResponse = responses.find((response) => response.id === 3);
const isolatedNodes = isolatedResponse?.ok ? isolatedResponse.result.nodes : [];
const isolatedEdges = isolatedResponse?.ok ? isolatedResponse.result.edges : [];
const isolatedNodeIds = isolatedNodes.map((node) => node.id);
const isolatedNodeIdSet = new Set(isolatedNodeIds);
const restoredWaterOutput = isolatedEdges.find((edge) => (
  edge.source === inverseProcess && materialIdOf(isolatedNodes, edge.target) === 'Water'
));
check('Worker 求解入口会先越过输入图 id，再重建待求 Water 端口',
  !!manualSteamOutput
  && isolatedResponse?.ok === true
  && isolatedResponse.result.solveIncomplete?.reason === 'integer-node-budget'
  && isolatedNodeIds.length === isolatedNodeIdSet.size
  && !!restoredWaterOutput
  && Number(restoredWaterOutput.target.match(/_(\d+)$/)?.[1] ?? 0) > 512,
  {
    manualSteamOutput,
    restoredWaterOutput,
    duplicateCount: isolatedNodeIds.length - isolatedNodeIdSet.size,
  });
check('Worker 动态端口重建后全部边仍指向唯一存在的节点',
  isolatedEdges.every((edge) => isolatedNodeIdSet.has(edge.source) && isolatedNodeIdSet.has(edge.target)));

console.log(failures === 0
  ? '\n整数搜索预算 Worker 入口回归全部通过 ✅'
  : `\n整数搜索预算 Worker 入口回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
