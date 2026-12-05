// 闭合账本三态与冲突局部值回归：
// pnpm exec tsx src/components/nodes/closedMaterialLedgerPresentation.check.ts
import type { Edge } from '@xyflow/react';
import type { AppNode } from '../../store';
import type { MaterialNodeData, ProcessNodeData } from '../../types';
import {
  closedMaterialLedgerState,
  edgeTouchesConflictedClosedLedger,
} from './closedMaterialLedgerPresentation';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `\n   ${JSON.stringify(detail)}`}`);
};

const processNode = (id: string): AppNode => ({
  id,
  type: 'process',
  position: { x: 0, y: 0 },
  data: { kind: 'process', processId: `test:${id}`, recipeIds: [] } as ProcessNodeData,
});
const materialNode = (id: string, data: Omit<MaterialNodeData, 'kind'>): AppNode => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', ...data } as MaterialNodeData,
});

const source = processNode('source');
const sink = processNode('sink');
const heat = materialNode('heat', { materialId: 'Heat' });
const nodes = [source, heat, sink];
const edges: Edge[] = [
  { id: 'hot', source: source.id, target: heat.id, data: { label: '100 MDTU/周期' } },
  { id: 'cold', source: heat.id, target: sink.id, data: { label: '100 MDTU/周期' } },
];

check('已计算且守恒的双向连接物质是有效闭合账本',
  closedMaterialLedgerState(nodes, edges, heat.id, heat.data as MaterialNodeData, {
    solveDirty: false,
    conflicted: false,
  }) === 'valid');
check('配置修改后尚未计算时闭合账本显示待求',
  closedMaterialLedgerState(nodes, edges, heat.id, heat.data as MaterialNodeData, {
    solveDirty: true,
    conflicted: false,
  }) === 'pending');
check('闭合账本冲突优先于待求，局部数值不得伪装成有效解',
  closedMaterialLedgerState(nodes, edges, heat.id, heat.data as MaterialNodeData, {
    solveDirty: true,
    conflicted: true,
  }) === 'conflict'
  && edgeTouchesConflictedClosedLedger(nodes, edges, edges[0], new Set([heat.id]))
  && edgeTouchesConflictedClosedLedger(nodes, edges, edges[1], new Set([heat.id])));

const externallyPinned = materialNode('pinned', {
  materialId: 'Heat',
  externalPort: { mode: 'pin', value: 0 },
});
const systemPort = materialNode('system-port', {
  materialId: 'Heat',
  foldPortDirection: 'input',
});
const oneSided = materialNode('one-sided', { materialId: 'Heat' });
const nonClosedNodes = [source, sink, externallyPinned, systemPort, oneSided];
const nonClosedEdges: Edge[] = [
  { id: 'pin-in', source: source.id, target: externallyPinned.id },
  { id: 'pin-out', source: externallyPinned.id, target: sink.id },
  { id: 'port-in', source: source.id, target: systemPort.id },
  { id: 'port-out', source: systemPort.id, target: sink.id },
  { id: 'one-sided-in', source: source.id, target: oneSided.id },
];
check('显式全局结算、系统公开端口和单侧开口都不冒充闭合账本',
  [externallyPinned, systemPort, oneSided].every((node) => (
    closedMaterialLedgerState(nonClosedNodes, nonClosedEdges, node.id, node.data as MaterialNodeData, {
      solveDirty: false,
      conflicted: false,
    }) == null
  )));

console.log(failures === 0
  ? '\n闭合账本三态回归全部通过 ✅'
  : `\n闭合账本三态回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
