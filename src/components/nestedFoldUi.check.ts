// 嵌套折叠 UI 上下文回归：pnpm exec tsx src/components/nestedFoldUi.check.ts
import { readFileSync } from 'node:fs';
import type { Edge } from '@xyflow/react';
import type { AppNode } from '../store';
import type { FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import {
  foldDescendantNodeIds,
  foldGraphAtPath,
  foldGraphContainingNodeData,
  foldProcessMembers,
} from './foldGraphContext';

const material = (id: string, data: MaterialNodeData): AppNode => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data,
}) as AppNode;

const processNode = (id: string): AppNode => ({
  id,
  type: 'process',
  position: { x: 0, y: 0 },
  data: {
    kind: 'process',
    processId: 'test:nested',
    testDriver: { schemaVersion: 1, name: id, discrete: false, ports: [] },
  } as ProcessNodeData,
}) as AppNode;

const group = (id: string, data: FoldNodeData): AppNode => ({
  id,
  type: 'group',
  position: { x: 0, y: 0 },
  data,
}) as AppNode;

const sharedRootData: MaterialNodeData = { kind: 'material', materialId: 'Water' };
const sharedChildData: MaterialNodeData = { kind: 'material', materialId: 'Water', foldPortDirection: 'input' };
const deepMaterialData: MaterialNodeData = { kind: 'material', materialId: 'Water', temperature: { mode: 'solve' } };
const deepEdge: Edge = { id: 'deep-thermal', source: 'deep-material', target: 'deep-process' };
const innerData: FoldNodeData = {
  kind: 'group',
  name: 'Inner',
  canvasHiddenNodeIds: ['deep-process'],
  subgraph: {
    nodes: [material('deep-material', deepMaterialData), processNode('deep-process')],
    edges: [deepEdge],
    boundaryNodeIds: ['deep-material'],
  },
};
const outerData: FoldNodeData = {
  kind: 'group',
  name: 'Outer',
  subgraph: {
    nodes: [material('shared', sharedChildData), group('inner', innerData)],
    edges: [{ id: 'inner-fold', source: 'shared', target: 'inner', data: { fold: true } }],
    boundaryNodeIds: ['shared'],
  },
};
const rootNodes = [material('shared', sharedRootData), group('outer', outerData)];
const rootEdges: Edge[] = [{ id: 'outer-fold', source: 'shared', target: 'outer', data: { fold: true } }];

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `\n  ${JSON.stringify(detail)}`}`);
};

const deepGraph = foldGraphAtPath(rootNodes, rootEdges, ['outer', 'inner']);
check('完整 groupPath 定位两级子图及其真实边',
  deepGraph?.nodes[0]?.id === 'deep-material' && deepGraph.edges[0]?.id === 'deep-thermal',
  deepGraph);

const childAliasGraph = foldGraphContainingNodeData(rootNodes, rootEdges, 'shared', sharedChildData);
check('边界别名同 id 时按渲染副本 data 精确定位子图',
  childAliasGraph?.groupPath.join('/') === 'outer',
  childAliasGraph?.groupPath);

const descendantIds = foldDescendantNodeIds(outerData);
check('冲突与待求摘要包含两级后代',
  ['shared', 'inner', 'deep-material', 'deep-process'].every((id) => descendantIds.includes(id)),
  descendantIds);

const members = foldProcessMembers(outerData, 'outer');
check('成员摘要递归保留直接所有者与本地隐藏状态',
  members.length === 1
  && members[0]?.node.id === 'deep-process'
  && members[0]?.ownerGroupId === 'inner'
  && members[0]?.canvasVisible === false,
  members);

const leftPanel = readFileSync(new URL('./LeftPanel.tsx', import.meta.url), 'utf8');
const foldPanel = readFileSync(new URL('./detail/FoldPanel.tsx', import.meta.url), 'utf8');
const materialDetail = readFileSync(new URL('./MaterialDetail.tsx', import.meta.url), 'utf8');
const materialNode = readFileSync(new URL('./nodes/MaterialNode.tsx', import.meta.url), 'utf8');
const foldNode = readFileSync(new URL('./nodes/FoldNode.tsx', import.meta.url), 'utf8');

check('嵌套组和嵌套驱动详情把祖先路径传给 FoldPanel',
  leftPanel.includes('groupPath={containingGroupPath}')
  && leftPanel.includes('groupPath={selectedContext?.groupPath}'));
check('FoldPanel 按祖先路径读取所在层节点、视觉边并递归列出成员',
  foldPanel.includes('foldGraphAtPath(nodes, edges, groupPath)')
  && foldPanel.includes('containingGraph.edges.filter')
  && foldPanel.includes('foldProcessMembers(d, nodeId)'));
check('物质详情的温度说明只读取当前 groupPath 的真实边',
  materialDetail.includes('foldGraphAtPath(nodesForLogisticsChannels, edgesForTemperature, foldGroupPath)')
  && materialDetail.includes('materialTemperaturePresentation(temperatureGraph.nodes, temperatureGraph.edges'));
check('物质节点按当前渲染副本定位温度图层',
  materialNode.includes('foldGraphContainingNodeData(temperatureNodes, temperatureEdges, id, d)'));
check('折叠卡片递归汇总成员、冲突和待求',
  foldNode.includes('foldDescendantNodeIds(d)')
  && foldNode.includes('foldProcessMembers(d, id)'));

if (failures > 0) process.exit(1);
console.log('\n嵌套折叠 UI 上下文回归全部通过 ✅');
