// 内置系统回归：公开端口进入物质候选，点击后原子放置并连接。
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
const { SYSTEM_TEMPLATES, matchesSystemPublicPort } = await import('../data/systemTemplates');
const { foldSystemContentRevision } = await import('../data/userSystemTemplates');
import type { FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 0.001) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

const reset = () => useStore.setState({
  nodes: [], edges: [], userSystemTemplates: [], moduleLabels: {},
  balance: [], poolBalance: [], poolPorts: [], conflict: null, undetermined: [],
  historyPast: [], historyFuture: [], notice: null,
});

const template = SYSTEM_TEMPLATES.find((candidate) => candidate.id === 'steam-turbine-aquatuner-power')!;
const selfCoolingTemplate = SYSTEM_TEMPLATES.find((candidate) => candidate.id === 'steam-turbine-self-cooling')!;
check('内置热电系统声明 Heat 输入公开端口',
  template.publicPorts.some((port) => matchesSystemPublicPort(port, 'Heat', undefined, 'input')));
check('内置热电系统不会进入 Heat 来源候选',
  !template.publicPorts.some((port) => matchesSystemPublicPort(port, 'Heat', undefined, 'output')));
check('涡轮自冷系统声明唯一 Heat 输入公开端口',
  selfCoolingTemplate.name === '涡轮自冷系统'
    && selfCoolingTemplate.publicPorts.length === 1
    && selfCoolingTemplate.publicPorts.some((port) => matchesSystemPublicPort(port, 'Heat', undefined, 'input')));

reset();
const heatAnchorId = st().addMaterialNode('Heat', { x: 100, y: 200 });
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const groupId = st().addBuiltinSystemForMaterial(template.id, heatAnchorId, 'dest');
const group = groupId ? st().nodes.find((node) => node.id === groupId && node.data.kind === 'group') : undefined;
const groupData = group?.data.kind === 'group' ? group.data as FoldNodeData : undefined;
const connectedHeatId = groupId
  ? st().edges.find((edge) => (
      !!(edge.data as { fold?: boolean } | undefined)?.fold
      && edge.target === groupId
      && st().nodes.some((node) => (
        node.id === edge.source
        && node.data.kind === 'material'
        && (node.data as MaterialNodeData).materialId === 'Heat'
      ))
    ))?.source
  : undefined;

check('从 Heat 输出候选可直接放置内置热电系统', !!groupId && !!groupData);
check('内置去处系统放在物质节点右侧',
  group?.position.x === 440 && group.position.y === 200,
  JSON.stringify(group?.position));
check('放置后合并 Heat 边界并保留系统连线',
  !!connectedHeatId
    && groupData?.subgraph.boundaryNodeIds.includes(connectedHeatId) === true
    && st().nodes.find((node) => node.id === connectedHeatId)?.position.x === 100
    && st().nodes.find((node) => node.id === connectedHeatId)?.position.y === 200);
const connectedHeatRoot = st().nodes.find((node) => node.id === connectedHeatId);
const connectedHeatChild = groupData?.subgraph.nodes.find((node) => node.id === connectedHeatId);
check('内置系统公开口方向只保存在所属子图，不污染共享根物质',
  connectedHeatRoot?.data.kind === 'material'
    && (connectedHeatRoot.data as MaterialNodeData).foldPortDirection == null
    && (connectedHeatRoot.data as MaterialNodeData).externalPort == null
    && connectedHeatChild?.data.kind === 'material'
    && (connectedHeatChild.data as MaterialNodeData).externalPort == null
    && (connectedHeatChild.data as MaterialNodeData).foldPortDirection === 'input');
check('放置并连接内置系统只产生一次撤销记录', st().historyPast.length === 1, `history=${st().historyPast.length}`);
check('内置系统连接成功后给出明确提示', st().notice?.includes('已添加「涡轮液冷热电系统」') === true);
check('内置系统记录来源与放置完成后的初始指纹',
  groupData?.systemOrigin?.source === 'builtin'
    && groupData.systemOrigin.templateId === template.id
    && foldSystemContentRevision(groupData) === groupData.systemOrigin.baselineRevision);
const pristineSaveId = groupId ? st().saveFoldAsUserSystem(groupId) : undefined;
check('未修改的内置系统不能重复保存到系统库',
  !pristineSaveId && st().userSystemTemplates.length === 0 && st().notice?.includes('修改后') === true);
