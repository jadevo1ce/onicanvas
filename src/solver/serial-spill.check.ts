// 串行余量推进只约束自动排放的位置，不给用户同优路线排序，也不关闭新副产物出口。
import { isDeepStrictEqual } from 'node:util';
import { solveIntMinMax, solveMinMax, type Boundary, type Graph, type SolveResult } from '@engine-test/linsolve';
import { serialSpillObjectives } from '@engine-test/serial-spill';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const scaleOf = (result: SolveResult, driver: string) => result.scales
  .filter((scale) => scale.driver === driver)
  .reduce((sum, scale) => sum + scale.value, 0);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material);
const edgeOf = (result: SolveResult, driver: string, material: string) => result.edges
  .find((edge) => edge.driver === driver && edge.material === material);
const spill = (material: string): Boundary => ({
  material, exportOnly: true, directionOrigin: 'solver', exportPriority: 1, penalty: 0.01,
});
const breakpoint = (material: string): Boundary => ({
  material, balanceBreakpoint: true, exportOnly: true, directionOrigin: 'user', exportPriority: 1,
});
const reverseGraph = (graph: Graph): Graph => ({
  ...graph,
  drivers: [...graph.drivers].reverse().map((driver) => ({ ...driver, recipes: [...driver.recipes].reverse() })),
  boundaries: [...graph.boundaries].reverse(),
});
const renamed = (name: string) => `renamed:${[...name].reverse().join('')}`;
const renameRecord = <T>(record: Record<string, T>): Record<string, T> => Object.fromEntries(
  Object.entries(record).map(([key, value]) => [renamed(key), value]),
);
const renameGraph = (graph: Graph): Graph => ({
  drivers: graph.drivers.map((driver) => ({
    ...driver,
    id: renamed(driver.id),
    edgePriority: driver.edgePriority && renameRecord(driver.edgePriority),
    recipes: driver.recipes.map((recipe) => ({
      ...recipe,
      id: renamed(recipe.id),
      rates: renameRecord(recipe.rates),
      materialFlows: recipe.materialFlows && renameRecord(recipe.materialFlows),
    })),
  })),
  boundaries: graph.boundaries.map((boundary) => ({ ...boundary, material: renamed(boundary.material) })),
});
const variants = (graph: Graph) => [
  { label: '正序', graph, nameOf: (name: string) => name },
  { label: '逆序', graph: reverseGraph(graph), nameOf: (name: string) => name },
  { label: '逆序并更名', graph: renameGraph(reverseGraph(graph)), nameOf: renamed },
];
const serialGraph = (suffix = '', rate = 40): Graph => ({
  drivers: [
    { id: `Source${suffix}`, fixedCount: 1, recipes: [{ id: 'source', rates: { [`Raw${suffix}`]: 3 * rate, Marker: 1 } }] },
    { id: `Cook${suffix}`, recipes: [{ id: 'cook', rates: { [`Raw${suffix}`]: -rate, [`Cooked${suffix}`]: rate } }] },
    { id: `Demand${suffix}`, fixedCount: 1, recipes: [{ id: 'demand', rates: { [`Cooked${suffix}`]: -2 * rate } }] },
  ],
  boundaries: [spill(`Raw${suffix}`), spill(`Cooked${suffix}`), breakpoint('Marker')],
});
const changedCook = (patch: Partial<Graph['drivers'][number]>): Graph => {
  const graph = serialGraph();
  graph.drivers = graph.drivers.map((driver) => driver.id === 'Cook' ? { ...driver, ...patch } : driver);
  return graph;
};

const source = serialGraph();
const original = structuredClone(source);
const preference = serialSpillObjectives(source);
check('唯一串行加工仅返回上游自动余量的独立零目标',
  preference.length === 1
    && preference[0].driverId === 'Cook'
    && preference[0].upstream === 'Raw'
    && preference[0].downstream === 'Cooked'
    && preference[0].coefficients.size === 1
    && near(preference[0].coefficients.get('Raw'), 1 / 40),
  preference.map((entry) => ({ ...entry, coefficients: [...entry.coefficients] })));
check('候选分析不改写边界、配方或原有固定值', isDeepStrictEqual(source, original));

