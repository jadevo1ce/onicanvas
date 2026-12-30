// 固定边界的原单位输入、旧数值兼容、保存恢复与严格可行性必须同时成立。
import { isDeepStrictEqual } from 'node:util';
import { flowToGs } from '../data/database';
import { flowToGsWithSource } from '../data/flowSource';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import { compareRational, negateRational, rationalFromIntegers, rationalFromNumber } from '../explain/core/rational';
import { useStore } from '../store';
import { solveIntMinMax, solveMinMax, type Graph } from '@engine-test/linsolve';
import { storeToLinear } from '../calculation/integration/store-bridge';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const near = (value: number | undefined, expected: number, tolerance = 1e-9) => (
  value != null && Number.isFinite(value) && Math.abs(value - expected) <= tolerance
);
const st = () => useStore.getState();

for (const [materialId, processId, amount, scale, expectedLimit] of [
  ['Diamond', 'cr:RockCrusher_I_Urchin_O_Diamond', 100, 1 / 45, -500n],
  ['UrchinMeat', 'cr:SushiBar_I_Urchin_O_UrchinMeat', 7200, 1 / 24, -5n],
] as const) {
  for (const withSource of [false, true]) {
    st().resetCanvas();
    st().setAutoSolve(false);
    const output = st().addMaterialNode(materialId, { x: 800, y: 0 });
    st().addSourceProcess(output, processId);
    const input = st().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'Urchin');
    if (!input) throw new Error('Missing Urchin input');
    st().addSourceProcess(input.id, 'p:UrchinPlant');
    const plant = st().nodes.find((node) => node.data.kind === 'process' && node.data.processId === 'p:UrchinPlant');
    const machine = st().nodes.find((node) => node.data.kind === 'process' && node.data.processId === processId);
    if (!plant || !machine) throw new Error('Missing Urchin chain');
    st().setPlantConfig(plant.id, { ...DEFAULT_PLANT_CONFIG, output: 'crop' });
    const { value, source } = flowToGsWithSource(materialId, amount);
    const pin = { mode: 'pin' as const, value, ...(withSource ? { source } : {}) };
    st().setExternalPort(output, pin);
    st().calculateNow({ exactVerification: true });
    const boundary = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph.boundaries
      .find((entry) => entry.material === output);
    check(`${materialId}${withSource ? '原单位' : '旧数值'}边界不改数值，只有完整来源才投影精确界`,
      value === flowToGs(materialId, amount)
        && boundary?.minExport === value
        && (withSource
          ? boundary.exactLimit != null && compareRational(boundary.exactLimit, rationalFromIntegers(expectedLimit, 3n)!) === 0
          : boundary?.exactLimit == null), boundary);
    const settled = () => st().solveTrace.status === 'determined'
      && st().solveTrace.verification?.complete === true
      && st().conflict == null && st().solveIncomplete == null
      && near(st().solveTrace.processes[plant.id]?.actualScale, 16)
      && near(st().solveTrace.processes[machine.id]?.actualScale, scale)
      && near(st().balance.find((entry) => entry.nodeId === input.id)?.flow, flowToGs('Urchin', 1));
    check(`${materialId}${withSource ? '原单位' : '旧数值'}都完整验证16株及正确机器利用率`, settled(), st().solveTrace);
    const saved = st().exportCanvas();
    st().resetCanvas();
    st().setAutoSolve(false);
    st().importCanvas(saved);
    st().calculateNow({ exactVerification: true });
    const restored = st().nodes.find((node) => node.id === output)?.data;
    check(`${materialId}${withSource ? '原单位' : '旧数值'}导入导出不丢失或臆造来源，不改变16株`,
      settled() && restored?.kind === 'material' && isDeepStrictEqual(restored.externalPort, pin), restored);
    if (materialId === 'Diamond' && withSource) {
      const morePrecise = flowToGsWithSource(materialId, 100 + 2 ** -46);
      st().setExternalPort(output, { mode: 'pin', value: morePrecise.value, source: morePrecise.source });
      st().calculateNow({ exactVerification: true });
      // Every plant supplies 125/12 g/s and the crusher converts 1:1.
      // The two authored targets have the same binary64 g/s projection,
      // but only the first is at most 16 * 125/12. The next integer is
      // feasible, so the excess is pushed to the final product.
      const demand = morePrecise.exactValue;
      check('钻石目标略高于100时按原值证明16株不足，17株足够',
        morePrecise.value === value && morePrecise.source.displayValue !== source.displayValue
          && demand != null && compareRational(demand, rationalFromIntegers(16n * 125n, 12n)!) === 1
          && compareRational(demand, rationalFromIntegers(17n * 125n, 12n)!) === -1
          && st().conflict == null && st().solveIncomplete == null
          && st().solveTrace.verification?.complete === true && st().solveTrace.status === 'determined'
          && st().solveTrace.processes[plant.id]?.actualScale === 17
          && near(st().solveTrace.processes[machine.id]?.actualScale, 17 / 720)
          && near(st().balance.find(entry => entry.nodeId === input.id)?.flow, 17 * 125 / 12)
          && near(st().balance.find(entry => entry.nodeId === output)?.surplus, 17 * 125 / 12 - value),
        st().solveTrace);
      st().setExternalPort(output, pin);
      st().calculateNow({ exactVerification: true });
      check('钻石目标从同一浮点投影改回100时重新求解为16株', settled(), st().solveTrace);
    }
  }
}

