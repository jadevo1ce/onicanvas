// 最优面回归：determined / range 必须基于完整主目标的最优面，
// 不能退化为只固定“离散总数 + 连续建筑总量”的更大可行面。
import { solveMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const near = (left: number, right: number, tolerance = 1e-6) => Math.abs(left - right) <= tolerance;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};

const routeGraph = (cheapPenalty: number, expensivePenalty: number, reverse = false): Graph => {
  const drivers: Graph['drivers'] = [
    {
      id: 'Source',
      fixedCount: 1,
      recipes: [{ id: 'Source:r', rates: { A: 1 } }],
    },
    {
      id: 'Cheap',
      recipes: [{ id: 'Cheap:r', rates: { A: -1, B: 1 } }],
    },
    {
      id: 'Expensive',
      recipes: [{ id: 'Expensive:r', rates: { A: -1, C: 1 } }],
    },
  ];
  const boundaries: Graph['boundaries'] = [
    { material: 'B', penalty: cheapPenalty },
    { material: 'C', penalty: expensivePenalty },
  ];
  return {
    drivers: reverse ? [...drivers].reverse() : drivers,
    boundaries: reverse ? [...boundaries].reverse() : boundaries,
  };
};

const scaleOf = (result: SolveResult, driver: string) => result.scales
  .filter((scale) => scale.driver === driver)
  .reduce((sum, scale) => sum + scale.value, 0);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material)?.value ?? 0;

const rangeSnapshot = (result: SolveResult) => result.edges
  .map((edge) => ({
    key: `${edge.driver}:${edge.material}`,
    determined: edge.determined,
    range: edge.range == null
      ? null
      : {
          min: Number(edge.range.min.toFixed(8)),
          max: Number(edge.range.max.toFixed(8)),
        },
  }))
  .sort((left, right) => left.key.localeCompare(right.key));

const numericSnapshot = (result: SolveResult) => ({
  scales: result.scales
    .map((scale) => ({ key: `${scale.driver}:${scale.recipe}`, value: Number(scale.value.toFixed(8)) }))
    .sort((left, right) => left.key.localeCompare(right.key)),
  externals: result.externals
    .map((external) => ({ material: external.material, value: Number(external.value.toFixed(8)) }))
    .sort((left, right) => left.material.localeCompare(right.material)),
  edges: result.edges
    .map((edge) => ({ key: `${edge.driver}:${edge.material}`, value: Number(edge.value.toFixed(8)) }))
    .sort((left, right) => left.key.localeCompare(right.key)),
});

console.log('\n① 主目标唯一选中便宜路线');
const unique = solveMinMax(routeGraph(0.001, 0.1));
check('便宜路线是完整主目标上的唯一解 → determined',
  unique.status === 'determined', unique);
check('唯一最优数值为 Cheap=1、Expensive=0',
  near(scaleOf(unique, 'Cheap'), 1)
    && near(scaleOf(unique, 'Expensive'), 0)
    && near(externalOf(unique, 'B'), -1)
    && near(externalOf(unique, 'C'), 0),
  numericSnapshot(unique));
check('唯一最优路线的规模、边与外部流都应被判定',
  unique.scales.every((scale) => scale.determined)
    && unique.edges.every((edge) => edge.determined)
    && unique.externals.every((external) => external.determined),
  {
    scales: unique.scales,
    edges: rangeSnapshot(unique),
    externals: unique.externals,
  });

console.log('\n② 接近求解容差但仍可分辨的成本差');
const nearCostForward = solveMinMax(routeGraph(0.001, 0.001005));
const nearCostReversed = solveMinMax(routeGraph(0.001, 0.001005, true));
for (const [label, result] of [
  ['正序', nearCostForward],
  ['反序', nearCostReversed],
] as const) {
  check(`${label}：5e-6 的成本差仍选 Cheap 且 determined`,
    result.status === 'determined'
      && near(scaleOf(result, 'Cheap'), 1)
      && near(scaleOf(result, 'Expensive'), 0),
    { status: result.status, values: numericSnapshot(result), ranges: rangeSnapshot(result) });
}
check('小成本差不受 drivers / boundaries 顺序影响',
  JSON.stringify(rangeSnapshot(nearCostForward)) === JSON.stringify(rangeSnapshot(nearCostReversed)), {
    forward: rangeSnapshot(nearCostForward),
    reversed: rangeSnapshot(nearCostReversed),
  });
const belowToleranceForward = solveMinMax(routeGraph(0.001, 0.00100005));
const belowToleranceReversed = solveMinMax(routeGraph(0.001, 0.00100005, true));
check('低于 1e-7 数值分辨率的成本差保守视为同成本，而非伪造唯一解',
  belowToleranceForward.status === 'underdetermined'
    && belowToleranceReversed.status === 'underdetermined', {
    forward: { status: belowToleranceForward.status, ranges: rangeSnapshot(belowToleranceForward) },
    reversed: { status: belowToleranceReversed.status, ranges: rangeSnapshot(belowToleranceReversed) },
  });

