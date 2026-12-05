// 折叠系统内部物质公开接口回归：
// pnpm exec tsx src/solver/foldMaterialBoundary.store.check.ts
const storage = new Map<string, string>();
const localStorageShim = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
  key: (index: number) => [...storage.keys()][index] ?? null,
  get length() { return storage.size; },
};
(globalThis as { localStorage?: unknown }).localStorage = localStorageShim;
(globalThis as { window?: unknown }).window = { localStorage: localStorageShim };

const { useStore } = await import('../store');
const { instantiateUserSystem, snapshotUserSystem } = await import('../data/userSystemTemplates');
import type { FoldNodeData, MaterialNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};

useStore.setState({
  nodes: [], edges: [], userSystemTemplates: [], moduleLabels: {},
  balance: [], poolBalance: [], poolPorts: [], conflict: null, diagnostics: [], undetermined: [],
  historyPast: [], historyFuture: [], notice: null, autoSolve: true, solveDirty: false,
});

const groupId = st().addSystemTemplate('steam-turbine-self-cooling', { x: 400, y: 300 });
if (!groupId) throw new Error('无法构建折叠系统接口回归夹具');
const initialGroup = st().nodes.find((node) => node.id === groupId && node.data.kind === 'group');
if (!initialGroup || initialGroup.data.kind !== 'group') throw new Error('缺少折叠系统节点');
const initialData = initialGroup.data as FoldNodeData;
const internalWater = initialData.subgraph.nodes.find((node) => (
  node.data.kind === 'material'
  && (node.data as MaterialNodeData).materialId === 'Water'
  && !initialData.subgraph.boundaryNodeIds.includes(node.id)
));
if (!internalWater || internalWater.data.kind !== 'material') throw new Error('缺少系统内部闭合 Water 节点');
const waterId = internalWater.id;
const baselineProcesses = JSON.stringify(st().solveTrace.processes);
const baselineConflict = st().conflict;

await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
st().setFoldMaterialBoundary([groupId], waterId, { mode: 'interface', direction: 'input' });

const inputGroup = st().nodes.find((node) => node.id === groupId)!;
const inputData = inputGroup.data as FoldNodeData;
const inputChild = inputData.subgraph.nodes.find((node) => node.id === waterId)!;
const inputRoot = st().nodes.find((node) => node.id === waterId)!;
const inputEdge = st().edges.find((edge) => edge.id === `fold:${groupId}:${waterId}:in`);
check('内部闭合物质可声明为系统外部输入',
  inputData.subgraph.boundaryNodeIds.includes(waterId)
  && inputChild.data.kind === 'material'
  && (inputChild.data as MaterialNodeData).foldPortDirection === 'input'
  && inputEdge?.source === waterId
  && inputEdge.target === groupId);
check('系统接口不会写入固定值或污染共享根物质',
  inputRoot.data.kind === 'material'
  && (inputRoot.data as MaterialNodeData).externalPort == null
  && (inputRoot.data as MaterialNodeData).foldPortDirection == null
  && (inputChild.data as MaterialNodeData).externalPort == null,
  `root=${JSON.stringify(inputRoot.data)} child=${JSON.stringify(inputChild.data)}`);
check('只公开接口方向不改变求解结果',
  JSON.stringify(st().solveTrace.processes) === baselineProcesses
  && st().conflict === baselineConflict);
check('一次接口设置只产生一条撤销历史', st().historyPast.length === 1, `history=${st().historyPast.length}`);

await Promise.resolve();
st().setFoldMaterialBoundary([groupId], waterId, { mode: 'interface', direction: 'output' });
const outputGroup = st().nodes.find((node) => node.id === groupId)!;
const outputData = outputGroup.data as FoldNodeData;
const outputChild = outputData.subgraph.nodes.find((node) => node.id === waterId)!;
check('接口可从输入切换为输出且折叠边随之翻转',
  outputChild.data.kind === 'material'
  && (outputChild.data as MaterialNodeData).foldPortDirection === 'output'
  && !st().edges.some((edge) => edge.id === `fold:${groupId}:${waterId}:in`)
  && st().edges.some((edge) => edge.id === `fold:${groupId}:${waterId}:out`
    && edge.source === groupId && edge.target === waterId));

const template = snapshotUserSystem(
  { nodes: st().nodes, edges: st().edges },
  groupId,
  { id: 'system:fold-interface', name: '接口方向回归', createdAt: 1 },
);
const templateGroup = template?.graph.nodes.find((node) => node.id === template.groupId);
const templateChild = templateGroup?.data.kind === 'group'
  ? (templateGroup.data as FoldNodeData).subgraph.nodes.find((node) => node.id === waterId)
  : undefined;
check('保存个人系统时保留子图专属方向和公开端口',
  templateChild?.data.kind === 'material'
  && (templateChild.data as MaterialNodeData).foldPortDirection === 'output'
  && template?.publicPorts.some((port) => port.boundaryNodeId === waterId && port.direction === 'output') === true);

