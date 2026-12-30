// 电控站调校 store/solver 集成回归：node --import tsx src/solver/generatorTune.store.check.ts
import type { Edge } from '@xyflow/react';
import { findNodeDeep, useStore, type AppNode } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import {
  POWER_STATION_TOOLS_MATERIAL_ID,
  TUNABLE_GENERATOR_ENTITY_IDS,
  generatorTuneStats,
  powerControlStationProcessId,
  powerControlStationStats,
} from '../data/generatorTuneModel';
import { processById } from '../data/processes';
import { powerSummaryForNodes, processPowerProfile } from '../data/powerModel';
import { buildPlayerCalculationDocumentForEdge } from '../explain/playerCalculationDocument';
import { generatorTuneMaintenanceDriverId, storeToLinear } from '../calculation/integration/store-bridge';
import { solveIntMinMax } from '@engine-test/linsolve';

const st = () => useStore.getState();
const reset = () => st().resetCanvas();
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);

let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};

const processNode = (nodeId: string): AppNode | undefined => (
  st().nodes.find((node) => node.id === nodeId && node.data.kind === 'process')
);
const processData = (nodeId: string): ProcessNodeData | undefined => {
  const data = processNode(nodeId)?.data;
  return data?.kind === 'process' ? data as ProcessNodeData : undefined;
};
const materialIdOf = (nodeId: string): string | undefined => {
  const data = st().nodes.find((node) => node.id === nodeId)?.data;
  return data?.kind === 'material' ? (data as MaterialNodeData).materialId : undefined;
};
const materialNode = (materialId: string): AppNode | undefined => (
  st().nodes.find((node) => node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === materialId)
);
const portEdge = (nodeId: string, materialId: string, direction: 'in' | 'out'): Edge | undefined => (
  st().edges.find((edge) => direction === 'in'
    ? edge.target === nodeId && materialIdOf(edge.source) === materialId
    : edge.source === nodeId && materialIdOf(edge.target) === materialId)
);
const maintenanceEdges = (nodeId: string): Edge[] => st().edges.filter((edge) => (
  edge.target === nodeId
  && materialIdOf(edge.source) === POWER_STATION_TOOLS_MATERIAL_ID
  && (edge.data as { generatorTuneMaintenance?: boolean } | undefined)?.generatorTuneMaintenance === true
));
const baseRate = (edge: Edge | undefined): number | undefined => (
  (edge?.data as { rate?: number } | undefined)?.rate
);
const solvedRate = (edge: Edge | undefined): number | undefined => (
  edge ? st().solveTrace.edges[edge.id]?.value : undefined
);
const balanceFor = (materialId: string) => st().balance.find((entry) => entry.materialId === materialId);

function addActiveGenerator(processId: string): string {
  const nodeId = st().addProcessNode(processId, { x: 0, y: 0 });
  if (nodeId && (processData(nodeId)?.recipeIds?.length ?? 0) === 0) st().addRecipeToProcess(nodeId, processId);
  st().setProcessCount(nodeId, 1);
  return nodeId;
}

// ---------------------------------------------------------------------------
// Hydrogen：开关、M0/M20 的 D+t 芯片率与稳态平均功率。
// ---------------------------------------------------------------------------
reset();
const hydrogenId = addActiveGenerator('b:HydrogenGenerator#0');
const hydrogenProc = processById.get('b:HydrogenGenerator#0')!;
const hydrogenBasePower = processPowerProfile(hydrogenProc, processData(hydrogenId)).generatedW;

st().setGeneratorTuneConfig(hydrogenId, { enabled: true, tunerMachinery: 0, installerLit: false });
let hydrogenChipEdge = maintenanceEdges(hydrogenId)[0];
const m0 = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: false });
check('氢气发电机开启调校后生成唯一微芯片输入边', maintenanceEdges(hydrogenId).length === 1);
check('氢气发电机 M0 暗光微芯片率按 600/(1800+30) 折算', near(baseRate(hydrogenChipEdge), m0.chipRateGs),
  `got ${baseRate(hydrogenChipEdge)}`);
check('氢气发电机持续维护调校后按 M0 覆盖率折算长期平均功率', near(
  processPowerProfile(hydrogenProc, processData(hydrogenId)).generatedW,
  hydrogenBasePower * m0.powerMultiplier,
));

