// 热量作为普通节点：pnpm exec tsx src/solver/thermalNodes.check.ts
import type { Edge } from '@xyflow/react';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData, TemperatureChangeNodeConfig, TransitionNodeConfig } from '../types';
import { flowToGs } from '../data/database';
import { defaultTransitionTemperatureC, normalizeTransitionNodeConfig, temperatureChangeTemperatureModePatch } from '../data/heatModel';
import { powerSummaryForNodes, processPowerProfile } from '../data/powerModel';
import { driverTransformsConsuming, processById } from '../data/processes';
import { CANVAS_FILE_VERSION } from '../persistence/canvasDocument';
import { displayedMaterialTemperatureInfo, fixedMaterialTemperatureInfoFromProducers, materialStateTemperatureInfo } from '../utils/temperatureSource';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;
const st = () => useStore.getState();
const matId = (nodeId: string): string | undefined => {
  const n = st().nodes.find((node) => node.id === nodeId);
  return n?.data.kind === 'material' ? (n.data as MaterialNodeData).materialId : undefined;
};
const edgeBy = (procId: string, materialId: string, dir: 'in' | 'out'): Edge | undefined => st().edges.find((e) => (
  dir === 'in'
    ? e.target === procId && matId(e.source) === materialId
    : e.source === procId && matId(e.target) === materialId
));
const rateOf = (edge: Edge | undefined): number => (edge?.data as { rate?: number } | undefined)?.rate ?? 0;
const portRateOf = (ports: Array<{ materialId: string; rate: number }> | undefined, materialId: string): number => ports?.find((p) => p.materialId === materialId)?.rate ?? 0;
const labelOf = (edge: Edge | undefined): string => (edge?.data as { label?: string } | undefined)?.label ?? '';
const tempOf = (edge: Edge | undefined): number | undefined => (edge?.data as { temperatureC?: number } | undefined)?.temperatureC;
const countOf = (procId: string | undefined): number | undefined => {
  const n = procId ? st().nodes.find((node) => node.id === procId) : undefined;
  return n?.data.kind === 'process' ? (n.data as ProcessNodeData).count : undefined;
};
const nodeTempOf = (nodeId: string | undefined): number | undefined => {
  if (!nodeId) return undefined;
  const n = st().nodes.find((node) => node.id === nodeId);
  return n?.data.kind === 'material' ? (n.data as MaterialNodeData).temperature?.valueC : undefined;
};
const displayedTempOf = (nodeId: string | undefined, materialId: string): number | undefined => (
  nodeId ? displayedMaterialTemperatureInfo(st().nodes, st().edges, nodeId, materialId)?.valueC : undefined
);
const thermalSideOf = (edge: Edge | undefined): string | undefined => (edge?.data as { thermalSide?: string } | undefined)?.thermalSide;
const thermalPendingOf = (edge: Edge | undefined): boolean => !!(edge?.data as { thermalPending?: boolean } | undefined)?.thermalPending;
const tempProcessId = 'custom:TemperatureChange#heat';
const addTempChange = (materialNodeId: string, config: TemperatureChangeNodeConfig & { materialId: string }): string => {
  const id = st().addBareDriver(materialNodeId, tempProcessId, 'dest');
  if (!id) throw new Error('failed to add temperature change node');
  st().setTemperatureChangeConfig(id, config);
  return id;
};
const addTransition = (materialNodeId: string | undefined, processId: string, config: TransitionNodeConfig = {}): string => {
  if (!materialNodeId) throw new Error(`missing transition input for ${processId}`);
  const id = st().addBareDriver(materialNodeId, processId, 'dest');
  if (!id) throw new Error(`failed to add transition node ${processId}`);
  st().addRecipeToProcess(id, processId);
  st().setTransitionConfig(id, { heatMode: 'normal', ...config });
  return id;
};
const heatNodeOfProcess = (procId: string): string | undefined => {
  const edge = st().edges.find((e) => (e.source === procId || e.target === procId)
    && matId(e.source === procId ? e.target : e.source) === 'Heat');
  return edge?.source === procId ? edge.target : edge?.source;
};
const mergeHeatOfProcess = (targetHeatNodeId: string | undefined, procId: string): string | undefined => {
  const heatNodeId = heatNodeOfProcess(procId);
  if (targetHeatNodeId && heatNodeId && targetHeatNodeId !== heatNodeId) st().mergeMaterialNodes(targetHeatNodeId, heatNodeId);
  return targetHeatNodeId ?? heatNodeId;
};

st().resetCanvas();
const oxyliteInput = st().addMaterialNode('OxyRock', { x: 0, y: 0 });
const naturalOxylite = driverTransformsConsuming('OxyRock')
  .find((transform) => transform.id === 'volatile:cell:OxyRock');
if (naturalOxylite) st().addDriverEdge(oxyliteInput, naturalOxylite, 'dest');
const oxyliteSublimation = st().edges.find((edge) => (
  (edge.data as { driver?: { transformId?: string; ratio?: number } } | undefined)?.driver?.transformId
    === 'volatile:cell:OxyRock'
));
check('氧石充分挥发不生成 Heat 输入', !!oxyliteSublimation
  && !st().edges.some((edge) => matId(edge.source) === 'Heat' || matId(edge.target) === 'Heat'));
check('氧石充分挥发使用轻量驱动边而非相变过程节点', !!oxyliteSublimation
  && st().nodes.every((node) => node.data.kind !== 'process'));
check('自然方块氧石充分挥发按 50% 质量比结算',
  (oxyliteSublimation?.data as { driver?: { ratio?: number } } | undefined)?.driver?.ratio === 0.5);

st().resetCanvas();
const genericHeatSink = st().addProcessNode('b:MassiveHeatSink#0', { x: 0, y: 0 });
st().addRecipeToProcess(genericHeatSink, 'b:MassiveHeatSink#0');
check('普通 Heat 输入驱动默认考虑热量', !!edgeBy(genericHeatSink, 'Heat', 'in'));
st().setRecipeHeatMode(genericHeatSink, 'ignore');
check('普通配方驱动可关闭 Heat 输入', !edgeBy(genericHeatSink, 'Heat', 'in'));
st().setRecipeHeatMode(genericHeatSink, 'normal');
check('普通配方驱动可重新开启 Heat 输入', !!edgeBy(genericHeatSink, 'Heat', 'in'));

st().resetCanvas();
const turbine = st().addProcessNode('b:SteamTurbine2#thermal', { x: 0, y: 0 });
st().setSteamTurbineConfig(turbine, { steamTempC: 200, openInlets: 5 });
check('蒸汽机建筑模式有 Steam 输入', near(rateOf(edgeBy(turbine, 'Steam', 'in')), 2000));
check('蒸汽机建筑模式 Steam 输入带温度', tempOf(edgeBy(turbine, 'Steam', 'in')) === 200);
check('蒸汽机建筑模式有 Water 输出', near(rateOf(edgeBy(turbine, 'Water', 'out')), 2000));
check('蒸汽机建筑模式 Water 输出 95C', tempOf(edgeBy(turbine, 'Water', 'out')) === 95);
check('蒸汽机建筑模式不生成 Power 物质边', !edgeBy(turbine, 'Power', 'out'));
check('蒸汽机建筑模式发电 850W 作为节点元数据', near(processPowerProfile(processById.get('b:SteamTurbine2#thermal')!, st().nodes.find((n) => n.id === turbine)?.data as ProcessNodeData).generatedW, 850));
check('蒸汽机建筑模式输出 10%+4kDTU/s 自身废热', near(rateOf(edgeBy(turbine, 'Heat', 'out')), 91.759));
check('蒸汽机建筑模式 Heat 边标记涡轮废热', thermalSideOf(edgeBy(turbine, 'Heat', 'out')) === '涡轮废热');

st().setSteamTurbineConfig(turbine, { steamTempC: 124 });
const coldTurbineData = st().nodes.find((n) => n.id === turbine)?.data as ProcessNodeData | undefined;
check('蒸汽机存储并允许低于125°C的设置', coldTurbineData?.steamTurbine?.steamTempC === 124);
check('蒸汽机低温停机后store移除全部输入输出边', !st().edges.some((edge) => edge.source === turbine || edge.target === turbine), JSON.stringify(st().edges));
check('蒸汽机低温停机后store功率归零', near(processPowerProfile(processById.get('b:SteamTurbine2#thermal')!, coldTurbineData).generatedW, 0));
st().setSteamTurbineConfig(turbine, { steamTempC: 125 });
check('蒸汽机恢复到125°C后store重建Steam输入和Water输出', !!edgeBy(turbine, 'Steam', 'in') && !!edgeBy(turbine, 'Water', 'out'));

st().importCanvas(JSON.stringify({
  format: 'oni-canvas',
  version: CANVAS_FILE_VERSION,
  nodes: [
    {
      id: 'mat_savedSteam_10000',
      type: 'material',
      position: { x: 0, y: 0 },
      data: { kind: 'material', materialId: 'Steam', temperature: { mode: 'fixed', valueC: 135, heatSide: 'output', editedAt: 10000 } },
    },
    {
      id: 'proc_savedTurbine_10001',
      type: 'process',
      position: { x: 240, y: 0 },
      data: {
        kind: 'process',
        processId: 'b:SteamTurbine2#thermal',
        recipeIds: ['b:SteamTurbine2#thermal'],
        steamTurbine: { steamTempC: 135, openInlets: 5, steamTempEditedAt: 10000 },
      },
    },
    { id: 'mat_savedWater_10002', type: 'material', position: { x: 480, y: -60 }, data: { kind: 'material', materialId: 'Water' } },
    { id: 'mat_savedHeat_10003', type: 'material', position: { x: 480, y: 60 }, data: { kind: 'material', materialId: 'Heat' } },
  ],
  edges: [
    { id: 'e_savedSteam_10004', source: 'mat_savedSteam_10000', target: 'proc_savedTurbine_10001', type: 'rate', data: { rate: 2000, temperatureC: 135 } },
    { id: 'e_savedWater_10005', source: 'proc_savedTurbine_10001', target: 'mat_savedWater_10002', type: 'rate', data: { rate: 2000, temperatureC: 95 } },
    { id: 'e_savedHeat_10006', source: 'proc_savedTurbine_10001', target: 'mat_savedHeat_10003', type: 'rate', data: { rate: 91.759, thermalSide: '涡轮废热' } },
  ],
}));
st().setMaterialTemperature('mat_savedSteam_10000', { mode: 'fixed', valueC: 150 });
const savedSteamTemp = (st().nodes.find((n) => n.id === 'mat_savedSteam_10000')?.data as MaterialNodeData | undefined)?.temperature?.valueC;
const savedTurbineTemp = (st().nodes.find((n) => n.id === 'proc_savedTurbine_10001')?.data as ProcessNodeData | undefined)?.steamTurbine?.steamTempC;
check('导入高版本温度锚点后仍可修改蒸汽温度', savedSteamTemp === 150 && savedTurbineTemp === 150 && tempOf(st().edges.find((e) => e.id === 'e_savedSteam_10004')) === 150,
  `steam=${savedSteamTemp} turbine=${savedTurbineTemp} edge=${tempOf(st().edges.find((e) => e.id === 'e_savedSteam_10004'))}`);

