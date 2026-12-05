// Provider 能力应用到已有驱动回归：原子配置、冲突、复用端口与折叠黑盒。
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

const { useStore, findNodeDeep } = await import('../store');
const { materialPlacementIntents, materialCapabilityTargetState } = await import('../calculation/capabilities/materialCapabilities');
const { edgeCalculationEvidenceRef } = await import('../calculation/integration/graphEvidence');
const { processById } = await import('../data/processes');
const { DEFAULT_CRITTER_CONFIG, computeHappiness, MILKABLE } = await import('../data/critterModel');
const { POWER_STATION_TOOLS_MATERIAL_ID } = await import('../data/generatorTuneModel');
import type { FoldNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};
const processData = (nodeId: string): ProcessNodeData | undefined => {
  const node = findNodeDeep(st().nodes, nodeId);
  return node?.data.kind === 'process' ? node.data as ProcessNodeData : undefined;
};
const intentFor = (
  materialId: string,
  direction: 'input' | 'output',
  providerId: string,
  capabilityId: string,
) => {
  const intent = materialPlacementIntents(materialId, direction).find((candidate) => (
    candidate.providerId === providerId && candidate.capabilityId === capabilityId
  ));
  if (!intent) throw new Error(`Missing ${providerId}/${capabilityId} for ${direction}/${materialId}`);
  return intent;
};
const providerEdge = (
  processNodeId: string,
  materialId: string,
  providerId: string,
  direction: 'input' | 'output',
) => st().edges.find((edge) => {
  const materialNodeId = direction === 'input' ? edge.source : edge.target;
  const direct = direction === 'input' ? edge.target === processNodeId : edge.source === processNodeId;
  const materialNode = st().nodes.find((node) => node.id === materialNodeId);
  const evidence = edgeCalculationEvidenceRef(edge);
  return direct
    && materialNode?.data.kind === 'material'
    && materialNode.data.materialId === materialId
    && evidence?.providerId === providerId;
});

useStore.setState({
  nodes: [], edges: [], userSystemTemplates: [], moduleLabels: {},
  balance: [], poolBalance: [], poolPorts: [], conflict: null, undetermined: [],
  historyPast: [], historyFuture: [], notice: null,
});

// 小动物直饮器：能力直接配置已有 Hatch，且互斥由 Critter Provider 判定。
const hatch = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Hatch')!;
const milkIntent = intentFor('Milk', 'input', 'critter', 'feeder:milk');
const inkIntent = intentFor('Ink', 'input', 'critter', 'feeder:ink');
const hatchId = st().addProcessNode(hatch.id, { x: 400, y: 200 });
const milkId = st().addMaterialNode('Milk', { x: 0, y: 200 });
useStore.setState({ historyPast: [], historyFuture: [], notice: null });
const applyMilk = st().applyMaterialPlacementIntentToNode(milkId, hatchId, milkIntent);
const milkEdge = providerEdge(hatchId, 'Milk', 'critter', 'input');
check('Provider 能力可把咸乳直饮器应用到已有小动物',
  applyMilk.ok && processData(hatchId)?.critter?.feeder === 'milk');
check('已有目标应用生成带 Provider 证据的真实咸乳端口',
  !!milkEdge && !(milkEdge.data as { pending?: boolean } | undefined)?.pending
  && edgeCalculationEvidenceRef(milkEdge)?.portKey === milkIntent.anchor.portKey);
check('一次已有目标应用只写入一条撤销记录', st().historyPast.length === 1, `history=${st().historyPast.length}`);

const inkId = st().addMaterialNode('Ink', { x: 0, y: 360 });
const nodesBeforeConflict = st().nodes.length;
const edgesBeforeConflict = st().edges.length;
const applyInk = st().applyMaterialPlacementIntentToNode(inkId, hatchId, inkIntent);
check('互斥的墨汁直饮器由 Provider 明确拒绝', !applyInk.ok && applyInk.kind === 'conflict');
check('冲突不会修改原咸乳配置或图结构',
  processData(hatchId)?.critter?.feeder === 'milk'
  && st().nodes.length === nodesBeforeConflict
  && st().edges.length === edgesBeforeConflict);

