// 纯名称测试物质/驱动 store、求解与存档回归：node --import tsx src/solver/customTestNodes.store.check.ts
import type { Edge } from '@xyflow/react';
import { flowDisplayValue, flowToGs } from '../data/database';
import type { TestPortEdgeData } from '../data/testNodes';
import { findNodeDeep, useStore, type AppNode } from '../store';
import type { FoldNodeData, MaterialNodeData, ProcessNodeData, TestDriverPort } from '../types';
import { isMeaningfulEdgePriority } from '../priorityRules';
import { storeToLinear } from '../calculation/integration/store-bridge';

const st = () => useStore.getState();
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};

const reset = (autoSolve = true) => {
  st().resetCanvas();
  st().setAutoSolve(autoSolve);
  useStore.setState({ historyPast: [], historyFuture: [] });
};
const node = (nodeId: string): AppNode | undefined => findNodeDeep(st().nodes, nodeId);
const processData = (nodeId: string): ProcessNodeData | undefined => {
  const data = node(nodeId)?.data;
  return data?.kind === 'process' ? data as ProcessNodeData : undefined;
};
const materialData = (nodeId: string): MaterialNodeData | undefined => {
  const data = node(nodeId)?.data;
  return data?.kind === 'material' ? data as MaterialNodeData : undefined;
};
const testPortId = (edge: Edge | undefined): string | undefined => (
  (edge?.data as Partial<TestPortEdgeData> | undefined)?.testPort?.id
);
const portEdge = (processNodeId: string, portId: string): Edge | undefined => (
  st().edges.find((edge) => (
    testPortId(edge) === portId
    && (edge.source === processNodeId || edge.target === processNodeId)
  ))
);
const materialNodeIdForPort = (processNodeId: string, portId: string): string | undefined => {
  const edge = portEdge(processNodeId, portId);
  if (!edge) return undefined;
  return edge.source === processNodeId ? edge.target : edge.source;
};
const portsOf = (processNodeId: string): TestDriverPort[] => (
  processData(processNodeId)?.testDriver?.ports ?? []
);
const portOf = (processNodeId: string, direction: 'input' | 'output'): TestDriverPort | undefined => (
  portsOf(processNodeId).find((port) => port.direction === direction)
);
const displayNet = (materialNodeId: string): number | undefined => {
  const materialId = materialData(materialNodeId)?.materialId;
  const balance = st().balance.find((entry) => entry.nodeId === materialNodeId);
  return balance ? flowDisplayValue(materialId, balance.net) : undefined;
};
const sortedIds = (values: readonly { id: string }[]) => values.map(({ id }) => id).sort();
const edgeShape = (edge: Edge) => ({
  id: edge.id,
  source: edge.source,
  target: edge.target,
  portId: testPortId(edge),
});

// ---------------------------------------------------------------------------
// 独立测试物质：name 仅是显示字段，materialId 才是稳定求解身份。
// ---------------------------------------------------------------------------
reset();
const standaloneA = st().addTestMaterialNode({ x: 0, y: 0 });
const standaloneB = st().addTestMaterialNode({ x: 200, y: 0 });
const standaloneMaterialId = materialData(standaloneA)?.materialId;
st().setTestMaterialName(standaloneA, '  原料   A  ');
check('独立测试物质拥有互不相同的稳定 materialId',
  !!standaloneMaterialId
  && standaloneMaterialId !== materialData(standaloneB)?.materialId
  && standaloneMaterialId.includes(standaloneA));
check('测试物质改名只规范化显示名称，不改变节点或 materialId',
  node(standaloneA)?.id === standaloneA
  && materialData(standaloneA)?.testMaterial?.name === '原料 A'
  && materialData(standaloneA)?.materialId === standaloneMaterialId);

