// 热方程矛盾回归：pnpm exec tsx src/solver/thermalEquationConflicts.store.check.ts
import type { Edge } from '@xyflow/react';
import { useStore } from '../store';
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
const addTemperatureProcess = (
  inputNodeId: string,
  processId: 'custom:TemperatureHeating#heat' | 'custom:TemperatureCooling#heat',
) => {
  const materialId = materialIdOf(inputNodeId);
  if (!materialId) throw new Error('温度节点输入物质不存在');
  const processNodeId = st().addBareDriver(inputNodeId, processId, 'dest');
  if (!processNodeId) throw new Error(`无法创建 ${processId}`);
  st().setTemperatureChangeConfig(processNodeId, { materialId });
  const outputNodeId = edgeBy(processNodeId, materialId, 'output')?.target;
  const heatNodeId = processId.includes('Heating')
    ? edgeBy(processNodeId, 'Heat', 'input')?.source
    : edgeBy(processNodeId, 'Heat', 'output')?.target;
  if (!outputNodeId || !heatNodeId) throw new Error(`${processId} 端口不完整`);
  return { processNodeId, outputNodeId, heatNodeId };
};
const pinOneKgPerSecond = (inputNodeId: string, outputNodeId: string) => {
  st().setExternalPort(inputNodeId, { mode: 'pin', value: -1000 });
  st().setExternalPort(outputNodeId, { mode: 'pin', value: 1000 });
};
const equationConflicts = () => st().diagnostics.filter((diagnostic) => (
  diagnostic.code === 'thermal.equation-conflict'
));

// 修复前：固定 20→80°C 升温却把 Heat 钉为 0 时，常数行会在 keys.length===0 时被丢弃。
st().resetCanvas();
const fixedInput = st().addMaterialNode('Water', { x: 0, y: 0 });
const fixedHeating = addTemperatureProcess(fixedInput, 'custom:TemperatureHeating#heat');
st().setMaterialTemperature(fixedInput, { mode: 'fixed', valueC: 20 });
st().setMaterialTemperature(fixedHeating.outputNodeId, { mode: 'fixed', valueC: 80 });
pinOneKgPerSecond(fixedInput, fixedHeating.outputNodeId);
st().setExternalPort(fixedHeating.heatNodeId, { mode: 'pin', value: 0 });

check('常数热账 0 = 非 0 会产生结构化阻断诊断',
  equationConflicts().length === 1
  && equationConflicts()[0].blocking
  && equationConflicts()[0].severity === 'error',
  equationConflicts());
check('常数热账冲突同时进入画布冲突高亮',
  !!st().conflict?.nodeIds.includes(fixedHeating.heatNodeId),
  st().conflict);

// 闭合换热中未知量 x 会在两项中抵消；20→x→30 最终是原生 0=非0，
// 不能因为聚合后的方程没有变量列就被当作“待求”。
st().resetCanvas();
const closedInput = st().addMaterialNode('Water', { x: 0, y: 0 });
const closedHeating = addTemperatureProcess(closedInput, 'custom:TemperatureHeating#heat');
st().setMaterialTemperature(closedInput, { mode: 'fixed', valueC: 20 });
const closedVariableId = st().createTemperatureVariable(closedHeating.outputNodeId, 'x闭');
if (!closedVariableId) throw new Error('无法创建闭环变量');
const closedCooling = addTemperatureProcess(closedHeating.outputNodeId, 'custom:TemperatureCooling#heat');
st().setMaterialTemperature(closedCooling.outputNodeId, { mode: 'fixed', valueC: 30 });
st().mergeMaterialNodes(closedHeating.heatNodeId, closedCooling.heatNodeId);
pinOneKgPerSecond(closedInput, closedCooling.outputNodeId);

check('内部闭合热账化简成常数矛盾时同样阻断',
  equationConflicts().length === 1
  && st().conflict?.nodeIds.includes(closedHeating.heatNodeId) === true,
  { diagnostics: equationConflicts(), conflict: st().conflict });