st().undo();
check('一次撤销会整体移除系统并恢复原 Heat 锚点',
  st().nodes.some((node) => node.id === heatAnchorId && node.data.kind === 'material')
    && !st().nodes.some((node) => node.id === groupId));

reset();
const stableHeatId = st().addMaterialNode('Heat', { x: 120, y: 240 });
const stableWaterId = st().addMaterialNode('Water', { x: 280, y: 360 });
const stableSteamId = st().addMaterialNode('Steam', { x: 440, y: 480 });
st().setExternalPort(stableHeatId, { mode: 'pin', value: -123.45 });
const stableBefore = new Map(st().nodes.map((node) => [node.id, {
  position: { ...node.position },
  data: JSON.stringify(node.data),
}] as const));
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const stableConnectedId = st().addBuiltinSystemForMaterial(selfCoolingTemplate.id, stableHeatId, 'dest');
const stableConnectedGroup = stableConnectedId
  ? st().nodes.find((node) => node.id === stableConnectedId && node.data.kind === 'group')
  : undefined;
const stableConnectedData = stableConnectedGroup?.data.kind === 'group'
  ? stableConnectedGroup.data as FoldNodeData
  : undefined;
check('连接内置系统保留已有物质节点 id 与明确外部口配置',
  !!stableConnectedId
    && stableConnectedData?.subgraph.boundaryNodeIds.includes(stableHeatId) === true
    && JSON.stringify(st().nodes.find((node) => node.id === stableHeatId)?.data) === stableBefore.get(stableHeatId)?.data);
check('连接内置系统不会移动同名或相邻的既有物质节点',
  [stableHeatId, stableWaterId, stableSteamId].every((id) => {
    const beforeNode = stableBefore.get(id);
    const afterNode = st().nodes.find((node) => node.id === id);
    return !!beforeNode && !!afterNode
      && afterNode.position.x === beforeNode.position.x
      && afterNode.position.y === beforeNode.position.y;
  }));
check('折叠模板不会保存一次性自动定位标记',
  stableConnectedData?.subgraph.nodes.every((node) => !('autoPlacement' in node)) === true);
const stableBaselineRevision = stableConnectedData?.systemOrigin?.baselineRevision;
const solvedHeatDisplayState = (data: FoldNodeData | undefined) => JSON.stringify({
  counts: data?.subgraph.nodes
    .filter((node) => node.data.kind === 'process')
    .map((node) => (node.data as ProcessNodeData).count),
  edgeLabels: data?.subgraph.edges.map((edge) => (edge.data as { label?: unknown } | undefined)?.label),
  heatPin: (data?.subgraph.nodes.find((node) => node.id === stableHeatId)?.data as MaterialNodeData | undefined)
    ?.externalPort,
});
const solvedHeatDisplayBefore = solvedHeatDisplayState(stableConnectedData);
st().setExternalPort(stableHeatId, { mode: 'pin', value: -246.9 });
const heatRescaledGroup = stableConnectedId
  ? st().nodes.find((node) => node.id === stableConnectedId && node.data.kind === 'group')
  : undefined;
const heatRescaledData = heatRescaledGroup?.data.kind === 'group'
  ? heatRescaledGroup.data as FoldNodeData
  : undefined;
check('外部 Heat 数量变化会实际刷新求解及展示回填',
  solvedHeatDisplayState(heatRescaledData) !== solvedHeatDisplayBefore);
check('仅求解出的 Heat 数量、未固定台数与边标签变化不会误标内置系统已修改',
  !!heatRescaledData
    && !!stableBaselineRevision
    && foldSystemContentRevision(heatRescaledData) === stableBaselineRevision);
const stableBoundaryIds = new Set(stableConnectedData?.subgraph.boundaryNodeIds ?? []);
const stableInternalPositions = new Map((stableConnectedData?.subgraph.nodes ?? [])
  .filter((node) => !stableBoundaryIds.has(node.id))
  .map((node) => [node.id, { ...node.position }] as const));
if (stableConnectedId) st().unfoldGroup(stableConnectedId);
check('展开内置系统不会复活自动定位并重新推开内部节点',
  [...stableInternalPositions].every(([id, position]) => {
    const node = st().nodes.find((candidate) => candidate.id === id);
    return !!node
      && !('autoPlacement' in node)
      && node.position.x === position.x
      && node.position.y === position.y;
  }));