console.log('\n③ 无关的固定大成本');
const baseWithHugeConstant = routeGraph(0.001, 0.1);
const hugeConstant = solveMinMax({
  drivers: [
    ...baseWithHugeConstant.drivers,
    { id: 'Unrelated', fixedCount: 1, recipes: [{ id: 'Unrelated:r', rates: { D: 1 } }] },
  ],
  boundaries: [
    ...baseWithHugeConstant.boundaries,
    { material: 'D', penalty: 1e9 },
  ],
});
check('固定且无关的 1e9 目标常量不能吞掉路线差异',
  hugeConstant.status === 'determined'
    && near(scaleOf(hugeConstant, 'Cheap'), 1)
    && near(scaleOf(hugeConstant, 'Expensive'), 0),
  { status: hugeConstant.status, values: numericSnapshot(hugeConstant), ranges: rangeSnapshot(hugeConstant) });
check('大常量下 Cheap / Expensive 规模与边仍全部确定',
  hugeConstant.scales
    .filter((scale) => scale.driver === 'Cheap' || scale.driver === 'Expensive')
    .every((scale) => scale.determined)
    && hugeConstant.edges
      .filter((edge) => edge.driver === 'Cheap' || edge.driver === 'Expensive')
      .every((edge) => edge.determined),
  { scales: hugeConstant.scales, ranges: rangeSnapshot(hugeConstant) });

console.log('\n④ Phase 1 初始基含可行的大成本路线');
const phaseOneBasisGraph = (reverse = false): Graph => {
  const drivers: Graph['drivers'] = [
    { id: 'Source', fixedCount: 1, recipes: [{ id: 'Source:r', rates: { A: 1 } }] },
    { id: 'Huge', recipes: [{ id: 'Huge:r', rates: { A: -1, H: 1 } }] },
    { id: 'Medium', recipes: [{ id: 'Medium:r', rates: { A: -1, M: 1 } }] },
    { id: 'Free', recipes: [{ id: 'Free:r', rates: { A: -1, F: 1 } }] },
  ];
  const boundaries: Graph['boundaries'] = [
    { material: 'H', penalty: 1e9 },
    { material: 'M', penalty: 5e-7 },
    { material: 'F', penalty: 0 },
  ];
  return {
    drivers: reverse ? [...drivers].reverse() : drivers,
    boundaries: reverse ? [...boundaries].reverse() : boundaries,
  };
};
const phaseOneForward = solveMinMax(phaseOneBasisGraph());
const phaseOneReversed = solveMinMax(phaseOneBasisGraph(true));
for (const [label, result] of [
  ['正序', phaseOneForward],
  ['反序', phaseOneReversed],
] as const) {
  check(`${label}：大成本路线先入可行基时仍选择零成本 Free 路线`,
    result.status === 'determined'
      && near(scaleOf(result, 'Huge'), 0)
      && near(scaleOf(result, 'Medium'), 0)
      && near(scaleOf(result, 'Free'), 1),
    { status: result.status, values: numericSnapshot(result), ranges: rangeSnapshot(result) });
}
check('大成本初始基场景反序后 determined / range 完全一致',
  phaseOneForward.status === phaseOneReversed.status
    && JSON.stringify(rangeSnapshot(phaseOneForward)) === JSON.stringify(rangeSnapshot(phaseOneReversed)), {
    forward: rangeSnapshot(phaseOneForward),
    reversed: rangeSnapshot(phaseOneReversed),
  });

console.log('\n⑤ 真实同成本路线');
const tied = solveMinMax(routeGraph(0.01, 0.01));
const tiedNumeric = solveMinMax(routeGraph(0.01, 0.01), { exactVerification: false });
const tiedCheap = tied.edges.find((edge) => edge.driver === 'Cheap' && edge.material === 'B');
const tiedExpensive = tied.edges.find((edge) => edge.driver === 'Expensive' && edge.material === 'C');
check('真实同成本路线在精确测试与线上数值模式均为 underdetermined',
  tied.status === 'underdetermined' && tiedNumeric.status === 'underdetermined', {
    exact: tied.status,
    numeric: tiedNumeric.status,
  });
check('两条同成本路线的可行范围均为 [0, 1]',
  tiedCheap?.determined === false
    && tiedExpensive?.determined === false
    && near(tiedCheap.range?.min ?? Number.NaN, 0)
    && near(tiedCheap.range?.max ?? Number.NaN, 1)
    && near(tiedExpensive.range?.min ?? Number.NaN, 0)
    && near(tiedExpensive.range?.max ?? Number.NaN, 1),
  rangeSnapshot(tied));

