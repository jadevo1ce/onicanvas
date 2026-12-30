// 断点只传递可用供给：副产物数目不能选定同优路线，gross 吞吐不能代替净供给。
// 只检查公开求解结果，不依赖断点分区、目标或查询的内部表示。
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
const recipeOf = (result: SolveResult, driver: string, recipe: string) => result.scales
  .find((entry) => entry.driver === driver && entry.recipe === recipe);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((entry) => entry.material === material);
const certified = (result: SolveResult) => result.status === 'determined'
  && result.verification?.complete === true && result.integerSearch?.complete !== false;
const rangeIs = (
  quantity: { determined: boolean; indeterminateReason?: string; range?: { min: number; max: number } } | undefined,
  minimum: number,
  maximum: number,
) => quantity?.determined === false && quantity.indeterminateReason === 'multiple-solutions'
  && near(quantity.range?.min, minimum) && near(quantity.range?.max, maximum);
const breakpoint = (material: string): Boundary => ({
  material, balanceBreakpoint: true, exportOnly: true, exportPriority: 1,
});
const ordered = (source: Graph, reversed: boolean): Graph => {
  const graph = structuredClone(source);
  if (reversed) {
    graph.drivers.reverse();
    graph.boundaries.reverse();
    graph.drivers.forEach((driver) => driver.recipes.reverse());
  }
  return graph;
};

// 同一台设备可联合产 A+B，也可产等量 C。各产物都能加工，不能因为前者
// 生成两个断点接口、后者只生成一个接口，就把副产物数量当成路线偏好。
const coproductChoice: Graph = {
  drivers: [
    { id: 'source', fixedCount: 1, recipes: [{ id: 'AB', rates: { A: 1, B: 1 } }, { id: 'C', rates: { C: 2 } }] },
    { id: 'useA', recipes: [{ id: 'useA', rates: { A: -1, ProductA: 1 } }] },
    { id: 'useB', recipes: [{ id: 'useB', rates: { B: -1, ProductB: 1 } }] },
    { id: 'useC', recipes: [{ id: 'useC', rates: { C: -1, ProductC: 1 } }] },
  ],
  boundaries: [breakpoint('A'), breakpoint('B'), breakpoint('C'),
    { material: 'ProductA', exportOnly: true },
    { material: 'ProductB', exportOnly: true },
    { material: 'ProductC', exportOnly: true }],
};
for (const reversed of [false, true]) {
  const label = reversed ? '逆序' : '正序';
  const graph = ordered(coproductChoice, reversed);
  const before = structuredClone(graph);
  const result = solveIntMinMax(graph);
  const ab = recipeOf(result, 'source', 'AB');
  const c = recipeOf(result, 'source', 'C');
  check(`${label}联合产1A＋1B与产2C的同优路线均保留0..1`,
    result.status === 'underdetermined' && result.verification?.complete === true
      && rangeIs(ab, 0, 1) && rangeIs(c, 0, 1)
      && near((ab?.value ?? NaN) + (c?.value ?? NaN), 1),
    result.scales);
  check(`${label}下游承接整个供给解空间，A/B为0..1、C为0..2`,
    ['A', 'B', 'C'].every((material) => {
      const maximum = material === 'C' ? 2 : 1;
      const id = `use${material}`;
      return rangeIs(recipeOf(result, id, id), 0, maximum)
        && result.edges.filter((edge) => edge.driver === id).length === 2
        && result.edges.filter((edge) => edge.driver === id).every((edge) => rangeIs(edge, 0, maximum))
        && rangeIs(externalOf(result, `Product${material}`), -maximum, 0);
    }),
    { scales: result.scales, edges: result.edges, externals: result.externals });
  check(`${label}相关份额保持一致且所有原料加工完，不能只挑代表解的一条路线`,
    near(recipeOf(result, 'useA', 'useA')?.value, ab?.value ?? NaN)
      && near(recipeOf(result, 'useB', 'useB')?.value, ab?.value ?? NaN)
      && near(recipeOf(result, 'useC', 'useC')?.value, 2 * (c?.value ?? NaN))
      && ['A', 'B', 'C'].every((material) => {
        const external = externalOf(result, material);
        return external?.determined === true && near(external.value, 0);
      }),
    { scales: result.scales, externals: result.externals });
  check(`${label}派生接口不改写联合产物源图`, isDeepStrictEqual(graph, before));
}

