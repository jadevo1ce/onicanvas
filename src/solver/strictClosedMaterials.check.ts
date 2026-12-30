// A model ledger has no boundary, including integer spill and counterfactual paths.
import { isDeepStrictEqual } from 'node:util';
import { solve, solveMinMax, solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';
import { linearComponentSolveCacheKey, partitionLinearGraph } from '@engine-test/component-solve';
import { analyzeSolverConflict } from '@engine-test/diagnostics/analyzeSolverConflict';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (value: number | undefined, expected: number) => value != null && Math.abs(value - expected) < 1e-7;
const scale = (result: SolveResult, driver: string) => result.scales
  .filter((entry) => entry.driver === driver).reduce((sum, entry) => sum + entry.value, 0);
const P = 'closed-ledger'; // Closure comes from metadata, not a synthetic naming convention.
const surplus: Graph = {
  drivers: [
    { id: 'deposit', fixedCount: 1, recipes: [{ id: 'deposit', rates: { [P]: 2 } }] },
    { id: 'withdraw', fixedCount: 1, recipes: [{ id: 'withdraw', rates: { [P]: -1 } }] },
  ], boundaries: [],
};
const strictSurplus: Graph = { ...surplus, strictClosedMaterials: [P] };
const before = structuredClone(strictSurplus);
const ordinarySurplus = solveIntMinMax(surplus), blockedSurplus = solveIntMinMax(strictSurplus);
check('对照：普通可见材料仍能由整数余量机制吸收固定过程盈余', ordinarySurplus.status === 'determined'
  && near(ordinarySurplus.externals.find((entry) => entry.material === P)?.value, -1), ordinarySurplus);
check('连续图冲突时不得为严格账本自动开放余量口', solveMinMax(strictSurplus).status === 'conflict'
  && blockedSurplus.status === 'conflict' && !blockedSurplus.externals.some((entry) => entry.material === P), blockedSurplus);
check('整数处理不修改原图或闭合元数据', isDeepStrictEqual(strictSurplus, before));
const deficit: Graph = {
  ...strictSurplus,
  drivers: strictSurplus.drivers.map((driver) => driver.id === 'withdraw'
    ? { ...driver, fixedCount: 3 } : driver),
};
const deficitResult = solveIntMinMax(deficit);
check('账本缺额同样严格冲突，不能用隐藏进口补足', deficitResult.status === 'conflict'
  && !deficitResult.externals.some((entry) => entry.material === P));

const fractional: Graph = {
  drivers: [
    { id: 'source', discrete: true, recipes: [{ id: 'source', rates: { [P]: 2 } }] },
    { id: 'sink', fixedCount: 1, recipes: [{ id: 'sink', rates: { [P]: -3 } }] },
  ], boundaries: [],
};
const strictFractional: Graph = { ...fractional, strictClosedMaterials: [P] };
const relaxed = solveMinMax(strictFractional);
const rounded = solveIntMinMax(fractional), noIntegerPlan = solveIntMinMax(strictFractional);
check('对照：连续1.5可行，普通材料取整2后允许剩余1', relaxed.status === 'determined'
  && near(scale(relaxed, 'source'), 1.5) && rounded.status === 'determined'
  && near(scale(rounded, 'source'), 2) && near(rounded.externals.find((entry) => entry.material === P)?.value, -1));
check('全部整数候选必须保持账本闭合，不能在分支或cleanup偷开spill',
  noIntegerPlan.status === 'conflict' && noIntegerPlan.conflict?.phase === 'integer-rounding'
    && !noIntegerPlan.externals.some((entry) => entry.material === P), noIntegerPlan);
const exhausted = solveIntMinMax(strictFractional, { maxSearchNodes: 0 });
check('闭合图整数预算不足仍为未完成，不误报无解或开放账本', exhausted.status === 'underdetermined'
  && exhausted.integerSearch?.complete === false && !exhausted.externals.some((entry) => entry.material === P), exhausted);

const fixedSupply: Graph = {
  drivers: [
    { id: 'transfer', recipes: [{ id: 'transfer', rates: { Feed: -1, [P]: 1 } }] },
    { id: 'use', fixedCount: 1, recipes: [{ id: 'use', rates: { [P]: -1 } }] },
  ],
  boundaries: [{ material: 'Feed', maxImport: 2, maximizeImport: true, importOnly: true }],
};
const ordinarySupply = solveIntMinMax(fixedSupply);
const strictSupply = solveIntMinMax({ ...fixedSupply, strictClosedMaterials: [P] });
check('对照：普通中间物可成为唯一固定供给余量点', ordinarySupply.status === 'determined'
  && near(ordinarySupply.externals.find((entry) => entry.material === 'Feed')?.value, 2)
  && near(ordinarySupply.externals.find((entry) => entry.material === P)?.value, -1), ordinarySupply);
check('固定供给利用率探测也不得给账本开口，只使用实际可消耗的1', strictSupply.status === 'determined'
  && near(strictSupply.externals.find((entry) => entry.material === 'Feed')?.value, 1)
  && strictSupply.externals.every((entry) => entry.material !== P), strictSupply);

const settlement: Graph = {
  drivers: [
    { id: 'anchor', fixedCount: 1, recipes: [{ id: 'anchor', rates: { A: 5 } }] },
    { id: 'plant', discrete: true, recipes: [{ id: 'plant', rates: { A: -2, B: 1 } }] },
    { id: 'B:pool', recipes: [{ id: 'deposit', rates: { B: -1, [P]: 1 } }] },
    { id: 'C:pool', recipes: [{ id: 'withdraw', rates: { [P]: -1, C: 1 } }] },
    { id: 'finish', recipes: [{ id: 'finish', rates: { C: -1, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'A', balanceBreakpoint: true, exportOnly: true, exportPriority: 1 },
    { material: 'Product', minExport: 2 },
  ],
  strictClosedMaterials: [P],
};
const settled = solveIntMinMax(settlement);
check('整数计划之后的断点连续结算仍让中间账本净额为0', settled.status === 'determined'
  && near(scale(settled, 'plant'), 2)
  && near(scale(settled, 'B:pool'), 2) && near(scale(settled, 'C:pool'), 2)
  && settled.externals.every((entry) => entry.material !== P), settled);
const settledReverse = solveIntMinMax({ ...settlement, drivers: [...settlement.drivers].reverse(), boundaries: [...settlement.boundaries].reverse() });
check('节点/边界遍历反序不影响闭合约束或选定整数计划', settledReverse.status === settled.status
  && near(scale(settledReverse, 'plant'), 2) && near(scale(settledReverse, 'B:pool'), scale(settledReverse, 'C:pool'))
  && settledReverse.externals.every((entry) => entry.material !== P));

const disjoint: Graph = {
  drivers: [...strictSurplus.drivers,
    { id: 'ordinary-source', fixedCount: 1, recipes: [{ id: 'ordinary-source', rates: { Local: 2 } }] },
    { id: 'ordinary-sink', fixedCount: 1, recipes: [{ id: 'ordinary-sink', rates: { Local: -1 } }] },
  ], boundaries: [], strictClosedMaterials: [P],
};
const components = partitionLinearGraph(disjoint);
const closedComponent = components.find((component) => component.materials.includes(P));
const ordinaryComponent = components.find((component) => component.materials.includes('Local'));
check('分量拆分保留相关闭合材料，普通独立分量不被误加限制', components.length === 2
  && isDeepStrictEqual(closedComponent?.graph.strictClosedMaterials, [P])
  && ordinaryComponent?.graph.strictClosedMaterials == null
  && solveIntMinMax(closedComponent!.graph).status === 'conflict'
  && solveIntMinMax(ordinaryComponent!.graph).status === 'determined', components);
const cacheContext = { conditionalInputMaterials: [], canvasConditionalInputMaterials: [] };
check('新增或移除闭合元数据会使分量缓存失效',
  linearComponentSolveCacheKey(surplus, cacheContext) !== linearComponentSolveCacheKey(strictSurplus, cacheContext));

for (const [name, solver] of [['linear', solve], ['min/max', solveMinMax], ['integer', solveIntMinMax]] as const) {
  let refused = false;
  try { solver({ ...strictSurplus, boundaries: [{ material: P, exportOnly: true }] }); }
  catch (error) { refused = error instanceof Error && error.message.includes('Strictly closed material'); }
  check(`${name}拒绝把外部边界注入严格账本的非法Graph`, refused);
}
const diagnostics = analyzeSolverConflict(strictSurplus, blockedSurplus, {
  canvasMaterialIds: new Set(), canvasProcessIds: new Set(['deposit', 'withdraw']),
});
check('冲突诊断不会向用户推荐给不可见账本加断点或补入', diagnostics.length > 0
  && diagnostics.every((diagnostic) => diagnostic.remedies.every((remedy) => (
    !('materialNodeId' in remedy.action) || remedy.action.materialNodeId !== P
  ))), diagnostics);

if (failures) throw new Error(`${failures} strict closed material checks failed`);
console.log('\n严格闭合材料核心检查全部通过 ✅');