// 回归：根画布已经存在与模板同名的 Water / Steam / Heat 以及同类驱动时，
// 系统模板必须在隔离图中构建，不能借用旧节点后再把旧图折进系统。
reset();
const existingTurbineId = st().addProcessNode('b:SteamTurbine2#thermal', { x: 80, y: 60 });
st().setSteamTurbineConfig(existingTurbineId, { steamTempC: 125, openInlets: 5 });
st().setProcessCount(existingTurbineId, 1);
const existingAquatunerId = st().addProcessNode('b:LiquidConditioner#heatTransfer', { x: 480, y: 320 });
st().setHeatTransferConfig(existingAquatunerId, { coolantId: 'Water', flowKgS: 10 });
await Promise.resolve();
const existingNodeIds = new Set(st().nodes.map((node) => node.id));
const existingNodeSnapshots = new Map(st().nodes.map((node) => [node.id, {
  position: { ...node.position },
  data: JSON.stringify(node.data),
}] as const));
const stableEdgeSnapshot = (edge: ReturnType<typeof st>['edges'][number]) => (
  JSON.stringify({ ...edge, selected: false })
);
const existingEdgeSnapshots = new Map(st().edges.map((edge) => [edge.id, stableEdgeSnapshot(edge)] as const));
useStore.setState({ historyPast: [], historyFuture: [] });
const isolatedGroupId = st().addSystemTemplate(selfCoolingTemplate.id, { x: 900, y: 520 });
await Promise.resolve();
const isolatedGroup = isolatedGroupId
  ? st().nodes.find((node) => node.id === isolatedGroupId && node.data.kind === 'group')
  : undefined;
const isolatedGroupData = isolatedGroup?.data.kind === 'group'
  ? isolatedGroup.data as FoldNodeData
  : undefined;
const postPlacementNodeIds = new Set(st().nodes.map((node) => node.id));
check('已有同名物质网络时，放置系统不会移动或改写任何旧节点',
  !!isolatedGroupId && [...existingNodeSnapshots].every(([id, snapshot]) => {
    const node = st().nodes.find((candidate) => candidate.id === id);
    return !!node
      && node.position.x === snapshot.position.x
      && node.position.y === snapshot.position.y
      && JSON.stringify(node.data) === snapshot.data;
  }));
check('已有同名物质网络时，旧边的端点和数据保持原样',
  [...existingEdgeSnapshots].every(([id, snapshot]) => (
    stableEdgeSnapshot(st().edges.find((edge) => edge.id === id)!) === snapshot
  )));
check('新系统子图完全使用新 id，不会吞入旧 Water、Steam、Heat 或驱动节点',
  isolatedGroupData?.subgraph.nodes.every((node) => !existingNodeIds.has(node.id)) === true);
check('独立放置的新系统不会生成连接旧图的跨图边',
  st().edges.every((edge) => {
    const sourceWasExisting = existingNodeIds.has(edge.source);
    const targetWasExisting = existingNodeIds.has(edge.target);
    if (sourceWasExisting === targetWasExisting) return true;
    return !postPlacementNodeIds.has(edge.source) || !postPlacementNodeIds.has(edge.target);
  }));
st().undo();
const undoNodeMismatches = [...existingNodeSnapshots].filter(([id, snapshot]) => {
  const node = st().nodes.find((candidate) => candidate.id === id);
  return !node
    || node.position.x !== snapshot.position.x
    || node.position.y !== snapshot.position.y
    || JSON.stringify(node.data) !== snapshot.data;
}).map(([id]) => id);
const undoEdgeMismatches = [...existingEdgeSnapshots].filter(([id, snapshot]) => (
  stableEdgeSnapshot(st().edges.find((edge) => edge.id === id)!) !== snapshot
)).map(([id]) => id);
check('隔离构建仍保持一次撤销，撤销后完整回到原有网络',
  st().nodes.length === existingNodeSnapshots.size
    && st().edges.length === existingEdgeSnapshots.size
    && undoNodeMismatches.length === 0
    && undoEdgeMismatches.length === 0,
  `nodes=${st().nodes.length}/${existingNodeSnapshots.size} edges=${st().edges.length}/${existingEdgeSnapshots.size} nodeMismatch=${undoNodeMismatches.join(',')} edgeMismatch=${undoEdgeMismatches.join(',')}`);

