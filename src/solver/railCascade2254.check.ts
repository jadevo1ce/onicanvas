// 用户 2254 画布的脱 UI 线性图回归：熟蛋轨道推动灯喙鱼，再经磷矿轨道推动
// 拟壁虎与芳香百合。保留完整 31-driver 连通分量，避免最小图遗漏分支余量域交互。
import fixture from './fixtures/rail-cascade-2254.graph.json';
import { solveIntMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

const graph = fixture as unknown as Graph;
let failures = 0;

const near = (actual: number | undefined, expected: number, tolerance = 1e-8) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

const check = (label: string, condition: boolean, detail: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};

const totalOf = (result: SolveResult, driverId: string) => result.scales
  .filter((scale) => scale.driver === driverId)
  .reduce((sum, scale) => sum + scale.value, 0);

const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material)?.value ?? 0;

const run = (candidate: Graph) => {
  const started = performance.now();
  const result = solveIntMinMax(candidate);
  return { result, elapsedMs: performance.now() - started };
};

const shuffled = <T>(values: T[], seed: number): T[] => {
  let state = seed >>> 0;
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const target = state % (index + 1);
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
};

const samePublicSolution = (left: SolveResult, right: SolveResult): boolean => {
  const scaleMap = (result: SolveResult) => new Map(result.scales.map((scale) => [
    `${scale.driver}\0${scale.recipe}`,
    scale,
  ] as const));
  const externalMap = (result: SolveResult) => new Map(result.externals.map((external) => [
    external.material,
    external,
  ] as const));
  const leftScales = scaleMap(left), rightScales = scaleMap(right);
  const leftExternals = externalMap(left), rightExternals = externalMap(right);
  return left.status === right.status
    && left.integerSearch?.complete === right.integerSearch?.complete
    && leftScales.size === rightScales.size
    && [...leftScales].every(([key, value]) => {
      const other = rightScales.get(key);
      return other != null && near(value.value, other.value, 1e-7) && value.determined === other.determined;
    })
    && leftExternals.size === rightExternals.size
    && [...leftExternals].every(([key, value]) => {
      const other = rightExternals.get(key);
      return other != null && near(value.value, other.value, 1e-7) && value.determined === other.determined;
    });
};

const snapshot = ({ result, elapsedMs }: ReturnType<typeof run>) => ({
  status: result.status,
  fish: totalOf(result, 'proc_480'),
  drecko: totalOf(result, 'proc_567'),
  lily: totalOf(result, 'proc_588'),
  cookedEgg: externalOf(result, 'pool:#58a65c:CookedEgg'),
  phosphorite: externalOf(result, 'pool:#58a65c:Phosphorite'),
  integerSearch: result.integerSearch,
  elapsedMs: Math.round(elapsedMs),
});

const original = run(graph);
const reversed = run({
  ...graph,
  drivers: [...graph.drivers].reverse(),
  boundaries: [...graph.boundaries].reverse(),
});
const permuted = run({
  ...graph,
  drivers: shuffled(graph.drivers, 7),
  boundaries: shuffled(graph.boundaries, 7 ^ 0x9e3779b9),
});

for (const [label, solved] of [['原序', original], ['反序', reversed]] as const) {
  const { result } = solved;
  check(
    `${label}：灯喙鱼 3、拟壁虎 4、芳香百合 3`,
    result.status !== 'conflict'
      && near(totalOf(result, 'proc_480'), 3)
      && near(totalOf(result, 'proc_567'), 4)
      && near(totalOf(result, 'proc_588'), 3),
    snapshot(solved),
  );
  check(
    `${label}：熟蛋和磷矿轨道均不使用外部补入`,
    externalOf(result, 'pool:#58a65c:CookedEgg') <= 1e-8
      && externalOf(result, 'pool:#58a65c:Phosphorite') <= 1e-8,
    snapshot(solved),
  );
  check(
    `${label}：整数搜索在默认预算内完成证明`,
    result.integerSearch?.complete === true
      && result.integerSearch.exploredNodes < result.integerSearch.nodeBudget,
    snapshot(solved),
  );
}

check(
  'Driver/Boundary 反序不改变三个整数数量或轨道外补结果',
  near(totalOf(original.result, 'proc_480'), totalOf(reversed.result, 'proc_480'))
    && near(totalOf(original.result, 'proc_567'), totalOf(reversed.result, 'proc_567'))
    && near(totalOf(original.result, 'proc_588'), totalOf(reversed.result, 'proc_588'))
    && near(
      externalOf(original.result, 'pool:#58a65c:CookedEgg'),
      externalOf(reversed.result, 'pool:#58a65c:CookedEgg'),
    )
    && near(
      externalOf(original.result, 'pool:#58a65c:Phosphorite'),
      externalOf(reversed.result, 'pool:#58a65c:Phosphorite'),
    ),
  { original: snapshot(original), reversed: snapshot(reversed) },
);
check(
  '固定种子重排不改变全部配方规模、外部流或 determined 状态',
  samePublicSolution(original.result, permuted.result),
  { original: snapshot(original), permuted: snapshot(permuted) },
);

console.log(failures === 0
  ? '\n2254 真实轨道级联回归全部通过 ✅'
  : `\n2254 真实轨道级联回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
