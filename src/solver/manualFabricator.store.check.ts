// 通用人工配方 store/solver 集成回归：node --import tsx src/solver/manualFabricator.store.check.ts
import type { Edge } from '@xyflow/react';
import { powerSummaryForNodes, processPowerProfile } from '../data/powerModel';
import { processById } from '../data/processes';
import { manualWorkStats } from '../data/manualFabricatorModel';
import { findNodeDeep, useStore, type AppNode } from '../store';
import type { ManualWorkConfig, MaterialNodeData, ProcessNodeData } from '../types';
import { storeToLinear } from '../calculation/integration/store-bridge';

const st = () => useStore.getState();
const reset = () => st().resetCanvas();
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};
const config = (
  attributeLevel: number,
  lit = false,
  inLaboratory = false,
): ManualWorkConfig => ({ attributeLevel, lit, inLaboratory });
const processNode = (nodeId: string): AppNode | undefined => findNodeDeep(st().nodes, nodeId);
const processData = (nodeId: string): ProcessNodeData | undefined => {
  const data = processNode(nodeId)?.data;
  return data?.kind === 'process' ? data as ProcessNodeData : undefined;
};
const foldedSubgraph = (groupId: string) => {
  const group = st().nodes.find((node) => node.id === groupId);
  return group?.data.kind === 'group' ? group.data.subgraph : undefined;
};
const rootMaterialNode = (materialId: string): AppNode | undefined => (
  st().nodes.find((node) => node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === materialId)
);
const foldedPortEdge = (
  groupId: string,
  nodeId: string,
  materialId: string,
  direction: 'in' | 'out',
): Edge | undefined => {
  const subgraph = foldedSubgraph(groupId);
  const materialById = (id: string) => {
    const node = subgraph?.nodes.find((candidate) => candidate.id === id);
    return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
  };
  return subgraph?.edges.find((edge) => direction === 'in'
    ? edge.target === nodeId && materialById(edge.source) === materialId
    : edge.source === nodeId && materialById(edge.target) === materialId);
};
const foldAll = (name: string): string => {
  useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: true })) });
  const groupId = st().foldSelection(name);
  if (!groupId) throw new Error(`无法构造折叠人工配方：${name}`);
  return groupId;
};
const stripFoldedMaterials = (groupId: string, materialIds: readonly string[]) => {
  const group = st().nodes.find((node) => node.id === groupId);
  if (!group || group.data.kind !== 'group') throw new Error(`找不到折叠组：${groupId}`);
  const removedIds = new Set(group.data.subgraph.nodes.flatMap((node) => (
    node.data.kind === 'material' && materialIds.includes((node.data as MaterialNodeData).materialId)
      ? [node.id]
      : []
  )));
  useStore.setState({
    nodes: st().nodes
      .filter((node) => !removedIds.has(node.id))
      .map((node) => node.id !== groupId || node.data.kind !== 'group'
        ? node
        : {
            ...node,
            data: {
              ...node.data,
              subgraph: {
                ...node.data.subgraph,
                nodes: node.data.subgraph.nodes.filter((child) => !removedIds.has(child.id)),
                edges: node.data.subgraph.edges.filter((edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target)),
                boundaryNodeIds: node.data.subgraph.boundaryNodeIds.filter((id) => !removedIds.has(id)),
              },
            },
          }),
    edges: st().edges.filter((edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target)),
  });
};
const materialIdOf = (nodeId: string): string | undefined => {
  const data = findNodeDeep(st().nodes, nodeId)?.data;
  return data?.kind === 'material' ? (data as MaterialNodeData).materialId : undefined;
};
const portEdge = (nodeId: string, materialId: string, direction: 'in' | 'out'): Edge | undefined => (
  st().edges.find((edge) => direction === 'in'
    ? edge.target === nodeId && materialIdOf(edge.source) === materialId
    : edge.source === nodeId && materialIdOf(edge.target) === materialId)
);
const edgeRate = (edge: Edge | undefined): number | undefined => (
  (edge?.data as { rate?: number } | undefined)?.rate
);
const solvedEdgeRate = (edge: Edge | undefined): number | undefined => (
  edge ? st().solveTrace.edges[edge.id]?.value : undefined
);
const addActiveProcess = (processId: string): string => {
  const nodeId = st().addProcessNode(processId, { x: 0, y: 0 });
  if ((processData(nodeId)?.recipeIds?.length ?? 0) === 0) st().addRecipeToProcess(nodeId, processId);
  return nodeId;
};
const linearRecipe = (nodeId: string, recipeId: string) => (
  storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph.drivers
    .find((driver) => driver.id === nodeId)?.recipes.find((recipe) => recipe.id === recipeId)
);
const linearRateForEdge = (nodeId: string, recipeId: string, edge: Edge | undefined): number | undefined => (
  edge ? linearRecipe(nodeId, recipeId)?.rates[edge.source === nodeId ? edge.target : edge.source] : undefined
);
const powerSummary = () => powerSummaryForNodes(st().nodes, st().solveTrace.processes);