st().setGeneratorTuneConfig(hydrogenId, { enabled: true, tunerMachinery: 0, installerLit: true });
hydrogenChipEdge = maintenanceEdges(hydrogenId)[0];
const m0Lit = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: true });
check('切换安装格有光后配置落盘且原维护端口更新为有光 D+t 流率',
  processData(hydrogenId)?.generatorTune?.installerLit === true
  && maintenanceEdges(hydrogenId).length === 1
  && near(baseRate(hydrogenChipEdge), m0Lit.chipRateGs)
  && (baseRate(hydrogenChipEdge) ?? 0) > m0.chipRateGs,
  JSON.stringify({ config: processData(hydrogenId)?.generatorTune, rate: baseRate(hydrogenChipEdge) }));
check('M0 有光长期平均功率随安装空窗缩短而更新', near(
  processPowerProfile(hydrogenProc, processData(hydrogenId)).generatedW,
  hydrogenBasePower * m0Lit.powerMultiplier,
));

st().setGeneratorTuneConfig(hydrogenId, { enabled: true, tunerMachinery: 20, installerLit: false });
hydrogenChipEdge = maintenanceEdges(hydrogenId)[0];
const m20 = generatorTuneStats({ enabled: true, tunerMachinery: 20, installerLit: false });
check('氢气发电机 M20 微芯片率按 600/(2700+10) 折算', near(baseRate(hydrogenChipEdge), m20.chipRateGs),
  `got ${baseRate(hydrogenChipEdge)}`);
check('M0/M20 只更新同一维护端口、不产生重复边', maintenanceEdges(hydrogenId).length === 1);

st().setGeneratorTuneConfig(hydrogenId, { enabled: false });
check('氢气发电机关闭调校后删除微芯片输入边', maintenanceEdges(hydrogenId).length === 0);
check('氢气发电机关闭调校后恢复基础功率', near(
  processPowerProfile(hydrogenProc, processData(hydrogenId)).generatedW,
  hydrogenBasePower,
));

// ---------------------------------------------------------------------------
// Steam：动态热模型的功率同样在最后乘以稳态调校倍率，关闭后删除维护边。
// ---------------------------------------------------------------------------
reset();
const steamId = st().addProcessNode('b:SteamTurbine2#thermal', { x: 0, y: 0 });
st().setSteamTurbineConfig(steamId, { steamTempC: 200, openInlets: 5 });
st().setProcessCount(steamId, 1);
const steamProc = processById.get('b:SteamTurbine2#thermal')!;
const steamBasePower = processPowerProfile(steamProc, processData(steamId)).generatedW;
st().setGeneratorTuneConfig(steamId, { enabled: true, tunerMachinery: 0 });
check('蒸汽涡轮机开启调校后生成微芯片输入边', maintenanceEdges(steamId).length === 1);
check('蒸汽涡轮机动态发电量应用稳态调校倍率', near(
  processPowerProfile(steamProc, processData(steamId)).generatedW,
  steamBasePower * m0.powerMultiplier,
), `base=${steamBasePower}`);
st().setGeneratorTuneConfig(steamId, { enabled: false });
check('蒸汽涡轮机关闭调校后删除微芯片输入边', maintenanceEdges(steamId).length === 0);
check('蒸汽涡轮机关闭调校后恢复热模型功率', near(
  processPowerProfile(steamProc, processData(steamId)).generatedW,
  steamBasePower,
));

// ---------------------------------------------------------------------------
// 固定数量：发电与 Buff 维护均按填写数量运行。
// ---------------------------------------------------------------------------
reset();
const capHydrogenId = addActiveGenerator('b:HydrogenGenerator#0');
st().setProcessCount(capHydrogenId, 3);
st().setGeneratorTuneConfig(capHydrogenId, { enabled: true, tunerMachinery: 0 });
const capChipEdge = maintenanceEdges(capHydrogenId)[0];
const capFuelEdge = portEdge(capHydrogenId, 'Hydrogen', 'in');
const capTrace = st().solveTrace.processes[capHydrogenId];
const capMaintenanceDriverId = generatorTuneMaintenanceDriverId(capHydrogenId);
const capLinearGraph = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
const capLinearResult = solveIntMinMax(capLinearGraph);
const capActiveScale = capTrace?.recipes.find((recipe) => recipe.key === 'b:HydrogenGenerator#0')?.value;
const capMaintenanceDriver = capLinearGraph.drivers.find((driver) => driver.id === capMaintenanceDriverId);
const capMaintenanceScale = capLinearResult.scales.find((scale) => scale.driver === capMaintenanceDriverId)?.value;
check('固定 3 台按 3 台发电运行', near(capActiveScale, 3), `active=${capActiveScale}`);
check('固定 3 台氢气消耗按单台率计算', near(solvedRate(capFuelEdge), 3 * (baseRate(capFuelEdge) ?? NaN)), `flow=${solvedRate(capFuelEdge)}`);
check('固定运行配方直接承担维护，不再创建上限模式的维护侧车', capMaintenanceDriver == null && capMaintenanceScale == null);
check('固定 3 台 的视觉芯片边仍保存 M0 单台基础率', near(baseRate(capChipEdge), m0.chipRateGs),
  `got ${baseRate(capChipEdge)}`);
