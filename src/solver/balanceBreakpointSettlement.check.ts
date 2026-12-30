// 平衡断点剪开模型回归：保留原物质净约束，整数数量与连续流量共同参与求解。
// 重点覆盖多个断点、净外补保护以及同一配方同时输入/输出同种物质时的完整最优面。
import { isDeepStrictEqual } from 'node:util';
import { solveIntMinMax, type Boundary, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const scaleOf = (result: SolveResult, driver: string) => result.scales
  .filter((scale) => scale.driver === driver)
  .reduce((sum, scale) => sum + scale.value, 0);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material);
const breakpoint = (material: string): Boundary => ({
  material,
  balanceBreakpoint: true,
  exportOnly: true,
  exportPriority: 1,
  directionOrigin: 'user',
});
const reverseGraph = (graph: Graph): Graph => ({
  ...graph,
  drivers: [...graph.drivers].reverse().map((driver) => ({
    ...driver,
    recipes: [...driver.recipes].reverse(),
  })),
  boundaries: [...graph.boundaries].reverse(),
});
const withoutSettlement = (graph: Graph): Graph => ({
  ...graph,
  boundaries: graph.boundaries.map((boundary) => ({ ...boundary, balanceBreakpoint: undefined })),
});

// 若只把断点拆成两个不受约束的自由口，求解器会为了少走生产路线而从 M 直接进口。
// 原 M 的 exportOnly 必须继续约束净额，使容量 1 的生产者仍运行 1。
const mustKeepInternalSupply: Graph = {
  drivers: [
    { id: 'Source', capCount: 1, recipes: [{ id: 'Source:r', rates: { Raw: -1, M: 1 } }] },
    { id: 'Consumer', fixedCount: 1, discrete: true, recipes: [{ id: 'Consumer:r', rates: { M: -1, Product: 1 } }] },
  ],
  boundaries: [{ material: 'Raw' }, breakpoint('M'), { material: 'Product' }],
};
const supply = solveIntMinMax(mustKeepInternalSupply);
check('拆口不能替代既有图内生产者或在仅输出断点新增净进口',
  supply.status === 'determined'
    && near(scaleOf(supply, 'Source'), 1)
    && near(scaleOf(supply, 'Consumer'), 1)
    && near(externalOf(supply, 'Raw')?.value, 1)
    && near(externalOf(supply, 'M')?.value, 0),
  supply);

// M:left 与 M:right 是两个节点身份，即使同属一个基础物质也必须分别守恒。
// 左侧有 3 单位盈余不能授权右侧跳过自己的生产者、直接补入 1 单位。
const separateMaterialNodes: Graph = {
  drivers: [
    { id: 'LeftSource', fixedCount: 1, recipes: [{ id: 'LeftSource:r', rates: { 'M:left': 3 } }] },
    { id: 'RightSource', capCount: 1, recipes: [{ id: 'RightSource:r', rates: { Raw: -1, 'M:right': 1 } }] },
    { id: 'RightConsumer', fixedCount: 1, recipes: [{ id: 'RightConsumer:r', rates: { 'M:right': -1, Product: 1 } }] },
  ],
  boundaries: [breakpoint('M:left'), breakpoint('M:right'), { material: 'Raw' }, { material: 'Product' }],
};
for (const [order, graph] of [
  ['正序', separateMaterialNodes],
  ['逆序', reverseGraph(separateMaterialNodes)],
] as const) {
  const result = solveIntMinMax(graph);
  check(`${order}两个断点按节点各自结算，不把一处盈余抵掉另一处的未授权缺料`,
    result.status === 'determined'
      && near(scaleOf(result, 'RightSource'), 1)
      && near(externalOf(result, 'M:left')?.value, -3)
      && near(externalOf(result, 'M:right')?.value, 0),
    result);
}
const unavailableRight = solveIntMinMax({
  ...separateMaterialNodes,
  drivers: separateMaterialNodes.drivers.map((driver) => driver.id === 'RightSource'
    ? { ...driver, capCount: 0.5 }
    : driver),
});
check('另一处同物质有盈余时，真实容量短缺仍不能通过拆口互抵变成可解',
  unavailableRight.status === 'conflict',
  unavailableRight);

