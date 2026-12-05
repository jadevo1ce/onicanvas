// 肥料合成器辅助排放回归：数据层、资料卡、画布端口与温度。
import type { Edge } from '@xyflow/react';
import {
  buildingCards,
  producerCards,
  recipes,
} from '../data/database';
import {
  FERTILIZER_MAKER_ENTITY_ID,
  FERTILIZER_MAKER_METHANE_RATE_GS,
  FERTILIZER_MAKER_METHANE_TEMPERATURE_C,
  FERTILIZER_MAKER_PROCESS_ID,
} from '../data/fertilizerMakerModel';
import { library } from '../data/library';
import { processById, processesProducing } from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { materialStateTemperatureInfo } from '../utils/temperatureSource';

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
const edgeRate = (edge: Edge | undefined): number | undefined => (edge?.data as { rate?: number } | undefined)?.rate;

const raw = recipes.find((recipe) => recipe.id === FERTILIZER_MAKER_ENTITY_ID);
const converter = raw?.converters?.[0];
const methaneOutput = converter?.outputs?.find((port: any) => port.materialId === 'Methane');
check('规范化配方把 BuildingElementEmitter 并入唯一主转换', raw?.converters?.length === 1
  && near(methaneOutput?.rate, FERTILIZER_MAKER_METHANE_RATE_GS)
  && methaneOutput?.temperatureC === FERTILIZER_MAKER_METHANE_TEMPERATURE_C, raw);

const proc = processById.get(FERTILIZER_MAKER_PROCESS_ID);
check('计算过程为 3 入 2 出且天然气与肥料共用同一台数', !!proc
  && proc.inputs.length === 3
  && proc.outputs.length === 2
  && near(proc.outputs.find((port) => port.materialId === 'Fertilizer')?.rate, 120)
  && near(proc.outputs.find((port) => port.materialId === 'Methane')?.rate, FERTILIZER_MAKER_METHANE_RATE_GS)
  && proc.outputs.find((port) => port.materialId === 'Methane')?.temperatureC === FERTILIZER_MAKER_METHANE_TEMPERATURE_C,
  proc);
check('天然气生产源索引可发现肥料合成器',
  processesProducing('Methane').some((candidate) => candidate.id === FERTILIZER_MAKER_PROCESS_ID));

const legacyRecipe = library.recipes[FERTILIZER_MAKER_ENTITY_ID];
check('旧配方库同步保留天然气固定温度',
  legacyRecipe?.outputs.find((port) => port.materialId === 'Methane')?.rate === FERTILIZER_MAKER_METHANE_RATE_GS
  && legacyRecipe.outputs.find((port) => port.materialId === 'Methane')?.temperatureC === FERTILIZER_MAKER_METHANE_TEMPERATURE_C,
  legacyRecipe);
const card = raw ? buildingCards(raw)[0] : undefined;
check('建筑资料卡显示 6kg/周期天然气 @76°C，肥料不误标 76°C',
  card?.outputs.some((port) => port.id === 'Methane' && port.text === '6千克/周期 @ 76°C') === true
  && card.outputs.some((port) => port.id === 'Fertilizer' && !port.text.includes('76°C')),
  card);
check('天然气资料页生产源包含完整肥料合成器卡片', producerCards('Methane').some((candidate) => (
  candidate.id === FERTILIZER_MAKER_ENTITY_ID
  && candidate.inputs.length === 3
  && candidate.outputs.some((port) => port.id === 'Methane')
)));

st().resetCanvas();
const processNodeId = st().addProcessNode(FERTILIZER_MAKER_PROCESS_ID, { x: 0, y: 0 });
st().addRecipeToProcess(processNodeId, FERTILIZER_MAKER_PROCESS_ID);
const processData = st().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
const methaneEdge = portEdge(processNodeId, 'Methane', 'out');
const methaneNodeId = methaneEdge?.target;
check('新画布一次建立 3 入 2 出完整端口', processData?.recipeIds?.includes(FERTILIZER_MAKER_PROCESS_ID) === true
  && st().edges.filter((edge) => edge.source === processNodeId || edge.target === processNodeId).length === 5
  && near(edgeRate(methaneEdge), FERTILIZER_MAKER_METHANE_RATE_GS), st().edges);
check('天然气边携带固定 76°C 生产温度',
  (methaneEdge?.data as { temperatureC?: number; fixedProducerTemperature?: boolean } | undefined)?.temperatureC === FERTILIZER_MAKER_METHANE_TEMPERATURE_C
  && (methaneEdge?.data as { fixedProducerTemperature?: boolean } | undefined)?.fixedProducerTemperature === true
  && !!methaneNodeId
  && materialStateTemperatureInfo(st().nodes, st().edges, methaneNodeId!, 'Methane')?.valueC === FERTILIZER_MAKER_METHANE_TEMPERATURE_C,
  methaneEdge?.data);
st().setProcessCount(processNodeId, 1);
check('固定一台时天然气净产 10g/s（6kg/周期）',
  near(st().balance.find((entry) => entry.materialId === 'Methane')?.net, FERTILIZER_MAKER_METHANE_RATE_GS)
  && st().conflict == null,
  st().balance);

st().resetCanvas();
console.log(failures === 0 ? '\n肥料合成器 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