check('固定 3 台 的微芯片总维护率 = 3 × M0 单台率', near(solvedRate(capChipEdge), 3 * m0.chipRateGs),
  `got ${solvedRate(capChipEdge)}`);
check('固定 3 台 的微芯片外部缺口诚实记录为总维护率', near(balanceFor(POWER_STATION_TOOLS_MATERIAL_ID)?.net, -3 * m0.chipRateGs),
  `got ${balanceFor(POWER_STATION_TOOLS_MATERIAL_ID)?.net}`);

const capMaintenanceDocumentResult = capChipEdge
  ? buildPlayerCalculationDocumentForEdge(
      st().nodes,
      st().edges,
      { edgeId: capChipEdge.id },
      st().solveTrace,
    )
  : undefined;
const capMaintenanceDocument = capMaintenanceDocumentResult?.ok
  ? capMaintenanceDocumentResult.document
  : undefined;
check('调校维护边文档标题与摘要使用 D+t 求解后的总流量',
  capMaintenanceDocument?.title.includes('0.98 个/周期') === true
  && capMaintenanceDocument.summary.includes('0.98 个/周期')
  && !capMaintenanceDocument.title.includes('0.33 个/周期'));
check('调校维护边文档仍在公式中保留单台率 × 安装台数',
  capMaintenanceDocument?.mainStep?.equation?.substitution?.includes('0.327869 枚/周期·台 × 3 台') === true
  && capMaintenanceDocument.mainStep.equation.result?.includes('0.98 个/周期') === true,
  JSON.stringify(capMaintenanceDocument?.mainStep?.equation));

// 裸发电机没有激活燃料配方，但已安装建筑上的 Buff 仍会到期。
reset();
const bareHydrogenId = st().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
st().setProcessCount(bareHydrogenId, 3);
st().setGeneratorTuneConfig(bareHydrogenId, { enabled: true, tunerMachinery: 0 });
const bareChipEdge = maintenanceEdges(bareHydrogenId)[0];
const bareMaintenanceDriverId = generatorTuneMaintenanceDriverId(bareHydrogenId);
const bareLinearGraph = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
const bareLinearResult = solveIntMinMax(bareLinearGraph);
const bareMaintenanceDriver = bareLinearGraph.drivers.find((driver) => driver.id === bareMaintenanceDriverId);
const bareMaintenanceScale = bareLinearResult.scales.find((scale) => scale.driver === bareMaintenanceDriverId)?.value;
check('裸发电机保持 recipeIds=[] 且没有燃料边', processData(bareHydrogenId)?.recipeIds?.length === 0
  && !portEdge(bareHydrogenId, 'Hydrogen', 'in')
  && balanceFor('Hydrogen') == null);
check('裸发电机固定 3 台仍建立唯一芯片维护边', maintenanceEdges(bareHydrogenId).length === 1
  && near(baseRate(bareChipEdge), m0.chipRateGs));
check('裸发电机固定 3 台的独立维护规模与芯片总量正确', bareMaintenanceDriver?.fixedCount === 3
  && bareMaintenanceDriver.recipes.length === 1
  && bareMaintenanceDriver.recipes[0]?.id === bareMaintenanceDriverId
  && near(bareMaintenanceScale, 3)
  && near(solvedRate(bareChipEdge), 3 * m0.chipRateGs),
  JSON.stringify({ driver: bareMaintenanceDriver, scale: bareMaintenanceScale, edge: solvedRate(bareChipEdge) }));

// ---------------------------------------------------------------------------
// 电控站：机械属性/光照动态吞吐，切换元素，单站质量守恒。
// ---------------------------------------------------------------------------
reset();
const stationId = st().addProcessNode(powerControlStationProcessId('Copper'), { x: 0, y: 0 });
st().setProcessCount(stationId, 1);
const stationDefault = powerControlStationStats({ makerMachinery: 20, makerLit: false, materialId: 'Copper' });
check('电控站新节点默认 M20，输入/输出边均为 93.75 g/s',
  near(baseRate(portEdge(stationId, 'Copper', 'in')), stationDefault.inputRateGs)
  && near(baseRate(portEdge(stationId, POWER_STATION_TOOLS_MATERIAL_ID, 'out')), stationDefault.outputRateGs));