// ---------------------------------------------------------------------------
// 默认驱动必须生成真正的一入一出边；配置 2A -> 3B 后参与普通求解。
// ---------------------------------------------------------------------------
reset();
const driverId = st().addTestDriverNode({ x: 320, y: 160 });
const initialInputPort = portOf(driverId, 'input');
const initialOutputPort = portOf(driverId, 'output');
if (!initialInputPort || !initialOutputPort) throw new Error('测试驱动缺少默认输入/输出端口');
const inputPortId = initialInputPort.id;
const outputPortId = initialOutputPort.id;
const inputNodeId = materialNodeIdForPort(driverId, inputPortId);
const outputNodeId = materialNodeIdForPort(driverId, outputPortId);
if (!inputNodeId || !outputNodeId) throw new Error('测试驱动默认端口缺少物质节点');
const inputEdge = portEdge(driverId, inputPortId);
const outputEdge = portEdge(driverId, outputPortId);
check('默认测试驱动生成一条真实输入边和一条真实输出边',
  portsOf(driverId).length === 2
  && inputEdge?.target === driverId
  && inputEdge.source === inputNodeId
  && outputEdge?.source === driverId
  && outputEdge.target === outputNodeId
  && inputEdge.type === 'rate'
  && outputEdge.type === 'rate'
  && (inputEdge.data as { pending?: boolean } | undefined)?.pending !== true
  && (outputEdge.data as { pending?: boolean } | undefined)?.pending !== true);
check('默认端口连接的节点是带稳定身份的测试物质',
  materialData(inputNodeId)?.materialId === `test-material:${inputNodeId}`
  && materialData(outputNodeId)?.materialId === `test-material:${outputNodeId}`
  && materialData(inputNodeId)?.testMaterial?.createdForPortId === inputPortId
  && materialData(outputNodeId)?.testMaterial?.createdForPortId === outputPortId);

const inputMaterialId = materialData(inputNodeId)!.materialId;
const outputMaterialId = materialData(outputNodeId)!.materialId;
st().setTestMaterialName(inputNodeId, 'A');
st().setTestMaterialName(outputNodeId, 'B');
st().setTestDriverName(driverId, '  A 到 B  ');
check('驱动和物质名称独立于稳定图身份',
  processData(driverId)?.testDriver?.name === 'A 到 B'
  && materialData(inputNodeId)?.testMaterial?.name === 'A'
  && materialData(outputNodeId)?.testMaterial?.name === 'B'
  && materialData(inputNodeId)?.materialId === inputMaterialId
  && materialData(outputNodeId)?.materialId === outputMaterialId);

const baseNodeIds = sortedIds(st().nodes);
const baseEdgeShapes = st().edges.map(edgeShape).sort((a, b) => a.id.localeCompare(b.id));
st().setTestDriverPortAmount(driverId, inputPortId, 2);
st().setTestDriverPortAmount(driverId, outputPortId, 3);
st().setProcessCount(driverId, 2);
check('2 A→3 B 固定驱动数量 2 时得到 A=-4、B=+6',
  near(displayNet(inputNodeId), -4)
  && near(displayNet(outputNodeId), 6)
  && !st().conflict,
  `A=${displayNet(inputNodeId)} B=${displayNet(outputNodeId)}`);

let projected = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
let projectedDriver = projected.drivers.find((driver) => driver.id === driverId);
let projectedRates = projectedDriver?.recipes[0]?.rates;
check('连续测试驱动按端口方向和显示量投影到线性图',
  projectedDriver?.discrete === false
  && projectedDriver.fixedCount === 2
  && near(flowDisplayValue(inputMaterialId, -(projectedRates?.[inputNodeId] ?? Number.NaN)), 2)
  && near(flowDisplayValue(outputMaterialId, projectedRates?.[outputNodeId] ?? Number.NaN), 3));
st().setTestDriverDiscrete(driverId, true);
projected = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
projectedDriver = projected.drivers.find((driver) => driver.id === driverId);
check('整数开关投影为离散驱动且不改变端口系数',
  projectedDriver?.discrete === true
  && near(flowDisplayValue(inputMaterialId, -(projectedDriver.recipes[0]?.rates[inputNodeId] ?? Number.NaN)), 2)
  && near(flowDisplayValue(outputMaterialId, projectedDriver.recipes[0]?.rates[outputNodeId] ?? Number.NaN), 3));
st().setTestDriverDiscrete(driverId, false);