// 两个回路共享固定 Anchor，剪开 Feed 后仍经 Product/Support 相连，不能把本区
// Feed 盈余再当成新的输入驱动。每路只需一株满足 Product=100；1000 Token 仍全部
// 进入 Converter，产生 Feed=4000，消费600后在断点留下3400。
// 不启用剪开的控制图仍由低优先级 Feed 排放推动额外种植，得到6株、Converter=9。
// Converter 同时产 Support；Anchor 只需一半，因此闭环需要真实副产物余量口。
// Press 的容量为 1，明确限制 Crop 的去处，避免把余量转移成额外 Product。
const coupledBreakpoints = (): Graph => {
  const anchorRates: Record<string, number> = {};
  const drivers: Graph['drivers'] = [];
  const boundaries: Boundary[] = [];
  for (const side of ['A', 'B']) {
    anchorRates[`Token:${side}`] = 1000;
    anchorRates[`Product:${side}`] = -100;
    anchorRates[`Support:${side}`] = -0.05;
    drivers.push(
      { id: `Converter:${side}`, recipes: [{ id: `Converter:${side}:r`, rates: { [`Token:${side}`]: -100, [`Feed:${side}`]: 400, [`Support:${side}`]: 0.01 } }] },
      { id: `Plant:${side}`, discrete: true, recipes: [{ id: `Plant:${side}:r`, rates: { [`Feed:${side}`]: -600, [`Crop:${side}`]: 100 } }] },
      { id: `Press:${side}`, capCount: 1, recipes: [{ id: `Press:${side}:r`, rates: { [`Crop:${side}`]: -100, [`Product:${side}`]: 100 } }] },
    );
    boundaries.push(breakpoint(`Feed:${side}`));
  }
  return {
    drivers: [{ id: 'Anchor', fixedCount: 1, recipes: [{ id: 'Anchor:r', rates: anchorRates }] }, ...drivers],
    boundaries,
  };
};
const twoCuts = coupledBreakpoints();
const inputBefore = structuredClone(twoCuts);
const originalPlan = solveIntMinMax(withoutSettlement(twoCuts));
check('未剪开控制图选择每路 6 株，低优先级排放会把连续 Converter 留在 9',
  originalPlan.status === 'determined'
    && ['A', 'B'].every((side) => (
      near(scaleOf(originalPlan, `Plant:${side}`), 6)
      && near(scaleOf(originalPlan, `Converter:${side}`), 9)
    )),
  originalPlan);
for (const [order, graph] of [
  ['正序', twoCuts],
  ['逆序', reverseGraph(twoCuts)],
] as const) {
  const result = solveIntMinMax(graph);
  check(`${order}同一区域的两个断点不自增供给，每路按需种 1 株并把 Token 全部转换`,
    result.status === 'determined'
      && ['A', 'B'].every((side) => (
        near(scaleOf(result, `Plant:${side}`), 1)
        && near(scaleOf(result, `Converter:${side}`), 10)
        && near(scaleOf(result, `Press:${side}`), 1)
        && near(externalOf(result, `Feed:${side}`)?.value, -3400)
        && near(externalOf(result, `Token:${side}`)?.value ?? 0, 0)
        && near(externalOf(result, `Crop:${side}`)?.value ?? 0, 0)
      )),
    result);
}
check('断点剪开求解不改写调用者的 Graph',
  isDeepStrictEqual(twoCuts, inputBefore),
  twoCuts);

// Router 总规模固定 1。plain 的 M 产 2、耗 0，并产 K=6；recycle 的 M 产 5、耗 3，K=0。
// 未剪开的控制图只看净 M=2，唯一选择少产 K 的 recycle；剪开后两条路线的真实
// 进出流量总量均为 8，因此整个 0..1 配方分配面等价。M 的净额始终为 -2，不能把
// gross 产出范围 [2,5] 和输入范围 [0,3] 独立相减、伪造一个欠定净额。
const grossFace: Graph = {
  drivers: [{
    id: 'Router',
    fixedCount: 1,
    recipes: [
      { id: 'plain', rates: { M: 2, K: 6 }, materialFlows: { M: { input: 0, output: 2 } } },
      { id: 'recycle', rates: { M: 2, K: 0 }, materialFlows: { M: { input: 3, output: 5 } } },
    ],
  }],
  boundaries: [breakpoint('M'), { material: 'K' }],
};
const grossPlan = solveIntMinMax(withoutSettlement(grossFace));
check('未启用剪开时 gross 元数据不改写净流控制图，仍唯一选 recycle',
  grossPlan.status === 'determined'
    && near(grossPlan.scales.find((scale) => scale.recipe === 'recycle')?.value, 1)
    && grossPlan.edges.every((edge) => edge.materialFlow == null),
  grossPlan);
