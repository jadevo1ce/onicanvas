// 内部 Heat 闭环 / 逆流换热回归：pnpm exec tsx src/solver/counterflowHeatExchange.store.check.ts
import { readFileSync } from 'node:fs';
import type { Edge } from '@xyflow/react';
import { liquidTepidizerStats, TEMPERATURE_COOLING, TEMPERATURE_HEATING } from '../data/heatModel';
import { useStore } from '../store';
import { streamsEnabled } from '../graph/streamJunction';
import type { MaterialNodeData } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 0.001) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const st = () => useStore.getState();
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const edgeBy = (processNodeId: string, materialId: string, direction: 'input' | 'output'): Edge | undefined => (
  st().edges.find((edge) => direction === 'input'
    ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
    : edge.source === processNodeId && materialIdOf(edge.target) === materialId)
);
const temperatureOf = (nodeId: string | undefined) => {
  const node = nodeId ? st().nodes.find((candidate) => candidate.id === nodeId) : undefined;
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).temperature : undefined;
};
const addDirectedTemperature = (
  materialNodeId: string,
  materialId: string,
  processId: typeof TEMPERATURE_HEATING.processId | typeof TEMPERATURE_COOLING.processId,
  heatSide: 'input' | 'output',
) => {
  const processNodeId = st().addBareDriver(materialNodeId, processId, 'dest');
  if (!processNodeId) throw new Error(`无法为 ${materialId} 创建显式升降温节点`);
  st().setTemperatureChangeConfig(processNodeId, { materialId, heatSide });
  return processNodeId;
};

st().resetCanvas();

// 冷端：90°C 原油吸收内部 Heat，升温到共享变量 x。
const crudeInput = st().addMaterialNode('CrudeOil', { x: 0, y: 0 });
const crudeHeating = addDirectedTemperature(crudeInput, 'CrudeOil', TEMPERATURE_HEATING.processId, 'input');
const crudeOutput = edgeBy(crudeHeating, 'CrudeOil', 'output')?.target;
const coldHeatNode = edgeBy(crudeHeating, 'Heat', 'input')?.source;
if (!crudeOutput || !coldHeatNode) throw new Error('原油升温端口不完整');
st().setMaterialTemperature(crudeInput, { mode: 'fixed', valueC: 90 });
const variableId = st().createTemperatureVariable(crudeOutput, 'x');
if (!variableId) throw new Error('无法创建温度变量 x');

// 外部 Heat 只负责把预热后的原油 x 加热相变为 402.85°C 石油。
const phaseChange = st().addBareDriver(crudeOutput, 't:CrudeOil>Petroleum', 'dest');
if (!phaseChange) throw new Error('无法创建原油到石油的相变节点');
st().setTransitionConfig(phaseChange, { heatMode: 'normal' });
const petroleumInput = edgeBy(phaseChange, 'Petroleum', 'output')?.target;
const phaseHeatNode = edgeBy(phaseChange, 'Heat', 'input')?.source;
if (!petroleumInput || !phaseHeatNode) throw new Error('原油相变端口不完整');

// 热端：相变后的 402.85°C 石油向同一内部 Heat 放热，降温到同一个 x。
const petroleumCooling = addDirectedTemperature(petroleumInput, 'Petroleum', TEMPERATURE_COOLING.processId, 'output');
const petroleumOutput = edgeBy(petroleumCooling, 'Petroleum', 'output')?.target;
const petroleumHeatEdge = edgeBy(petroleumCooling, 'Heat', 'output');
let hotHeatNode = petroleumHeatEdge?.target;
if (!petroleumOutput || !hotHeatNode) throw new Error('石油降温端口不完整');
st().assignTemperatureVariable(petroleumOutput, variableId);

// 同一股 1 kg/s 物流顺序经过预热、相变和回流冷却；换热 Heat 节点不连图外。
// 新降温节点会优先复用已在分量内的相变 Heat，因此先用剪刀拆出换热侧。
if (hotHeatNode === phaseHeatNode && petroleumHeatEdge) {
  st().splitEdge(petroleumHeatEdge.id, 'target');
  hotHeatNode = edgeBy(petroleumCooling, 'Heat', 'output')?.target;
}
if (!hotHeatNode || hotHeatNode === phaseHeatNode) throw new Error('无法将相变 Heat 与换热 Heat 拆分');
st().mergeMaterialNodes(coldHeatNode, hotHeatNode);
st().setExternalPort(phaseHeatNode, { mode: 'balance', dir: 'in' });
st().setExternalPort(crudeInput, { mode: 'pin', value: -1000 });
st().setExternalPort(petroleumOutput, { mode: 'pin', value: 1000 });

