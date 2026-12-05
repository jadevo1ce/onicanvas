import { strict as assert } from 'node:assert';
import { ROCKET_ENGINES } from './rocketCatalog';
import { defaultRocketConfig, createRocketModuleInstance, rocketStats } from './rocketModel';
import {
  ROCKET_ENGINE_MODELS, resolveRocketPropellants, rocketModuleCompatibility, rocketProviderIdForEngine,
} from './rocketEngineModels';
import { processById } from './processes';
import { builtInCalculationProviders, evaluateProcessCalculation } from '../calculation/providers/registry';
import { rocketCalculationProviderForEngine } from '../calculation/providers/rocket';

const module = createRocketModuleInstance;
const near = (actual: number, expected: number) => assert(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
// Independently calculated full-load examples: engine + required tanks + solo nosecone.
const examples = [
  ['CO2Engine', 'CarbonDioxide', 5, 23 / 6, 6],
  ['SugarEngine', 'Sucrose', 8, 16 / 6, 6],
  ['SteamEngineCluster', 'Steam', 8, 1.5, 10],
  ['KeroseneEngineClusterSmall', 'Petroleum', 9, 3.1, 10],
  ['KeroseneEngineCluster', 'Petroleum', 15, 3, 10],
  ['BiodieselEngineCluster', 'RefinedLipid', 15, 31 / 17, 13],
  ['HEPEngine', 'HighEnergyParticle', 8, 4.25, 20],
  ['HydrogenEngineCluster', 'LiquidHydrogen', 15, 55 / 17, 16],
] as const;

assert.equal(new Set(ROCKET_ENGINE_MODELS.map((model) => model.providerId)).size, 8);
for (const [engineId, fuelId, height, speed, range] of examples) {
  const engine = ROCKET_ENGINES.find((engine) => engine.id === engineId)!;
  const config = resolveRocketPropellants({ ...defaultRocketConfig(engineId), pilotSkill: 0, fuelMaterialId: 'Water', modules: [
    ...(engine.fuelCapacity === 0 ? [module('LiquidFuelTankCluster')] : []),
    ...(engine.requiresOxidizer ? [module('SmallOxidizerTank')] : []), module('HabitatModuleSmall'),
  ] });
  const stats = rocketStats(config);
  assert.equal(config.fuelMaterialId, fuelId, `${engineId} fixes its own fuel`);
  assert(stats.valid, JSON.stringify(stats.diagnostics));
  assert.equal(stats.height, height);
  near(stats.speedHexPerCycle, speed);
  assert.equal(stats.rangeHex, range);
  const proc = processById.get(`rocket:${engineId}`)!;
  assert.equal(proc.calculation.providerId, rocketProviderIdForEngine(engineId));
  assert.equal(evaluateProcessCalculation(proc, { rocket: config }).providerId, rocketProviderIdForEngine(engineId));
  const provider = rocketCalculationProviderForEngine(engineId);
  assert.equal(provider.normalize({}).rocket.engineId, engineId, 'An empty config defaults to this model, not CO2');
  const otherEngine = engineId === 'CO2Engine' ? 'SugarEngine' : 'CO2Engine';
  assert.throws(() => provider.normalize({ rocket: defaultRocketConfig(otherEngine) }), /another engine/);
  assert.equal(rocketModuleCompatibility(config, 'SmallOxidizerTank'), engine.requiresOxidizer ? undefined : 'no-oxidizer');
}
assert.throws(() => builtInCalculationProviders.get('rocket'), /./, 'The former generic provider is no longer registered');

const base = defaultRocketConfig('KeroseneEngineCluster');
const liquid = resolveRocketPropellants({ ...base, modules: [module('OxidizerTankLiquidCluster')] });
assert.equal(liquid.oxidizerId, 'LiquidOxygen');
assert.equal(rocketModuleCompatibility(liquid, 'SmallOxidizerTank'), 'oxidizer-storage');
const solid = resolveRocketPropellants({ ...liquid, modules: [module('SmallOxidizerTank')] });
assert.equal(solid.oxidizerId, 'OxyRock', 'Replacing liquid storage with solid storage changes the resource automatically');
assert.equal(rocketModuleCompatibility(solid, 'OxidizerTankLiquidCluster'), 'oxidizer-storage');
const fertilizer = resolveRocketPropellants({ ...solid, oxidizerId: 'Fertilizer', modules: [
  module('SmallOxidizerTank', 'a'), module('OxidizerTankCluster', 'b'),
] });
assert.equal(fertilizer.oxidizerId, 'Fertilizer', 'Adding another compatible tank retains the chosen solid oxidizer');
assert.deepEqual(fertilizer.modules.map((instance) => instance.instanceId), ['a', 'b']);
assert.equal(rocketModuleCompatibility(defaultRocketConfig('CO2Engine'), 'LiquidFuelTankCluster'), 'fuel');
assert.equal(rocketModuleCompatibility(defaultRocketConfig('KeroseneEngineClusterSmall'), 'LiquidFuelTankCluster'), undefined);
console.log('Rocket engine models: eight independent providers and hand-calculated examples, fixed fuels, inferred tank resources, single-oxidizer compatibility.');
