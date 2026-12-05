// 物质温度配置合并回归：pnpm exec tsx src/solver/temperatureVariableMerge.store.check.ts
import type { Edge, Node } from '@xyflow/react';
import type { UserSystemTemplate } from '../data/userSystemTemplates';
import { useStore } from '../store';
import { validTemperatureVariableRef } from '../temperatureVariables';
import type { AppNodeData, FoldNodeData, MaterialNodeData, MaterialTemperatureConfig } from '../types';

let failures = 0;
const check = (name: string, condition: boolean, extra = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};
const st = () => useStore.getState();
const materialNodes = () => st().nodes.filter((node) => node.data.kind === 'material');
const temperatureOf = (nodeId: string): MaterialTemperatureConfig | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).temperature : undefined;
};
const reset = () => {
  st().resetCanvas();
  st().setAutoSolve(false);
};

reset();
const sameVariableTarget = st().addMaterialNode('Water', { x: 0, y: 0 });
const sameVariableSource = st().addMaterialNode('Water', { x: 160, y: 0 });
const sharedVariableId = st().createTemperatureVariable(sameVariableTarget, 'x');
if (!sharedVariableId) throw new Error('无法创建共享温度变量');
st().assignTemperatureVariable(sameVariableSource, sharedVariableId);
st().mergeMaterialNodes(sameVariableTarget, sameVariableSource);
check('同一变量的两个物质节点可以合并并保留变量',
  materialNodes().length === 1
  && !st().nodes.some((node) => node.id === sameVariableSource)
  && temperatureOf(sameVariableTarget)?.mode === 'variable'
  && temperatureOf(sameVariableTarget)?.variableId === sharedVariableId,
  JSON.stringify({ nodes: materialNodes().map((node) => node.id), temperature: temperatureOf(sameVariableTarget) }));

reset();
const pendingTarget = st().addMaterialNode('Water', { x: 0, y: 0 });
const variableSource = st().addMaterialNode('Water', { x: 160, y: 0 });
st().setMaterialTemperature(pendingTarget, { mode: 'solve' });
const sourceVariableId = st().createTemperatureVariable(variableSource, 'T回');
if (!sourceVariableId) throw new Error('无法创建待合并温度变量');
st().mergeMaterialNodes(pendingTarget, variableSource);
check('变量与待求可以合并，待求落点继承变量关系',
  materialNodes().length === 1
  && !st().nodes.some((node) => node.id === variableSource)
  && temperatureOf(pendingTarget)?.mode === 'variable'
  && temperatureOf(pendingTarget)?.variableId === sourceVariableId,
  JSON.stringify({ nodes: materialNodes().map((node) => node.id), temperature: temperatureOf(pendingTarget) }));

reset();
const firstVariableNode = st().addMaterialNode('Water', { x: 0, y: 0 });
const secondVariableNode = st().addMaterialNode('Water', { x: 160, y: 0 });
const firstVariableId = st().createTemperatureVariable(firstVariableNode, 'x');
const secondVariableId = st().createTemperatureVariable(secondVariableNode, 'y');
if (!firstVariableId || !secondVariableId) throw new Error('无法创建独立温度变量');
st().mergeMaterialNodes(firstVariableNode, secondVariableNode);
check('不同变量的物质节点拒绝合并且两个节点都保留',
  materialNodes().length === 2
  && temperatureOf(firstVariableNode)?.variableId === firstVariableId
  && temperatureOf(secondVariableNode)?.variableId === secondVariableId,
  JSON.stringify(materialNodes().map((node) => ({ id: node.id, temperature: (node.data as MaterialNodeData).temperature }))));