const expectedC = (90 * 1.69 + 402.85 * 1.76) / (1.69 + 1.76);
const crudeTemperature = temperatureOf(crudeOutput);
const petroleumTemperature = temperatureOf(petroleumOutput);
const phasePetroleumTemperature = temperatureOf(petroleumInput);
const mergedHeat = st().nodes.find((node) => node.id === coldHeatNode)?.data as MaterialNodeData | undefined;
const phaseHeatBalance = st().balance.find((entry) => entry.nodeId === phaseHeatNode);

check('没有外部 Heat 钉值时，内部一进一出自动建立 ΣQ=0 方程',
  mergedHeat?.materialId === 'Heat' && mergedHeat.externalPort == null,
  mergedHeat);
check('等质量流逆流换热求出按热容加权的共同温度',
  near(crudeTemperature?.valueC, expectedC, 0.0001),
  {
    actual: crudeTemperature?.valueC,
    expectedC,
    conflict: st().conflict,
    undetermined: st().undetermined,
    phaseHeatBalance,
  });
check('同名温度变量向石油出口回填同一个结果',
  near(petroleumTemperature?.valueC, expectedC, 0.0001)
  && petroleumTemperature?.variableId === variableId,
  petroleumTemperature);
check('外部加热相变产生 402.85°C 石油，再进入回流降温',
  near(phasePetroleumTemperature?.valueC, 402.85, 0.0001),
  phasePetroleumTemperature);
check('相变 Heat 端点发布图外输入需求，不会被误当成零和闭环',
  phaseHeatBalance != null && phaseHeatBalance.net < -1e-6,
  phaseHeatBalance);
check('相变 Heat 与换热闭环使用不同物质节点',
  phaseHeatNode !== coldHeatNode,
  { phaseHeatNode, exchangeHeatNode: coldHeatNode });
check('内部闭环不产生图外 Heat 输入或输出',
  !st().balance.some((entry) => entry.nodeId === coldHeatNode && Math.abs(entry.net) > 1e-6),
  st().balance.find((entry) => entry.nodeId === coldHeatNode));

// 交付给用户的可导入计算图也必须通过同一组求解语义，不依赖测试构造过程的派生字段。
st().setAutoSolve(false);
st().importCanvas(readFileSync(
  new URL('./fixtures/counterflow-crude-oil-heat-exchange.canvas.json', import.meta.url),
  'utf8',
));
st().calculateNow();
const fixtureCrudeTemperature = temperatureOf('crude-shared-x');
const fixturePetroleumTemperature = temperatureOf('petroleum-output-x');
const fixtureInternalHeat = st().nodes.find((node) => node.id === 'exchange-heat-closed');
const fixturePhaseHeatBalance = st().balance.find((entry) => entry.nodeId === 'phase-heat-external');
const fixtureProcessIds = st().nodes.flatMap((node) => (
  node.data.kind === 'process' ? [node.data.processId] : []
));
check('可导入的逆流换热计算图独立求解时无冲突', st().conflict == null, st().conflict);
check('计算图文件求出原油和石油共享的 x',
  near(fixtureCrudeTemperature?.valueC, expectedC, 0.0001)
  && near(fixturePetroleumTemperature?.valueC, expectedC, 0.0001)
  && fixtureCrudeTemperature?.variableId === 'tempvar-counterflow-x'
  && fixturePetroleumTemperature?.variableId === 'tempvar-counterflow-x',
  { fixtureCrudeTemperature, fixturePetroleumTemperature, expectedC });
check('计算图文件只使用新的显式升温/降温节点',
  fixtureProcessIds.includes(TEMPERATURE_HEATING.processId)
  && fixtureProcessIds.includes(TEMPERATURE_COOLING.processId)
  && !fixtureProcessIds.includes('custom:TemperatureChange#heat'),
  fixtureProcessIds);
check('计算图文件保持换热 Heat 内部闭合、相变 Heat 外部输入',
  fixtureInternalHeat?.data.kind === 'material'
  && fixtureInternalHeat.data.externalPort == null
  && !st().balance.some((entry) => entry.nodeId === fixtureInternalHeat.id && Math.abs(entry.net) > 1e-6)
  && fixturePhaseHeatBalance != null
  && fixturePhaseHeatBalance.net < -1e-6,
  { fixtureInternalHeat, fixturePhaseHeatBalance });