const consumer: Graph['drivers'][number] = {
  id: 'consumer', capCount: 2,
  recipes: [{ id: 'useX', rates: { X: -1, P: 1 } }, { id: 'useY', rates: { Y: -1, P: 1 } }],
};
const manualSupply = (supplyX: number): Graph => ({
  drivers: [structuredClone(consumer)],
  boundaries: [
    { material: 'X', maxImport: supplyX, maximizeImport: true, importOnly: true },
    { material: 'Y', maxImport: 10, maximizeImport: true, importOnly: true },
    { material: 'P', exportOnly: true },
  ],
});
const grossSupply: Graph = {
  drivers: [
    { id: 'sourceX', fixedCount: 1, recipes: [{
      id: 'sourceX', rates: { X: 1 }, materialFlows: { X: { input: 9, output: 10 } },
    }] },
    { id: 'sourceY', fixedCount: 1, recipes: [{ id: 'sourceY', rates: { Y: 10 } }] },
    consumer,
  ],
  boundaries: [breakpoint('X'), breakpoint('Y'), { material: 'P', exportOnly: true }],
};
for (const reversed of [false, true]) {
  const label = reversed ? '逆序' : '正序';
  const graph = ordered(grossSupply, reversed);
  const manual = ordered(manualSupply(1), reversed);
  const before = structuredClone({ graph, manual });
  const result = solveIntMinMax(graph);
  const direct = solveIntMinMax(manual);
  check(`${label}9入10出的X来源只提供净供给1，与手动X1/Y10得到同样的2/11、20/11`,
    certified(result) && certified(direct)
      && near(recipeOf(result, 'consumer', 'useX')?.value, 2 / 11)
      && near(recipeOf(result, 'consumer', 'useY')?.value, 20 / 11)
      && ['useX', 'useY'].every((recipe) => near(
        recipeOf(result, 'consumer', recipe)?.value,
        recipeOf(direct, 'consumer', recipe)?.value ?? NaN,
      ))
      && near(externalOf(direct, 'X')?.value, 2 / 11)
      && near(externalOf(direct, 'Y')?.value, 20 / 11),
    { actual: result.scales, manual: direct.scales, verification: result.verification });
  const sourceX = result.edges.find((edge) => edge.driver === 'sourceX' && edge.material === 'X');
  check(`${label}供给按净额分配时仍保留真实gross两侧9/10，并分别结算X/Y余量`,
    sourceX?.determined === true && near(sourceX.value, 1)
      && sourceX.materialFlow?.input.determined === true && near(sourceX.materialFlow.input.value, 9)
      && sourceX.materialFlow.output.determined === true && near(sourceX.materialFlow.output.value, 10)
      && near(externalOf(result, 'X')?.value, -9 / 11)
      && near(externalOf(result, 'Y')?.value, -90 / 11)
      && near(externalOf(result, 'P')?.value, -2)
      && result.externals.every((entry) => entry.value <= 1e-7),
    { sourceX, externals: result.externals });
  check(`${label}gross派生供给与手动边界都不改写源图`, isDeepStrictEqual({ graph, manual }, before));
}

// X的供给拆成1和9两个来源，仍只有一份实际消费量。若把同一份X消费同时
// 记给两个来源，就会改变它与Y的公平利用比例；手动X10/Y10是独立对照。
const sharedMaterialSupply: Graph = {
  drivers: [
    { id: 'smallX', fixedCount: 1, recipes: [{ id: 'smallX', rates: { X: 1 } }] },
    { id: 'largeX', fixedCount: 1, recipes: [{ id: 'largeX', rates: { X: 9 } }] },
    { id: 'sourceY', fixedCount: 1, recipes: [{ id: 'sourceY', rates: { Y: 10 } }] },
    consumer,
  ],
  boundaries: [breakpoint('X'), breakpoint('Y'), { material: 'P', exportOnly: true }],
};
for (const reversed of [false, true]) {
  const label = reversed ? '逆序' : '正序';
  const graph = ordered(sharedMaterialSupply, reversed);
  const manual = ordered(manualSupply(10), reversed);
  const before = structuredClone({ graph, manual });
  const result = solveIntMinMax(graph);
  const direct = solveIntMinMax(manual);
  check(`${label}同物质多来源共享实际使用量，1＋9与10合并供给的公平分配一致`,
    certified(result) && certified(direct)
      && ['useX', 'useY'].every((recipe) => near(recipeOf(result, 'consumer', recipe)?.value, 1)
        && near(recipeOf(direct, 'consumer', recipe)?.value, 1)),
    { actual: result.scales, manual: direct.scales, verification: result.verification });
  check(`${label}共享来源不能重复记功或重复耗料，X/Y各余9且总加工2`,
    near(externalOf(result, 'X')?.value, -9)
      && near(externalOf(result, 'Y')?.value, -9)
      && near(externalOf(result, 'P')?.value, -2)
      && isDeepStrictEqual({ graph, manual }, before),
    result.externals);
}

if (failures > 0) process.exit(1);
console.log('\n平衡断点供给分配与真实多解检查全部通过 ✅');