st().setPowerControlStationConfig(stationId, { makerMachinery: 20, makerLit: false, materialId: 'Copper' });
const stationM20 = powerControlStationStats({ makerMachinery: 20, makerLit: false, materialId: 'Copper' });
check('电控站 M20 工作速度 3 倍，边速率同步为 93.75 g/s',
  near(baseRate(portEdge(stationId, 'Copper', 'in')), stationM20.inputRateGs)
  && near(baseRate(portEdge(stationId, POWER_STATION_TOOLS_MATERIAL_ID, 'out')), stationM20.outputRateGs));

st().setPowerControlStationConfig(stationId, { makerMachinery: 20, makerLit: true, materialId: 'Steel' });
const stationM20Lit = powerControlStationStats({ makerMachinery: 20, makerLit: true, materialId: 'Steel' });
const stationData = processData(stationId)!;
check('电控站有光时工作速度额外 +15%，输入/输出边同步更新',
  near(baseRate(portEdge(stationId, 'Steel', 'in')), stationM20Lit.inputRateGs)
  && near(baseRate(portEdge(stationId, POWER_STATION_TOOLS_MATERIAL_ID, 'out')), stationM20Lit.outputRateGs),
  `got ${baseRate(portEdge(stationId, 'Steel', 'in'))}`);
check('电控站切换为钢后过程身份与输入材料同步切换',
  stationData.processId === powerControlStationProcessId('Steel')
  && stationData.powerControlStation?.materialId === 'Steel'
  && !portEdge(stationId, 'Copper', 'in')
  && !!portEdge(stationId, 'Steel', 'in'));
check('固定 1 台电控站时钢输入与芯片输出质量守恒',
  near(balanceFor('Steel')?.net, -stationM20Lit.inputRateGs)
  && near(balanceFor(POWER_STATION_TOOLS_MATERIAL_ID)?.net, stationM20Lit.outputRateGs)
  && near(stationM20Lit.inputRateGs, stationM20Lit.outputRateGs)
  && st().conflict == null);

// 将电控站与一台 M0 氢气发电机连接；电控站台数自由反推，芯片节点必须严格平衡。
st().setProcessCount(stationId, undefined);
const linkedHydrogenId = addActiveGenerator('b:HydrogenGenerator#0');
st().setGeneratorTuneConfig(linkedHydrogenId, { enabled: true, tunerMachinery: 0 });
const stationChipEdge = portEdge(stationId, POWER_STATION_TOOLS_MATERIAL_ID, 'out')!;
const generatorChipEdge = maintenanceEdges(linkedHydrogenId)[0]!;
st().mergeMaterialNodes(stationChipEdge.target, generatorChipEdge.source);
const linkedStationData = processData(stationId)!;
const linkedChipBalance = balanceFor(POWER_STATION_TOOLS_MATERIAL_ID);
check('制片端连接 M0 调校端后，求解器反推所需电控站台数', near(
  linkedStationData.count,
  m0.chipRateGs / stationM20Lit.outputRateGs,
), `got ${linkedStationData.count}`);
check('连接后的微芯片生产与维护严格平衡', near(linkedChipBalance?.net, 0)
  && near(linkedChipBalance?.flow, m0.chipRateGs)
  && st().conflict == null,
  JSON.stringify(linkedChipBalance));
check('连接后的钢消耗等于微芯片实际维护质量流', near(balanceFor('Steel')?.net, -m0.chipRateGs),
  `got ${balanceFor('Steel')?.net}`);

