// 整数全局搜索回归：区间分支、词典序目标、顺序稳定性与预算耗尽语义。
import {
  solveIntMinMax,
  type Graph,
  type SolveResult,
} from '@engine-test/linsolve';

let failures = 0;
const near = (left: number, right: number, tolerance = 1e-6) => Math.abs(left - right) <= tolerance;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const scaleOf = (result: SolveResult, driver: string) => result.scales
  .filter((scale) => scale.driver === driver)
  .reduce((sum, scale) => sum + scale.value, 0);
const recipeScaleOf = (result: SolveResult, recipe: string) => result.scales
  .find((scale) => scale.recipe === recipe)?.value ?? 0;
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material)?.value ?? 0;
const integerTotals = (graph: Graph, result: SolveResult) => graph.drivers
  .filter((driver) => driver.discrete && driver.fixedCount == null)
  .every((driver) => near(scaleOf(result, driver.id), Math.round(scaleOf(result, driver.id))));

// 旧 greedy diving 把 X=2/3 的连续值依次钉成 0、1 后即报告冲突，
// 但区间右分支还能继续到 X=2；真实整数解是 X=2、Y=1。
const farBranchGraph: Graph = {
  drivers: [
    { id: 'X', discrete: true, recipes: [{ id: 'X:r', rates: { A: 1, B: 1, R: -1 } }] },
    { id: 'Y', discrete: true, recipes: [{ id: 'Y:r', rates: { A: 1, B: 2, R: -5 } }] },
  ],
  boundaries: [
    { material: 'A', minExport: 1, exportOnly: true },
    { material: 'B', minExport: 4, exportOnly: true },
    { material: 'R', maxImport: 9, importOnly: true },
  ],
};
const farBranch = solveIntMinMax(farBranchGraph);
check('区间分支能跨过一次 ceil，找到 X=2、Y=1 而不是假冲突',
  farBranch.status !== 'conflict'
  && near(scaleOf(farBranch, 'X'), 2)
  && near(scaleOf(farBranch, 'Y'), 1)
  && farBranch.integerSearch?.complete === true
  && integerTotals(farBranchGraph, farBranch),
  farBranch);

