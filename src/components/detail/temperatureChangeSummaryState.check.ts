// 升温/降温计算说明读取物质节点最终温度：
// pnpm exec tsx src/components/detail/temperatureChangeSummaryState.check.ts
import type { Edge } from '@xyflow/react';
import { TEMPERATURE_HEATING, temperatureChangeNodePorts } from '../../data/heatModel';
import type { AppNode } from '../../store';
import type { FoldNodeData, MaterialNodeData, ProcessNodeData } from '../../types';
import {
  temperatureChangeSolvedTotals,
  temperatureChangeSummaryPhase,
  temperatureChangeSummaryState,
} from './temperatureChangeSummaryState';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const material = (
  id: string,
  temperature: MaterialNodeData['temperature'],
  materialId = 'CrudeOil',
): AppNode => ({
  id,
  type: 'material',
  position: { x: 0, y: 0 },
  data: { kind: 'material', materialId, temperature } as MaterialNodeData,
});
const processNode: AppNode = {
  id: 'heating',
  type: 'process',
  position: { x: 100, y: 0 },
  data: {
    kind: 'process',
    processId: TEMPERATURE_HEATING.processId,
    temperatureChange: { materialId: 'CrudeOil', heatMode: 'normal' },
  } as ProcessNodeData,
};
const edges: Edge[] = [
  { id: 'in', source: 'input', target: processNode.id },
  { id: 'heat', source: 'heat', target: processNode.id },
  { id: 'out', source: processNode.id, target: 'output' },
];
const nodes = [
  material('input', { mode: 'fixed', valueC: 90 }),
  material('heat', undefined, 'Heat'),
  processNode,
  material('output', { mode: 'variable', variableId: 'x-id', variableName: 'x', valueC: 249.6 }),
];
const config = { materialId: 'CrudeOil', heatMode: 'normal' as const };

const solved = temperatureChangeSummaryState(nodes, edges, processNode.id, config, false);
check('已求解说明读取物质节点的固定输入与变量输出',
  solved.effectiveConfig.fromC === 90
  && solved.effectiveConfig.toC === 249.6
  && solved.output?.variableName === 'x'
  && solved.heatEdgeId === 'heat',
  solved);
const solvedPorts = temperatureChangeNodePorts(solved.effectiveConfig, TEMPERATURE_HEATING.processId);
check('已求解说明可据实际两端温度重建显热与升温方向',
  solvedPorts.meta.plan.direction === 'heating'
  && solvedPorts.meta.heatInputKDTUPerS > 0
  && solvedPorts.meta.heatOutputKDTUPerS === 0,
  solvedPorts.meta);

const solvedTotals = temperatureChangeSolvedTotals(
  false,
  { determined: true, actualScale: 1000, recipes: [] },
  { determined: true, value: -269.72, basis: 'thermal-solved' },
  true,
  false,
);
check('说明读取最终求解轨迹中的实际流量和热量',
  solvedTotals.flowGs === 1000 && solvedTotals.heatKDTUPerS === 269.72,
  solvedTotals);

const zeroTotals = temperatureChangeSolvedTotals(
  false,
  { determined: true, actualScale: 0, recipes: [] },
  undefined,
  true,
  false,
);
check('确定为零流量时即使没有冗余 Heat 轨迹也明确显示零热量',
  zeroTotals.flowGs === 0 && zeroTotals.heatKDTUPerS === 0,
  zeroTotals);

const mismatchTotals = temperatureChangeSolvedTotals(
  false,
  { determined: true, actualScale: 1000, recipes: [] },
  { determined: true, value: 269.72, basis: 'thermal-solved' },
  true,
  true,
);
check('温度方向不符时可以保留物质流但不展示错误热量',
  mismatchTotals.flowGs === 1000 && mismatchTotals.heatKDTUPerS == null,
  mismatchTotals);

check('固定到固定的配置修改后仍优先显示等待重新计算',
  temperatureChangeSummaryPhase({
    heatEnabled: true,
    solveDirty: true,
    hasInputTemperature: true,
    hasOutputTemperature: true,
    directionMismatch: false,
    heatRequired: true,
    heatValue: 269.72,
  }) === 'stale');
check('已求解的完整温度与热量进入完成状态',
  temperatureChangeSummaryPhase({
    heatEnabled: true,
    solveDirty: false,
    hasInputTemperature: true,
    hasOutputTemperature: true,
    directionMismatch: false,
    heatRequired: true,
    heatValue: 269.72,
  }) === 'solved');

const dirty = temperatureChangeSummaryState(nodes, edges, processNode.id, config, true);
check('画布待重新求解时保留固定输入但不泄漏变量旧解',
  dirty.effectiveConfig.fromC === 90
  && dirty.effectiveConfig.toC == null
  && dirty.output?.status === 'pending',
  dirty);

const ignored = temperatureChangeSummaryState(nodes, edges, processNode.id, {
  ...config,
  heatMode: 'ignore',
}, false);
check('忽略热量时该驱动说明不泄漏相邻节点温度',
  ignored.input == null
  && ignored.output == null
  && ignored.effectiveConfig.fromC == null
  && ignored.effectiveConfig.toC == null,
  ignored);

const nestedGroup: AppNode = {
  id: 'group',
  type: 'foldnode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'group',
    name: '热交换',
    subgraph: { nodes, edges, boundaryNodeIds: [] },
  } as FoldNodeData,
};
const nested = temperatureChangeSummaryState([nestedGroup], [], processNode.id, config, false);
check('折叠系统内的详情也读取自身子图温度',
  nested.effectiveConfig.fromC === 90 && nested.effectiveConfig.toC === 249.6,
  nested);

if (failures > 0) process.exitCode = 1;
else console.log('\n温度变化计算说明状态检查全部通过 ✅');
