// 跨区传播既要接住迟到的独立供给，也不能让回流重新放大自己的祖先。
import { isDeepStrictEqual } from 'node:util';
import { buildBreakpointCutPlan } from '@engine-test/breakpoint-cut';
import { planBreakpointSupplies, type BreakpointPlanningGroup } from '@engine-test/breakpoint-supply-planning';
import { solveIntMinMax, type Boundary, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (actual: number | undefined, expected: number) => actual != null
  && Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-7;
const bp = (material: string): Boundary => ({
  material, balanceBreakpoint: true, exportOnly: true, exportPriority: 1, directionOrigin: 'user',
});
const scaleOf = (result: SolveResult, id: string) => result.scales
  .filter((scale) => scale.driver === id).reduce((sum, scale) => sum + scale.value, 0);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material)?.value;
const certified = (result: SolveResult) => result.status === 'determined'
  && result.verification?.complete === true && result.integerSearch?.complete !== false;
const ordered = (graph: Graph): Array<[string, Graph]> => [
  ['正序', structuredClone(graph)],
  ['逆序', { ...structuredClone(graph),
    drivers: [...graph.drivers].reverse().map((driver) => ({ ...driver, recipes: [...driver.recipes].reverse() })),
    boundaries: [...graph.boundaries].reverse(),
  }],
];

// root的Z需求已固定为1，不会因为collector产出更多Z而增加。
// collector必须等短路和长路的所有可用C都确定后，再把完整D供给传给finish。
const unevenPaths = (shortFlow: 0 | 1, includeShort = true): Graph => ({
  drivers: [
    { id: 'root', fixedCount: 1, recipes: [{ id: 'root', rates: { A: 10, Z: -1 } }] },
    ...(includeShort ? [{ id: 'fast', edgePriority: { A: 1 }, recipes: [{ id: 'fast', rates: { A: -1, C: 1 } }] }] : []),
    { id: 'long1', edgePriority: { A: 9 }, ...(shortFlow ? { capCount: 9 } : {}), recipes: [{ id: 'long1', rates: { A: -1, B: 1 } }] },
    { id: 'long2', recipes: [{ id: 'long2', rates: { B: -1, C: 1 } }] },
    { id: 'collector', recipes: [{ id: 'collector', rates: { C: -1, D: 1, Z: 1 } }] },
    { id: 'finish', recipes: [{ id: 'finish', rates: { D: -1, Product: 1 } }] },
  ],
  boundaries: [bp('A'), bp('B'), bp('C'), bp('D'), bp('Z'), { material: 'Product', exportOnly: true }],
});
for (const shortFlow of [0, 1] as const) {
  for (const [order, graph] of ordered(unevenPaths(shortFlow))) {
    const original = structuredClone(graph);
    const result = solveIntMinMax(graph);
    const label = `短路${shortFlow}、长路${10 - shortFlow}${order}`;
    check(`${label}迟到供给全部继续加工，collector和finish均为10`,
      certified(result)
        && near(scaleOf(result, 'root'), 1)
        && near(scaleOf(result, 'fast'), shortFlow)
        && near(scaleOf(result, 'long1'), 10 - shortFlow)
        && near(scaleOf(result, 'long2'), 10 - shortFlow)
        && near(scaleOf(result, 'collector'), 10)
        && near(scaleOf(result, 'finish'), 10),
      { status: result.status, scales: result.scales, verification: result.verification });
    check(`${label}固定返还需求不丢失，余量只留在Z且源图不变`,
      ['A', 'B', 'C', 'D'].every((material) => near(externalOf(result, material), 0))
        && near(externalOf(result, 'Z'), -9)
        && near(externalOf(result, 'Product'), -10)
        && isDeepStrictEqual(graph, original),
      result.externals);
    if (shortFlow === 0) {
      const noShort = solveIntMinMax(unevenPaths(0, false));
      check(`添加实际流量为0的短路不会改变下游结果${order}`,
        certified(noShort) && near(scaleOf(noShort, 'finish'), scaleOf(result, 'finish'))
          && near(externalOf(noShort, 'D'), externalOf(result, 'D') ?? NaN),
        { withShort: result.scales, withoutShort: noShort.scales });
    }
  }
}

// 两个固定生产者互相消费1，剩余的9仍能传给各自可变下游；
// 排除激活依赖并不删除恒定消费者的分配份额或物料需求。
const fixedRoots: Graph = {
  drivers: [
    { id: 'root-A', fixedCount: 1, recipes: [{ id: 'A', rates: { A: 10, B: -1 } }] },
    { id: 'root-B', fixedCount: 1, recipes: [{ id: 'B', rates: { B: 10, A: -1 } }] },
    { id: 'use-A', recipes: [{ id: 'A', rates: { A: -1, ProductA: 1 } }] },
    { id: 'use-B', recipes: [{ id: 'B', rates: { B: -1, ProductB: 1 } }] },
  ],
  boundaries: [bp('A'), bp('B'), { material: 'ProductA', exportOnly: true }, { material: 'ProductB', exportOnly: true }],
};
for (const [order, graph] of ordered(fixedRoots)) {
  const result = solveIntMinMax(graph);
  check(`多固定根环保留各1的真实互供并继续加工各9${order}`,
    certified(result) && near(scaleOf(result, 'root-A'), 1) && near(scaleOf(result, 'root-B'), 1)
      && near(scaleOf(result, 'use-A'), 9) && near(scaleOf(result, 'use-B'), 9)
      && near(externalOf(result, 'A'), 0) && near(externalOf(result, 'B'), 0),
    result);
}

