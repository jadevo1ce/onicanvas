import { strict as assert } from 'node:assert';
import { defaultCritterEggChances, normalizedCritterEggOverrides, resolveCritterEggChances, supportsCritterEggChances } from './critterEggChances';
import { DEFAULT_CRITTER_CONFIG, critterPorts, critterReproductionCalculation } from './critterModel';
import { critterCalculationProvider } from '../calculation/providers/critter';
import type { CritterConfig } from '../types';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const cfg = (patch: Partial<CritterConfig> = {}): CritterConfig => ({ ...DEFAULT_CRITTER_CONFIG, considerMorphs: true, eggChanceOverrides: {}, ...patch });
assert.ok(supportsCritterEggChances('DivergentBeetle'));
assert.equal(supportsCritterEggChances('Puft'), false);
assert.equal(supportsCritterEggChances('Moo'), false);
assert.equal(supportsCritterEggChances('SeaHorse'), false);
near(defaultCritterEggChances('DivergentBeetle', cfg())[1].weight, 0.02);
near(defaultCritterEggChances('DivergentBeetle', cfg({ provideTending: true, sweetleTendingGrubfruit: true }))[1].weight, 0.1957);
near(defaultCritterEggChances('DivergentBeetle', cfg({ provideTending: false, sweetleTendingGrubfruit: true }))[1].weight, 0.02);

for (const chance of [0, 0.12345, 0.8, 1]) {
  const config = cfg({ eggChanceOverrides: { DivergentWormEgg: chance } });
  const ports = critterPorts('DivergentBeetle', config);
  const reproduction = critterReproductionCalculation('DivergentBeetle', config);
  const rows = resolveCritterEggChances('DivergentBeetle', config);
  near(rows[0].weight, 1 - chance); near(rows[1].weight, chance);
  near(ports.meta.netEggsPerCycle, reproduction.grossEggsPerCycle * (1 - chance) - reproduction.replacementEggsPerCycle);
  const morph = ports.outputs.find((port) => port.materialId === 'DivergentWormEgg')?.rate ?? 0;
  near(morph, reproduction.grossEggsPerCycle * chance * 2 * 1000 / 600);
  const bundle = critterCalculationProvider.evaluate({
    identity: { processId: 'c:DivergentBeetle:Sulfur', kind: 'critter', entityId: 'DivergentBeetle', entityName: 'Sweetle', unitLabel: '只' },
    config: critterCalculationProvider.normalize({ critterId: 'DivergentBeetle', critter: config }),
    gameDataVersion: 'egg-chance-check', activeRecipeIds: [],
  });
  const providerMorph = bundle.visiblePorts.find((port) => port.materialId === 'DivergentWormEgg');
  const value = providerMorph?.playerValue.exact;
  near(value?.kind === 'quantity' ? value.value : 0, reproduction.grossEggsPerCycle * chance);
  if (chance === 1) {
    assert.ok(ports.inputs.some((port) => port.materialId === 'DivergentBeetleEgg'), '100% variants expose an external self-egg deficit');
    assert.ok(!ports.outputs.some((port) => port.materialId === 'DivergentBeetleEgg'));
  }
  const gross = critterPorts('DivergentBeetle', { ...config, eggSelfLoop: false });
  near(gross.inputs.find((port) => port.materialId === 'DivergentBeetleEgg')!.rate, reproduction.replacementEggsPerCycle * 2 * 1000 / 600);
}

const both = resolveCritterEggChances('Hatch', cfg({ eggChanceOverrides: { HatchHardEgg: 0.6, HatchVeggieEgg: 0.3 } }));
near(both.find((row) => row.egg === 'HatchEgg')!.weight, 0.1);
assert.deepEqual(normalizedCritterEggOverrides('Hatch', cfg({ eggChanceOverrides: { HatchHardEgg: 0.8, HatchVeggieEgg: 0.3 } })), {});
assert.deepEqual(normalizedCritterEggOverrides('Hatch', cfg({ eggChanceOverrides: { HatchHardEgg: NaN, OtherEgg: 0.5 } })), {});
near(resolveCritterEggChances('DivergentBeetle', DEFAULT_CRITTER_CONFIG)[1].weight, 0);
// The advanced switch is authoritative even when default/custom probabilities are saved.
const savedOverrides: Record<string, number>[] = [{}, { DivergentWormEgg: 0.8 }];
for (const eggChanceOverrides of savedOverrides) {
  const disabled = cfg({ considerMorphs: false, eggChanceOverrides, provideTending: true, sweetleTendingGrubfruit: true });
  near(resolveCritterEggChances('DivergentBeetle', disabled)[1].weight, 0);
  const ports = critterPorts('DivergentBeetle', disabled);
  assert.ok(!ports.outputs.some((port) => port.materialId === 'DivergentWormEgg'));
  const reproduction = critterReproductionCalculation('DivergentBeetle', disabled);
  near(reproduction.selfProbability, 1);
  near(ports.meta.netEggsPerCycle, reproduction.grossEggsPerCycle - reproduction.replacementEggsPerCycle);
  near(resolveCritterEggChances('DivergentBeetle', { ...disabled, considerMorphs: true })[1].weight,
    'DivergentWormEgg' in eggChanceOverrides ? 0.8 : 0.1957);
}
console.log('Critter egg chances: defaults, overrides, deficits, conservation and provider evidence passed.');