reset();
const editableBuiltinId = st().addSystemTemplate(template.id, { x: 300, y: 240 })!;
const editableBuiltin = st().nodes.find((node) => node.id === editableBuiltinId && node.data.kind === 'group')!;
const editableBuiltinData = editableBuiltin.data as FoldNodeData;
const firstEditableProcess = editableBuiltinData.subgraph.nodes.find((node) => node.data.kind === 'process')!;
const processBeforeCanvasHide = JSON.stringify(firstEditableProcess.data);
const subgraphEdgeCountBeforeCanvasHide = editableBuiltinData.subgraph.edges.length;
st().setFoldMemberCanvasVisible(editableBuiltinId, firstEditableProcess.id, false);
const hiddenBuiltin = st().nodes.find((node) => node.id === editableBuiltinId && node.data.kind === 'group')!;
const hiddenBuiltinData = hiddenBuiltin.data as FoldNodeData;
check('关闭内部节点摘要只记录画布隐藏偏好，不删除过程或内部边',
  hiddenBuiltinData.canvasHiddenNodeIds?.includes(firstEditableProcess.id) === true
    && hiddenBuiltinData.subgraph.nodes.some((node) => node.id === firstEditableProcess.id && JSON.stringify(node.data) === processBeforeCanvasHide)
    && hiddenBuiltinData.subgraph.edges.length === subgraphEdgeCountBeforeCanvasHide);
st().setFoldMemberCanvasVisible(editableBuiltinId, firstEditableProcess.id, true);
const restoredBuiltin = st().nodes.find((node) => node.id === editableBuiltinId && node.data.kind === 'group')!;
check('重新开启内部节点摘要会恢复显示且不留下多余隐藏记录',
  !(restoredBuiltin.data as FoldNodeData).canvasHiddenNodeIds?.includes(firstEditableProcess.id));
const firstChild = (editableBuiltin.data as FoldNodeData).subgraph.nodes[0];
st().setFoldPreviewPositions(editableBuiltinId, {
  [firstChild.id]: { x: firstChild.position.x + 1, y: firstChild.position.y },
});
const duplicateBuiltinNameId = st().saveFoldAsUserSystem(editableBuiltinId);
check('修改后的内置系统若仍与系统目录重名会明确报错',
  !duplicateBuiltinNameId && st().notice?.includes('已存在') === true);
st().renameGroup(editableBuiltinId, '涡轮液冷热电系统·自定义');
const customizedTemplateId = st().saveFoldAsUserSystem(editableBuiltinId);
const customizedTemplate = st().userSystemTemplates.find((candidate) => candidate.id === customizedTemplateId);
const customizedGroup = customizedTemplate?.graph.nodes.find((node) => node.id === customizedTemplate.groupId);
check('修改并改名后可以保存为自定义系统且不继承内置标识',
  !!customizedTemplateId
    && customizedTemplate?.name === '涡轮液冷热电系统·自定义'
    && customizedGroup?.data.kind === 'group'
    && !(customizedGroup.data as FoldNodeData).systemOrigin);

reset();
const wrongSideAnchor = st().addMaterialNode('Heat', { x: 0, y: 0 });
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const nodeCountBeforeReject = st().nodes.length;
const rejectedGroupId = st().addBuiltinSystemForMaterial(template.id, wrongSideAnchor, 'source');
check('内置热电系统不能作为 Heat 来源放置',
  !rejectedGroupId
    && st().nodes.length === nodeCountBeforeReject
    && st().historyPast.length === 0
    && st().notice?.includes('没有公开的热量输出端口') === true);

reset();
const selfCoolingGroupId = st().addSystemTemplate(selfCoolingTemplate.id, { x: 200, y: 160 });
const selfCoolingGroup = selfCoolingGroupId
  ? st().nodes.find((node) => node.id === selfCoolingGroupId && node.data.kind === 'group')
  : undefined;
const selfCoolingData = selfCoolingGroup?.data.kind === 'group'
  ? selfCoolingGroup.data as FoldNodeData
  : undefined;
