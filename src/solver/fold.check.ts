// 驱动整合(折叠)回归:npx tsx src/solver/fold.check.ts
// 折叠是真子图:内部成员移入 group.subgraph,求解时临时 flatten → 折叠/展开前后结果必须一致。
import { findNodeDeep, useStore, type AppNode } from '../store';
import { processById } from '../data/processes';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const matIdOf = (id: string) => { const n = st().nodes.find((x) => x.id === id); return n?.data.kind === 'material' ? (n.data as { materialId: string }).materialId : undefined; };
const nodeFor = (matId: string) => st().nodes.find((n) => n.data.kind === 'material' && (n.data as { materialId: string }).materialId === matId);
const netOf = (matId: string) => st().balance.filter((b) => b.materialId === matId).reduce((s, b) => s + b.net, 0);
const hatchCount = () => { const n = findNodeDeep(st().nodes, pid); return n ? (n.data as { count?: number }).count : undefined; };
const subgraphOf = (groupId: string) => {
  const group = st().nodes.find((n) => n.id === groupId);
  return group?.data.kind === 'group' ? group.data.subgraph : undefined;
};
const subMaterialId = (nodes: AppNode[] | undefined, nodeId: string) => {
  const n = nodes?.find((node) => node.id === nodeId);
  return n?.data.kind === 'material' ? (n.data as MaterialNodeData).materialId : undefined;
};
const subOutputRate = (groupId: string, procNodeId: string, materialId: string) => {
  const subgraph = subgraphOf(groupId);
  const edge = subgraph?.edges.find((e) => e.source === procNodeId && subMaterialId(subgraph.nodes, e.target) === materialId);
  return (edge?.data as { rate?: number } | undefined)?.rate;
};

