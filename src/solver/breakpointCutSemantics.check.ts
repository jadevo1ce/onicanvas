// 平衡断点统一为从建模开始剪开供需两侧：传递有限供给、保留真实需求，最后结算净额。
// 使用真实霸王鹦夹具和公开求解入口；不依赖内部的拆图或驱动量传递实现。
import { isDeepStrictEqual } from 'node:util';
import type { Edge, Node } from '@xyflow/react';
import { flowToGsWithSource } from '../data/flowSource';
import { solveGraph, type SolveGraphResult } from '../store';
import type { AppNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';
import fixture from './fixtures/balance-breakpoint-brine-ice.canvas.json';

type Canvas = { nodes: Node<AppNodeData>[]; edges: Edge[] };
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-7) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const kg = (flow: number | undefined) => flow == null ? undefined : flow * 0.6;
const scale = (result: SolveGraphResult, id: string) => result.solveTrace.processes[id]?.actualScale;
const edgeFlow = (result: SolveGraphResult, id: string) => result.solveTrace.edges[id]?.value;
const net = (result: SolveGraphResult, id: string) => result.balance.find((entry) => entry.nodeId === id)?.net ?? 0;
const settled = (result: SolveGraphResult) => result.solveTrace.status === 'determined'
  && result.solveTrace.verification?.complete === true
  && result.solveIncomplete == null && result.conflict == null;
const summary = (result: SolveGraphResult) => ({
  status: result.solveTrace.status,
  plants: scale(result, 'dew-dripper'),
  nursery: scale(result, 'nursery'),
  press: scale(result, 'milk-press'),
  brineNet: kg(net(result, 'brine-ice')),
  milkNet: kg(net(result, 'milk')),
  dewNet: kg(net(result, 'dew')),
  incomplete: result.solveIncomplete,
  verification: result.solveTrace.verification,
  conflict: result.conflict,
});
const expectedNursery = 8.917948717948716;
const expectedBrineSupplyKg = 70.07179487179488;
const brineKgPerPlant = 10; // Unified catalog planning precision, before plant scaling.

// 求解可以回填自动运行量，但不能增加持久化节点、改连线或改用户配置。
const sourceFacts = (canvas: Canvas) => ({
  nodes: canvas.nodes.map((node) => {
    if (node.data.kind === 'material') return { id: node.id, ...node.data };
    const data = node.data as ProcessNodeData;
    return {
      id: node.id, kind: data.kind, processId: data.processId, recipeIds: data.recipeIds,
      pinned: data.pinned === true, count: data.pinned ? data.count : undefined,
      mode: data.mode, plant: data.plant, critter: data.critter,
    };
  }).sort((left, right) => left.id.localeCompare(right.id)),
  edges: canvas.edges.map(({ id, source, target }) => ({ id, source, target }))
    .sort((left, right) => left.id.localeCompare(right.id)),
});
const raptorCanvas = (milkBreakpoint: boolean, reversed = false): Canvas => {
  const canvas = structuredClone(fixture) as unknown as Canvas;
  if (milkBreakpoint) {
    const milk = canvas.nodes.find((node) => node.id === 'milk')!;
    milk.data = { ...milk.data, externalPort: { mode: 'balance', dir: 'out' } } as MaterialNodeData;
  }
  if (reversed) {
    canvas.nodes.reverse();
    canvas.edges.reverse();
  }
  return canvas;
};