const selfCoolingProcesses = selfCoolingData?.subgraph.nodes.filter((node) => node.data.kind === 'process') ?? [];
const selfCoolingTurbine = selfCoolingProcesses.find((node) => (
  (node.data as ProcessNodeData).processId === 'b:SteamTurbine2#thermal'
));
const selfCoolingTransition = selfCoolingProcesses.find((node) => (
  (node.data as ProcessNodeData).processId === 't:Water>Steam'
));
const selfCoolingBoundary = selfCoolingData?.subgraph.nodes.find((node) => (
  selfCoolingData.subgraph.boundaryNodeIds.includes(node.id)
  && node.data.kind === 'material'
  && (node.data as MaterialNodeData).materialId === 'Heat'
));
const selfCoolingExternalPort = selfCoolingBoundary?.data.kind === 'material'
  ? (selfCoolingBoundary.data as MaterialNodeData).externalPort
  : undefined;
check('涡轮自冷系统按附件创建涡轮与水蒸汽循环',
  selfCoolingData?.name === '涡轮自冷系统'
    && selfCoolingProcesses.length === 2
    && !!selfCoolingTurbine
    && !!selfCoolingTransition);
check('涡轮自冷系统不固定台数，保留 125°C 与 5 个入口',
  !!selfCoolingTurbine
    && (selfCoolingTurbine.data as ProcessNodeData).pinned !== true
    && (selfCoolingTurbine?.data as ProcessNodeData | undefined)?.steamTurbine?.steamTempC === 125
    && (selfCoolingTurbine?.data as ProcessNodeData | undefined)?.steamTurbine?.openInlets === 5);
check('涡轮自冷系统循环使用 95°C 冷凝水并加热到 125°C',
  (selfCoolingTransition?.data as ProcessNodeData | undefined)?.transition?.fromC === 95
    && (selfCoolingTransition?.data as ProcessNodeData | undefined)?.transition?.phaseC === 125
    && (selfCoolingTransition?.data as ProcessNodeData | undefined)?.transition?.heatMode === 'normal');
check('涡轮自冷系统仅公开 Heat 输入，不设置平衡断点',
  selfCoolingData?.subgraph.boundaryNodeIds.length === 1
    && selfCoolingBoundary?.data.kind === 'material'
    && (selfCoolingBoundary.data as MaterialNodeData).foldPortDirection === 'input'
    && selfCoolingExternalPort == null
    && (st().nodes.find((node) => node.id === selfCoolingBoundary.id)?.data as MaterialNodeData | undefined)?.externalPort == null);
check('涡轮自冷系统记录独立内置来源指纹',
  selfCoolingData?.systemOrigin?.source === 'builtin'
    && selfCoolingData.systemOrigin.templateId === selfCoolingTemplate.id
    && foldSystemContentRevision(selfCoolingData) === selfCoolingData.systemOrigin.baselineRevision);

reset();
const selfCoolingHeatId = st().addMaterialNode('Heat', { x: 50, y: 80 });
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const connectedSelfCoolingId = st().addBuiltinSystemForMaterial(selfCoolingTemplate.id, selfCoolingHeatId, 'dest');
const connectedSelfCooling = connectedSelfCoolingId
  ? st().nodes.find((node) => node.id === connectedSelfCoolingId && node.data.kind === 'group')
  : undefined;
check('涡轮自冷系统可从 Heat 去处候选原子放置并连接',
  !!connectedSelfCoolingId
    && connectedSelfCooling?.position.x === 390
    && connectedSelfCooling.position.y === 80
    && st().historyPast.length === 1
    && st().notice?.includes('已添加「涡轮自冷系统」') === true);

// 联合回归：固定 1 kg/s 氧气从 95°C 降到 20°C 时，降温节点产出的
// thermalPending Heat 应能直接作为内置热电系统的输入。系统折叠边界不是
// 一个独立的闭合 Heat 节点，重复求解也不能把它误判为内部热量不守恒。
reset();
const oxygenInputId = st().addMaterialNode('Oxygen', { x: 0, y: 0 });
const coolingProcessId = st().addBareDriver(
  oxygenInputId,
  'custom:TemperatureCooling#heat',
  'dest',
);
if (!coolingProcessId) throw new Error('无法创建氧气降温节点');
st().setTemperatureChangeConfig(coolingProcessId, { materialId: 'Oxygen' });
const oxygenOutputId = st().edges.find((edge) => (
  edge.source === coolingProcessId
  && st().nodes.some((node) => (
    node.id === edge.target
    && node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === 'Oxygen'
  ))
))?.target;
const coolingHeatEdge = st().edges.find((edge) => (
  edge.source === coolingProcessId
  && st().nodes.some((node) => (
    node.id === edge.target
    && node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === 'Heat'
  ))
));
if (!oxygenOutputId || !coolingHeatEdge) throw new Error('氧气降温节点端口不完整');
const suppliedHeatId = coolingHeatEdge.target;
st().setMaterialTemperature(oxygenInputId, { mode: 'fixed', valueC: 95 });
st().setMaterialTemperature(oxygenOutputId, { mode: 'fixed', valueC: 20 });
st().setExternalPort(oxygenInputId, { mode: 'pin', value: -1000 });
st().setExternalPort(oxygenOutputId, { mode: 'pin', value: 1000 });
const pendingHeatEdgeBeforeSystem = st().edges.find((edge) => edge.id === coolingHeatEdge.id);
const suppliedSystemId = st().addBuiltinSystemForMaterial(template.id, suppliedHeatId, 'dest');
st().calculateNow();
const suppliedSystem = suppliedSystemId
  ? st().nodes.find((node) => node.id === suppliedSystemId && node.data.kind === 'group')
  : undefined;
