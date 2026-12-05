// 边计算凭证运行态回归：node --import tsx src/explain/edgeInspection.store.check.ts
// 验证 inspectedEdge 是瞬时 UI 状态：不进历史，并随工具、文档替换和边生命周期正确清理。
import { useStore } from '../store';
import { buildEdgeSelectionPresentation } from './edgePresentation';

const st = () => useStore.getState();
const tick = () => new Promise<void>((resolve) => queueMicrotask(resolve));

let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || !detail ? '' : ` ${detail}`}`);
};

const resetRuntime = () => {
  useStore.setState({
    nodes: [],
    edges: [],
    moduleLabels: {},
    balance: [],
    poolBalance: [],
    poolPorts: [],
    conflict: null,
    undetermined: [],
    notice: null,
    historyPast: [],
    historyFuture: [],
    tool: 'hand',
    previewGroup: null,
    inspectedEdge: null,
  });
};

async function seedMainGraph(): Promise<string> {
  resetRuntime();
  const oxygenId = st().addMaterialNode('Oxygen', { x: 0, y: 0 });
  st().addSourceProcess(oxygenId, 'b:Electrolyzer#0');
  await tick();

  const edge = st().edges.find((candidate) => candidate.target === oxygenId)
    ?? st().edges[0];
  if (!edge) throw new Error('无法为检查创建主图边。');

  // 建图只负责准备 fixture；后续每条历史断言从空栈开始。
  useStore.setState({ historyPast: [], historyFuture: [], inspectedEdge: null, tool: 'hand' });
  return edge.id;
}

const inspectionIs = (edgeId: string, groupPath: readonly string[] = []): boolean => {
  const current = st().inspectedEdge;
  return current?.edgeId === edgeId
    && (current.groupPath ?? []).length === groupPath.length
    && groupPath.every((id, index) => current.groupPath?.[index] === id);
};

// ── 查看是运行态，不进入撤销历史 ──────────────────────────────────────────
const mainEdgeId = await seedMainGraph();
const mainPresentation = buildEdgeSelectionPresentation(st().nodes, st().edges, { edgeId: mainEdgeId });
check('主图连线底栏名称使用动态产出语义', mainPresentation?.shortName === '氧气产出', mainPresentation?.shortName);
check('主图连线头部描述保留完整方向', mainPresentation?.route === '电解器 → 氧气', mainPresentation?.route);
const historyBeforeInspect = st().historyPast.length;
const futureBeforeInspect = st().historyFuture.length;
const selectableNodeId = st().nodes[0]?.id;
if (!selectableNodeId) throw new Error('无法为连线互斥选中准备节点。');
useStore.setState({
  nodes: st().nodes.map((node) => ({ ...node, selected: node.id === selectableNodeId })),
});
st().inspectEdge({ edgeId: mainEdgeId });
await tick();
check('inspectEdge 打开主图边', inspectionIs(mainEdgeId));
check('inspectEdge 会取消节点选中', st().nodes.every((node) => !node.selected));
check(
  'inspectEdge 不进入历史',
  st().historyPast.length === historyBeforeInspect && st().historyFuture.length === futureBeforeInspect,
  `past=${st().historyPast.length} future=${st().historyFuture.length}`,
);

// ── 切换到会修改画布的工具时关闭检查器 ────────────────────────────────────
st().deselectAll();
check('deselectAll 同时清除连线选中', st().inspectedEdge === null);
st().inspectEdge({ edgeId: mainEdgeId });
st().onNodesChange([{ id: selectableNodeId, type: 'select', selected: true }]);
check('选中节点会取消连线选中', st().inspectedEdge === null && st().nodes.some((node) => node.id === selectableNodeId && node.selected));

st().inspectEdge({ edgeId: mainEdgeId });
st().setTool('cut');
check('切换到非 hand 工具会清空 inspectedEdge', st().tool === 'cut' && st().inspectedEdge === null);
st().setTool('hand');

// ── undo / redo 都替换文档快照，并关闭旧检查器 ─────────────────────────────
const extraMaterialId = st().addMaterialNode('Water', { x: 480, y: 0 });
await tick();
check('为 undo/redo 准备了一条文档历史', st().historyPast.length === 1 && st().nodes.some((node) => node.id === extraMaterialId));

st().inspectEdge({ edgeId: mainEdgeId });
st().undo();
check(
  'undo 清空 inspectedEdge，原边仍存在',
  st().inspectedEdge === null && st().edges.some((edge) => edge.id === mainEdgeId),
);

st().inspectEdge({ edgeId: mainEdgeId });
st().redo();
check(
  'redo 清空 inspectedEdge，原边仍存在',
  st().inspectedEdge === null
    && st().edges.some((edge) => edge.id === mainEdgeId)
    && st().nodes.some((node) => node.id === extraMaterialId),
);

// ── import / reset 是完整文档替换，不能保留旧边引用 ────────────────────────
const exported = st().exportCanvas();
st().inspectEdge({ edgeId: mainEdgeId });
st().importCanvas(exported);
check(
  'importCanvas 清空 inspectedEdge',
  st().inspectedEdge === null && st().edges.some((edge) => edge.id === mainEdgeId),
);

st().inspectEdge({ edgeId: mainEdgeId });
st().resetCanvas();
check('resetCanvas 清空 inspectedEdge', st().inspectedEdge === null && st().nodes.length === 0 && st().edges.length === 0);

// ── solve：边 id 仍存在则保留；边已消失则清理 ───────────────────────────────
const solvedEdgeId = await seedMainGraph();
st().inspectEdge({ edgeId: solvedEdgeId });
const historyBeforeSolve = st().historyPast.length;
st().solve();
check(
  'solve 后同 id 主图边保留检查状态',
  inspectionIs(solvedEdgeId) && st().edges.some((edge) => edge.id === solvedEdgeId),
);
check('solve 不进入历史', st().historyPast.length === historyBeforeSolve, `history=${st().historyPast.length}`);

useStore.setState({ edges: st().edges.filter((edge) => edge.id !== solvedEdgeId) });
check('边消失但 solve 前仍保留旧运行态引用', inspectionIs(solvedEdgeId));
st().solve();
check('solve 发现边已消失后清空 inspectedEdge', st().inspectedEdge === null);

// ── 一级 fold path：内部边可打开，并能跨 solve 保留 ────────────────────────
resetRuntime();
const groupId = st().addSystemTemplate('steam-turbine-aquatuner-power', { x: 0, y: 0 });
await tick();
const group = groupId ? st().nodes.find((node) => node.id === groupId && node.data.kind === 'group') : undefined;
const innerEdge = group?.data.kind === 'group' ? group.data.subgraph.edges[0] : undefined;
if (!groupId || !innerEdge) throw new Error('无法为检查创建一级折叠子图边。');
const innerPresentation = buildEdgeSelectionPresentation(st().nodes, st().edges, { edgeId: innerEdge.id, groupPath: [groupId] });
check('折叠子图连线也能构建两端展示', !!innerPresentation?.sourceIcon && !!innerPresentation.targetIcon && innerPresentation.route.includes(' → '));

const foldHistoryBeforeInspect = st().historyPast.length;
st().activateEdge({ edgeId: innerEdge.id, groupPath: [groupId] });
check('hand 工具可打开一级 fold path', inspectionIs(innerEdge.id, [groupId]));
check('一级 fold inspect 不进入历史', st().historyPast.length === foldHistoryBeforeInspect);
st().solve();
check('solve 后一级 fold 内同 id 边保留检查状态', inspectionIs(innerEdge.id, [groupId]));

console.log(failures === 0 ? '\n边检查器 store 生命周期全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
