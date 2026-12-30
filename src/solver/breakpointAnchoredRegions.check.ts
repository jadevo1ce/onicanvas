// 剪开后已有原始数量或供需条件的区域按自身条件求解；只有无驱动区域继承供给目标。
import { isDeepStrictEqual } from 'node:util';
import { flowDisplayValue } from '../data/database';
import { solveGraph, useStore } from '../store';
import { solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const check = (name: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${name}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (value: number | undefined, expected: number) => value != null && Math.abs(value - expected) < 1e-7;
const scale = (result: SolveResult, id: string) => result.scales
  .filter((entry) => entry.driver === id).reduce((sum, entry) => sum + entry.value, 0);
const external = (result: SolveResult, material: string) => result.externals.find((entry) => entry.material === material)?.value;
const certified = (result: SolveResult) => result.status === 'determined' && result.verification?.complete === true;
const breakpoint = (material: string) => ({ material, balanceBreakpoint: true, exportOnly: true });
const line = (sourceFixed: boolean, demandFixed: boolean): Graph => ({
  drivers: [
    { id: 'source', ...(sourceFixed ? { fixedCount: 1 } : {}), recipes: [{ id: 'source', rates: { Rock: 720 } }] },
    { id: 'hatch', discrete: true, recipes: [{ id: 'hatch', rates: { Rock: -140, Food: 600 } }] },
    { id: 'diner', ...(demandFixed ? { fixedCount: 1 } : {}), recipes: [{ id: 'diner', rates: { Food: -1000 } }] },
  ],
  boundaries: [breakpoint('Rock'), { material: 'Food', exportOnly: true }],
});

for (const [name, graph, expected] of [
  ['上下游均固定', line(true, true), 2],
  ['仅上游固定，无驱动下游继承供给', line(true, false), 5],
  ['仅下游固定，上游按真实需求供给', line(false, true), 2],
  ['全图无驱动不凭空启动', line(false, false), 0],
] as const) {
  for (const reversed of [false, true]) {
    const input = structuredClone(graph);
    if (reversed) { input.drivers.reverse(); input.boundaries.reverse(); }
    const before = structuredClone(input);
    const result = solveIntMinMax(input);
    check(`${name}${reversed ? '逆序' : '正序'}：${expected} 只`, certified(result)
      && near(scale(result, 'hatch'), expected) && isDeepStrictEqual(input, before), result);
    if (name === '上下游均固定') check('断点结算 440 余岩和 200 余粮',
      near(external(result, 'Rock'), -440) && near(external(result, 'Food'), -200), result.externals);
  }
}

const explicitDemand = line(true, false);
explicitDemand.drivers = explicitDemand.drivers.filter((driver) => driver.id !== 'diner');
explicitDemand.boundaries[1] = { material: 'Food', minExport: 1000, exportOnly: true };
const explicitDemandResult = solveIntMinMax(explicitDemand);
check('显式需求也是接收区域自己的驱动', certified(explicitDemandResult)
  && near(scale(explicitDemandResult, 'hatch'), 2), explicitDemandResult);

const zeroDemand = structuredClone(explicitDemand);
zeroDemand.boundaries[1] = { material: 'Food', minExport: 0, exportOnly: true };
const zeroDemandResult = solveIntMinMax(zeroDemand);
check('明确填写零需求不会被上游供给重新启动', certified(zeroDemandResult)
  && near(scale(zeroDemandResult, 'hatch'), 0), zeroDemandResult);

const capacityOnly = line(true, false);
capacityOnly.drivers[2].capCount = 1;
const capacityResult = solveIntMinMax(capacityOnly);
check('只有容量上限不算原始驱动，仍可继承有限供给', certified(capacityResult)
  && near(scale(capacityResult, 'hatch'), 5), capacityResult);

const explicitBoth: Graph = {
  drivers: [line(false, false).drivers[1]],
  boundaries: [
    { material: 'Rock', maxImport: 720, maximizeImport: true, importOnly: true },
    { material: 'Food', minExport: 1000, exportOnly: true },
  ],
};
const explicitBothResult = solveIntMinMax(explicitBoth);
check('用户在同一区域明确填写供给与需求时，两项仍同时生效', certified(explicitBothResult)
  && near(scale(explicitBothResult, 'hatch'), 5), explicitBothResult);

const shared: Graph = {
  drivers: [
    { id: 'source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 100 } }] },
    { id: 'anchored-route', recipes: [{ id: 'route', rates: { A: -3, B: 1 } }] },
    { id: 'demand', fixedCount: 1, recipes: [{ id: 'demand', rates: { B: -2 } }] },
    { id: 'unanchored-route', recipes: [{ id: 'route', rates: { A: -1, C: 1 } }] },
  ],
  boundaries: [breakpoint('A'), { material: 'B', exportOnly: true }, { material: 'C', exportOnly: true }],
};
const sharedResult = solveIntMinMax(shared);
check('共享供给先满足有驱动区域的 6，再由无驱动区域使用 94，不复制资源', certified(sharedResult)
  && near(scale(sharedResult, 'anchored-route'), 2)
  && near(scale(sharedResult, 'unanchored-route'), 94)
  && near(external(sharedResult, 'A'), 0), sharedResult);

const state = () => useStore.getState();
state().resetCanvas(); state().setAutoSolve(false);
const material = (id: string) => state().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === id)!.id;
const processNode = (id: string) => state().nodes.find((node) => node.data.kind === 'process' && node.data.processId === id)!.id;
const hatch = state().addProcessNode('c:HatchHard:IgneousRock', { x: 800, y: 0 });
state().setCritterConfig(hatch, {
  happinessMode: 'fixed', tame: true, fed: true, happiness: 4, rancherHusbandry: 20,
  replenish: 'adult', foodIds: ['IgneousRock'], happyMods: { groomed: true },
});
const rock = material('IgneousRock');
state().addSourceProcess(rock, 't:Magma>IgneousRock');
state().setTransitionConfig(processNode('t:Magma>IgneousRock'), { heatMode: 'ignore' });
state().addSourceProcess(material('Magma'), 'g:big_volcano');
const volcano = processNode('g:big_volcano');
state().setGeyserConfig(volcano, { mode: 'quick', activeAvgGs: 2000, yearPct: 0.6 });
state().setProcessCount(volcano, 1);
state().addEggConversion(material('HatchHardEgg'), 'cull:HatchHardEgg');
state().addDestProcess(material('Meat'), 'cr:CookingStation_I_Meat_O_CookedMeat');
state().addDestProcess(material('CookedMeat'), 'd:standard');
const diner = processNode('d:standard');
state().setProcessFoods(diner, ['CookedMeat']);
const foodNodes = state().nodes.filter((node) => node.data.kind === 'material' && node.data.materialId === 'CookedMeat');
for (const node of foodNodes.slice(1)) state().mergeMaterialNodes(foodNodes[0].id, node.id);
state().setProcessCount(diner, 1);
state().setExternalPort(rock, { mode: 'balance', dir: 'out' });
state().calculateNow();
const snapshot = { nodes: structuredClone(state().nodes), edges: structuredClone(state().edges) };
for (const reversed of [false, true]) {
  const input = structuredClone(snapshot);
  if (reversed) { input.nodes.reverse(); input.edges.reverse(); }
  const before = structuredClone(input);
  const result = solveGraph(input.nodes, input.edges);
  const net = (id: string) => result.balance.find((entry) => entry.materialId === id)?.net ?? 0;
  check(`真实火山链${reversed ? '逆序' : '正序'}：1 人只需 2 只哈奇，多余岩石留在断点，蛋默认全部处理后多余食物留在末端`,
    result.solveTrace.status === 'determined' && result.solveTrace.verification?.complete === true
    && near(result.solveTrace.processes[hatch]?.actualScale, 2)
    && near(net('IgneousRock') * 0.6, 440)
    && near(net('Magma'), 0)
    && near(net('HatchHardEgg'), 0)
    && flowDisplayValue('CookedMeat', net('CookedMeat')) > 0
    && isDeepStrictEqual(input, before), { count: result.solveTrace.processes[hatch], balance: result.balance });
  const repeated = solveGraph(result.nodes, result.edges);
  const repeatedHatch = repeated.nodes.find((node) => node.id === hatch)?.data;
  check('重复求解不把自动回填值当成新的固定条件', repeated.solveTrace.verification?.complete === true
    && near(repeated.solveTrace.processes[hatch]?.actualScale, 2)
    && repeatedHatch?.kind === 'process' && repeatedHatch.pinned !== true);
}

if (failures > 0) process.exit(1);
console.log('\n平衡断点原始驱动优先回归全部通过 ✅');