for (const milkBreakpoint of [false, true]) {
  for (const reversed of [false, true]) {
    const label = `${milkBreakpoint ? '浓盐冰＋咸乳双断点' : '仅浓盐冰断点'}${reversed ? '逆序' : '正序'}`;
    const canvas = raptorCanvas(milkBreakpoint, reversed);
    const original = structuredClone(canvas);
    const result = solveGraph(canvas.nodes, canvas.edges);
    const expectedPlants = milkBreakpoint ? 7 : 1;
    check(`${label}从剪开后的驱动关系选 ${expectedPlants} 株，不沿用旧连图整数方案`,
      settled(result)
        && near(scale(result, 'mother'), 1)
        && near(scale(result, 'dew-dripper'), expectedPlants),
      summary(result));
    check(`${label}蛋全部推动育幼，生产 70.0717949 kg/周期浓盐冰`,
      near(scale(result, 'nursery'), expectedNursery)
        && near(net(result, 'egg'), 0)
        && near(kg((edgeFlow(result, 'mother-to-brine-ice') ?? NaN)
          + (edgeFlow(result, 'nursery-to-brine-ice') ?? NaN)), expectedBrineSupplyKg),
      summary(result));
    check(`${label}浓盐冰只扣除实际消耗，不把内部交接当成图外补入`,
      near(kg(edgeFlow(result, 'brine-ice-to-dew-dripper')), expectedPlants * brineKgPerPlant)
        && near(kg(net(result, 'brine-ice')), expectedBrineSupplyKg - expectedPlants * brineKgPerPlant)
        && result.balance.every((entry) => entry.net >= -1e-7),
      result.balance);
    check(`${label}露珠继续压成 ${expectedPlants * 5} kg 咸乳，母兽需求仍保留`,
      near(kg(edgeFlow(result, 'milk-press-to-milk')), expectedPlants * 5)
        && near(kg(edgeFlow(result, 'milk-to-mother')), 5)
        && near(kg(net(result, 'milk')), milkBreakpoint ? 30 : 0)
        && near(net(result, 'dew'), 0),
      summary(result));
    check(`${label}不改源图、不持久化拆口或临时固定值`,
      isDeepStrictEqual(canvas, original)
        && isDeepStrictEqual(sourceFacts(original), sourceFacts(result))
        && (result.nodes.find((node) => node.id === 'dew-dripper')?.data as ProcessNodeData).pinned !== true,
      { before: sourceFacts(original), after: sourceFacts(result) });
    const repeated = solveGraph(result.nodes, result.edges);
    check(`${label}再次计算不把已回填数量当成新驱动`,
      settled(repeated)
        && near(scale(repeated, 'dew-dripper'), expectedPlants)
        && near(scale(repeated, 'nursery'), expectedNursery)
        && near(net(repeated, 'brine-ice'), net(result, 'brine-ice'))
        && near(net(repeated, 'milk'), net(result, 'milk'))
        && isDeepStrictEqual(sourceFacts(original), sourceFacts(repeated)),
      summary(repeated));
  }
}

// 手动填两端与跨断点得到的有限供给/需求使用同一含义。端点数值为 kg/周期，
// 不把输入上限变成必须恰好吃满的等式，也不把输出下限变成产量上限。
for (const inputKg of [70.07, expectedBrineSupplyKg]) {
for (const withSource of [false, true]) {
  const canvas = raptorCanvas(false);
  const keep = new Set(['brine-ice', 'dew-dripper', 'dew', 'milk-press', 'milk']);
  canvas.nodes = canvas.nodes.filter((node) => keep.has(node.id));
  canvas.edges = canvas.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target));
  for (const [id, materialId, amount] of [['brine-ice', 'BrineIce', -inputKg], ['milk', 'Milk', 5]] as const) {
    const input = flowToGsWithSource(materialId, amount);
    const node = canvas.nodes.find((candidate) => candidate.id === id)!;
    node.data = {
      ...node.data,
      externalPort: { mode: 'pin', value: input.value, ...(withSource ? { source: input.source } : {}) },
    } as MaterialNodeData;
  }
  const original = structuredClone(canvas);
  const manual = solveGraph(canvas.nodes, canvas.edges);
  const derived = solveGraph(raptorCanvas(true).nodes, raptorCanvas(true).edges);
  const label = `手动${inputKg}供给＋5需求${withSource ? '保留原单位来源' : '兼容旧浮点值'}`;
  check(`${label}完整认证 7 株与 35 kg 咸乳，不因两端固定而待求`,
    settled(manual)
      && near(scale(manual, 'dew-dripper'), 7)
      && near(kg(edgeFlow(manual, 'brine-ice-to-dew-dripper')), 7 * brineKgPerPlant)
      && near(kg(edgeFlow(manual, 'milk-press-to-milk')), 35)
      && near(kg(net(manual, 'brine-ice')), inputKg - 7 * brineKgPerPlant)
      && near(kg(net(manual, 'milk')), 30),
    summary(manual));
  check(`${label}与双断点加工区采用相同实际规模和供需含义`,
    settled(manual) && settled(derived)
      && near(scale(manual, 'dew-dripper'), scale(derived, 'dew-dripper') ?? NaN)
      && near(scale(manual, 'milk-press'), scale(derived, 'milk-press') ?? NaN)
      && near(edgeFlow(manual, 'milk-press-to-milk'), edgeFlow(derived, 'milk-press-to-milk') ?? NaN)
      && isDeepStrictEqual(canvas, original)
      && isDeepStrictEqual(sourceFacts(original), sourceFacts(manual)),
    { manual: summary(manual), derived: summary(derived) });
}
}

const coreScale = (result: SolveResult, id: string) => result.scales
  .filter((entry) => entry.driver === id).reduce((sum, entry) => sum + entry.value, 0);
const coreExternal = (result: SolveResult, id: string) => result.externals.find((entry) => entry.material === id);

