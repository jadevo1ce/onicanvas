// 运输方向来自源配置；求解流量只来自本地端点，外部固定口和断点独立显示。
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider, type NodeProps } from '@xyflow/react';
import { MaterialNode } from './MaterialNode';
import { i18n, initializeI18n } from '../../i18n';
import { useStore, type PoolPortEntry } from '../../store';
import { flowLabel } from '../../data/database';
import type { MaterialNodeData } from '../../types';

await initializeI18n();
await i18n.changeLanguage('zh-CN');

let failures = 0;
const check = (label: string, condition: boolean) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`);
  if (!condition) failures++;
};
type UiState = Pick<ReturnType<typeof useStore.getState>,
  'nodes' | 'edges' | 'poolPorts' | 'poolBalance' | 'balance' | 'tool' | 'solveDirty' | 'solveIncomplete' | 'solveStatus' | 'undetermined' | 'solveTrace'>;
const render = (data: MaterialNodeData, overrides: Partial<UiState> = {}) => {
  const props: NodeProps = {
    id: 'transport_ui', data, type: 'material', selected: false, dragging: false,
    zIndex: 0, selectable: true, deletable: true, draggable: true, isConnectable: false,
    positionAbsoluteX: 0, positionAbsoluteY: 0,
  };
  // SSR 从 Zustand 的 initial snapshot 读取；仅在本次同步渲染内替换展示数据并立即恢复。
  const initial = useStore.getInitialState();
  const saved: UiState = {
    nodes: initial.nodes, edges: initial.edges, poolPorts: initial.poolPorts, poolBalance: initial.poolBalance, balance: initial.balance,
    tool: initial.tool, solveDirty: initial.solveDirty, solveIncomplete: initial.solveIncomplete,
    solveStatus: initial.solveStatus, undetermined: initial.undetermined, solveTrace: initial.solveTrace,
  };
  Object.assign(initial, {
    ...saved, nodes: [{ id: 'transport_ui', position: { x: 0, y: 0 }, data }], edges: [], poolPorts: [], poolBalance: [], balance: [], tool: 'hand', solveDirty: false,
    solveIncomplete: null, solveStatus: 'idle', undetermined: [], ...overrides,
  });
  try {
    return renderToStaticMarkup(createElement(ReactFlowProvider, null, createElement(MaterialNode, props)));
  } finally {
    Object.assign(initial, saved);
  }
};
const water: MaterialNodeData = { kind: 'material', materialId: 'Water', transport: { channel: '#58a65c', role: 'deposit' } };
const pendingDirection = render({ ...water, transport: { channel: '#58a65c', priority: 9 } });
check('缺少方向的旧共享点显示待选，不推断方向、流量或优先级标记',
  pendingDirection.includes('data-material-transport-role="pending"')
    && pendingDirection.includes('/oni-icons/ui/tool/logistics.png') && pendingDirection.includes('待选方向')
    && !pendingDirection.includes('data-transport-flow') && !pendingDirection.includes('/oni-icons/ui/priority/'));

const unsolved = render(water);
check('明确送入但尚无结果时，仍显示方向图标和待求，不制造外部输出',
  unsolved.includes('data-material-transport="#58a65c"') && unsolved.includes('/oni-icons/LiquidPump.png')
    && unsolved.includes('流量待求') && !unsolved.includes('/oni-icons/boundary/'));
const withdrawing = render({ ...water, transport: { ...water.transport!, role: 'withdraw' } });
check('取出端使用对应相态取出图标，不伪装成外部输入',
  withdrawing.includes('/oni-icons/LiquidVent.png') && withdrawing.includes('取自')
    && !withdrawing.includes('/oni-icons/boundary/input.png'));

for (const [value, icon] of [[-2, 'input'], [2, 'output']] as const) {
  const html = render({ ...water, externalPort: { mode: 'pin', value } });
  check(`运输与固定${icon === 'input' ? '输入' : '输出'}同时显示，互不覆盖`,
    html.includes('data-material-priority-target="transport"')
      && html.includes('data-material-priority-target="external"')
      && html.includes(`/oni-icons/boundary/${icon}.png`) && html.includes('text-blue-600'));
}
const breakpoint = render({ ...water, externalPort: { mode: 'balance', dir: 'out', priority: 9 } });
check('只有运输去处的端点不显示保存的平衡断点或来源优先级',
  breakpoint.includes('/oni-icons/LiquidPump.png') && breakpoint.includes('data-material-settlement="normal"')
    && !breakpoint.includes('/oni-icons/ui/priority/9.png'));

for (const role of ['deposit', 'withdraw'] as const) {
  const legacy = render({ kind: 'material', materialId: 'Water', externalPort: { mode: 'pool', pool: '#58a65c', role, priority: 9 } });
  const current = render({ ...water, transport: { channel: '#58a65c', role, priority: 9 } });
  check(`旧 ${role} 保留显式方向和优先级，与独立transport外观一致`,
    legacy === current && legacy.includes('/oni-icons/ui/priority/9.png'));
}
check('默认优先级5平时隐藏，优先级工具打开时显示',
  !unsolved.includes('/oni-icons/ui/priority/5.png')
    && render(water, { tool: 'priority' }).includes('/oni-icons/ui/priority/5.png'));

const port: PoolPortEntry = {
  edgeId: 'transport_edge', matNodeId: 'transport_ui', poolNodeId: 'pool', poolName: '#58a65c',
  materialId: 'Water', role: 'deposit', value: 12.5, determined: true,
};
const solved = render(water, {
  poolPorts: [port, { ...port, matNodeId: 'other', edgeId: 'other_edge', value: 900 }],
  poolBalance: [{ poolNodeId: 'pool', materialId: 'Water', deposited: 1000, withdrawn: 1000, net: 0, determined: true }],
});
check('仅显示本地端点转运量，不复制其他节点流量或池的总吞吐',
  solved.includes('data-transport-flow="determined"') && solved.includes(`+${flowLabel('Water', 12.5)}`)
    && !solved.includes(flowLabel('Water', 900)) && !solved.includes(flowLabel('Water', 1000)));

const varying: PoolPortEntry = {
  ...port, determined: false, value: 0, range: { min: 544, max: 625 }, indeterminateReason: 'multiple-solutions',
};
const range = render(water, { poolPorts: [varying] });
const withdrawal = render({ ...water, transport: { ...water.transport!, role: 'withdraw' } },
  { poolPorts: [{ ...varying, role: 'withdraw' }] });
check('多解端点按本地单位显示上下限，符号描述运输方向，不显示占位零',
  range.includes('data-transport-flow="range"') && range.includes('+(326.4–375 kg/周期)')
    && withdrawal.includes('−(326.4–375 kg/周期)') && range.includes('各端的最大值未必能同时达到'));
for (const patch of [
  { materialId: 'DirtyWater' }, { poolName: '#e85f5c' }, { role: 'withdraw' as const },
  { range: { min: 1, max: 1 + 1e-10 } }, { range: { min: -1, max: 0 } }, { range: { min: 0, max: Infinity } },
]) {
  const html = render(water, { poolPorts: [{ ...varying, ...patch }] });
  check('端点已变更、范围无效或舍入后无法区分时隐藏旧上下限 ' + JSON.stringify(patch),
    !html.includes('data-transport-flow="range"') && !html.includes('各端的最大值'));
}
const unknown = render(water, { poolPorts: [{ ...port, range: varying.range, determined: false, indeterminateReason: 'verification-incomplete' }] });
check('未认证端点仅显示待验证，不泄漏代表数值',
  unknown.includes('流量待验证') && !unknown.includes(`+${flowLabel('Water', 12.5)}`) && !unknown.includes('326.4'));
for (const overrides of [
  { solveDirty: true },
  { solveStatus: 'running' as const },
  { solveIncomplete: { reason: 'integer-node-budget' as const, exploredNodes: 0, nodeBudget: 0 } },
]) {
  const html = render(water, { poolPorts: [port], ...overrides });
  const stale = render(water, { poolPorts: [varying], ...overrides });
  check(`${Object.keys(overrides)[0]} 同时清除上次的范围和提示`,
    stale.includes('流量待求') && !stale.includes('326.4') && !stale.includes('各端的最大值'));
  check(`${Object.keys(overrides)[0]} 不显示上次已算端点流量，方向配置仍保留`,
    html.includes('流量待求') && html.includes('data-material-transport-role="deposit"')
      && !html.includes(`+${flowLabel('Water', 12.5)}`));
}
const wrongDirection = render({ ...water, transport: { ...water.transport!, role: 'withdraw' } }, { poolPorts: [port] });
const wrongChannel = render({ ...water, transport: { channel: '#e85f5c', role: 'deposit' } }, { poolPorts: [port] });
check('改变方向或通道后不能误用旧端点数值',
  [wrongDirection, wrongChannel].every((html) => html.includes('流量待求') && !html.includes(flowLabel('Water', 12.5))));

const knownPort = render(water, {
  poolPorts: [port], undetermined: ['transport_ui'],
  solveTrace: { ...useStore.getInitialState().solveTrace, nodeReasons: { transport_ui: 'verification-incomplete' } },
});
check('节点其他部分待验证不会抹掉本端已认证的流量', knownPort.includes('data-transport-flow="determined"'));
const disconnected = render({ kind: 'material', materialId: 'Water', externalPort: { mode: 'balance', dir: 'out' } });
check('关闭运输后成为孤立端点，保存的断点不生效',
  !disconnected.includes('data-material-transport') && disconnected.includes('data-material-settlement="normal"'));

await i18n.changeLanguage('en');
const english = render(water, { poolPorts: [port] });
const englishRange = render(water, { poolPorts: [varying] });
check('英文范围显示本端上下限和联动说明', englishRange.includes('+(326.4–375 kg/cycle)')
  && englishRange.includes('may reach their maxima in different solutions'));
const englishPending = render({ ...water, transport: { channel: '#58a65c' } });
check('英文说明区分端点流量和图外净额，并明确待选方向',
  english.includes('Send to') && english.includes('transfer must not be counted again as external exchange')
    && englishPending.includes('Choose direction'));
check('英文说明无送入端才自动输入，零流量送入端仍禁止补入，且池不自动外排',
  english.includes('With no Send endpoint, the pool imports automatically')
    && english.includes('Any Send endpoint, even at zero flow, restricts supply to the graph')
    && english.includes('shortages do not trigger imports')
    && english.includes('The pool never exports automatically'));

if (failures) process.exit(1);
console.log('\n有向运输端点 UI 回归全部通过 ✅');