let idCounter = 0;
const instance = template && instantiateUserSystem(
  template,
  { x: 1200, y: 700 },
  (prefix) => `${prefix}:interface:${++idCounter}`,
  { freshTemperatureVariableId: () => `temp:interface:${++idCounter}` },
);
const instanceGroup = instance?.nodes.find((node) => node.id === instance.groupId);
const instanceData = instanceGroup?.data.kind === 'group' ? instanceGroup.data as FoldNodeData : undefined;
const instanceWater = instanceData?.subgraph.nodes.find((node) => (
  node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === 'Water'
));
check('保存后的系统重新放置仍保留接口方向',
  instanceWater?.data.kind === 'material'
  && (instanceWater.data as MaterialNodeData).foldPortDirection === 'output');

await Promise.resolve();
st().setFoldMaterialBoundary([groupId], waterId, null);
const followGroup = st().nodes.find((node) => node.id === groupId)!;
const followData = followGroup.data as FoldNodeData;
const followChild = followData.subgraph.nodes.find((node) => node.id === waterId)!;
const followRoot = st().nodes.find((node) => node.id === waterId)!;
check('切回跟随连接会清除当前卡片方向并收起闭合接口',
  followChild.data.kind === 'material'
  && (followChild.data as MaterialNodeData).foldPortDirection == null
  && !st().edges.some((edge) => edge.id === `fold:${groupId}:${waterId}:in` || edge.id === `fold:${groupId}:${waterId}:out`)
  && followRoot.hidden === true);

await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
st().setFoldMaterialBoundary([groupId], waterId, { mode: 'interface', direction: 'input' });
st().undo();
const undoneGroup = st().nodes.find((node) => node.id === groupId)!;
const undoneChild = (undoneGroup.data as FoldNodeData).subgraph.nodes.find((node) => node.id === waterId)!;
check('撤销可原子恢复接口设置前状态',
  undoneChild.data.kind === 'material'
  && (undoneChild.data as MaterialNodeData).foldPortDirection == null
  && !st().edges.some((edge) => edge.id === `fold:${groupId}:${waterId}:in`));

// 通过个人系统的公开端口把第二张卡片接到同一个根物质；方向仍必须分别属于各自子图。
if (!template) throw new Error('缺少共享接口系统模板');
useStore.setState({ userSystemTemplates: [template] });
st().setFoldMaterialBoundary([groupId], waterId, { mode: 'interface', direction: 'input' });
const secondGroupId = st().addUserSystemForMaterial(template.id, waterId, 'source');
if (!secondGroupId) throw new Error('无法连接第二张共享接口系统');
const sharedSecondGroup = st().nodes.find((node) => node.id === secondGroupId)!;
const sharedSecondData = sharedSecondGroup.data as FoldNodeData;
const sharedSecondWater = sharedSecondData.subgraph.nodes.find((node) => node.id === waterId);
check('两张系统可共享同一个根物质但保留各自接口方向',
  sharedSecondWater?.data.kind === 'material'
  && (sharedSecondWater.data as MaterialNodeData).foldPortDirection === 'output'
  && ((st().nodes.find((node) => node.id === groupId)!.data as FoldNodeData).subgraph.nodes
    .find((node) => node.id === waterId)?.data as MaterialNodeData | undefined)?.foldPortDirection === 'input',
  `A=${JSON.stringify(((st().nodes.find((node) => node.id === groupId)!.data as FoldNodeData).subgraph.nodes.find((node) => node.id === waterId)?.data))} B=${JSON.stringify(sharedSecondWater?.data)}`);

st().setFoldMaterialBoundary([groupId], waterId, null);
const isolatedFirstDirection = (((st().nodes.find((node) => node.id === groupId)!.data as FoldNodeData).subgraph.nodes
  .find((node) => node.id === waterId)?.data) as MaterialNodeData | undefined)?.foldPortDirection;
const isolatedSecondDirection = (((st().nodes.find((node) => node.id === secondGroupId)!.data as FoldNodeData).subgraph.nodes
  .find((node) => node.id === waterId)?.data) as MaterialNodeData | undefined)?.foldPortDirection;
check('按 groupPath 清除一张卡片不会改写共享物质的另一张卡片',
  isolatedFirstDirection == null
  && isolatedSecondDirection === 'output'
  && !st().edges.some((edge) => edge.id === `fold:${groupId}:${waterId}:in` || edge.id === `fold:${groupId}:${waterId}:out`)
  && st().edges.some((edge) => edge.id === `fold:${secondGroupId}:${waterId}:out`),
  `A=${isolatedFirstDirection} B=${isolatedSecondDirection} edges=${st().edges.filter((edge) => (edge.data as { fold?: boolean } | undefined)?.fold).map((edge) => edge.id).join(',')}`);