// ── 建好吃哈奇牧场(吃土产煤/蛋/肉)+ 蛋孵化屠宰(产肉/壳)──
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null, undetermined: [] });
const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch')!;
const pid = st().addProcessNode(hatch.id, { x: 0, y: 0 });
st().setCritterConfig(pid, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' });
st().setProcessCount(pid, 6);
const eggEdge = st().edges.find((e) => e.source === pid && matIdOf(e.target) === 'HatchEgg')!;
st().addEggConversion(eggEdge.target, 'cull:HatchEgg');
st().solve();

// 折叠前快照
const before = { count: hatchCount(), carbon: netOf('Carbon'), meat: netOf('Meat'), shell: netOf('EggShell'), nNodes: st().nodes.length };
check('建好牧场:有台数 + 产煤', before.count === 6 && before.carbon > 0, `count=${before.count} carbon=${Math.round(before.carbon)}`);

// 全选所有节点 → 折叠
useStore.setState({ nodes: st().nodes.map((n) => ({ ...n, selected: true })) });
const gid = st().foldSelection('哈奇组');
check('折叠返回卡片 id', !!gid);

const group = st().nodes.find((n) => n.id === gid);
check('生成 group 卡片节点', group?.data.kind === 'group');
const subgraph = group?.data.kind === 'group' ? group.data.subgraph : undefined;
check('卡片记录了子图', !!subgraph && subgraph.nodes.length > 0 && subgraph.edges.length > 0);
check('哈奇驱动移入子图', !!subgraph?.nodes.find((n) => n.id === pid) && !st().nodes.find((n) => n.id === pid));
check('全部处理的中间蛋节点移入子图', !!subgraph?.nodes.find((n) => n.data.kind === 'material' && (n.data as { materialId: string }).materialId === 'HatchEgg') && !nodeFor('HatchEgg'));
check('边界物质 煤炭 仍可见', nodeFor('Carbon') != null && !nodeFor('Carbon')!.hidden);
check('边界物质 肉 仍可见', nodeFor('Meat') != null && !nodeFor('Meat')!.hidden);
check('有 fold 视觉边', st().edges.some((e) => (e.data as { fold?: boolean })?.fold && (e.source === gid || e.target === gid)));

// 折叠后:求解结果必须不变(视觉聚合)
const after = { count: hatchCount(), carbon: netOf('Carbon'), meat: netOf('Meat'), shell: netOf('EggShell') };
check('台数不变', after.count === before.count, `${after.count} vs ${before.count}`);
check('煤炭净额不变', Math.abs(after.carbon - before.carbon) < 1, `${Math.round(after.carbon)} vs ${Math.round(before.carbon)}`);
check('肉净额不变', Math.abs(after.meat - before.meat) < 1, `${Math.round(after.meat)} vs ${Math.round(before.meat)}`);
check('蛋壳净额不变', Math.abs(after.shell - before.shell) < 0.1, `${after.shell.toFixed(2)} vs ${before.shell.toFixed(2)}`);

const ranchSave = st().exportCanvas();

// ── 展开还原 ──
st().unfoldGroup(gid!);
check('卡片已删', !st().nodes.find((n) => n.id === gid));
check('哈奇驱动恢复显示', st().nodes.find((n) => n.id === pid)?.hidden !== true);
check('蛋恢复显示', nodeFor('HatchEgg')?.hidden !== true);
check('fold 视觉边已删', !st().edges.some((e) => (e.data as { fold?: boolean })?.fold));
const restored = { count: hatchCount(), carbon: netOf('Carbon'), meat: netOf('Meat') };
check('展开后结果不变', restored.count === before.count && Math.abs(restored.carbon - before.carbon) < 1 && Math.abs(restored.meat - before.meat) < 1,
  `count=${restored.count} carbon=${Math.round(restored.carbon)}`);

// 从已展开的画布重新读入折叠存档，确认内部蛋节点没有同时被序列化成外部物质。
st().importCanvas(ranchSave);
st().calculateNow();
const eggs = subgraphOf(gid!)?.nodes.filter((n) => n.data.kind === 'material' && n.data.materialId === 'HatchEgg');
check('读档后哈奇蛋仅存在于牧场内且保留原节点', eggs?.length === 1 && eggs[0].id === eggEdge.target && !nodeFor('HatchEgg'));
check('读档后肉和蛋壳净额不变', Math.abs(netOf('Meat') - before.meat) < 1 && Math.abs(netOf('EggShell') - before.shell) < 0.1);

// ── 画中画内节点配置:旧的顶层-only setter 必须能直接改到子图并立刻重算 ──
useStore.setState({ nodes: [], edges: [], balance: [], conflict: null, undetermined: [] });
const geyserId = st().addProcessNode('g:hot_water', { x: 0, y: 0 });
const geyserBefore = st().nodes.find((n) => n.id === geyserId)?.data as ProcessNodeData | undefined;
const waterBefore = st().edges.find((e) => e.source === geyserId && matIdOf(e.target) === 'Water');
useStore.setState({ nodes: st().nodes.map((n) => ({ ...n, selected: true })) });
const geyserGroup = st().foldSelection('清水泉组');
const foldedBeforeRate = geyserGroup ? subOutputRate(geyserGroup, geyserId, 'Water') : undefined;
st().setGeyserConfig(geyserId, { mode: 'game', gameRateMode: 'average', gameAverageRateGs: 5000 });
const foldedAfterRate = geyserGroup ? subOutputRate(geyserGroup, geyserId, 'Water') : undefined;
const foldedGeyserCfg = findNodeDeep(st().nodes, geyserId)?.data as ProcessNodeData | undefined;
check('画中画内清水泉配置会立即更新子图端口',
  !!geyserGroup && Math.abs((foldedBeforeRate ?? 0) - ((waterBefore?.data as { rate?: number } | undefined)?.rate ?? 0)) < 1e-6
  && (foldedAfterRate ?? 0) > (foldedBeforeRate ?? 0) * 1.5
  && foldedGeyserCfg?.geyser?.gameAverageRateGs === 5000,
  `before=${foldedBeforeRate} after=${foldedAfterRate} cfg=${JSON.stringify(foldedGeyserCfg?.geyser)} initial=${JSON.stringify(geyserBefore?.geyser)}`);

// ── 整合驱动公开接口必须与子图中实际可见的输入/输出一致。
//    Heat 内部既产又耗且 balance 净流量为 0 时，不得被旧 dir='in' 强制画成幽灵输入。──
st().resetCanvas();
const closedHeatProducer = st().addProcessNode('b:LiquidHeater#heat', { x: 0, y: 0 });
st().addRecipeToProcess(closedHeatProducer, 'b:LiquidHeater#heat');
const closedHeatConsumer = st().addProcessNode('b:MassiveHeatSink#0', { x: 420, y: 0 });
st().addRecipeToProcess(closedHeatConsumer, 'b:MassiveHeatSink#0');
const producedHeat = st().edges.find((edge) => edge.source === closedHeatProducer && matIdOf(edge.target) === 'Heat')?.target;
const consumedHeat = st().edges.find((edge) => edge.target === closedHeatConsumer && matIdOf(edge.source) === 'Heat')?.source;
if (producedHeat && consumedHeat) st().mergeMaterialNodes(producedHeat, consumedHeat);
const closedHeatId = producedHeat;
st().setProcessCount(closedHeatProducer, 1);
st().setProcessCount(closedHeatConsumer, 975.36 / 80);
if (closedHeatId) st().setExternalPort(closedHeatId, { mode: 'balance', dir: 'in' });
const closedHeatNet = closedHeatId ? st().balance.find((entry) => entry.nodeId === closedHeatId)?.net : undefined;
useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: true })) });
const closedHeatGroup = st().foldSelection('闭合热量组');
const closedHeatTopNode = closedHeatId ? st().nodes.find((node) => node.id === closedHeatId) : undefined;
const closedHeatFoldEdges = st().edges.filter((edge) => (
  (edge.data as { fold?: boolean } | undefined)?.fold
  && (edge.source === closedHeatId || edge.target === closedHeatId)
));
check('子图 Heat 内部闭合且净流量为零时整合驱动不显示 Heat 输入',
  !!closedHeatGroup && !!closedHeatId && Math.abs(closedHeatNet ?? Infinity) < 1e-3
  && closedHeatTopNode?.hidden === true && closedHeatFoldEdges.length === 0,
  JSON.stringify({ closedHeatNet, hidden: closedHeatTopNode?.hidden, foldEdges: closedHeatFoldEdges }));