const mixedConsumers: Graph = {
  drivers: [
    { id: 'source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 10 } }] },
    { id: 'fixed', fixedCount: 1, recipes: [{ id: 'fixed', rates: { A: -2, Product: 2 } }] },
    { id: 'variable', recipes: [{ id: 'variable', rates: { A: -1, Product: 1 } }] },
  ],
  boundaries: [bp('A'), { material: 'Product', exportOnly: true }],
};
const mixed = solveIntMinMax(mixedConsumers);
check('同一区域已有固定消费者时，可变消费者不为外区余量额外运行',
  certified(mixed) && near(scaleOf(mixed, 'fixed'), 1) && near(scaleOf(mixed, 'variable'), 0)
    && near(externalOf(mixed, 'A'), -8), mixed);

const variableRecipeConsumer: Graph = {
  drivers: [
    { id: 'source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 10 } }] },
    { id: 'choose', fixedCount: 1, recipes: [{ id: 'less', rates: { A: -1, Product: 1 } }, { id: 'more', rates: { A: -2, Product: 1 } }] },
  ],
  boundaries: [bp('A'), { material: 'Product', exportOnly: true }],
};
const variableRecipe = solveIntMinMax(variableRecipeConsumer);
check('固定总数量的区域按自身条件选配方，不为外区供给增加耗料',
  certified(variableRecipe)
    && near(variableRecipe.scales.find((scale) => scale.recipe === 'less')?.value, 1)
    && near(externalOf(variableRecipe, 'A'), -9), variableRecipe);

const solverCount: Graph = {
  drivers: [
    { id: 'source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 10 } }] },
    { id: 'temporary', fixedCount: 1, fixedCountOrigin: 'solver', recipes: [{ id: 'temporary', rates: { A: -1, Product: 1 } }] },
  ],
  boundaries: [bp('A'), { material: 'Product', exportOnly: true }],
};
check('整数搜索临时数量不能被当成用户锁定消费而切掉规划依赖',
  buildBreakpointCutPlan(solverCount).layers.flat().some((group) => group.material === 'A'
    && group.recipients.some((recipient) => recipient.consumerDriverIds.includes('temporary'))));

// Z的消费随root规模或配方变化，故这里是真实的可变依赖环，不能只靠
// 排除固定消费者修复。短路已送到1后，长路迟到的9仍须重新推动collector。
const variableUnevenPaths = (root: 'feed' | 'recipes', shortFlow: 0 | 1, extraSteps = 0): Graph => {
  const graph = unevenPaths(shortFlow);
  if (root === 'feed') {
    graph.drivers[0] = { id: 'root', recipes: [{ id: 'root', rates: { Feed: -1, A: 10, Z: -1 } }] };
    graph.boundaries.push({ material: 'Feed', maxImport: 1, maximizeImport: true, importOnly: true });
  } else {
    graph.drivers[0] = { id: 'root', fixedCount: 1, recipes: [
      { id: 'preferred', priority: 9, rates: { A: 10, Z: -1 } },
      { id: 'backup', priority: 1, rates: { A: 10, Z: -2 } },
    ] };
  }
  if (extraSteps) {
    graph.drivers.find((driver) => driver.id === 'long2')!.recipes[0].rates = { B: -1, 'late-0': 1 };
    for (let step = 0; step < extraSteps; step++) {
      const input = `late-${step}`;
      const output = step + 1 === extraSteps ? 'C' : `late-${step + 1}`;
      graph.drivers.push({ id: `late-${step}`, recipes: [{ id: 'move', rates: { [input]: -1, [output]: 1 } }] });
      graph.boundaries.push(bp(input));
    }
  }
  return graph;
};
for (const root of ['feed', 'recipes'] as const) {
  for (const shortFlow of [0, 1] as const) {
    for (const [order, graph] of ordered(variableUnevenPaths(root, shortFlow))) {
      const original = structuredClone(graph);
      const result = solveIntMinMax(graph);
      const label = `${root === 'feed' ? '供给驱动根' : '多配方固定根'}、短路${shortFlow}${order}`;
      check(`${label}可变依赖环中迟到的长路供给仍全部推进`,
        certified(result) && near(scaleOf(result, 'root'), 1)
          && near(scaleOf(result, 'fast'), shortFlow)
          && near(scaleOf(result, 'long1'), 10 - shortFlow)
          && near(scaleOf(result, 'long2'), 10 - shortFlow)
          && near(scaleOf(result, 'collector'), 10) && near(scaleOf(result, 'finish'), 10), result);
      check(`${label}回流不重新驱动root或重复计入供给`,
        ['A', 'B', 'C', 'D'].every((material) => near(externalOf(result, material), 0))
          && near(externalOf(result, 'Z'), -9) && near(externalOf(result, 'Product'), -10)
          && (root !== 'feed' || near(externalOf(result, 'Feed'), 1))
          && isDeepStrictEqual(graph, original), result.externals);
    }
  }
  for (const [order, graph] of ordered(variableUnevenPaths(root, 1, 3))) {
    const result = solveIntMinMax(graph);
    check(`${root === 'feed' ? '供给驱动根' : '多配方固定根'}长路再延后三段仍推进到10${order}`,
      certified(result) && near(scaleOf(result, 'fast'), 1) && near(scaleOf(result, 'finish'), 10)
        && [0, 1, 2].every((step) => near(scaleOf(result, `late-${step}`), 9)), result);
  }
}

// 和区内回流不同，A/B都剪开后First、Return是两个区域。过滤仅作用于派生
// 利用目标，真实返还20仍留在A上；若把Return的20重新当作First供给会变成30。
const crossRegionReturn: Graph = {
  drivers: [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'source', rates: { A: 10 } }] },
    { id: 'First', recipes: [{ id: 'first', rates: { A: -1, B: 2 } }] },
    { id: 'Return', recipes: [{ id: 'return', rates: { B: -1, A: 1 } }] },
  ],
  boundaries: [bp('A'), bp('B')],
};
for (const [order, graph] of ordered(crossRegionReturn)) {
  const result = solveIntMinMax(graph);
  check(`两个区域的增益回流不抬高最初10的驱动量${order}`,
    certified(result) && near(scaleOf(result, 'First'), 10) && near(scaleOf(result, 'Return'), 20)
      && near(externalOf(result, 'A'), -20) && near(externalOf(result, 'B'), 0), result);
  const noRoot = solveIntMinMax({ ...graph, drivers: graph.drivers.filter((driver) => driver.id !== 'Source') });
  check(`没有原始驱动的增益环不凭空生成运行量${order}`,
    certified(noRoot) && noRoot.scales.every((scale) => near(scale.value, 0))
      && noRoot.externals.every((external) => near(external.value, 0)), noRoot);
}