reset();
const variableNode = st().addMaterialNode('Water', { x: 0, y: 0 });
const fixedNode = st().addMaterialNode('Water', { x: 160, y: 0 });
const variableId = st().createTemperatureVariable(variableNode, 'x');
if (!variableId) throw new Error('无法创建温度变量');
st().setMaterialTemperature(fixedNode, { mode: 'fixed', valueC: 20 });
st().mergeMaterialNodes(variableNode, fixedNode);
check('变量与固定温度拒绝合并且两个节点都保留',
  materialNodes().length === 2
  && temperatureOf(variableNode)?.mode === 'variable'
  && temperatureOf(variableNode)?.variableId === variableId
  && temperatureOf(fixedNode)?.mode === 'fixed'
  && temperatureOf(fixedNode)?.valueC === 20,
  JSON.stringify(materialNodes().map((node) => ({ id: node.id, temperature: (node.data as MaterialNodeData).temperature }))));

reset();
const pendingFixedTarget = st().addMaterialNode('Water', { x: 0, y: 0 });
const fixedSource = st().addMaterialNode('Water', { x: 160, y: 0 });
st().setMaterialTemperature(pendingFixedTarget, { mode: 'solve' });
st().setMaterialTemperature(fixedSource, { mode: 'fixed', valueC: 42 });
st().mergeMaterialNodes(pendingFixedTarget, fixedSource);
check('待求与固定温度可以合并，待求落点继承固定温度',
  materialNodes().length === 1
  && !st().nodes.some((node) => node.id === fixedSource)
  && temperatureOf(pendingFixedTarget)?.mode === 'fixed'
  && temperatureOf(pendingFixedTarget)?.valueC === 42,
  JSON.stringify({ nodes: materialNodes().map((node) => node.id), temperature: temperatureOf(pendingFixedTarget) }));

const sourceSystemTemperature = {
  mode: 'variable' as const,
  variableId: 'template-variable-x',
  variableName: 'x',
};
const systemMaterialNode = (id: string, x: number): Node<AppNodeData> => ({
  id,
  type: 'material',
  position: { x, y: 0 },
  data: {
    kind: 'material',
    materialId: 'Water',
    temperature: sourceSystemTemperature,
  } as MaterialNodeData,
});
const sourceSystemBoundary = systemMaterialNode('template-boundary', -180);
const sourceSystemInternal = systemMaterialNode('template-internal', 120);
const sourceSystemGroup: Node<AppNodeData> = {
  id: 'template-group',
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '变量边界测试系统',
    subgraph: {
      nodes: [sourceSystemBoundary, sourceSystemInternal],
      edges: [],
      boundaryNodeIds: [sourceSystemBoundary.id],
    },
  } as FoldNodeData,
};
const sourceSystemFoldEdge: Edge = {
  id: 'template-fold-edge',
  source: sourceSystemGroup.id,
  target: sourceSystemBoundary.id,
  type: 'rate',
  data: { fold: true },
};
const variableSystemTemplate: UserSystemTemplate = {
  schemaVersion: 1,
  id: 'temperature-variable-boundary-system',
  name: '变量边界测试系统',
  iconUrl: '/oni-icons/ui/tool/box.png',
  createdAt: 1,
  groupId: sourceSystemGroup.id,
  publicPorts: [{
    boundaryNodeId: sourceSystemBoundary.id,
    materialId: 'Water',
    direction: 'output',
  }],
  graph: {
    nodes: [sourceSystemGroup, sourceSystemBoundary],
    edges: [sourceSystemFoldEdge],
  },
};

reset();
useStore.setState({ userSystemTemplates: [variableSystemTemplate], notice: null });
const pendingSystemAnchor = st().addMaterialNode('Water', { x: 800, y: 200 });
st().setMaterialTemperature(pendingSystemAnchor, { mode: 'solve' });
const connectedVariableSystemId = st().addUserSystemForMaterial(
  variableSystemTemplate.id,
  pendingSystemAnchor,
  'source',
);
const connectedAnchorTemperature = temperatureOf(pendingSystemAnchor);
const connectedVariableSystem = connectedVariableSystemId
  ? st().nodes.find((node) => node.id === connectedVariableSystemId && node.data.kind === 'group')
  : undefined;
const connectedVariableRefs = connectedVariableSystem?.data.kind === 'group'
  ? (connectedVariableSystem.data as FoldNodeData).subgraph.nodes.flatMap((node) => {
      if (node.data.kind !== 'material') return [];
      const temperature = (node.data as MaterialNodeData).temperature;
      return validTemperatureVariableRef(temperature) ? [temperature] : [];
    })
  : [];
