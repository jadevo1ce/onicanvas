// 熏炉同步 CO₂ 端口的资料页、画布与求解回归：
// node --import tsx src/solver/smoker.store.check.ts
import type { Edge } from '@xyflow/react';
import {
  processById,
  processesProducing,
} from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const SMOKER_RECIPE_ID = 'cr:Smoker_I_DinosaurMeat_WoodLog_O_SmokedDinosaurMeat';
const st = () => useStore.getState();
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail === '' ? '' : `：${JSON.stringify(detail)}`}`);
};
const materialIdOf = (nodeId: string): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const portEdge = (
  processNodeId: string,
  materialId: string,
  direction: 'in' | 'out',
): Edge | undefined => st().edges.find((edge) => (
  direction === 'in'
    ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
    : edge.source === processNodeId && materialIdOf(edge.target) === materialId
));
const edgeRate = (edge: Edge | undefined): number | undefined => (
  (edge?.data as { rate?: number } | undefined)?.rate
);

const co2SmokerSources = processesProducing('CarbonDioxide')
  .filter((process) => process.entityId === 'Smoker');
check('二氧化碳资料页发现24条熏制配方且没有独立熏炉伪配方',
  co2SmokerSources.length === 24
  && co2SmokerSources.every((process) => process.id.startsWith('cr:'))
  && !processById.has('b:Smoker#0'),
  co2SmokerSources.map((process) => process.id));

st().resetCanvas();
const processNodeId = st().addProcessNode(SMOKER_RECIPE_ID, { x: 0, y: 0 });
let processData = st().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
if ((processData?.recipeIds?.length ?? 0) === 0) {
  st().addRecipeToProcess(processNodeId, SMOKER_RECIPE_ID);
  processData = st().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
}
const carbonDioxideEdge = portEdge(processNodeId, 'CarbonDioxide', 'out');
check('放置熏硬肉配方一次建立两条输入和两条同步输出',
  processData?.recipeIds?.includes(SMOKER_RECIPE_ID) === true
  && st().edges.filter((edge) => edge.source === processNodeId || edge.target === processNodeId).length === 4
  && !!portEdge(processNodeId, 'DinosaurMeat', 'in')
  && !!portEdge(processNodeId, 'WoodLog', 'in')
  && !!portEdge(processNodeId, 'SmokedDinosaurMeat', 'out')
  && !!carbonDioxideEdge,
  st().edges);
check('默认 C20 无光时画布二氧化碳边计入清空停机，长期为19.2 g/s',
  near(edgeRate(carbonDioxideEdge), 19.2),
  carbonDioxideEdge?.data);

st().setProcessCount(processNodeId, 1);
check('固定一台默认满载熏炉时求解得到11.52 kg/周期二氧化碳',
  near(st().balance.find((entry) => entry.materialId === 'CarbonDioxide')?.net, 19.2)
  && st().conflict == null,
  st().balance);

st().setManualWorkConfig(processNodeId, { attributeLevel: 20, lit: true });
const smokerLitDuty = 600 / (600 + 50 / 2.15);
const litCarbonDioxideEdge = portEdge(processNodeId, 'CarbonDioxide', 'out');
check('开启光照后按 C20 的2.15倍清空速度刷新全部长期端口',
  near(edgeRate(portEdge(processNodeId, 'DinosaurMeat', 'in')), 10 * smokerLitDuty)
  && near(edgeRate(portEdge(processNodeId, 'WoodLog', 'in')), (1000 / 6) * smokerLitDuty)
  && near(edgeRate(portEdge(processNodeId, 'SmokedDinosaurMeat', 'out')), (16 / 3) * smokerLitDuty)
  && near(edgeRate(litCarbonDioxideEdge), 20 * smokerLitDuty),
  st().edges);
check('固定一台 C20 有光熏炉时求解使用623.26秒长期轮次',
  near(st().balance.find((entry) => entry.materialId === 'CarbonDioxide')?.net, 20 * smokerLitDuty)
  && st().conflict == null,
  st().balance);

st().setManualWorkConfig(processNodeId, { attributeLevel: 20, lit: false });

// 旧图会把 b:Smoker#0 作为节点主身份和第一条配方，并把 CO₂ 边绑定给
// static-recipe。导入后应保留原节点与物质拓扑，只迁到真实熏制配方证据。
const legacyDocument = JSON.parse(st().exportCanvas()) as {
  nodes: Array<{ id: string; data: Record<string, unknown> }>;
  edges: Array<{ source: string; target: string; data?: Record<string, unknown> }>;
};
const legacyProcessNode = legacyDocument.nodes.find((node) => node.id === processNodeId);
if (legacyProcessNode) {
  legacyProcessNode.data.processId = 'b:Smoker#0';
  legacyProcessNode.data.recipeIds = ['b:Smoker#0', SMOKER_RECIPE_ID];
  legacyProcessNode.data.recipeOrder = ['b:Smoker#0', SMOKER_RECIPE_ID];
  delete legacyProcessNode.data.manualWork;
}
const legacyCarbonEdge = legacyDocument.edges.find((edge) => (
  edge.source === processNodeId
  && legacyDocument.nodes.find((node) => node.id === edge.target)?.data.materialId === 'CarbonDioxide'
));
if (legacyCarbonEdge) {
  legacyCarbonEdge.data = {
    ...(legacyCarbonEdge.data ?? {}),
    calculationEvidence: {
      schemaVersion: 1,
      nodeId: processNodeId,
      providerId: 'static-recipe',
      providerVersion: 2,
      portKey: 'b:Smoker#0/output/CarbonDioxide/material/0',
    },
  };
}
st().resetCanvas();
st().importCanvas(JSON.stringify(legacyDocument));
const migratedProcessData = st().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
const migratedCarbonEdge = portEdge(processNodeId, 'CarbonDioxide', 'out');
const migratedEvidence = (migratedCarbonEdge?.data as {
  calculationEvidence?: { providerId?: string; portKey?: string };
} | undefined)?.calculationEvidence;
check('旧熏炉节点导入后移除独立伪配方并保留真实熏制配方',
  migratedProcessData?.processId === SMOKER_RECIPE_ID
  && JSON.stringify(migratedProcessData.recipeIds) === JSON.stringify([SMOKER_RECIPE_ID])
  && (migratedProcessData.recipeOrder == null
    || JSON.stringify(migratedProcessData.recipeOrder) === JSON.stringify([SMOKER_RECIPE_ID])),
  migratedProcessData);
check('旧CO₂边原位迁到熏制配方的manual-work证据',
  near(edgeRate(migratedCarbonEdge), 19.2)
  && migratedEvidence?.providerId === 'manual-work'
  && migratedEvidence.portKey?.includes(`${SMOKER_RECIPE_ID}/output/CarbonDioxide/`) === true,
  migratedCarbonEdge?.data);

st().resetCanvas();
console.log(failures === 0 ? '\n熏炉同步二氧化碳 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
