import type { Edge } from '@xyflow/react';
import type { AppNode, SolverTrace } from '../store';
import { selectionBalanceScope } from './balanceScope';

const material = (id: string, materialId: string, selected = false): AppNode => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  selected,
  data: { kind: 'material', materialId },
});
const processNode = (id: string, selected = false): AppNode => ({
  id,
  type: 'process',
  position: { x: 0, y: 0 },
  selected,
  data: { kind: 'process', processId: 'b:Compost:RotPile', recipeIds: ['b:Compost:RotPile'] },
});
const edge = (id: string, source: string, target: string): Edge => ({ id, source, target, type: 'rate' });

const nodes: AppNode[] = [
  material('food', 'BasicPlantFood'),
  material('sap', 'ForestTree'),
  material('dirt', 'Dirt'),
  material('unrelated', 'RotPile'),
  processNode('selected-a', true),
  processNode('selected-b', true),
  processNode('outside'),
];
const edges: Edge[] = [
  edge('food-in', 'food', 'selected-a'),
  edge('sap-out-a', 'selected-a', 'sap'),
  edge('sap-in-b', 'sap', 'selected-b'),
  edge('dirt-out', 'selected-b', 'dirt'),
  edge('unrelated-out', 'outside', 'unrelated'),
];
const trace: SolverTrace = {
  status: 'determined',
  processes: {},
  edges: {
    'food-in': { value: 100, determined: true, basis: 'single-recipe' },
    'sap-out-a': { value: 50, determined: true, basis: 'single-recipe' },
    'sap-in-b': { value: 20, determined: true, basis: 'single-recipe' },
    'dirt-out': { value: 10, determined: true, basis: 'single-recipe' },
    'unrelated-out': { value: 999, determined: true, basis: 'single-recipe' },
  },
};

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};

const scope = selectionBalanceScope(nodes, edges, trace);
const net = new Map(scope.flowEntries.map((entry) => [entry.materialId, entry.net]));
check('多选时启用框选区域摘要', scope.active, scope);
check('只统计选中过程的输入', net.get('BasicPlantFood') === -100, scope.flowEntries);
check('选区内同物质生产消费按净值抵消', net.get('ForestTree') === 30, scope.flowEntries);
check('只统计选中过程的输出', net.get('Dirt') === 10, scope.flowEntries);
check('选区外过程的流量不会混入', !net.has('RotPile'), scope.flowEntries);

nodes[5].selected = false;
const single = selectionBalanceScope(nodes, edges, trace);
check('单选节点仍保持全图摘要口径', !single.active, single);

console.log(failures === 0 ? '\n框选区域输入输出摘要 全部通过 ✅' : `\n${failures} 项失败 ❌`);
if (failures) process.exit(1);
