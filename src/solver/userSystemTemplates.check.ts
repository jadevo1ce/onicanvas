import { CANVAS_PERSIST_KEY } from '../persistence/canvasStorageKey';
// 玩家自定义系统回归：保存折叠快照、持久化、独立放置、ID 重映射、删除与撤销边界。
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

const { findNodeDeep, useStore } = await import('../store');
const { processById } = await import('../data/processes');
const { snapshotUserSystem } = await import('../data/userSystemTemplates');
import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { CANVAS_PERSIST_VERSION } from '../persistence/canvasDocument';

const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};

function collectNodeIds(nodes: readonly Node<AppNodeData>[], target = new Set<string>()): Set<string> {
  for (const node of nodes) {
    target.add(node.id);
    if (node.data.kind === 'group') collectNodeIds((node.data as FoldNodeData).subgraph.nodes, target);
  }
  return target;
}

function graphEndpointsValid(nodes: readonly Node<AppNodeData>[], edges: readonly Edge[]): boolean {
  const ids = new Set(nodes.map((node) => node.id));
  if (edges.some((edge) => !ids.has(edge.source) || !ids.has(edge.target))) return false;
  return nodes.every((node) => {
    if (node.data.kind !== 'group') return true;
    const subgraph = (node.data as FoldNodeData).subgraph;
    const childIds = new Set(subgraph.nodes.map((child) => child.id));
    return subgraph.boundaryNodeIds.every((id) => childIds.has(id))
      && graphEndpointsValid(subgraph.nodes, subgraph.edges);
  });
}

useStore.setState({
  nodes: [], edges: [], userSystemTemplates: [], moduleLabels: {},
  balance: [], poolBalance: [], poolPorts: [], conflict: null, undetermined: [],
  historyPast: [], historyFuture: [], notice: null,
});

// 一只热水泉形成最小合法系统：驱动藏入折叠，Water 是公开输出端口。
const geyserNodeId = st().addProcessNode('g:hot_water', { x: 100, y: 100 });
st().setGeyserConfig(geyserNodeId, { mode: 'game', gameRateMode: 'average', gameAverageRateGs: 5000 });
const waterEdge = st().edges.find((edge) => edge.source === geyserNodeId)!;
const waterNodeId = waterEdge.target;
useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: true })) });
const sourceGroupId = st().foldSelection('泉水模块')!;
const sourceGroup = st().nodes.find((node) => node.id === sourceGroupId)!;
const sourceBoundary = st().nodes.find((node) => node.id === waterNodeId)!;

// 再接一个真实外部消费者；模板只能截取折叠本身，不能把消费者及其其它端口带走。
const waterConsumer = [...processById.values()].find((process) => (
  process.kind === 'building' && process.inputs.some((port) => port.materialId === 'Water')
));
if (waterConsumer) st().addDestProcess(waterNodeId, waterConsumer.id);
const canvasNodeCountBeforeSave = st().nodes.length;
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const historyBeforeSave = st().historyPast.length;
const templateId = st().saveFoldAsUserSystem(sourceGroupId)!;
const template = st().userSystemTemplates.find((candidate) => candidate.id === templateId)!;

check('折叠卡片可保存为个人系统', !!template && template.name === '泉水模块');
check('保存的个人系统名称始终视为自定义名称',
  (template.graph.nodes.find((node) => node.id === template.groupId)?.data as FoldNodeData).foldNameMode === 'custom');
check('快照只含折叠卡片与公开边界',
  canvasNodeCountBeforeSave > template.graph.nodes.length
    && template.graph.nodes.length === 2
    && template.graph.nodes.some((node) => node.id === sourceGroupId)
    && template.graph.nodes.some((node) => node.id === waterNodeId));
check('快照不包含外部真实边', template.graph.edges.every((edge) => !!(edge.data as { fold?: boolean })?.fold));
check('快照登记实际公开输出端口',
  template.publicPorts.length === 1
    && template.publicPorts[0].boundaryNodeId === waterNodeId
    && template.publicPorts[0].materialId === 'Water'
    && template.publicPorts[0].direction === 'output'
    && template.publicPorts[0].temperatureC === 95);