const secondMilkId = st().addMaterialNode('Milk', { x: 0, y: 520 });
const reconnect = st().applyMaterialPlacementIntentToNode(secondMilkId, hatchId, milkIntent);
check('已启用能力会复用真实端口并合并当前同温物质', reconnect.ok && reconnect.kind === 'connected');
check('复用后已有驱动仍只有一个咸乳 Provider 输入端口',
  st().edges.filter((edge) => edge.target === hatchId && (() => {
    const node = st().nodes.find((candidate) => candidate.id === edge.source);
    return node?.data.kind === 'material' && node.data.materialId === 'Milk';
  })()).length === 1);

const cycleCritterId = st().addProcessNode(hatch.id, { x: 400, y: 720 });
const cycleConfig = { ...DEFAULT_CRITTER_CONFIG, happinessMode: 'cycle' as const };
cycleConfig.happiness = computeHappiness(cycleConfig, hatch.entityId);
st().setCritterConfig(cycleCritterId, cycleConfig);
const cycleState = materialCapabilityTargetState(milkIntent, hatch, processData(cycleCritterId)!);
check('周期幸福度允许启用直饮器能力', cycleState.kind === 'available');
const cycleMilkId = st().addMaterialNode('Milk', { x: 0, y: 720 });
const applyCycleMilk = st().applyMaterialPlacementIntentToNode(cycleMilkId, cycleCritterId, milkIntent);
check('周期幸福度应用咸乳能力后保留变化模式并生成输入端口',
  applyCycleMilk.ok
  && processData(cycleCritterId)?.critter?.happinessMode === 'cycle'
  && processData(cycleCritterId)?.critter?.feeder === 'milk'
  && !!providerEdge(cycleCritterId, 'Milk', 'critter', 'input'));

// 挤奶：已有目标不替用户补造驯化/喂食状态，只在满足机制时启用产物。
const inkMilkerEntity = Object.entries(MILKABLE).find(([, config]) => config.element === 'Ink')?.[0];
const inkMilker = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === inkMilkerEntity);
if (inkMilker) {
  const milkerId = st().addProcessNode(inkMilker.id, { x: 900, y: 520 });
  const ready = { ...DEFAULT_CRITTER_CONFIG, tame: true, fed: true, happinessMode: undefined };
  ready.happiness = computeHappiness(ready, inkMilker.entityId);
  st().setCritterConfig(milkerId, ready);
  const outputInkId = st().addMaterialNode('Ink', { x: 1240, y: 520 });
  const milkingIntent = intentFor('Ink', 'output', 'critter', 'milking');
  const result = st().applyMaterialPlacementIntentToNode(outputInkId, milkerId, milkingIntent);
  check('挤奶能力只修改已有物种的挤奶开关',
    result.ok && processData(milkerId)?.critter?.milked === true
    && processData(milkerId)?.critter?.fed === true);
  check('挤奶能力生成墨汁 Provider 输出端口', !!providerEdge(milkerId, 'Ink', 'critter', 'output'));
} else {
  check('存在可产墨汁的挤奶物种', false);
}

// 发电机调校：静态发电机与蒸汽涡轮分别由自己的 Provider 保留已有配置。
const chipIntent = intentFor(POWER_STATION_TOOLS_MATERIAL_ID, 'input', 'static-recipe', 'generator-tune');
const hydrogenId = st().addProcessNode('b:HydrogenGenerator#0', { x: 900, y: 160 });
st().setGeneratorTuneConfig(hydrogenId, { enabled: false, tunerMachinery: 7, installerLit: true });
const chipId = st().addMaterialNode(POWER_STATION_TOOLS_MATERIAL_ID, { x: 560, y: 160 });
const tuneResult = st().applyMaterialPlacementIntentToNode(chipId, hydrogenId, chipIntent);
check('静态发电机 Provider 能力启用调校并保留工程师属性',
  tuneResult.ok
  && processData(hydrogenId)?.generatorTune?.enabled === true
  && processData(hydrogenId)?.generatorTune?.tunerMachinery === 7
  && processData(hydrogenId)?.generatorTune?.installerLit === true);