// 多燃料发电机节点的显示 count 可保持待求；电力汇总必须使用求解侧车的总运行规模。
reset();
const petroleumGeneratorId = st().addProcessNode('b:PetroleumGenerator#0:Petroleum', { x: 0, y: 0 });
st().addRecipeToProcess(petroleumGeneratorId, 'b:PetroleumGenerator#0:Petroleum');
st().addRecipeToProcess(petroleumGeneratorId, 'b:PetroleumGenerator#0:Ethanol');
st().setGeneratorTuneConfig(petroleumGeneratorId, { enabled: true, tunerMachinery: 0 });
const petroleumCarbonDioxide = materialNode('CarbonDioxide');
if (petroleumCarbonDioxide) st().setExternalPort(petroleumCarbonDioxide.id, { mode: 'pin', value: 500 });
const petroleumData = processData(petroleumGeneratorId)!;
const petroleumProcess = processById.get(petroleumData.processId)!;
const petroleumTrace = st().solveTrace.processes[petroleumGeneratorId];
const petroleumPower = processPowerProfile(petroleumProcess, petroleumData);
const petroleumPowerSummary = powerSummaryForNodes(st().nodes, st().solveTrace.processes);
check('石油+乙醇多配方未钉节点由 CO₂ 需求反推 actualScale=1', petroleumData.pinned !== true
  && petroleumData.recipeIds?.length === 2
  && near(petroleumTrace?.actualScale, 1)
  && petroleumTrace?.determined === true,
  JSON.stringify(petroleumTrace));
check('石油+乙醇多配方节点显示调校后的长期平均功率', near(
  petroleumPower.generatedW,
  2000 * m0.powerMultiplier,
),
  JSON.stringify(petroleumPower));
check('电力汇总读取求解 actualScale，并应用长期平均调校倍率',
  near(petroleumPowerSummary.generatedW, 2000 * m0.powerMultiplier)
  && near(petroleumPowerSummary.netW, 2000 * m0.powerMultiplier)
  && petroleumPowerSummary.unknownCount === 0,
  JSON.stringify(petroleumPowerSummary));

// ---------------------------------------------------------------------------
// 人力/太阳能过程不在可调校过程库；即使旧图伪造节点，store 动作也必须无操作。
// ---------------------------------------------------------------------------
reset();
const excludedNodes: AppNode[] = [
  {
    id: 'manual_generator',
    type: 'process',
    position: { x: 0, y: 0 },
    data: { kind: 'process', processId: 'b:ManualGenerator#0', recipeIds: [], count: 1, pinned: true },
  },
  {
    id: 'solar_panel',
    type: 'process',
    position: { x: 300, y: 0 },
    data: { kind: 'process', processId: 'b:SolarPanel#0', recipeIds: [], count: 1, pinned: true },
  },
];
useStore.setState({ nodes: excludedNodes, edges: [] });
for (const node of excludedNodes) {
  st().setGeneratorTuneConfig(node.id, { enabled: true, tunerMachinery: 20 });
  check(`${node.id === 'manual_generator' ? '人力发电机' : '太阳能板'}不接受调校配置`,
    processData(node.id)?.generatorTune == null && maintenanceEdges(node.id).length === 0);
}

// ---------------------------------------------------------------------------
// 可调校发电机与电控站含专属动态端口，过程节点合并必须整体拒绝且图保持原样。
// ---------------------------------------------------------------------------
for (const entityId of TUNABLE_GENERATOR_ENTITY_IDS) {
  reset();
  const process = [...processById.values()].find((candidate) => candidate.entityId === entityId);
  const targetId = process ? st().addProcessNode(process.id, { x: 0, y: 0 }) : '';
  const sourceId = process ? st().addProcessNode(process.id, { x: 420, y: 0 }) : '';
  const graphBefore = JSON.stringify({ nodes: st().nodes, edges: st().edges });
  st().mergeProcessNodes(targetId, sourceId);
  const graphAfter = JSON.stringify({ nodes: st().nodes, edges: st().edges });
  check(`${entityId} 两个节点合并被拒绝且图不变`, !!process && !!targetId && !!sourceId
    && graphAfter === graphBefore
    && !!processNode(targetId) && !!processNode(sourceId));
}

reset();
const stationMergeTarget = st().addProcessNode(powerControlStationProcessId('Copper'), { x: 0, y: 0 });
const stationMergeSource = st().addProcessNode(powerControlStationProcessId('Steel'), { x: 500, y: 0 });
const stationGraphBefore = JSON.stringify({ nodes: st().nodes, edges: st().edges });
st().mergeProcessNodes(stationMergeTarget, stationMergeSource);
check('两个电控站节点合并被拒绝且图不变',
  JSON.stringify({ nodes: st().nodes, edges: st().edges }) === stationGraphBefore
  && !!processNode(stationMergeTarget) && !!processNode(stationMergeSource));

