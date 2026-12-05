// 个人系统温度变量实例化回归：pnpm exec tsx src/solver/userSystemTemperatureVariables.check.ts
import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData } from '../types';
import {
  instantiateUserSystem,
  type UserSystemTemplate,
} from '../data/userSystemTemplates';
import { validTemperatureVariableRef } from '../temperatureVariables';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};

const temperature = {
  mode: 'variable' as const,
  variableId: 'source-variable-x',
  variableName: 'x',
  valueC: 123,
};
const materialNode = (id: string, x: number): Node<AppNodeData> => ({
  id,
  type: 'material',
  position: { x, y: 0 },
  data: { kind: 'material', materialId: 'Water', temperature } as MaterialNodeData,
});
const boundary = materialNode('source-boundary', -200);
const internal = materialNode('source-internal', 100);
const group: Node<AppNodeData> = {
  id: 'source-group',
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '变量系统',
    subgraph: {
      nodes: [boundary, internal],
      edges: [],
      boundaryNodeIds: [boundary.id],
    },
  } as FoldNodeData,
};
const foldEdge: Edge = {
  id: 'source-fold-edge',
  source: group.id,
  target: boundary.id,
  type: 'rate',
  data: { fold: true },
};
const template: UserSystemTemplate = {
  schemaVersion: 1,
  id: 'variable-system',
  name: '变量系统',
  iconUrl: '/oni-icons/ui/tool/box.png',
  createdAt: 1,
  groupId: group.id,
  publicPorts: [{ boundaryNodeId: boundary.id, materialId: 'Water', direction: 'output' }],
  graph: { nodes: [group, boundary], edges: [foldEdge] },
};

let graphId = 0;
const freshGraphId = (prefix: string) => `${prefix}_fresh_${++graphId}`;
let variableId = 0;
const freshVariableId = () => `fresh-variable-${++variableId}`;
const first = instantiateUserSystem(template, { x: 500, y: 200 }, freshGraphId, {
  freshTemperatureVariableId: freshVariableId,
  unavailableTemperatureVariableNames: ['x'],
});
const second = instantiateUserSystem(template, { x: 900, y: 200 }, freshGraphId, {
  freshTemperatureVariableId: freshVariableId,
  unavailableTemperatureVariableNames: ['x', 'x (2)'],
});
if (!first || !second) throw new Error('变量系统实例化失败');

const variableRefs = (nodes: readonly Node<AppNodeData>[]) => {
  const refs: Array<{ nodeId: string; variableId: string; variableName: string; valueC?: number }> = [];
  const visit = (items: readonly Node<AppNodeData>[]) => {
    for (const node of items) {
      if (node.data.kind === 'material') {
        const config = (node.data as MaterialNodeData).temperature;
        if (validTemperatureVariableRef(config)) refs.push({
          nodeId: node.id,
          variableId: config.variableId,
          variableName: config.variableName,
          ...(config.valueC == null ? {} : { valueC: config.valueC }),
        });
      } else if (node.data.kind === 'group') {
        visit((node.data as FoldNodeData).subgraph.nodes);
      }
    }
  };
  visit(nodes);
  return refs;
};
const firstRefs = variableRefs(first.nodes);
const secondRefs = variableRefs(second.nodes);

check('同一系统实例内部的变量成员继续共享一个新 ID',
  firstRefs.length === 3
  && new Set(firstRefs.map((ref) => ref.variableId)).size === 1,
  firstRefs);
check('实例变量 ID 与模板源 ID 隔离',
  firstRefs.every((ref) => ref.variableId !== temperature.variableId),
  firstRefs);
check('重复放置的两个系统不再暗中共享温度变量',
  firstRefs[0]?.variableId !== secondRefs[0]?.variableId,
  { firstRefs, secondRefs });
check('变量名称在现有画布与重复实例之间保持可区分',
  firstRefs.every((ref) => ref.variableName === 'x (2)')
  && secondRefs.every((ref) => ref.variableName === 'x (3)'),
  { firstRefs, secondRefs });
check('实例化不会携带模板上一次求解出的陈旧温度',
  [...firstRefs, ...secondRefs].every((ref) => ref.valueC == null),
  { firstRefs, secondRefs });

if (failures) process.exit(1);
console.log('\n个人系统温度变量实例化回归全部通过 ✅');