const ROCK_IRON = 'cr:RockCrusher_I_IronOre_O_Iron_Sand';
const ROCK_COPPER = 'cr:RockCrusher_I_Cuprite_O_Copper_Sand';
const GAS_RANGE_SALSA = 'cr:GourmetCookingStation_I_GrilledPrickleFruit_SpiceNut_O_Salsa';
const ORBITAL = 'cr:OrbitalResearchCenter_I_Polypropylene_O_OrbitalResearchDatabank';
const METAL_STEEL = 'cr:MetalRefinery_I_Iron_RefinedCarbon_Lime_O_Steel';
const DIAMOND = 'cr:DiamondPress_I_RefinedCarbon_O_Diamond';
const MISSILE = 'cr:MissileFabricator_I_Nickel_Petroleum_O_MissileBasic';
const AUTO_KILN = 'cr:Kiln_I_Clay_WoodLog_O_Ceramic';

// ---------------------------------------------------------------------------
// setter：既更新 ProcessNodeData.manualWork，也重对账所有已激活人工配方的视觉端口。
// 后加入的同实体配方必须继承节点当前配置，不能退回静态速率。
// ---------------------------------------------------------------------------
reset();
const rockId = addActiveProcess(ROCK_IRON);
const baseIronOreEdge = portEdge(rockId, 'IronOre', 'in');
const baseIronEdge = portEdge(rockId, 'Iron', 'out');
check('碎石机初始无显式人工配置并使用默认 M20 端口',
  processData(rockId)?.manualWork == null
  && near(edgeRate(baseIronOreEdge), 7500)
  && near(edgeRate(baseIronEdge), 3750));

st().setManualWorkConfig(rockId, config(10, true, true));
const boostedRockData = processData(rockId);
check('setManualWorkConfig 写回属性与光照，非轨道仪的实验室项归一为关闭',
  boostedRockData?.manualWork?.attributeLevel === 10
  && boostedRockData.manualWork.lit === true
  && boostedRockData.manualWork.inLaboratory === false,
  JSON.stringify(boostedRockData?.manualWork));
check('setter 将碎石机已有输入/输出边统一更新为 2.15 倍',
  near(edgeRate(portEdge(rockId, 'IronOre', 'in')), 5375)
  && near(edgeRate(portEdge(rockId, 'Iron', 'out')), 2687.5)
  && near(edgeRate(portEdge(rockId, 'Sand', 'out')), 2687.5));

st().addRecipeToProcess(rockId, ROCK_COPPER);
check('人工配置后新加的同实体配方继承当前 2.15 倍端口',
  near(edgeRate(portEdge(rockId, 'Cuprite', 'in')), 5375)
  && near(edgeRate(portEdge(rockId, 'Copper', 'out')), 2687.5));
check('新增第二配方不破坏第一配方动态端口',
  near(edgeRate(portEdge(rockId, 'IronOre', 'in')), 5375)
  && near(edgeRate(portEdge(rockId, 'Iron', 'out')), 2687.5));