check('闭合常数矛盾不会伪造中间变量值',
  temperatureOf(closedHeating.outputNodeId)?.mode === 'variable'
  && temperatureOf(closedHeating.outputNodeId)?.valueC == null,
  temperatureOf(closedHeating.outputNodeId));
st().setMaterialTemperature(closedCooling.outputNodeId, { mode: 'fixed', valueC: 20 });
check('闭合热账改成 0=0 后属于欠定而不是冲突',
  equationConflicts().length === 0
  && st().conflict == null
  && temperatureOf(closedHeating.outputNodeId)?.valueC == null,
  { diagnostics: st().diagnostics, conflict: st().conflict, temperature: temperatureOf(closedHeating.outputNodeId) });

// 修复前：两个方程要求 x=20 与 x=30，RREF 会任取第一行并把 x 静默回填成 20。
st().resetCanvas();
const warmInput = st().addMaterialNode('Water', { x: 0, y: 0 });
const warm = addTemperatureProcess(warmInput, 'custom:TemperatureHeating#heat');
st().setMaterialTemperature(warmInput, { mode: 'fixed', valueC: 20 });
const variableId = st().createTemperatureVariable(warm.outputNodeId, 'x');
if (!variableId) throw new Error('无法创建变量 x');
pinOneKgPerSecond(warmInput, warm.outputNodeId);
st().setExternalPort(warm.heatNodeId, { mode: 'pin', value: 0 });

const coolInput = st().addMaterialNode('Water', { x: 0, y: 180 });
const cool = addTemperatureProcess(coolInput, 'custom:TemperatureCooling#heat');
st().setMaterialTemperature(coolInput, { mode: 'fixed', valueC: 30 });
st().assignTemperatureVariable(cool.outputNodeId, variableId);
pinOneKgPerSecond(coolInput, cool.outputNodeId);
st().setExternalPort(cool.heatNodeId, { mode: 'pin', value: 0 });

// 同画布增加一套独立且可解的 y=50，验证坏分量不污染好分量。
const independentInput = st().addMaterialNode('Water', { x: 600, y: 0 });
const independent = addTemperatureProcess(independentInput, 'custom:TemperatureHeating#heat');
st().setMaterialTemperature(independentInput, { mode: 'fixed', valueC: 50 });
const independentVariableId = st().createTemperatureVariable(independent.outputNodeId, 'y');
if (!independentVariableId) throw new Error('无法创建变量 y');
pinOneKgPerSecond(independentInput, independent.outputNodeId);
st().setExternalPort(independent.heatNodeId, { mode: 'pin', value: 0 });

check('同一变量 x 被要求为 20°C 与 30°C 时明确报冲突', equationConflicts().length === 1, equationConflicts());
check('冲突变量不再任取某一方程的值',
  temperatureOf(warm.outputNodeId)?.mode === 'variable'
  && temperatureOf(cool.outputNodeId)?.mode === 'variable'
  && temperatureOf(warm.outputNodeId)?.valueC == null
  && temperatureOf(cool.outputNodeId)?.valueC == null,
  { warm: temperatureOf(warm.outputNodeId), cool: temperatureOf(cool.outputNodeId) });
check('坏热方程分量不阻止独立变量 y 正常求解',
  near(temperatureOf(independent.outputNodeId)?.valueC, 50),
  temperatureOf(independent.outputNodeId));

st().setMaterialTemperature(coolInput, { mode: 'fixed', valueC: 20 });
check('把矛盾改成一致约束后诊断可以恢复', equationConflicts().length === 0, equationConflicts());
check('恢复后共享变量全部回填 20°C',
  near(temperatureOf(warm.outputNodeId)?.valueC, 20)
  && near(temperatureOf(cool.outputNodeId)?.valueC, 20));

if (failures) process.exit(1);
console.log('\n热方程矛盾 store 回归全部通过 ✅');
