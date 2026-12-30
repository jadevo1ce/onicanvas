// 未剪开控制图的流量恰好为零，不等于剪开模型不再需要这个余量口。
// 同时独立覆盖真多解与 near-tie，防止以“全部消黄”为目标固定任意代表解。
import { isDeepStrictEqual } from 'node:util';
import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-7) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const scaleOf = (result: SolveResult, id: string) => result.scales
  .filter((scale) => scale.driver === id).reduce((sum, scale) => sum + scale.value, 0);
const externalOf = (result: SolveResult, id: string) => result.externals.find((entry) => entry.material === id);
const reverse = (graph: Graph): Graph => ({
  drivers: [...graph.drivers].reverse(),
  boundaries: [...graph.boundaries].reverse(),
});

// 此匿名模型原本就按百分之一份 Support 记账：需求为 9 份、产出为 1 份。
// 完整声明这些整数来源，不能把 raw IEEE 的 .09/.01 反猜成有理数。
// 否则 9 × raw(.01) 比 raw(.09) 多 5.2e-18，“控制图恰好零口”前提不成立。
const sourceRatio = (numerator: number, denominator = 1) => ({
  numerator: String(numerator), denominator: String(denominator),
});
const supportGraph: Graph = {
  drivers: [
    { id: 'Anchor', fixedCount: 1, recipes: [{
      id: 'anchor', rates: { Token: 1000, Product: -100, Support: -0.09 },
      exactRates: { Token: sourceRatio(1000), Product: sourceRatio(-100), Support: sourceRatio(-9, 100) },
    }] },
    { id: 'Converter', recipes: [{
      id: 'convert', rates: { Token: -100, Feed: 400, Support: 0.01 },
      exactRates: { Token: sourceRatio(-100), Feed: sourceRatio(400), Support: sourceRatio(1, 100) },
    }] },
    { id: 'Plant', discrete: true, recipes: [{
      id: 'plant', rates: { Feed: -600, Crop: 100 },
      exactRates: { Feed: sourceRatio(-600), Crop: sourceRatio(100) },
    }] },
    { id: 'Press', capCount: 1, recipes: [{
      id: 'press', rates: { Crop: -100, Product: 100 },
      exactRates: { Crop: sourceRatio(-100), Product: sourceRatio(100) },
    }] },
  ],
  boundaries: [{ material: 'Feed', balanceBreakpoint: true, exportOnly: true, exportPriority: 1, directionOrigin: 'user' }],
};
const sourceBefore = structuredClone(supportGraph);
for (const [order, graph] of [['正序', supportGraph], ['逆序', reverse(supportGraph)]] as const) {
  const plan = solveIntMinMax({
    ...graph,
    boundaries: graph.boundaries.map((boundary) => ({ ...boundary, balanceBreakpoint: undefined })),
  });
  check(`${order}未剪开控制图选 6 株、Converter=9，Support 恰好无余量`,
    plan.status === 'determined'
      && near(scaleOf(plan, 'Plant'), 6)
      && near(scaleOf(plan, 'Converter'), 9)
      && near(externalOf(plan, 'Support')?.value ?? 0, 0),
    { scales: plan.scales, support: externalOf(plan, 'Support') });
  const settled = solveIntMinMax(graph);
  check(`${order}拆口后按需种 1 株、Converter 推进到 10，新增 Support=0.01 不能被旧零口阻断`,
    settled.status === 'determined'
      && near(scaleOf(settled, 'Plant'), 1)
      && near(scaleOf(settled, 'Converter'), 10)
      && near(scaleOf(settled, 'Press'), 1)
      && near(externalOf(settled, 'Support')?.value, -0.01)
      && near(externalOf(settled, 'Feed')?.value, -3400)
      && near(externalOf(settled, 'Token')?.value ?? 0, 0)
      && near(externalOf(settled, 'Crop')?.value ?? 0, 0)
      && settled.externals.every((entry) => entry.value <= 1e-7),
    { scales: settled.scales, externals: settled.externals });
}
check('新的余量口仍只是内部求解行为，不改原始 Graph', isDeepStrictEqual(supportGraph, sourceBefore));

const tied: Graph = {
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 1 } }] },
    { id: 'Left', recipes: [{ id: 'left', rates: { A: -1, Cut: 1 } }] },
    { id: 'Right', recipes: [{ id: 'right', rates: { A: -1, Cut: 1 } }] },
  ],
  boundaries: [{ material: 'Cut', balanceBreakpoint: true, exportOnly: true, exportPriority: 1 }],
};
for (const [order, graph] of [['正序', tied], ['逆序', reverse(tied)]] as const) {
  const result = solveIntMinMax(graph);
  check(`${order}两条真实等价断点路线保留 multiple-solutions，不能靠排序选定唯一解`,
    result.status === 'underdetermined'
      && result.verification?.complete === true
      && ['Left', 'Right'].every((id) => result.scales.some((scale) => (
        scale.driver === id && !scale.determined && scale.indeterminateReason === 'multiple-solutions'
      )))
      && result.edges.filter((edge) => edge.driver === 'Left' || edge.driver === 'Right').every((edge) => (
        !edge.determined && edge.indeterminateReason === 'multiple-solutions'
          && near(edge.range?.min, 0) && near(edge.range?.max, 1)
      ))
      && externalOf(result, 'Cut')?.determined === true
      && near(externalOf(result, 'Cut')?.value, -1),
    result);
}

const costRoutes = (difference: number): Graph => ({
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 1 } }] },
    { id: 'Cheap', recipes: [{ id: 'cheap', rates: { A: -1, B: 1 } }] },
    { id: 'Costly', recipes: [{ id: 'costly', rates: { A: -1, C: 1 } }] },
  ],
  boundaries: [{ material: 'B', penalty: 0.001 }, { material: 'C', penalty: 0.001 + difference }],
});
for (const reversed of [false, true]) {
  const graph = costRoutes(5e-8);
  const result = solveMinMax(reversed ? reverse(graph) : graph);
  check(`${reversed ? '逆序' : '正序'}5e-8 微小成本差保留 near-tie，不声称精确同价或验证失败`,
    result.status === 'underdetermined'
      && result.verification?.complete === true
      && ['Cheap', 'Costly'].every((id) => result.scales.some((scale) => (
        scale.driver === id && !scale.determined && scale.indeterminateReason === 'near-tie'
      ))),
    result);
}
const distinguishable = solveMinMax(costRoutes(5e-6));
check('5e-6 可分辨成本差仍确定选 Cheap，不能把所有数值困难统一称为多解',
  distinguishable.status === 'determined'
    && near(scaleOf(distinguishable, 'Cheap'), 1)
    && near(scaleOf(distinguishable, 'Costly'), 0)
    && distinguishable.scales.every((scale) => scale.determined && scale.indeterminateReason == null),
  distinguishable);

console.log(failures === 0
  ? '\n平衡断点新余量口与真多解回归全部通过 ✅'
  : `\n平衡断点新余量口与真多解回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
