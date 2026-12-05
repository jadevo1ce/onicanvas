// 剪刀拆分温度状态回归：pnpm exec tsx src/solver/splitTemperatureVariables.store.check.ts
//
// 拆分只改变物质池的拓扑身份，不应改变它代表的温度条件：
// - 具名变量仍引用同一个稳定 variableId；
// - fixed / solve 配置也应完整复制到新旧两侧。
import type { Edge } from '@xyflow/react';
import { processById } from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, MaterialTemperatureConfig } from '../types';

let failures = 0;
const check = (name: string, condition: boolean, detail: unknown = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${name}${condition || detail === '' ? '' : `：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
};
const st = () => useStore.getState();
const reset = () => st().resetCanvas();
const materialData = (nodeId: string | undefined): MaterialNodeData | undefined => {
  const node = nodeId ? st().nodes.find((candidate) => candidate.id === nodeId) : undefined;
  return node?.data.kind === 'material' ? node.data as MaterialNodeData : undefined;
};
const materialIdOf = (nodeId: string): string | undefined => materialData(nodeId)?.materialId;
const outputEdge = (processNodeId: string, materialId: string): Edge | undefined => (
  st().edges.find((edge) => edge.source === processNodeId && materialIdOf(edge.target) === materialId)
);
const temperatureOf = (nodeId: string | undefined): MaterialTemperatureConfig | undefined => (
  materialData(nodeId)?.temperature
);
const sameVariable = (leftId: string | undefined, rightId: string | undefined, variableId: string | undefined) => {
  const left = temperatureOf(leftId);
  const right = temperatureOf(rightId);
  return !!variableId
    && left?.mode === 'variable'
    && right?.mode === 'variable'
    && left.variableId === variableId
    && right.variableId === variableId
    && left.variableName === right.variableName;
};

/**
 * 两个独立海水淡化器先共用同一个 Water 输出池，再剪开其中一条普通过程边。
 * 返回拆分前的枢纽与拆分后随该边迁出的新 Water。
 */
const splitOrdinaryWaterOutput = (configure: (nodeId: string) => void) => {
  reset();
  const processId = 'b:Desalinator#0';
  const firstProcess = st().addProcessNode(processId, { x: 0, y: 0 });
  const secondProcess = st().addProcessNode(processId, { x: 0, y: 180 });
  st().addRecipeToProcess(firstProcess, processId);
  st().addRecipeToProcess(secondProcess, processId);

  const firstEdge = outputEdge(firstProcess, 'Water');
  const secondEdge = outputEdge(secondProcess, 'Water');
  if (!firstEdge || !secondEdge) throw new Error('海水淡化器缺少 Water 输出边');
  st().mergeMaterialNodes(firstEdge.target, secondEdge.target);

  const sharedEdge = outputEdge(secondProcess, 'Water');
  if (!sharedEdge) throw new Error('合并后海水淡化器缺少 Water 输出边');
  const sharedWaterId = sharedEdge.target;
  configure(sharedWaterId);
  st().splitEdge(sharedEdge.id);

  return {
    originalId: sharedWaterId,
    splitId: outputEdge(secondProcess, 'Water')?.target,
  };
};

// 普通过程边：具名变量必须在新旧物质池中继续代表同一个未知量。
let ordinaryVariableId: string | undefined;
const ordinaryVariable = splitOrdinaryWaterOutput((waterId) => {
  ordinaryVariableId = st().createTemperatureVariable(waterId, 'T普通');
});
check('普通边拆分保留同一个具名温度变量',
  ordinaryVariable.originalId !== ordinaryVariable.splitId
    && sameVariable(ordinaryVariable.originalId, ordinaryVariable.splitId, ordinaryVariableId),
  {
    original: temperatureOf(ordinaryVariable.originalId),
    split: temperatureOf(ordinaryVariable.splitId),
    variableId: ordinaryVariableId,
  });

// 普通过程边：fixed 不是变量，但仍是拆分两侧共同继承的物质状态。
const ordinaryFixed = splitOrdinaryWaterOutput((waterId) => {
  st().setMaterialTemperature(waterId, { mode: 'fixed', valueC: 42.5, heatSide: 'input' });
});
check('普通边拆分不丢失固定温度配置', (() => {
  const original = temperatureOf(ordinaryFixed.originalId);
  const split = temperatureOf(ordinaryFixed.splitId);
  return original?.mode === 'fixed'
    && split?.mode === 'fixed'
    && original.valueC === 42.5
    && split.valueC === 42.5
    && original.heatSide === 'input'
    && split.heatSide === 'input';
})(), {
  original: temperatureOf(ordinaryFixed.originalId),
  split: temperatureOf(ordinaryFixed.splitId),
});

// 普通过程边：待求方向属于方程语义，也不能在拆分出的新端退回“未配置”。
const ordinarySolve = splitOrdinaryWaterOutput((waterId) => {
  st().setMaterialTemperature(waterId, { mode: 'solve', heatSide: 'input' });
});
check('普通边拆分不丢失待求温度及热量方向', (() => {
  const original = temperatureOf(ordinarySolve.originalId);
  const split = temperatureOf(ordinarySolve.splitId);
  return original?.mode === 'solve'
    && split?.mode === 'solve'
    && original.heatSide === 'input'
    && split.heatSide === 'input';
})(), {
  original: temperatureOf(ordinarySolve.originalId),
  split: temperatureOf(ordinarySolve.splitId),
});

// 分组驱动：孵化屠宰以一份蛋输入同时产出肉和蛋壳，因此输入侧剪切会迁移整组边，
// 输出侧剪切只迁移所点产物。两条专用路径都必须复制温度变量关系。
reset();
const hatch = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Hatch');
if (!hatch) throw new Error('缺少 Hatch 小动物过程');
const ranchId = st().addProcessNode(hatch.id, { x: 0, y: 0 });
st().setCritterConfig(ranchId, {
  tame: true,
  fed: true,
  happiness: 8,
  foodIds: ['Dirt'],
  replenish: 'adult',
});
const ranchEggEdge = outputEdge(ranchId, 'HatchEgg');
if (!ranchEggEdge) throw new Error('Hatch 养殖过程缺少蛋输出');
const originalEggId = ranchEggEdge.target;
st().addEggConversion(originalEggId, 'cull:HatchEgg');

const inputVariableId = st().createTemperatureVariable(originalEggId, 'T蛋');
const groupedBeforeInput = st().edges.filter((edge) => (
  edge.source === originalEggId
  && !!(edge.data as { driver?: { group?: string } } | undefined)?.driver?.group
));
if (groupedBeforeInput.length < 2) throw new Error('孵化屠宰缺少一入多出的分组驱动边');
st().splitEdge(groupedBeforeInput[0].id, 'source');
const groupedAfterInput = st().edges.filter((edge) => groupedBeforeInput.some((before) => before.id === edge.id));
const splitEggIds = [...new Set(groupedAfterInput.map((edge) => edge.source))];
const splitEggId = splitEggIds.length === 1 ? splitEggIds[0] : undefined;
check('分组驱动输入侧拆分保留同一个具名温度变量',
  splitEggId !== originalEggId
    && sameVariable(originalEggId, splitEggId, inputVariableId),
  {
    groupedSources: splitEggIds,
    original: temperatureOf(originalEggId),
    split: temperatureOf(splitEggId),
    variableId: inputVariableId,
  });

const meatNodes = st().nodes.filter((node) => materialIdOf(node.id) === 'Meat');
const originalMeat = meatNodes.find((node) => (
  st().edges.filter((edge) => edge.source === node.id || edge.target === node.id).length > 1
));
if (!originalMeat) throw new Error('孵化屠宰场景缺少共享 Meat 输出池');
const outputVariableId = st().createTemperatureVariable(originalMeat.id, 'T肉');
const groupedMeatEdge = st().edges.find((edge) => (
  edge.target === originalMeat.id
  && !!(edge.data as { driver?: { group?: string } } | undefined)?.driver?.group
));
if (!groupedMeatEdge) throw new Error('孵化屠宰缺少 Meat 分组输出边');
st().splitEdge(groupedMeatEdge.id, 'target');
const splitMeatId = st().edges.find((edge) => edge.id === groupedMeatEdge.id)?.target;
check('分组驱动输出侧拆分保留同一个具名温度变量',
  splitMeatId !== originalMeat.id
    && sameVariable(originalMeat.id, splitMeatId, outputVariableId),
  {
    original: temperatureOf(originalMeat.id),
    split: temperatureOf(splitMeatId),
    variableId: outputVariableId,
  });

if (failures) process.exit(1);
console.log('\n剪刀拆分温度状态 store 回归全部通过 ✅');
