import { runtimeStats } from '@engine-test/rt/runtime';
import { flowBranch, flowDomain, flowKernelStats, flowLoop, flowOrder, flowSettlement } from '@engine-test/flow-kernel';
import { solveIntMinMax, type Graph } from '@engine-test/linsolve';
import { withMaterialSurplusBalances } from '@engine-test/material-surplus';

function equal(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`expected ${expected}, got ${actual}`);
}
const same = (a: unknown, b: unknown) => equal(JSON.stringify(a), JSON.stringify(b));
const ok = (value: boolean) => equal(value, true);

const graph: Graph = {
  drivers: [
    { id: 'X', discrete: true, recipes: [{ id: 'x', rates: { A: 1, B: 1, R: -1 } }] },
    { id: 'Y', discrete: true, recipes: [{ id: 'y', rates: { A: 1, B: 2, R: -5 } }] },
  ],
  boundaries: [
    { material: 'A', minExport: 1, exportOnly: true },
    { material: 'B', minExport: 4, exportOnly: true },
    { material: 'R', maxImport: 9, importOnly: true },
  ],
};
const result = solveIntMinMax(graph);
equal(result.integerSearch?.complete, true);
ok(Math.abs(result.scales.find(s => s.driver === 'X')!.value - 2) < 1e-8);
ok(Math.abs(result.scales.find(s => s.driver === 'Y')!.value - 1) < 1e-8);
equal(solveIntMinMax(graph, { maxSearchNodes: 0 }).integerSearch?.complete, false);
const surplus = withMaterialSurplusBalances({
  drivers: [], boundaries: [{ material: 'A', minExport: 7, surplusPolicy: 'hold' }],
}, { ...result, externals: [{ material: 'A', value: -10, determined: true, fixed: false }] }).materialSurplusBalances![0];
equal(surplus.actualExport, 7);
equal(surplus.surplus, 3);
const feed = solveIntMinMax({
  drivers: [6, 3.9999995, 2].map((rate, i) => ({
    id: String(i), discrete: true, recipes: [{ id: 'r' + i, rates: { Feed: -rate, Waste: 1 } }],
  })),
  boundaries: [{ material: 'Feed', maxImport: 10, maximizeImport: true, importOnly: true }, { material: 'Waste' }],
});
equal(feed.integerSearch?.complete, true);
ok(Math.abs(feed.externals.find(e => e.material === 'Feed')!.value - 10) < 1e-8);
const active = process.env.VITE_RATTLE_ONLY !== '0' || process.env.VITE_RATTLE_KERNEL === '1';
const stats = flowKernelStats();
equal(stats.enabled, active);
equal(stats.failures, 0);
equal(stats.branches > 0, active);
equal(runtimeStats().priority.completed > 0, active);
equal(runtimeStats().priority.failures, 0);
equal(stats.settlements > 0, active);
if (active) {
  const keys = Array.from({ length: 11 }, (_, i) => String(i));
  const left: Record<string, number> = Object.fromEntries(keys.map(k => [k, 0]));
  const right = { ...left };
  const tolerance = (_: string, _a: number, _b: number, t: number) => t;
  for (let i = 0; i < 11; i++) {
    left[i] = 0.00000005;
    if (i < 10) left[i + 1] = 1;
    equal(flowOrder(left, right, keys, tolerance, false), 1);
    equal(flowOrder(left, right, keys, tolerance, true), 0);
    left[i] = 0;
    if (i < 10) left[i + 1] = 0;
  }
  equal(flowOrder(left, right, keys.slice(1), tolerance, true), undefined);
  ok(flowKernelStats().choices > 0);
  ok(flowKernelStats().bounds > 0);
  equal(flowBranch({ min: 2, max: 5 }, 'lower', 2), false);
  equal(flowBranch({ min: 2, max: 5 }, 'upper', 2), true);
  equal(flowBranch({}, 'lower', 0), true);
  equal(flowBranch({}, 'upper', 4294967296), undefined);
  equal(flowSettlement(0.1, 0), undefined);
  same(flowSettlement(0xffffffff, 2), { actualExport: 2, surplus: 0xfffffffd });
  same(flowLoop(5072, 700, 625, 100), { preferred: 8, maximum: 67 });
  const water = { base: 5072, produced: 625, consumed: 700, low: 0, high: 5072 };
  same(flowDomain([water], 0, 100), { min: 0, max: 67 });
  equal(flowDomain([{ ...water, high: 0 }], 0, 100), null);
  const pin = { base: 0, produced: 0, consumed: 4, low: -20, high: -20 };
  same(flowDomain([pin], 0, 9), { min: 5, max: 5 });
  equal(flowDomain([pin, { ...water, low: 5000 }], 0, 100), null);
  equal(flowDomain([{ ...pin, base: 0.01 }], 0, 9), undefined);
  equal(flowKernelStats().failures, 0);
} else {
  equal(flowLoop(5072, 700, 625, 100), undefined);
}
console.log('Rattle canvas path', stats);
