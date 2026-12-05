// Run: pnpm exec tsx src/solver/directionalTemperatureNodes.store.check.ts
import type { Edge } from '@xyflow/react';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import {
  TEMPERATURE_COOLING,
  TEMPERATURE_HEATING,
  temperatureChangeDirectionMismatch,
  temperatureChangeNodePorts,
} from '../data/heatModel';
import { materialTemperatureContext } from '../utils/materialTemperaturePresentation';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const st = () => useStore.getState();
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const edgeOf = (processNodeId: string, materialId: string, direction: 'input' | 'output'): Edge | undefined => (
  st().edges.find((edge) => direction === 'input'
    ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
    : edge.source === processNodeId && materialIdOf(edge.target) === materialId)
);
const addDirectionalNode = (processId: string) => {
  st().resetCanvas();
  const inputNodeId = st().addMaterialNode('Water', { x: 0, y: 0 });
  const processNodeId = st().addBareDriver(inputNodeId, processId, 'dest');
  if (!processNodeId) throw new Error(`Unable to add ${processId}`);
  st().setTemperatureChangeConfig(processNodeId, { materialId: 'Water' });
  const outputNodeId = edgeOf(processNodeId, 'Water', 'output')?.target;
  if (!outputNodeId) throw new Error(`Missing Water output for ${processId}`);
  return { inputNodeId, processNodeId, outputNodeId };
};
const setFixed = (nodeId: string, valueC: number) => st().setMaterialTemperature(nodeId, {
  mode: 'fixed',
  valueC,
});
const diagnosticOf = (code: string) => st().diagnostics.find((diagnostic) => diagnostic.code === code);

check('升温方向纯函数接受 20→80', !temperatureChangeDirectionMismatch(TEMPERATURE_HEATING.processId, 20, 80));
check('升温方向纯函数拒绝 80→20', temperatureChangeDirectionMismatch(TEMPERATURE_HEATING.processId, 80, 20));
check('降温方向纯函数接受 80→20', !temperatureChangeDirectionMismatch(TEMPERATURE_COOLING.processId, 80, 20));
check('降温方向纯函数拒绝 20→80', temperatureChangeDirectionMismatch(TEMPERATURE_COOLING.processId, 20, 80));
check('等温同时满足升温与降温边界',
  !temperatureChangeDirectionMismatch(TEMPERATURE_HEATING.processId, 20, 20)
  && !temperatureChangeDirectionMismatch(TEMPERATURE_COOLING.processId, 20, 20));

const invalidHeatingPorts = temperatureChangeNodePorts(
  { materialId: 'Water', fromC: 80, toC: 20 },
  TEMPERATURE_HEATING.processId,
);
check('方向错误不伪造反向热量，只保留升温侧待求 Heat 端口',
  invalidHeatingPorts.inputs.some((port) => port.materialId === 'Heat' && port.pending && port.rate === 0)
  && !invalidHeatingPorts.outputs.some((port) => port.materialId === 'Heat'),
  { inputs: invalidHeatingPorts.inputs, outputs: invalidHeatingPorts.outputs });

const explicitHeatingPorts = temperatureChangeNodePorts(
  { materialId: 'Water', fromC: 20, toC: 200 },
  TEMPERATURE_HEATING.processId,
);
check('升温节点越过沸点仍只输出 Water',
  explicitHeatingPorts.outputs.filter((port) => port.materialId !== 'Heat').length === 1
  && explicitHeatingPorts.outputs.some((port) => port.materialId === 'Water')
  && !explicitHeatingPorts.outputs.some((port) => port.materialId === 'Steam')
  && !explicitHeatingPorts.meta.plan.phaseChanged,
  explicitHeatingPorts.outputs);

{
  const graph = addDirectionalNode(TEMPERATURE_HEATING.processId);
  setFixed(graph.inputNodeId, 20);
  setFixed(graph.outputNodeId, 80);
  const heatInput = edgeOf(graph.processNodeId, 'Heat', 'input');
  const processData = st().nodes.find((node) => node.id === graph.processNodeId)?.data as ProcessNodeData | undefined;
  check('合法升温使用物质节点温度且 Heat 始终位于输入侧',
    !!heatInput
    && !edgeOf(graph.processNodeId, 'Heat', 'output')
    && processData?.temperatureChange?.fromC == null
    && processData?.temperatureChange?.toC == null,
    { heatInput, config: processData?.temperatureChange });
  check('合法升温没有方向冲突', !diagnosticOf('thermal.direction-mismatch'), st().diagnostics);
}

{
  const graph = addDirectionalNode(TEMPERATURE_COOLING.processId);
  setFixed(graph.inputNodeId, 80);
  setFixed(graph.outputNodeId, 20);
  check('合法降温的 Heat 始终位于输出侧',
    !!edgeOf(graph.processNodeId, 'Heat', 'output')
    && !edgeOf(graph.processNodeId, 'Heat', 'input'));
  check('合法降温没有方向冲突', !diagnosticOf('thermal.direction-mismatch'), st().diagnostics);
}