const suppliedSystemData = suppliedSystem?.data.kind === 'group'
  ? suppliedSystem.data as FoldNodeData
  : undefined;
const suppliedHeatRoot = st().nodes.find((node) => node.id === suppliedHeatId);
const suppliedHeatChild = suppliedSystemData?.subgraph.nodes.find((node) => node.id === suppliedHeatId);
const suppliedFoldEdge = suppliedSystemId
  ? st().edges.find((edge) => (
      edge.source === suppliedHeatId
      && edge.target === suppliedSystemId
      && (edge.data as { fold?: boolean } | undefined)?.fold
    ))
  : undefined;
const suppliedHeatBalance = st().balance.find((entry) => entry.nodeId === suppliedHeatId);
const suppliedProcesses = suppliedSystemData?.subgraph.nodes.filter((node) => node.data.kind === 'process') ?? [];
const suppliedTurbine = suppliedProcesses.find((node) => (
  (node.data as ProcessNodeData).processId === 'b:SteamTurbine2#thermal'
));
const suppliedTransition = suppliedProcesses.find((node) => (
  (node.data as ProcessNodeData).processId === 't:Water>Steam'
));
const suppliedAquatuner = suppliedProcesses.find((node) => (
  (node.data as ProcessNodeData).processId === 'b:LiquidConditioner#heatTransfer'
));
const thermalConflictAfterSystem = st().diagnostics.find((diagnostic) => (
  diagnostic.code === 'thermal.equation-conflict'
));

check('95→20°C 的 1kg/s 氧气降温会建立 thermalPending Heat 输出',
  (pendingHeatEdgeBeforeSystem?.data as { thermalPending?: boolean } | undefined)?.thermalPending === true,
  JSON.stringify(pendingHeatEdgeBeforeSystem?.data));
check('降温 Heat 接入内置热电系统后不会回滚系统',
  !!suppliedSystemId && !!suppliedSystemData,
  `notice=${st().notice ?? ''}`);
check('共享 Heat 到折叠系统保持输入方向',
  !!suppliedFoldEdge
    && suppliedHeatRoot?.data.kind === 'material'
    && suppliedHeatChild?.data.kind === 'material'
    && (suppliedHeatChild.data as MaterialNodeData).foldPortDirection === 'input');
check('热电系统吸收降温产热后共享 Heat 净额为 0',
  near(suppliedHeatBalance?.net, 0),
  JSON.stringify(suppliedHeatBalance));
check('热电系统内部涡轮、相变与液冷机都得到正规模',
  (suppliedTurbine?.data as ProcessNodeData | undefined)?.count != null
    && (suppliedTurbine?.data as ProcessNodeData).count! > 0
    && (suppliedTransition?.data as ProcessNodeData | undefined)?.count != null
    && (suppliedTransition?.data as ProcessNodeData).count! > 0
    && (suppliedAquatuner?.data as ProcessNodeData | undefined)?.count != null
    && (suppliedAquatuner?.data as ProcessNodeData).count! > 0,
  JSON.stringify({
    turbine: (suppliedTurbine?.data as ProcessNodeData | undefined)?.count,
    transition: (suppliedTransition?.data as ProcessNodeData | undefined)?.count,
    aquatuner: (suppliedAquatuner?.data as ProcessNodeData | undefined)?.count,
  }));
check('降温产热接入热电系统不产生热方程冲突',
  thermalConflictAfterSystem == null,
  JSON.stringify(thermalConflictAfterSystem));