for (const [label, patch] of [
  ['容量', { capCount: 2.5 }],
  ['固定规模', { fixedCount: 2.5 }],
  ['离散过程', { discrete: true }],
  ['用户边优先级', { edgePriority: { Raw: 9 } }],
  ['用户配方优先级', { recipes: [{ id: 'cook', rates: { Raw: -40, Cooked: 40 }, priority: 5 }] }],
  ['额外原料', { recipes: [{ id: 'cook', rates: { Raw: -40, Fuel: -1, Cooked: 40 } }] }],
  ['副产物', { recipes: [{ id: 'cook', rates: { Raw: -40, Cooked: 40, Support: 0.01 } }] }],
  ['同驱动配方选择', { recipes: [
    { id: 'cook-a', rates: { Raw: -40, Cooked: 40 } },
    { id: 'cook-b', rates: { Raw: -40, Cooked: 40 } },
  ] }],
  ['净零但仍进出催化材料', { recipes: [{
    id: 'cook', rates: { Raw: -40, Cooked: 40 },
    materialFlows: { Catalyst: { input: 1, output: 1 } },
  }] }],
] satisfies Array<[string, Partial<Graph['drivers'][number]>]>) {
  check(`${label}不参与自动串行排名`, serialSpillObjectives(changedCook(patch)).length === 0);
}

for (const [label, boundary] of [
  ['用户输出口', { ...spill('Raw'), directionOrigin: 'user' as const }],
  ['显式平衡断点', breakpoint('Raw')],
  ['不同排放成本', { ...spill('Raw'), penalty: 2 }],
  ['显式输出数量', { ...spill('Raw'), minExport: 1 }],
  ['缺省输出优先级仍为5', { ...spill('Raw'), exportPriority: undefined }],
] as const) {
  const graph = serialGraph();
  graph.boundaries[0] = boundary;
  check(`${label}不被串行推进覆盖`, serialSpillObjectives(graph).length === 0);
}

const duplicateBoundary = serialGraph();
duplicateBoundary.boundaries.unshift({ material: 'Raw', exportOnly: true, directionOrigin: 'user' });
check('同材首个显式边界不能被后面的自动口覆盖', serialSpillObjectives(duplicateBoundary).length === 0);

const parallel = serialGraph();
parallel.drivers.push({ id: 'Alternative', recipes: [{ id: 'alternative', rates: { Raw: -40, Cooked: 40 } }] });
check('同优并行加工不按驱动或数组顺序排名',
  serialSpillObjectives(parallel).length === 0 && serialSpillObjectives(reverseGraph(parallel)).length === 0);

const competingInput = serialGraph();
competingInput.drivers.push({ id: 'AlternativeSource', recipes: [{ id: 'source', rates: { Raw: 40 } }] });
check('多个来源的汇合点不属于唯一串行链', serialSpillObjectives(competingInput).length === 0);

const prioritizedNeighbor = serialGraph();
prioritizedNeighbor.drivers[2].edgePriority = { Cooked: 9 };
check('相邻用户消费者的优先级也不被自动排名覆盖', serialSpillObjectives(prioritizedNeighbor).length === 0);

const viaPool = serialGraph();
viaPool.drivers[0].id = 'Source:pool';
check('隐藏物流驱动隔断串行链，不能重排池供需', serialSpillObjectives(viaPool).length === 0);
const poolMaterial = serialGraph();
poolMaterial.drivers.forEach((driver) => driver.recipes.forEach((recipe) => {
  if (recipe.rates.Raw != null) {
    recipe.rates['pool:Raw'] = recipe.rates.Raw;
    delete recipe.rates.Raw;
  }
}));
poolMaterial.boundaries[0] = spill('pool:Raw');
check('合成池材料不能被自动余量排序穿过', serialSpillObjectives(poolMaterial).length === 0);

const cycle: Graph = {
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 1 } }] },
    { id: 'AB', recipes: [{ id: 'ab', rates: { A: -1, B: 1 } }] },
    { id: 'BC', recipes: [{ id: 'bc', rates: { B: -1, C: 1 } }] },
    { id: 'CA', recipes: [{ id: 'ca', rates: { C: -1, A: 1 } }] },
  ],
  boundaries: [spill('A'), spill('B'), spill('C')],
};
check('完整依赖SCC内不排序，即使局部B→C看起来没有分叉',
  serialSpillObjectives(cycle).length === 0 && serialSpillObjectives(reverseGraph(cycle)).length === 0);