{
  const graph = addDirectionalNode(TEMPERATURE_HEATING.processId);
  setFixed(graph.inputNodeId, 80);
  setFixed(graph.outputNodeId, 20);
  st().setTemperatureChangeConfig(graph.processNodeId, { heatMode: 'ignore' });
  const processData = st().nodes.find((node) => node.id === graph.processNodeId)?.data as ProcessNodeData | undefined;
  const inputTemperature = st().nodes.find((node) => node.id === graph.inputNodeId)?.data as MaterialNodeData | undefined;
  const outputTemperature = st().nodes.find((node) => node.id === graph.outputNodeId)?.data as MaterialNodeData | undefined;
  check('升温切为忽略热量后删除 Heat 边但保留 1:1 Water 两端',
    processData?.temperatureChange?.heatMode === 'ignore'
    && !edgeOf(graph.processNodeId, 'Heat', 'input')
    && !edgeOf(graph.processNodeId, 'Heat', 'output')
    && !!edgeOf(graph.processNodeId, 'Water', 'input')
    && !!edgeOf(graph.processNodeId, 'Water', 'output'),
    { config: processData?.temperatureChange, edges: st().edges });
  check('忽略热量不清除物质已有固定温度',
    inputTemperature?.temperature?.valueC === 80
    && outputTemperature?.temperature?.valueC === 20,
    { input: inputTemperature?.temperature, output: outputTemperature?.temperature });
  check('仅连接 ignored 升温时温度 UI 隐藏且反向温度不产生方向阻断',
    !materialTemperatureContext(st().nodes, st().edges, graph.inputNodeId).active
    && !materialTemperatureContext(st().nodes, st().edges, graph.outputNodeId).active
    && !diagnosticOf('thermal.direction-mismatch'),
    { diagnostics: st().diagnostics });
  st().setTemperatureChangeConfig(graph.processNodeId, { heatMode: 'normal' });
  check('重新考虑热量会恢复 Heat 端口与温度上下文',
    !!edgeOf(graph.processNodeId, 'Heat', 'input')
    && materialTemperatureContext(st().nodes, st().edges, graph.inputNodeId).active,
    { edges: st().edges });
}

{
  const graph = addDirectionalNode(TEMPERATURE_HEATING.processId);
  setFixed(graph.inputNodeId, 80);
  setFixed(graph.outputNodeId, 20);
  const mismatch = diagnosticOf('thermal.direction-mismatch');
  check('升温节点得到降温结果时阻断求解并高亮过程',
    mismatch?.severity === 'error'
    && mismatch.blocking
    && mismatch.subjects.some((subject) => subject.nodeId === graph.processNodeId)
    && st().conflict?.nodeIds.includes(graph.processNodeId) === true,
    { mismatch, conflict: st().conflict });
  check('方向错误不会把升温 Heat 边自动翻成输出',
    !!edgeOf(graph.processNodeId, 'Heat', 'input')
    && !edgeOf(graph.processNodeId, 'Heat', 'output'));
}

{
  const graph = addDirectionalNode(TEMPERATURE_COOLING.processId);
  setFixed(graph.inputNodeId, 20);
  setFixed(graph.outputNodeId, 80);
  const mismatch = diagnosticOf('thermal.direction-mismatch');
  check('降温节点得到升温结果时同样阻断',
    mismatch?.severity === 'error' && mismatch.blocking,
    mismatch);
  check('方向错误不会把降温 Heat 边自动翻成输入',
    !!edgeOf(graph.processNodeId, 'Heat', 'output')
    && !edgeOf(graph.processNodeId, 'Heat', 'input'));
}

{
  const graph = addDirectionalNode(TEMPERATURE_HEATING.processId);
  setFixed(graph.inputNodeId, 20);
  setFixed(graph.outputNodeId, 200);
  const stateWarning = diagnosticOf('thermal.invalid-state');
  check('200°C Water 保持 Water 拓扑且不生成 Steam',
    materialIdOf(graph.outputNodeId) === 'Water'
    && !st().nodes.some((node) => node.data.kind === 'material'
      && (node.data as MaterialNodeData).materialId === 'Steam'));
  check('超稳定区只警告、不阻断、也不进入 conflict',
    stateWarning?.severity === 'warning'
    && stateWarning.blocking === false
    && !diagnosticOf('thermal.direction-mismatch')
    && st().conflict == null,
    { stateWarning, conflict: st().conflict });
  st().setTemperatureChangeConfig(graph.processNodeId, { heatMode: 'ignore' });
  const ignoredThermalDiagnostics = st().diagnostics.filter((diagnostic) => diagnostic.source === 'thermal');
  check('超稳定区温度保留但唯一热学连接忽略热量后不再产生热学诊断',
    ignoredThermalDiagnostics.length === 0,
    ignoredThermalDiagnostics);
}

if (failures > 0) process.exitCode = 1;
else console.log('\n显式升温/降温节点检查全部通过 ✅');