// ---------------------------------------------------------------------------
// 折叠内开关：关闭调校必须同步清除子图维护边、边界副本和顶层视觉边。
// ---------------------------------------------------------------------------
reset();
const foldedGeneratorId = addActiveGenerator('b:HydrogenGenerator#0');
st().setGeneratorTuneConfig(foldedGeneratorId, { enabled: true, tunerMachinery: 0 });
useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: true })) });
const foldedGeneratorGroupId = st().foldSelection('调校发电机');
st().setGeneratorTuneConfig(foldedGeneratorId, { enabled: false });
const foldedGeneratorGroup = foldedGeneratorGroupId
  ? st().nodes.find((node) => node.id === foldedGeneratorGroupId)
  : undefined;
const foldedGeneratorSubgraph = foldedGeneratorGroup?.data.kind === 'group'
  ? foldedGeneratorGroup.data.subgraph
  : undefined;
check('折叠内关闭调校后芯片边界、内部边和视觉边均被清除', !!foldedGeneratorGroupId
  && !st().nodes.some((node) => node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === POWER_STATION_TOOLS_MATERIAL_ID)
  && !foldedGeneratorSubgraph?.nodes.some((node) => node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === POWER_STATION_TOOLS_MATERIAL_ID)
  && !foldedGeneratorSubgraph?.edges.some((edge) => edge.source === foldedGeneratorId || edge.target === foldedGeneratorId
    ? materialIdOf(edge.source) === POWER_STATION_TOOLS_MATERIAL_ID || materialIdOf(edge.target) === POWER_STATION_TOOLS_MATERIAL_ID
    : false)
  && !st().edges.some((edge) => (edge.data as { fold?: boolean } | undefined)?.fold
    && materialIdOf(edge.source) === POWER_STATION_TOOLS_MATERIAL_ID));
if (foldedGeneratorGroupId) st().unfoldGroup(foldedGeneratorGroupId);
check('展开关闭调校的折叠组后没有孤儿芯片节点',
  !st().nodes.some((node) => node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === POWER_STATION_TOOLS_MATERIAL_ID)
  && st().nodes.filter((node) => node.data.kind === 'material').every((node) => (
    st().edges.some((edge) => edge.source === node.id || edge.target === node.id)
  )));

// 两个折叠组共享同一芯片边界：关闭其一只能移除该组的视觉输入，另一组仍保持连接。
reset();
const sharedA = addActiveGenerator('b:HydrogenGenerator#0');
const sharedB = addActiveGenerator('b:HydrogenGenerator#0');
st().setGeneratorTuneConfig(sharedA, { enabled: true, tunerMachinery: 0 });
st().setGeneratorTuneConfig(sharedB, { enabled: true, tunerMachinery: 0 });
const sharedAEdge = maintenanceEdges(sharedA)[0]!;
const sharedBEdge = maintenanceEdges(sharedB)[0]!;
st().mergeMaterialNodes(sharedAEdge.source, sharedBEdge.source);
const sharedChipNodeId = sharedAEdge.source;
useStore.setState({ nodes: st().nodes.map((node) => ({
  ...node,
  selected: node.id === sharedA || node.id === sharedChipNodeId,
})) });
const sharedGroupA = st().foldSelection('调校组 A');
useStore.setState({ nodes: st().nodes.map((node) => ({
  ...node,
  selected: node.id === sharedB || node.id === sharedChipNodeId,
})) });
const sharedGroupB = st().foldSelection('调校组 B');
st().setGeneratorTuneConfig(sharedA, { enabled: false });
const sharedChipNode = st().nodes.find((node) => node.id === sharedChipNodeId);
const groupAChipFoldEdge = st().edges.find((edge) => (
  (edge.data as { fold?: boolean } | undefined)?.fold
  && edge.source === sharedChipNodeId && edge.target === sharedGroupA
));
const groupBChipFoldEdge = st().edges.find((edge) => (
  (edge.data as { fold?: boolean } | undefined)?.fold
  && edge.source === sharedChipNodeId && edge.target === sharedGroupB
));
check('两个折叠组共享芯片边界时关闭 A 仍保留 B 的边界与维护配置', !!sharedGroupA && !!sharedGroupB
  && sharedChipNode?.data.kind === 'material'
  && !groupAChipFoldEdge
  && !!groupBChipFoldEdge
  && (findNodeDeep(st().nodes, sharedA)?.data as ProcessNodeData | undefined)?.generatorTune?.enabled === false
  && (findNodeDeep(st().nodes, sharedB)?.data as ProcessNodeData | undefined)?.generatorTune?.enabled === true);

console.log(failures === 0 ? '\n电控站调校 store/solver 集成回归 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