st().setManualWorkConfig(rockId, config(0));
check('setter 调回 M0 无光时所有已激活配方恢复基准端口',
  near(edgeRate(portEdge(rockId, 'IronOre', 'in')), 2500)
  && near(edgeRate(portEdge(rockId, 'Iron', 'out')), 1250)
  && near(edgeRate(portEdge(rockId, 'Cuprite', 'in')), 2500)
  && near(edgeRate(portEdge(rockId, 'Copper', 'out')), 1250));

// ---------------------------------------------------------------------------
// solver：线性系数必须直接使用动态端口，不能只改卡片标签/edge.data.rate。
// ---------------------------------------------------------------------------
reset();
const solverRockId = addActiveProcess(ROCK_IRON);
st().setManualWorkConfig(solverRockId, config(10, true));
const solverRockInput = portEdge(solverRockId, 'IronOre', 'in');
const solverRockOutput = portEdge(solverRockId, 'Iron', 'out');
check('storeToLinear 使用碎石机 2.15 倍输入系数',
  near(linearRateForEdge(solverRockId, ROCK_IRON, solverRockInput), -5375),
  `got ${linearRateForEdge(solverRockId, ROCK_IRON, solverRockInput)}`);
check('storeToLinear 使用碎石机 2.15 倍输出系数',
  near(linearRateForEdge(solverRockId, ROCK_IRON, solverRockOutput), 2687.5),
  `got ${linearRateForEdge(solverRockId, ROCK_IRON, solverRockOutput)}`);

const ironMaterialNodeId = solverRockOutput?.target;
if (ironMaterialNodeId) st().setExternalPort(ironMaterialNodeId, { mode: 'pin', value: 1250 });
const rockScale = st().solveTrace.processes[solverRockId]?.actualScale;
check('固定 1250 g/s 铁需求时，求解器反推碎石机规模 = 1/2.15',
  near(rockScale, 1 / 2.15)
  && near(processData(solverRockId)?.count, 1 / 2.15),
  `scale=${rockScale} count=${processData(solverRockId)?.count}`);
check('求解后的铁边总量仍精确满足 1250 g/s，而不是再乘一次效率',
  near(solvedEdgeRate(solverRockOutput), 1250),
  `got ${solvedEdgeRate(solverRockOutput)}`);
const rockDemandPower = powerSummary();
check('功率按求解出的设备运行规模折算，不直接把 240W 乘 2.15',
  near(rockDemandPower.consumedW, 240 / 2.15)
  && rockDemandPower.consumedW < 240,
  JSON.stringify(rockDemandPower));

reset();
const pinnedRockId = addActiveProcess(ROCK_IRON);
st().setProcessCount(pinnedRockId, 1);
st().setManualWorkConfig(pinnedRockId, config(10, true));
const pinnedRockPower = powerSummary();
const pinnedRockProc = processById.get(ROCK_IRON)!;
check('固定一台满载碎石机提速后仍是 240W，而不是 516W',
  near(processPowerProfile(pinnedRockProc, processData(pinnedRockId)).consumedW, 240)
  && near(pinnedRockPower.consumedW, 240),
  JSON.stringify(pinnedRockPower));

// ---------------------------------------------------------------------------
// 烹饪与实验室：人工菜谱参与加成，燃气灶自身甲烷连续转换器不参与；轨道仪
// 同时接收机械、光照与实验室加成。
// ---------------------------------------------------------------------------
reset();
const gasRangeId = addActiveProcess(GAS_RANGE_SALSA);
st().setManualWorkConfig(gasRangeId, config(10, true));
check('燃气灶人工菜谱边按烹饪效率 1.65 更新',
  near(edgeRate(portEdge(gasRangeId, 'GrilledPrickleFruit', 'in')), 66)
  && near(edgeRate(portEdge(gasRangeId, 'SpiceNut', 'in')), 66)
  && near(edgeRate(portEdge(gasRangeId, 'Salsa', 'out')), 33)
  && near(edgeRate(portEdge(gasRangeId, 'Methane', 'in')), 100)
  && near(edgeRate(portEdge(gasRangeId, 'CarbonDioxide', 'out')), 25));
