import { strict as assert } from 'node:assert';
import { rocketProviderIdForEngine, ROCKET_CALCULATION_PROVIDER_IDS } from '../../data/rocketEngineModels';
import { ROCKET_ENGINES } from '../../data/rocketCatalog';
import { processes, processesConsuming, processesProducing } from '../../data/processes';
import { rocketProcessId, rocketTravelMaterialId } from '../../data/rocketIdentity';
import { materialDiscoveryExclusionReason, materialPlacementIntents } from './materialCapabilities';

assert.equal(processes.filter((process) => process.kind === 'rocket').length, 8);
for (const engine of ROCKET_ENGINES) {
  const identity = { providerId: rocketProviderIdForEngine(engine.id), processId: rocketProcessId(engine.id), entityId: engine.id };
  const distance = rocketTravelMaterialId(engine.id);
  assert.ok(materialDiscoveryExclusionReason({ ...identity, direction: 'input', materialId: engine.fuelId }));
  assert.ok(materialDiscoveryExclusionReason({ ...identity, direction: 'input', materialId: 'OrbitalResearchDatabank' }));
  assert.equal(materialDiscoveryExclusionReason({ ...identity, direction: 'output', materialId: distance }), undefined);
  for (const materialId of ['Fertilizer', 'OxyRock', 'LiquidOxygen']) {
    assert.equal(!!materialDiscoveryExclusionReason({ ...identity, direction: 'input', materialId }), engine.requiresOxidizer);
  }
  assert.equal(materialDiscoveryExclusionReason({ ...identity, direction: 'input', materialId: distance }), undefined);
  assert.equal(materialDiscoveryExclusionReason({ ...identity, direction: 'output', materialId: 'Water' }), undefined);
  assert.equal(materialDiscoveryExclusionReason({ ...identity, direction: 'input', materialId: 'Diamond' }), undefined);
  assert.equal(materialDiscoveryExclusionReason({ ...identity, providerId: 'static-recipe', direction: 'input', materialId: engine.fuelId }), undefined);
  assert.ok(!processesConsuming(engine.fuelId).some((process) => process.kind === 'rocket'));
  assert.ok(!processesProducing(distance).some((process) => process.kind === 'rocket'));
  assert.ok(!materialPlacementIntents(engine.fuelId, 'input').some((intent) => (ROCKET_CALCULATION_PROVIDER_IDS as readonly string[]).includes(intent.providerId)));
  assert.equal(materialPlacementIntents(distance, 'output').length, 1);
  assert.equal(materialPlacementIntents(distance, 'output')[0]!.process.entityId, engine.id);
}
console.log('Rocket material discovery: all 8 assembly entries retained; rated resource ports explicitly excluded; each engine travel resource has its exact assembly source; unexpected ports remain unclassified.');