const frozenTemplateGroup = template.graph.nodes.find((node) => node.id === template.groupId);
const frozenTemplateBoundary = frozenTemplateGroup?.data.kind === 'group'
  ? (frozenTemplateGroup.data as FoldNodeData).subgraph.nodes.find((node) => node.id === waterNodeId)
  : undefined;
check('保存系统时把当前公开方向冻结到子图接口契约',
  frozenTemplateBoundary?.data.kind === 'material'
  && (frozenTemplateBoundary.data as MaterialNodeData).foldPortDirection === 'output');
const invalidDirectionNodes = structuredClone(st().nodes);
const invalidDirectionGroup = invalidDirectionNodes.find((node) => node.id === sourceGroupId);
if (invalidDirectionGroup?.data.kind === 'group') {
  invalidDirectionGroup.data.subgraph.nodes = invalidDirectionGroup.data.subgraph.nodes.map((node) => (
    node.id === waterNodeId && node.data.kind === 'material'
      ? { ...node, data: { ...(node.data as MaterialNodeData), foldPortDirection: 'input' as const } }
      : node
  ));
}
const invalidDirectionEdges: Edge[] = [
  ...structuredClone(st().edges).filter((edge) => !(
    (edge.data as { fold?: boolean } | undefined)?.fold
    && (edge.source === sourceGroupId || edge.target === sourceGroupId)
    && (edge.source === waterNodeId || edge.target === waterNodeId)
  )),
  { id: 'invalid-direction-fold-edge', source: waterNodeId, target: sourceGroupId, type: 'rate', data: { fold: true } },
];
check('与内部真实能力相反的接口不能保存进系统库',
  snapshotUserSystem(
    { nodes: invalidDirectionNodes, edges: invalidDirectionEdges },
    sourceGroupId,
    { id: 'invalid-direction-template', name: '错误方向', createdAt: 1 },
  ) == null);
check('保存系统库不写入画布撤销历史', st().historyPast.length === historyBeforeSave);

const persistedAfterSave = storage.get(CANVAS_PERSIST_KEY)!;
const persistedDocument = JSON.parse(persistedAfterSave);
check('个人系统随本地状态持久化',
  persistedDocument.version === CANVAS_PERSIST_VERSION
  && persistedDocument.state.userSystemTemplates.length === 1);

// 保存的是不可变快照：源卡片改名、改泉参数都不能反写模板。
const templateJSON = JSON.stringify(template);
st().renameGroup(sourceGroupId, '源图后来改名');
st().setGeyserConfig(geyserNodeId, { mode: 'game', gameRateMode: 'average', gameAverageRateGs: 7000 });
check('保存后修改源折叠图不会污染模板', JSON.stringify(st().userSystemTemplates[0]) === templateJSON);

// 从物质候选添加保存系统：新卡片应在锚点左侧，并把公开 Water 输出原子接到
// 已有折叠边界。两个系统必须共享同一个稳定边界 id，不能让新卡片端口消失。
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const anchorBeforeSystemAdd = st().nodes.find((node) => node.id === waterNodeId)!;
const connectedSystemGroupId = st().addUserSystemForMaterial(templateId, waterNodeId, 'source')!;
const connectedSystemGroup = st().nodes.find((node) => node.id === connectedSystemGroupId)!;
const connectedSystemData = connectedSystemGroup.data as FoldNodeData;
check('个人系统自动进入公开物质配方并可直接连接', !!connectedSystemGroupId && connectedSystemGroup.data.kind === 'group');
check('物质候选放置来源系统到锚点左侧',
  connectedSystemGroup.position.x === anchorBeforeSystemAdd.position.x - 340
    && connectedSystemGroup.position.y === anchorBeforeSystemAdd.position.y);
check('两个折叠系统共享同一个公开边界身份',
  connectedSystemData.subgraph.boundaryNodeIds.includes(waterNodeId)
    && connectedSystemData.subgraph.nodes.some((node) => node.id === waterNodeId)
    && st().nodes.filter((node) => node.id === waterNodeId).length === 1);
check('系统公开端口合并后所有子图端点仍有效', graphEndpointsValid(st().nodes, st().edges));
check('放置系统并连接公开端口只产生一次撤销记录', st().historyPast.length === 1, `history=${st().historyPast.length}`);
check('物质候选放置不会修改保存模板', JSON.stringify(st().userSystemTemplates[0]) === templateJSON);

