// 撤销/还原回归:npx tsx src/solver/history.check.ts
// 验证:① 文档操作入历史;② 选择/求解派生态不入历史;③ 复合 action/拖拽合并成一条;④ undo 后新操作清空 redo。
import { useStore } from '../store';
import { processById } from '../data/processes';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const reset = () => {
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
};

reset();

// ── 基础新增 / undo / redo ───────────────────────────────────────────────
const matId = st().addMaterialNode('Water', { x: 0, y: 0 });
await tick();
check('新增物质入历史', st().historyPast.length === 1 && st().nodes.length === 1);
st().undo();
check('撤销新增物质', st().nodes.length === 0 && st().historyPast.length === 0 && st().historyFuture.length === 1);
st().redo();
check('还原新增物质', st().nodes.length === 1 && st().nodes[0].id === matId && st().historyPast.length === 1 && st().historyFuture.length === 0);

// selection 只改运行时 UI,不应入历史。
const beforeSelectionHistory = st().historyPast.length;
st().onNodesChange([{ id: matId, type: 'select', selected: true } as any]);
await tick();
check('选择节点不入历史', st().historyPast.length === beforeSelectionHistory);

// ── 配置类语义变化入历史 ────────────────────────────────────────────────
const building = [...processById.values()].find((p) => p.kind === 'building')!;
const procId = st().addProcessNode(building.id, { x: 200, y: 0 });
await tick();
const afterAddProcessHistory = st().historyPast.length;
check('新增驱动是单条历史', afterAddProcessHistory === 2, `history=${afterAddProcessHistory}`);
st().setProcessCount(procId, 5);
await tick();
check('固定数量入历史', st().historyPast.length === afterAddProcessHistory + 1);
st().undo();
const afterUndoCount = st().nodes.find((n) => n.id === procId)?.data as ProcessNodeData | undefined;
check('撤销配置恢复待求', afterUndoCount?.pinned !== true && afterUndoCount?.count == null, `count=${afterUndoCount?.count} pinned=${afterUndoCount?.pinned}`);
st().redo();
const afterRedoCount = st().nodes.find((n) => n.id === procId)?.data as ProcessNodeData | undefined;
check('还原配置恢复固定值', afterRedoCount?.pinned === true && afterRedoCount.count === 5, `count=${afterRedoCount?.count} pinned=${afterRedoCount?.pinned}`);

// ── undo 后新操作清空 redo ───────────────────────────────────────────────
st().undo();
check('撤销后存在 redo', st().historyFuture.length === 1);
st().addMaterialNode('Oxygen', { x: 400, y: 0 });
await tick();
check('新操作清空 redo', st().historyFuture.length === 0);

// ── 物流颜色频道进入历史,可撤销/重做 ───────────────────────────────────
reset();
const dep = st().addMaterialNode('Water', { x: 0, y: 0 });
const wd = st().addMaterialNode('Water', { x: 220, y: 0 });
st().setMaterialTransport(dep, { channel: '#3f8fd8', role: 'deposit', priority: 8 });
st().setMaterialTransport(wd, { channel: '#3f8fd8', role: 'withdraw', priority: 6 });
await tick();
const historyBeforeChannel = st().historyPast.length;
st().setMaterialTransport(wd, { channel: '#e85f5c', role: 'withdraw', priority: 6 });
await tick();
const wdChannel = () => (st().nodes.find((n) => n.id === wd)?.data as MaterialNodeData | undefined)?.transport?.channel;
check('物流频道改色入历史', wdChannel() === '#e85f5c' && st().historyPast.length === historyBeforeChannel + 1,
  `channel=${wdChannel()} history=${st().historyPast.length}`);
st().undo();
check('撤销物流频道改色', wdChannel() === '#3f8fd8');
st().redo();
check('还原物流频道改色', wdChannel() === '#e85f5c');
const restoredTransport = (st().nodes.find((node) => node.id === wd)?.data as MaterialNodeData | undefined)?.transport;
check('撤销重做保留端点方向和优先级', restoredTransport?.role === 'withdraw' && restoredTransport.priority === 6);

// ── 拖拽批处理:多次 position change 只记一条 ─────────────────────────────
reset();
const dragNodeId = st().addMaterialNode('Water', { x: 0, y: 0 });
await tick();
const historyBeforeDrag = st().historyPast.length;
st().beginHistoryBatch();
st().onNodesChange([{ id: dragNodeId, type: 'position', position: { x: 10, y: 0 }, dragging: true } as any]);
st().onNodesChange([{ id: dragNodeId, type: 'position', position: { x: 20, y: 0 }, dragging: true } as any]);
st().onNodesChange([{ id: dragNodeId, type: 'position', position: { x: 30, y: 0 }, dragging: false } as any]);
st().endHistoryBatch();
await tick();
check('拖拽合并为一条历史', st().historyPast.length === historyBeforeDrag + 1, `history=${st().historyPast.length}`);
st().undo();
const draggedBack = st().nodes.find((n) => n.id === dragNodeId);
check('撤销拖拽恢复起点', draggedBack?.position.x === 0 && draggedBack.position.y === 0, `pos=${draggedBack?.position.x},${draggedBack?.position.y}`);

// ── 清空画布可撤销 ─────────────────────────────────────────────────────
st().resetCanvas();
await tick();
check('清空画布入历史', st().nodes.length === 0 && st().historyPast.length > 0);
st().undo();
check('撤销清空恢复画布', st().nodes.some((n) => n.id === dragNodeId));

console.log(fails === 0 ? '\n撤销/还原 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