// 固定输入目标必须在整个整数可行域上最大化，而不是接受第一个可行取整点。
const maximizeSupplyGraph: Graph = {
  drivers: [
    { id: 'Six', discrete: true, recipes: [{ id: 'Six:r', rates: { Feed: -6, Waste: 1 } }] },
    { id: 'Four', discrete: true, recipes: [{ id: 'Four:r', rates: { Feed: -4, Waste: 1 } }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 8, maximizeImport: true, importOnly: true },
    { material: 'Waste' },
  ],
};
const maximizeSupply = solveIntMinMax(maximizeSupplyGraph);
check('整数全局最优使用 Four=2，用满 8 Feed',
  maximizeSupply.status !== 'conflict'
  && near(scaleOf(maximizeSupply, 'Six'), 0)
  && near(scaleOf(maximizeSupply, 'Four'), 2)
  && near(externalOf(maximizeSupply, 'Feed'), 8),
  maximizeSupply);

// 候选间极小但真实的供给差不能被 UI determined 容差吞掉；供给目标仍严格位于 reference 之前。
const preciseSupplyGraph: Graph = {
  drivers: [
    { id: 'A', discrete: true, recipes: [{ id: 'A:r', rates: { Feed: -6, Waste: 1 } }] },
    { id: 'B', discrete: true, recipes: [{ id: 'B:r', rates: { Feed: -3.9999995, Waste: 1 } }] },
    { id: 'Z', discrete: true, recipes: [{ id: 'Z:r', rates: { Feed: -2, Waste: 1 } }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 10, maximizeImport: true, importOnly: true },
    { material: 'Waste' },
  ],
};
const preciseSupply = solveIntMinMax(preciseSupplyGraph);
const preciseSupplyReversed = solveIntMinMax({
  ...preciseSupplyGraph,
  drivers: [...preciseSupplyGraph.drivers].reverse(),
});
check('供给利用率相差 5e-8 时仍选择真正用满 10 的 A=1、Z=2',
  [preciseSupply, preciseSupplyReversed].every((result) => (
    result.status !== 'conflict'
    && result.integerSearch?.complete === true
    && near(scaleOf(result, 'A'), 1)
    && near(scaleOf(result, 'B'), 0)
    && near(scaleOf(result, 'Z'), 2)
    && near(externalOf(result, 'Feed'), 10, 1e-8)
  )),
  { preciseSupply, preciseSupplyReversed });

// Phase-1 可行容差可能让带 max=1 搜索界的 LP 仍返回 1.00000008。旧搜索会把同一个
// max=1 子状态无限重新入队，直到预算耗尽。界外噪音仅供搜索去重，不能把真实缺口
// 2.67e-6 当作合法供给；完整认证拒绝 1 后仍需找到 2，并停止重复分支。
const noProgressBound = solveIntMinMax({
  drivers: [
    { id: 'Producer', discrete: true, recipes: [{ id: 'Producer:r', rates: { M: 33.333333333333336 } }] },
    { id: 'Consumer', fixedCount: 4, recipes: [{ id: 'Consumer:r', rates: { M: -8.333334 } }] },
  ],
  boundaries: [],
}, { maxSearchNodes: 16 });
check('已有 max=1 界不会因 1.00000008 数值尾差无限重入',
  noProgressBound.status !== 'conflict'
  && noProgressBound.verification?.complete === true
  && noProgressBound.integerSearch?.complete === true
  && (noProgressBound.integerSearch.exploredNodes ?? Infinity) <= 4
  && near(scaleOf(noProgressBound, 'Producer'), 2)
  && near(scaleOf(noProgressBound, 'Consumer'), 4),
  noProgressBound);

// 旧实现会因当前最小分数值的微小尾差/数组次序选择不同首分支：一个顺序假冲突，另一个可行。
const orderDrivers: Graph['drivers'] = [
  { id: 'X', discrete: true, recipes: [{ id: 'X:r', rates: { A: 1, R: -1 } }] },
  { id: 'Y', discrete: true, recipes: [{ id: 'Y:r', rates: { A: 1, B: 2, R: -4 } }] },
];
const orderBoundaries: Graph['boundaries'] = [
  { material: 'A', minExport: 5, exportOnly: true },
  { material: 'B', minExport: 5, exportOnly: true },
  { material: 'R', maxImport: 14, importOnly: true },
];
const forwardDrivers = solveIntMinMax({ drivers: orderDrivers, boundaries: orderBoundaries });
const reversedDrivers = solveIntMinMax({ drivers: [...orderDrivers].reverse(), boundaries: orderBoundaries });
check('调换 driver 顺序仍得到相同的 X=2、Y=3',
  forwardDrivers.status !== 'conflict'
  && reversedDrivers.status !== 'conflict'
  && near(scaleOf(forwardDrivers, 'X'), 2)
  && near(scaleOf(forwardDrivers, 'Y'), 3)
  && near(scaleOf(reversedDrivers, 'X'), 2)
  && near(scaleOf(reversedDrivers, 'Y'), 3),
  { forwardDrivers, reversedDrivers });

// 同一离散节点的整数约束是所有 recipe scale 的总和；recipe 自身允许分数拆分。
const multiRecipeGraph = (reverseRecipes: boolean): Graph => ({
  drivers: [{
    id: 'D',
    discrete: true,
    recipes: (reverseRecipes
      ? [{ id: 'rb', rates: { B: 1 } }, { id: 'ra', rates: { A: 1 } }]
      : [{ id: 'ra', rates: { A: 1 } }, { id: 'rb', rates: { B: 1 } }]),
  }],
  boundaries: [
    { material: 'A', minExport: 0.5, exportOnly: true },
    { material: 'B', minExport: 0.5, exportOnly: true },
  ],
});
const multiForward = solveIntMinMax(multiRecipeGraph(false));
const multiReverse = solveIntMinMax(multiRecipeGraph(true));
check('多配方离散节点按 total scale=1 分支，保留 ra=0.5、rb=0.5',
  [multiForward, multiReverse].every((result) => (
    result.status !== 'conflict'
    && near(scaleOf(result, 'D'), 1)
    && near(recipeScaleOf(result, 'ra'), 0.5)
    && near(recipeScaleOf(result, 'rb'), 0.5)
  )),
  { multiForward, multiReverse });

// 替代 recipes 的正负 rate 不能先相加判余量，否则生产路线会被消费路线抵消并漏掉只出 spill。
const multiRecipeSpill = solveIntMinMax({
  drivers: [
    {
      id: 'Combo',
      discrete: true,
      recipes: [
        { id: 'produce-A', rates: { A: 10 } },
        { id: 'consume-A', rates: { A: -20, C: 1 } },
      ],
    },
    { id: 'Sink', fixedCount: 1, recipes: [{ id: 'Sink:r', rates: { A: -15 } }] },
  ],
  boundaries: [{ material: 'C', maxImport: 0, importOnly: true }],
});
check('多配方生产路线取整后能为 A 开只出余量口，不被同节点消费路线抵消',
  multiRecipeSpill.status !== 'conflict'
  && near(recipeScaleOf(multiRecipeSpill, 'produce-A'), 2)
  && near(recipeScaleOf(multiRecipeSpill, 'consume-A'), 0)
  && near(externalOf(multiRecipeSpill, 'A'), -5),
  multiRecipeSpill);

// recipe 数组顺序也不能改变整数最优解；最优是一台 D 走 ra，而不是 D.rb + Y 两台。
const recipeOrderGraph = (reverseRecipes: boolean): Graph => ({
  drivers: [
    {
      id: 'D',
      discrete: true,
      recipes: (reverseRecipes
        ? [
            { id: 'rb', rates: { A: 4, B: 1, R: -4 } },
            { id: 'ra', rates: { A: 5, B: 4, R: -4 } },
          ]
        : [
            { id: 'ra', rates: { A: 5, B: 4, R: -4 } },
            { id: 'rb', rates: { A: 4, B: 1, R: -4 } },
          ]),
    },
    { id: 'Y', discrete: true, recipes: [{ id: 'Y:r', rates: { A: 3, B: 4, R: -1 } }] },
  ],
  boundaries: [
    { material: 'A', minExport: 4, exportOnly: true },
    { material: 'B', minExport: 4, exportOnly: true },
    { material: 'R', maxImport: 15, importOnly: true },
  ],
});
const recipeForward = solveIntMinMax(recipeOrderGraph(false));
const recipeReverse = solveIntMinMax(recipeOrderGraph(true));
check('调换 recipe 顺序仍选择 D.ra=1、D.rb=0、Y=0',
  [recipeForward, recipeReverse].every((result) => (
    result.status !== 'conflict'
    && near(recipeScaleOf(result, 'ra'), 1)
    && near(recipeScaleOf(result, 'rb'), 0)
    && near(scaleOf(result, 'Y'), 0)
  )),
  { recipeForward, recipeReverse });

// 边优先级是台数目标之前的严格词典序层；整数搜索不能退化成只比较总台数。
const priorityGraph: Graph = {
  drivers: [
    {
      id: 'Preferred',
      discrete: true,
      edgePriority: { Product: 9 },
      recipes: [{ id: 'Preferred:r', rates: { Product: 1 } }],
    },
    { id: 'Efficient', discrete: true, recipes: [{ id: 'Efficient:r', rates: { Product: 2 } }] },
  ],
  boundaries: [{ material: 'Product', minExport: 2.5, exportOnly: true }],
};
const priority = solveIntMinMax(priorityGraph);
check('整数搜索保留严格优先级：Preferred=3、Efficient=0',
  priority.status !== 'conflict'
  && near(scaleOf(priority, 'Preferred'), 3)
  && near(scaleOf(priority, 'Efficient'), 0),
  priority);

// 搜索穷尽后才允许报告真正的整数不可行；这里连续 4.2 可行，但任一整数台数都越过一侧硬界。
const genuinelyInfeasibleGraph: Graph = {
  drivers: [{
    id: 'Fish',
    discrete: true,
    recipes: [{ id: 'Fish:r', rates: { Feed: -7.5, Meat: 1 } }],
  }],
  boundaries: [
    { material: 'Feed', maxImport: 35, importOnly: true },
    { material: 'Meat', minExport: 4.2, exportOnly: true },
  ],
};
const genuinelyInfeasible = solveIntMinMax(genuinelyInfeasibleGraph);
check('完整搜索证明不可行后仍报告 integer-rounding conflict',
  genuinelyInfeasible.status === 'conflict'
  && genuinelyInfeasible.conflict?.phase === 'integer-rounding',
  genuinelyInfeasible);

// 运算预算是确定性防护栏；预算耗尽表示“尚未证明”，不能把最后一个失败分支冒充全局冲突。
const budgetExhausted = solveIntMinMax(farBranchGraph, { maxSearchNodes: 0 });
check('整数搜索预算耗尽返回 underdetermined，而不是伪冲突/IIS',
  budgetExhausted.status === 'underdetermined'
  && budgetExhausted.conflict == null
  && budgetExhausted.integerSearch?.complete === false
  && budgetExhausted.integerSearch.reason === 'node-budget'
  && budgetExhausted.scales.every((scale) => !scale.determined)
  && budgetExhausted.edges.every((edge) => !edge.determined)
  && budgetExhausted.externals.every((external) => !external.determined),
  budgetExhausted);

console.log(failures === 0
  ? '\n整数分支搜索回归全部通过 ✅'
  : `\n整数分支搜索回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
