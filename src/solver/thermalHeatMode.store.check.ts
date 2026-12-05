// 热学驱动 ignore/normal 温度归属回归：pnpm exec tsx src/solver/thermalHeatMode.store.check.ts
import type { Edge } from '@xyflow/react';
import { TEMPERATURE_HEATING } from '../data/heatModel';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { materialTemperatureContext } from '../utils/materialTemperaturePresentation';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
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
const temperatureOf = (nodeId: string | undefined) => {
  const node = nodeId ? st().nodes.find((candidate) => candidate.id === nodeId) : undefined;
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).temperature : undefined;
};

st().resetCanvas();
const crudeInput = st().addMaterialNode('CrudeOil', { x: 0, y: 0 });
const transitionId = st().addBareDriver(crudeInput, 't:CrudeOil>Petroleum', 'dest');
if (!transitionId) throw new Error('无法创建原油相变节点');
st().setTransitionConfig(transitionId, { heatMode: 'ignore' });
const petroleumOutput = edgeOf(transitionId, 'Petroleum', 'output')?.target;
if (!petroleumOutput) throw new Error('忽略热量相变缺少石油输出');
const transitionData = st().nodes.find((node) => node.id === transitionId)?.data as ProcessNodeData | undefined;

check('ignored 相变仅保留物质转换且不创建 Heat 边',
  transitionData?.transition?.heatMode === 'ignore'
  && !edgeOf(transitionId, 'Heat', 'input')
  && !edgeOf(transitionId, 'Heat', 'output'));
check('ignored 相变不会向输入或输出物质写入默认相变温度',
  temperatureOf(crudeInput) == null && temperatureOf(petroleumOutput) == null,
  { input: temperatureOf(crudeInput), output: temperatureOf(petroleumOutput) });
check('ignored 相变单独连接时两侧温度设置都隐藏',
  !materialTemperatureContext(st().nodes, st().edges, crudeInput).active
  && !materialTemperatureContext(st().nodes, st().edges, petroleumOutput).active);

const heatingId = st().addBareDriver(crudeInput, TEMPERATURE_HEATING.processId, 'dest');
if (!heatingId) throw new Error('无法创建并行升温节点');
st().setTemperatureChangeConfig(heatingId, { materialId: 'CrudeOil', heatMode: 'normal' });
st().setMaterialTemperature(crudeInput, { mode: 'variable', variableId: 'shared-x', variableName: 'x', valueC: 180 });
st().setTransitionConfig(transitionId, { heatMode: 'ignore' });

check('同一物质另有 normal 升温时温度仍可编辑',
  materialTemperatureContext(st().nodes, st().edges, crudeInput).active,
  materialTemperatureContext(st().nodes, st().edges, crudeInput));
check('再次配置 ignored 相变不会覆盖其他热学连接的变量温度',
  temperatureOf(crudeInput)?.mode === 'variable'
  && temperatureOf(crudeInput)?.variableId === 'shared-x'
  && temperatureOf(crudeInput)?.variableName === 'x',
  temperatureOf(crudeInput));

if (failures > 0) process.exitCode = 1;
else console.log('\n热学驱动 heatMode 温度归属检查全部通过 ✅');