// 95°C 热水系统不能接到明确固定为 20°C 的 Water 状态；失败必须整体回滚。
const coldWaterAnchor = st().addMaterialNode('Water', { x: 2000, y: 100 });
st().setMaterialTemperature(coldWaterAnchor, { mode: 'fixed', valueC: 20 });
await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const nodeCountBeforeRejectedSystem = st().nodes.length;
const edgeCountBeforeRejectedSystem = st().edges.length;
const rejectedSystemGroupId = st().addUserSystemForMaterial(templateId, coldWaterAnchor, 'source');
check('系统公开端口温度冲突时拒绝连接', !rejectedSystemGroupId && st().notice?.includes('温度不同') === true);
check('系统连接失败不会留下半放置卡片',
  st().nodes.length === nodeCountBeforeRejectedSystem
    && st().edges.length === edgeCountBeforeRejectedSystem
    && st().nodes.some((node) => node.id === coldWaterAnchor));
check('系统连接失败不写入撤销历史', st().historyPast.length === 0, `history=${st().historyPast.length}`);

await Promise.resolve();
useStore.setState({ historyPast: [], historyFuture: [] });
const originalIds = collectNodeIds(st().nodes);
const templateIds = collectNodeIds(template.graph.nodes);
const templateGroup = template.graph.nodes.find((node) => node.id === template.groupId)!;
const templateBoundary = template.graph.nodes.find((node) => node.id === waterNodeId)!;
const expectedBoundaryOffset = {
  x: templateBoundary.position.x - templateGroup.position.x,
  y: templateBoundary.position.y - templateGroup.position.y,
};

const placedGroupId = st().addUserSystemTemplate(templateId, { x: 1000, y: 600 })!;
const placedGroup = st().nodes.find((node) => node.id === placedGroupId)!;
const placedData = placedGroup.data as FoldNodeData;
const placedBoundaryId = placedData.subgraph.boundaryNodeIds[0];
const placedBoundary = st().nodes.find((node) => node.id === placedBoundaryId)!;
const placedIds = collectNodeIds([placedGroup, placedBoundary]);

check('个人系统可拖放为独立折叠图', !!placedGroup && placedGroup.data.kind === 'group' && placedData.name === '泉水模块');
check('放置的个人系统保留自定义名称语义', placedData.foldNameMode === 'custom');
check('放置时锚定折叠卡片并保留端口相对布局',
  placedGroup.position.x === 1000 && placedGroup.position.y === 600
    && placedBoundary.position.x - placedGroup.position.x === expectedBoundaryOffset.x
    && placedBoundary.position.y - placedGroup.position.y === expectedBoundaryOffset.y);
check('放置时所有节点 ID 与源图、模板隔离',
  [...placedIds].every((id) => !originalIds.has(id) && !templateIds.has(id)));
check('放置后的全部端点和 boundaryNodeIds 有效', graphEndpointsValid(st().nodes, st().edges));
check('放置系统作为一次画布操作进入撤销历史', st().historyPast.length === 1, `history=${st().historyPast.length}`);

const placedGeyser = placedData.subgraph.nodes.find((node) => node.data.kind === 'process')!;
const placedGeyserData = placedGeyser.data as ProcessNodeData;
check('放置实例保留保存时的驱动配置', placedGeyserData.geyser?.gameAverageRateGs === 5000);
st().setGeyserConfig(placedGeyser.id, { mode: 'game', gameRateMode: 'average', gameAverageRateGs: 9000 });
check('修改放置实例不会反写个人系统模板', JSON.stringify(st().userSystemTemplates[0]) === templateJSON);

const secondPlacedGroupId = st().addUserSystemTemplate(templateId, { x: 1400, y: 600 })!;
const secondGroup = st().nodes.find((node) => node.id === secondPlacedGroupId)!;
const secondBoundaryId = (secondGroup.data as FoldNodeData).subgraph.boundaryNodeIds[0];
const secondIds = collectNodeIds([secondGroup, st().nodes.find((node) => node.id === secondBoundaryId)!]);
check('重复放置会再次分配全新 ID', [...secondIds].every((id) => !placedIds.has(id)));

