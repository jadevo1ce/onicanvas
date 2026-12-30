import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 冰霜小麦只按有来源的周期事实校准；认证与缓存不能依靠小额外补掩盖速率差。
import { isDeepStrictEqual } from 'node:util';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import { compareRational, rationalFromIntegers } from '../explain/core/rational';
import { projectProcessNodeProviderRecipes } from '../calculation/integration/solverProjection';
import { createSolveGraphRuntime, solveGraph, useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';
import publicBurger from './fixtures/burger-graph.json';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (value: number | undefined, expected: number, tolerance = 1e-10) => (
  value != null && Number.isFinite(value) && Math.abs(value - expected) <= tolerance
);
const wheat: ProcessNodeData = {
  kind: 'process', processId: 'p:ColdWheat', plant: { ...DEFAULT_PLANT_CONFIG },
};
const squirrel: ProcessNodeData = {
  kind: 'process', processId: 'c:Squirrel:ForestTree',
  critter: { ...DEFAULT_CRITTER_CONFIG, tame: true, fed: true, happiness: 4, replenish: 'adult', foodIds: ['ForestTree'] },
};
const projectDirt = (data: ProcessNodeData) => projectProcessNodeProviderRecipes(data, (port) => (
  port.materialId === 'Dirt' ? 'dirt' : undefined
)).map((recipe, index) => ({ ...recipe, id: `${data.processId}:${index}` }));
const wheatRecipes = projectDirt(wheat);
const squirrelRecipes = projectDirt(squirrel);
check('小麦源投影同时提供真实数值和周期用量的精确证明',
  wheatRecipes.length === 1 && near(wheatRecipes[0].rates.dirt, -25 / 3)
    && wheatRecipes[0].exactRates?.dirt != null
    && compareRational(wheatRecipes[0].exactRates.dirt, rationalFromIntegers(-25n, 3n)!) === 0,
  wheatRecipes);

const graph: Graph = {
  drivers: [
    { id: 'wheat', discrete: true, fixedCount: 4, recipes: wheatRecipes },
    { id: 'squirrel', discrete: true, fixedCount: 1, recipes: squirrelRecipes },
  ],
  boundaries: [{ material: 'dirt', exportOnly: true }],
};
for (const reversed of [false, true]) {
  const result = solveIntMinMax({ ...graph, drivers: reversed ? [...graph.drivers].reverse() : graph.drivers });
  const dirt = result.externals.find((external) => external.material === 'dirt');
  check(`4株小麦与1鼠${reversed ? '逆序' : '正序'}闭合供需可认证且不借外补`,
    result.status === 'determined' && result.verification?.complete === true
      && result.scales.every((scale) => scale.determined)
      && near(result.scales.find((scale) => scale.driver === 'wheat')?.value, 4)
      && near(result.scales.find((scale) => scale.driver === 'squirrel')?.value, 1)
      && dirt?.determined === true && near(dirt.value, 0, 1e-12),
    result);
}

const state = () => useStore.getState();
state().resetCanvas();
state().setAutoSolve(false);
state().importCanvas(JSON.stringify(publicBurger));
// 先完成旧存档的动态端口归一化，缓存复用针对稳定的当前图而非两次新建的缺口节点。
state().calculateNow();
const nodes = structuredClone(state().nodes);
const edges = structuredClone(state().edges);
const wheatId = nodes.find((node) => node.data.kind === 'process' && node.data.processId === wheat.processId)?.id;
const squirrelId = nodes.find((node) => node.data.kind === 'process' && node.data.processId === squirrel.processId)?.id;
const dirtId = nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'Dirt')?.id;
if (!wheatId || !squirrelId || !dirtId) throw new Error('公共汉堡图缺少小麦、树鼠或泥土');
const inputEdges = edges.filter((edge) => edge.target === wheatId).map((edge) => ({
  edge,
  material: nodes.find((node) => node.id === edge.source)?.data,
}));
check('旧存档的小麦水土边更新为当前周期事实，边显示与实际流量共用新速率',
  [['Water', 100 / 3], ['Dirt', 25 / 3]].every(([materialId, rate]) => {
    const edge = inputEdges.find((entry) => entry.material?.kind === 'material' && entry.material.materialId === materialId)?.edge;
    return edge != null && typeof rate === 'number'
      && near((edge.data as { rate?: number }).rate, rate, 1e-12)
      && near(state().solveTrace.edges[edge.id]?.value, rate * 4, 1e-12);
  }), inputEdges.map(({ edge, material }) => ({ material, data: edge.data, trace: state().solveTrace.edges[edge.id] })));
const runtime = createSolveGraphRuntime();
const cold = solveGraph(nodes, edges, {}, runtime);
const warm = solveGraph(nodes, edges, {}, runtime);
check('公共汉堡图恢复完整认证，自动4株和1鼠不用用户固定，也没有泥土进口',
  cold.conflict == null && cold.solveIncomplete == null
    && cold.solveTrace.status === 'determined' && cold.solveTrace.verification?.complete === true
    && near(cold.solveTrace.processes[wheatId]?.actualScale, 4)
    && near(cold.solveTrace.processes[squirrelId]?.actualScale, 1)
    && nodes.filter((node) => node.id === wheatId || node.id === squirrelId)
      .every((node) => (node.data as ProcessNodeData).pinned !== true)
    && cold.nodes.filter((node) => node.id === wheatId || node.id === squirrelId)
      .every((node) => (node.data as ProcessNodeData).pinned !== true)
    && near(cold.balance.find((entry) => entry.nodeId === dirtId)?.net, 0, 1e-12),
  { status: cold.solveTrace.status, verification: cold.solveTrace.verification,
    wheat: cold.solveTrace.processes[wheatId], squirrel: cold.solveTrace.processes[squirrelId],
    dirt: cold.balance.find((entry) => entry.nodeId === dirtId) });
