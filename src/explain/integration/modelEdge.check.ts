// Main-model native edge evidence: node --import tsx src/explain/integration/modelEdge.check.ts
import type { Edge } from '@xyflow/react';
import { DEFAULT_CRITTER_CONFIG } from '../../data/critterModel';
import {
  FARM_STATION_PROCESS_ID,
} from '../../data/farmStationModel';
import {
  DEFAULT_POWER_CONTROL_STATION_MATERIAL_ID,
  POWER_STATION_TOOLS_MATERIAL_ID,
  powerControlStationProcessId,
} from '../../data/generatorTuneModel';
import { OIL_WELL_PROCESS_ID } from '../../data/oilWellModel';
import type { MaterialNodeData, ProcessNodeData } from '../../types';
import { useStore } from '../../store';
import { calculationDocumentToMarkdown } from '../core';
import { buildCanvasEdgeCoverageReport, explainCanvasEdge } from './canvasEdge';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
};
const st = () => useStore.getState();

function materialIdOf(nodeId: string): string | undefined {
  const data = st().nodes.find((node) => node.id === nodeId)?.data;
  return data?.kind === 'material' ? (data as MaterialNodeData).materialId : undefined;
}

function portEdge(processId: string, materialId: string, direction: 'input' | 'output'): Edge {
  const edge = st().edges.find((candidate) => direction === 'input'
    ? candidate.target === processId && materialIdOf(candidate.source) === materialId
    : candidate.source === processId && materialIdOf(candidate.target) === materialId);
  if (!edge) throw new Error(`Missing ${direction} edge ${materialId} for ${processId}`);
  return edge;
}

function native(edge: Edge) {
  return explainCanvasEdge(st().nodes, edge, st().edges);
}

function addActiveProcess(processId: string): string {
  const nodeId = st().addProcessNode(processId, { x: 0, y: 0 });
  const data = st().nodes.find((node) => node.id === nodeId)?.data as ProcessNodeData | undefined;
  if (!(data?.recipeIds ?? []).includes(processId)) st().addRecipeToProcess(nodeId, processId);
  return nodeId;
}

// Critter digestion: intermediate rounding and age-state multiplier are executable traces.
st().resetCanvas();
const critterId = st().addProcessNode('c:IceBelly:CarrotPlant', { x: 0, y: 0 });
st().setCritterConfig(critterId, {
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 8,
  foodIds: ['CarrotPlant'],
  replenish: 'adult',
});
const poop = native(portEdge(critterId, 'IceBellyPoop', 'output'));
check('小动物消化产物进入原生公式证据', poop.coverage.level === 'full' && poop.coverage.mode === 'native', poop.coverage);
check('消化链保留进食量、基础产量、状态倍率和当前产量四步', poop.document?.steps.length === 4, poop.document?.steps.map((step) => step.formulaId));
check('消化链显式记录两次模型中间舍入', poop.document?.steps.filter((step) => step.symbolic.kind === 'round').length === 2);

// Generic manual fabricator.
st().resetCanvas();
const crusherId = addActiveProcess('cr:RockCrusher_I_IronOre_O_Iron_Sand');
st().setManualWorkConfig(crusherId, { attributeLevel: 10, lit: true });
const iron = native(portEdge(crusherId, 'Iron', 'output'));
check('人工配方边进入工作速度原生证据', iron.coverage.level === 'full' && iron.coverage.mode === 'native', iron.coverage);
check('人工配方链包含工作速度、工时、间隔、吞吐和边单位结果',
  iron.document?.steps.map((step) => step.formulaId).join('|')
    === 'formula.work.speed|formula.work.seconds|formula.work.interval|formula.work.multiplier|formula.edge.output',
  iron.document?.steps.map((step) => step.formulaId));
check('人工配方原生结果与当前边标签同源', iron.valueLabel === String(portEdge(crusherId, 'Iron', 'output').data?.label), { evidence: iron.valueLabel, edge: portEdge(crusherId, 'Iron', 'output').data?.label });

// Research facilities reuse the same manual-work evidence, including their fixed +200% bonus.
st().resetCanvas();
const researchId = addActiveProcess('b:ResearchCenter#0');
const research = native(portEdge(researchId, 'ResearchPointAlpha', 'output'));
check('研究点边进入人工工作原生证据', research.coverage.level === 'full' && research.coverage.mode === 'native', research.coverage);
check('研究站固定效率加成作为游戏数据事实进入文档', research.document?.facts.some((fact) => fact.label === '设施固定效率加成' && fact.value.kind === 'quantity' && fact.value.value === 2) === true);

// Periodic labor models expose active window + downtime rather than pretending to run continuously.
st().resetCanvas();
const compostId = addActiveProcess('b:Compost:ToxicSand');
const compost = native(portEdge(compostId, 'Dirt', 'output'));
check('堆肥周期停机进入原生证据', compost.coverage.level === 'full' && compost.coverage.mode === 'native', compost.coverage);
check('堆肥链记录连续生产阶段和翻堆后的长期间隔', compost.document?.facts.some((fact) => fact.label === '连续生产阶段') === true
  && compost.document.steps.some((step) => step.title === '两次完成之间的长期间隔'));

st().resetCanvas();
const oilId = addActiveProcess(OIL_WELL_PROCESS_ID);
const oil = native(portEdge(oilId, 'CrudeOil', 'output'));
check('油井泄压停机进入原生证据', oil.coverage.level === 'full' && oil.coverage.mode === 'native', oil.coverage);
check('油井原油边结果与当前边标签一致', oil.valueLabel === String(portEdge(oilId, 'CrudeOil', 'output').data?.label), { evidence: oil.valueLabel, edge: portEdge(oilId, 'CrudeOil', 'output').data?.label });