const firstChain = serialGraph(':small', 0.04);
const secondChain = serialGraph(':large', 40000);
const independent: Graph = {
  drivers: [...firstChain.drivers, ...secondChain.drivers],
  boundaries: [
    ...firstChain.boundaries,
    ...secondChain.boundaries.filter((boundary) => boundary.material !== 'Marker'),
  ],
};
const objectives = serialSpillObjectives(independent);
const targets = (graph: Graph) => serialSpillObjectives(graph).map((entry) => entry.upstream).sort();
check('不同量纲或尺度的链保留各自零目标，不合成跨链加权交易',
  objectives.length === 2
    && objectives.every((entry) => entry.coefficients.size === 1)
    && near(objectives.find((entry) => entry.upstream === 'Raw:small')?.coefficients.get('Raw:small'), 25)
    && near(objectives.find((entry) => entry.upstream === 'Raw:large')?.coefficients.get('Raw:large'), 1 / 40000)
    && isDeepStrictEqual(targets(independent), targets(reverseGraph(independent))));

// 以下直接走求解核心，避免只验证候选枚举而没有约束实际发布行为。
for (const { label, graph, nameOf } of variants(source)) {
  const settled = solveMinMax(graph, { settleBalanceBreakpoints: true });
  check(`${label}剪开的断点把唯一加工链推进到底，盈余保留在熟料端`,
    settled.status === 'determined'
      && near(scaleOf(settled, nameOf('Cook')), 3)
      && near(externalOf(settled, nameOf('Raw'))?.value, 0)
      && near(externalOf(settled, nameOf('Cooked'))?.value, -40),
    settled);
}
const fromModeling = solveMinMax(source);
check('默认求解从建模开始剪开断点，与旧显式结算参数含义一致',
  fromModeling.status === 'determined'
    && near(scaleOf(fromModeling, 'Cook'), 3)
    && isDeepStrictEqual(fromModeling, solveMinMax(source, { settleBalanceBreakpoints: true })),
  fromModeling);
const noBreakpoint: Graph = {
  ...source,
  boundaries: source.boundaries.map((boundary) => ({ ...boundary, balanceBreakpoint: undefined })),
};
check('无显式断点时不启用新的串行规则',
  isDeepStrictEqual(solveMinMax(noBreakpoint), solveMinMax(noBreakpoint, { settleBalanceBreakpoints: true })));
for (const { label, graph, nameOf } of variants(parallel)) {
  const result = solveMinMax(graph, { settleBalanceBreakpoints: true });
  const routes = result.scales.filter((scale) => scale.driver === nameOf('Cook') || scale.driver === nameOf('Alternative'));
  check(`${label}相同优先级的两条真实路线继续保持欠定`,
    result.status === 'underdetermined'
      && routes.length === 2 && routes.every((scale) => !scale.determined)
      && ['Cook', 'Alternative'].every((driver) => {
        const edge = edgeOf(result, nameOf(driver), nameOf('Cooked'));
        return near(edge?.range?.min, 0) && near(edge?.range?.max, 120);
      }),
    result);
}

for (const capCount of [2.5, 3.5]) {
  const result = solveMinMax(changedCook({ capCount }), { settleBalanceBreakpoints: true });
  const cooked = edgeOf(result, 'Cook', 'Cooked');
  check(`显式容量${capCount}仍被动封顶，不因断点变成主动满负荷`,
    result.status === 'underdetermined'
      && near(scaleOf(result, 'Cook'), 2)
      && near(cooked?.range?.min, 80)
      && near(cooked?.range?.max, 40 * Math.min(3, capCount)),
    result);
}
const extraInput = changedCook({ recipes: [{ id: 'cook', rates: { Raw: -40, Fuel: -1, Cooked: 40 } }] });
extraInput.boundaries.push({ material: 'Fuel', importOnly: true, directionOrigin: 'user', penaltyIn: 0.01 });
const extraInputResult = solveMinMax(extraInput, { settleBalanceBreakpoints: true });
check('有额外原料成本的加工保留按需规模，不为推进余量增加进口',
  extraInputResult.status === 'determined'
    && near(scaleOf(extraInputResult, 'Cook'), 2)
    && near(externalOf(extraInputResult, 'Fuel')?.value, 2)
    && near(externalOf(extraInputResult, 'Raw')?.value, -40),
  extraInputResult);