for (const [order, graph] of [
  ['正序', grossFace],
  ['逆序', reverseGraph(grossFace)],
] as const) {
  const result = solveIntMinMax(graph);
  const netM = externalOf(result, 'M');
  const netK = externalOf(result, 'K');
  check(`${order}同配方输入 3 输出 5 按 gross 求最优面，不能沿用净流控制图的唯一配方`,
    result.status === 'underdetermined'
      && result.scales.every((scale) => !scale.determined)
      && netK?.determined === false
      && near(netK.range?.min, -6)
      && near(netK.range?.max, 0),
    result);
  check(`${order}原物质净额在重算后的完整最优面仍恒为 -2，不拼接两侧独立范围`,
    netM?.determined === true
      && near(netM.value, -2)
      && (netM.range == null || (near(netM.range.min, -2) && near(netM.range.max, -2))),
    netM);
  const materialEdges = result.edges.filter((edge) => edge.driver === 'Router' && edge.material === 'M');
  const materialEdge = materialEdges[0];
  const sides = materialEdge?.materialFlow;
  check(`${order}净边确定为 2 时仍分别认证欠定的输入 [0,3] 与输出 [2,5]`,
    materialEdges.length === 1
      && materialEdge?.determined === true
      && materialEdge.dir === 'out'
      && near(materialEdge.value, 2)
      && sides?.input.determined === false
      && sides.output.determined === false
      && near(sides.input.range?.min, 0)
      && near(sides.input.range?.max, 3)
      && near(sides.output.range?.min, 2)
      && near(sides.output.range?.max, 5)
      && near(sides.output.value - sides.input.value, 2),
    materialEdges);
}

const fixedGross = solveIntMinMax({
  ...grossFace,
  drivers: grossFace.drivers.map((driver) => ({
    ...driver,
    recipes: driver.recipes.filter((recipe) => recipe.id === 'recycle'),
  })),
});
const fixedGrossEdge = fixedGross.edges.find((edge) => edge.driver === 'Router' && edge.material === 'M');
check('固定配方的输入 3、输出 5 与净输出 2 均各自确定',
  fixedGross.status === 'determined'
    && fixedGrossEdge?.determined === true
    && near(fixedGrossEdge.value, 2)
    && fixedGrossEdge.materialFlow?.input.determined === true
    && near(fixedGrossEdge.materialFlow.input.value, 3)
    && fixedGrossEdge.materialFlow.output.determined === true
    && near(fixedGrossEdge.materialFlow.output.value, 5),
  fixedGrossEdge);

// M 的净系数为零也有真实进出流量。保留 gross 后，循环 M 的 3+3 与另一配方的
// K=6 在普通叶子成本上等价；丢掉净零物质会错误地把 recycle 认证成唯一方案。
const zeroNetGross: Graph = {
  drivers: [{
    id: 'ZeroNetRouter',
    fixedCount: 1,
    recipes: [
      { id: 'plain', rates: { K: 6 }, materialFlows: { M: { input: 0, output: 0 } } },
      { id: 'recycle', rates: {}, materialFlows: { M: { input: 3, output: 3 } } },
    ],
  }],
  boundaries: [breakpoint('M'), { material: 'K' }],
};
for (const [order, graph] of [
  ['正序', zeroNetGross],
  ['逆序', reverseGraph(zeroNetGross)],
] as const) {
  const result = solveIntMinMax(graph);
  const netM = externalOf(result, 'M');
  const netK = externalOf(result, 'K');
  check(`${order}净系数未出现在 rates 中的同材进出仍参与剪开目标和欠定认证`,
    result.status === 'underdetermined'
      && result.scales.every((scale) => !scale.determined)
      && netM?.determined === true
      && near(netM.value, 0)
      && netK?.determined === false
      && near(netK.range?.min, -6)
      && near(netK.range?.max, 0),
    result);
  const materialEdges = result.edges.filter((edge) => edge.driver === 'ZeroNetRouter' && edge.material === 'M');
  const materialEdge = materialEdges[0];
  const sides = materialEdge?.materialFlow;
  check(`${order}净零物质仍保留一条确定的净边及两侧 [0,3] 欠定流量`,
    materialEdges.length === 1
      && materialEdge?.determined === true
      && near(materialEdge.value, 0)
      && sides?.input.determined === false
      && sides.output.determined === false
      && near(sides.input.range?.min, 0)
      && near(sides.input.range?.max, 3)
      && near(sides.output.range?.min, 0)
      && near(sides.output.range?.max, 3)
      && near(sides.output.value - sides.input.value, 0),
    materialEdges);
}

console.log(failures === 0
  ? '\n平衡断点拆口约束与最优面回归全部通过 ✅'
  : `\n平衡断点拆口约束与最优面回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