console.log('\n⑥ 建筑与外补的完整目标同成本');
const buildOrImportGraph: Graph = {
  drivers: [
    {
      id: 'Demand',
      fixedCount: 1,
      recipes: [{ id: 'Demand:r', rates: { M: -1 } }],
    },
    {
      id: 'Producer',
      recipes: [{ id: 'Producer:r', rates: { M: 1 } }],
    },
  ],
  boundaries: [{ material: 'M' }],
};
const buildOrImport = solveMinMax(buildOrImportGraph);
const producerEdge = buildOrImport.edges.find((edge) => edge.driver === 'Producer' && edge.material === 'M');
const materialExternal = buildOrImport.externals.find((external) => external.material === 'M');
check('建筑 0–1 与外部输入 1–0 的完整目标相同 → underdetermined',
  buildOrImport.status === 'underdetermined', buildOrImport);
check('不得用当前顶点的“连续规模总和”把 Producer 误钉为 1',
  buildOrImport.scales.find((scale) => scale.driver === 'Producer')?.determined === false
    && producerEdge?.determined === false
    && near(producerEdge.range?.min ?? Number.NaN, 0)
    && near(producerEdge.range?.max ?? Number.NaN, 1)
    && materialExternal?.determined === false,
  {
    scales: buildOrImport.scales,
    edges: rangeSnapshot(buildOrImport),
    externals: buildOrImport.externals,
  });

console.log('\n⑦ drivers / boundaries 反序');
for (const [label, cheapPenalty, expensivePenalty] of [
  ['唯一最优', 0.001, 0.1],
  ['真实同成本', 0.01, 0.01],
] as const) {
  const forward = solveMinMax(routeGraph(cheapPenalty, expensivePenalty));
  const reversed = solveMinMax(routeGraph(cheapPenalty, expensivePenalty, true));
  check(`${label}：反序不改变状态`, forward.status === reversed.status, {
    forward: forward.status,
    reversed: reversed.status,
  });
  check(`${label}：反序不改变逐边 determined / range`,
    JSON.stringify(rangeSnapshot(forward)) === JSON.stringify(rangeSnapshot(reversed)), {
      forward: rangeSnapshot(forward),
      reversed: rangeSnapshot(reversed),
    });
}

console.log('\n⑧ fastProbe 数值契约');
const full = solveMinMax(routeGraph(0.001, 0.1));
const probe = solveMinMax(routeGraph(0.001, 0.1), { fastProbe: true });
check('fastProbe 与完整求解返回同一个最优数值点',
  JSON.stringify(numericSnapshot(full)) === JSON.stringify(numericSnapshot(probe)), {
    full: numericSnapshot(full),
    probe: numericSnapshot(probe),
  });

console.log('\n⑨ 高动态唯一最优面的顺序稳定性');
// This custom-driver graph has a unique optimum, but two non-basic reduced
// costs are small relative to the largest coefficient.  Numeric solve once
// classified a real zero as a free direction only after driver reversal,
// suppressing otherwise valid edge values as "multiple solutions".
const highDynamicFaceA = [
  [3343329.8999354267, -8.148590567323401e-7, 3.54146405978709e-7, -3.1704679605280465e-6],
  [87676708.51017709, 1.8551122388746556e-8, -1025.1823062518654, -140.46103897569452],
];
const highDynamicFaceB = [2644703726.1438017, 69355627506.11398];
const highDynamicFaceGraph = (reverseDrivers = false, reverseMaterials = false): Graph => {
  const materialOrder = reverseMaterials ? [1, 0] : [0, 1];
  const variables: Graph['drivers'] = highDynamicFaceA[0].map((_, column) => ({
    id: `FaceX${column}`,
    recipes: [{
      id: `face-x${column}`,
      rates: Object.fromEntries(materialOrder.map((row) => [
        `FaceM${row}`,
        highDynamicFaceA[row][column],
      ])),
    }],
  }));
  const fixed: Graph['drivers'] = materialOrder.map((row) => ({
    id: `FaceF${row}`,
    fixedCount: 1,
    recipes: [{ id: `face-f${row}`, rates: { [`FaceM${row}`]: -highDynamicFaceB[row] } }],
  }));
  const drivers = [...variables, ...fixed];
  return { drivers: reverseDrivers ? drivers.reverse() : drivers, boundaries: [] };
};
const highDynamicFaceResults: SolveResult[] = [];
for (const reverseDrivers of [false, true]) for (const reverseMaterials of [false, true]) {
  const result = solveMinMax(
    highDynamicFaceGraph(reverseDrivers, reverseMaterials),
    { exactVerification: false },
  );
  highDynamicFaceResults.push(result);
  check(`高动态数值范围波动不隐藏主解（${reverseDrivers ? '逆驱动' : '正驱动'}，${reverseMaterials ? '逆物料' : '正物料'}）`,
    result.status !== 'conflict'
      && result.verification?.complete === true
      && result.scales.every((scale) => Number.isFinite(scale.value))
      && result.edges.every((edge) => Number.isFinite(edge.value))
      && [...result.scales, ...result.edges].every((quantity) => (
        quantity.indeterminateReason !== 'verification-incomplete'
          && quantity.indeterminateReason !== 'numeric-range-unavailable'
      ))
      && [...result.scales, ...result.edges].filter((quantity) => !quantity.determined)
        .every((quantity) => quantity.indeterminateReason === 'multiple-solutions'),
    { status: result.status, values: numericSnapshot(result), ranges: rangeSnapshot(result) });
}
check('高动态唯一最优解的发布数值不受顺序影响',
  highDynamicFaceResults.every((result) => (
    JSON.stringify(numericSnapshot(result)) === JSON.stringify(numericSnapshot(highDynamicFaceResults[0]))
  )), highDynamicFaceResults.map(numericSnapshot));