// 相变补热接入可调热源时，逆流换热闭环仍应先独立求出 x；液体加热器只负责
// 按剩余相变热量反求实际运行规模，不应把暂时的推荐流量冻结成第二条 x 约束。
const expectedPhaseHeatKDTUPerS = -(fixturePhaseHeatBalance?.net ?? Number.NaN);
const internalIdleHeaterId = st().addBareDriver('exchange-heat-closed', 'b:LiquidHeater#heat', 'source');
if (!internalIdleHeaterId) throw new Error('无法创建内部换热侧的闲置液体加热器');
st().addRecipeToProcess(internalIdleHeaterId, 'b:LiquidHeater#heat');
st().setExternalPort('phase-heat-external', null);
const flexibleHeaterId = st().addBareDriver('phase-heat-external', 'b:LiquidHeater#heat', 'source');
if (!flexibleHeaterId) throw new Error('无法为相变 Heat 接入液体加热器');
st().addRecipeToProcess(flexibleHeaterId, 'b:LiquidHeater#heat');
st().calculateNow();
const defaultFlexibleHeaterTrace = st().solveTrace.processes[flexibleHeaterId];
check('新建可调补热源在未填写容量时也只按剩余补热需求运行',
  defaultFlexibleHeaterTrace?.determined === true
  && near(defaultFlexibleHeaterTrace.actualScale,
    expectedPhaseHeatKDTUPerS / liquidTepidizerStats().heatKDTUPerS, 0.0001),
  {
    defaultFlexibleHeaterTrace,
    phaseHeatExternal: st().balance.find((entry) => entry.nodeId === 'phase-heat-external'),
  });

// 旧画布/已配置画布可能还保存着相变节点自己的输入温度；现在温度真值由
// 物质节点 x 持有。二阶段回灌时这个旧字段不能再成为第二份固定 Heat 配方
// 系数，否则热源会同时承担“旧相变系数 + 新焓差”。
const solvedRoundTrip = JSON.parse(st().exportCanvas()) as {
  nodes: Array<{ id: string; data: Record<string, unknown> }>;
};
const legacyTransition = solvedRoundTrip.nodes.find((node) => node.id === 'crude-to-petroleum');
if (!legacyTransition) throw new Error('回归画布缺少原油相变节点');
legacyTransition.data.transition = {
  ...(legacyTransition.data.transition as Record<string, unknown> | undefined),
  fromC: 20,
};
st().setProcessCount(flexibleHeaterId, 3);
st().setProcessCount(flexibleHeaterId, undefined);
st().calculateNow();

const heatedFixtureCrudeTemperature = temperatureOf('crude-shared-x');
const heatedFixturePetroleumTemperature = temperatureOf('petroleum-output-x');
const flexibleHeaterTrace = st().solveTrace.processes[flexibleHeaterId];
const expectedHeaterScale = expectedPhaseHeatKDTUPerS / liquidTepidizerStats().heatKDTUPerS;
const thermalEquationConflict = st().diagnostics.find((diagnostic) => (
  diagnostic.code === 'thermal.equation-conflict'
));
check('相变补热改接可调液体加热器后不产生热方程冲突',
  st().conflict == null && thermalEquationConflict == null,
  { conflict: st().conflict, thermalEquationConflict });
check('可调补热源不改变内部逆流换热求出的共同温度 x',
  near(heatedFixtureCrudeTemperature?.valueC, expectedC, 0.0001)
  && near(heatedFixturePetroleumTemperature?.valueC, expectedC, 0.0001),
  { heatedFixtureCrudeTemperature, heatedFixturePetroleumTemperature, expectedC });
check('液体加热器实际运行规模匹配 x 到相变温度的剩余补热需求',
  flexibleHeaterTrace?.determined === true
  && flexibleHeaterTrace.capacity == null
  && near(flexibleHeaterTrace.actualScale, expectedHeaterScale, 0.0001),
  {
    actualScale: flexibleHeaterTrace?.actualScale,
    expectedHeaterScale,
    expectedPhaseHeatKDTUPerS,
    heaterHeatKDTUPerS: liquidTepidizerStats().heatKDTUPerS,
    flexibleHeaterTrace,
  });

st().setProcessCount(flexibleHeaterId, 0.1);
st().calculateNow();
check('固定补热量不足时明确报告冲突', st().conflict != null, st().diagnostics);

// 真正钉死的 run 模式热源仍是独立物理约束。若它与内部换热求出的相变
// 补热量不一致，必须继续报告冲突，不能被“可调热源二阶段”静默吞掉。
st().setProcessCount(flexibleHeaterId, 1);
st().calculateNow();
const fixedHeaterConflict = st().diagnostics.find((diagnostic) => (
  diagnostic.code === 'thermal.equation-conflict'
));
check('钉死运行热源与内部换热不相容时仍保留热方程冲突',
  st().conflict != null && fixedHeaterConflict != null,
  { conflict: st().conflict, fixedHeaterConflict });