// 已知的原单位输入也用于供给上限与公平利用行，而不只用于固定输出。
const sourceSupply: Graph = {
  drivers: [
    { id: 'Large', recipes: [{ id: 'use', rates: { A: -1, ProductA: 1 } }] },
    { id: 'Small', recipes: [{ id: 'use', rates: { B: -1, ProductB: 1 } }] },
  ],
  boundaries: [
    { material: 'A', maxImport: 100 / 0.6, exactLimit: rationalFromIntegers(500n, 3n), maximizeImport: true, importOnly: true },
    { material: 'B', maxImport: 1 / 0.6, exactLimit: rationalFromIntegers(5n, 3n), maximizeImport: true, importOnly: true },
    { material: 'ProductA', exportOnly: true }, { material: 'ProductB', exportOnly: true },
  ],
};
const supplied = solveMinMax(sourceSupply);
check('不同原单位供给的公平利用仍完整认证，按各自上限用满',
  supplied.status === 'determined' && supplied.verification?.complete === true
    && near(supplied.scales.find((entry) => entry.driver === 'Large')?.value, 500 / 3)
    && near(supplied.scales.find((entry) => entry.driver === 'Small')?.value, 5 / 3), supplied);

const decimalInputs = [0.1, 123.45].map((displayValue) => flowToGsWithSource('Diamond', displayValue));
for (const input of decimalInputs) {
  if (!input.exactValue) throw new Error('Missing decimal input source');
  const result = solveMinMax({
    drivers: [{ id: 'Use', recipes: [{ id: 'use', rates: { A: -1, P: 1 } }] }],
    boundaries: [
      { material: 'A', importOnly: true },
      { material: 'P', minExport: input.value, exactLimit: negateRational(input.exactValue), exportOnly: true },
    ],
  });
  check(`普通小数固定输出${input.source.displayValue}保留原单位事实并完整验证`,
    result.status === 'determined' && result.verification?.complete === true
      && near(result.scales[0]?.value, input.value), result);
}
const decimalSupplied = solveMinMax({
  drivers: [
    { id: 'Small', recipes: [{ id: 'use', rates: { A: -1, ProductA: 1 } }] },
    { id: 'Large', recipes: [{ id: 'use', rates: { B: -1, ProductB: 1 } }] },
  ],
  boundaries: [
    ...decimalInputs.map((input, index) => ({
      material: index === 0 ? 'A' : 'B', maxImport: input.value, exactLimit: input.exactValue,
      maximizeImport: true, importOnly: true,
    })),
    { material: 'ProductA', exportOnly: true }, { material: 'ProductB', exportOnly: true },
  ],
});
check('多个普通小数供给的公平利用使用完整原值，两路都能用满并认证',
  decimalSupplied.status === 'determined' && decimalSupplied.verification?.complete === true
    && near(decimalSupplied.scales.find((entry) => entry.driver === 'Small')?.value, decimalInputs[0].value)
    && near(decimalSupplied.scales.find((entry) => entry.driver === 'Large')?.value, decimalInputs[1].value), decimalSupplied);