st().calculateNow();
const repeatedSystem = suppliedSystemId
  ? st().nodes.find((node) => node.id === suppliedSystemId && node.data.kind === 'group')
  : undefined;
const repeatedSystemData = repeatedSystem?.data.kind === 'group'
  ? repeatedSystem.data as FoldNodeData
  : undefined;
const repeatedHeatChild = repeatedSystemData?.subgraph.nodes.find((node) => node.id === suppliedHeatId);
const repeatedFoldEdge = suppliedSystemId
  ? st().edges.find((edge) => (
      edge.source === suppliedHeatId
      && edge.target === suppliedSystemId
      && (edge.data as { fold?: boolean } | undefined)?.fold
    ))
  : undefined;
check('重复求解仍保留系统及 Heat 输入折叠边',
  !!repeatedSystem
    && !!repeatedFoldEdge
    && repeatedHeatChild?.data.kind === 'material'
    && (repeatedHeatChild.data as MaterialNodeData).foldPortDirection === 'input'
    && !st().diagnostics.some((diagnostic) => diagnostic.code === 'thermal.equation-conflict'));

// 用户显式设置外部补热后也可以关闭，把这段网络恢复为闭合换热。
// 已确定的降温放热仍应驱动系统并严格守恒，不能退回“闭合 Heat 不守恒”。
st().setExternalPort(suppliedHeatId, { mode: 'balance', dir: 'in' });
st().setExternalPort(suppliedHeatId, null);
st().calculateNow();
const closedSuppliedSystem = suppliedSystemId
  ? st().nodes.find((node) => node.id === suppliedSystemId && node.data.kind === 'group')
  : undefined;
const closedSuppliedData = closedSuppliedSystem?.data.kind === 'group'
  ? closedSuppliedSystem.data as FoldNodeData
  : undefined;
const closedSuppliedProcesses = closedSuppliedData?.subgraph.nodes.filter((node) => node.data.kind === 'process') ?? [];
check('关闭外补后同一降温供热网络仍作为闭合热账求解',
  st().nodes.find((node) => node.id === suppliedHeatId)?.data.kind === 'material'
    && (st().nodes.find((node) => node.id === suppliedHeatId)!.data as MaterialNodeData).externalPort == null
    && near(st().balance.find((entry) => entry.nodeId === suppliedHeatId)?.net, 0)
    && closedSuppliedProcesses.every((node) => (node.data as ProcessNodeData).count! > 0)
    && !st().diagnostics.some((diagnostic) => diagnostic.code === 'thermal.equation-conflict'),
  JSON.stringify({
    balance: st().balance.find((entry) => entry.nodeId === suppliedHeatId),
    counts: closedSuppliedProcesses.map((node) => (node.data as ProcessNodeData).count),
    diagnostics: st().diagnostics,
  }));

// 旧存档可能把系统方向误写在共享根 Heat 上；连接新系统时应把根方向清掉，
// 只在新系统自己的子图边界保留 input，避免继续污染其它卡片。
reset();
const directionalHeatId = st().addMaterialNode('Heat', { x: 40, y: 40 });
useStore.setState((state) => ({
  nodes: state.nodes.map((node) => node.id === directionalHeatId && node.data.kind === 'material'
    ? {
        ...node,
        data: { ...node.data, foldPortDirection: 'output' as const },
      }
    : node),
}));
const directionalSystemId = st().addBuiltinSystemForMaterial(template.id, directionalHeatId, 'dest');
const directionalSystem = directionalSystemId
  ? st().nodes.find((node) => node.id === directionalSystemId && node.data.kind === 'group')
  : undefined;
const directionalSystemData = directionalSystem?.data.kind === 'group'
  ? directionalSystem.data as FoldNodeData
  : undefined;
const directionalRoot = st().nodes.find((node) => node.id === directionalHeatId);
const directionalChild = directionalSystemData?.subgraph.nodes.find((node) => node.id === directionalHeatId);
check('旧根方向接入新系统后被隔离，系统子边界仍为 input',
  directionalRoot?.data.kind === 'material'
    && (directionalRoot.data as MaterialNodeData).foldPortDirection == null
    && directionalChild?.data.kind === 'material'
    && (directionalChild.data as MaterialNodeData).foldPortDirection === 'input');

console.log(failures === 0 ? '\n内置系统物质候选全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