// 区域已有真实输出需求时由自身需求驱动；外区供给保留守恒约束，不额外扩大产量。
for (const [demand, capacity, expectedScale] of [[5, undefined, 5], [5, 6, 5], [12, undefined, undefined]] as const) {
  const graph: Graph = {
    drivers: [
      { id: 'source', fixedCount: 1, recipes: [{ id: 'supply', rates: { A: 10 } }] },
      { id: 'convert', ...(capacity == null ? {} : { capCount: capacity }), recipes: [{ id: 'convert', rates: { A: -1, B: 1 } }] },
    ],
    boundaries: [
      { material: 'A', balanceBreakpoint: true, exportOnly: true, exportPriority: 1 },
      { material: 'B', minExport: demand, exportOnly: true },
    ],
  };
  const result = solveIntMinMax(graph);
  if (expectedScale == null) {
    check('外区供给10而真实需求12时严格冲突，不能忽略需求或自动补入', result.status === 'conflict', result);
  } else {
    check(`外区供给10、原始输出需求5${capacity == null ? '' : '、容量6'}按自身需求生产5`,
      result.status === 'determined'
        && result.verification?.complete === true
        && near(coreScale(result, 'convert'), expectedScale)
        && near(coreExternal(result, 'A')?.value, expectedScale - 10)
        && near(coreExternal(result, 'B')?.value, -expectedScale),
      result);
  }
}

// 多个加工区共享同一断点的10单位供给，不能给每个区各复制一份10。
for (const demandC of [4, 6]) {
  const graph: Graph = {
    drivers: [
      { id: 'source', fixedCount: 1, recipes: [{ id: 'supply', rates: { A: 10 } }] },
      { id: 'make-B', recipes: [{ id: 'B', rates: { A: -1, B: 1 } }] },
      { id: 'make-C', edgePriority: { A: 9 }, recipes: [{ id: 'C', rates: { A: -1, C: 1 } }] },
    ],
    boundaries: [
      { material: 'A', balanceBreakpoint: true, exportOnly: true, exportPriority: 1 },
      { material: 'B', minExport: 6, exportOnly: true },
      { material: 'C', minExport: demandC, exportOnly: true },
    ],
  };
  const result = solveIntMinMax(graph);
  check(demandC === 4
    ? '共享供给10先满足B的真实需求6，再向高优先级C分配4'
    : '共享供给10不能同时满足两个区域各6的需求',
  demandC === 4
    ? result.status === 'determined'
      && near(coreScale(result, 'make-B'), 6) && near(coreScale(result, 'make-C'), 4)
      && near(coreExternal(result, 'A')?.value, 0)
    : result.status === 'conflict', result);
}

// 上游总规模固定不代表每种物质供给确定。两种配方等价时，不得把 simplex
// 当前顶点上的10/0作为两份固定供给传下去，伪造下游确定值。
const uncertainSupply: Graph = {
  drivers: [
    { id: 'source', fixedCount: 10, recipes: [{ id: 'A', rates: { A: 1 } }, { id: 'B', rates: { B: 1 } }] },
    { id: 'use-A', recipes: [{ id: 'A', rates: { A: -1, ProductA: 1 } }] },
    { id: 'use-B', recipes: [{ id: 'B', rates: { B: -1, ProductB: 1 } }] },
  ],
  boundaries: [
    { material: 'A', balanceBreakpoint: true, exportOnly: true, exportPriority: 1 },
    { material: 'B', balanceBreakpoint: true, exportOnly: true, exportPriority: 1 },
    { material: 'ProductA', exportOnly: true },
    { material: 'ProductB', exportOnly: true },
  ],
};
for (const reversed of [false, true]) {
  const graph = structuredClone(uncertainSupply);
  if (reversed) {
    graph.drivers.reverse();
    graph.boundaries.reverse();
    graph.drivers.forEach((driver) => driver.recipes.reverse());
  }
  const original = structuredClone(graph);
  const result = solveIntMinMax(graph);
  check(`上游配方供给待定时下游仍保留完整范围${reversed ? '（逆序）' : ''}`,
    result.status === 'underdetermined'
      && ['use-A', 'use-B'].every((id) => {
        const entry = result.scales.find((candidate) => candidate.driver === id);
        return entry?.determined === false && near(entry.range?.min, 0) && near(entry.range?.max, 10);
      })
      && near(coreScale(result, 'use-A') + coreScale(result, 'use-B'), 10)
      && isDeepStrictEqual(graph, original),
    result);
}

if (failures > 0) process.exit(1);
console.log('\n平衡断点统一剪开语义检查全部通过 ✅');