// 两个根的产量都已独立固定为10，互相消费的配方仍可变。原始固定条件
// 优先，不以对方余量驱动更多耗料；各自剩余的9继续传给无驱动下游。
const independentVariableRoots: Graph = {
  drivers: [
    { id: 'root-A', fixedCount: 1, recipes: [
      { id: 'little', rates: { A: 10, B: -1 } }, { id: 'more', rates: { A: 10, B: -2 } },
    ] },
    { id: 'root-B', fixedCount: 1, recipes: [
      { id: 'little', rates: { B: 10, A: -1 } }, { id: 'more', rates: { B: 10, A: -2 } },
    ] },
    { id: 'use-A', recipes: [{ id: 'use', rates: { A: -1, ProductA: 1 } }] },
    { id: 'use-B', recipes: [{ id: 'use', rates: { B: -1, ProductB: 1 } }] },
  ],
  boundaries: [bp('A'), bp('B'), { material: 'ProductA', exportOnly: true }, { material: 'ProductB', exportOnly: true }],
};
for (const [order, graph] of ordered(independentVariableRoots)) {
  const original = structuredClone(graph);
  const result = solveIntMinMax(graph);
  check(`两个独立定量根不接受额外耗料目标，无驱动下游接收各9${order}`,
    certified(result)
      && ['root-A', 'root-B'].every((id) => near(result.scales.find((scale) => scale.driver === id && scale.recipe === 'little')?.value, 1))
      && near(scaleOf(result, 'use-A'), 9) && near(scaleOf(result, 'use-B'), 9)
      && near(externalOf(result, 'A'), 0) && near(externalOf(result, 'B'), 0)
      && isDeepStrictEqual(graph, original), result);
}

// 工作量上限是可靠性边界：规划没完成必须明确pending，不能悄悄使用少一段的结果。
const planningGroups: BreakpointPlanningGroup[] = [
  { id: 'root', regionId: 'source', recipients: [{ regionId: 'middle' }] },
  { id: 'middle', regionId: 'middle', recipients: [{ regionId: 'end' }] },
];
let callbackCalls = 0;
const limited = planBreakpointSupplies({
  groups: planningGroups, rootRegionIds: new Set(['source']), maxProbeCalls: 1,
  probe: (groups) => {
    callbackCalls++;
    return { targets: groups.map((group) => ({ ...group, target: 10 })) };
  },
});
check('供给规划预算耗尽时明确保留下游pending，不声称完整',
  !limited.complete && limited.pendingGroupIds.includes('middle')
    && callbackCalls === 1 && limited.probeCalls === 1, limited);

if (failures > 0) process.exit(1);
console.log('\n平衡断点依赖分层检查全部通过 ✅');