st().setProcessCount(driverId, undefined);
st().setExternalPort(outputNodeId, { mode: 'pin', value: flowToGs(outputMaterialId, 12) });
check('解除数量并固定 B 输出 12，可反推驱动数量 4 与 A 输入 8',
  processData(driverId)?.pinned === false
  && near(processData(driverId)?.count, 4)
  && near(displayNet(inputNodeId), -8)
  && !st().conflict,
  `count=${processData(driverId)?.count} A=${displayNet(inputNodeId)}`);

st().setTestDriverPortAmount(driverId, outputPortId, 6);
const changedEdgeShapes = st().edges.map(edgeShape).sort((a, b) => a.id.localeCompare(b.id));
check('输出系数 3→6 后固定输出 12 使驱动数量 4→2',
  near(processData(driverId)?.count, 2)
  && near(displayNet(inputNodeId), -4)
  && !st().conflict,
  `count=${processData(driverId)?.count}`);
check('修改端口数值不会重建节点、边或端口身份',
  JSON.stringify(sortedIds(st().nodes)) === JSON.stringify(baseNodeIds)
  && JSON.stringify(changedEdgeShapes) === JSON.stringify(baseEdgeShapes));

// ---------------------------------------------------------------------------
// 端口生命周期：未接管的孤儿会清理；共享或已设外部语义的物质必须保留。
// ---------------------------------------------------------------------------
reset();
const lifecycleDriver = st().addTestDriverNode({ x: 0, y: 0 });
const orphanPortId = st().addTestDriverPort(lifecycleDriver, 'output');
if (!orphanPortId) throw new Error('无法创建孤儿端口夹具');
const orphanMaterialId = materialNodeIdForPort(lifecycleDriver, orphanPortId);
if (!orphanMaterialId) throw new Error('孤儿端口缺少自动物质');
st().setTestMaterialName(orphanMaterialId, '已改名的临时物质');
st().removeTestDriverPort(lifecycleDriver, orphanPortId);
check('自动物质改名后，删除未接管端口仍会清理它独占的物质和边',
  !node(orphanMaterialId)
  && !portEdge(lifecycleDriver, orphanPortId)
  && !portsOf(lifecycleDriver).some((port) => port.id === orphanPortId));

const sharedPortId = st().addTestDriverPort(lifecycleDriver, 'output');
if (!sharedPortId) throw new Error('无法创建共享端口夹具');
const sharedMaterialNodeId = materialNodeIdForPort(lifecycleDriver, sharedPortId);
if (!sharedMaterialNodeId) throw new Error('共享端口缺少自动物质');
const consumerDriver = st().addTestDriverNode({ x: 680, y: 0 });
const consumerInput = portOf(consumerDriver, 'input');
if (!consumerInput) throw new Error('共享物质消费者缺少输入端口');
const consumerOldInputNodeId = materialNodeIdForPort(consumerDriver, consumerInput.id);
st().setTestDriverPortMaterial(consumerDriver, consumerInput.id, sharedMaterialNodeId);
check('端口可改接到已有物质并清理原先未接管的自动物质',
  materialNodeIdForPort(consumerDriver, consumerInput.id) === sharedMaterialNodeId
  && consumerOldInputNodeId != null
  && !node(consumerOldInputNodeId));
st().removeTestDriverPort(lifecycleDriver, sharedPortId);
check('删除原端口时，被另一驱动共享的物质和共享边仍保留',
  !!node(sharedMaterialNodeId)
  && materialNodeIdForPort(consumerDriver, consumerInput.id) === sharedMaterialNodeId
  && !portsOf(lifecycleDriver).some((port) => port.id === sharedPortId));

const externalPortId = st().addTestDriverPort(lifecycleDriver, 'input');
if (!externalPortId) throw new Error('无法创建外部物质端口夹具');
const externalMaterialNodeId = materialNodeIdForPort(lifecycleDriver, externalPortId);
if (!externalMaterialNodeId) throw new Error('外部端口缺少自动物质');
st().setExternalPort(externalMaterialNodeId, { mode: 'balance', dir: 'out' });
st().removeTestDriverPort(lifecycleDriver, externalPortId);
const retainedExternal = materialData(externalMaterialNodeId)?.externalPort;
check('删除端口时，带外部语义的物质节点不会被误删',
  !!node(externalMaterialNodeId)
  && retainedExternal?.mode === 'balance'
  && retainedExternal.dir === 'out'
  && !portEdge(lifecycleDriver, externalPortId));

