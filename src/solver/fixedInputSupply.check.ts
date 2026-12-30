// 固定输入语义回归：输入是不可超过的可用量，并在硬约束内严格尽量用满。
import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

let failures = 0;
const near = (a: number, b: number, tolerance = 1e-5) => Math.abs(a - b) <= tolerance;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const scaleOf = (result: SolveResult, driver: string) => result.scales
  .filter((scale) => scale.driver === driver)
  .reduce((sum, scale) => sum + scale.value, 0);
const externalOf = (result: SolveResult, material: string) => result.externals
  .find((external) => external.material === material)?.value ?? 0;

const unitConsumer: Graph['drivers'][number] = {
  id: 'Consumer',
  discrete: true,
  recipes: [{ id: 'Consumer:r', rates: { Feed: -75, Waste: 1 } }],
};

// maxImport 本身仍只是普通资源上限；只有 maximizeImport 才表示玩家的“尽可能使用”。
const capOnly = solveIntMinMax({
  drivers: [unitConsumer],
  boundaries: [{ material: 'Feed', maxImport: 1000, importOnly: true }, { material: 'Waste' }],
});
check('纯输入上限不主动启动过程', near(scaleOf(capOnly, 'Consumer'), 0), scaleOf(capOnly, 'Consumer'));

const supplyTargetGraph: Graph = {
  drivers: [unitConsumer],
  boundaries: [{ material: 'Feed', maxImport: 1000, maximizeImport: true, importOnly: true }, { material: 'Waste' }],
};
const continuous = solveMinMax(supplyTargetGraph);
check('连续解严格用满 1000 输入', near(externalOf(continuous, 'Feed'), 1000), externalOf(continuous, 'Feed'));
const integer = solveIntMinMax(supplyTargetGraph);
check('离散解不超量，13 个过程使用 975',
  near(scaleOf(integer, 'Consumer'), 13) && near(externalOf(integer, 'Feed'), 975),
  { count: scaleOf(integer, 'Consumer'), feed: externalOf(integer, 'Feed') });

const fairSupplies = solveMinMax({
  drivers: [{
    id: 'SharedCapacity',
    capCount: 100,
    recipes: [
      { id: 'use-A', rates: { A: -1, Product: 1 } },
      { id: 'use-B', rates: { B: -1, Product: 1 } },
    ],
  }],
  boundaries: [
    { material: 'A', maxImport: 100, maximizeImport: true, importOnly: true },
    { material: 'B', maxImport: 100, maximizeImport: true, importOnly: true },
    { material: 'Product' },
  ],
});
check('多个固定输入先最大化最低利用率，容量不足时公平分配为 50%/50%',
  near(externalOf(fairSupplies, 'A'), 50) && near(externalOf(fairSupplies, 'B'), 50),
  { a: externalOf(fairSupplies, 'A'), b: externalOf(fairSupplies, 'B') });

const explicitOutputDemand = solveMinMax({
  drivers: [{ id: 'Maker', recipes: [{ id: 'Maker:r', rates: { Raw: -2, Product: 1 } }] }],
  boundaries: [{ material: 'Raw' }, { material: 'Product', minExport: 10 }],
});
check('显式 minExport 仍保持固定输出下限语义',
  near(scaleOf(explicitOutputDemand, 'Maker'), 10) && near(externalOf(explicitOutputDemand, 'Product'), -10),
  explicitOutputDemand);

// 普通 balance 的低优先级只控制“从外部补入”，不能在汇侧抢先把固定供给目标压成 0。
const balancedWaste = solveMinMax({
  drivers: [{ id: 'Processor', recipes: [{ id: 'Processor:r', rates: { Feed: -1, Byproduct: 1 } }] }],
  boundaries: [
    { material: 'Feed', maxImport: 100, maximizeImport: true, importOnly: true },
    { material: 'Byproduct', importPriority: 1 },
  ],
});
check('默认平衡口不会覆盖固定输入利用目标',
  near(scaleOf(balancedWaste, 'Processor'), 100)
  && near(externalOf(balancedWaste, 'Feed'), 100)
  && near(externalOf(balancedWaste, 'Byproduct'), -100),
  balancedWaste);

