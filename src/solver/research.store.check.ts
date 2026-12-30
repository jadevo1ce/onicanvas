// 研究设施 store/solver 集成回归：node --import tsx src/solver/research.store.check.ts
import type { Edge } from '@xyflow/react';
import { flowDisplayValue, flowUnitLabel, iconUrl } from '../data/database';
import { isPaletteItem } from '../data/itemCatalog';
import { library } from '../data/library';
import { powerSummaryForNodes } from '../data/powerModel';
import { processById, processes } from '../data/processes';
import {
  APPLIED_SCIENCE_RESEARCH_POINT_ID,
  NUCLEAR_RESEARCH_CENTER_ENTITY_ID,
  RESEARCH_FACILITIES,
  RESEARCH_POINT_IDS,
  RESEARCH_SECONDS_PER_CYCLE,
  researchPointMaterialOf,
  researchFacilityStats,
  type ResearchFacilityEntityId,
  type ResearchFacilitySpec,
} from '../data/researchModel';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { transportPhaseOfMaterial } from '../components/logisticsIcons';

const st = () => useStore.getState();
const reset = () => st().resetCanvas();
let failures = 0;
const check = (label: string, condition: boolean, detail: unknown = '') => {
  if (!condition) failures++;
  const suffix = condition || detail === '' ? '' : `：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${condition ? '✅' : '❌'} ${label}${suffix}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6): boolean => (
  actual != null
  && Number.isFinite(actual)
  && Math.abs(actual - expected) <= tolerance
);
const internalRatePerCycle = (amountPerCycle: number): number => (
  amountPerCycle * 1000 / RESEARCH_SECONDS_PER_CYCLE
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
const portEdge = (
  nodeId: string,
  materialId: string,
  direction: 'in' | 'out',
): Edge | undefined => portEdges(nodeId).find((edge) => direction === 'in'
  ? edge.target === nodeId && materialIdOf(edge.source) === materialId
  : edge.source === nodeId && materialIdOf(edge.target) === materialId);
const edgeRate = (edge: Edge | undefined): number | undefined => (
  (edge?.data as { rate?: number } | undefined)?.rate
);
const addActiveResearch = (facility: ResearchFacilitySpec): string => {
  const nodeId = st().addProcessNode(facility.processId, { x: 0, y: 0 });
  if (!nodeId) throw new Error(`无法放置研究设施：${facility.processId}`);
  if (!(processData(nodeId)?.recipeIds ?? []).includes(facility.processId)) {
    st().addRecipeToProcess(nodeId, facility.processId);
  }
  return nodeId;
};
const linearRecipe = (nodeId: string, recipeId: string) => (
  storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph.drivers
    .find((driver) => driver.id === nodeId)?.recipes.find((recipe) => recipe.id === recipeId)
);
const linearRateForEdge = (
  nodeId: string,
  recipeId: string,
  edge: Edge | undefined,
): number | undefined => edge
  ? linearRecipe(nodeId, recipeId)?.rates[edge.source === nodeId ? edge.target : edge.source]
  : undefined;

const expectedDefaultEnergy: Record<ResearchFacilityEntityId, number> = {
  ResearchCenter: 36,
  AdvancedResearchCenter: 72,
  DLC1CosmicResearchCenter: 72,
  NuclearResearchCenter: 72,
};

check('四种虚拟研究点进入物质库并统一显示“点/周期”', RESEARCH_POINT_IDS.every((id) => (
  library.materials[id]?.unit === 'count'
  && flowUnitLabel(id) === '点/周期'
)));
check('虚拟研究点使用游戏原生研究类型图标且不伪装成固体轨道货物', RESEARCH_POINT_IDS.every((id) => {
  const point = researchPointMaterialOf(id);
  return !!point
    && iconUrl(id) === `/oni-icons/${point.iconAssetId}.png`
    && transportPhaseOfMaterial(id, library.materials[id]?.category) === 'other';
}));
check('研究点作为可选计算目标保留在物品 Palette', RESEARCH_POINT_IDS.every((id) => (
  isPaletteItem(library.materials[id]!)
)));
check('四设施各仅注册一条完整研究过程，规范 processId 与端口完整', RESEARCH_FACILITIES.every((facility) => {
  const registered = processes.filter((process) => process.entityId === facility.entityId);
  const process = processById.get(facility.processId);
  return registered.length === 1
    && process === registered[0]
    && process.inputs.length === 1
    && process.outputs.length === 1
    && process.outputs[0]?.materialId === facility.outputPointId;
}));
check('资料配方索引只登记完整研究过程', RESEARCH_FACILITIES.every((facility) => {
  const recipe = library.recipes[facility.entityId];
  return recipe?.inputs.length === 1
    && recipe.outputs.length === 1
    && recipe.outputs[0]?.materialId === facility.outputPointId;
}));

// 四类设施：默认 S20 视觉边、线性系数、高属性动态端口和固定一台功率账本。
for (const facility of RESEARCH_FACILITIES) {
  reset();
  const nodeId = addActiveResearch(facility);
  const base = researchFacilityStats(facility.entityId);
  const inputEdge = portEdge(nodeId, facility.inputMaterialId, 'in');
  const outputEdge = portEdge(nodeId, facility.outputPointId, 'out');
  const expectedInputRate = internalRatePerCycle(base.inputAmountPerCycle);
  const expectedOutputRate = internalRatePerCycle(base.pointsPerCycle);

  check(`${facility.name} 放置并激活后仅有一进一出两条视觉边`,
    processData(nodeId)?.processId === facility.processId
    && JSON.stringify(processData(nodeId)?.recipeIds) === JSON.stringify([facility.processId])
    && portEdges(nodeId).length === 2
    && !!inputEdge
    && !!outputEdge,
    portEdges(nodeId));
  check(`${facility.name} 默认 S20 暗处无实验室的视觉边速率正确`,
    near(edgeRate(inputEdge), expectedInputRate)
    && near(edgeRate(outputEdge), expectedOutputRate)
    && near(flowDisplayValue(facility.inputMaterialId, edgeRate(inputEdge) ?? NaN), base.inputAmountPerCycle, 0.01)
    && near(flowDisplayValue(facility.outputPointId, edgeRate(outputEdge) ?? NaN), base.pointsPerCycle, 0.01),
    {
      inputRate: edgeRate(inputEdge),
      outputRate: edgeRate(outputEdge),
      inputPerCycle: flowDisplayValue(facility.inputMaterialId, edgeRate(inputEdge) ?? NaN),
      pointsPerCycle: flowDisplayValue(facility.outputPointId, edgeRate(outputEdge) ?? NaN),
    });
  check(`${facility.name} 默认 solver 系数与视觉边一致`,
    near(linearRateForEdge(nodeId, facility.processId, inputEdge), -expectedInputRate)
    && near(linearRateForEdge(nodeId, facility.processId, outputEdge), expectedOutputRate),
    linearRecipe(nodeId, facility.processId));
  check(`${facility.name} 默认端口保持 ${facility.inputAmountPerPoint}${facility.inputUnit === 'kg' ? 'kg' : '个'}/点`,
    near((edgeRate(inputEdge) ?? NaN) / (edgeRate(outputEdge) ?? NaN), facility.inputAmountPerPoint));

  st().setProcessCount(nodeId, 1);
  const power = powerSummaryForNodes(st().nodes, st().solveTrace.processes);
  check(`${facility.name} 固定 1 台满载每周期耗电 ${expectedDefaultEnergy[facility.entityId]}kJ`,
    power.unknownCount === 0
    && near(power.consumedKJPerCycle, expectedDefaultEnergy[facility.entityId])
    && near(power.consumedW, facility.powerW),
    power);

  st().setManualWorkConfig(nodeId, {
    attributeLevel: 10,
    lit: true,
    inLaboratory: true,
  });
  const boosted = researchFacilityStats(facility.entityId, {
    attributeLevel: 10,
    lit: true,
    inLaboratory: true,
  });
  const boostedInputEdge = portEdge(nodeId, facility.inputMaterialId, 'in');
  const boostedOutputEdge = portEdge(nodeId, facility.outputPointId, 'out');
  const boostedInputRate = internalRatePerCycle(boosted.inputAmountPerCycle);
  const boostedOutputRate = internalRatePerCycle(boosted.pointsPerCycle);
  check(`${facility.name} S10 + 有光 + 实验室原子刷新动态端口`,
    processData(nodeId)?.manualWork?.attributeLevel === 10
    && processData(nodeId)?.manualWork?.lit === true
    && processData(nodeId)?.manualWork?.inLaboratory === true
    && portEdges(nodeId).length === 2
    && near(edgeRate(boostedInputEdge), boostedInputRate)
    && near(edgeRate(boostedOutputEdge), boostedOutputRate),
    {
      manualWork: processData(nodeId)?.manualWork,
      inputRate: edgeRate(boostedInputEdge),
      outputRate: edgeRate(boostedOutputEdge),
    });
  check(`${facility.name} 动态端口同步进入 solver 系数`,
    near(linearRateForEdge(nodeId, facility.processId, boostedInputEdge), -boostedInputRate)
    && near(linearRateForEdge(nodeId, facility.processId, boostedOutputEdge), boostedOutputRate),
    linearRecipe(nodeId, facility.processId));
  check(`${facility.name} 提速后仍保持固定单点输入比且不放大单台功率`,
    near((edgeRate(boostedInputEdge) ?? NaN) / (edgeRate(boostedOutputEdge) ?? NaN), facility.inputAmountPerPoint)
    && near(
      powerSummaryForNodes(st().nodes, st().solveTrace.processes).consumedKJPerCycle,
      expectedDefaultEnergy[facility.entityId],
    ));
}

// 材料研究终端的 count 端口要完整走过视觉边与实际求解余额。
reset();
const nuclear = RESEARCH_FACILITIES.find((facility) => (
  facility.entityId === NUCLEAR_RESEARCH_CENTER_ENTITY_ID
));
if (!nuclear) throw new Error('缺少材料研究终端定义。');
const nuclearId = addActiveResearch(nuclear);
st().setProcessCount(nuclearId, 1);
const nuclearInput = portEdge(nuclearId, nuclear.inputMaterialId, 'in');
const nuclearOutput = portEdge(nuclearId, APPLIED_SCIENCE_RESEARCH_POINT_ID, 'out');
const nuclearDefault = researchFacilityStats(nuclear.entityId);
check('材料研究终端默认 S20 视觉边精确表示 540 辐射粒子 -> 54 应用科学点',
  flowDisplayValue(nuclear.inputMaterialId, edgeRate(nuclearInput) ?? NaN) === nuclearDefault.inputAmountPerCycle
  && flowDisplayValue(APPLIED_SCIENCE_RESEARCH_POINT_ID, edgeRate(nuclearOutput) ?? NaN) === nuclearDefault.pointsPerCycle);
check('固定一台后求解余额同样是默认 S20 的 -540 辐射粒子 / +54 应用科学点',
  near(flowDisplayValue(
    nuclear.inputMaterialId,
    -(st().balance.find((entry) => entry.materialId === nuclear.inputMaterialId)?.net ?? NaN),
  ), nuclearDefault.inputAmountPerCycle)
  && near(flowDisplayValue(
    APPLIED_SCIENCE_RESEARCH_POINT_ID,
    st().balance.find((entry) => entry.materialId === APPLIED_SCIENCE_RESEARCH_POINT_ID)?.net ?? NaN,
  ), nuclearDefault.pointsPerCycle),
  st().balance);

reset();
console.log(failures === 0 ? '\n研究设施 store/solver 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
