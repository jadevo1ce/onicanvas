// An uncertified near-integer candidate must not hide the next feasible count.
// Direction flags and finite limits constrain the same boundary simultaneously.
import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from './linsolve';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const scale = (result: SolveResult, driver: string) => result.scales.find((entry) => entry.driver === driver);
const near = (actual: number | undefined, expected: number) => actual != null && Math.abs(actual - expected) < 1e-12;

function demandGraph(exportOnly: boolean, exact: boolean): Graph {
  return {
    drivers: [
      { id: 'Source', capCount: 5, recipes: [{ id: 'raw', rates: { Raw: 1 } }] },
      { id: 'Maker', discrete: true, capCount: 5, recipes: [{ id: 'make', rates: { Raw: -1, P: 1 } }] },
    ],
    boundaries: [{
      material: 'P', minExport: exact ? 1 + 1 / (2 ** 20 * 5) : 1.0000005, exportOnly,
      // Odd factor 5 is supported by the actual source-boundary encoding;
      // the declared source is not reconstructed from its rounded number.
      ...(exact ? { exactLimit: { numerator: '-5242881', denominator: '5242880' } } : {}),
    }],
  };
}

for (const reversed of [false, true]) for (const exact of [false, true]) {
  const label = `${reversed ? '逆序' : '正序'}${exact ? '有原单位来源' : '直接数值'}`;
  const graph = demandGraph(true, exact);
  if (reversed) graph.drivers.reverse();
  const snapshot = JSON.stringify(graph);
  const result = solveIntMinMax(graph, { maxSearchNodes: 100 });
  check(`${label}只输出边界仍保留略大于1的硬需求，拒绝伪整数1后得到认证最优2`,
    result.status === 'determined' && result.verification?.complete === true
      && result.integerSearch?.complete === true
      && scale(result, 'Maker')?.determined === true && scale(result, 'Maker')?.value === 2
      && scale(result, 'Source')?.determined === true && scale(result, 'Source')?.value === 2
      && result.externals.find((entry) => entry.material === 'P')?.value === -2, result);

  const withoutDirection = solveIntMinMax({
    ...graph, boundaries: graph.boundaries.map((boundary) => ({ ...boundary, exportOnly: false })),
  });
  const feasibleTwo = solveMinMax({
    ...graph, drivers: graph.drivers.map((driver) => driver.id === 'Maker'
      ? { ...driver, fixedCount: 2, fixedCountOrigin: 'solver' } : driver),
  });
  const infeasibleOne = solveMinMax({
    ...graph, drivers: graph.drivers.map((driver) => driver.id === 'Maker'
      ? { ...driver, fixedCount: 1, fixedCountOrigin: 'solver' } : driver),
  });
  check(`${label}冗余方向不改变可行整数域：固定1不能认证，固定2与移除方向均认证`,
    infeasibleOne.verification?.complete !== true
      && feasibleTwo.status === 'determined' && feasibleTwo.verification?.complete === true
      && withoutDirection.status === 'determined' && withoutDirection.verification?.complete === true
      && scale(withoutDirection, 'Maker')?.value === 2, { infeasibleOne, feasibleTwo, withoutDirection });
  check(`${label}搜索不回写用户边界、容量或固定规模`, JSON.stringify(graph) === snapshot);
}

for (const reversed of [false, true]) {
  const graph: Graph = {
    drivers: [
      { id: 'Supply', fixedCount: 1, recipes: [{ id: 'supply', rates: { M: 0.9999995 } }] },
      { id: 'Drain', discrete: true, recipes: [{ id: 'drain', rates: { M: -1, P: 1 } }] },
    ],
    boundaries: [
      { material: 'M', maxImport: 10, maximizeImport: true, exportOnly: true,
        exactLimit: { numerator: '10', denominator: '1' } },
      { material: 'P', exportOnly: true },
    ],
  };
  if (reversed) { graph.drivers.reverse(); graph.boundaries.reverse(); }
  const snapshot = JSON.stringify(graph);
  const result = solveIntMinMax(graph, { maxSearchNodes: 100 });
  check(`${reversed ? '逆序' : '正序'}正输入上限不能覆盖只输出约束，整数消费仍为0`,
    result.status === 'determined' && result.verification?.complete === true
      && scale(result, 'Drain')?.value === 0
      && near(result.externals.find((entry) => entry.material === 'M')?.value, -0.9999995),
    result);
  check(`${reversed ? '逆序' : '正序'}方向与数值来源保持原样`, JSON.stringify(graph) === snapshot);
}

const unsupportedSource = demandGraph(true, false);
unsupportedSource.boundaries[0].exactLimit = { numerator: '-2000001', denominator: '2000000' };
const unsupportedResult = solveIntMinMax(unsupportedSource);
check('不能认证的真实边界来源保持待定，不借只输出方向猜测需求或发布整数结论',
  unsupportedResult.status === 'underdetermined' && unsupportedResult.conflict == null
    && unsupportedResult.verification?.complete === false
    && unsupportedResult.verification.issues.some((issue) => issue.reason === 'source-boundary-unverified')
    && unsupportedResult.scales.every((entry) => !entry.determined), unsupportedResult);

const numericUnsupportedContinuous = solveMinMax(unsupportedSource, { exactVerification: false });
check('线上数值模式不因来源分数超出认证预算而拒绝连续结果',
  numericUnsupportedContinuous.status === 'determined'
    && numericUnsupportedContinuous.verification?.complete === true
    && near(scale(numericUnsupportedContinuous, 'Maker')?.value, 1.0000005)
    && !numericUnsupportedContinuous.verification.issues
      .some((issue) => issue.reason === 'source-boundary-unverified'),
  numericUnsupportedContinuous);

const numericUnsupportedInteger = solveIntMinMax(unsupportedSource, { exactVerification: false });
check('线上数值模式不因来源分数超出认证预算而拒绝整数结果',
  numericUnsupportedInteger.status === 'determined'
    && numericUnsupportedInteger.verification?.complete === true
    // 5e-7 lies inside the production feasibility tolerance, so the nearest
    // integer candidate 1 is deliberately publishable in numeric mode.
    && scale(numericUnsupportedInteger, 'Maker')?.value === 1
    && scale(numericUnsupportedInteger, 'Source')?.value === 1
    && !numericUnsupportedInteger.verification.issues
      .some((issue) => issue.reason === 'source-boundary-unverified'),
  numericUnsupportedInteger);

if (failures > 0) throw new Error(`${failures} integer candidate boundary checks failed`);