st().importCanvas(JSON.stringify(solvedRoundTrip));
st().calculateNow();
const roundTripHeaterTrace = st().solveTrace.processes[flexibleHeaterId];
const roundTripPhaseBalance = st().balance.find((entry) => entry.nodeId === 'phase-heat-external');
check('保存并重新求解后不会重复计入相变 Heat',
  roundTripHeaterTrace?.determined === true
  && near(roundTripHeaterTrace.actualScale,
    expectedPhaseHeatKDTUPerS / liquidTepidizerStats().heatKDTUPerS, 0.0001)
  && near(roundTripPhaseBalance?.net, 0, 0.0001),
  { roundTripHeaterTrace, roundTripPhaseBalance });

// 同一 Heat 节点如果还挂着另一条未确定流量/温度的热学支路，不能只拿
// 已完成的相变项生成“半截需求”。这种结果会让热源看似算出利用率，实际
// 却漏掉一部分账本；应保持待求并明确阻断发布旧运行量。
const unresolvedWater = st().addMaterialNode('Water', { x: 0, y: 600 });
const unresolvedHeating = addDirectedTemperature(
  unresolvedWater,
  'Water',
  TEMPERATURE_HEATING.processId,
  'input',
);
const unresolvedWaterOutput = edgeBy(unresolvedHeating, 'Water', 'output')?.target;
const unresolvedHeatNode = edgeBy(unresolvedHeating, 'Heat', 'input')?.source;
if (!unresolvedWaterOutput || !unresolvedHeatNode) throw new Error('无法创建未完成热学支路');
if (unresolvedHeatNode !== 'phase-heat-external') {
  st().mergeMaterialNodes('phase-heat-external', unresolvedHeatNode);
}
st().calculateNow();
const zeroBranchHeaterTrace = st().solveTrace.processes[flexibleHeaterId];
check('同一 Heat 账本的确定零流支路按零贡献处理，不阻断正常补热',
  st().conflict == null
  && near(zeroBranchHeaterTrace?.actualScale, expectedHeaterScale, 0.0001),
  { conflict: st().conflict, zeroBranchHeaterTrace });

st().setExternalPort(unresolvedWater, { mode: 'pin', value: -1000 });
st().setExternalPort(unresolvedWaterOutput, { mode: 'pin', value: 1000 });
st().calculateNow();
const partialLedgerHeaterTrace = st().solveTrace.processes[flexibleHeaterId];
if (streamsEnabled) {
  check('待核实的热量账本与热方程矛盾分别报告',
    st().solveTrace.status === 'underdetermined' && st().solveTrace.verification?.complete === false
      && st().diagnostics.some(d => d.code === 'thermal.feedback-pending')
      && !st().diagnostics.some(d => d.code === 'thermal.equation-conflict'), st().diagnostics);
}
check('同一 Heat 账本存在未完成热学支路时不会按部分需求启动热源',
  st().conflict?.messages.some((message) => message.includes('未按部分热量启动热源')) === true
  && partialLedgerHeaterTrace?.actualScale == null,
  {
    conflict: st().conflict,
    partialLedgerHeaterTrace,
    diagnostics: st().diagnostics,
  });

// 没有任何实际原油/石油吞吐时，热学侧车为了求温度比例而使用的 seed=1
// 不能被误当成总热需求，否则会凭空拉起液体加热器。
st().importCanvas(readFileSync(
  new URL('./fixtures/counterflow-crude-oil-heat-exchange.canvas.json', import.meta.url),
  'utf8',
));
st().setExternalPort('crude-input-90c', null);
st().setExternalPort('petroleum-output-x', null);
st().setExternalPort('phase-heat-external', null);
const idleHeaterId = st().addBareDriver('phase-heat-external', 'b:LiquidHeater#heat', 'source');
if (!idleHeaterId) throw new Error('无法创建零吞吐液体加热器回归节点');
st().addRecipeToProcess(idleHeaterId, 'b:LiquidHeater#heat');
st().setProcessCount(idleHeaterId, 3);
st().setProcessCount(idleHeaterId, undefined);
st().calculateNow();
const idleHeaterTrace = st().solveTrace.processes[idleHeaterId];
check('零物料吞吐不会从热学比例 seed 凭空生成补热需求',
  st().conflict == null && near(idleHeaterTrace?.actualScale, 0, 0.000001),
  { conflict: st().conflict, idleHeaterTrace, diagnostics: st().diagnostics });

if (failures) process.exit(1);
console.log('\n内部 Heat 逆流换热回归全部通过 ✅');