check('燃气灶人工菜谱 solver 系数与视觉边一致',
  near(linearRateForEdge(gasRangeId, GAS_RANGE_SALSA, portEdge(gasRangeId, 'Salsa', 'out')), 33)
  && near(linearRateForEdge(gasRangeId, GAS_RANGE_SALSA, portEdge(gasRangeId, 'Methane', 'in')), -100)
  && near(linearRateForEdge(gasRangeId, GAS_RANGE_SALSA, portEdge(gasRangeId, 'CarbonDioxide', 'out')), 25));

const salsaOutput = portEdge(gasRangeId, 'Salsa', 'out');
if (salsaOutput) st().setExternalPort(salsaOutput.target, { mode: 'pin', value: 20 });
const fixedSalsaScale = st().solveTrace.processes[gasRangeId]?.actualScale;
check('固定基准 20 g/s 萨莎酱时，高速烹饪所需灶台规模降为 1/1.65',
  near(fixedSalsaScale, 1 / 1.65),
  `scale=${fixedSalsaScale}`);
check('固定成品吞吐下，甲烷/CO₂ 总流量随 actualScale 降低，不会仍占满一台',
  near(solvedEdgeRate(portEdge(gasRangeId, 'Methane', 'in')), 100 / 1.65)
  && near(solvedEdgeRate(portEdge(gasRangeId, 'CarbonDioxide', 'out')), 25 / 1.65));

reset();
const orbitalId = addActiveProcess(ORBITAL);
st().setManualWorkConfig(orbitalId, config(10, true, true));
const orbitalPolyEdge = portEdge(orbitalId, 'Polypropylene', 'in');
const orbitalDataEdge = portEdge(orbitalId, 'OrbitalResearchDatabank', 'out');
check('轨道仪 setter 以 2.25 倍更新输入/输出边',
  near(edgeRate(orbitalPolyEdge), (5000 / 33) * 2.25)
  && near(edgeRate(orbitalDataEdge), (1000 / 33) * 2.25));
check('轨道仪 solver 同样使用含实验室项的 2.25 倍系数',
  near(linearRateForEdge(orbitalId, ORBITAL, orbitalPolyEdge), -(5000 / 33) * 2.25)
  && near(linearRateForEdge(orbitalId, ORBITAL, orbitalDataEdge), (1000 / 33) * 2.25));

// ---------------------------------------------------------------------------
// 金属精炼器：高属性只缩短实际操作时间，40 秒管道瓶颈使物料吞吐维持基准；
// 功率档案保留 1200W 铭牌，并按 activeDuty 记录周期平均值。
// ---------------------------------------------------------------------------
reset();
const metalId = addActiveProcess(METAL_STEEL);
st().setProcessCount(metalId, 1);
st().setManualWorkConfig(metalId, config(10, true));
const metalInput = portEdge(metalId, 'Iron', 'in');
const metalOutput = portEdge(metalId, 'Steel', 'out');
const metalHeat = portEdge(metalId, 'Heat', 'out');
const metalProc = processById.get(METAL_STEEL)!;
const metalStats = manualWorkStats(metalProc, processData(metalId)?.manualWork);
check('金属精炼器 setter 保存配置但高效率端口受液管封顶保持基准',
  processData(metalId)?.manualWork?.attributeLevel === 10
  && processData(metalId)?.manualWork?.lit === true
  && near(edgeRate(metalInput), 1750)
  && near(edgeRate(metalOutput), 2500)
  && near(edgeRate(metalHeat), 2339.113, 1e-3));
check('金属精炼器人工端口对账保留 Heat 放热方向元数据',
  (metalHeat?.data as { thermalSide?: string } | undefined)?.thermalSide === '放热',
  JSON.stringify(metalHeat?.data));
if (metalHeat) {
  useStore.setState({
    edges: st().edges.map((edge) => edge.id === metalHeat.id
      ? { ...edge, data: { ...(edge.data as object), thermalSide: undefined } }
      : edge),
  });
  st().solve();
}
check('旧图 Heat 边缺少方向时，求解前对账会自动补回放热元数据',
  (portEdge(metalId, 'Heat', 'out')?.data as { thermalSide?: string } | undefined)?.thermalSide === '放热');