// 两个分配器必须合计用掉封闭资源3；两条1→2加工各需0.5。
// 既有去处目标令上游余量合计2，单侧余量都可为0，却不能同时为0。
// 联合推进失败必须保留这个真实最优面，不能按枚举顺序把其中一侧锁0。
const conflictingTargets: Graph = {
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { Resource: 3, Marker: 1 } }] },
    ...(['A', 'C'] as const).flatMap((upstream, index) => {
      const downstream = index === 0 ? 'B' : 'D';
      return [
        { id: `Allocate${upstream}`, recipes: [{ id: 'allocate', rates: { Resource: -1, [upstream]: 1 } }] },
        { id: `Convert${upstream}`, recipes: [{ id: 'convert', rates: { [upstream]: -1, [downstream]: 2 } }] },
        { id: `Demand${upstream}`, fixedCount: 1, recipes: [{ id: 'demand', rates: { [downstream]: -1 } }] },
      ];
    }),
  ],
  boundaries: ['A', 'B', 'C', 'D'].map(spill).concat(breakpoint('Marker')),
};
for (const { label, graph, nameOf } of variants(conflictingTargets)) {
  const result = solveMinMax(graph, { settleBalanceBreakpoints: true });
  const surplus = ['A', 'C'].map((material) => externalOf(result, nameOf(material)));
  const allocations = ['AllocateA', 'AllocateC'].map((driver) => edgeOf(result, nameOf(driver), nameOf('Resource')));
  check(`${label}共同冲突的零目标不选赢家，两条真实分配路线仍然欠定`,
    serialSpillObjectives(graph).length === 2
      && result.status === 'underdetermined'
      && result.verification?.complete === true
      && surplus.every((value) => value && !value.determined
        && near(value.range?.min, -2) && near(value.range?.max, 0))
      && near((surplus[0]?.value ?? NaN) + (surplus[1]?.value ?? NaN), -2)
      && allocations.every((edge) => edge && !edge.determined
        && near(edge.range?.min, 0.5) && near(edge.range?.max, 2.5))
      && near(scaleOf(result, nameOf('ConvertA')), 0.5)
      && near(scaleOf(result, nameOf('ConvertC')), 0.5),
    result);
}

// C 的容量没有绑定当前解，却让它退出串行候选。此时也不能只锁 A：
// 那会通过少生产 A、多生产 C 来归零，而不是提高 ConvertA 的加工量。
const asymmetricTargets: Graph = {
  ...conflictingTargets,
  drivers: conflictingTargets.drivers.map((driver) => (
    driver.id === 'ConvertC' ? { ...driver, capCount: 1 } : driver
  )),
};
for (const { label, graph, nameOf } of variants(asymmetricTargets)) {
  const result = solveMinMax(graph, { settleBalanceBreakpoints: true });
  check(`${label}另一条链因容量退出候选时，也不能借串行推进重分上游同优资源`,
    result.status === 'underdetermined'
      && ['A', 'C'].every((material) => {
        const external = externalOf(result, nameOf(material));
        return external && !external.determined
          && near(external.range?.min, -2) && near(external.range?.max, 0);
      })
      && near(scaleOf(result, nameOf('ConvertA')), 0.5)
      && near(scaleOf(result, nameOf('ConvertC')), 0.5),
    result);
}

// 连图时 Converter=9 恰好够六株；拆 Feed 后应该推进至10，同时新开 Support=0.01。
// 多输出不能被串行规则硬编码，更不能为了沿用旧计划而关闭这个新副产物余量口。
const newCoproduct: Graph = {
  drivers: [
    { id: 'Anchor', fixedCount: 1, recipes: [{ id: 'anchor', rates: { Token: 10, Support: -0.09 } }] },
    { id: 'Converter', recipes: [{ id: 'converter', rates: { Token: -1, Feed: 4, Support: 0.01 } }] },
    { id: 'Plant', fixedCount: 6, discrete: true, recipes: [{ id: 'plant', rates: { Feed: -6, Crop: 1 } }] },
  ],
  boundaries: [breakpoint('Feed'), { material: 'Crop' }],
};
const beforeCut = solveIntMinMax({
  ...newCoproduct,
  boundaries: newCoproduct.boundaries.map((boundary) => ({ ...boundary, balanceBreakpoint: undefined })),
});
const afterCut = solveIntMinMax(newCoproduct);
check('多输出结算仍可从9推进到10，并保留新增0.01副产物余量',
  near(scaleOf(beforeCut, 'Converter'), 9)
    && afterCut.status === 'determined'
    && near(scaleOf(afterCut, 'Converter'), 10)
    && near(scaleOf(afterCut, 'Plant'), 6)
    && near(externalOf(afterCut, 'Support')?.value, -0.01),
  { beforeCut, afterCut });

if (failures > 0) throw new Error(`${failures} serial spill checks failed`);
console.log('\n串行余量推进回归全部通过 ✅');
