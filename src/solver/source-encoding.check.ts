import { isDeepStrictEqual } from 'node:util';
import type { DriverNode, Graph, Mat } from '@engine-test/linsolve';
import { legacyBoundaryFlowMaterials } from '@engine-test/source-encoding';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const scope = (graph: Graph, seeds: readonly Mat[]) => [...legacyBoundaryFlowMaterials(graph, new Set(seeds))].sort();
const sameScope = (graph: Graph, seeds: readonly Mat[], expected: readonly Mat[]) => (
  isDeepStrictEqual(scope(graph, seeds), [...expected].sort())
);
const driver = (id: string, rates: Record<Mat, number>, extra: Partial<DriverNode> = {}): DriverNode => ({
  id, recipes: [{ id: `${id}:recipe`, rates }], ...extra,
});

// A legacy diamond target reaches its converter and the harvested item, but
// must not replace the plant's independent cultivation source equation.
const crop: Graph = {
  drivers: [
    driver('crusher', { item: -7500, diamond: 7500 }),
    driver('plant', { carbon: -8.333334, item: 10.416666666666668 }, { discrete: true }),
    driver('carbon-source', { feed: -2, carbon: 1 }),
    driver('other-inventory', { 'item-other-node': -1, unused: 1 }),
  ],
  boundaries: [{ material: 'diamond', minExport: 166.66666666666669 }],
};
const untouched = structuredClone(crop);
check('旧目标保留连续加工链，单配方整数植物另一侧仍可使用来源方程',
  sameScope(crop, ['diamond'], ['diamond', 'item']), scope(crop, ['diamond']));
check('材料按节点身份传播，不合并未连接的同类库存',
  !legacyBoundaryFlowMaterials(crop, new Set(['diamond'])).has('item-other-node'));
check('查询不修改原图、配方或传入的起点集合',
  isDeepStrictEqual(crop, untouched) && (() => {
    const seeds = new Set(['diamond']);
    const result = legacyBoundaryFlowMaterials(crop, seeds);
    result.add('temporary-result-only');
    return isDeepStrictEqual([...seeds], ['diamond']) && isDeepStrictEqual(crop, untouched);
  })());

const reordered: Graph = {
  drivers: [...crop.drivers].reverse().map((node) => ({
    ...node,
    recipes: [...node.recipes].reverse().map((recipe) => ({
      ...recipe, rates: Object.fromEntries(Object.entries(recipe.rates).reverse()),
    })),
  })),
  boundaries: [...crop.boundaries].reverse(),
};
check('节点、配方与端口乱序不改变编译范围',
  isDeepStrictEqual(scope(crop, ['diamond']), scope(reordered, ['diamond'])));

const temporaryCounts: Graph = {
  ...crop,
  drivers: crop.drivers.map((node) => ({
    ...node, fixedCount: node.discrete ? 16 : 1, fixedCountOrigin: 'solver',
  })),
};
check('整数分支和连续探针的临时固定值不改变原编译范围',
  isDeepStrictEqual(scope(crop, ['diamond']), scope(temporaryCounts, ['diamond'])));
const capacity: Graph = { ...crop, drivers: crop.drivers.map((node) => ({ ...node, capCount: 1 })) };
check('容量是上限，不能当成已知规模截断连续链',
  isDeepStrictEqual(scope(crop, ['diamond']), scope(capacity, ['diamond'])));

const fixedUser: Graph = {
  drivers: [
    driver('fixed-converter', { upstream: -2, target: 1 }, { fixedCount: 1, fixedCountOrigin: 'user' }),
    driver('upstream-source', { raw: -1, upstream: 1 }),
  ],
  boundaries: [{ material: 'target', minExport: 1 }],
};
check('用户固定的单配方连续节点可以隔离其两侧单位来源',
  sameScope(fixedUser, ['target'], ['target']));
const defaultOrigin = structuredClone(fixedUser);
delete defaultOrigin.drivers[0].fixedCountOrigin;
check('未显式标来源的旧固定值仍按用户固定处理',
  sameScope(defaultOrigin, ['target'], ['target']));
const solverOrigin = structuredClone(fixedUser);
solverOrigin.drivers[0].fixedCountOrigin = 'solver';
check('同一连续节点改为求解器临时固定时必须继续连通',
  sameScope(solverOrigin, ['target'], ['target', 'upstream', 'raw']));

for (const label of ['integer', 'user-fixed'] as const) {
  const allocation: Graph = {
    drivers: [{
      id: 'router',
      recipes: [
        { id: 'route-a', rates: { A: -1, target: 1 } },
        { id: 'route-b', rates: { B: -2, coproduct: 1 } },
      ],
      ...(label === 'integer' ? { discrete: true } : { fixedCount: 1, fixedCountOrigin: 'user' as const }),
    }],
    boundaries: [{ material: 'target', minExport: 1 }],
  };
  check(`${label === 'integer' ? '整数' : '用户固定总数'}多配方仍有分配自由，必须跨配方连接所有材料`,
    sameScope(allocation, ['target'], ['target', 'A', 'B', 'coproduct']));
}

const circulation: Graph = {
  drivers: [
    { id: 'recycler', recipes: [{ id: 'r', rates: { target: 1, recycled: 0, ordinary: 0 }, materialFlows: {
      recycled: { input: 3, output: 3 }, ordinary: { input: 5, output: 5 },
    } }] },
    driver('connected-source', { recycled: 1, feed: -1e-30, 'zero-only': 0 }),
  ],
  boundaries: [{ material: 'target', minExport: 1 }, { material: 'recycled', balanceBreakpoint: true }],
};
check('显式断点的同材净零双向流连接真实连续块，极小非零系数也不丢弃',
  sameScope(circulation, ['target'], ['target', 'recycled', 'feed']));
const ordinary = { ...circulation, boundaries: [{ material: 'target', minExport: 1 }] };
check('普通材料净零不因闲置gross元数据或零系数虚构连通关系',
  sameScope(ordinary, ['target'], ['target']));
check('没有缺失来源的边界时不扩大raw范围，孤立边界仍保留自身',
  sameScope(crop, [], []) && sameScope(crop, ['isolated'], ['isolated']));

if (failures > 0) process.exit(1);
console.log('\n旧边界来源编译范围检查全部通过 ✅');
