import type { MaterialNodeData } from '../types';
import { materialPriorityUpdate } from './materialPriorityUpdate';

let failures = 0;
const check = (label: string, condition: boolean) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`);
  if (!condition) failures++;
};
const node: MaterialNodeData = {
  kind: 'material', materialId: 'Water',
  transport: { channel: 'blue', role: 'withdraw', priority: 3 },
  externalPort: { mode: 'balance', dir: 'in', priority: 2 },
};
const before = JSON.stringify(node);

const transport = materialPriorityUpdate(node, 9, 'transport');
check('点击运输标记只产生该端点的优先级更新，保留方向和通道',
  transport?.target === 'transport' && transport.transport.role === 'withdraw'
    && transport.transport.channel === 'blue' && transport.transport.priority === 9);
const external = materialPriorityUpdate(node, 7, 'external');
check('同节点点击外部输入标记只更新本地输入口，不改运输优先级',
  external?.target === 'external' && external.externalPort.mode === 'balance'
    && external.externalPort.dir === 'in' && external.externalPort.priority === 7);
check('点击节点主体默认选择方向明确的运输口',
  materialPriorityUpdate(node, 4)?.target === 'transport');
check('计算点击动作不直接修改原节点的任一配置', JSON.stringify(node) === before);

const defaultTransport = materialPriorityUpdate(node, 5, 'transport');
const defaultExternal = materialPriorityUpdate(node, 1, 'external');
check('运输默认5与显式外部输入默认1分别恢复默认值',
  defaultTransport?.target === 'transport' && defaultTransport.transport.priority == null
    && defaultExternal?.target === 'external' && defaultExternal.externalPort.mode === 'balance'
    && defaultExternal.externalPort.priority == null);

const retainedBreakpoint: MaterialNodeData = { ...node, surplusPolicy: 'hold' };
check('余量规则保留显式按需输入来源，输入优先级仍可编辑',
  materialPriorityUpdate(retainedBreakpoint, 9, 'external')?.target === 'external'
    && materialPriorityUpdate({ ...retainedBreakpoint, transport: undefined }, 9)?.target === 'external');
check('新余量规则仍可独立设置运输优先级',
  materialPriorityUpdate(retainedBreakpoint, 9, 'transport')?.target === 'transport');

const pending: MaterialNodeData = { ...node, transport: { channel: 'blue' }, externalPort: undefined };
check('待选方向的旧共享点不会被刷优先级偷偷补成送入或取出',
  materialPriorityUpdate(pending, 9, 'transport') == null && materialPriorityUpdate(pending, 9) == null);
check('待选运输口不能把点击误用到共存的外部输入口',
  materialPriorityUpdate({ ...pending, externalPort: node.externalPort }, 9, 'transport') == null);

for (const externalPort of [{ mode: 'balance' as const, dir: 'out' as const }, { mode: 'balance' as const }, { mode: 'pin' as const, value: -2 }]) {
  check(`${externalPort.mode === 'pin' ? '固定输入' : externalPort.dir ? '输出断点' : '默认输出断点'}不响应外部优先级点击，也不误刷运输口`,
    materialPriorityUpdate({ ...node, externalPort }, 8, 'external') == null);
}

const legacy = materialPriorityUpdate({ kind: 'material', materialId: 'Water',
  externalPort: { mode: 'pool', pool: 'blue', role: 'deposit', priority: 2 } }, 8, 'transport');
check('旧pool点击后写独立transport，并保留其显式送入方向',
  legacy?.target === 'transport' && legacy.transport.role === 'deposit'
    && legacy.transport.channel === 'blue' && legacy.transport.priority === 8);
check('非法优先级不写入节点',
  [0, 10, 2.5, NaN].every((priority) => materialPriorityUpdate(node, priority, 'transport') == null));

if (failures) process.exit(1);
console.log('\n运输与本地外部口优先级回归全部通过 ✅');