check('金属精炼器 solver 系数同样保持液管封顶后的基准吞吐',
  near(linearRateForEdge(metalId, METAL_STEEL, metalInput), -1750)
  && near(linearRateForEdge(metalId, METAL_STEEL, metalOutput), 2500)
  && near(linearRateForEdge(metalId, METAL_STEEL, metalHeat), 2339.113, 1e-3));
const metalProfile = processPowerProfile(metalProc, processData(metalId));
const metalSummary = powerSummary();
check('金属精炼器等待液管期间按 activeDuty 折算平均功率，铭牌不变',
  near(metalStats.activeDuty, 1 / 2.15)
  && near(metalProfile.nameplateConsumedW, 1200)
  && near(metalProfile.consumedW, 1200)
  && near(metalProfile.averageConsumedW, 1200 / 2.15)
  && metalProfile.basis === 'active'
  && near(metalSummary.consumedW, 1200 / 2.15),
  JSON.stringify({ stats: metalStats, profile: metalProfile, summary: metalSummary }));

// ---------------------------------------------------------------------------
// 钻石压机：动态端口必须包含此前专门补齐的辐射粒子，且提速不能改写 240W 铭牌。
// ---------------------------------------------------------------------------
reset();
const diamondId = addActiveProcess(DIAMOND);
st().setProcessCount(diamondId, 1);
st().setManualWorkConfig(diamondId, config(10, true));
const diamondCarbon = portEdge(diamondId, 'RefinedCarbon', 'in');
const diamondRadbolts = portEdge(diamondId, 'HighEnergyParticle', 'in');
const diamondOutput = portEdge(diamondId, 'Diamond', 'out');
check('钻石压机 setter 将精炼碳、辐射粒子和钻石同步乘 2.15',
  near(edgeRate(diamondCarbon), 1250 * 2.15)
  && near(edgeRate(diamondRadbolts), 12500 * 2.15)
  && near(edgeRate(diamondOutput), 1250 * 2.15));
check('钻石压机 solver 沿用包含辐射粒子的动态端口',
  near(linearRateForEdge(diamondId, DIAMOND, diamondCarbon), -1250 * 2.15)
  && near(linearRateForEdge(diamondId, DIAMOND, diamondRadbolts), -12500 * 2.15)
  && near(linearRateForEdge(diamondId, DIAMOND, diamondOutput), 1250 * 2.15));
const diamondPower = powerSummary();
check('固定一台钻石压机提速后仍耗 240W / 144kJ·周期',
  near(diamondPower.consumedW, 240)
  && near(diamondPower.consumedKJPerCycle, 144),
  JSON.stringify(diamondPower));

// 爆破弹组装机的 CO₂ 为工作时固定秒率；store 重对账和 solver 都不得把它
// 当作每批产物随人工效率放大。
reset();
const missileId = addActiveProcess(MISSILE);
const missileProc = processById.get(MISSILE)!;
const missileInput = missileProc.inputs[0]!;
const missileBatchOutput = missileProc.outputs.find((port) => port.materialId !== 'CarbonDioxide')!;
st().setManualWorkConfig(missileId, config(10, true));
const missileInputEdge = portEdge(missileId, missileInput.materialId, 'in');
const missileOutputEdge = portEdge(missileId, missileBatchOutput.materialId, 'out');
const missileCarbonEdge = portEdge(missileId, 'CarbonDioxide', 'out');
check('爆破弹组装机 setter 放大批次端口，CO₂ 视觉边仍为 12.5 g/s',
  near(edgeRate(missileInputEdge), missileInput.rate * 2.15)
  && near(edgeRate(missileOutputEdge), missileBatchOutput.rate * 2.15)
  && near(edgeRate(missileCarbonEdge), 12.5));
