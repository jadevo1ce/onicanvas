// 物质节点复制回归: pnpm exec tsx src/solver/duplicateMaterial.check.ts
import { useStore } from '../store';
import type { MaterialNodeData } from '../types';

const st = () => useStore.getState();
const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};

useStore.setState({
  nodes: [],
  edges: [],
  moduleLabels: {},
  balance: [],
  poolBalance: [],
  poolPorts: [],
  conflict: null,
  undetermined: [],
  historyPast: [],
  historyFuture: [],
});

const water = st().addMaterialNode('Water', { x: 40, y: 80 });
st().setMaterialTransport(water, { channel: '#58a65c', role: 'deposit', priority: 7 });
st().setExternalPort(water, { mode: 'balance' });
st().onNodesChange([{ id: water, type: 'select', selected: true } as any]);
await tick();

const beforeHistory = st().historyPast.length;
const copiedIds = st().duplicateSelectedMaterialNodes();
await tick();
const copy = st().nodes.find((n) => n.id === copiedIds[0]);
const copyData = copy?.data as MaterialNodeData | undefined;
const original = st().nodes.find((n) => n.id === water);

check('复制选中物质节点返回新 id', copiedIds.length === 1 && copiedIds[0] !== water);
check('复制节点保留物质类型', copyData?.kind === 'material' && copyData.materialId === 'Water');
check('复制节点保留独立的运输关联和平衡断点', copyData?.transport?.channel === '#58a65c' && copyData.transport.role === 'deposit'
  && copyData.transport.priority === 7 && copyData.externalPort?.mode === 'balance');
check('复制节点位置偏移', copy?.position.x === 172 && copy.position.y === 152, `pos=${copy?.position.x},${copy?.position.y}`);
check('复制后新节点被选中且原节点取消选中', copy?.selected === true && original?.selected !== true);
check('复制不复制连线', st().edges.length === 0);
check('复制操作进入历史', st().historyPast.length === beforeHistory + 1, `history=${st().historyPast.length}`);

console.log(fails === 0 ? '\n物质节点复制 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exitCode = fails === 0 ? 0 : 1;
