// 跨多个平衡断点传播供给必须守恒，并保留相关多解；区内回流不是新的外区供给。
import { isDeepStrictEqual } from 'node:util';
import { solveIntMinMax, type Boundary, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-7
);
const scaleOf = (result: SolveResult, id: string) => result.scales
  .filter((entry) => entry.driver === id).reduce((sum, entry) => sum + entry.value, 0);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((entry) => entry.material === material);
const breakpoint = (material: string): Boundary => ({
  material, balanceBreakpoint: true, exportOnly: true, exportPriority: 1, directionOrigin: 'user',
});
const variants = (graph: Graph): Array<[string, Graph]> => [
  ['正序', structuredClone(graph)],
  ['逆序', {
    ...structuredClone(graph),
    drivers: [...graph.drivers].reverse().map((driver) => ({ ...driver, recipes: [...driver.recipes].reverse() })),
    boundaries: [...graph.boundaries].reverse(),
  }],
];
const certified = (result: SolveResult) => result.status === 'determined'
  && result.verification?.complete === true && result.integerSearch?.complete !== false;

// 无原始驱动的前两段继承有限供给，离散取整剩余留在各自接口。
// A=13 支持第一段4份(B=8)，B=8支持第二段2份(C=4)；末段已有真实需求，按需运行。
const serial = (demand = 1, finishCapacity?: number): Graph => ({
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 13 } }] },
    { id: 'First', discrete: true, recipes: [{ id: 'first', rates: { A: -3, B: 2 } }] },
    { id: 'Second', discrete: true, recipes: [{ id: 'second', rates: { B: -3, C: 2 } }] },
    { id: 'Finish', ...(finishCapacity == null ? {} : { capCount: finishCapacity }), recipes: [{ id: 'finish', rates: { C: -1, Product: 1 } }] },
  ],
  boundaries: [breakpoint('A'), breakpoint('B'), breakpoint('C'), { material: 'Product', minExport: demand, exportOnly: true }],
});
for (const capacity of [undefined, 2.5]) {
  for (const [order, graph] of variants(serial(1, capacity))) {
    const original = structuredClone(graph);
    const result = solveIntMinMax(graph);
    const finish = 1;
    const label = `三断点串行${capacity == null ? '' : '末端容量2.5'}${order}`;
    check(`${label}无驱动段承接供给4/2，已有需求的末段运行${finish}`,
      certified(result)
        && near(scaleOf(result, 'Source'), 1)
        && near(scaleOf(result, 'First'), 4)
        && near(scaleOf(result, 'Second'), 2)
        && near(scaleOf(result, 'Finish'), finish),
      { status: result.status, scales: result.scales, verification: result.verification });
    check(`${label}剩余在对应接口结算，不要求取整或容量余量硬吃满`,
      near(externalOf(result, 'A')?.value, -1)
        && near(externalOf(result, 'B')?.value, -2)
        && near(externalOf(result, 'C')?.value, finish - 4)
        && near(externalOf(result, 'Product')?.value, -finish)
        && result.externals.every((entry) => entry.value <= 1e-7)
        && isDeepStrictEqual(graph, original),
      result.externals);
  }
}
for (const [order, graph] of variants(serial(5))) {
  const result = solveIntMinMax(graph);
  check(`串行接口不能用派生供给授权补入，产品需求5超出实际4时冲突${order}`,
    result.status === 'conflict', result);
}

// 两条上游路线各自待定，但它们生产B的总和确定；下游不能因此跟着待定，
// 也不能选定一个上游代表解才得出下游的10。
const mergedRoutes: Graph = {
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 10 } }] },
    { id: 'Left', recipes: [{ id: 'left', rates: { A: -1, B: 1 } }] },
    { id: 'Right', recipes: [{ id: 'right', rates: { A: -1, B: 1 } }] },
    { id: 'Finish', recipes: [{ id: 'finish', rates: { B: -1, Product: 1 } }] },
  ],
  boundaries: [breakpoint('A'), breakpoint('B'), { material: 'Product', exportOnly: true }],
};
for (const [order, graph] of variants(mergedRoutes)) {
  const original = structuredClone(graph);
  const result = solveIntMinMax(graph);
  check(`相同路线份额保留0..10真多解${order}`,
    result.status === 'underdetermined' && result.verification?.complete === true
      && ['Left', 'Right'].every((id) => {
        const entry = result.scales.find((candidate) => candidate.driver === id);
        return entry?.determined === false && entry.indeterminateReason === 'multiple-solutions'
          && near(entry.range?.min, 0) && near(entry.range?.max, 10);
      })
      && near(scaleOf(result, 'Left') + scaleOf(result, 'Right'), 10),
    result.scales);
  check(`待定份额的确定供给总和仍能驱动下一断点区域到10${order}`,
    result.scales.find((entry) => entry.driver === 'Finish')?.determined === true
      && near(scaleOf(result, 'Finish'), 10)
      && externalOf(result, 'A')?.determined === true && near(externalOf(result, 'A')?.value, 0)
      && externalOf(result, 'B')?.determined === true && near(externalOf(result, 'B')?.value, 0)
      && externalOf(result, 'Product')?.determined === true && near(externalOf(result, 'Product')?.value, -10)
      && isDeepStrictEqual(graph, original),
    { scales: result.scales, externals: result.externals });
}

// A被剪开后，First/Return仍经LoopB组成同一区域；其唯一外区供给是Source的10。
// 一轮加工会返回20单位A，但这些自身产出不能再次当作新的输入把驱动量翻倍。
// LoopB使用严格内部账本，让此例只检验接口流量而不受普通整数余量出口影响。
const internalReturn: Graph = {
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 10 } }] },
    { id: 'First', recipes: [{ id: 'first', rates: { A: -1, LoopB: 2 } }] },
    { id: 'Return', recipes: [{ id: 'return', rates: { LoopB: -1, A: 1 } }] },
  ],
  boundaries: [breakpoint('A')],
  strictClosedMaterials: ['LoopB'],
};
for (const [order, graph] of variants(internalReturn)) {
  const original = structuredClone(graph);
  const result = solveIntMinMax(graph);
  check(`区内返还不会作为新增驱动自我放大${order}`,
    certified(result)
      && near(scaleOf(result, 'First'), 10)
      && near(scaleOf(result, 'Return'), 20)
      && near(externalOf(result, 'A')?.value, -20)
      && result.externals.every((entry) => entry.material !== 'LoopB')
      && isDeepStrictEqual(graph, original),
    result);
}

if (failures > 0) process.exit(1);
console.log('\n平衡断点跨区供给传播检查全部通过 ✅');
