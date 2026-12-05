// 自动模块边界回归：pnpm exec tsx src/solver/rooms.check.ts
import type { Edge, Node } from '@xyflow/react';
import { buildGraphModules } from '../graph/modules';
import type { AppNodeData } from '../types';

let fails = 0;
function check(label: string, cond: boolean, detail?: unknown) {
  if (!cond) {
    fails++;
    console.error(`❌ ${label}`, detail ?? '');
  } else {
    console.log(`✅ ${label}`);
  }
}

const node = (id: string, x: number, y: number, data: AppNodeData): Node<AppNodeData> => ({ id, position: { x, y }, data });
const material = (id: string, materialId: string, x: number, y: number, externalPort?: unknown) =>
  node(id, x, y, { kind: 'material', materialId, externalPort } as AppNodeData);
const procNode = (id: string, x: number, y: number) =>
  node(id, x, y, { kind: 'process', processId: 'b:Campfire#0:WoodLog' } as AppNodeData);
const edge = (id: string, source: string, target: string, data?: Record<string, unknown>): Edge => ({ id, source, target, data });

{
  const nodes = [
    material('mat_a', 'Water', 0, 0),
    procNode('proc_a', 160, 0),
    material('mat_b', 'Oxygen', 500, 0),
    procNode('proc_b', 660, 0),
  ];
  const edges = [edge('e1', 'mat_a', 'proc_a'), edge('e2', 'mat_b', 'proc_b')];
  const modules = buildGraphModules(nodes, edges);
  check('两个断开的计算图自动识别为两个模块', modules.length === 2, modules);
  check('每个模块包含各自的物质和驱动', modules.every((m) => m.memberIds.length === 2), modules);
}

{
  const nodes = [
    material('mat_a', 'Water', 0, 0),
    procNode('proc_a', 160, 0),
    material('mat_b', 'Oxygen', 320, 0),
  ];
  const edges = [edge('e1', 'mat_a', 'proc_a'), edge('e2', 'proc_a', 'mat_b')];
  const modules = buildGraphModules(nodes, edges);
  check('真实物质流边会把节点合成一个模块', modules.length === 1 && modules[0].memberIds.length === 3, modules);
}

{
  const nodes = [
    material('deposit', 'CarbonDioxide', 0, 0, { mode: 'pool', role: 'deposit', pool: '#27a0a6' }),
    material('withdraw', 'CarbonDioxide', 320, 0, { mode: 'pool', role: 'withdraw', pool: '#27a0a6' }),
  ];
  const modules = buildGraphModules(nodes, []);
  check('同色物流频道不会把两个模块合并', modules.length === 2, modules);
}

{
  const nodes = [material('a', 'Water', 0, 0), material('b', 'Water', 200, 0)];
  const modules = buildGraphModules(nodes, [edge('fold', 'a', 'b', { fold: true })]);
  check('折叠视觉边不参与模块划分', modules.length === 2, modules);
}

console.log(fails === 0 ? '\n自动模块边界 全部通过 ✅' : `\n❌ ${fails} 项失败`);
if (fails) process.exit(1);
