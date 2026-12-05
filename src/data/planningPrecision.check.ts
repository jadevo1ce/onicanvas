import { plants } from './database';
import { planningMassRate } from './planningPrecision';
import { DEFAULT_PLANT_CONFIG, plantPorts } from './plantModel';

const assert = {
  ok(value: boolean) { if (!value) throw new Error('Planning precision assertion failed'); },
  equal(actual: unknown, expected: unknown) {
    if (actual !== expected) throw new Error(`Expected ${expected}, got ${actual}`);
  },
  throws(run: () => unknown) {
    try { run(); } catch { return; }
    throw new Error('Invalid catalog number should be rejected');
  },
};

assert.equal(planningMassRate(16.6666679).amountPerCycleKg, 10);
assert.equal(planningMassRate(8.333334).amountPerCycleKg, 5);
assert.equal(planningMassRate(108.333336).amountPerCycleKg, 65);
assert.equal(planningMassRate(116.666664).amountPerCycleKg, 70);
assert.equal(planningMassRate(0).rateGs, 0);
assert.equal(planningMassRate(-16.6666679).amountPerCycleKg, -10);
assert.equal(planningMassRate(16.6667).amountPerCycleKg, 10.00002);
assert.throws(() => planningMassRate(NaN));
assert.throws(() => planningMassRate(Infinity));

// Relative precision must preserve legitimate small flows at every magnitude.
for (const raw of [1e-100, 1e-20, 0.00000123456789, 1.23456789, 1e15, 1e100]) {
  const planned = planningMassRate(raw);
  assert.ok(planned.rateGs > 0 && Number.isFinite(planned.rateGs));
  assert.ok(Math.abs(planned.rateGs / raw - 1) <= 5.00001e-7);
  assert.equal(planningMassRate(planned.rateGs).amountPerCycleKg, planned.amountPerCycleKg);
}

// Audit every catalog mass-rate entry, including explicit wild rates.
let checked = 0;
for (const plant of plants as Array<{
  irrigation?: Array<{ rate_g_s: number }>;
  fertilization?: Array<{ rate_g_s: number }>;
  gasConsumption?: Array<{ rate_g_s: number; wildRate_g_s?: number }>;
}>) {
  for (const entry of [...(plant.irrigation ?? []), ...(plant.fertilization ?? []), ...(plant.gasConsumption ?? [])]) {
    const wildRate = (entry as { wildRate_g_s?: number }).wildRate_g_s;
    for (const raw of [entry.rate_g_s, ...(wildRate == null ? [] : [wildRate])]) {
      const planned = planningMassRate(raw).rateGs;
      assert.ok(raw === 0 ? planned === 0 : Math.abs(planned / raw - 1) <= 5.00001e-7);
      checked++;
    }
  }
}

const mutated = plantPorts('BasicSingleHarvestPlant', { ...DEFAULT_PLANT_CONFIG, mutation: 'rottenHeaps' });
assert.equal(mutated.inputs.find((port) => port.materialId === 'Dirt')?.rate, 25);
const forest = plantPorts('ForestTree', { ...DEFAULT_PLANT_CONFIG, wild: false });
assert.equal(forest.inputs.find((port) => port.materialId === 'DirtyWater')?.rate, 70 * 1000 / 600);
console.log(`规划精度检查通过：${checked}项目录流量、微量保留、倍率顺序与乔木树特殊路径 ✅`);