console.log('\n⑩ 大公共偏置不吞掉真实小范围');
const largeOffsetTie = solveMinMax({
  drivers: [
    { id: 'Offset', fixedCount: 1, recipes: [{ id: 'offset', rates: { M: 1e18 } }] },
    {
      id: 'Choice',
      fixedCount: 1,
      recipes: [
        { id: 'choice-m', rates: { M: 256 } },
        { id: 'choice-n', rates: { N: 256 } },
      ],
    },
  ],
  boundaries: [{ material: 'M', penalty: 0 }, { material: 'N', penalty: 0 }],
}, { exactVerification: false });
const largeOffsetM = largeOffsetTie.externals.find((external) => external.material === 'M');
check('1e18 公共量上真实的 256 单位同优范围仍保留',
  largeOffsetTie.status === 'underdetermined'
    && largeOffsetM?.determined === false
    && near(largeOffsetM.range?.min ?? Number.NaN, -1e18 - 256)
    && near(largeOffsetM.range?.max ?? Number.NaN, -1e18),
  largeOffsetTie);

console.log('\n⑪ 小自由方向乘大可行区间仍是大范围');
const tinyDirectionLargeRange = solveMinMax({
  drivers: [{
    id: 'HugeChoice',
    fixedCount: 1e18,
    recipes: [
      { id: 'base', rates: { M: 1 } },
      { id: 'slightly-higher', rates: { M: 1.00000001 } },
    ],
  }],
  boundaries: [{ material: 'M', penalty: 0, penaltyIn: 0 }],
}, { exactVerification: false });
const hugeChoiceEdge = tinyDirectionLargeRange.edges.find((edge) => (
  edge.driver === 'HugeChoice' && edge.material === 'M'
));
const hugeChoiceExternal = tinyDirectionLargeRange.externals.find((external) => external.material === 'M');
check('低于旧正交容差的方向不能吞掉累计约 1e10 的真实范围',
  tinyDirectionLargeRange.status === 'underdetermined'
    && hugeChoiceEdge?.determined === false
    && hugeChoiceEdge.range != null
    && hugeChoiceEdge.range.max - hugeChoiceEdge.range.min > 1e9
    && hugeChoiceExternal?.determined === false
    && hugeChoiceExternal.range != null
    && hugeChoiceExternal.range.max - hugeChoiceExternal.range.min > 1e9,
  tinyDirectionLargeRange);

console.log('\n⑫ 有限大数不能被目标锁归一化成 Infinity');
const finiteObjectiveLock = solveMinMax({
  drivers: [{
    id: 'FiniteHuge',
    fixedCount: 1e305,
    recipes: [
      { id: 'blocked', rates: { Closed: 1 } },
      { id: 'run', rates: { M: 1 }, priority: 1 },
    ],
  }],
  boundaries: [{ material: 'M', penalty: 0, penaltyIn: 0, importPriority: 5 }],
}, { exactVerification: false });
check('1e305 有限固定量保留可用结果，不因内部目标缩放假冲突',
  finiteObjectiveLock.status === 'determined'
    && finiteObjectiveLock.verification?.complete === true
    && finiteObjectiveLock.scales.find((scale) => scale.recipe === 'blocked')?.value === 0
    && finiteObjectiveLock.scales.find((scale) => scale.recipe === 'run')?.value === 1e305
    && finiteObjectiveLock.externals.find((external) => external.material === 'M')?.value === -1e305,
  finiteObjectiveLock);

console.log(failures === 0
  ? '\n最优面回归全部通过 ✅'
  : `\n${failures} 项最优面回归失败 ❌`);
if (failures > 0) process.exit(1);