// 系统名是公开目录身份；同名保存必须明确报错，不能悄悄追加序号。
st().renameGroup(sourceGroupId, '泉水模块');
const duplicateTemplateId = st().saveFoldAsUserSystem(sourceGroupId);
check('同名保存明确报错且不创建重复系统',
  !duplicateTemplateId
    && st().userSystemTemplates.length === 1
    && st().notice?.includes('已存在') === true);

const rootCountBeforeDelete = st().nodes.length;
st().deleteUserSystemTemplate(templateId);
check('删除系统库条目不删除画布实例',
  st().userSystemTemplates.length === 0
    && st().nodes.length === rootCountBeforeDelete
    && st().nodes.some((node) => node.id === placedGroupId));

// 恢复保存后的原始 localStorage，模板应完整回来。
useStore.setState({ userSystemTemplates: [] });
storage.set(CANVAS_PERSIST_KEY, persistedAfterSave);
await useStore.persist.rehydrate();
check('刷新恢复个人系统库', st().userSystemTemplates.length === 1 && st().userSystemTemplates[0].name === '泉水模块');

// 输入方向也必须进入物质的“输出/去处”候选，并把系统放到锚点右侧。
check('存在可用于输入系统回归的 Water 消费驱动', !!waterConsumer);
if (waterConsumer) {
  const rootsBeforeConsumer = new Set(st().nodes.map((node) => node.id));
  const consumerProcessId = st().addProcessNode(waterConsumer.id, { x: 2600, y: 500 });
  st().addRecipeToProcess(consumerProcessId, waterConsumer.id);
  const consumerComponentIds = new Set(st().nodes.filter((node) => !rootsBeforeConsumer.has(node.id)).map((node) => node.id));
  useStore.setState({
    nodes: st().nodes.map((node) => ({ ...node, selected: consumerComponentIds.has(node.id) })),
  });
  const consumerGroupId = st().foldSelection('用水模块')!;
  const consumerTemplateId = st().saveFoldAsUserSystem(consumerGroupId)!;
  const consumerTemplate = st().userSystemTemplates.find((candidate) => candidate.id === consumerTemplateId)!;
  check('个人系统登记实际公开输入端口',
    consumerTemplate.publicPorts.some((port) => port.materialId === 'Water' && port.direction === 'input'));

  const inputAnchor = st().addMaterialNode('Water', { x: 3200, y: 500 });
  const inputAnchorPosition = st().nodes.find((node) => node.id === inputAnchor)!.position;
  await Promise.resolve();
  useStore.setState({ historyPast: [], historyFuture: [] });
  const connectedConsumerGroupId = st().addUserSystemForMaterial(consumerTemplateId, inputAnchor, 'dest')!;
  const connectedConsumerGroup = st().nodes.find((node) => node.id === connectedConsumerGroupId)!;
  const connectedConsumerBoundary = st().edges.find((edge) => (
    edge.target === connectedConsumerGroupId
      && !!(edge.data as { fold?: boolean } | undefined)?.fold
      && st().nodes.find((node) => node.id === edge.source)?.data.kind === 'material'
      && (st().nodes.find((node) => node.id === edge.source)!.data as { materialId?: string }).materialId === 'Water'
  ))?.source;
  check('从物质去处可直接放置并连接输入系统', !!connectedConsumerGroupId && !!connectedConsumerBoundary);
  check('物质候选放置去处系统到锚点右侧',
    connectedConsumerGroup.position.x === inputAnchorPosition.x + 340
      && connectedConsumerGroup.position.y === inputAnchorPosition.y);
check('输入系统连接后保留原锚点身份并把系统边界映射到它',
    st().nodes.some((node) => node.id === inputAnchor)
      && connectedConsumerBoundary === inputAnchor
      && st().nodes.find((node) => node.id === connectedConsumerBoundary)?.position.x === inputAnchorPosition.x,
    JSON.stringify({
      inputAnchorStillExists: st().nodes.some((node) => node.id === inputAnchor),
      connectedConsumerBoundary,
      boundaryPosition: st().nodes.find((node) => node.id === connectedConsumerBoundary)?.position,
      inputAnchorPosition,
    }));
  check('输入系统放置与连接只产生一次撤销记录', st().historyPast.length === 1, `history=${st().historyPast.length}`);
  check('输入系统连接后所有子图端点有效', graphEndpointsValid(st().nodes, st().edges));
}

console.log(failures === 0 ? '\n玩家自定义系统全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