for (const input of decimalInputs) {
  st().resetCanvas();
  st().setAutoSolve(false);
  const output = st().addMaterialNode('Diamond', { x: 800, y: 0 });
  st().addSourceProcess(output, 'cr:RockCrusher_I_Urchin_O_Diamond');
  const material = st().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'Urchin');
  if (!material) throw new Error('Missing decimal Urchin input');
  st().addSourceProcess(material.id, 'p:UrchinPlant');
  const plant = st().nodes.find((node) => node.data.kind === 'process' && node.data.processId === 'p:UrchinPlant');
  if (!plant) throw new Error('Missing decimal Urchin plant');
  st().setPlantConfig(plant.id, { ...DEFAULT_PLANT_CONFIG, output: 'crop' });
  st().setExternalPort(output, { mode: 'pin', value: input.value, source: input.source });
  st().calculateNow({ exactVerification: true });
  check(`小数输出${input.source.displayValue}可完整完成整数搜索，不会因保留来源而爆黄`,
    st().solveTrace.status === 'determined' && st().solveTrace.verification?.complete === true
      && st().conflict == null && st().solveIncomplete == null
      && near(st().solveTrace.processes[plant.id]?.actualScale, Math.ceil(input.source.displayValue * 16 / 100)),
    st().solveTrace);
}

// 双固定端的真实画布结构：70.07 kg/c 浓盐冰是可用供给，5 kg/c 咸乳是最低需求。
// 整数搜索必须保留两端的原单位事实，并在同一组硬边界内找到 7 株、35 kg/c 咸乳。
const solvePinnedBrineToMilk = (milkDemand: number, pressCount?: number) => {
  st().resetCanvas();
  st().setAutoSolve(false);
  const milk = st().addMaterialNode('Milk', { x: 800, y: 0 });
  st().addSourceProcess(milk, 'cr:MilkPress_I_DewDrip_O_Milk');
  const dew = st().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'DewDrip');
  if (!dew) throw new Error('Missing DewDrip input');
  st().addSourceProcess(dew.id, 'p:DewDripperPlant');
  const plant = st().nodes.find((node) => node.data.kind === 'process' && node.data.processId === 'p:DewDripperPlant');
  const press = st().nodes.find((node) => node.data.kind === 'process'
    && node.data.processId === 'cr:MilkPress_I_DewDrip_O_Milk');
  const brine = st().nodes.find((node) => node.data.kind === 'material' && node.data.materialId === 'BrineIce');
  if (!plant || !press || !brine) throw new Error('Missing BrineIce to Milk chain');
  st().setPlantConfig(plant.id, { ...DEFAULT_PLANT_CONFIG, output: 'crop' });
  const input = flowToGsWithSource('BrineIce', -70.07);
  const output = flowToGsWithSource('Milk', milkDemand);
  if (!input.exactValue || !output.exactValue) throw new Error('Missing pinned flow source');
  st().setExternalPort(brine.id, { mode: 'pin', value: input.value, source: input.source });
  st().setExternalPort(milk, { mode: 'pin', value: output.value, source: output.source });
  if (pressCount != null) {
    st().setProcessCount(press.id, pressCount);

  }
  const graph = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true }).graph;
  const supplyEdge = st().edges.find((edge) => edge.source === brine.id && edge.target === plant.id);
  if (!supplyEdge) throw new Error('Missing BrineIce supply edge');
  st().calculateNow({ exactVerification: true });
  return { milk, brine, plant, press, input, output, graph, supplyEdge };
};