st().resetCanvas();
const phaseTurbineWater = st().addMaterialNode('Water', { x: 0, y: 0 });
const phaseTurbineProc = addTransition(phaseTurbineWater, 't:Water>Steam', { fromC: 95 });
const phaseTurbineSteam = edgeBy(phaseTurbineProc, 'Steam', 'out')?.target;
const phaseTurbine = phaseTurbineSteam ? st().addBareDriver(phaseTurbineSteam, 'b:SteamTurbine2#thermal', 'dest') : undefined;
if (phaseTurbine) st().setSteamTurbineConfig(phaseTurbine, { steamTempC: 150 });
let phaseTurbineTransitionCfg = (st().nodes.find((n) => n.id === phaseTurbineProc)?.data as ProcessNodeData | undefined)?.transition;
check('蒸汽机输入温度会同步相变输出温度', phaseTurbineTransitionCfg?.phaseC === 150, `phase=${phaseTurbineTransitionCfg?.phaseC}`);
st().setTransitionConfig(phaseTurbineProc, { phaseC: 180 });
const phaseTurbineCfg = phaseTurbine ? (st().nodes.find((n) => n.id === phaseTurbine)?.data as ProcessNodeData | undefined)?.steamTurbine : undefined;
phaseTurbineTransitionCfg = (st().nodes.find((n) => n.id === phaseTurbineProc)?.data as ProcessNodeData | undefined)?.transition;
check('相变输出温度会同步蒸汽机输入温度', phaseTurbineCfg?.steamTempC === 180 && phaseTurbineTransitionCfg?.phaseC === 180,
  `steam=${phaseTurbineCfg?.steamTempC} phase=${phaseTurbineTransitionCfg?.phaseC}`);

st().resetCanvas();
const lockedWaterProducer = st().addProcessNode('b:SteamTurbine2#thermal', { x: 0, y: 0 });
st().setSteamTurbineConfig(lockedWaterProducer, { steamTempC: 200, openInlets: 5 });
const lockedWater = edgeBy(lockedWaterProducer, 'Water', 'out')?.target;
const lockedPhaseProc = addTransition(lockedWater, 't:Water>Steam');
st().setTransitionConfig(lockedPhaseProc, { fromC: 40, fromCMode: 'manual' });
const lockedPhaseCfg = (st().nodes.find((n) => n.id === lockedPhaseProc)?.data as ProcessNodeData | undefined)?.transition;
check('相变来源温度可覆盖普通上游出温', lockedPhaseCfg?.fromC === 40 && lockedPhaseCfg?.fromCMode !== 'fromHeat',
  `from=${lockedPhaseCfg?.fromC} mode=${lockedPhaseCfg?.fromCMode}`);

st().resetCanvas();
const lockedGeyser = st().addProcessNode('g:hot_water', { x: 0, y: 0 });
const lockedGeyserWater = edgeBy(lockedGeyser, 'Water', 'out')?.target;
const lockedGeyserPhaseProc = addTransition(lockedGeyserWater, 't:Water>Steam');
st().setTransitionConfig(lockedGeyserPhaseProc, { fromC: 40, fromCMode: 'manual' });
let lockedGeyserPhaseCfg = (st().nodes.find((n) => n.id === lockedGeyserPhaseProc)?.data as ProcessNodeData | undefined)?.transition;
check('相变来源温度会被泉输出温度锁定', lockedGeyserPhaseCfg?.fromC === 95 && lockedGeyserPhaseCfg?.fromCMode !== 'fromHeat',
  `from=${lockedGeyserPhaseCfg?.fromC} mode=${lockedGeyserPhaseCfg?.fromCMode}`);
st().setTransitionConfig(lockedGeyserPhaseProc, { fromCMode: 'fromHeat' });
lockedGeyserPhaseCfg = (st().nodes.find((n) => n.id === lockedGeyserPhaseProc)?.data as ProcessNodeData | undefined)?.transition;
check('相变来源接泉时不能切到待求', lockedGeyserPhaseCfg?.fromC === 95 && lockedGeyserPhaseCfg?.fromCMode !== 'fromHeat',
  `from=${lockedGeyserPhaseCfg?.fromC} mode=${lockedGeyserPhaseCfg?.fromCMode}`);

st().resetCanvas();
const solvePhaseWater = st().addMaterialNode('Water', { x: 0, y: 0 });
const solvePhaseProc = addTransition(solvePhaseWater, 't:Water>Steam', { fromC: 95, phaseCMode: 'fromHeat' });
const solvePhaseSteam = edgeBy(solvePhaseProc, 'Steam', 'out')?.target;
let solvePhaseCfg = (st().nodes.find((n) => n.id === solvePhaseProc)?.data as ProcessNodeData | undefined)?.transition;
let solvePhaseSteamTemp = solvePhaseSteam ? (st().nodes.find((n) => n.id === solvePhaseSteam)?.data as MaterialNodeData | undefined)?.temperature : undefined;
check('相变去向温度可切到待求', solvePhaseCfg?.phaseCMode === 'fromHeat' && solvePhaseSteamTemp?.mode === 'solve' && solvePhaseSteamTemp.valueC == null,
  `mode=${solvePhaseCfg?.phaseCMode} steamMode=${solvePhaseSteamTemp?.mode} steam=${solvePhaseSteamTemp?.valueC}`);
check('相变反推在物料流量欠定时不建立伪热方程',
  st().conflict?.messages.some((message) => message.includes('相变流量数据还待求')) === true
  && solvePhaseSteamTemp?.valueC == null,
  JSON.stringify(st().conflict?.messages));
st().setTransitionConfig(solvePhaseProc, { phaseC: 130, phaseCMode: 'manual' });
solvePhaseCfg = (st().nodes.find((n) => n.id === solvePhaseProc)?.data as ProcessNodeData | undefined)?.transition;
solvePhaseSteamTemp = solvePhaseSteam ? (st().nodes.find((n) => n.id === solvePhaseSteam)?.data as MaterialNodeData | undefined)?.temperature : undefined;
check('相变去向温度可从待求切回固定', solvePhaseCfg?.phaseC === 130 && solvePhaseCfg.phaseCMode !== 'fromHeat' && near(solvePhaseSteamTemp?.valueC ?? 0, 130),
  `phase=${solvePhaseCfg?.phaseC} mode=${solvePhaseCfg?.phaseCMode} steam=${solvePhaseSteamTemp?.valueC}`);

st().resetCanvas();
const geyserPending = st().addProcessNode('g:hot_water', { x: 0, y: 0 });
const geyserPendingWater = edgeBy(geyserPending, 'Water', 'out')?.target;
const geyserPendingPhase = addTransition(geyserPendingWater, 't:Water>Steam', { phaseCMode: 'fromHeat' });
const geyserPendingSteam = edgeBy(geyserPendingPhase, 'Steam', 'out')?.target;
if (geyserPendingSteam) st().setExternalPort(geyserPendingSteam, { mode: 'balance', dir: 'out' });
const geyserPendingSteamTemp = geyserPendingSteam ? displayedMaterialTemperatureInfo(st().nodes, st().edges, geyserPendingSteam, 'Steam') : undefined;
const geyserPendingHeatLabel = labelOf(edgeBy(geyserPendingPhase, 'Heat', 'in'));
check('相变去向待求且 Heat 未锚定时不把产物解成来源温度', geyserPendingSteamTemp == null && geyserPendingHeatLabel === '待求',
  `steam=${geyserPendingSteamTemp?.valueC} source=${geyserPendingSteamTemp?.source} heat=${geyserPendingHeatLabel}`);

st().resetCanvas();
const heatPowerGroup = st().addSystemTemplate('steam-turbine-aquatuner-power', { x: 0, y: 0 });
const heatPowerNode = heatPowerGroup ? st().nodes.find((n) => n.id === heatPowerGroup && n.data.kind === 'group') : undefined;
const heatBoundary = st().nodes.find((n) => n.data.kind === 'material'
  && (n.data as MaterialNodeData).materialId === 'Heat'
  && heatPowerNode?.data.kind === 'group'
  && heatPowerNode.data.subgraph.boundaryNodeIds.includes(n.id));
const heatPowerSubgraph = () => {
  const groupNode = heatPowerGroup ? st().nodes.find((n) => n.id === heatPowerGroup && n.data.kind === 'group') : undefined;
  return groupNode?.data.kind === 'group' ? groupNode.data.subgraph : undefined;
};
const heatPowerSubNodes = heatPowerSubgraph()?.nodes ?? [];
const subMatId = (nodes: typeof heatPowerSubNodes, nodeId: string): string | undefined => {
  const n = nodes.find((node) => node.id === nodeId);
  return n?.data.kind === 'material' ? (n.data as MaterialNodeData).materialId : undefined;
};
const systemTurbine = heatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:SteamTurbine2#thermal');
const systemAquatuner = heatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:LiquidConditioner#heatTransfer');
const systemTempChanges = heatPowerSubNodes.filter((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === tempProcessId);
const systemPhaseChange = heatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 't:Water>Steam');
const systemSteamNode = heatPowerSubNodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Steam');
const systemWaterNode = heatPowerSubNodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Water');
const heatPowerBoundaryIds = heatPowerSubgraph()?.boundaryNodeIds ?? [];
const topHeatNodeIds = st().nodes
  .filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Heat')
  .map((n) => n.id);
const systemPhaseHeatEdge = heatPowerSubgraph()?.edges.find((e) => (e.source === systemPhaseChange?.id || e.target === systemPhaseChange?.id)
  && subMatId(heatPowerSubNodes, e.source === systemPhaseChange?.id ? e.target : e.source) === 'Heat');
const systemPhaseHeatNodeId = systemPhaseHeatEdge
  ? systemPhaseHeatEdge.source === systemPhaseChange?.id ? systemPhaseHeatEdge.target : systemPhaseHeatEdge.source
  : undefined;