if (closedHeatId) st().setExternalPort(closedHeatId, { mode: 'pin', value: -100 });
const explicitHeatNode = closedHeatId ? st().nodes.find((node) => node.id === closedHeatId) : undefined;
const explicitHeatInputEdge = st().edges.find((edge) => (
  (edge.data as { fold?: boolean } | undefined)?.fold
  && edge.source === closedHeatId && edge.target === closedHeatGroup
));
check('画中画显式设置 Heat 输入后整合驱动立即恢复同一输入',
  explicitHeatNode?.hidden === false && !!explicitHeatInputEdge,
  JSON.stringify({ hidden: explicitHeatNode?.hidden, edge: explicitHeatInputEdge }));

if (closedHeatId) st().setExternalPort(closedHeatId, { mode: 'balance', dir: 'in' });
const reclosedHeatNode = closedHeatId ? st().nodes.find((node) => node.id === closedHeatId) : undefined;
check('显式输入重新变为零流量自动口后整合驱动同步收起',
  reclosedHeatNode?.hidden === true
  && !st().edges.some((edge) => (edge.data as { fold?: boolean } | undefined)?.fold
    && (edge.source === closedHeatId || edge.target === closedHeatId)));

if (closedHeatGroup) st().unfoldGroup(closedHeatGroup);
check('展开整合驱动时潜在边界 Heat 恢复可见',
  !!closedHeatId && st().nodes.find((node) => node.id === closedHeatId)?.hidden !== true);

// ── 折叠边界物质合并必须与拖动方向无关。边界主动拖向外部节点时仍保留边界 id，
//    否则顶层节点会消失，而 group.subgraph.boundaryNodeIds 仍引用旧 id。──
const buildHeatSystemMergeCase = () => {
  st().resetCanvas();
  const groupId = st().addSystemTemplate('steam-turbine-aquatuner-power', { x: 0, y: 0 });
  const groupNode = groupId ? st().nodes.find((node) => node.id === groupId) : undefined;
  const boundaryId = groupNode?.data.kind === 'group' ? groupNode.data.subgraph.boundaryNodeIds[0] : undefined;
  const heatSourceId = st().addProcessNode('b:LiquidHeater#heat', { x: -720, y: 0 });
  st().addRecipeToProcess(heatSourceId, 'b:LiquidHeater#heat');
  // 固定产热规模后，系统会反解运行规模并把合并后的共享 Heat 池精确平衡到 0。
  // 这是实际拖拽场景中 fold 可视边曾被错误收起的关键触发条件。
  st().setProcessCount(heatSourceId, 1);
  const producedHeatId = st().edges.find((edge) => edge.source === heatSourceId && matIdOf(edge.target) === 'Heat')?.target;
  const externalId = producedHeatId ?? st().addMaterialNode('Heat', { x: -480, y: 0 });
  return { groupId, boundaryId, externalId, heatSourceId };
};