// 用户存档的最小等价结构：食物比例要求 F=1.2W，而纤维→泥土闭环要求 F=0.3125W。
// 不开平衡断点时唯一可行解确实是 0；泥土设 balance 后应推动水输入，并在整数分支中找到 23+27=50 株。
const savedGraphDrivers: Graph['drivers'] = [
  { id: 'Wheat', discrete: true, recipes: [{ id: 'Wheat:r', rates: { Water: -20, Dirt: -5, Seed: 10 } }] },
  { id: 'Flower', discrete: true, recipes: [{ id: 'Flower:r', rates: { Water: -20, Fruit: 5, Fiber: 16 } }] },
  { id: 'FoodPress', recipes: [{ id: 'FoodPress:r', rates: { Seed: -50, Fruit: -30, Cake: 1 } }] },
  { id: 'Compost', recipes: [{ id: 'Compost:r', rates: { Fiber: -1, Dirt: 1 } }] },
];
const waterSupply = { material: 'Water', maxImport: 1000, maximizeImport: true, importOnly: true } as const;
const closed = solveMinMax({
  drivers: savedGraphDrivers,
  boundaries: [waterSupply, { material: 'Cake' }],
});
check('比例不相容的闭环不会违反物料守恒，最大可用输入为 0',
  closed.status !== 'conflict' && near(externalOf(closed, 'Water'), 0),
  closed);

const autoOverflow = solveIntMinMax({
  drivers: savedGraphDrivers,
  boundaries: [waterSupply, { material: 'Cake' }],
});
check('最终供给求解会为唯一占优的泥土盈余推导仅输出余量口',
  autoOverflow.status !== 'conflict'
  && near(scaleOf(autoOverflow, 'Wheat'), 23)
  && near(scaleOf(autoOverflow, 'Flower'), 27)
  && near(externalOf(autoOverflow, 'Water'), 1000)
  && near(externalOf(autoOverflow, 'Dirt'), -317),
  {
    status: autoOverflow.status,
    wheat: scaleOf(autoOverflow, 'Wheat'),
    flower: scaleOf(autoOverflow, 'Flower'),
    water: externalOf(autoOverflow, 'Water'),
    dirt: externalOf(autoOverflow, 'Dirt'),
  });
check('自动余量严格只出不进，不会把其他闭合中间物当作免费来源',
  autoOverflow.externals
    .filter((external) => ['Dirt', 'Seed', 'Fruit', 'Fiber'].includes(external.material))
    .every((external) => external.value <= 1e-6),
  autoOverflow.externals);

const ambiguousOverflow = solveIntMinMax({
  drivers: [
    // 即使存在整数搜索，也不能把“没有唯一断点”误当成普通需求图而同时开放 A/B。
    { id: 'AmbiguousSource', discrete: true, recipes: [{ id: 'AmbiguousSource:r', rates: { Feed: -1, A: 1, B: 1 } }] },
    { id: 'AtoB', recipes: [{ id: 'AtoB:r', rates: { A: -1, B: 1 } }] },
    { id: 'BtoA', recipes: [{ id: 'BtoA:r', rates: { B: -1, A: 1 } }] },
  ],
  boundaries: [{ material: 'Feed', maxImport: 1000, maximizeImport: true, importOnly: true }],
});
check('多个完全等价的内部余量点不会被随机猜成自动断点',
  near(externalOf(ambiguousOverflow, 'Feed'), 0)
  && ambiguousOverflow.externals.every((external) => !['A', 'B'].includes(external.material)),
  ambiguousOverflow.externals);

