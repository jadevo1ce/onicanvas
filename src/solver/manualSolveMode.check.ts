// 手动求解模式回归：npx tsx src/solver/manualSolveMode.check.ts
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};
const processNode = (processId: string) => st().nodes.find((node) => (
  node.data.kind === 'process' && (node.data as ProcessNodeData).processId === processId
));
useStore.setState({
  nodes: [],
  edges: [],
  balance: [],
  poolBalance: [],
  poolPorts: [],
  conflict: null,
  diagnostics: [],
  undetermined: [],
  autoSolve: true,
  solveDirty: false,
});

const oxygen = st().addMaterialNode('Oxygen', { x: 0, y: 0 });
st().addSourceProcess(oxygen, 'b:Electrolyzer#0');
st().addDestProcess(oxygen, 'd:standard');
const duplicant = processNode('d:standard')!;
st().setProcessCount(duplicant.id, 10);
const initialElectrolyzerCount = (processNode('b:Electrolyzer#0')?.data as ProcessNodeData | undefined)?.count;
check('自动模式保持既有即时求解', st().autoSolve && !st().solveDirty && initialElectrolyzerCount != null);

st().setAutoSolve(false);
check('只关闭开关不会让当前有效结果失效', !st().autoSolve && !st().solveDirty && st().balance.length > 0);

st().setProcessCount(duplicant.id, 8);
check('关闭自动计算后配置变化只进入待求', st().solveDirty && st().balance.length === 0 && Object.keys(st().solveTrace.processes).length === 0);
check('用户固定值在待求阶段仍保留', (processNode('d:standard')?.data as ProcessNodeData | undefined)?.count === 8);

st().calculateNow();
const recalculatedCount = (processNode('b:Electrolyzer#0')?.data as ProcessNodeData | undefined)?.count;
check('手动计算会提交新结果并清除待求', !st().solveDirty && st().balance.length > 0 && recalculatedCount != null && recalculatedCount < initialElectrolyzerCount!);

st().setProcessCount(duplicant.id, 9);
check('下一次修改再次进入待求', st().solveDirty);
st().setAutoSolve(true);
check('重新开启自动计算会立即补算', st().autoSolve && !st().solveDirty && st().balance.length > 0);

st().setAutoSolve(false);
const isolated = st().addMaterialNode('Water', { x: 500, y: 0 });
check('手动模式新增裸物质也会提示待求', st().solveDirty);
st().setMaterialTransport(isolated, { channel: '#3f8fd8', role: 'withdraw' });
const pendingTransport = st().nodes.find((node) => node.id === isolated)?.data as MaterialNodeData | undefined;
check('待求阶段保留运输方向与端口，但不发布旧流量或池净额',
  pendingTransport?.transport?.channel === '#3f8fd8'
    && pendingTransport.externalPort == null
    && st().solveDirty && st().balance.length === 0
    && st().poolPorts.length === 1 && st().poolPorts[0].role === 'withdraw'
    && !st().poolPorts[0].determined && st().poolPorts[0].value === 0 && st().poolBalance.length === 0);

const water = st().nodes.find((node) => node.id === isolated && node.data.kind === 'material');
check('新增物质仍保留在源画布', water?.id === isolated);

console.log(failures === 0 ? '\n手动求解模式回归通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