check('静态发电机能力生成芯片 Provider 输入端口',
  !!providerEdge(hydrogenId, POWER_STATION_TOOLS_MATERIAL_ID, 'static-recipe', 'input'));
const existingChipEdge = providerEdge(hydrogenId, POWER_STATION_TOOLS_MATERIAL_ID, 'static-recipe', 'input')!;
st().setItemMaterial(existingChipEdge.source, 'Copper');
const aluminumChipId = st().addMaterialNode(POWER_STATION_TOOLS_MATERIAL_ID, { x: 560, y: 320 });
st().setItemMaterial(aluminumChipId, 'Aluminum');
const incompatibleChipResult = st().applyMaterialPlacementIntentToNode(aluminumChipId, hydrogenId, chipIntent);
check('已启用能力拒绝合并不同主要材料的同名物品',
  !incompatibleChipResult.ok
  && incompatibleChipResult.kind === 'incompatible'
  && st().nodes.some((node) => node.id === aluminumChipId));

const steamIntent = intentFor(POWER_STATION_TOOLS_MATERIAL_ID, 'input', 'steam-turbine', 'generator-tune');
const steamId = st().addProcessNode('b:SteamTurbine2#thermal', { x: 900, y: 820 });
st().setSteamTurbineConfig(steamId, { steamTempC: 180, openInlets: 3 });
st().setGeneratorTuneConfig(steamId, { enabled: false, tunerMachinery: 6, installerLit: true });
const steamChipId = st().addMaterialNode(POWER_STATION_TOOLS_MATERIAL_ID, { x: 560, y: 820 });
const steamResult = st().applyMaterialPlacementIntentToNode(steamChipId, steamId, steamIntent);
check('蒸汽涡轮 Provider 能力保留温度、进气口和工程师属性',
  steamResult.ok
  && processData(steamId)?.steamTurbine?.steamTempC === 180
  && processData(steamId)?.steamTurbine?.openInlets === 3
  && processData(steamId)?.generatorTune?.tunerMachinery === 6
  && processData(steamId)?.generatorTune?.installerLit === true);
check('蒸汽涡轮能力生成芯片 Provider 输入端口',
  !!providerEdge(steamId, POWER_STATION_TOOLS_MATERIAL_ID, 'steam-turbine', 'input'));

// 内部目标即使可被深层查询找到，也不属于根画布直接节点。
const internalGeneratorId = 'internal-generator';
const groupId = 'black-box-group';
useStore.setState({
  nodes: [...st().nodes, {
    id: groupId,
    type: 'foldnode',
    position: { x: 1400, y: 200 },
    data: {
      kind: 'group',
      name: '黑盒系统',
      subgraph: {
        nodes: [{
          id: internalGeneratorId,
          type: 'process',
          position: { x: 0, y: 0 },
          data: { kind: 'process', processId: 'b:HydrogenGenerator#0', recipeIds: [] },
        }],
        edges: [],
        boundaryNodeIds: [],
      },
    } as FoldNodeData,
  }],
});
const blackBoxResult = st().applyMaterialPlacementIntentToNode(chipId, internalGeneratorId, chipIntent);
check('已有目标能力不能穿透折叠系统修改内部驱动',
  !blackBoxResult.ok && blackBoxResult.kind === 'incompatible');
check('折叠内部发电机配置未改变', processData(internalGeneratorId)?.generatorTune?.enabled !== true);

console.log(failures === 0
  ? '\nProvider 已有目标能力：全部通过 ✅'
  : `\nProvider 已有目标能力：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