check('爆破弹组装机 solver 也保留固定 12.5 g/s CO₂ 活动秒率',
  near(linearRateForEdge(missileId, MISSILE, missileInputEdge), -missileInput.rate * 2.15)
  && near(linearRateForEdge(missileId, MISSILE, missileOutputEdge), missileBatchOutput.rate * 2.15)
  && near(linearRateForEdge(missileId, MISSILE, missileCarbonEdge), 12.5));

// 旧折叠存档不会有后来新增的固定活动端口。求解迁移必须把新建叶子物质从
// subgraph 提升为折叠边界，并在顶层重建可见、可连接的视觉边。
reset();
const foldedMissileId = addActiveProcess(MISSILE);
const foldedMissileGroupId = foldAll('旧爆破弹组装机');
stripFoldedMaterials(foldedMissileGroupId, ['CarbonDioxide']);
st().solve();
const promotedMissileCarbon = rootMaterialNode('CarbonDioxide');
const foldedMissileSubgraph = foldedSubgraph(foldedMissileGroupId);
const foldedMissileCarbonEdge = foldedPortEdge(foldedMissileGroupId, foldedMissileId, 'CarbonDioxide', 'out');
check('旧折叠爆破弹组装机补建 CO₂，并提升为顶层可见输出边界',
  !!promotedMissileCarbon
  && !!foldedMissileCarbonEdge
  && near(edgeRate(foldedMissileCarbonEdge), 12.5)
  && foldedMissileSubgraph?.boundaryNodeIds.includes(promotedMissileCarbon.id) === true
  && st().edges.some((edge) => edge.source === foldedMissileGroupId
    && edge.target === promotedMissileCarbon.id
    && (edge.data as { fold?: boolean } | undefined)?.fold === true),
  JSON.stringify({
    boundaryNodeIds: foldedMissileSubgraph?.boundaryNodeIds,
    internalEdge: foldedMissileCarbonEdge,
    rootMaterialId: promotedMissileCarbon?.id,
  }));

reset();
const foldedGasRangeId = addActiveProcess(GAS_RANGE_SALSA);
const foldedGasRangeGroupId = foldAll('燃气灶');
stripFoldedMaterials(foldedGasRangeGroupId, ['Methane', 'CarbonDioxide']);
st().solve();
const promotedMethane = rootMaterialNode('Methane');
const promotedGasCarbon = rootMaterialNode('CarbonDioxide');
const foldedGasSubgraph = foldedSubgraph(foldedGasRangeGroupId);
const foldedMethaneEdge = foldedPortEdge(foldedGasRangeGroupId, foldedGasRangeId, 'Methane', 'in');
const foldedGasCarbonEdge = foldedPortEdge(foldedGasRangeGroupId, foldedGasRangeId, 'CarbonDioxide', 'out');
check('折叠燃气灶重建甲烷/CO₂，并按输入输出方向提升到顶层边界',
  !!promotedMethane
  && !!promotedGasCarbon
  && near(edgeRate(foldedMethaneEdge), 100)
  && near(edgeRate(foldedGasCarbonEdge), 25)
  && foldedGasSubgraph?.boundaryNodeIds.includes(promotedMethane.id) === true
  && foldedGasSubgraph.boundaryNodeIds.includes(promotedGasCarbon.id) === true
  && st().edges.some((edge) => edge.source === promotedMethane.id
    && edge.target === foldedGasRangeGroupId
    && (edge.data as { fold?: boolean } | undefined)?.fold === true)
  && st().edges.some((edge) => edge.source === foldedGasRangeGroupId
    && edge.target === promotedGasCarbon.id
    && (edge.data as { fold?: boolean } | undefined)?.fold === true),
  JSON.stringify({
    boundaryNodeIds: foldedGasSubgraph?.boundaryNodeIds,
    methaneEdge: foldedMethaneEdge,
    carbonEdge: foldedGasCarbonEdge,
  }));

