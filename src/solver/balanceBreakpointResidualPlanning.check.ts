// 平衡断点余量规划的匿名核心语义：先认证满足刚需的整数来源，再在不扩大来源的
// 前提下，将该来源留下的有限资源继续加工到第一个显式末端断点。
import { isDeepStrictEqual } from 'node:util';
import { solveIntMinMax, type Boundary, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-7) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const scaleOf = (result: SolveResult, driver: string) => result.scales
  .filter((entry) => entry.driver === driver).reduce((sum, entry) => sum + entry.value, 0);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((entry) => entry.material === material)?.value ?? 0;
const certified = (result: SolveResult) => result.status === 'determined'
  && result.verification?.complete === true && result.integerSearch?.complete === true;
const summary = (result: SolveResult) => ({
  status: result.status,
  source: scaleOf(result, 'Source'),
  process: scaleOf(result, 'Process'),
  stock: externalOf(result, 'Stock'),
  returned: externalOf(result, 'Return'),
  extra: externalOf(result, 'Extra'),
  verification: result.verification,
  integerSearch: result.integerSearch,
  conflict: result.conflict,
});
const breakpoint = (material: string): Boundary => ({
  material, balanceBreakpoint: true, exportOnly: true, directionOrigin: 'user',
});

/**
 * 每份 Source 产出 Stock=60、需要 Return=5；Process 每份消耗 Stock=15、产出
 * Return=20。连续闭合时 Process=Source/4，因此固定刚需 Stock=165.375 给出
 * Source=165.375/(60-15/4)=2.94。整数 Source=3 时，至少一份 Process 会令 Stock
 * 短缺 0.375，故两者必须进位到 Source=4、Process=1。由此留下的有限 Stock
 * 可将 Process 推到 4，但不能反向把 Source 推到 5；只有 Stock 断点时，Return
 * 仍闭合，所以 Process 保持 1。
 */
