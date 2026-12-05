// 闭合账本几何的纯拓扑回归：pnpm exec tsx src/graph/materialLedgerTopology.check.ts
import type { Edge } from '@xyflow/react';
import type { AppNodeData, MaterialNodeData } from '../types';
import {
  closedMaterialLedgerNodeIds,
  closedMaterialLedgerEdgeFlags,
  materialLedgerIsClosed,
} from './materialLedgerTopology';

let failures = 0;
const check = (name: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}`);
};
const material = (id: string, extra: Partial<MaterialNodeData> = {}) => ({
  id,
  data: { kind: 'material', materialId: 'Heat', ...extra } as AppNodeData,
});
const nodes = [material('closed'), material('one-sided'), material('visual-only')];
const edges: Edge[] = [
  { id: 'closed-in', source: 'source', target: 'closed' },
  { id: 'closed-out', source: 'closed', target: 'sink' },
  { id: 'one-sided-in', source: 'source', target: 'one-sided' },
  { id: 'visual-in', source: 'source', target: 'visual-only' },
  { id: 'visual-out', source: 'visual-only', target: 'fold', data: { fold: true } },
];
const closed = closedMaterialLedgerNodeIds(nodes, edges);
check('仅真实双向物质进入闭合几何，单侧与折叠视觉线不能伪造闭合',
  closed.size === 1 && closed.has('closed'));

const externalNodes = [
  material('pin', { externalPort: { mode: 'pin', value: 0 } }),
  material('balance', { externalPort: { mode: 'balance', dir: 'out' } }),
  material('pool', { externalPort: { mode: 'pool', role: 'deposit' } }),
  material('fold-in', { foldPortDirection: 'input' }),
  material('fold-out', { foldPortDirection: 'output' }),
];
const externalEdges: Edge[] = externalNodes.flatMap((node) => [
  { id: `${node.id}-in`, source: 'source', target: node.id },
  { id: `${node.id}-out`, source: node.id, target: 'sink' },
]);
check('零固定值、平衡断点、物流口和双向系统接口都保留普通几何',
  closedMaterialLedgerNodeIds(externalNodes, externalEdges).size === 0
  && externalNodes.every((node) => !materialLedgerIsClosed(node.data as MaterialNodeData, true, true)));

const rootFlags = closedMaterialLedgerEdgeFlags(edges[0], closed);
const nestedFlags = closedMaterialLedgerEdgeFlags(edges[0], closedMaterialLedgerNodeIds([
  material('closed', { foldPortDirection: 'input' }),
], edges));
check('同一节点 id 在根图与系统子图按各自接口分类，不跨层复用',
  !rootFlags.sourceClosedLedger && rootFlags.targetClosedLedger
  && !nestedFlags.sourceClosedLedger && !nestedFlags.targetClosedLedger);

const forged = { ...edges[0], data: { sourceClosedLedger: true, targetClosedLedger: false } };
const fresh = { ...forged.data, ...closedMaterialLedgerEdgeFlags(forged, closed) };
check('展示派生标记覆盖存档字段，而且不修改原始边数据',
  fresh.sourceClosedLedger === false && fresh.targetClosedLedger === true
  && forged.data.sourceClosedLedger === true && forged.data.targetClosedLedger === false);

const mutableNodes = [material('mutable')];
const mutableEdges: Edge[] = [
  { id: 'in', source: 'source', target: 'mutable' },
  { id: 'out', source: 'mutable', target: 'sink' },
];
check('初次扫描能识别闭合节点', closedMaterialLedgerNodeIds(mutableNodes, mutableEdges).has('mutable'));
mutableEdges[1].data = { fold: true };
check('相同数组内原地改为视觉边立即取消闭合，不使用陈旧引用缓存',
  !closedMaterialLedgerNodeIds(mutableNodes, mutableEdges).has('mutable'));
mutableEdges[1].data = undefined;
(mutableNodes[0].data as MaterialNodeData).externalPort = { mode: 'balance' };
check('相同节点对象内原地增加外部端口也立即取消闭合',
  !closedMaterialLedgerNodeIds(mutableNodes, mutableEdges).has('mutable'));
delete (mutableNodes[0].data as MaterialNodeData).externalPort;
check('原地清除外部端口后恢复闭合', closedMaterialLedgerNodeIds(mutableNodes, mutableEdges).has('mutable'));
mutableEdges.pop();
check('相同数组删边变成单侧端点后立即恢复普通几何',
  !closedMaterialLedgerNodeIds(mutableNodes, mutableEdges).has('mutable'));

check('非物质驱动不会因同 id 双向边进入闭合物质集合',
  !closedMaterialLedgerNodeIds([{
    id: 'closed',
    data: { kind: 'process', processId: 'example', recipeIds: [] } as AppNodeData,
  }], edges).has('closed'));

console.log(failures === 0 ? '\n闭合账本几何拓扑回归全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
