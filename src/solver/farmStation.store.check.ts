// 农业站 store/求解回归：node --import tsx src/solver/farmStation.store.check.ts
import type { Edge } from '@xyflow/react';
import { driverKindOf } from '../components/detail/driverRegistry';
import {
  DEFAULT_FARM_STATION_CONFIG,
  FARM_STATION_FERTILIZER_MATERIAL_ID,
  FARM_STATION_PROCESS_ID,
  farmStationStats,
} from '../data/farmStationModel';
import { processById } from '../data/processes';
import { FARM_STATION_TOOLS_MATERIAL_ID } from '../data/specialMaterials';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++;
  const suffix = ok || detail === '' ? '' : `：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${ok ? '✅' : '❌'} ${label}${suffix}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const materialIdOf = (nodeId: string): string | undefined => {
  const data = st().nodes.find((node) => node.id === nodeId)?.data;
  return data?.kind === 'material' ? (data as MaterialNodeData).materialId : undefined;
};
const processData = (nodeId: string): ProcessNodeData | undefined => {
  const data = st().nodes.find((node) => node.id === nodeId)?.data;
  return data?.kind === 'process' ? data as ProcessNodeData : undefined;
};
const portEdges = (nodeId: string): Edge[] => st().edges.filter((edge) => (
  edge.source === nodeId || edge.target === nodeId
));
const portEdge = (nodeId: string, materialId: string, direction: 'in' | 'out'): Edge | undefined => (
  portEdges(nodeId).find((edge) => direction === 'in'
    ? edge.target === nodeId && materialIdOf(edge.source) === materialId
    : edge.source === nodeId && materialIdOf(edge.target) === materialId)
);
const edgeRate = (edge: Edge | undefined): number | undefined => (
  (edge?.data as { rate?: number } | undefined)?.rate
);

const farmProcess = processById.get(FARM_STATION_PROCESS_ID);
check('农业站进入专属驱动面板', !!farmProcess && driverKindOf(farmProcess) === 'farmStation');

st().resetCanvas();
const stationId = st().addProcessNode(FARM_STATION_PROCESS_ID, { x: 0, y: 0 }) ?? '';
const base = farmStationStats(DEFAULT_FARM_STATION_CONFIG);
let data = processData(stationId);
check('新农业站立即保存默认配置并激活唯一制作过程',
  JSON.stringify(data?.farmStation) === JSON.stringify(DEFAULT_FARM_STATION_CONFIG)
  && data?.processId === FARM_STATION_PROCESS_ID
  && JSON.stringify(data?.recipeIds) === JSON.stringify([FARM_STATION_PROCESS_ID]), data);
check('新农业站立即建立肥料输入和微肥输出', portEdges(stationId).length === 2
  && near(edgeRate(portEdge(stationId, FARM_STATION_FERTILIZER_MATERIAL_ID, 'in')), base.inputRateGs)
  && near(edgeRate(portEdge(stationId, FARM_STATION_TOOLS_MATERIAL_ID, 'out')), base.outputRateGs), portEdges(stationId));

st().setProcessCount(stationId, 1);
check('固定一台时肥料与微肥质量守恒',
  near(st().balance.find((entry) => entry.materialId === FARM_STATION_FERTILIZER_MATERIAL_ID)?.net, -base.inputRateGs)
  && near(st().balance.find((entry) => entry.materialId === FARM_STATION_TOOLS_MATERIAL_ID)?.net, base.outputRateGs)
  && st().conflict == null, st().balance);

st().setFarmStationConfig(stationId, { makerMachinery: 10, makerLit: true });
const boosted = farmStationStats({ makerMachinery: 10, makerLit: true });
data = processData(stationId);
check('M10 有光原子刷新同一组端口，不生成重复边', portEdges(stationId).length === 2
  && near(edgeRate(portEdge(stationId, FARM_STATION_FERTILIZER_MATERIAL_ID, 'in')), boosted.inputRateGs)
  && near(edgeRate(portEdge(stationId, FARM_STATION_TOOLS_MATERIAL_ID, 'out')), boosted.outputRateGs));
check('农业站制作配置持久写入节点', data?.farmStation?.makerMachinery === 10
  && data.farmStation.makerLit === true);
check('配置变更后固定一台的求解余额同步刷新',
  near(st().balance.find((entry) => entry.materialId === FARM_STATION_FERTILIZER_MATERIAL_ID)?.net, -boosted.inputRateGs)
  && near(st().balance.find((entry) => entry.materialId === FARM_STATION_TOOLS_MATERIAL_ID)?.net, boosted.outputRateGs));

for (const anchor of [
  { materialId: FARM_STATION_FERTILIZER_MATERIAL_ID, side: 'dest' as const },
  { materialId: FARM_STATION_TOOLS_MATERIAL_ID, side: 'source' as const },
]) {
  st().resetCanvas();
  const anchorId = st().addMaterialNode(anchor.materialId, { x: 0, y: 0 });
  const createdId = st().addBareDriver(anchorId, FARM_STATION_PROCESS_ID, anchor.side) ?? '';
  const edges = portEdges(createdId);
  const anchorEdge = anchor.side === 'dest'
    ? portEdge(createdId, anchor.materialId, 'in')
    : portEdge(createdId, anchor.materialId, 'out');
  check(`MaterialDetail ${anchor.materialId} 复用锚点并生成完整端口`, !!createdId
    && edges.length === 2
    && (anchor.side === 'dest' ? anchorEdge?.source : anchorEdge?.target) === anchorId
    && !edges.some((edge) => (edge.data as { pending?: boolean } | undefined)?.pending), edges);
  check(`MaterialDetail ${anchor.materialId} 使用农业站默认配置`,
    JSON.stringify(processData(createdId)?.farmStation) === JSON.stringify(DEFAULT_FARM_STATION_CONFIG));
}

st().resetCanvas();
console.log(failures === 0 ? '\n农业站 store/求解 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