// ---------------------------------------------------------------------------
// 同一驱动可用多个端口表达同一物质，但优先级语义必须按“驱动 × 物质”统一。
// ---------------------------------------------------------------------------
reset();
const priorityDriver = st().addTestDriverNode({ x: 0, y: 0 });
const priorityInput = portOf(priorityDriver, 'input');
const duplicateInputId = st().addTestDriverPort(priorityDriver, 'input');
if (!priorityInput || !duplicateInputId) throw new Error('优先级夹具缺少输入端口');
const priorityMaterialNodeId = materialNodeIdForPort(priorityDriver, priorityInput.id);
if (!priorityMaterialNodeId) throw new Error('优先级夹具缺少输入物质');
st().setTestDriverPortMaterial(priorityDriver, duplicateInputId, priorityMaterialNodeId);
const firstPriorityEdge = portEdge(priorityDriver, priorityInput.id);
const duplicatePriorityEdge = portEdge(priorityDriver, duplicateInputId);
if (!firstPriorityEdge || !duplicatePriorityEdge) throw new Error('优先级夹具缺少重复物质边');
check('同一驱动的重复物质端口不被误判为两条竞争路线',
  !isMeaningfulEdgePriority(st().nodes, st().edges, firstPriorityEdge)
  && !isMeaningfulEdgePriority(st().nodes, st().edges, duplicatePriorityEdge));

const competingDriver = st().addTestDriverNode({ x: 620, y: 0 });
const competingInput = portOf(competingDriver, 'input');
if (!competingInput) throw new Error('优先级夹具缺少竞争驱动输入');
st().setTestDriverPortMaterial(competingDriver, competingInput.id, priorityMaterialNodeId);
check('存在另一个消费驱动后，同物质路线进入真实优先级竞争',
  isMeaningfulEdgePriority(st().nodes, st().edges, firstPriorityEdge));
st().setEdgePriority(firstPriorityEdge.id, 9);
const synchronizedPriorityEdges = [
  portEdge(priorityDriver, priorityInput.id),
  portEdge(priorityDriver, duplicateInputId),
];
let priorityProjection = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
let priorityProjectedDriver = priorityProjection.drivers.find((driver) => driver.id === priorityDriver);
check('修改任一重复端口时，同一驱动同一物质的视觉边与求解优先级同步',
  synchronizedPriorityEdges.every((edge) => (edge?.data as { priority?: number } | undefined)?.priority === 9)
  && priorityProjectedDriver?.edgePriority?.[priorityMaterialNodeId] === 9
  && near(priorityProjectedDriver?.recipes[0]?.rates[priorityMaterialNodeId], -flowToGs(materialData(priorityMaterialNodeId)?.materialId, 2)));

useStore.setState({
  edges: st().edges.map((edge) => edge.id === firstPriorityEdge.id
    ? { ...edge, data: { ...edge.data, priority: 9 } }
    : edge.id === duplicatePriorityEdge.id
      ? { ...edge, data: { ...edge.data, priority: 1 } }
      : edge),
});
priorityProjection = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
priorityProjectedDriver = priorityProjection.drivers.find((driver) => driver.id === priorityDriver);
check('损坏状态中的冲突端口优先级回退默认，不再按边遍历顺序猜值',
  priorityProjectedDriver?.edgePriority?.[priorityMaterialNodeId] == null);

// ---------------------------------------------------------------------------
// 手动求解模式：配置立即写入源图，但派生结果保持待求，直到用户明确计算。
// ---------------------------------------------------------------------------
reset();
const manualDriver = st().addTestDriverNode({ x: 0, y: 0 });
const manualInput = portOf(manualDriver, 'input');
const manualOutput = portOf(manualDriver, 'output');
if (!manualInput || !manualOutput) throw new Error('手动求解夹具缺少默认端口');
const manualInputNode = materialNodeIdForPort(manualDriver, manualInput.id);
const manualOutputNode = materialNodeIdForPort(manualDriver, manualOutput.id);
if (!manualInputNode || !manualOutputNode) throw new Error('手动求解夹具缺少默认物质');
const manualOutputMaterialId = materialData(manualOutputNode)!.materialId;
st().setTestDriverPortAmount(manualDriver, manualInput.id, 2);
st().setTestDriverPortAmount(manualDriver, manualOutput.id, 3);
st().setExternalPort(manualOutputNode, { mode: 'pin', value: flowToGs(manualOutputMaterialId, 12) });
check('手动模式测试前的自动求解基线为数量 4', near(processData(manualDriver)?.count, 4));
st().setAutoSolve(false);
st().setTestDriverPortAmount(manualDriver, manualOutput.id, 6);
check('关闭自动求解后，端口修改进入待求且不保留旧派生流量',
  !st().autoSolve
  && st().solveDirty
  && st().balance.length === 0
  && portOf(manualDriver, 'output')?.amount === 6);