const activeBoundaryMerge = buildHeatSystemMergeCase();
if (activeBoundaryMerge.boundaryId) {
  // Canvas 调用约定：target=落点外部节点，source=主动拖动的折叠边界。
  st().mergeMaterialNodes(activeBoundaryMerge.externalId, activeBoundaryMerge.boundaryId);
}
const activeBoundaryGroup = activeBoundaryMerge.groupId
  ? st().nodes.find((node) => node.id === activeBoundaryMerge.groupId)
  : undefined;
const activeBoundarySubgraph = activeBoundaryGroup?.data.kind === 'group' ? activeBoundaryGroup.data.subgraph : undefined;
const activeBoundaryNode = activeBoundaryMerge.boundaryId
  ? st().nodes.find((node) => node.id === activeBoundaryMerge.boundaryId)
  : undefined;
const activeBoundaryNet = activeBoundaryMerge.boundaryId
  ? st().balance.find((entry) => entry.nodeId === activeBoundaryMerge.boundaryId)?.net
  : undefined;
check('折叠输入主动拖向外部同名物质时不会消失',
  !!activeBoundaryMerge.groupId && !!activeBoundaryMerge.boundaryId
  && activeBoundaryNode?.data.kind === 'material'
  && (activeBoundaryNode.data as MaterialNodeData).externalPort == null
  && !st().nodes.some((node) => node.id === activeBoundaryMerge.externalId)
  && activeBoundarySubgraph?.boundaryNodeIds.includes(activeBoundaryMerge.boundaryId) === true
  && Math.abs(activeBoundaryNet ?? Infinity) < 1e-3
  && st().edges.some((edge) => edge.source === activeBoundaryMerge.heatSourceId && edge.target === activeBoundaryMerge.boundaryId)
  && st().edges.some((edge) => (edge.data as { fold?: boolean } | undefined)?.fold
    && edge.source === activeBoundaryMerge.boundaryId && edge.target === activeBoundaryMerge.groupId));

const passiveBoundaryMerge = buildHeatSystemMergeCase();
if (passiveBoundaryMerge.boundaryId) {
  // 反向：外部节点主动拖向折叠边界，结果应与上面完全一致。
  st().mergeMaterialNodes(passiveBoundaryMerge.boundaryId, passiveBoundaryMerge.externalId);
}
const passiveBoundaryGroup = passiveBoundaryMerge.groupId
  ? st().nodes.find((node) => node.id === passiveBoundaryMerge.groupId)
  : undefined;
const passiveBoundarySubgraph = passiveBoundaryGroup?.data.kind === 'group' ? passiveBoundaryGroup.data.subgraph : undefined;
const passiveBoundaryNet = passiveBoundaryMerge.boundaryId
  ? st().balance.find((entry) => entry.nodeId === passiveBoundaryMerge.boundaryId)?.net
  : undefined;
check('外部同名物质主动拖向折叠输入时同样保留边界身份',
  !!passiveBoundaryMerge.groupId && !!passiveBoundaryMerge.boundaryId
  && st().nodes.some((node) => node.id === passiveBoundaryMerge.boundaryId)
  && !st().nodes.some((node) => node.id === passiveBoundaryMerge.externalId)
  && passiveBoundarySubgraph?.boundaryNodeIds.includes(passiveBoundaryMerge.boundaryId) === true
  && Math.abs(passiveBoundaryNet ?? Infinity) < 1e-3
  && st().edges.some((edge) => edge.source === passiveBoundaryMerge.heatSourceId && edge.target === passiveBoundaryMerge.boundaryId)
  && st().edges.some((edge) => (edge.data as { fold?: boolean } | undefined)?.fold
    && edge.source === passiveBoundaryMerge.boundaryId && edge.target === passiveBoundaryMerge.groupId));

console.log(fails === 0 ? '\n驱动整合(折叠) 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
