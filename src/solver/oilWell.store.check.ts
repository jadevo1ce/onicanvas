// 油井画布、人工泄压与温度回归。
import type { Edge } from '@xyflow/react';
import {
  OIL_WELL_METHANE_TEMPERATURE_C,
  OIL_WELL_PROCESS_ID,
  oilWellSteadyStats,
} from '../data/oilWellModel';
import { manualWorkStats } from '../data/manualFabricatorModel';
import { processById } from '../data/processes';
import { findNodeDeep, useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail === '' ? '' : `：${JSON.stringify(detail)}`}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const st = () => useStore.getState();
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const portEdge = (processNodeId: string, materialId: string, dir: 'in' | 'out'): Edge | undefined => st().edges.find((edge) => (
  dir === 'in'
    ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
    : edge.source === processNodeId && materialIdOf(edge.target) === materialId
));
const edgeRate = (edge: Edge | undefined) => (edge?.data as { rate?: number } | undefined)?.rate;
const edgeTemp = (edge: Edge | undefined) => edge?.data as { temperatureC?: number; fixedProducerTemperature?: boolean } | undefined;
st().resetCanvas();
const oilWellId = st().addProcessNode(OIL_WELL_PROCESS_ID, { x: 0, y: 0 });
let data = findNodeDeep(st().nodes, oilWellId)?.data as ProcessNodeData | undefined;
const defaultOilWellWork = manualWorkStats(processById.get(OIL_WELL_PROCESS_ID)!);
const base = oilWellSteadyStats(defaultOilWellWork.efficiencyMultiplier);
check('从建筑菜单落下油井即按一口井激活唯一过程', data?.processId === OIL_WELL_PROCESS_ID
  && data.recipeIds?.length === 1
  && data.recipeIds[0] === OIL_WELL_PROCESS_ID
  && data.count === 1 && data.pinned === true);
check('新油井生成水、原油、天然气三口并使用默认M20长期稳态速率',
  defaultOilWellWork.normalized.attributeLevel === 20
  && near(edgeRate(portEdge(oilWellId, 'Water', 'in')), base.waterRateGs)
  && near(edgeRate(portEdge(oilWellId, 'CrudeOil', 'out')), base.crudeOilRateGs, 0.001)
  && near(edgeRate(portEdge(oilWellId, 'Methane', 'out')), base.methaneRateGs, 0.001), st().edges);
check('新油井天然气固定300°C，原油最低90°C不会误锁成固定温度',
  edgeTemp(portEdge(oilWellId, 'Methane', 'out'))?.temperatureC === OIL_WELL_METHANE_TEMPERATURE_C
  && edgeTemp(portEdge(oilWellId, 'Methane', 'out'))?.fixedProducerTemperature === true
  && edgeTemp(portEdge(oilWellId, 'CrudeOil', 'out'))?.temperatureC == null
  && edgeTemp(portEdge(oilWellId, 'CrudeOil', 'out'))?.fixedProducerTemperature == null);

st().setManualWorkConfig(oilWellId, { attributeLevel: 10, lit: true });
data = findNodeDeep(st().nodes, oilWellId)?.data as ProcessNodeData | undefined;
const boosted = oilWellSteadyStats(2.15);
check('机械10且有光会缩短泄压并原子刷新三条物料边', data?.manualWork?.attributeLevel === 10
  && data.manualWork.lit === true
  && near(edgeRate(portEdge(oilWellId, 'Water', 'in')), boosted.waterRateGs)
  && near(edgeRate(portEdge(oilWellId, 'CrudeOil', 'out')), boosted.crudeOilRateGs, 0.001)
  && near(edgeRate(portEdge(oilWellId, 'Methane', 'out')), boosted.methaneRateGs, 0.001));
check('人工配置刷新后天然气300°C仍保留',
  edgeTemp(portEdge(oilWellId, 'Methane', 'out'))?.temperatureC === OIL_WELL_METHANE_TEMPERATURE_C
  && edgeTemp(portEdge(oilWellId, 'Methane', 'out'))?.fixedProducerTemperature === true);
st().removeRecipeFromProcess(oilWellId, OIL_WELL_PROCESS_ID);
data = findNodeDeep(st().nodes, oilWellId)?.data as ProcessNodeData | undefined;
check('油井唯一采油过程不可移除，刷新前后状态语义一致',
  data?.recipeIds?.length === 1 && data.recipeIds[0] === OIL_WELL_PROCESS_ID
  && !!portEdge(oilWellId, 'Water', 'in') && !!portEdge(oilWellId, 'CrudeOil', 'out'));

st().resetCanvas();
console.log(failures === 0 ? '\n油井画布当前行为 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