st().calculateNow();
check('点击计算后提交新结果并清除待求',
  !st().solveDirty
  && near(processData(manualDriver)?.count, 2)
  && near(displayNet(manualInputNode), -4)
  && !st().conflict);

// ---------------------------------------------------------------------------
// 文件存档：名称、稳定身份、端口配置、端口边、外部端口与求解结果均往返。
// ---------------------------------------------------------------------------
st().setAutoSolve(true);
st().setTestDriverName(manualDriver, '存档转换器');
st().setTestMaterialName(manualInputNode, '存档原料');
st().setTestMaterialName(manualOutputNode, '存档产物');
st().setTestDriverDiscrete(manualDriver, true);
const beforeExport = {
  nodeIds: sortedIds(st().nodes),
  edges: st().edges.map(edgeShape).sort((a, b) => a.id.localeCompare(b.id)),
  driver: processData(manualDriver)?.testDriver,
  inputMaterialId: materialData(manualInputNode)?.materialId,
  outputMaterialId: materialData(manualOutputNode)?.materialId,
  outputPort: materialData(manualOutputNode)?.externalPort,
  count: processData(manualDriver)?.count,
};
const exported = st().exportCanvas();
reset();
st().importCanvas(exported);
const afterImport = {
  nodeIds: sortedIds(st().nodes),
  edges: st().edges.map(edgeShape).sort((a, b) => a.id.localeCompare(b.id)),
  driver: processData(manualDriver)?.testDriver,
  inputMaterialId: materialData(manualInputNode)?.materialId,
  outputMaterialId: materialData(manualOutputNode)?.materialId,
  outputPort: materialData(manualOutputNode)?.externalPort,
  count: processData(manualDriver)?.count,
};
check('导出导入保留测试节点名称、稳定 materialId 与完整端口配置',
  JSON.stringify(afterImport.nodeIds) === JSON.stringify(beforeExport.nodeIds)
  && JSON.stringify(afterImport.driver) === JSON.stringify(beforeExport.driver)
  && afterImport.inputMaterialId === beforeExport.inputMaterialId
  && afterImport.outputMaterialId === beforeExport.outputMaterialId
  && materialData(manualInputNode)?.testMaterial?.name === '存档原料'
  && materialData(manualOutputNode)?.testMaterial?.name === '存档产物');
check('导出导入保留真实边身份、连接关系和外部端口',
  JSON.stringify(afterImport.edges) === JSON.stringify(beforeExport.edges)
  && JSON.stringify(afterImport.outputPort) === JSON.stringify(beforeExport.outputPort));
check('导入后按保留配置重解出相同整数数量',
  near(afterImport.count, beforeExport.count ?? Number.NaN)
  && near(afterImport.count, 2)
  && processData(manualDriver)?.testDriver?.discrete === true
  && !st().conflict);

