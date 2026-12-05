// Synthetic fixtures exercise U60 contracts; no runtime catalog values are claimed.
import { plants } from './database';
import { cropProducts } from './plantHarvestProducts';
import { plantPorts, plantCalculationRecord, naturalDropRatio, plantHarvestModeAvailability, PLANT_MUTATIONS } from './plantModel';

function check(name: string, condition: boolean) {
  if (!condition) throw new Error(name);
  console.log(`✅ ${name}`);
}
function near(actual: number, expected: number) {
  return Math.abs(actual - expected) < 1e-9;
}
const legacy = { cropId: 'Dirt', numProduced: 2, cropDuration_s: 600 };
check('legacy single-product fallback', cropProducts(legacy)[0]?.numProduced === 2);
check('explicit empty list overrides legacy crop', cropProducts({ ...legacy, products: [] }).length === 0);
const products = [
  { cropId: 'Dirt', numProduced: 2 },
  { cropId: 'Algae', numProduced: 3 },
  { cropId: 'Dirt', numProduced: 5 },
];
check('normalization preserves native repeated entries', cropProducts({ products }).length === 3);
const fixture: any = {
  id: '__u60_harvest_fixture__', seedId: 'Algae', seedOnHarvest: true,
  produces: { ...legacy, products }, irrigation: [], fertilization: [],
};
plants.push(fixture);
const mutationFixture = { id: '__u60_yield_bonus_fixture__', name: 'test fixture', yieldMult: 2, maturityMult: 1, fertilizerMult: 1, byproduct: { materialId: 'RotPile', amount: 4 } };
PLANT_MUTATIONS.push(mutationFixture);
const rate = (ports: ReturnType<typeof plantPorts>, id: string) => ports.outputs.find((p) => p.materialId === id)?.rate ?? 0;
try {
  const baseline = plantPorts(fixture.id, { wild: false });
  check('all products, with duplicate material summed', baseline.outputs.length === 2 && near(rate(baseline, 'Dirt'), 7 * 1000 / 600) && near(rate(baseline, 'Algae'), 3 * 1000 / 600));
  const duplicate = baseline.outputs.find((p) => p.materialId === 'Dirt')!;
  check('repeated product calculations remain separate', duplicate.calculation.kind === 'parallel-sum' && duplicate.calculation.terms.length === 2);
  const boosted = plantPorts(fixture.id, { wild: false, mutation: 'loadedWithFruit' });
  const terms = boosted.outputs.find((p) => p.materialId === 'Dirt')!.calculation;
  check('one shared YieldFactor on each native product before aggregation', terms.kind === 'parallel-sum' && terms.terms.every((term) => term.kind === 'harvest-output' && term.perHarvestMultiplier === 2));
  check('secondary native product receives same YieldFactor', boosted.outputs.find((p) => p.materialId === 'Algae')?.calculation.kind === 'harvest-output' && near(rate(boosted, 'Dirt') / rate(boosted, 'Algae'), 7 / 3));
  const exuberant = plantPorts(fixture.id, { wild: false, mutation: 'rottenHeaps' });
  check('Exuberant fixed bonus once per harvest, not once per product', near(rate(exuberant, 'RotPile'), 4 * exuberant.meta.harvestPerCycle * 1000 / 600));
  fixture.produces.products = [...products, { cropId: 'RotPile', numProduced: 6 }];
  const combined = plantPorts(fixture.id, { wild: false, mutation: 'rottenHeaps' });
  check('native and BonusCrop same material sum without multiplying bonus', near(rate(combined, 'RotPile'), 10 * combined.meta.harvestPerCycle * 1000 / 600));
  const yieldAndBonus = plantPorts(fixture.id, { wild: false, mutation: mutationFixture.id });
  check('synthetic yield+bonus combination scales native only', near(rate(yieldAndBonus, 'RotPile'), (6 * 2 + 4) * 1000 / 600));
  fixture.produces.products = products;
  const seeds = plantPorts(fixture.id, { wild: false, considerSeeds: true });
  check('seed present as secondary native crop not counted twice', near(rate(seeds, 'Algae'), rate(baseline, 'Algae')));
  const natural = plantPorts(fixture.id, { wild: false, harvestMode: 'natural' });
  check('natural harvest uses all products and shared OldAge wait', near(rate(natural, 'Dirt'), 7 * 1000 / 3000) && near(rate(natural, 'Algae'), 3 * 1000 / 3000));
  check('legacy scalar drop ratio aggregates primary material only', near(naturalDropRatio(fixture.id, { wild: false }), 7 / 5));
  const snapshot = plantCalculationRecord(fixture.id, { wild: false });
  check('parallel output calculation snapshots remain immutable', Object.isFrozen(snapshot.ports.outputs[0].calculation));
  fixture.produces = { ...legacy, products: [] };
  check('empty authoritative list produces no legacy crop', plantPorts(fixture.id, { wild: false }).outputs.length === 0 && naturalDropRatio(fixture.id, { wild: false }) === 0);
  check('empty list does not expose ordinary harvest-mode switch', plantHarvestModeAvailability(fixture.id) === 'unsupported');
  fixture.produces = legacy;
  check('old one-product fixture retains original rate', near(rate(plantPorts(fixture.id, { wild: false }), 'Dirt'), 2 * 1000 / 600));
  fixture.produces = { cropDuration_s: 600, products };
  check('native-only list works without legacy aliases', near(rate(plantPorts(fixture.id, { wild: false }), 'Dirt'), 7 * 1000 / 600) && plantHarvestModeAvailability(fixture.id) === 'switchable');
} finally {
  plants.splice(plants.indexOf(fixture), 1);
  PLANT_MUTATIONS.splice(PLANT_MUTATIONS.indexOf(mutationFixture), 1);
}
