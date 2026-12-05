// A completed Heat inverse solve changes Water output into Steam. Transport and
// system views must preserve that derived topology, not resurrect the old port.
import type { Edge } from '@xyflow/react';
import { canvasMaterialFlowSummary } from '../components/balanceSummary';
import { CANVAS_FILE_FORMAT, CANVAS_FILE_VERSION, decodeCanvasDocument } from '../persistence/canvasDocument';
import { compileSystemGraph, systemSourceFromView, type SystemSourceGraph } from '../systems/systemGraph';
import { solveGraph, useStore, type AppNode } from '../store';
import type { MaterialNodeData } from '../types';

const st = () => useStore.getState();
const channel = 'thermal-topology';
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-7;
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`);
};
const materialOf = (nodes: readonly AppNode[], id: string): MaterialNodeData | undefined => {
  const node = nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'material' ? node.data : undefined;
};

function fixture(transportViews: 0 | 1 | 2, folded: boolean) {
  st().resetCanvas();
  st().setAutoSolve(false);
  const water = st().addMaterialNode('Water', { x: 0, y: 0 });
  st().setMaterialTemperature(water, { mode: 'fixed', valueC: 20 });
  const process = st().addBareDriver(water, 'custom:TemperatureChange#heat', 'dest')!;
  st().setTemperatureChangeConfig(process, {
    materialId: 'Water', fromC: 20, toCMode: 'fromHeat', heatSide: 'input',
  });
  const heat = st().edges.find((edge) => (
    edge.target === process && materialOf(st().nodes, edge.source)?.materialId === 'Heat'
  ))!.source;
  const oldOutputEdge = st().edges.find((edge) => (
    edge.source === process && materialOf(st().nodes, edge.target)?.materialId === 'Water'
  ))!;
  st().setExternalPort(water, { mode: 'pin', value: -1000 });
  st().setProcessCount(process, 1000); // Inverse-temperature fixture has a declared flow.
  st().setExternalPort(heat, { mode: 'pin', value: -600 });
  const waterViews = [water];
  if (transportViews > 0) st().setMaterialTransport(water, { channel, role: 'withdraw' });
  if (transportViews > 1) {
    const other = st().addMaterialNode('Water', { x: 1200, y: 400 });
    st().setMaterialTransport(other, { channel, role: 'deposit' });
    st().setExternalPort(water, null);
    st().setExternalPort(other, { mode: 'pin', value: -1000 });
    waterViews.push(other);
  }
  let groupId: string | undefined;
  if (folded) {
    const members = new Set([water, heat, process, oldOutputEdge.target]);
    useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: members.has(node.id) })) });
    groupId = st().foldSelection('逆推温度系统') ?? undefined;
    if (!groupId) throw new Error('thermal topology fixture did not fold');
  }
  return {
    nodes: st().nodes, edges: st().edges,
    process, waterViews, groupId,
    oldOutput: oldOutputEdge.target, oldOutputEdge: oldOutputEdge.id,
  };
}

const sourceOwners = (graph: SystemSourceGraph, nodeId: string, path: string[] = []): string[][] => graph.nodes.flatMap((node) => [
  ...(node.id === nodeId ? [path] : []),
  ...(node.data.kind === 'system' ? sourceOwners(node.data.implementation, nodeId, [...path, node.id]) : []),
]);

for (const folded of [false, true]) {
  for (const transportViews of [0, 1, 2] as const) {
    const label = `${folded ? '折叠系统' : '普通图'} / ${transportViews === 0 ? '无运输基准' : `${transportViews}个运输端点`}`;
    const input = fixture(transportViews, folded);
    const solved = solveGraph(input.nodes, input.edges);
    const source = systemSourceFromView(solved.nodes, solved.edges);
    const flat = compileSystemGraph(source);
    const nodeById = new Map(flat.nodes.map((node) => [node.id, node]));
    const edgeIds = new Set(flat.edges.map((edge) => edge.id));
    const outputs = flat.edges.filter((edge) => edge.source === input.process);
    const steamOutputs = outputs.filter((edge) => materialOf(flat.nodes, edge.target)?.materialId === 'Steam');
    const steam = steamOutputs[0]?.target;
    const details = {
      status: solved.solveTrace.status,
      conflict: solved.conflict,
      outputs: outputs.map((edge) => ({ edge: edge.id, node: edge.target, material: materialOf(flat.nodes, edge.target)?.materialId })),
      balance: solved.balance.map((entry) => [entry.nodeId, entry.materialId, entry.net]),
    };
    check(`${label}：热反推完整且无冲突`, solved.solveTrace.status === 'determined'
      && solved.solveTrace.verification?.complete === true && solved.conflict == null, details);
    check(`${label}：返回真实Steam输出并移除旧Water输出边`, steamOutputs.length === 1
      && !outputs.some((edge) => materialOf(flat.nodes, edge.target)?.materialId === 'Water')
      && !edgeIds.has(input.oldOutputEdge), details);
    check(`${label}：新增Steam实体保留且旧孤立Water实体不复活`, steam != null
      && !nodeById.has(input.oldOutput) && sourceOwners(source, steam).length === 1, details);
    const missingTraceEdges = Object.keys(solved.solveTrace.edges).filter((id) => !edgeIds.has(id));
    const missingBalanceNodes = solved.balance.filter((entry) => !nodeById.has(entry.nodeId));
    check(`${label}：真实边、凭证和账本引用的实体一致`,
      flat.edges.every((edge) => nodeById.has(edge.source) && nodeById.has(edge.target))
      && missingTraceEdges.length === 0 && missingBalanceNodes.length === 0,
      { missingTraceEdges, missingBalanceNodes });
    const summary = canvasMaterialFlowSummary(solved.nodes, solved.balance);
    check(`${label}：画布汇总只计一份水和蒸汽`,
      near(summary.find((entry) => entry.materialId === 'Water')?.net, -1000)
      && near(summary.find((entry) => entry.materialId === 'Heat')?.net, -600)
      && near(summary.find((entry) => entry.materialId === 'Steam')?.net, 1000), summary);
    if (transportViews > 0) {
      check(`${label}：运输端点方向保留，固定供给只在本地计一份`, input.waterViews.every((id, index) => {
        const data = materialOf(flat.nodes, id);
        return data?.transport?.channel === channel && data.transport.role === (index === 0 ? 'withdraw' : 'deposit');
      }) && input.waterViews.filter((id) => {
        const port = materialOf(flat.nodes, id)?.externalPort;
        return port?.mode === 'pin' && port.value === -1000;
      }).length === 1);
    }
    if (input.groupId) {
      const group = source.nodes.find((node) => node.id === input.groupId);
      const implementation = group?.data.kind === 'system' ? group.data.implementation : undefined;
      // The original output was public: its replacement is owned by the parent
      // scope and referenced by this system's output binding, exactly once.
      check(`${label}：新增输出归属父层并由原系统公开，旧端口被移除`, steam != null
        && sourceOwners(source, steam).length === 1 && sourceOwners(source, steam)[0].length === 0
        && implementation?.nodes.some((node) => node.id === input.process) === true
        && implementation.ports.some((port) => port.materialNodeId === steam)
        && !implementation.ports.some((port) => port.materialNodeId === input.oldOutput),
        { ports: implementation?.ports, owners: steam ? sourceOwners(source, steam) : [] });
    }
    let decoded: ReturnType<typeof decodeCanvasDocument> | undefined;
    let decodeError: string | undefined;
    try {
      decoded = decodeCanvasDocument(JSON.stringify({
        format: CANVAS_FILE_FORMAT, version: CANVAS_FILE_VERSION, ...source, moduleLabels: {},
      }));
    } catch (error) { decodeError = String(error); }
    check(`${label}：新拓扑能够再次按当前系统源图存档载入`, decoded != null && (() => {
      const restored = compileSystemGraph(systemSourceFromView(decoded.nodes as AppNode[], decoded.edges as Edge[]));
      return restored.edges.some((edge) => edge.source === input.process
        && materialOf(restored.nodes, edge.target)?.materialId === 'Steam');
    })(), decodeError ?? details);
  }
}

// The UI folds raw drivers, so wrap the already folded fixture in a declared
// outer source system. Its ports explicitly forward the same parent materials;
// import validates this legal two-level graph before any solve runs.
{
  const input = fixture(2, true);
  const innerId = input.groupId!;
  const existingSource = st().sourceGraph;
  const innerSource = existingSource.nodes.find((node) => node.id === innerId)!;
  if (innerSource.data.kind !== 'system') throw new Error('nested thermal topology fixture has no inner system');
  const outerId = `outer-thermal-${innerId}`;
  const nestedSource: SystemSourceGraph = {
    nodes: [...existingSource.nodes.filter((node) => node.id !== innerId), {
      id: outerId, type: 'system', position: { x: 500, y: 0 },
      data: { kind: 'system', name: '外层热学系统', implementation: {
        nodes: [innerSource], edges: [],
        ports: innerSource.data.implementation.ports.map((port) => ({ ...port, id: `outer:${port.id}` })),
      } },
    }],
    edges: existingSource.edges,
  };
  st().importCanvas(JSON.stringify({
    format: CANVAS_FILE_FORMAT, version: CANVAS_FILE_VERSION, ...nestedSource, moduleLabels: {},
  }));
  const solved = solveGraph(st().nodes, st().edges);
  const source = systemSourceFromView(solved.nodes, solved.edges);
  const flat = compileSystemGraph(source);
  const steamEdge = flat.edges.find((edge) => edge.source === input.process
    && materialOf(flat.nodes, edge.target)?.materialId === 'Steam');
  const outer = source.nodes.find((node) => node.id === outerId);
  const outerGraph = outer?.data.kind === 'system' ? outer.data.implementation : undefined;
  const inner = outerGraph?.nodes.find((node) => node.id === innerId);
  const innerGraph = inner?.data.kind === 'system' ? inner.data.implementation : undefined;
  const steam = steamEdge?.target;
  check('两层嵌套运输：真实过程仍归最内系统且热反推完整',
    solved.solveTrace.status === 'determined' && solved.solveTrace.verification?.complete === true
    && solved.conflict == null
    && JSON.stringify(sourceOwners(source, input.process)) === JSON.stringify([[outerId, innerId]]));
  check('两层嵌套运输：新增Steam只有根层一个实体，每一层端口均引用它', steam != null
    && JSON.stringify(sourceOwners(source, steam)) === '[[]]'
    && outerGraph?.ports.filter((port) => port.materialNodeId === steam).length === 1
    && innerGraph?.ports.filter((port) => port.materialNodeId === steam).length === 1,
    { steam, owners: steam ? sourceOwners(source, steam) : [], outer: outerGraph?.ports, inner: innerGraph?.ports });
  check('两层嵌套运输：新产出实边只属于最内过程所在系统', steamEdge != null
    && innerGraph?.edges.filter((edge) => edge.id === steamEdge.id).length === 1
    && !outerGraph?.edges.some((edge) => edge.id === steamEdge.id)
    && !source.edges.some((edge) => edge.id === steamEdge.id));
  check('两层嵌套运输：旧Water实体、实边和逐层端口全部移除',
    sourceOwners(source, input.oldOutput).length === 0
    && !flat.edges.some((edge) => edge.id === input.oldOutputEdge)
    && !outerGraph?.ports.some((port) => port.materialNodeId === input.oldOutput)
    && !innerGraph?.ports.some((port) => port.materialNodeId === input.oldOutput));
  const edgeIds = new Set(flat.edges.map((edge) => edge.id));
  const nodeIds = new Set(flat.nodes.map((node) => node.id));
  check('两层嵌套运输：返回连线、凭证和账本仍引用完整拓扑',
    flat.edges.every((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
    && Object.keys(solved.solveTrace.edges).every((id) => edgeIds.has(id))
    && solved.balance.every((entry) => nodeIds.has(entry.nodeId)));

  // Exercise the real store import/export boundary, then solve the restored
  // source again; merely validating a constructed graph would miss hydration.
  st().importCanvas(JSON.stringify({
    format: CANVAS_FILE_FORMAT, version: CANVAS_FILE_VERSION, ...source, moduleLabels: {},
  }));
  const exported = st().exportCanvas();
  st().resetCanvas();
  st().importCanvas(exported);
  st().calculateNow();
  const reopened = st().sourceGraph;
  const reopenedFlat = compileSystemGraph(reopened);
  const reopenedSteamEdge = reopenedFlat.edges.find((edge) => edge.source === input.process
    && materialOf(reopenedFlat.nodes, edge.target)?.materialId === 'Steam');
  const reopenedOuter = reopened.nodes.find((node) => node.id === outerId);
  const reopenedOuterGraph = reopenedOuter?.data.kind === 'system' ? reopenedOuter.data.implementation : undefined;
  const reopenedInner = reopenedOuterGraph?.nodes.find((node) => node.id === innerId);
  const reopenedInnerGraph = reopenedInner?.data.kind === 'system' ? reopenedInner.data.implementation : undefined;
  check('两层嵌套运输：实际导出、重导入和重算保留完整逐层关系',
    st().solveTrace.verification?.complete === true && st().conflict == null && reopenedSteamEdge != null
    && JSON.stringify(sourceOwners(reopened, reopenedSteamEdge.target)) === '[[]]'
    && reopenedOuterGraph?.ports.some((port) => port.materialNodeId === reopenedSteamEdge.target) === true
    && reopenedInnerGraph?.ports.some((port) => port.materialNodeId === reopenedSteamEdge.target) === true
    && reopenedInnerGraph.edges.some((edge) => edge.id === reopenedSteamEdge.id)
    && near(canvasMaterialFlowSummary(st().nodes, st().balance).find((entry) => entry.materialId === 'Steam')?.net, 1000)
    && input.waterViews.every((id) => materialOf(reopenedFlat.nodes, id)?.transport?.channel === channel));
}

console.log(failures === 0 ? '\n运输热反推拓扑全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