// ---------------------------------------------------------------------------
// 个人系统实例：内部端口与测试物质身份必须随实例重映射。
// 否则两份模板展开后，编辑一份会串改另一份的边或名称。
// ---------------------------------------------------------------------------
reset();
useStore.setState({ userSystemTemplates: [] });
const templateSourceDriver = st().addTestDriverNode({ x: 300, y: 160 });
useStore.setState({
  nodes: st().nodes.map((candidate) => ({ ...candidate, selected: true })),
});
const templateSourceGroup = st().foldSelection('测试转换模板');
if (!templateSourceGroup) throw new Error('无法折叠测试驱动模板');
const testTemplateId = st().saveFoldAsUserSystem(templateSourceGroup);
if (!testTemplateId) throw new Error('无法保存测试驱动模板');
st().resetCanvas();
const firstGroupId = st().addUserSystemTemplate(testTemplateId, { x: 200, y: 200 });
const secondGroupId = st().addUserSystemTemplate(testTemplateId, { x: 900, y: 200 });
if (!firstGroupId || !secondGroupId) throw new Error('无法重复放置测试驱动模板');
const firstGroup = node(firstGroupId);
const secondGroup = node(secondGroupId);
if (firstGroup?.data.kind !== 'group' || secondGroup?.data.kind !== 'group') {
  throw new Error('测试驱动模板实例缺少折叠子图');
}
const firstSubgraph = (firstGroup.data as FoldNodeData).subgraph;
const secondSubgraph = (secondGroup.data as FoldNodeData).subgraph;
const firstDriverNode = firstSubgraph.nodes.find((candidate) => candidate.data.kind === 'process'
  && !!(candidate.data as ProcessNodeData).testDriver);
const secondDriverNode = secondSubgraph.nodes.find((candidate) => candidate.data.kind === 'process'
  && !!(candidate.data as ProcessNodeData).testDriver);
if (!firstDriverNode || !secondDriverNode) throw new Error('模板实例缺少测试驱动');
const firstPortIds = new Set((firstDriverNode.data as ProcessNodeData).testDriver!.ports.map((port) => port.id));
const secondPortIds = new Set((secondDriverNode.data as ProcessNodeData).testDriver!.ports.map((port) => port.id));
const firstMaterialIds = new Set(firstSubgraph.nodes.flatMap((candidate) => (
  candidate.data.kind === 'material' && (candidate.data as MaterialNodeData).testMaterial
    ? [(candidate.data as MaterialNodeData).materialId]
    : []
)));
const secondMaterialIds = new Set(secondSubgraph.nodes.flatMap((candidate) => (
  candidate.data.kind === 'material' && (candidate.data as MaterialNodeData).testMaterial
    ? [(candidate.data as MaterialNodeData).materialId]
    : []
)));
check('重复放置的个人系统会重映射测试端口和物质身份',
  [...firstPortIds].every((id) => !secondPortIds.has(id))
  && [...firstMaterialIds].every((id) => !secondMaterialIds.has(id)));

st().unfoldGroup(firstGroupId);
st().unfoldGroup(secondGroupId);
const firstOutput = portOf(firstDriverNode.id, 'output');
const secondOutput = portOf(secondDriverNode.id, 'output');
if (!firstOutput || !secondOutput) throw new Error('展开的模板实例缺少输出端口');
const firstOutputMaterial = materialNodeIdForPort(firstDriverNode.id, firstOutput.id);
const secondOutputMaterial = materialNodeIdForPort(secondDriverNode.id, secondOutput.id);
if (!firstOutputMaterial || !secondOutputMaterial) throw new Error('展开的模板实例缺少输出物质');
const secondOutputRateBefore = (portEdge(secondDriverNode.id, secondOutput.id)?.data as { rate?: number } | undefined)?.rate;
st().setTestMaterialName(firstOutputMaterial, '实例一产物');
st().setTestDriverPortAmount(firstDriverNode.id, firstOutput.id, 7);
const secondOutputRateAfter = (portEdge(secondDriverNode.id, secondOutput.id)?.data as { rate?: number } | undefined)?.rate;
check('展开后编辑第一份实例不会串改第二份的配置、边或名称',
  portOf(firstDriverNode.id, 'output')?.amount === 7
  && portOf(secondDriverNode.id, 'output')?.amount === 1
  && secondOutputRateAfter === secondOutputRateBefore
  && materialData(firstOutputMaterial)?.testMaterial?.name === '实例一产物'
  && materialData(secondOutputMaterial)?.testMaterial?.name === '输出物质');
check('模板源快照不会被实例编辑反写',
  st().userSystemTemplates[0]?.graph.nodes.some((candidate) => (
    candidate.data.kind === 'material'
    && (candidate.data as MaterialNodeData).testMaterial?.name === '输出物质'
  )) === true);

console.log(failures === 0 ? '\n纯名称测试节点回归通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