const residualGraph = (
  stockBreakpoint: boolean,
  returnBreakpoint: boolean,
  extra?: 'one' | 'half',
): Graph => ({
  drivers: [
    { id: 'Source', discrete: true, recipes: [{
      id: 'source', rates: { Stock: 60, Return: -5 },
    }] },
    { id: 'Need', fixedCount: 1, recipes: [{
      id: 'need', rates: { Stock: -165.375, Service: 1 },
    }] },
    ...(extra ? [{ id: 'ExtraSource', fixedCount: 1, recipes: [{
      id: 'extra', rates: { Extra: extra === 'one' ? 1 : 0.5 },
    }] }] : []),
    { id: 'Process', discrete: true, recipes: [{
      id: 'process', rates: {
        Stock: -15,
        ...(extra ? { Extra: -1 } : {}),
        Return: 20,
      },
    }] },
  ],
  boundaries: [
    { material: 'Service', exportOnly: true },
    ...(stockBreakpoint ? [breakpoint('Stock')] : []),
    ...(returnBreakpoint ? [breakpoint('Return')] : []),
    ...(extra === 'half' ? [{ material: 'Extra', exportOnly: true }] : []),
  ],
});
const residualGraphWithProtectedContinuousBranch = (): Graph => {
  const graph = residualGraph(true, true);
  const need = graph.drivers.find((driver) => driver.id === 'Need')!;
  need.recipes[0].rates.Stock = -134.375;
  graph.drivers.splice(2, 0, {
    id: 'Protected',
    discrete: false,
    recipes: [{ id: 'protected', rates: { Stock: -1, Duty: 1 } }],
  });
  graph.boundaries.push({ material: 'Duty', minExport: 31, exportOnly: true });
  return graph;
};
const cappedTerminalGraph = (): Graph => ({
  drivers: [
    {
      id: 'FiniteSource',
      discrete: true,
      recipes: [{ id: 'source', rates: { Source: 60 } }],
    },
    {
      id: 'FixedNeed',
      fixedCount: 1,
      recipes: [{ id: 'need', rates: { Source: -125, Service: 1 } }],
    },
    {
      id: 'FirstStep',
      discrete: true,
      recipes: [{ id: 'first', rates: { Source: -10, Intermediate: 1 } }],
    },
    {
      id: 'TerminalStep',
      discrete: true,
      capCount: 1,
      recipes: [{ id: 'terminal', rates: { Intermediate: -1, Terminal: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Service', exportOnly: true },
    breakpoint('Source'),
    { material: 'Intermediate', exportOnly: true, directionOrigin: 'user' },
    breakpoint('Terminal'),
  ],
});
const residualBudgetGraph = (): Graph => ({
  drivers: [
    { id: 'Source', discrete: true, recipes: [{ id: 'Source:r', rates: { S: 100, R: -1 } }] },
    { id: 'Need', fixedCount: 1, recipes: [{ id: 'Need:r', rates: { S: -150.5, Service: 1 } }] },
    ...[
      [14, 3], [6, 21], [6, 21], [33, 2], [16, 10],
      [39, 25], [40, 10], [8, 25], [23, 20], [30, 4],
    ].map(([stock, returned], index) => ({
      id: `D${index}`,
      discrete: true,
      recipes: [{ id: `D${index}:r`, rates: { S: -stock, R: returned } }],
    })),
  ],
  boundaries: [
    { material: 'Service', exportOnly: true },
    breakpoint('R'),
  ],
});
const equalResidualRoutesGraph = (): Graph => ({
  drivers: [
    { id: 'Source', discrete: true, recipes: [{ id: 'src', rates: { S: 40, R: -2 } }] },
    { id: 'Need', fixedCount: 1, recipes: [{
      id: 'need', rates: { S: -50.144167114049196, Service: 1 },
    }] },
    ...[[17, 7], [16, 5], [6, 6], [22, 11], [19, 1], [6, 6]].map(([stock, returned], index) => ({
      id: `D${index}`,
      discrete: true,
      recipes: [{ id: `D${index}:r`, rates: { S: -stock, R: returned } }],
    })),
  ],
  boundaries: [
    { material: 'Service', exportOnly: true },
    breakpoint('R'),
  ],
});
const residualGraphWithUnrelatedRecipeOrder = (reverseRecipes: boolean): Graph => ({
  drivers: [
    ...residualGraph(false, true).drivers,
    {
      id: 'Unrelated',
      fixedCount: 1,
      recipes: (reverseRecipes
        ? [{ id: 'a', rates: { V: 1 } }, { id: 'b', rates: { U: 1 } }]
        : [{ id: 'b', rates: { U: 1 } }, { id: 'a', rates: { V: 1 } }]),
    },
  ],
  boundaries: [
    ...residualGraph(false, true).boundaries,
    { material: 'U', minExport: 1, exportOnly: true },
  ],
});
const ordered = (graph: Graph): Array<[string, Graph]> => [
  ['正序', structuredClone(graph)],
  ['逆序', {
    ...structuredClone(graph),
    drivers: [...graph.drivers].reverse().map((driver) => ({
      ...driver, recipes: [...driver.recipes].reverse(),
    })),
    boundaries: [...graph.boundaries].reverse(),
  }],
];

for (const [order, graph] of ordered(residualGraph(false, true))) {
  const original = structuredClone(graph);
  const result = solveIntMinMax(graph);
  check(`仅末端断点${order}：刚需把来源2.94进位为4，余量继续加工但不反增来源`,
    certified(result)
      && near(scaleOf(result, 'Source'), 4)
      && near(scaleOf(result, 'Process'), 4)
      && near(externalOf(result, 'Stock'), -14.625)
      && near(externalOf(result, 'Return'), -60),
    summary(result));
  check(`仅末端断点${order}不改写源Graph`, isDeepStrictEqual(graph, original), graph);
}

for (const [order, graph] of ordered(residualGraph(true, false))) {
  const result = solveIntMinMax(graph);
  check(`仅原料断点${order}：末端没有显式结算位置，只满足返还刚需1份加工`,
    certified(result)
      && near(scaleOf(result, 'Source'), 4)
      && near(scaleOf(result, 'Process'), 1)
      && near(externalOf(result, 'Stock'), -59.625)
      && near(externalOf(result, 'Return'), 0),
    summary(result));
}

for (const [order, graph] of ordered(residualGraph(true, true))) {
  const result = solveIntMinMax(graph);
  check(`原料＋末端双断点${order}：共同守恒的有限Stock=4只使用一次`,
    certified(result)
      && near(scaleOf(result, 'Source'), 4)
      && near(scaleOf(result, 'Process'), 4)
      && near(externalOf(result, 'Stock'), -14.625)
      && near(externalOf(result, 'Return'), -60),
    summary(result));
}

for (const [order, graph] of ordered(residualGraph(false, true, 'one'))) {
  const result = solveIntMinMax(graph);
  check(`末端加工另需有限Extra=1时${order}：不能为吃完Stock复制或补入额外原料`,
    certified(result)
      && near(scaleOf(result, 'Source'), 4)
      && near(scaleOf(result, 'ExtraSource'), 1)
      && near(scaleOf(result, 'Process'), 1)
      && near(externalOf(result, 'Stock'), -59.625)
      && near(externalOf(result, 'Extra'), 0)
      && near(externalOf(result, 'Return'), 0),
    summary(result));
}

for (const [order, graph] of ordered(residualGraphWithProtectedContinuousBranch())) {
  const result = solveIntMinMax(graph);
  check(`末端余量加工保留独立连续支路${order}：只冻结整数来源并完整认证`,
    certified(result)
      && near(scaleOf(result, 'Source'), 4)
      && near(scaleOf(result, 'Protected'), 31)
      && near(scaleOf(result, 'Process'), 4)
      && near(externalOf(result, 'Stock'), -14.625)
      && near(externalOf(result, 'Return'), -60)
      && near(externalOf(result, 'Duty'), -31),
    summary(result));
}

for (const [order, graph] of ordered(cappedTerminalGraph())) {
  const result = solveIntMinMax(graph);
  check(`末端容量1时${order}：只加工一份并把其余资源留在来源断点`,
    certified(result)
      && near(scaleOf(result, 'FiniteSource'), 3)
      && near(scaleOf(result, 'FirstStep'), 1)
      && near(scaleOf(result, 'TerminalStep'), 1)
      && near(externalOf(result, 'Source'), -45)
      && near(externalOf(result, 'Intermediate'), 0)
      && near(externalOf(result, 'Terminal'), -1),
    {
      status: result.status,
      source: scaleOf(result, 'FiniteSource'),
      first: scaleOf(result, 'FirstStep'),
      terminal: scaleOf(result, 'TerminalStep'),
      sourceBalance: externalOf(result, 'Source'),
      intermediateBalance: externalOf(result, 'Intermediate'),
      terminalBalance: externalOf(result, 'Terminal'),
      verification: result.verification,
      integerSearch: result.integerSearch,
    });
}

for (const [order, graph] of ordered(residualGraph(false, true, 'half'))) {
  const result = solveIntMinMax(graph);
  check(`连返还刚需都缺少Extra时${order}：末端断点不能授权图外补入`,
    result.status === 'conflict'
      && result.verification?.complete !== false
      && result.externals.every((entry) => entry.material !== 'Extra' || entry.value <= 1e-7),
    summary(result));
}

{
  const result = solveIntMinMax(residualBudgetGraph(), { maxSearchNodes: 512 });
  check('余量收尾共享完整公开预算，不在隐藏64节点上限处伪报耗尽',
    certified(result)
      && (result.integerSearch?.exploredNodes ?? 0) > 85
      && (result.integerSearch?.exploredNodes ?? Infinity) <= 512,
    { status: result.status, integerSearch: result.integerSearch });
}

{
  const graph = equalResidualRoutesGraph();
  const [forward, reverse] = ordered(graph).map(([, candidate]) => solveIntMinMax(candidate));
  const counts = (result: SolveResult) => Object.fromEntries(
    graph.drivers.map((driver) => [driver.id, scaleOf(result, driver.id)]),
  );
  check('等价整数余量路线按稳定身份选择，节点和边逆序不改变发布结果',
    certified(forward)
      && certified(reverse)
      && isDeepStrictEqual(counts(forward), counts(reverse))
      && near(externalOf(forward, 'R'), -20)
      && near(externalOf(reverse, 'R'), -20),
    { forward: counts(forward), reverse: counts(reverse) });
}

for (const reverseRecipes of [false, true]) {
  const result = solveIntMinMax(residualGraphWithUnrelatedRecipeOrder(reverseRecipes));
  const unrelated = Object.fromEntries(result.scales
    .filter((scale) => scale.driver === 'Unrelated')
    .map((scale) => [scale.recipe, scale.value]));
  check(`无关多配方${reverseRecipes ? 'a,b' : 'b,a'}顺序不阻止末端余量收尾`,
    certified(result)
      && near(scaleOf(result, 'Source'), 4)
      && near(scaleOf(result, 'Process'), 4)
      && near(unrelated.a, 0)
      && near(unrelated.b, 1)
      && near(externalOf(result, 'Return'), -60),
    { status: result.status, unrelated, returned: externalOf(result, 'Return') });
}

if (failures > 0) process.exit(1);
console.log('\n平衡断点余量规划回归全部通过 ✅');
