// 保留真实余量。只有整个最优面上都为零的临时出口才允许隐藏。
import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-12) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const scaleOf = (result: SolveResult, driver: string) => result.scales.find((scale) => scale.driver === driver);
const externalOf = (result: SolveResult, material: string) => result.externals.find((external) => external.material === material)?.value ?? 0;

// Meal 有完整来源事实；Live 与 Cull 则只有原始浮点系数，不能反推为 2/3。
// Grazer=5 时，两个产物流合计略大于 Meal 所需的 40/9。
// 这个真实正余量远小于历史阈值，原有只出不进的整数余量口可容纳它。
const graph: Graph = {
  drivers: [
    {
      id: 'Demand', fixedCount: 8,
      recipes: [{ id: 'consume', rates: { Meal: -0.2777777777777778 }, exactRates: { Meal: { numerator: '-5', denominator: '18' } } }],
    },
    {
      id: 'Grazer', discrete: true,
      recipes: [{
        id: 'graze', rates: { Live: 0.6666666666666667, Meat: 0.22222222222222224 },
        exactRates: { Meat: { numerator: '2', denominator: '9' } },
      }],
    },
    { id: 'Cull', recipes: [{ id: 'cull', rates: { Live: -1, Meat: 1 } }] },
    {
      id: 'Cook', recipes: [{
        id: 'cook', rates: { Meat: -80, Meal: 40 },
        exactRates: { Meat: { numerator: '-80', denominator: '1' }, Meal: { numerator: '40', denominator: '1' } },
      }],
    },
  ],
  boundaries: [],
};

const fixed: Graph = {
  ...graph,
  drivers: graph.drivers.map((driver) => driver.id === 'Grazer'
    ? { ...driver, fixedCount: 5, fixedCountOrigin: 'solver' as const }
    : driver),
};
const closed = solveMinMax(fixed);
check('强行关闭全部出口后仍拒绝不一致的原始系数，不能用放宽认证掩盖清理错误',
  closed.status === 'underdetermined' && closed.verification?.complete === false,
  closed);

for (const reverse of [false, true]) {
  const result = solveIntMinMax({ ...graph, drivers: reverse ? [...graph.drivers].reverse() : graph.drivers });
  const label = reverse ? '逆序' : '正序';
  check(`${label}保留原有余量口，整数 5 的方案完整认证`,
    result.status === 'determined' && result.verification?.complete === true
      && result.integerSearch?.complete === true
      && result.integerSearch.nodeBudget === 512
      && scaleOf(result, 'Grazer')?.determined === true
      && scaleOf(result, 'Grazer')?.value === 5,
    result);
  check(`${label}只出不进的余量口保留真实微量盈余，不改变固定消费或创造外补`,
    scaleOf(result, 'Demand')?.value === 8
      && externalOf(result, 'Meal') < 0
      && near(scaleOf(result, 'Cook')?.value, 1 / 18)
      && result.externals.every((entry) => entry.value <= 0)
      && result.externals.every((entry) => ['Live', 'Meat', 'Meal'].includes(entry.material)),
    result);
}

// 提供完整来源事实后，闭合图本来就精确一致；通常的零口清理仍应成功。
const sourced: Graph = {
  ...graph,
  drivers: graph.drivers.map((driver) => ({
    ...driver,
    recipes: driver.recipes.map((recipe) => driver.id === 'Grazer'
      ? { ...recipe, exactRates: { ...recipe.exactRates, Live: { numerator: '2', denominator: '3' } } }
      : driver.id === 'Cull'
        ? { ...recipe, exactRates: { Live: { numerator: '-1', denominator: '1' }, Meat: { numerator: '1', denominator: '1' } } }
        : recipe),
  })),
};
const exactClosed = solveIntMinMax(sourced);
check('本来就精确闭合的方案仍清除零余量口',
  exactClosed.status === 'determined' && exactClosed.verification?.complete === true
    && scaleOf(exactClosed, 'Grazer')?.value === 5 && exactClosed.externals.length === 0,
  exactClosed);

// 按固定供给规则关闭的上游截流口不能被后续认证重新打开。
const fixedSupply = solveIntMinMax({
  drivers: [
    { id: 'Source', recipes: [{ id: 'source', rates: { Feed: -3, X: 1 } }] },
    { id: 'Machine', discrete: true, recipes: [{ id: 'machine', rates: { X: -1, Y: 1 } }] },
    { id: 'Finish', recipes: [{ id: 'finish', rates: { Y: -1, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 8, maximizeImport: true, importOnly: true },
    { material: 'Product', minExport: 2, exportOnly: true },
  ],
});
check('认证不重新开放固定供给的上游截流口来伪造用满输入',
  fixedSupply.status === 'determined' && fixedSupply.verification?.complete === true
    && scaleOf(fixedSupply, 'Machine')?.value === 2
    && near(externalOf(fixedSupply, 'Feed'), 6)
    && externalOf(fixedSupply, 'X') === 0 && externalOf(fixedSupply, 'Y') === 0,
  fixedSupply);

console.log(failures === 0 ? '\n整数余量口认证清理回归全部通过 ✅' : `\n整数余量口认证清理回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