// ---------------------------------------------------------------------------
// 自动 ComplexRecipe 不得出现配置残留、视觉倍率或 solver 倍率。
// ---------------------------------------------------------------------------
reset();
const kilnId = addActiveProcess(AUTO_KILN);
const kilnClay = portEdge(kilnId, 'Clay', 'in');
const kilnCeramic = portEdge(kilnId, 'Ceramic', 'out');
st().setManualWorkConfig(kilnId, config(20, true, true));
check('窑炉不接受通用人工配置且视觉端口维持 -2500/+2500 g/s',
  processData(kilnId)?.manualWork == null
  && near(edgeRate(kilnClay), 2500)
  && near(edgeRate(kilnCeramic), 2500));
check('窑炉 solver 系数不受属性/光照设置误乘',
  near(linearRateForEdge(kilnId, AUTO_KILN, kilnClay), -2500)
  && near(linearRateForEdge(kilnId, AUTO_KILN, kilnCeramic), 2500));

reset();
const studyProcess = 'b:ResearchCenter#0';
const studyId = addActiveProcess(studyProcess);
st().setManualWorkConfig(studyId, config(10, true, true));
const studyEdge = portEdge(studyId, 'ResearchPointAlpha', 'out');
const studyBaseRate = edgeRate(studyEdge);
st().setManualWorkConfig(studyId, { studyToolsCount: 2 });
const boostedStudyEdge = portEdge(studyId, 'ResearchPointAlpha', 'out');
check('研究工具数量写入图数据，并同步更新视觉端口与求解器系数',
  processData(studyId)?.manualWork?.studyToolsCount === 2
  && studyBaseRate != null
  && near(edgeRate(boostedStudyEdge), studyBaseRate * 7.35 / 7.25)
  && near(linearRateForEdge(studyId, studyProcess, boostedStudyEdge), studyBaseRate * 7.35 / 7.25));
st().setManualWorkConfig(studyId, { studyToolsCount: 0 });
check('清零研究工具恢复旧图速率，不保留额外字段',
  processData(studyId)?.manualWork?.studyToolsCount == null
  && studyBaseRate != null && near(edgeRate(portEdge(studyId, 'ResearchPointAlpha', 'out')), studyBaseRate));

for (const [recipe, material] of [[ROCK_IRON, 'Iron'], [GAS_RANGE_SALSA, 'Salsa']] as const) {
  reset();
  const id = addActiveProcess(recipe);
  st().setManualWorkConfig(id, config(10, true));
  const baseline = edgeRate(portEdge(id, material, 'out'));
  st().setManualWorkConfig(id, { fabricatorSupport: true });
  const changed = portEdge(id, material, 'out');
  check(`${recipe} U60 支援工具缩短源工时，视觉端口和求解器同步按 1/0.85 调整`,
    processData(id)?.manualWork?.fabricatorSupport === true && baseline != null
    && near(edgeRate(changed), baseline / 0.85)
    && near(linearRateForEdge(id, recipe, changed), baseline / 0.85));
  st().setManualWorkConfig(id, { fabricatorSupport: false });
  check(`${recipe} 关闭支援工具恢复速率且不保存额外字段`,
    processData(id)?.manualWork?.fabricatorSupport == null && baseline != null
    && near(edgeRate(portEdge(id, material, 'out')), baseline));
}

reset();
const forgeMetalId = addActiveProcess(METAL_STEEL);
st().setManualWorkConfig(forgeMetalId, config(10, true));
const priorForgeMetalRate = edgeRate(portEdge(forgeMetalId, 'Steel', 'out'));
const priorForgeMetalPower = powerSummary().consumedW;
st().setManualWorkConfig(forgeMetalId, { fabricatorSupport: true });
const forgeMetalEdge = portEdge(forgeMetalId, 'Steel', 'out');
check('锻造工具加快有瓶颈的金属精炼器，不超过排液速率或增加耗电',
  priorForgeMetalRate != null && near(edgeRate(forgeMetalEdge), priorForgeMetalRate)
  && near(linearRateForEdge(forgeMetalId, METAL_STEEL, forgeMetalEdge), priorForgeMetalRate)
  && near(powerSummary().consumedW, priorForgeMetalPower * 0.85));

console.log(failures === 0 ? '\n通用人工配方 store/solver 回归 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