// Dedicated station craft models.
st().resetCanvas();
const farmId = st().addProcessNode(FARM_STATION_PROCESS_ID, { x: 0, y: 0 });
st().setFarmStationConfig(farmId, { makerMachinery: 10, makerLit: true });
const farm = native(portEdge(farmId, 'FarmStationTools', 'output'));
check('农业站制作边进入原生证据', farm.coverage.level === 'full' && farm.coverage.mode === 'native', farm.coverage);
check('农业站链显示工作速度、制作时间、次数和边结果', farm.document?.steps.length === 4, farm.document?.steps.map((step) => step.formulaId));
const boostedFarmLabel = farm.valueLabel;
st().setFarmStationConfig(farmId, { makerMachinery: 0, makerLit: false });
const baseFarm = native(portEdge(farmId, 'FarmStationTools', 'output'));
check('农业站设置变化会重新生成公式结果', baseFarm.valueLabel !== boostedFarmLabel
  && baseFarm.document?.displayResult.kind === 'quantity'
  && baseFarm.document.displayResult.value === 40, {
  boosted: boostedFarmLabel,
  base: baseFarm.valueLabel,
});

st().resetCanvas();
const powerStationId = st().addProcessNode(
  powerControlStationProcessId(DEFAULT_POWER_CONTROL_STATION_MATERIAL_ID),
  { x: 0, y: 0 },
);
st().setPowerControlStationConfig(powerStationId, { makerMachinery: 8, makerLit: true });
const chips = native(portEdge(powerStationId, POWER_STATION_TOOLS_MATERIAL_ID, 'output'));
check('电控站芯片制作边进入原生证据', chips.coverage.level === 'full' && chips.coverage.mode === 'native', chips.coverage);
check('电控站芯片链与农业站共用制作速度公式结构', chips.document?.steps.length === 4, chips.document?.steps.map((step) => step.formulaId));

// Generator tuning maintenance is not a recipe port, but still has a native D+t chain.
st().resetCanvas();
const generatorId = st().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
st().setGeneratorTuneConfig(generatorId, { enabled: true, tunerMachinery: 0, installerLit: false });
const tuneEdge = st().edges.find((edge) => edge.target === generatorId
  && materialIdOf(edge.source) === POWER_STATION_TOOLS_MATERIAL_ID
  && (edge.data as { generatorTuneMaintenance?: boolean } | undefined)?.generatorTuneMaintenance === true);
if (!tuneEdge) throw new Error('Missing generator tune maintenance edge');
const tune = native(tuneEdge);
check('发电机调校维护边进入原生证据', tune.coverage.level === 'full' && tune.coverage.mode === 'native', tune.coverage);
check('调校链包含持续时间、安装速度、安装工时、维护间隔和消耗结果', tune.document?.steps.length === 6, tune.document?.steps.map((step) => step.formulaId));
check('调校维护原生结果与当前边标签一致', tune.valueLabel === String(tuneEdge.data?.label), { evidence: tune.valueLabel, edge: tuneEdge.data?.label });

// Steam turbine material and returned-heat edges share the same thermodynamic source.
st().resetCanvas();
const turbineId = st().addProcessNode('b:SteamTurbine2#thermal', { x: 0, y: 0 });
st().setSteamTurbineConfig(turbineId, { steamTempC: 200, openInlets: 5 });
const steamEdge = portEdge(turbineId, 'Steam', 'input');
const turbineHeatEdge = portEdge(turbineId, 'Heat', 'output');
const steam = native(steamEdge);
const turbineHeat = native(turbineHeatEdge);
check('蒸汽涡轮物质边进入原生证据', steam.coverage.level === 'full' && steam.coverage.mode === 'native', steam.coverage);
check('蒸汽流量由进气口数量和每口流量推导', steam.document?.steps.length === 2, steam.document?.steps.map((step) => step.formulaId));
check('蒸汽涡轮回热边进入原生热力证据', turbineHeat.coverage.level === 'full' && turbineHeat.coverage.mode === 'native', turbineHeat.coverage);
check('回热链包含蒸汽流量、温差、显热、回热和边单位换算', turbineHeat.document?.steps.length === 5, turbineHeat.document?.steps.map((step) => step.formulaId));
check('回热原生结果与当前边标签一致', turbineHeat.valueLabel === String(turbineHeatEdge.data?.label), { evidence: turbineHeat.valueLabel, edge: turbineHeatEdge.data?.label });

const turbineCoverage = buildCanvasEdgeCoverageReport(st().nodes, st().edges);
check('当前真实图中的每条蒸汽涡轮边均为完整原生证据', turbineCoverage.total === st().edges.length
  && turbineCoverage.byLevel.full === turbineCoverage.total
  && turbineCoverage.byMode.native === turbineCoverage.total, turbineCoverage);
const turbineMarkdown = turbineHeat.document ? calculationDocumentToMarkdown(turbineHeat.document) : '';
check('玩家文档不泄露内部公式与指标标识', turbineMarkdown.length > 0
  && !turbineMarkdown.includes('formula.')
  && !turbineMarkdown.includes('turbine.'), turbineMarkdown);

st().resetCanvas();
console.log(failures === 0 ? '\n主分支新增模型边解释全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