const pinnedChain = solvePinnedBrineToMilk(5);
const pinnedInputBoundary = pinnedChain.graph.boundaries.find((boundary) => boundary.material === pinnedChain.brine.id);
const pinnedOutputBoundary = pinnedChain.graph.boundaries.find((boundary) => boundary.material === pinnedChain.milk);
check('双固定端在整数搜索前保留70.07输入上限和5输出需求的完整来源',
  pinnedInputBoundary?.maxImport === -pinnedChain.input.value
    && pinnedInputBoundary.exactLimit != null
    && compareRational(pinnedInputBoundary.exactLimit, negateRational(pinnedChain.input.exactValue!)!) === 0
    && pinnedOutputBoundary?.minExport === pinnedChain.output.value
    && pinnedOutputBoundary.exactLimit != null
    && compareRational(pinnedOutputBoundary.exactLimit, negateRational(pinnedChain.output.exactValue!)!) === 0,
  { input: pinnedInputBoundary, output: pinnedOutputBoundary });
check('70.07输入与5需求共同驱动7株，生产35咸乳且完整认证',
  st().solveTrace.status === 'determined' && st().solveTrace.verification?.complete === true
    && st().conflict == null && st().solveIncomplete == null
    && near(st().solveTrace.processes[pinnedChain.plant.id]?.actualScale, 7)
    && near((st().balance.find((entry) => entry.nodeId === pinnedChain.milk)?.flow ?? NaN) * 0.6, 35)
    && (st().solveTrace.edges[pinnedChain.supplyEdge.id]?.value ?? Infinity) <= -pinnedChain.input.value,
  st().solveTrace);

const excessiveDemand = solvePinnedBrineToMilk(40);
check('相同70.07输入无法满足40咸乳时仍报告真实冲突',
  st().solveTrace.status === 'conflict' && st().conflict != null
    && st().solveTrace.processes[excessiveDemand.plant.id]?.actualScale == null
    && !st().balance.some((entry) => entry.nodeId === excessiveDemand.milk),
  { trace: st().solveTrace, conflict: st().conflict });

const pressCount = 1 / 128;
const capacityLimited = solvePinnedBrineToMilk(5, pressCount);
check('固定处理量与供给硬上限同时成立',
  st().solveTrace.status === 'determined' && st().solveTrace.verification?.complete === true
    && near(st().solveTrace.processes[capacityLimited.press.id]?.actualScale, pressCount)
    && near((st().balance.find((entry) => entry.nodeId === capacityLimited.milk)?.flow ?? NaN) * 0.6, 7.03125)
    && (st().solveTrace.edges[capacityLimited.supplyEdge.id]?.value ?? Infinity)
      <= -capacityLimited.input.value,
  st().solveTrace);

for (const deficit of [5e-8, 1e-10, Number.EPSILON]) for (const withSource of [false, true]) {
  const maxImport = 1 - deficit;
  const graph: Graph = {
    drivers: [{ id: 'Unit', discrete: true, recipes: [{ id: 'use', rates: { Feed: -1, Product: 1 } }] }],
    boundaries: [
      {
        material: 'Feed', maxImport, maximizeImport: true, importOnly: true,
        ...(withSource ? { exactLimit: rationalFromNumber(maxImport) } : {}),
      },
      { material: 'Product', exportOnly: true },
    ],
  };
  const original = structuredClone(graph);
  const result = solveIntMinMax(graph);
  check(`${withSource ? '完整来源' : '旧数值'}供给距1还差${deficit}时，不得借整数容差补满一台`,
    result.status === 'determined' && result.verification?.complete === true
      && result.scales[0]?.value === 0
      && result.externals.find((entry) => entry.material === 'Feed')?.value === 0
      && result.integerSearch?.complete === true && result.integerSearch.exploredNodes <= 4
      && isDeepStrictEqual(graph, original),
    result);
}

for (const excess of [Number.EPSILON, 5e-7]) {
  const literal: Graph = {
    drivers: [{ id: 'Use', fixedCount: 1, recipes: [{ id: 'use', rates: { M: -(1 + excess) } }] }],
    boundaries: [{ material: 'M', maxImport: 1, importOnly: true }],
  };
  const result = solveMinMax(literal);
  check(`旧数值兼容仍拒绝真实${excess}缺口，不能变成边界容差`,
    result.status === 'underdetermined' && result.verification?.complete === false
      && result.externals.every((entry) => !entry.determined && entry.indeterminateReason === 'verification-incomplete'),
    result);
}