check('变量系统端口连接待求物质时保留实例重映射后的变量',
  !!connectedVariableSystemId
  && validTemperatureVariableRef(connectedAnchorTemperature)
  && connectedAnchorTemperature.variableId !== sourceSystemTemperature.variableId
  && connectedVariableRefs.length === 2
  && connectedVariableRefs.every((temperature) => temperature.variableId === connectedAnchorTemperature.variableId),
  JSON.stringify({
    connectedVariableSystemId,
    anchorTemperature: connectedAnchorTemperature,
    instanceTemperatures: connectedVariableRefs,
  }));

const namedSystemAnchor = st().addMaterialNode('Water', { x: 1100, y: 200 });
const namedAnchorVariableId = st().setTemperatureVariableName(namedSystemAnchor, 'x');
const connectedNamedSystemId = st().addUserSystemForMaterial(
  variableSystemTemplate.id,
  namedSystemAnchor,
  'source',
);
const connectedNamedSystem = connectedNamedSystemId
  ? st().nodes.find((node) => node.id === connectedNamedSystemId && node.data.kind === 'group')
  : undefined;
const connectedNamedVariableRefs = connectedNamedSystem?.data.kind === 'group'
  ? (connectedNamedSystem.data as FoldNodeData).subgraph.nodes.flatMap((node) => {
      if (node.data.kind !== 'material') return [];
      const temperature = (node.data as MaterialNodeData).temperature;
      return validTemperatureVariableRef(temperature) ? [temperature] : [];
    })
  : [];
check('直接连接同名变量端口时，实例整组变量复用锚点关系',
  !!connectedNamedSystemId
  && !!namedAnchorVariableId
  && validTemperatureVariableRef(temperatureOf(namedSystemAnchor))
  && temperatureOf(namedSystemAnchor)?.variableId === namedAnchorVariableId
  && connectedNamedVariableRefs.length === 2
  && connectedNamedVariableRefs.every((temperature) => (
    temperature.variableId === namedAnchorVariableId && temperature.variableName === 'x'
  )),
  JSON.stringify({
    connectedNamedSystemId,
    anchorTemperature: temperatureOf(namedSystemAnchor),
    instanceTemperatures: connectedNamedVariableRefs,
  }));

const fixedSystemAnchor = st().addMaterialNode('Water', { x: 1400, y: 200 });
st().setMaterialTemperature(fixedSystemAnchor, { mode: 'fixed', valueC: 20 });
const rootNodeIdsBeforeRejectedSystem = st().nodes.map((node) => node.id).sort();
const rootEdgeIdsBeforeRejectedSystem = st().edges.map((edge) => edge.id).sort();
const rejectedVariableSystemId = st().addUserSystemForMaterial(
  variableSystemTemplate.id,
  fixedSystemAnchor,
  'source',
);
check('固定锚点与变量系统端口不兼容时整体回滚，不留半放置系统',
  !rejectedVariableSystemId
  && JSON.stringify(st().nodes.map((node) => node.id).sort()) === JSON.stringify(rootNodeIdsBeforeRejectedSystem)
  && JSON.stringify(st().edges.map((edge) => edge.id).sort()) === JSON.stringify(rootEdgeIdsBeforeRejectedSystem)
  && temperatureOf(fixedSystemAnchor)?.mode === 'fixed'
  && temperatureOf(fixedSystemAnchor)?.valueC === 20,
  JSON.stringify({
    rejectedVariableSystemId,
    nodeIdsBefore: rootNodeIdsBeforeRejectedSystem,
    nodeIdsAfter: st().nodes.map((node) => node.id).sort(),
    edgeIdsBefore: rootEdgeIdsBeforeRejectedSystem,
    edgeIdsAfter: st().edges.map((edge) => edge.id).sort(),
    anchorTemperature: temperatureOf(fixedSystemAnchor),
    notice: st().notice,
  }));

if (failures) process.exit(1);
console.log('\n物质温度配置合并 store 回归全部通过 ✅');