check('周期校准后的完整认证可以复用缓存，热缓存不改变结果和原始用户配置',
  warm.incrementalSolve?.cacheHits === 1
    && isDeepStrictEqual(cold.solveTrace, warm.solveTrace)
    && isDeepStrictEqual(cold.balance, warm.balance)
    && isDeepStrictEqual(nodes, state().nodes) && isDeepStrictEqual(edges, state().edges),
  { cold: cold.incrementalSolve, warm: warm.incrementalSolve });

const fullExport = state().exportCanvas();
state().resetCanvas();
state().setAutoSolve(false);
state().importCanvas(fullExport);
state().calculateNow();
check('完整汉堡图导出再导入保留熏炉CO2端口、4株与1鼠和泥土净零',
  state().nodes.length === 42 && state().edges.length === 56
    && state().solveTrace.status === 'determined' && state().solveTrace.verification?.complete === true
    && near(state().solveTrace.processes[wheatId]?.actualScale, 4)
    && near(state().solveTrace.processes[squirrelId]?.actualScale, 1)
    && near(state().balance.find((entry) => entry.nodeId === dirtId)?.net, 0, 1e-12)
    && state().nodes.filter((node) => node.id === wheatId || node.id === squirrelId)
      .every((node) => (node.data as ProcessNodeData).pinned !== true)
    && state().edges.every((edge) => state().nodes.some((node) => node.id === edge.source)
      && state().nodes.some((node) => node.id === edge.target)),
  { nodes: state().nodes.length, edges: state().edges.length, status: state().solveTrace.status,
    verification: state().solveTrace.verification, dirt: state().balance.find((entry) => entry.nodeId === dirtId) });

// 独立小麦/树鼠源子图额外检验：自动计算值写进存档也不能变成输入约束。
const cropEdges = edges.filter((edge) => [wheatId, squirrelId].includes(edge.source)
  || [wheatId, squirrelId].includes(edge.target));
const cropNodeIds = new Set(cropEdges.flatMap((edge) => [edge.source, edge.target]));
const cropNodes = structuredClone(nodes.filter((node) => cropNodeIds.has(node.id)));
const grain = cropNodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'ColdWheatSeed');
if (!grain || grain.data.kind !== 'material') throw new Error('小麦源子图缺少谷物产物');
grain.data.externalPort = { mode: 'pin', value: 4 * 1000 / 600 };
state().resetCanvas();
state().setAutoSolve(false);
state().importCanvas(JSON.stringify({ format: 'oni-canvas', version: 7, nodes: cropNodes, edges: cropEdges }));
state().calculateNow();
const exported = JSON.parse(state().exportCanvas()) as { nodes: typeof nodes; edges: typeof edges };
// 非固定的旧计算值只是派生显示，不能在重新导入时成为台数约束。
for (const node of exported.nodes) if (node.data.kind === 'process') node.data.count = 99;
state().resetCanvas();
state().setAutoSolve(false);
state().importCanvas(JSON.stringify(exported));
state().calculateNow();
const roundTripDirtNet = state().edges.filter((edge) => edge.source === dirtId || edge.target === dirtId)
  .reduce((net, edge) => {
    const trace = state().solveTrace.edges[edge.id];
    return trace?.determined && trace.value != null
      ? net + (edge.target === dirtId ? trace.value : -trace.value) : NaN;
  }, 0);
check('合法小麦树鼠图导出再导入后仍自动得4株与1鼠，忽略旧派生台数且泥土净零',
  state().solveTrace.status === 'determined' && state().solveTrace.verification?.complete === true
    && near(state().solveTrace.processes[wheatId]?.actualScale, 4)
    && near(state().solveTrace.processes[squirrelId]?.actualScale, 1)
    && near(roundTripDirtNet, 0, 1e-12)
    && state().balance.filter((entry) => entry.nodeId === dirtId).every((entry) => near(entry.net, 0, 1e-12))
    && state().nodes.filter((node) => node.id === wheatId || node.id === squirrelId)
      .every((node) => (node.data as ProcessNodeData).pinned !== true)
    && inputEdges.every(({ edge }) => near(
      (state().edges.find((candidate) => candidate.id === edge.id)?.data as { rate?: number } | undefined)?.rate,
      (edge.data as { rate: number }).rate,
      1e-12,
    )),
  { status: state().solveTrace.status, verification: state().solveTrace.verification,
    wheat: state().solveTrace.processes[wheatId], squirrel: state().solveTrace.processes[squirrelId],
    roundTripDirtNet, dirt: state().balance.find((entry) => entry.nodeId === dirtId) });

if (failures > 0) process.exit(1);
console.log('\n小麦周期事实与求解认证检查全部通过 ✅');