// 系统接口和全画布结算是两个正交维度：改接口不能清除固定输入、平衡断点或物流端。
st().setExternalPort(waterId, { mode: 'pin', value: -600_000 });
st().setFoldMaterialBoundary([groupId], waterId, { mode: 'interface', direction: 'input' });
const settledInputRoot = st().nodes.find((node) => node.id === waterId);
const settledInputChild = (st().nodes.find((node) => node.id === groupId)?.data as FoldNodeData).subgraph.nodes
  .find((node) => node.id === waterId);
const settledInputRootPort = settledInputRoot?.data.kind === 'material'
  ? (settledInputRoot.data as MaterialNodeData).externalPort
  : undefined;
const settledInputChildPort = settledInputChild?.data.kind === 'material'
  ? (settledInputChild.data as MaterialNodeData).externalPort
  : undefined;
check('修改系统接口不会清除共享物质的全画布结算',
  settledInputRootPort?.mode === 'pin'
  && settledInputRootPort.value === -600_000
  && settledInputChildPort?.mode === 'pin'
  && settledInputChildPort.value === -600_000);

st().setFoldMaterialBoundary([groupId], waterId, null);
const settledFollowRoot = st().nodes.find((node) => node.id === waterId);
const settledFollowRootPort = settledFollowRoot?.data.kind === 'material'
  ? (settledFollowRoot.data as MaterialNodeData).externalPort
  : undefined;
check('切回跟随连接也不会清除全画布结算',
  settledFollowRootPort?.mode === 'pin'
  && settledFollowRootPort.value === -600_000);

// 关闭自动求解只暂停数值求解，不应暂停折叠接口这类结构同步。
st().setExternalPort(waterId, null);
st().setAutoSolve(false);
st().setFoldMaterialBoundary([groupId], waterId, { mode: 'interface', direction: 'output' });
const manualGroup = st().nodes.find((node) => node.id === groupId);
const manualChild = manualGroup?.data.kind === 'group'
  ? (manualGroup.data as FoldNodeData).subgraph.nodes.find((node) => node.id === waterId)
  : undefined;
const manualRoot = st().nodes.find((node) => node.id === waterId);
check('关闭自动求解时接口结构仍立即同步',
  !st().autoSolve
  && st().solveDirty
  && manualChild?.data.kind === 'material'
  && (manualChild.data as MaterialNodeData).foldPortDirection === 'output'
  && manualRoot?.data.kind === 'material'
  && (manualRoot.data as MaterialNodeData).foldPortDirection == null
  && st().edges.some((edge) => edge.id === `fold:${groupId}:${waterId}:out`));

// 公开方向必须与系统内部真实能力相符，不能把单向产物声明成系统输入。
st().setAutoSolve(true);
st().resetCanvas();
const geyserId = st().addProcessNode('g:hot_water', { x: 0, y: 0 });
const geyserWaterId = st().edges.find((edge) => edge.source === geyserId)?.target;
useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: true })) });
const geyserGroupId = st().foldSelection('接口真实性回归');
if (!geyserGroupId || !geyserWaterId) throw new Error('无法构建接口真实性回归夹具');
st().setFoldMaterialBoundary([geyserGroupId], geyserWaterId, { mode: 'interface', direction: 'input' });
const rejectedGeyserGroup = st().nodes.find((node) => node.id === geyserGroupId);
const rejectedGeyserChild = rejectedGeyserGroup?.data.kind === 'group'
  ? (rejectedGeyserGroup.data as FoldNodeData).subgraph.nodes.find((node) => node.id === geyserWaterId)
  : undefined;
check('只生产物质的系统不能反向声明为输入接口',
  rejectedGeyserChild?.data.kind === 'material'
  && (rejectedGeyserChild.data as MaterialNodeData).foldPortDirection == null
  && !!st().notice,
  `direction=${rejectedGeyserChild?.data.kind === 'material' ? (rejectedGeyserChild.data as MaterialNodeData).foldPortDirection : undefined} notice=${st().notice}`);
st().setFoldMaterialBoundary([geyserGroupId], geyserWaterId, { mode: 'interface', direction: 'output' });
const acceptedGeyserGroup = st().nodes.find((node) => node.id === geyserGroupId);
const acceptedGeyserChild = acceptedGeyserGroup?.data.kind === 'group'
  ? (acceptedGeyserGroup.data as FoldNodeData).subgraph.nodes.find((node) => node.id === geyserWaterId)
  : undefined;
check('只生产物质的系统可明确声明为输出接口',
  acceptedGeyserChild?.data.kind === 'material'
  && (acceptedGeyserChild.data as MaterialNodeData).foldPortDirection === 'output');

if (failures > 0) process.exit(1);
console.log('\n折叠系统物质接口回归全部通过 ✅');