const systemPhaseHeatNode = heatPowerSubNodes.find((n) => n.id === systemPhaseHeatNodeId);
const systemColdHeatNode = heatPowerSubNodes.find((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Heat' && n.id !== systemPhaseHeatNodeId);
const systemTurbineCfg = (systemTurbine?.data as ProcessNodeData | undefined)?.steamTurbine;
const systemAquatunerCfg = (systemAquatuner?.data as ProcessNodeData | undefined)?.heatTransfer;
const systemPhaseCfg = (systemPhaseChange?.data as ProcessNodeData | undefined)?.transition;
const relPos = (node: typeof heatPowerSubNodes[number] | undefined) => ({
  x: (node?.position.x ?? 0) - (systemTurbine?.position.x ?? 0),
  y: (node?.position.y ?? 0) - (systemTurbine?.position.y ?? 0),
});
if (heatBoundary) st().setExternalPort(heatBoundary.id, { mode: 'pin', value: -1000 / 0.6 });
const solvedHeatPowerSubgraph = heatPowerSubgraph();
const solvedHeatPowerSubNodes = solvedHeatPowerSubgraph?.nodes ?? [];
const solvedSystemTurbine = solvedHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:SteamTurbine2#thermal');
const solvedSystemAquatuner = solvedHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:LiquidConditioner#heatTransfer');
const solvedSystemPhaseChange = solvedHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 't:Water>Steam');
const solvedPhaseHeatEdge = solvedHeatPowerSubgraph?.edges.find((e) => (e.source === solvedSystemPhaseChange?.id || e.target === solvedSystemPhaseChange?.id)
  && subMatId(solvedHeatPowerSubNodes, e.source === solvedSystemPhaseChange?.id ? e.target : e.source) === 'Heat');
const solvedTurbineCount = (solvedSystemTurbine?.data as ProcessNodeData | undefined)?.count ?? 0;
const solvedAquatunerCount = (solvedSystemAquatuner?.data as ProcessNodeData | undefined)?.count ?? 0;
const solvedPhaseCount = (solvedSystemPhaseChange?.data as ProcessNodeData | undefined)?.count ?? 0;
const powerNet = powerSummaryForNodes(st().nodes, st().solveTrace.processes).netW;
check('热电转换系统模板生成折叠卡片', !!heatPowerGroup && st().nodes.some((n) => n.id === heatPowerGroup && n.data.kind === 'group'));
check('热电转换系统模板包含涡轮/液冷机/显式相变且不再包含温度变化', !!systemTurbine && !!systemAquatuner && !!systemPhaseChange && systemTempChanges.length === 0);
check('热电转换系统模板使用 200C 蒸汽和水冷液温调节器',
  systemTurbineCfg?.steamTempC === 200 && systemTurbineCfg?.openInlets === 5
  && systemAquatunerCfg?.coolantId === 'Water' && systemAquatunerCfg?.flowKgS === 10
  && systemPhaseCfg?.fromC === 95 && systemPhaseCfg?.phaseC === 200,
  JSON.stringify({ systemTurbineCfg, systemAquatunerCfg, systemPhaseCfg }));
check('热电转换系统模板子图保留标准画中画布局坐标',
  near(relPos(systemSteamNode).x, 337.948, 0.01) && near(relPos(systemSteamNode).y, -189.968, 0.01)
  && near(relPos(systemWaterNode).x, 307.652, 0.01) && near(relPos(systemWaterNode).y, 8.416, 0.01)
  && near(relPos(systemPhaseChange).x, 582.855, 0.01) && near(relPos(systemPhaseChange).y, 78.6, 0.01)
  && near(relPos(systemAquatuner).x, 257.055, 0.01) && near(relPos(systemAquatuner).y, 216.52, 0.01)
  && near(relPos(systemColdHeatNode).x, 147.473, 0.01) && near(relPos(systemColdHeatNode).y, 137.007, 0.01)
  && near(relPos(systemPhaseHeatNode).x, 509.628, 0.01) && near(relPos(systemPhaseHeatNode).y, 149.067, 0.01),
  JSON.stringify({
    steam: relPos(systemSteamNode),
    water: relPos(systemWaterNode),
    phase: relPos(systemPhaseChange),
    aquatuner: relPos(systemAquatuner),
    coldHeat: relPos(systemColdHeatNode),
    phaseHeat: relPos(systemPhaseHeatNode),
  }));
check('热电转换系统模板边界只有 Heat 输入，Power 不再是物质节点', !!heatBoundary && !st().nodes.some((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Power'));
check('热电转换系统模板子图只暴露一个 Heat 边界', !!heatBoundary && topHeatNodeIds.length === 1 && heatPowerBoundaryIds.length === 1 && heatPowerBoundaryIds[0] === heatBoundary.id, JSON.stringify({ topHeatNodeIds, heatPowerBoundaryIds }));
check('热电转换系统模板相变 Heat 接回主热量边界', !!heatBoundary && !!systemPhaseHeatEdge && (systemPhaseHeatEdge.source === heatBoundary.id || systemPhaseHeatEdge.target === heatBoundary.id), JSON.stringify(systemPhaseHeatEdge));
check('200C 热电转换系统模板 -1000 MDTU/周期热输入会驱动约 4241.79 kg/周期蒸汽',
  near(solvedPhaseCount, 4241.79, 0.05) && labelOf(solvedPhaseHeatEdge) === '1116.77 MDTU/周期',
  `phase=${solvedPhaseCount} heat=${labelOf(solvedPhaseHeatEdge)}`);
check('200C 热电转换系统模板求解出台数约为涡轮 2.12 台、液冷 0.33 台',
  near(solvedTurbineCount, 2.1209, 0.01) && near(solvedAquatunerCount, 0.3326, 0.001),
  `turbine=${solvedTurbineCount} aquatuner=${solvedAquatunerCount}`);
check('200C 热电转换系统模板 -1000 MDTU/周期热量约输出 1403.60W 净电', near(powerNet, 1403.60, 0.05), `power=${powerNet}`);

if (systemTurbine) {
  st().setSteamTurbineConfig(systemTurbine.id, { steamTempC: 1 });
  st().setSteamTurbineConfig(systemTurbine.id, { steamTempC: 15 });
  st().setSteamTurbineConfig(systemTurbine.id, { steamTempC: 150 });
}
const recoveredHeatPowerSubgraph = heatPowerSubgraph();
const recoveredHeatPowerSubNodes = recoveredHeatPowerSubgraph?.nodes ?? [];
const recoveredSystemTurbine = recoveredHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:SteamTurbine2#thermal');
const recoveredSystemAquatuner = recoveredHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:LiquidConditioner#heatTransfer');
const recoveredSystemPhaseChange = recoveredHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 't:Water>Steam');
const recoveredPhaseHeatEdge = recoveredHeatPowerSubgraph?.edges.find((e) => (e.source === recoveredSystemPhaseChange?.id || e.target === recoveredSystemPhaseChange?.id)
  && subMatId(recoveredHeatPowerSubNodes, e.source === recoveredSystemPhaseChange?.id ? e.target : e.source) === 'Heat');
const recoveredPhaseCfg = (recoveredSystemPhaseChange?.data as ProcessNodeData | undefined)?.transition;
check('热电转换系统模板温度输入经过低温中间值后仍接回 Heat 边界',
  !!heatBoundary && !!recoveredPhaseHeatEdge && (recoveredPhaseHeatEdge.source === heatBoundary.id || recoveredPhaseHeatEdge.target === heatBoundary.id),
  JSON.stringify(recoveredPhaseHeatEdge));
check('热电转换系统模板蒸汽机温度最终恢复到 150C 后不会归零',
  near((recoveredSystemTurbine?.data as ProcessNodeData | undefined)?.count ?? 0, 4.0678, 0.01)
  && near((recoveredSystemAquatuner?.data as ProcessNodeData | undefined)?.count ?? 0, 0.3474, 0.001)
  && near((recoveredSystemPhaseChange?.data as ProcessNodeData | undefined)?.count ?? 0, 8135.62, 0.05)
  && recoveredPhaseCfg?.phaseC === 150
  && labelOf(recoveredPhaseHeatEdge) === '1121.96 MDTU/周期',
  `turbine=${(recoveredSystemTurbine?.data as ProcessNodeData | undefined)?.count} aquatuner=${(recoveredSystemAquatuner?.data as ProcessNodeData | undefined)?.count} phase=${(recoveredSystemPhaseChange?.data as ProcessNodeData | undefined)?.count} heat=${labelOf(recoveredPhaseHeatEdge)} phaseC=${recoveredPhaseCfg?.phaseC}`);

const orphanPhaseHeatId = 'mat_regression_orphan_phase_heat';
let injectedBrokenPhaseHeatEdge = false;
if (heatPowerGroup && heatBoundary && recoveredSystemTurbine && recoveredPhaseHeatEdge) {
  injectedBrokenPhaseHeatEdge = true;
  useStore.setState((s) => ({
    nodes: s.nodes.map((n) => {
      if (n.id !== heatPowerGroup || n.data.kind !== 'group') return n;
      const subgraph = n.data.subgraph;
      const subNodes = subgraph.nodes as typeof heatPowerSubNodes;
      const externalHeatInSubgraph = subNodes.find((node) => node.id === heatBoundary.id);
      const orphan: typeof heatPowerSubNodes[number] = {
        id: orphanPhaseHeatId,
        type: 'material',
        position: externalHeatInSubgraph?.position ?? { x: 0, y: 0 },
        data: { kind: 'material', materialId: 'Heat' },
      };
      return {
        ...n,
        data: {
          ...n.data,
          subgraph: {
            ...subgraph,
            nodes: subNodes.some((node) => node.id === orphanPhaseHeatId) ? subNodes : [...subNodes, orphan],
            edges: subgraph.edges.map((e) => e.id === recoveredPhaseHeatEdge.id
              ? {
                ...e,
                source: e.source === heatBoundary.id ? orphanPhaseHeatId : e.source,
                target: e.target === heatBoundary.id ? orphanPhaseHeatId : e.target,
              }
              : e),
          },
        },
      };
    }),
  }));
  st().setSteamTurbineConfig(recoveredSystemTurbine.id, { steamTempC: 150 });
}
const repairedBrokenHeatPowerSubgraph = heatPowerSubgraph();
const repairedBrokenHeatPowerSubNodes = repairedBrokenHeatPowerSubgraph?.nodes ?? [];
const repairedBrokenSystemTurbine = repairedBrokenHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:SteamTurbine2#thermal');
const repairedBrokenSystemAquatuner = repairedBrokenHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 'b:LiquidConditioner#heatTransfer');
const repairedBrokenSystemPhaseChange = repairedBrokenHeatPowerSubNodes.find((n) => n.data.kind === 'process' && (n.data as ProcessNodeData).processId === 't:Water>Steam');
const repairedBrokenPhaseHeatEdge = repairedBrokenHeatPowerSubgraph?.edges.find((e) => (e.source === repairedBrokenSystemPhaseChange?.id || e.target === repairedBrokenSystemPhaseChange?.id)
  && subMatId(repairedBrokenHeatPowerSubNodes, e.source === repairedBrokenSystemPhaseChange?.id ? e.target : e.source) === 'Heat');
const orphanPhaseHeatStillConnected = repairedBrokenHeatPowerSubgraph?.edges.some((e) => e.source === orphanPhaseHeatId || e.target === orphanPhaseHeatId) ?? false;
check('热电转换系统模板可修复旧图中相变 Heat 断到临时节点',
  injectedBrokenPhaseHeatEdge && !!heatBoundary && !!repairedBrokenPhaseHeatEdge
  && (repairedBrokenPhaseHeatEdge.source === heatBoundary.id || repairedBrokenPhaseHeatEdge.target === heatBoundary.id)
  && !orphanPhaseHeatStillConnected,
  JSON.stringify({ edge: repairedBrokenPhaseHeatEdge, orphanPhaseHeatStillConnected }));
check('热电转换系统模板旧断边修复后改蒸汽机温度不会归零',
  near((repairedBrokenSystemTurbine?.data as ProcessNodeData | undefined)?.count ?? 0, 4.0678, 0.01)
  && near((repairedBrokenSystemAquatuner?.data as ProcessNodeData | undefined)?.count ?? 0, 0.3474, 0.001)
  && near((repairedBrokenSystemPhaseChange?.data as ProcessNodeData | undefined)?.count ?? 0, 8135.62, 0.05)
  && labelOf(repairedBrokenPhaseHeatEdge) === '1121.96 MDTU/周期',
  `turbine=${(repairedBrokenSystemTurbine?.data as ProcessNodeData | undefined)?.count} aquatuner=${(repairedBrokenSystemAquatuner?.data as ProcessNodeData | undefined)?.count} phase=${(repairedBrokenSystemPhaseChange?.data as ProcessNodeData | undefined)?.count} heat=${labelOf(repairedBrokenPhaseHeatEdge)}`);

st().resetCanvas();
const heater = st().addProcessNode('b:LiquidHeater#heat', { x: 0, y: 0 });
st().addRecipeToProcess(heater, 'b:LiquidHeater#heat');
check('液体加热器不生成 Power 物质边', !edgeBy(heater, 'Power', 'in'));
check('液体加热器耗电 960W 作为节点元数据', near(processPowerProfile(processById.get('b:LiquidHeater#heat')!, st().nodes.find((n) => n.id === heater)?.data as ProcessNodeData).consumedW, 960));
check('液体加热器普通模式输出 975.36 kDTU/s Heat', near(rateOf(edgeBy(heater, 'Heat', 'out')), 975.36));
st().setLiquidTepidizerConfig(heater, { mode: 'turbo' });
const turboHeaterData = st().nodes.find((n) => n.id === heater)?.data as ProcessNodeData;
check('液体加热器高功率模式输出 4064 kDTU/s Heat', near(rateOf(edgeBy(heater, 'Heat', 'out')), 4064));
check('液体加热器高功率模式耗电 4000W 作为节点元数据', near(processPowerProfile(processById.get('b:LiquidHeater#heat')!, turboHeaterData).consumedW, 4000));
st().setLiquidTepidizerConfig(heater, { mode: 'normal' });
check('液体加热器切回普通模式同步恢复 Heat 边', near(rateOf(edgeBy(heater, 'Heat', 'out')), 975.36));

st().resetCanvas();
const conditioner = st().addProcessNode('b:LiquidConditioner#heatTransfer', { x: 0, y: 0 });
st().setHeatTransferConfig(conditioner, { coolantId: 'Water', flowKgS: 10 });
const heatIn = edgeBy(conditioner, 'Heat', 'in');
const heatOut = edgeBy(conditioner, 'Heat', 'out');
check('液冷机输入 585.06 kDTU/s 冷端 Heat', near(rateOf(heatIn), 585.06));
check('液冷机输出 585.06 kDTU/s 热端 Heat', near(rateOf(heatOut), 585.06));
check('液冷机不生成 Power 物质边', !edgeBy(conditioner, 'Power', 'in'));
check('液冷机耗电 1200W 作为节点元数据', near(processPowerProfile(processById.get('b:LiquidConditioner#heatTransfer')!, st().nodes.find((n) => n.id === conditioner)?.data as ProcessNodeData).consumedW, 1200));
check('液冷机冷端和热端 Heat 使用不同物质节点', !!heatIn && !!heatOut && heatIn.source !== heatOut.target);
check('液冷机 Heat 边带冷端/热端标签', thermalSideOf(heatIn) === '冷端吸热' && thermalSideOf(heatOut) === '热端放热');

st().resetCanvas();
const regulator = st().addProcessNode('b:AirConditioner#heatTransfer', { x: 0, y: 0 });
st().setHeatTransferConfig(regulator, {
  coolantId: 'Hydrogen', flowKgS: 0.5, inputTemperatureC: 20, packetMode: 'continuous',
});
const regulatorHeatIn = edgeBy(regulator, 'Heat', 'in');
const regulatorHeatOut = edgeBy(regulator, 'Heat', 'out');
const regulatorData = st().nodes.find((n) => n.id === regulator)?.data as ProcessNodeData;
check('温度调节器 0.5kg/s 氢气搬运 16.8kDTU/s 且两侧守恒',
  near(rateOf(regulatorHeatIn), 16.8) && near(rateOf(regulatorHeatOut), 16.8));
check('温度调节器不生成气体或 Power 物质边，只用配置表达工作气体',
  !edgeBy(regulator, 'Hydrogen', 'in') && !edgeBy(regulator, 'Hydrogen', 'out') && !edgeBy(regulator, 'Power', 'in'));
check('温度调节器冷端和热端 Heat 使用不同物质节点且保留方向标签',
  !!regulatorHeatIn && !!regulatorHeatOut && regulatorHeatIn.source !== regulatorHeatOut.target
  && thermalSideOf(regulatorHeatIn) === '冷端吸热' && thermalSideOf(regulatorHeatOut) === '热端放热');
check('温度调节器连续小包供气按 240W 计入节点功率元数据',
  near(processPowerProfile(processById.get('b:AirConditioner#heatTransfer')!, regulatorData).consumedW, 240));
st().setHeatTransferConfig(regulator, { packetMode: 'full' });
const regulatorFullPacketData = st().nodes.find((n) => n.id === regulator)?.data as ProcessNodeData;
check('温度调节器切到满包间歇供气后同步把周期平均功率降至 120W',
  near(processPowerProfile(processById.get('b:AirConditioner#heatTransfer')!, regulatorFullPacketData).consumedW, 120));

st().resetCanvas();
const heatLoopTurbine = st().addProcessNode('b:SteamTurbine2#thermal', { x: 0, y: 0 });
st().setSteamTurbineConfig(heatLoopTurbine, { steamTempC: 125, openInlets: 5 });
const heatLoopWater = edgeBy(heatLoopTurbine, 'Water', 'out')?.target;
const heatLoopSteamIn = edgeBy(heatLoopTurbine, 'Steam', 'in')?.source;
const heatLoopPhase = addTransition(heatLoopWater, 't:Water>Steam', { fromC: 95, phaseC: 125 });
const heatLoopSteamOut = edgeBy(heatLoopPhase, 'Steam', 'out')?.target;
if (heatLoopSteamIn && heatLoopSteamOut) st().mergeMaterialNodes(heatLoopSteamIn, heatLoopSteamOut);
const heatLoopConditioner = st().addProcessNode('b:LiquidConditioner#heatTransfer', { x: 0, y: 240 });
st().setHeatTransferConfig(heatLoopConditioner, { coolantId: 'Water', flowKgS: 10 });
const heatLoopTurbineHeat = edgeBy(heatLoopTurbine, 'Heat', 'out')?.target;
const heatLoopColdHeat = edgeBy(heatLoopConditioner, 'Heat', 'in')?.source;
if (heatLoopTurbineHeat && heatLoopColdHeat) st().mergeMaterialNodes(heatLoopTurbineHeat, heatLoopColdHeat);
const heatLoopPhaseHeat = edgeBy(heatLoopPhase, 'Heat', 'in')?.source;
const heatLoopHotHeat = edgeBy(heatLoopConditioner, 'Heat', 'out')?.target;
if (heatLoopPhaseHeat && heatLoopHotHeat) st().mergeMaterialNodes(heatLoopPhaseHeat, heatLoopHotHeat);
if (heatLoopPhaseHeat) st().setExternalPort(heatLoopPhaseHeat, { mode: 'pin', value: -1000 });
check('固定 Heat 输入会驱动相变/蒸汽机/液冷机循环',
  (countOf(heatLoopPhase) ?? 0) > 0 && (countOf(heatLoopTurbine) ?? 0) > 0 && (countOf(heatLoopConditioner) ?? 0) > 0,
  `phase=${countOf(heatLoopPhase)} turbine=${countOf(heatLoopTurbine)} conditioner=${countOf(heatLoopConditioner)}`);
check('Heat 驱动循环下相变 Heat 边显示总热量',
  labelOf(edgeBy(heatLoopPhase, 'Heat', 'in')).includes('MDTU/周期'),
  `label=${labelOf(edgeBy(heatLoopPhase, 'Heat', 'in'))}`);

const heatSinkProc = processById.get('b:MassiveHeatSink#0');
check('反熵热量中和器过程消耗氢气 10g/s', near(portRateOf(heatSinkProc?.inputs, 'Hydrogen'), 10), JSON.stringify(heatSinkProc?.inputs));
check('反熵热量中和器过程吸收 80 kDTU/s Heat', near(portRateOf(heatSinkProc?.inputs, 'Heat'), 80), JSON.stringify(heatSinkProc?.inputs));

st().resetCanvas();
const heatSink = st().addProcessNode('b:MassiveHeatSink#0', { x: 0, y: 0 });
st().addRecipeToProcess(heatSink, 'b:MassiveHeatSink#0');
const heatSinkHeat = edgeBy(heatSink, 'Heat', 'in');
check('反熵热量中和器放到画布后生成 Heat 输入边', near(rateOf(heatSinkHeat), 80), JSON.stringify(heatSinkHeat?.data));
check('反熵热量中和器 Heat 输入边标记吸热', thermalSideOf(heatSinkHeat) === '吸热', String(thermalSideOf(heatSinkHeat)));

st().resetCanvas();
const refinery = st().addProcessNode('cr:MetalRefinery_I_ZincOre_O_Zinc', { x: 0, y: 0 });
st().addRecipeToProcess(refinery, 'cr:MetalRefinery_I_ZincOre_O_Zinc');
st().addRecipeToProcess(refinery, 'cr:MetalRefinery_I_Cuprite_O_Copper');
st().removeRecipeFromProcess(refinery, 'cr:MetalRefinery_I_ZincOre_O_Zinc');
let refineryHeat = edgeBy(refinery, 'Heat', 'out');
check('金属精炼器切到铜配方后 Heat 边刷新为铜热量', near(rateOf(refineryHeat), 803.7645, 0.0001), JSON.stringify(refineryHeat?.data));
if (refineryHeat) {
  useStore.setState({
    edges: st().edges.map((e) =>
      e.id === refineryHeat?.id ? { ...e, data: { ...(e.data as object), rate: 294.492, label: '176.7 MDTU/周期', thermalSide: '放热' } } : e,
    ),
  });
  st().solve();
}
refineryHeat = edgeBy(refinery, 'Heat', 'out');
check('金属精炼器旧画布残留锌 Heat rate 会在求解时修复为铜热量', near(rateOf(refineryHeat), 803.7645, 0.0001), JSON.stringify(refineryHeat?.data));
const refineryCuprite = edgeBy(refinery, 'Cuprite', 'in');
const refineryCopper = edgeBy(refinery, 'Copper', 'out');
if (refineryCuprite) st().setExternalPort(refineryCuprite.source, { mode: 'pin', value: -flowToGs('Cuprite', 100) });
if (refineryCopper) st().setExternalPort(refineryCopper.target, { mode: 'pin', value: flowToGs('Copper', 100) });
refineryHeat = edgeBy(refinery, 'Heat', 'out');
check('铜矿精炼 Heat 边统一显示每台放热系数', labelOf(refineryHeat) === '482.26 MDTU/周期·台'
  && near(st().balance.find((b) => b.nodeId === refineryHeat?.target)?.net ?? 0, 803.7645 / 15, 0.001),
  `label=${labelOf(refineryHeat)} net=${st().balance.find((b) => b.nodeId === refineryHeat?.target)?.net}`);

const wheezewortProc = processById.get('p:ColdBreather');
check('冰息萝卜过程默认按氧气环境吸收 5.025 kDTU/s Heat', near(portRateOf(wheezewortProc?.inputs, 'Heat'), 5.025), JSON.stringify(wheezewortProc?.inputs));
check('冰息萝卜过程默认消耗磷矿 4kg/周期', near(portRateOf(wheezewortProc?.inputs, 'Phosphorite'), 4000 / 600), JSON.stringify(wheezewortProc?.inputs));

st().resetCanvas();
const wheezewort = st().addProcessNode('p:ColdBreather', { x: 0, y: 0 });
st().setPlantConfig(wheezewort, { wild: false, mutation: null });
const wheezewortHeat = edgeBy(wheezewort, 'Heat', 'in');
check('冰息萝卜默认配置写入后生成 Heat 输入边', near(rateOf(wheezewortHeat), 5.025), JSON.stringify(wheezewortHeat?.data));
check('冰息萝卜 Heat 输入边标记吸热', thermalSideOf(wheezewortHeat) === '吸热', String(thermalSideOf(wheezewortHeat)));
st().setPlantConfig(wheezewort, { wild: false, mutation: null, wheezewortGasId: 'Hydrogen' });
check('冰息萝卜切换为氢气环境后 Heat 输入更新为 12 kDTU/s', near(rateOf(edgeBy(wheezewort, 'Heat', 'in')), 12), JSON.stringify(edgeBy(wheezewort, 'Heat', 'in')?.data));
st().setPlantConfig(wheezewort, { wild: false, mutation: null, wheezewortGasId: 'Vacuum' });
check('冰息萝卜切换为真空后移除 Heat 输入边', !edgeBy(wheezewort, 'Heat', 'in'), JSON.stringify(st().edges));
st().setPlantConfig(wheezewort, { wild: false, mutation: null, wheezewortGasId: 'Oxygen' });
check('冰息萝卜从真空切回氧气后恢复对应 Heat 输入边', near(rateOf(edgeBy(wheezewort, 'Heat', 'in')), 5.025), JSON.stringify(edgeBy(wheezewort, 'Heat', 'in')?.data));

st().resetCanvas();
const blankTempWater = st().addMaterialNode('Water', { x: 0, y: 0 });
const blankTempProc = st().addBareDriver(blankTempWater, tempProcessId, 'dest');
if (blankTempProc) st().setTemperatureChangeConfig(blankTempProc, { materialId: 'Water' });
const blankTempCfg = blankTempProc ? (st().nodes.find((n) => n.id === blankTempProc)?.data as ProcessNodeData | undefined)?.temperatureChange : undefined;
check('温度变化节点添加时不自动填入输入/输出温度', blankTempCfg?.fromC == null && blankTempCfg?.toC == null, `${blankTempCfg?.fromC}→${blankTempCfg?.toC}`);
check('温度变化未设置两端温度时保留 Heat 待求边', !!blankTempProc && thermalPendingOf(edgeBy(blankTempProc, 'Heat', 'out')));

st().resetCanvas();
const tempWaterInNode = st().addMaterialNode('Water', { x: 0, y: 0 });
const tempProc = addTempChange(tempWaterInNode, { materialId: 'Water', fromC: 95, toC: 25 });
const tempWaterIn = edgeBy(tempProc, 'Water', 'in');
const tempWaterOut = edgeBy(tempProc, 'Water', 'out');
const tempHeatOut = edgeBy(tempProc, 'Heat', 'out');
const tempCfg = (st().nodes.find((n) => n.id === tempProc)?.data as ProcessNodeData | undefined)?.temperatureChange;
if (tempWaterOut) {
  st().setExternalPort(tempWaterInNode, { mode: 'pin', value: -1000 });
  st().setExternalPort(tempWaterOut.target, { mode: 'pin', value: 1000 });
}
const tempChangeProcesses = st().nodes.filter((n) => n.data.kind === 'process' && (n.data as { processId?: string }).processId === tempProcessId);
const tempHeatNodes = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Heat');
check('温度变化使用完整过程节点', tempChangeProcesses.length === 1 && !!tempWaterIn && !!tempWaterOut);
check('温度变化输入/输出温度写在驱动节点配置上', tempCfg?.fromC === 95 && tempCfg?.toC === 25);
check('温度变化冷却输出 Heat 节点', tempHeatNodes.length === 1 && !!tempHeatOut);
check('温度变化 Heat 端口是每 1g/s 的线性系数', near(rateOf(tempHeatOut), 0.29253, 0.00001));
check('温度变化按实际 1kg/s 流量输出 292.53 kDTU/s Heat', near(st().balance.find((b) => b.nodeId === tempHeatOut?.target)?.net ?? 0, 292.53));
const currentTempHeatOut = edgeBy(tempProc, 'Heat', 'out');
check('温度变化 Heat 边流量已知时显示总热量', labelOf(currentTempHeatOut) === '175.52 MDTU/周期', `label=${labelOf(currentTempHeatOut)}`);
check('温度变化同名 Water 输入/输出使用不同物质节点', !!tempWaterOut && tempWaterOut.source !== tempWaterOut.target);
check('温度变化不会把 Water 自动变成 Steam', !!tempWaterOut && matId(tempWaterOut.target) === 'Water');

st().resetCanvas();
const inverseModeWaterIn = st().addMaterialNode('Water', { x: 0, y: 0 });
const inverseModeProc = addTempChange(inverseModeWaterIn, { materialId: 'Water', fromC: 20, toC: 80 });
const inverseModeWaterOut = edgeBy(inverseModeProc, 'Water', 'out')?.target;
const inverseModeBefore = (st().nodes.find((n) => n.id === inverseModeProc)?.data as ProcessNodeData | undefined)?.temperatureChange ?? {};
st().setTemperatureChangeConfig(inverseModeProc, temperatureChangeTemperatureModePatch(inverseModeBefore, 'inverse'));
const inverseModeAfter = (st().nodes.find((n) => n.id === inverseModeProc)?.data as ProcessNodeData | undefined)?.temperatureChange;
const inverseOutputTemperature = st().nodes.find((n) => n.id === inverseModeWaterOut)?.data.kind === 'material'
  ? (st().nodes.find((n) => n.id === inverseModeWaterOut)?.data as MaterialNodeData).temperature
  : undefined;
check('点击反推会清除旧输出温度并保留唯一已知输入',
  inverseModeAfter?.fromC === 20
  && inverseModeAfter?.fromCMode === 'manual'
  && inverseModeAfter?.toC == null
  && inverseModeAfter?.toCMode === 'fromHeat', JSON.stringify(inverseModeAfter));
check('点击反推会把输出物质温度从固定状态切成待求',
  inverseOutputTemperature?.mode === 'solve', JSON.stringify(inverseOutputTemperature));
check('反推流量欠定时优先报错流量数据还待求',
  st().conflict?.messages.some((message) => message.includes('流量数据还待求') && message.includes('无法反推温度')) === true
  && inverseOutputTemperature?.valueC == null,
  JSON.stringify(st().conflict?.messages));

st().resetCanvas();
const pendingFlowSaltWaterIn = st().addMaterialNode('SaltWater', { x: 0, y: 0 });
const pendingFlowTempProc = addTempChange(pendingFlowSaltWaterIn, {
  materialId: 'SaltWater',
  fromCMode: 'fromHeat',
  toC: 100,
  heatSide: 'output',
});
const pendingFlowHeatNode = edgeBy(pendingFlowTempProc, 'Heat', 'out')?.target;
if (pendingFlowHeatNode) st().setExternalPort(pendingFlowHeatNode, { mode: 'pin', value: 176.7 / 0.6 });
const pendingFlowInputTemperature = st().nodes.find((node) => node.id === pendingFlowSaltWaterIn)?.data.kind === 'material'
  ? (st().nodes.find((node) => node.id === pendingFlowSaltWaterIn)?.data as MaterialNodeData).temperature
  : undefined;
check('已知 Heat 但物料流量待求时不代入单位流量伪造温度',
  pendingFlowInputTemperature?.valueC == null
  && st().conflict?.messages.some((message) => message.includes('流量数据还待求')) === true
  && st().diagnostics.some((diagnostic) => diagnostic.code === 'thermal.flow-pending')
  && st().conflict?.messages.every((message) => !message.includes('物质温度超出稳定范围')) === true,
  JSON.stringify({ temperature: pendingFlowInputTemperature, conflict: st().conflict?.messages }));

st().resetCanvas();
const autoHeatWaterIn = st().addMaterialNode('Water', { x: 0, y: 0 });
st().setMaterialTemperature(autoHeatWaterIn, { mode: 'fixed', valueC: 20 });
const autoHeatTempProc = addTempChange(autoHeatWaterIn, {
  materialId: 'Water',
  fromC: 20,
  toCMode: 'fromHeat',
  // 模拟旧图留下的错误方向；新算法应忽略它并按热量符号自动翻转。
  heatSide: 'output',
});
const autoHeatWaterOut = edgeBy(autoHeatTempProc, 'Water', 'out')?.target;
const autoHeatEdgeBefore = edgeBy(autoHeatTempProc, 'Heat', 'out');
const autoHeatNode = autoHeatEdgeBefore?.target;
if (autoHeatWaterOut && autoHeatNode) {
  st().setExternalPort(autoHeatWaterIn, { mode: 'pin', value: -1000 });
  st().setExternalPort(autoHeatWaterOut, { mode: 'pin', value: 1000 });
  st().setExternalPort(autoHeatNode, { mode: 'pin', value: -100 });
}
const autoHeatCfg = (st().nodes.find((n) => n.id === autoHeatTempProc)?.data as ProcessNodeData | undefined)?.temperatureChange;
const autoHeatInputEdge = edgeBy(autoHeatTempProc, 'Heat', 'in');
check('反推根据负 Heat 数值自动判断为吸热并翻转连线',
  autoHeatCfg?.heatSide === 'input'
  && !!autoHeatInputEdge
  && near(nodeTempOf(autoHeatWaterOut) ?? 0, 43.93, 0.01),
  `side=${autoHeatCfg?.heatSide} temp=${nodeTempOf(autoHeatWaterOut)} conflict=${JSON.stringify(st().conflict?.messages)}`);

st().resetCanvas();
const boilingWaterIn = st().addMaterialNode('Water', { x: 0, y: 0 });
const boilingTempProc = addTempChange(boilingWaterIn, { materialId: 'Water', fromC: 20, toC: 200 });
const boilingSteamOut = edgeBy(boilingTempProc, 'Steam', 'out');
const boilingWaterOut = edgeBy(boilingTempProc, 'Water', 'out');
const boilingHeatIn = edgeBy(boilingTempProc, 'Heat', 'in');
check('手动温度越过沸点时温度变化节点自动把 Water 输出改成 Steam', !!boilingSteamOut && !boilingWaterOut && matId(boilingSteamOut.target) === 'Steam');
check('自动相变产物保留用户填写的最终温度', boilingSteamOut ? near(nodeTempOf(boilingSteamOut.target) ?? 0, 200) : false, `temp=${boilingSteamOut ? nodeTempOf(boilingSteamOut.target) : undefined}`);
check('跨相变 Heat 系数包含相变前后分段显热', near(rateOf(boilingHeatIn), 0.75222, 0.00001), `heat=${rateOf(boilingHeatIn)}`);

st().resetCanvas();
const freezingSteamIn = st().addMaterialNode('Steam', { x: 0, y: 0 });
const freezingTempProc = addTempChange(freezingSteamIn, { materialId: 'Steam', fromC: 200, toC: -20 });
const freezingIceOut = edgeBy(freezingTempProc, 'Ice', 'out');
check('一个温度变化节点可让气体连续跨两次相变成为固体', !!freezingIceOut
  && !edgeBy(freezingTempProc, 'Steam', 'out')
  && !edgeBy(freezingTempProc, 'Water', 'out'), JSON.stringify(st().edges.filter((edge) => edge.source === freezingTempProc).map((edge) => matId(edge.target))));

st().resetCanvas();
const boilingSaltWaterIn = st().addMaterialNode('SaltWater', { x: 0, y: 0 });
const boilingSaltTempProc = addTempChange(boilingSaltWaterIn, { materialId: 'SaltWater', fromC: 20, toC: 200 });
check('自动相变端口保留盐水沸腾副产物比例', near(rateOf(edgeBy(boilingSaltTempProc, 'Steam', 'out')), 0.93)
  && near(rateOf(edgeBy(boilingSaltTempProc, 'Salt', 'out')), 0.07), JSON.stringify(st().edges.filter((edge) => edge.source === boilingSaltTempProc).map((edge) => edge.data)));

st().resetCanvas();
const fixedGeyser = st().addProcessNode('g:hot_water', { x: 0, y: 0 });
const fixedWater = edgeBy(fixedGeyser, 'Water', 'out')?.target;
const lockedProc = fixedWater ? addTempChange(fixedWater, { materialId: 'Water', fromC: 30, toC: 25 }) : undefined;
const lockedCfg = (st().nodes.find((n) => n.id === lockedProc)?.data as ProcessNodeData | undefined)?.temperatureChange;
check('温度变化输入温度被上游固定温度锁定', lockedCfg?.fromC === 95 && lockedCfg?.toC === 25, `${lockedCfg?.fromC}→${lockedCfg?.toC}`);
const fixedGeyserLock = fixedWater && lockedProc
  ? fixedMaterialTemperatureInfoFromProducers(st().nodes, st().edges, fixedWater, lockedProc)
  : undefined;
check('真实固定产温的95℃清水泉仍会锁定下游来源温度', fixedGeyserLock?.valueC === 95, `lock=${fixedGeyserLock?.valueC}`);

st().resetCanvas();
const tempA = st().addMaterialNode('Water', { x: 0, y: 0 });
const procA = addTempChange(tempA, { materialId: 'Water', fromC: 20, toC: 80 });
const edgeA = edgeBy(procA, 'Water', 'out');
const tempB = edgeA?.target;
const procB = tempB ? addTempChange(tempB, { materialId: 'Water', fromC: 80, toC: 40 }) : undefined;
const edgeB = procB ? edgeBy(procB, 'Water', 'out') : undefined;
const tempC = edgeB?.target;
const cfgA = (st().nodes.find((n) => n.id === procA)?.data as ProcessNodeData | undefined)?.temperatureChange;
const cfgB = (st().nodes.find((n) => n.id === procB)?.data as ProcessNodeData | undefined)?.temperatureChange;
const waterNodes = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Water');
check('连续温度变化会新建独立同名温度状态节点，不复用上游节点', !!tempB && !!tempC && tempC !== tempA && tempC !== tempB && waterNodes.length === 3, `nodes=${waterNodes.map((n) => n.id).join(',')}`);
check('连续温度变化不会把上游驱动配置复制/覆盖掉', cfgA?.fromC === 20 && cfgA?.toC === 80 && cfgB?.fromC === 80 && cfgB?.toC === 40, `${cfgA?.fromC}→${cfgA?.toC} / ${cfgB?.fromC}→${cfgB?.toC}`);
if (procB) st().setTemperatureChangeConfig(procB, { fromC: 90 });
const cfgAAfterSharedEdit = (st().nodes.find((n) => n.id === procA)?.data as ProcessNodeData | undefined)?.temperatureChange;
const cfgBAfterSharedEdit = (st().nodes.find((n) => n.id === procB)?.data as ProcessNodeData | undefined)?.temperatureChange;
check('共享物质状态的两个温度变化驱动会同步端点温度', cfgAAfterSharedEdit?.toC === 90 && cfgBAfterSharedEdit?.fromC === 90,
  `${cfgAAfterSharedEdit?.fromC}→${cfgAAfterSharedEdit?.toC} / ${cfgBAfterSharedEdit?.fromC}→${cfgBAfterSharedEdit?.toC}`);
if (tempB) st().mergeMaterialNodes(tempA, tempB);
const waterAfterBlockedMerge = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Water');
check('不同温度状态的同名物质不能被手动合并', waterAfterBlockedMerge.length === 3 && st().edges.some((e) => e.id === edgeA?.id), `nodes=${waterAfterBlockedMerge.length}`);

st().resetCanvas();
const sameTempA = st().addMaterialNode('Water', { x: 0, y: 0 });
const sameTempProcA = addTempChange(sameTempA, { materialId: 'Water', fromC: 20, toC: 80 });
const sameTempOutA = edgeBy(sameTempProcA, 'Water', 'out')?.target;
const sameTempB = st().addMaterialNode('Water', { x: 0, y: 100 });
const sameTempProcB = addTempChange(sameTempB, { materialId: 'Water', fromC: 40, toC: 80 });
const sameTempOutB = edgeBy(sameTempProcB, 'Water', 'out')?.target;
const sameTempWaterBeforeMerge = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Water').length;
if (sameTempOutA && sameTempOutB) st().mergeMaterialNodes(sameTempOutA, sameTempOutB);
const sameTempWaterAfterMerge = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Water').length;
check('同温度状态的同名物质可以手动合并', !!sameTempOutA && !!sameTempOutB && sameTempWaterAfterMerge === sameTempWaterBeforeMerge - 1, `nodes=${sameTempWaterBeforeMerge}→${sameTempWaterAfterMerge}`);

st().resetCanvas();
const heatBalanceCoolIn = st().addMaterialNode('Water', { x: 0, y: 0 });
const heatBalanceCoolProc = addTempChange(heatBalanceCoolIn, { materialId: 'Water', fromC: 95, toC: 25 });
const heatBalanceCoolOut = edgeBy(heatBalanceCoolProc, 'Water', 'out')?.target;
const heatBalanceSource = edgeBy(heatBalanceCoolProc, 'Heat', 'out')?.target;
const heatBalanceWarmIn = st().addMaterialNode('Water', { x: 0, y: 140 });
const heatBalanceWarmProc = addTempChange(heatBalanceWarmIn, { materialId: 'Water', fromC: 25, heatSide: 'input' });
const heatBalanceWarmOut = edgeBy(heatBalanceWarmProc, 'Water', 'out')?.target;
const heatBalanceSink = edgeBy(heatBalanceWarmProc, 'Heat', 'in')?.source;
if (heatBalanceWarmOut) st().setMaterialTemperature(heatBalanceWarmOut, { mode: 'solve', heatSide: 'input' });
if (heatBalanceSource && heatBalanceSink) st().mergeMaterialNodes(heatBalanceSource, heatBalanceSink);
if (heatBalanceCoolOut && heatBalanceWarmOut) {
  st().setExternalPort(heatBalanceCoolIn, { mode: 'pin', value: -1000 });
  st().setExternalPort(heatBalanceCoolOut, { mode: 'pin', value: 1000 });
  st().setExternalPort(heatBalanceWarmIn, { mode: 'pin', value: -1000 });
  st().setExternalPort(heatBalanceWarmOut, { mode: 'pin', value: 1000 });
}
const heatBalanceWarmCfg = (st().nodes.find((n) => n.id === heatBalanceWarmProc)?.data as ProcessNodeData | undefined)?.temperatureChange;
const heatBalanceWarmHeatEdge = edgeBy(heatBalanceWarmProc, 'Heat', 'in');
check('Heat 平衡会反推待求输出温度', near(nodeTempOf(heatBalanceWarmOut) ?? 0, 95, 0.01), `temp=${nodeTempOf(heatBalanceWarmOut)}`);
check('Heat 平衡不会把待求温度写死到温度变化配置', heatBalanceWarmCfg?.toC == null, `toC=${heatBalanceWarmCfg?.toC}`);
check('Heat 待求边算得出时显示热量数值', !!heatBalanceWarmHeatEdge && ((heatBalanceWarmHeatEdge.data as { label?: string }).label ?? '').includes('MDTU'), `${(heatBalanceWarmHeatEdge?.data as { label?: string } | undefined)?.label}`);

st().resetCanvas();
const invalidHeatWaterIn = st().addMaterialNode('Water', { x: 0, y: 0 });
st().setMaterialTemperature(invalidHeatWaterIn, { mode: 'fixed', valueC: 20 });
const invalidHeatTempProc = addTempChange(invalidHeatWaterIn, {
  materialId: 'Water',
  fromC: 20,
  toCMode: 'fromHeat',
  heatSide: 'input',
});
const invalidHeatWaterOut = edgeBy(invalidHeatTempProc, 'Water', 'out')?.target;
const invalidHeatInput = edgeBy(invalidHeatTempProc, 'Heat', 'in')?.source;
if (invalidHeatWaterOut && invalidHeatInput) {
  st().setMaterialTemperature(invalidHeatWaterOut, { mode: 'solve', heatSide: 'input' });
  st().setExternalPort(invalidHeatWaterIn, { mode: 'pin', value: -1000 });
  st().setProcessCount(invalidHeatTempProc, 1000); // Declared throughput, independent of supply ceiling.
  st().setExternalPort(invalidHeatInput, { mode: 'pin', value: -600 });
}
const inverseSteamOut = edgeBy(invalidHeatTempProc, 'Steam', 'out');
check('温度变化 Heat 反推越过相变点时自动切换 Steam 端口', !!inverseSteamOut
  && !edgeBy(invalidHeatTempProc, 'Water', 'out')
  && near(nodeTempOf(inverseSteamOut.target) ?? 0, 163.58, 0.02),
  `temp=${inverseSteamOut ? nodeTempOf(inverseSteamOut.target) : undefined} conflict=${JSON.stringify(st().conflict?.messages)}`);

st().resetCanvas();
const inverseSaltWaterIn = st().addMaterialNode('SaltWater', { x: 0, y: 0 });
st().setMaterialTemperature(inverseSaltWaterIn, { mode: 'fixed', valueC: 95 });
const inverseSaltWaterProc = addTempChange(inverseSaltWaterIn, {
  materialId: 'SaltWater',
  fromC: 95,
  toCMode: 'fromHeat',
  heatSide: 'input',
});
const inverseSaltHeat = edgeBy(inverseSaltWaterProc, 'Heat', 'in')?.source;
if (inverseSaltHeat) {
  // 1800 kg/cycle = 3000 g/s, matching the refinery example in the UI.
  st().setExternalPort(inverseSaltWaterIn, { mode: 'pin', value: -3000 });
  st().setProcessCount(inverseSaltWaterProc, 3000);
  st().setExternalPort(inverseSaltHeat, { mode: 'pin', value: -176.7 / 0.6 });
}
const inverseSaltSteam = edgeBy(inverseSaltWaterProc, 'Steam', 'out');
const inverseSalt = edgeBy(inverseSaltWaterProc, 'Salt', 'out');
check('盐水反推自动重建蒸汽和盐两个真实产物端口',
  near(rateOf(inverseSaltSteam), 0.93)
  && near(rateOf(inverseSalt), 0.07)
  && !edgeBy(inverseSaltWaterProc, 'SaltWater', 'out'),
  JSON.stringify({
    config: (st().nodes.find((node) => node.id === inverseSaltWaterProc)?.data as ProcessNodeData | undefined)?.temperatureChange,
    edges: st().edges
      .filter((edge) => edge.source === inverseSaltWaterProc || edge.target === inverseSaltWaterProc)
      .map((edge) => ({ source: matId(edge.source) ?? edge.source, target: matId(edge.target) ?? edge.target, data: edge.data })),
    conflict: st().conflict,
  }));
check('盐水反推的相变产物共享精确分段焓温度',
  !!inverseSaltSteam && !!inverseSalt
  && near(nodeTempOf(inverseSaltSteam.target) ?? 0, 119.62, 0.02)
  && near(nodeTempOf(inverseSalt.target) ?? 0, 119.62, 0.02),
  `steam=${inverseSaltSteam ? nodeTempOf(inverseSaltSteam.target) : undefined} salt=${inverseSalt ? nodeTempOf(inverseSalt.target) : undefined}`);

st().resetCanvas();
const geyser = st().addProcessNode('g:hot_water', { x: 0, y: 0 });
check('清水泉默认输出 Water 边带 95C 温度', tempOf(edgeBy(geyser, 'Water', 'out')) === 95);
st().setGeyserTuners(geyser, 1);
check('调谐后清水泉输出 Steam 边带 115C 温度', tempOf(edgeBy(geyser, 'Steam', 'out')) === 115);

st().resetCanvas();
const ordinaryTempProcessId = 'b:Desalinator#0';
const ordinaryTempSourceA = st().addProcessNode(ordinaryTempProcessId, { x: 0, y: 0 });
const ordinaryTempSourceB = st().addProcessNode(ordinaryTempProcessId, { x: 0, y: 120 });
st().addRecipeToProcess(ordinaryTempSourceA, ordinaryTempProcessId);
st().addRecipeToProcess(ordinaryTempSourceB, ordinaryTempProcessId);
const ordinaryTempEdgeA = edgeBy(ordinaryTempSourceA, 'Water', 'out');
const ordinaryTempEdgeB = edgeBy(ordinaryTempSourceB, 'Water', 'out');
if (ordinaryTempEdgeA && ordinaryTempEdgeB) {
  useStore.setState((s) => ({
    edges: s.edges.map((e) => e.id === ordinaryTempEdgeA.id
      ? { ...e, data: { ...(e.data as object), temperatureC: 95, fixedProducerTemperature: undefined } }
      : e.id === ordinaryTempEdgeB.id
        ? { ...e, data: { ...(e.data as object), temperatureC: 35, fixedProducerTemperature: undefined } }
        : e),
  }));
  st().splitEdge(ordinaryTempEdgeB.id);
}
const ordinaryTempWaterA = edgeBy(ordinaryTempSourceA, 'Water', 'out')?.target;
const ordinaryTempWaterB = edgeBy(ordinaryTempSourceB, 'Water', 'out')?.target;
const ordinaryStateTemp = ordinaryTempWaterA ? materialStateTemperatureInfo(st().nodes, st().edges, ordinaryTempWaterA, 'Water') : undefined;
const ordinaryWaterBeforeMerge = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Water').length;
if (ordinaryTempWaterA && ordinaryTempWaterB) st().mergeMaterialNodes(ordinaryTempWaterA, ordinaryTempWaterB);
const ordinaryWaterAfterMerge = st().nodes.filter((n) => n.data.kind === 'material' && (n.data as MaterialNodeData).materialId === 'Water').length;
check('普通来源温度不作为物质温度状态展示', ordinaryStateTemp == null, `state=${ordinaryStateTemp?.valueC}`);
check('普通来源温度不同不阻止同名物质合并', !!ordinaryTempWaterA && !!ordinaryTempWaterB && ordinaryWaterAfterMerge === ordinaryWaterBeforeMerge - 1,
  `nodes=${ordinaryWaterBeforeMerge}→${ordinaryWaterAfterMerge}`);

st().resetCanvas();
const phaseWater = st().addMaterialNode('Water', { x: 0, y: 0 });
const phaseProc = st().addBareDriver(phaseWater, 't:Water>Steam', 'dest');
if (phaseProc) st().addRecipeToProcess(phaseProc, 't:Water>Steam');
const phaseCfg0 = phaseProc ? (st().nodes.find((n) => n.id === phaseProc)?.data as ProcessNodeData | undefined)?.transition : undefined;
const phaseSteamOut0 = phaseProc ? edgeBy(phaseProc, 'Steam', 'out') : undefined;
check('显式相变节点添加时不自动填入相变温度', phaseCfg0?.phaseC == null, `phase=${phaseCfg0?.phaseC}`);
check('显式相变节点生成 Water 输入和 Steam 输出', !!phaseProc && !!edgeBy(phaseProc, 'Water', 'in') && !!edgeBy(phaseProc, 'Steam', 'out'));
check('新建显式相变默认忽略热量', phaseCfg0?.heatMode === 'ignore' && !edgeBy(phaseProc ?? '', 'Heat', 'in'));
check('旧画布未写 heatMode 的相变仍按核算热量读取', normalizeTransitionNodeConfig('t:Water>Steam', {}).heatMode === 'normal');
check('默认忽略热量的相变不会给产物写入游戏触发温度', displayedTempOf(phaseSteamOut0?.target, 'Steam') == null, `temp=${displayedTempOf(phaseSteamOut0?.target, 'Steam')}`);
if (phaseProc) st().setTransitionConfig(phaseProc, { heatMode: 'normal', fromC: 95, phaseC: 99.35 });
const phaseCfg1 = phaseProc ? (st().nodes.find((n) => n.id === phaseProc)?.data as ProcessNodeData | undefined)?.transition : undefined;
const phaseHeatIn = phaseProc ? edgeBy(phaseProc, 'Heat', 'in') : undefined;
const phaseSteamOut1 = phaseProc ? edgeBy(phaseProc, 'Steam', 'out') : undefined;
const waterSteamPhaseC = 99.35;
const expectedWaterSteamHeat = (waterSteamPhaseC - 95) * 4.179 / 1000;
check('相变输入温度低于自定义相变点时生成 Heat 输入', !!phaseHeatIn && near(rateOf(phaseHeatIn), expectedWaterSteamHeat, 0.001), `heat=${rateOf(phaseHeatIn)}`);
check('相变配置会保存用户自定义 phaseC', near(phaseCfg1?.phaseC ?? 0, waterSteamPhaseC, 0.001), `phase=${phaseCfg1?.phaseC}`);
check('相变输出物质带自定义相变点温度', !!phaseProc && near(displayedTempOf(phaseSteamOut1?.target, 'Steam') ?? 0, waterSteamPhaseC, 0.001));
check('相变 Heat 输入边标记吸热', thermalSideOf(phaseHeatIn) === '吸热');
check('相变 Heat 边显示单位热量而不是跨单位比例', labelOf(phaseHeatIn).includes('MDTU/kg'), `label=${labelOf(phaseHeatIn)}`);
check('相变物质输入边显示归一化 100%', !!phaseProc && labelOf(edgeBy(phaseProc, 'Water', 'in')) === '100%', `label=${phaseProc ? labelOf(edgeBy(phaseProc, 'Water', 'in')) : ''}`);
if (phaseProc) st().setTransitionConfig(phaseProc, { phaseC: undefined, phaseCMode: 'fromHeat' });
const phaseInverseCfg = phaseProc ? (st().nodes.find((n) => n.id === phaseProc)?.data as ProcessNodeData | undefined)?.transition : undefined;
check('相变反推模式只保留一个待求输出', phaseInverseCfg?.fromCMode === 'manual'
  && phaseInverseCfg.phaseCMode === 'fromHeat'
  && phaseInverseCfg.phaseC == null
  && thermalPendingOf(phaseProc ? edgeBy(phaseProc, 'Heat', 'in') : undefined), JSON.stringify(phaseInverseCfg));
if (phaseProc) st().setTransitionConfig(phaseProc, { heatMode: 'ignore' });
const phaseIgnoredCfg = phaseProc ? (st().nodes.find((n) => n.id === phaseProc)?.data as ProcessNodeData | undefined)?.transition : undefined;
check('相变忽略热量优先关闭反推并移除 Heat 边', phaseIgnoredCfg?.heatMode === 'ignore'
  && phaseIgnoredCfg.fromCMode === 'manual'
  && phaseIgnoredCfg.phaseCMode === 'manual'
  && !st().edges.some((edge) => (edge.source === phaseProc || edge.target === phaseProc)
    && matId(edge.source === phaseProc ? edge.target : edge.source) === 'Heat'), JSON.stringify(phaseIgnoredCfg));

const unstablePhaseProductIds = [
  't:Basalt>Magma',
  't:Coquina>Magma',
  'tf:FishMilk>Steam',
  't:FoolsGold>MoltenIron',
  't:Fossil>Magma',
  't:Granite>Magma',
  't:Lime>Magma',
  't:Radium>Magma',
  't:SandStone>Magma',
  't:SedimentaryRock>Magma',
  't:Shale>Magma',
  't:SiltStone>Magma',
  't:Wolframite>MoltenTungsten',
] as const;
for (const processId of unstablePhaseProductIds) {
  st().resetCanvas();
  const proc = processById.get(processId);
  const procId = st().addProcessNode(processId, { x: 0, y: 0 });
  const cfg = (st().nodes.find((n) => n.id === procId)?.data as ProcessNodeData | undefined)?.transition;
  const triggerC = defaultTransitionTemperatureC(processId);
  const heatPorts = st().edges
    .filter((edge) => edge.source === procId || edge.target === procId)
    .filter((edge) => matId(edge.source === procId ? edge.target : edge.source) === 'Heat');
  const materialPorts = st().edges
    .filter((edge) => edge.source === procId || edge.target === procId)
    .filter((edge) => matId(edge.source === procId ? edge.target : edge.source) !== 'Heat');
  const inputRatio = materialPorts
    .filter((edge) => edge.target === procId)
    .reduce((sum, edge) => sum + rateOf(edge), 0);
  const outputRatio = materialPorts
    .filter((edge) => edge.source === procId)
    .reduce((sum, edge) => sum + rateOf(edge), 0);
  const outputTemperatures = materialPorts
    .filter((edge) => edge.source === procId)
    .map((edge) => displayedTempOf(edge.target, matId(edge.target) ?? ''));
  check(
    `${processId} 原始相变不生成稳定化 Heat 需求`,
    !!procId && cfg?.heatMode === 'ignore' && heatPorts.length === 0,
    `heat=${heatPorts.map((edge) => `${rateOf(edge)}${thermalPendingOf(edge) ? ':pending' : ''}`).join('/')}`,
  );
  check(
    `${processId} 忽略热量时不写触发温度但保留质量比例`,
    !!proc
      && cfg?.fromC == null
      && cfg?.phaseC == null
      && outputTemperatures.every((temperatureC) => temperatureC == null)
      && near(inputRatio, 1, 0.001)
      && near(outputRatio, 1, 0.001),
    `trigger=${triggerC} from=${cfg?.fromC} phase=${cfg?.phaseC} temps=${outputTemperatures.join('/')} ratios=${inputRatio}/${outputRatio}`,
  );
}

st().resetCanvas();
const basaltTriggerC = defaultTransitionTemperatureC('t:Basalt>Magma');
const basaltInput = st().addMaterialNode('Basalt', { x: 0, y: 0 });
const basaltPhase = addTransition(basaltInput, 't:Basalt>Magma', { fromC: basaltTriggerC - 10 });
const basaltHeat = edgeBy(basaltPhase, 'Heat', 'in');
check(
  '不稳定产物相变仍保留来源升温到触发点的正确 Heat 语义',
  !!basaltHeat && !thermalPendingOf(basaltHeat) && near(rateOf(basaltHeat), 0.0025, 0.000001),
  `heat=${rateOf(basaltHeat)} pending=${thermalPendingOf(basaltHeat)}`,
);

st().resetCanvas();
const sourGasPhaseIn = st().addMaterialNode('SourGas', { x: 0, y: 0 });
const sourGasPhaseProc = st().addBareDriver(sourGasPhaseIn, 't:SourGas>LiquidMethane', 'dest');
if (sourGasPhaseProc) {
  st().addRecipeToProcess(sourGasPhaseProc, 't:SourGas>LiquidMethane');
  st().setTransitionConfig(sourGasPhaseProc, { heatMode: 'normal', fromC: 541.85, phaseC: -164.5 });
}
const sourGasLiquidMethaneOut = sourGasPhaseProc ? edgeBy(sourGasPhaseProc, 'LiquidMethane', 'out') : undefined;
const sourGasSulfurOut = sourGasPhaseProc ? edgeBy(sourGasPhaseProc, 'Sulfur', 'out') : undefined;
const sourGasHeatOut = sourGasPhaseProc ? edgeBy(sourGasPhaseProc, 'Heat', 'out') : undefined;
check('多产物相变物质边统一显示百分比', labelOf(sourGasLiquidMethaneOut) === '67%' && labelOf(sourGasSulfurOut) === '33%', `labels=${labelOf(sourGasLiquidMethaneOut)}/${labelOf(sourGasSulfurOut)}`);
check('多产物相变 Heat 边显示单位放热', labelOf(sourGasHeatOut).includes('MDTU/kg') && labelOf(sourGasHeatOut) !== '0.57', `label=${labelOf(sourGasHeatOut)}`);

st().resetCanvas();
const methaneLiquidIn = st().addMaterialNode('LiquidMethane', { x: 0, y: 0 });
st().setMaterialTemperature(methaneLiquidIn, { mode: 'fixed', valueC: -170 });
const methanePhaseProc = st().addBareDriver(methaneLiquidIn, 't:LiquidMethane>Methane', 'dest');
if (methanePhaseProc) st().addRecipeToProcess(methanePhaseProc, 't:LiquidMethane>Methane');
const methaneOut = methanePhaseProc ? edgeBy(methanePhaseProc, 'Methane', 'out')?.target : undefined;
const ignoredMethaneOutInfo = methaneOut ? displayedMaterialTemperatureInfo(st().nodes, st().edges, methaneOut, 'Methane') : undefined;
check('忽略热量的相变产物不带默认温度与相变来源',
  ignoredMethaneOutInfo == null,
  `temp=${ignoredMethaneOutInfo?.valueC} source=${ignoredMethaneOutInfo?.source}`);
if (methanePhaseProc) st().setTransitionConfig(methanePhaseProc, { heatMode: 'normal' });
if (methaneOut) {
  st().setExternalPort(methaneLiquidIn, { mode: 'pin', value: -1000 });
  st().setExternalPort(methaneOut, { mode: 'pin', value: 1000 });
}
const methanePhaseCfg = methanePhaseProc ? (st().nodes.find((n) => n.id === methanePhaseProc)?.data as ProcessNodeData | undefined)?.transition : undefined;
const methaneOutEdge = methanePhaseProc ? edgeBy(methanePhaseProc, 'Methane', 'out') : undefined;
const methaneOutTempInfo = methaneOut ? displayedMaterialTemperatureInfo(st().nodes, st().edges, methaneOut, 'Methane') : undefined;
check('重新考虑热量后相变产物恢复游戏触发温度', near(displayedTempOf(methaneOutEdge?.target, 'Methane') ?? 0, defaultTransitionTemperatureC('t:LiquidMethane>Methane'), 0.01), `temp=${displayedTempOf(methaneOutEdge?.target, 'Methane')}`);
check('重新考虑热量后的产物温度标记为相变来源', methaneOutTempInfo?.source === 'transition', `source=${methaneOutTempInfo?.source}`);
check('相变反推不会把相变温度写死到驱动配置', methanePhaseCfg?.phaseC == null, `phase=${methanePhaseCfg?.phaseC}`);

st().resetCanvas();
const selfDefaultPlastic = st().addMaterialNode('Polypropylene', { x: 0, y: 0 });
const selfDefaultPlasticPhase = addTransition(selfDefaultPlastic, 't:Polypropylene>Naphtha', { fromC: 25 });
const selfDefaultPlasticTemperature = (st().nodes.find((node) => node.id === selfDefaultPlastic)?.data as MaterialNodeData | undefined)?.temperature;
const selfDefaultPlasticLock = fixedMaterialTemperatureInfoFromProducers(st().nodes, st().edges, selfDefaultPlastic, selfDefaultPlasticPhase);
check('相变来源温度会同步成可编辑的物质默认温度', selfDefaultPlasticTemperature?.mode === 'default' && selfDefaultPlasticTemperature.valueC === 25,
  `mode=${selfDefaultPlasticTemperature?.mode} value=${selfDefaultPlasticTemperature?.valueC}`);
check('相变自身同步的来源默认温度不会反过来锁住自己', selfDefaultPlasticLock == null, `lock=${selfDefaultPlasticLock?.valueC}`);

st().resetCanvas();
const chainPlastic = st().addMaterialNode('Polypropylene', { x: 0, y: 0 });
st().setMaterialTemperature(chainPlastic, { mode: 'fixed', valueC: 25 });
const chainPlasticPhase = addTransition(chainPlastic, 't:Polypropylene>Naphtha');
const chainNaphtha = edgeBy(chainPlasticPhase, 'Naphtha', 'out')?.target;
let chainHeat = mergeHeatOfProcess(undefined, chainPlasticPhase);
const chainNaphthaPhase = addTransition(chainNaphtha, 't:Naphtha>SourGas');
const chainSourGas = edgeBy(chainNaphthaPhase, 'SourGas', 'out')?.target;
chainHeat = mergeHeatOfProcess(chainHeat, chainNaphthaPhase);
const chainSourGasPhase = addTransition(chainSourGas, 't:SourGas>LiquidMethane', { phaseC: -164.5 });
const chainLiquidMethane = edgeBy(chainSourGasPhase, 'LiquidMethane', 'out')?.target;
chainHeat = mergeHeatOfProcess(chainHeat, chainSourGasPhase);
const chainMethanePhase = addTransition(chainLiquidMethane, 't:LiquidMethane>Methane', { phaseC: -158.5 });
const chainMethane = edgeBy(chainMethanePhase, 'Methane', 'out')?.target;
chainHeat = mergeHeatOfProcess(chainHeat, chainMethanePhase);
if (chainMethane) st().setMaterialTemperature(chainMethane, { mode: 'solve', heatSide: 'input' });
const chainMethaneTemp = chainMethane ? displayedMaterialTemperatureInfo(st().nodes, st().edges, chainMethane, 'Methane') : undefined;
const chainMethaneHeat = edgeBy(chainMethanePhase, 'Heat', 'in');
check('共享 Heat 相变链按产物比例反推天然气温度', chainMethaneTemp?.source === 'solved' && near(chainMethaneTemp.valueC, 2.8, 0.03), `temp=${chainMethaneTemp?.valueC} source=${chainMethaneTemp?.source}`);
check('待求相变产物 Heat 边显示包含产物升温项的单位热量', labelOf(chainMethaneHeat).includes('MDTU/kg') && !labelOf(chainMethaneHeat).startsWith('0.013'), `label=${labelOf(chainMethaneHeat)}`);
st().setExternalPort(chainPlastic, { mode: 'pin', value: -flowToGs('Polypropylene', 1) });
const chainInputFlow = flowToGs('Polypropylene', 1);
if (chainMethane) st().setExternalPort(chainMethane, { mode: 'pin', value: chainInputFlow * 0.67 });
const chainMethaneTempWithFlow = chainMethane ? displayedMaterialTemperatureInfo(st().nodes, st().edges, chainMethane, 'Methane') : undefined;
const chainHeatBalance = chainHeat ? st().balance.find((entry) => entry.nodeId === chainHeat) : undefined;
check('明确产品需求会驱动物料相变链吞吐', near(countOf(chainPlasticPhase) ?? 0, chainInputFlow, 0.001) && near(countOf(chainMethanePhase) ?? 0, chainInputFlow * 0.67, 0.001),
  `counts=${countOf(chainPlasticPhase)}/${countOf(chainMethanePhase)}`);
check('相变物料边有吞吐时仍保持逻辑转化百分比', labelOf(edgeBy(chainMethanePhase, 'Methane', 'out')) === '100%',
  `label=${labelOf(edgeBy(chainMethanePhase, 'Methane', 'out'))}`);
check('相变 Heat 边有吞吐时显示总热量', labelOf(edgeBy(chainMethanePhase, 'Heat', 'in')).includes('MDTU/周期') && !labelOf(edgeBy(chainMethanePhase, 'Heat', 'in')).includes('/kg'),
  `label=${labelOf(edgeBy(chainMethanePhase, 'Heat', 'in'))}`);
check('有无实际流量时天然气温度一致', chainMethaneTempWithFlow?.source === 'solved' && near(chainMethaneTempWithFlow.valueC, chainMethaneTemp?.valueC ?? 0, 0.01),
  `without=${chainMethaneTemp?.valueC} with=${chainMethaneTempWithFlow?.valueC} source=${chainMethaneTempWithFlow?.source}`);
check('已求解的待求 Heat 边纳入热量净额且不再生成幽灵输出', !!chainHeatBalance && near(chainHeatBalance.net, 0, 0.001),
  `net=${chainHeatBalance?.net} flow=${chainHeatBalance?.flow}`);

st().resetCanvas();
const invalidMethaneLiquidIn = st().addMaterialNode('LiquidMethane', { x: 0, y: 0 });
st().setMaterialTemperature(invalidMethaneLiquidIn, { mode: 'fixed', valueC: -170 });
const invalidMethanePhaseProc = st().addBareDriver(invalidMethaneLiquidIn, 't:LiquidMethane>Methane', 'dest');
if (invalidMethanePhaseProc) {
  st().addRecipeToProcess(invalidMethanePhaseProc, 't:LiquidMethane>Methane');
  st().setTransitionConfig(invalidMethanePhaseProc, { heatMode: 'normal' });
}
const invalidMethaneOut = invalidMethanePhaseProc ? edgeBy(invalidMethanePhaseProc, 'Methane', 'out')?.target : undefined;
const invalidMethaneHeatIn = invalidMethanePhaseProc ? edgeBy(invalidMethanePhaseProc, 'Heat', 'in')?.source : undefined;
if (invalidMethaneOut && invalidMethaneHeatIn) {
  st().setExternalPort(invalidMethaneLiquidIn, { mode: 'pin', value: -1000 });
  st().setExternalPort(invalidMethaneOut, { mode: 'pin', value: 1000 });
  st().setExternalPort(invalidMethaneHeatIn, { mode: 'pin', value: -10 });
}
check('热方程算出越界温度时只报错不自动相变', !!invalidMethaneOut && st().conflict?.nodeIds.includes(invalidMethaneOut) === true, JSON.stringify(st().conflict?.messages));

console.log(fails === 0 ? '\n热量普通节点 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