const underflowSupply = solveMinMax({
  drivers: [{ id: 'Use', recipes: [{ id: 'use', rates: { A: -1, P: 1 } }] }],
  boundaries: [
    { material: 'A', maxImport: 0, exactLimit: rationalFromIntegers(1n, 1n << 1075n), maximizeImport: true, importOnly: true },
    { material: 'P', exportOnly: true },
  ],
});
check('未支持的源上限即使浮点值为零，也不能用于推导下游确定零流量',
  underflowSupply.status === 'underdetermined' && underflowSupply.verification?.complete === false
    && underflowSupply.scales.every((entry) => !entry.determined && entry.indeterminateReason === 'verification-incomplete')
    && underflowSupply.edges.every((entry) => !entry.determined && entry.indeterminateReason === 'verification-incomplete')
    && underflowSupply.externals.every((entry) => !entry.determined && entry.indeterminateReason === 'verification-incomplete'),
  underflowSupply);

const independentlySupplied = solveMinMax({
  drivers: [
    { id: 'Use', recipes: [{ id: 'use', rates: { A: -1, P: 1 } }] },
    { id: 'GoodSupply', fixedCount: 1, recipes: [{ id: 'source', rates: { N: 2 } }] },
    { id: 'GoodUse', recipes: [{ id: 'use', rates: { N: -1 } }] },
    // Z 没有消费者，Bridge=0 是原始守恒事实，不依赖未支持边界的替代值。
    { id: 'Bridge', recipes: [{ id: 'bridge', rates: { A: 1, N: -1, Z: 1 } }] },
  ],
  boundaries: [
    { material: 'A', maxImport: 0, exactLimit: rationalFromIntegers(1n, 1n << 1075n), importOnly: true },
    { material: 'P', exportOnly: true },
  ],
});
check('超预算源边界的待验证状态不会越过原始硬零，污染独立健康链',
  independentlySupplied.verification?.complete === false
    && independentlySupplied.scales.find((entry) => entry.driver === 'Use')?.indeterminateReason === 'verification-incomplete'
    && independentlySupplied.scales.find((entry) => entry.driver === 'GoodUse')?.determined === true
    && independentlySupplied.scales.find((entry) => entry.driver === 'GoodUse')?.value === 2
    && independentlySupplied.scales.find((entry) => entry.driver === 'Bridge')?.determined === true
    && independentlySupplied.scales.find((entry) => entry.driver === 'Bridge')?.value === 0
    && independentlySupplied.verification.issues.every((issue) => !issue.driverIds.includes('GoodUse')),
  independentlySupplied);

st().resetCanvas();
st().setAutoSolve(false);
const left = st().addMaterialNode('Diamond', { x: 0, y: 0 });
const right = st().addMaterialNode('Diamond', { x: 200, y: 0 });
const originalInput = flowToGsWithSource('Diamond', 100);
const distinctInput = flowToGsWithSource('Diamond', 100 + 2 ** -46);
st().setExternalPort(left, { mode: 'pin', value: originalInput.value, source: originalInput.source });
st().setExternalPort(right, { mode: 'pin', value: distinctInput.value, source: distinctInput.source });
st().mergeMaterialNodes(left, right);
check('相同g/s数值但不同原始固定值不能静默合并丢失约束',
  st().nodes.some((node) => node.id === left) && st().nodes.some((node) => node.id === right));
st().setExternalPort(right, { mode: 'pin', value: originalInput.value, source: originalInput.source });
st().mergeMaterialNodes(left, right);
check('原始固定事实也完全相同的节点仍可正常合并',
  st().nodes.some((node) => node.id === left) && !st().nodes.some((node) => node.id === right));

if (failures > 0) throw new Error(`${failures} boundary source checks failed`);
console.log('\n固定边界来源与旧数值兼容全部通过 ✅');