// 分支本身可能因为间接副产物缺少余量口而冲突。此时可以淘汰该分支，但不能用“开放所有
// spill”的普通需求图回退，顺带替固定供给图猜出本来歧义的 A/B 断点。
const fallbackMustNotOpenAmbiguousSupply: Graph = {
  drivers: [
    { id: 'AmbiguousSource', recipes: [{ id: 'AmbiguousSource:r', rates: { Feed: -1, A: 1, B: 1 } }] },
    { id: 'AtoB', recipes: [{ id: 'AtoB:r', rates: { A: -1, B: 1 } }] },
    { id: 'BtoA', recipes: [{ id: 'BtoA:r', rates: { B: -1, A: 1 } }] },
    {
      id: 'FixedRouter',
      fixedCount: 2,
      recipes: [
        { id: 'FixedRouter:main', rates: { Main: 1, Byproduct: 1 } },
        { id: 'FixedRouter:idle', rates: { IdleWaste: 1 } },
      ],
    },
    {
      id: 'Preferred',
      discrete: true,
      edgePriority: { Product: 9 },
      recipes: [{ id: 'Preferred:r', rates: { Main: -1, Product: 1 } }],
    },
    {
      id: 'Fallback',
      edgePriority: { Product: 1 },
      recipes: [{ id: 'Fallback:r', rates: { FallbackRaw: -1, Product: 1 } }],
    },
    {
      id: 'ByproductBackup',
      recipes: [{ id: 'ByproductBackup:r', rates: { BackupRaw: -1, Byproduct: 1 } }],
    },
    {
      id: 'ByproductUse',
      fixedCount: 1.2,
      recipes: [{ id: 'ByproductUse:r', rates: { Byproduct: -1, Used: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 1000, maximizeImport: true, importOnly: true },
    { material: 'IdleWaste' },
    { material: 'FallbackRaw' },
    { material: 'BackupRaw' },
    { material: 'Product', minExport: 1.2 },
    { material: 'Used' },
  ],
};
const protectedFallback = solveIntMinMax(fallbackMustNotOpenAmbiguousSupply);
check('分支冲突回退不会顺带开放固定供给的歧义断点',
  protectedFallback.status !== 'conflict'
  && near(externalOf(protectedFallback, 'Feed'), 0)
  && protectedFallback.externals.every((external) => !['A', 'B'].includes(external.material)),
  protectedFallback);

const unrelatedConflictMustNotOpenAmbiguousSupply = solveIntMinMax({
  drivers: [
    { id: 'AmbiguousSource', recipes: [{ id: 'AmbiguousSource:r', rates: { Feed: -1, A: 1, B: 1 } }] },
    { id: 'AtoB', recipes: [{ id: 'AtoB:r', rates: { A: -1, B: 1 } }] },
    { id: 'BtoA', recipes: [{ id: 'BtoA:r', rates: { B: -1, A: 1 } }] },
    { id: 'FixedLeaf', fixedCount: 1, recipes: [{ id: 'FixedLeaf:r', rates: { Waste: 1 } }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 1000, maximizeImport: true, importOnly: true },
  ],
});
check('无关固定节点冲突不会一次性开放固定供给的全部歧义断点',
  near(externalOf(unrelatedConflictMustNotOpenAmbiguousSupply, 'Feed'), 0)
  && unrelatedConflictMustNotOpenAmbiguousSupply.externals
    .every((external) => !['A', 'B'].includes(external.material)),
  unrelatedConflictMustNotOpenAmbiguousSupply);

const upstreamCutMustNotFakeSupplyUse = solveIntMinMax({
  drivers: [
    { id: 'Source', recipes: [{ id: 'Source:r', rates: { Feed: -1, X: 1.2 } }] },
    { id: 'B', discrete: true, recipes: [{ id: 'B:r', rates: { X: -1, Y: 1 } }] },
    { id: 'C', fixedCount: 1.6, recipes: [{ id: 'C:r', rates: { Y: -1, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 2, maximizeImport: true, importOnly: true },
    { material: 'Product' },
  ],
});
check('整数向下取整不会在已选最深供给断点的上游提前截流',
  upstreamCutMustNotFakeSupplyUse.status !== 'conflict'
  && near(scaleOf(upstreamCutMustNotFakeSupplyUse, 'B'), 2)
  && near(externalOf(upstreamCutMustNotFakeSupplyUse, 'Feed'), 5 / 3)
  && near(externalOf(upstreamCutMustNotFakeSupplyUse, 'X'), 0)
  && near(externalOf(upstreamCutMustNotFakeSupplyUse, 'Y'), -0.4),
  upstreamCutMustNotFakeSupplyUse);

const floorMustLeaveSupplyUnused = solveIntMinMax({
  drivers: [
    { id: 'Source', recipes: [{ id: 'Source:r', rates: { Feed: -1, X: 1.2 } }] },
    { id: 'B', discrete: true, recipes: [{ id: 'B:r', rates: { X: -1, Y: 1 } }] },
    { id: 'C', recipes: [{ id: 'C:r', rates: { Y: -1, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 2, maximizeImport: true, importOnly: true },
    { material: 'Product', minExport: 1.6 },
  ],
});
check('供给链整数向下取整后会留下未用供给，而不是新开上游排放口假装用满',
  floorMustLeaveSupplyUnused.status !== 'conflict'
  && near(scaleOf(floorMustLeaveSupplyUnused, 'B'), 2)
  && near(externalOf(floorMustLeaveSupplyUnused, 'Feed'), 5 / 3)
  && near(externalOf(floorMustLeaveSupplyUnused, 'X'), 0)
  && near(externalOf(floorMustLeaveSupplyUnused, 'Y'), 0),
  floorMustLeaveSupplyUnused);

const fixedUpstreamMustKeepRealSurplus = solveIntMinMax({
  drivers: [
    {
      id: 'FixedSource',
      fixedCount: 1,
      recipes: [{ id: 'FixedSource:r', rates: { Feed: -1, X: 1.6 } }],
    },
    { id: 'B', discrete: true, recipes: [{ id: 'B:r', rates: { X: -1, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 1, maximizeImport: true, importOnly: true },
    { material: 'Product', minExport: 1 },
  ],
});
check('用户固定的上游规模无法缩减时，整数余量仍保留真实只出端口',
  fixedUpstreamMustKeepRealSurplus.status !== 'conflict'
  && near(scaleOf(fixedUpstreamMustKeepRealSurplus, 'B'), 1)
  && near(externalOf(fixedUpstreamMustKeepRealSurplus, 'Feed'), 1)
  && near(externalOf(fixedUpstreamMustKeepRealSurplus, 'X'), -0.6),
  fixedUpstreamMustKeepRealSurplus);

const cleanupMustNotCreateExternalInput = solveIntMinMax({
  drivers: [
    {
      id: 'Source',
      recipes: [{ id: 'Source:r', rates: { Feed: -1, X: 1.6, Required: 1 } }],
    },
    {
      id: 'B',
      discrete: true,
      edgePriority: { X: 9 },
      recipes: [{ id: 'B:r', rates: { X: -1, Product: 1 } }],
    },
    {
      id: 'AuxiliarySink',
      edgePriority: { X: 1 },
      recipes: [{ id: 'AuxiliarySink:r', rates: { X: -1, Fuel: -1, Waste: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 1, maximizeImport: true, importOnly: true },
    { material: 'Required', minExport: 1 },
    { material: 'Product', minExport: 1 },
    { material: 'Fuel', importPriority: 1 },
    { material: 'Waste' },
  ],
});
check('关闭临时余量口若会新增外部输入，则保留余量而不启动外补消费者',
  cleanupMustNotCreateExternalInput.status !== 'conflict'
  && near(scaleOf(cleanupMustNotCreateExternalInput, 'B'), 1)
  && near(scaleOf(cleanupMustNotCreateExternalInput, 'AuxiliarySink'), 0)
  && near(externalOf(cleanupMustNotCreateExternalInput, 'Fuel'), 0)
  && near(externalOf(cleanupMustNotCreateExternalInput, 'X'), -0.6),
  cleanupMustNotCreateExternalInput);

const cleanupCanReduceSupplyInsteadOfAddingExternalInput = solveIntMinMax({
  drivers: [
    {
      id: 'Source',
      recipes: [{ id: 'Source:r', rates: { Feed: -1, X: 1.6, Required: 1 } }],
    },
    {
      id: 'B',
      discrete: true,
      edgePriority: { X: 9 },
      recipes: [{ id: 'B:r', rates: { X: -1, Product: 1 } }],
    },
    {
      id: 'AuxiliarySink',
      edgePriority: { X: 1 },
      recipes: [{ id: 'AuxiliarySink:r', rates: { X: -1, Fuel: -1, Waste: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 1, maximizeImport: true, importOnly: true },
    { material: 'Required', minExport: 0.5 },
    { material: 'Product', minExport: 1 },
    { material: 'Fuel', importPriority: 1 },
    { material: 'Waste' },
  ],
});
check('可以少用固定供给关闭余量口时，不被无约束试解的外补假路径误导',
  cleanupCanReduceSupplyInsteadOfAddingExternalInput.status !== 'conflict'
  && near(scaleOf(cleanupCanReduceSupplyInsteadOfAddingExternalInput, 'B'), 1)
  && near(scaleOf(cleanupCanReduceSupplyInsteadOfAddingExternalInput, 'Source'), 0.625)
  && near(scaleOf(cleanupCanReduceSupplyInsteadOfAddingExternalInput, 'AuxiliarySink'), 0)
  && near(externalOf(cleanupCanReduceSupplyInsteadOfAddingExternalInput, 'Feed'), 0.625)
  && near(externalOf(cleanupCanReduceSupplyInsteadOfAddingExternalInput, 'Fuel'), 0)
  && near(externalOf(cleanupCanReduceSupplyInsteadOfAddingExternalInput, 'X'), 0),
  cleanupCanReduceSupplyInsteadOfAddingExternalInput);

const namedChain = (upstream: string, downstream: string): Graph => ({
  drivers: [
    {
      id: 'FixedSource',
      fixedCount: 1,
      recipes: [{ id: 'FixedSource:r', rates: { Feed: -1, [upstream]: 1 } }],
    },
    {
      id: 'Convert',
      recipes: [{ id: 'Convert:r', rates: { [upstream]: -1, [downstream]: 1 } }],
    },
    {
      id: 'D',
      discrete: true,
      recipes: [{ id: 'D:r', rates: { [upstream]: -1, [downstream]: -1, Product: 1 } }],
    },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 1, maximizeImport: true, importOnly: true },
    { material: 'Product' },
  ],
});
const namedForward = solveIntMinMax(namedChain('Z', 'A'));
const namedReverse = solveIntMinMax(namedChain('A', 'Z'));
check('多余量口按供给链深度清理，材料改名后仍把真实余量保留在最下游',
  near(externalOf(namedForward, 'Z'), 0)
  && near(externalOf(namedForward, 'A'), -1)
  && near(externalOf(namedReverse, 'A'), 0)
  && near(externalOf(namedReverse, 'Z'), -1),
  { namedForward, namedReverse });

const dirtBalancedGraph: Graph = {
  drivers: savedGraphDrivers,
  boundaries: [waterSupply, { material: 'Dirt', importPriority: 1 }, { material: 'Cake' }],
};
const dirtBalancedContinuous = solveMinMax(dirtBalancedGraph);
check('泥土平衡后连续解用满水输入',
  dirtBalancedContinuous.status !== 'conflict' && near(externalOf(dirtBalancedContinuous, 'Water'), 1000),
  dirtBalancedContinuous);
const dirtProbe = solveMinMax(dirtBalancedGraph, { fastProbe: true });
check('轻量候选探测与完整连续求解返回同一个最优供给点',
  near(externalOf(dirtProbe, 'Water'), externalOf(dirtBalancedContinuous, 'Water'))
  && near(scaleOf(dirtProbe, 'Wheat'), scaleOf(dirtBalancedContinuous, 'Wheat'))
  && near(scaleOf(dirtProbe, 'Flower'), scaleOf(dirtBalancedContinuous, 'Flower')),
  { probe: dirtProbe, full: dirtBalancedContinuous });
const dirtBalancedInteger = solveIntMinMax(dirtBalancedGraph);
check('整数分支选择更高利用组合：小麦 23、毛刺花 27、水 1000',
  dirtBalancedInteger.status !== 'conflict'
  && near(scaleOf(dirtBalancedInteger, 'Wheat'), 23)
  && near(scaleOf(dirtBalancedInteger, 'Flower'), 27)
  && near(externalOf(dirtBalancedInteger, 'Water'), 1000),
  {
    status: dirtBalancedInteger.status,
    wheat: scaleOf(dirtBalancedInteger, 'Wheat'),
    flower: scaleOf(dirtBalancedInteger, 'Flower'),
    water: externalOf(dirtBalancedInteger, 'Water'),
  });

// 同步画布求解不应为大图逐物质穷举：超过 12 个候选时保持严格结果，交给可见诊断。
const manyCandidateRatesA: Record<string, number> = { Feed: -1 };
const manyCandidateRatesB: Record<string, number> = { Product: 1 };
for (let index = 0; index < 13; index++) {
  manyCandidateRatesA[`M${index}`] = 1;
  manyCandidateRatesB[`M${index}`] = index === 0 ? -0.5 : -1;
}
const cappedCandidateAudit = solveIntMinMax({
  drivers: [
    { id: 'ManyOutputs', recipes: [{ id: 'ManyOutputs:r', rates: manyCandidateRatesA }] },
    { id: 'ManyInputs', recipes: [{ id: 'ManyInputs:r', rates: manyCandidateRatesB }] },
  ],
  boundaries: [
    { material: 'Feed', maxImport: 1000, maximizeImport: true, importOnly: true },
    { material: 'Product' },
  ],
});
check('余量候选超过同步探测上限时不做全节点穷举或擅自选择',
  near(externalOf(cappedCandidateAudit, 'Feed'), 0)
  && cappedCandidateAudit.externals.every((external) => !external.material.startsWith('M')),
  cappedCandidateAudit.externals);

console.log(failures === 0 ? '\n固定输入供给语义回归全部通过 ✅' : `\n固定输入供给语义回归 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
