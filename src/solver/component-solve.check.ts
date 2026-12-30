// 独立线性分量必须各自执行词典序目标；共享 pool 与同一 Driver 多配方则不能误拆。
import {
  createLinearComponentSolveCache,
  linearComponentSolveCacheKey,
  partitionLinearGraph,
} from '@engine-test/component-solve';
import { solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const near = (actual: number | undefined, expected: number, tolerance = 1e-8) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `\n   ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const solveComponents = (graph: Graph) => partitionLinearGraph(graph).map((component) => ({
  ...component,
  result: solveIntMinMax(component.graph),
}));
const scaleOf = (result: SolveResult | undefined, recipe: string) => (
  result?.scales.find((scale) => scale.recipe === recipe)?.value
);

// A 的固定供给最多只能使用 50%；B 有「两路都使用 60%」和「一路 50%、一路 100%」两种配方。
// 整图求解会先被 A 把全局最低利用率锁在 50%，再错误地让 B 追求总利用量而选 skew。
// B 作为独立分量时应拥有自己的最低利用率目标，因此选 fair。
const objectivePollutionGraph: Graph = {
  drivers: [
    {
      id: 'A',
      fixedCount: 1,
      recipes: [{ id: 'A:r', rates: { AFeed: -0.5, AOut: 1, SharedZero: 0 } }],
    },
    {
      id: 'B',
      fixedCount: 1,
      recipes: [
        { id: 'B:fair', rates: { B1: -0.6, B2: -0.6, BOut: 1, SharedZero: 0 } },
        { id: 'B:skew', rates: { B1: -0.5, B2: -1, BOut: 1, SharedZero: 0 } },
      ],
    },
  ],
  boundaries: [
    { material: 'AFeed', maxImport: 1, maximizeImport: true, importOnly: true },
    { material: 'AOut', exportOnly: true },
    { material: 'B1', maxImport: 1, maximizeImport: true, importOnly: true },
    { material: 'B2', maxImport: 1, maximizeImport: true, importOnly: true },
    { material: 'BOut', exportOnly: true },
  ],
};
const global = solveIntMinMax(objectivePollutionGraph);
const components = solveComponents(objectivePollutionGraph);
const componentB = components.find((component) => component.driverIds.includes('B'))?.result;
check('零速率同名键不构成 incidence，A/B 被识别为两个独立分量',
  components.length === 2,
  components.map((component) => component.driverIds));
check('回归前提：整图目标会污染 B，错误选择 skew',
  near(scaleOf(global, 'B:fair'), 0) && near(scaleOf(global, 'B:skew'), 1),
  global.scales);
check('分量各自优化后 B 选择 fair，不再受 A 的 50% 瓶颈影响',
  near(scaleOf(componentB, 'B:fair'), 1) && near(scaleOf(componentB, 'B:skew'), 0),
  componentB?.scales);

const poolGraph: Graph = {
  drivers: [
    { id: 'Deposit', fixedCount: 1, recipes: [{ id: 'deposit', rates: { Local: -1, 'pool:x:M': 1 } }] },
    { id: 'Withdraw', fixedCount: 1, recipes: [{ id: 'withdraw', rates: { 'pool:x:M': -1, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'Local', importOnly: true },
    { material: 'Product', exportOnly: true },
  ],
};
check('共享 pool:* 键会把画布上不可见连接的存入/取出保留在同一分量',
  partitionLinearGraph(poolGraph).length === 1,
  partitionLinearGraph(poolGraph));

const multiRecipeGraph: Graph = {
  drivers: [{
    id: 'Multi',
    fixedCount: 1,
    recipes: [
      { id: 'left', rates: { A: -1, B: 1 } },
      { id: 'right', rates: { C: -1, D: 1 } },
    ],
  }],
  boundaries: ['A', 'B', 'C', 'D'].map((material) => ({ material })),
};
check('同一 Driver 的多配方即使不共享物质也保持一个分量',
  partitionLinearGraph(multiRecipeGraph).length === 1,
  partitionLinearGraph(multiRecipeGraph));

// 两个过程都在同一个断点上等量进出。虽然净系数为 0，剪开后仍有共享的
// 两侧吞吐和目标，必须一起求解，不能被普通“零系数不连通”的规则丢掉。
const zeroNetBreakpointGraph: Graph = {
  drivers: ['A', 'B'].map((id) => ({
    id,
    fixedCount: 1,
    recipes: [{
      id: `${id}:circulate`,
      rates: { Shared: 0, [`${id}:out`]: 1 },
      materialFlows: { Shared: { input: 3, output: 3 } },
    }],
  })),
  boundaries: [
    { material: 'Shared', balanceBreakpoint: true, exportOnly: true },
    { material: 'A:out', exportOnly: true },
    { material: 'B:out', exportOnly: true },
  ],
};
check('断点同材等量进出保留共享分量，不因净系数零而拆散两侧目标',
  partitionLinearGraph(zeroNetBreakpointGraph).length === 1,
  partitionLinearGraph(zeroNetBreakpointGraph));
const noBreakpointGraph: Graph = {
  ...zeroNetBreakpointGraph,
  boundaries: zeroNetBreakpointGraph.boundaries.filter((boundary) => boundary.material !== 'Shared'),
};
check('普通共享物质的真实双向吞吐也保留同一分量，与运输视图归并一致',
  partitionLinearGraph(noBreakpointGraph).length === 1,
  partitionLinearGraph(noBreakpointGraph));

const thermalSidecarGraph: Graph = {
  drivers: [
    { id: 'Warm', recipes: [{ id: 'warm', rates: { Water: -1, WarmWater: 1 } }] },
    { id: 'Cool', recipes: [{ id: 'cool', rates: { Brine: -1, CoolBrine: 1 } }] },
  ],
  boundaries: ['Water', 'WarmWater', 'Brine', 'CoolBrine'].map((material) => ({ material })),
};
check('共享 thermalPending Heat 侧车会合并原本独立的物料分量',
  partitionLinearGraph(thermalSidecarGraph, [
    { driverId: 'Warm', material: 'shared-heat-node' },
    { driverId: 'Cool', material: 'shared-heat-node' },
  ]).length === 1,
  partitionLinearGraph(thermalSidecarGraph));

check('同一可见节点的合成 Driver 可只建立发布依赖而不伪造物料系数',
  partitionLinearGraph(thermalSidecarGraph, [
    { driverId: 'Warm', peerDriverId: 'Cool' },
  ]).length === 1,
  partitionLinearGraph(thermalSidecarGraph));

// 分量结果缓存必须与求解后的可变对象隔离，并准确记录命中/未命中。
const cloneCache = createLinearComponentSolveCache<{ nested: { value: number }; values: number[] }>();
const sourceValue = { nested: { value: 1 }, values: [2, 3] };
cloneCache.set('component:A', sourceValue);
sourceValue.nested.value = 999;
sourceValue.values.push(999);
const firstCachedValue = cloneCache.get('component:A');
const firstCachedValueWasClean = firstCachedValue?.nested.value === 1
  && firstCachedValue.values.length === 2;
if (firstCachedValue) {
  firstCachedValue.nested.value = 777;
  firstCachedValue.values.push(777);
}
const secondCachedValue = cloneCache.get('component:A');
const missingCachedValue = cloneCache.get('component:missing');
check('缓存写入与命中均深拷贝，调用方修改不会污染后续命中',
  firstCachedValueWasClean
    && secondCachedValue?.nested.value === 1
    && secondCachedValue.values.length === 2,
  { firstCachedValue, secondCachedValue });
check('缓存准确记录命中、未命中与当前容量',
  missingCachedValue === undefined
    && cloneCache.stats().hits === 2
    && cloneCache.stats().misses === 1
    && cloneCache.stats().size === 1,
  cloneCache.stats());

// 命中会刷新最近使用顺序；容量满后只淘汰最久未使用的一项。
const lruCache = createLinearComponentSolveCache<{ value: number }>(2);
lruCache.set('A', { value: 1 });
lruCache.set('B', { value: 2 });
lruCache.get('A');
lruCache.set('C', { value: 3 });
const evictedB = lruCache.get('B');
const retainedA = lruCache.get('A');
const retainedC = lruCache.get('C');
check('有界 LRU 在命中后刷新顺序，只淘汰最久未使用项',
  lruCache.size === 2
    && evictedB === undefined
    && retainedA?.value === 1
    && retainedC?.value === 3,
  { evictedB, retainedA, retainedC, stats: lruCache.stats() });

const keyGraph: Graph = {
  drivers: [{
    id: 'KeyDriver',
    fixedCount: 1,
    recipes: [{
      id: 'KeyRecipe',
      rates: {
        Input: -1,
        Output: 1,
        NaNValue: Number.NaN,
        PositiveInfinity: Infinity,
        NegativeInfinity: -Infinity,
        NegativeZero: -0,
      },
    }],
  }],
  boundaries: [{ material: 'Input' }, { material: 'Output' }],
};
const keyContext = {
  conditionalInputMaterials: ['Input', 'Output', 'Input'],
  canvasConditionalInputMaterials: ['Output', 'Input'],
};
const baseCacheKey = linearComponentSolveCacheKey(keyGraph, keyContext);
const equivalentCacheKey = linearComponentSolveCacheKey(keyGraph, {
  conditionalInputMaterials: ['Output', 'Input'],
  canvasConditionalInputMaterials: ['Input', 'Output'],
});
const changedGraphCacheKey = linearComponentSolveCacheKey({
  ...keyGraph,
  drivers: keyGraph.drivers.map((driver) => ({ ...driver, fixedCount: 2 })),
}, keyContext);
const changedConditionalInputCacheKey = linearComponentSolveCacheKey(keyGraph, {
  ...keyContext,
  conditionalInputMaterials: ['Input'],
});
const changedCanvasConditionalInputCacheKey = linearComponentSolveCacheKey(keyGraph, {
  ...keyContext,
  canvasConditionalInputMaterials: ['Output'],
});
const zeroVariantCacheKey = linearComponentSolveCacheKey({
  ...keyGraph,
  drivers: keyGraph.drivers.map((driver) => ({
    ...driver,
    recipes: driver.recipes.map((recipe) => ({
      ...recipe,
      rates: { ...recipe.rates, NegativeZero: 0 },
    })),
  })),
}, keyContext);
check('缓存键把条件输入视作集合，同内容不同顺序仍稳定命中',
  equivalentCacheKey === baseCacheKey,
  { baseCacheKey, equivalentCacheKey });
check('Graph 或任一种当前分量条件输入配置变化都会使缓存失效',
  changedGraphCacheKey !== baseCacheKey
    && changedConditionalInputCacheKey !== baseCacheKey
    && changedCanvasConditionalInputCacheKey !== baseCacheKey,
  {
    graphChanged: changedGraphCacheKey !== baseCacheKey,
    conditionalChanged: changedConditionalInputCacheKey !== baseCacheKey,
    canvasConditionalChanged: changedCanvasConditionalInputCacheKey !== baseCacheKey,
  });
check('缓存键无损区分 JSON 会丢失的 -0 与 0 数值',
  zeroVariantCacheKey !== baseCacheKey,
  { baseCacheKey, zeroVariantCacheKey });

console.log(failures === 0
  ? '\n独立线性分量回归全部通过 ✅'
  : `\n独立线性分量回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
