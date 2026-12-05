// Run with: npx tsx src/explain/edgeCertificate.check.ts
import type { Edge, Node } from '@xyflow/react';
import { flowToGs } from '../data/database';
import { processById } from '../data/processes';
import { TEST_DRIVER_PROCESS_ID } from '../data/testNodes';
import type { AppNodeData, FoldNodeData, ProcessNodeData } from '../types';
import {
  buildEdgeCertificate,
  classifyEdgeSemantic,
  type EdgeCertificateResult,
} from './edgeCertificate';

let failures = 0;
const check = (label: string, condition: boolean, value?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `：${JSON.stringify(value)}`}`);
};

const unwrap = (result: EdgeCertificateResult) => {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.certificate;
};

const processDefinition = [...processById.values()].find((candidate) =>
  [...candidate.inputs, ...candidate.outputs].some((port) => port.materialId !== 'Heat' && port.rate > 0),
);
if (!processDefinition) throw new Error('测试数据中没有普通物质过程。');
const input = processDefinition.inputs.find((port) => port.materialId !== 'Heat' && port.rate > 0);
const port = input ?? processDefinition.outputs.find((candidate) => candidate.materialId !== 'Heat' && candidate.rate > 0)!;
const direction = input ? 'input' : 'output';

const materialNode: Node<AppNodeData> = {
  id: 'material',
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: port.materialId },
};
const processNode: Node<AppNodeData> = {
  id: 'process',
  type: 'process',
  position: { x: 100, y: 0 },
  data: {
    kind: 'process',
    processId: processDefinition.id,
    recipeIds: [processDefinition.id],
    count: 3,
    pinned: true,
  },
};
const flowEdge: Edge = {
  id: 'flow',
  source: direction === 'input' ? materialNode.id : processNode.id,
  target: direction === 'input' ? processNode.id : materialNode.id,
  type: 'rate',
  data: { rate: port.rate, label: '这个标签故意不参与计算' },
};
const flowNodes = [materialNode, processNode];

const flow = unwrap(buildEdgeCertificate(flowNodes, [flowEdge], { edgeId: flowEdge.id }));
check('普通单配方边被识别为 material-flow', flow.semantic === 'material-flow', flow.semantic);
check('普通单配方边得到 resolved 凭证', flow.status === 'resolved', flow.status);
check('总量严格等于 count × edge.data.rate', flow.values.total === 3 * port.rate, flow.values);
check('公式保留数值来源', flow.formula?.operands.every((operand) => operand.provenance.includes('.')) === true, flow.formula);

const identityBacked = unwrap(buildEdgeCertificate([
  materialNode,
  { ...processNode, data: { ...(processNode.data as ProcessNodeData), recipeIds: undefined } },
], [flowEdge], { edgeId: flowEdge.id }));
check('非 pending 专用端口可回退到 processId 的单过程定义', identityBacked.status === 'resolved' && identityBacked.values.total === 3 * port.rate, identityBacked);

const withoutRate = unwrap(buildEdgeCertificate(flowNodes, [{ ...flowEdge, id: 'label-only', data: { label: '999999 kg/周期' } }], { edgeId: 'label-only' }));
check('只有 label 时不会反推速率', withoutRate.status === 'unresolved' && withoutRate.values.rate == null, withoutRate);

const multiRecipeNode: Node<AppNodeData> = {
  ...processNode,
  data: {
    kind: 'process',
    processId: processDefinition.id,
    recipeIds: [processDefinition.id, `${processDefinition.id}:second`],
    count: 3,
    pinned: true,
  },
};
const multi = unwrap(buildEdgeCertificate([materialNode, multiRecipeNode], [flowEdge], { edgeId: flowEdge.id }));
check('多配方边拒绝 count × rate 假精确值', multi.status === 'unresolved' && multi.values.total == null, multi.values);

const cappedProcessNode: Node<AppNodeData> = {
  ...processNode,
  data: { ...(processNode.data as ProcessNodeData), mode: 'cap' },
};
const capped = unwrap(buildEdgeCertificate([materialNode, cappedProcessNode], [flowEdge], { edgeId: flowEdge.id }));
check('退休模式不改变固定数量的公式含义', capped.status === 'resolved' && capped.values.total === 3 * port.rate, capped.values);

const nestedEdge = { ...flowEdge, id: 'nested-flow' };
const groupNode: Node<AppNodeData> = {
  id: 'group',
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '测试折叠组',
    subgraph: { nodes: flowNodes, edges: [nestedEdge], boundaryNodeIds: [materialNode.id] },
  },
};
const nested = unwrap(buildEdgeCertificate([groupNode], [], { edgeId: nestedEdge.id, groupPath: [groupNode.id] }));
check('groupPath 可定位折叠子图中的边', nested.edgeId === nestedEdge.id && nested.groupPath[0] === groupNode.id, nested);
const wrongPath = buildEdgeCertificate([groupNode], [], { edgeId: nestedEdge.id, groupPath: ['missing'] });
check('错误 groupPath 返回结构化错误', !wrongPath.ok && wrongPath.error.code === 'group-not-found', wrongPath);

const innerGroupNode: Node<AppNodeData> = {
  ...groupNode,
  id: 'inner-group',
  data: { ...(groupNode.data as FoldNodeData), name: '内层折叠组' },
};
const outerGroupNode: Node<AppNodeData> = {
  ...groupNode,
  id: 'outer-group',
  data: {
    kind: 'group',
    name: '外层折叠组',
    subgraph: { nodes: [innerGroupNode], edges: [], boundaryNodeIds: [] },
  },
};
const deeplyNested = unwrap(buildEdgeCertificate(
  [outerGroupNode],
  [],
  { edgeId: nestedEdge.id, groupPath: [outerGroupNode.id, innerGroupNode.id] },
));
check('两级 groupPath 可精确定位深层边', deeplyNested.groupPath.join('/') === 'outer-group/inner-group', deeplyNested.groupPath);

const secondMaterial: Node<AppNodeData> = {
  id: 'material-2',
  type: 'material',
  position: { x: 200, y: 0 },
  data: { kind: 'material', materialId: port.materialId },
};
const conversion: Edge = {
  id: 'conversion', source: materialNode.id, target: secondMaterial.id, type: 'rate',
  data: { driver: { ratio: 0.5 }, label: '1:2' },
};
const conversionCertificate = unwrap(buildEdgeCertificate([materialNode, secondMaterial], [conversion], { edgeId: conversion.id }));
check('driver 边被识别为 hidden-conversion', conversionCertificate.semantic === 'hidden-conversion', conversionCertificate.semantic);
check('转化比可展示但没有来源流量就不伪造结果', conversionCertificate.status === 'partial' && conversionCertificate.formula?.result == null, conversionCertificate);

const heatNode: Node<AppNodeData> = {
  id: 'heat', type: 'material', position: { x: 0, y: 0 },
  data: { kind: 'material', materialId: 'Heat' },
};
const thermalEdge: Edge = {
  id: 'thermal', source: processNode.id, target: heatNode.id, type: 'rate',
  data: { rate: 10, thermalPending: true, label: '已显示但不可作证' },
};
const thermal = unwrap(buildEdgeCertificate([processNode, heatNode], [thermalEdge], { edgeId: thermalEdge.id }));
check('thermalPending 边保留 thermal 语义并待求', thermal.semantic === 'thermal' && thermal.status === 'unresolved', thermal);

check(
  '分类器不依赖 label 文本',
  classifyEdgeSemantic({ ...flowEdge, data: { label: 'thermal pending fold link' } }, materialNode, processNode) === 'material-flow',
);

const testMaterialId = 'test-material:explain-a';
const testMaterialNode: Node<AppNodeData> = {
  id: 'test-material-a',
  type: 'material',
  position: { x: 0, y: 200 },
  data: {
    kind: 'material',
    materialId: testMaterialId,
    testMaterial: { schemaVersion: 1, name: '原料 A' },
  },
};
const testDriverNode: Node<AppNodeData> = {
  id: 'test-driver',
  type: 'process',
  position: { x: 200, y: 200 },
  data: {
    kind: 'process',
    processId: TEST_DRIVER_PROCESS_ID,
    count: 3,
    pinned: true,
    testDriver: {
      schemaVersion: 1,
      name: '路线 A',
      discrete: false,
      ports: [{ id: 'test-port-in', direction: 'input', amount: 2 }],
    },
  },
};
const testDriverEdge: Edge = {
  id: 'test-driver-edge',
  source: testMaterialNode.id,
  target: testDriverNode.id,
  type: 'rate',
  data: {
    testPort: { id: 'test-port-in' },
    rate: flowToGs(testMaterialId, 2),
    label: '标签不参与证明',
  },
};
const testDriverCertificate = unwrap(buildEdgeCertificate(
  [testMaterialNode, testDriverNode],
  [testDriverEdge],
  { edgeId: testDriverEdge.id },
));
check('测试物质和测试驱动端点使用自定义名称',
  testDriverCertificate.source.name === '原料 A'
  && testDriverCertificate.target.name === '路线 A', testDriverCertificate);
check('测试驱动按稳定端口设置与驱动数量生成总量凭证',
  testDriverCertificate.status === 'resolved'
  && testDriverCertificate.formula?.symbolic === '总流量 = 每份驱动端口量 × 驱动数量'
  && testDriverCertificate.values.totalLabel === '6 份/周期'
  && testDriverCertificate.evidence.some((row) => row.id === 'test-port-id' && row.value === 'test-port-in'),
  testDriverCertificate);

const staleTestDriverCertificate = unwrap(buildEdgeCertificate(
  [testMaterialNode, testDriverNode],
  [{ ...testDriverEdge, id: 'stale-test-driver-edge', data: { ...testDriverEdge.data, rate: flowToGs(testMaterialId, 99) } }],
  { edgeId: 'stale-test-driver-edge' },
));
check('测试端口配置与边缓存不一致时拒绝发布伪精确总量',
  staleTestDriverCertificate.status === 'unresolved'
  && staleTestDriverCertificate.values.total == null
  && staleTestDriverCertificate.reasons.some((reason) => reason.includes('不一致')),
  staleTestDriverCertificate);

console.log(failures === 0 ? '\n边计算凭证检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
