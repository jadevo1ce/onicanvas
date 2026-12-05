import { rocketEngineById, rocketModuleById } from './rocketCatalog';
import type { RocketConfig } from './rocketModel';

type FuelStorage = 'integrated-gas' | 'integrated-solid' | 'integrated-liquid' | 'external-liquid' | 'integrated-radbolt';

function engineModel<const Id extends string>(providerId: Id, engineId: string, fuelStorage: FuelStorage) {
  const engine = rocketEngineById.get(engineId);
  if (!engine) throw new Error(`Missing rocket engine definition: ${engineId}`);
  return Object.freeze({
    providerId, engine, fuelStorage,
    allowsLiquidFuelTank: fuelStorage === 'integrated-liquid' || fuelStorage === 'external-liquid',
    usesOxidizer: engine.requiresOxidizer,
  });
}

// Each engine has a fixed calculation identity, propulsion resource, storage
// policy and audited constants. Common flight arithmetic is shared separately.
export const carbonDioxideRocketModel = engineModel('rocket-co2', 'CO2Engine', 'integrated-gas');
export const sugarRocketModel = engineModel('rocket-sugar', 'SugarEngine', 'integrated-solid');
export const steamRocketModel = engineModel('rocket-steam', 'SteamEngineCluster', 'integrated-gas');
export const smallPetroleumRocketModel = engineModel('rocket-small-petroleum', 'KeroseneEngineClusterSmall', 'integrated-liquid');
export const petroleumRocketModel = engineModel('rocket-petroleum', 'KeroseneEngineCluster', 'external-liquid');
export const biodieselRocketModel = engineModel('rocket-biodiesel', 'BiodieselEngineCluster', 'external-liquid');
export const radboltRocketModel = engineModel('rocket-radbolt', 'HEPEngine', 'integrated-radbolt');
export const hydrogenRocketModel = engineModel('rocket-hydrogen', 'HydrogenEngineCluster', 'external-liquid');

export const ROCKET_ENGINE_MODELS = Object.freeze([
  carbonDioxideRocketModel, sugarRocketModel, steamRocketModel, smallPetroleumRocketModel,
  petroleumRocketModel, biodieselRocketModel, radboltRocketModel, hydrogenRocketModel,
]);
export type RocketEngineModel = typeof ROCKET_ENGINE_MODELS[number];
export type RocketCalculationProviderId = RocketEngineModel['providerId'];
export const rocketEngineModelById = new Map(ROCKET_ENGINE_MODELS.map((model) => [model.engine.id, model]));
export const ROCKET_CALCULATION_PROVIDER_IDS = Object.freeze(ROCKET_ENGINE_MODELS.map((model) => model.providerId));

export function rocketProviderIdForEngine(engineId: string): RocketCalculationProviderId {
  const model = rocketEngineModelById.get(engineId);
  if (!model) throw new Error(`Unknown rocket engine model: ${engineId}`);
  return model.providerId;
}

export function rocketOxidizerStorage(config: Pick<RocketConfig, 'modules'>): 'solid' | 'liquid' | 'mixed' | 'none' {
  const kinds = new Set(config.modules.map((module) => rocketModuleById.get(module.moduleId)?.storageKind));
  const solid = kinds.has('solid-oxidizer');
  const liquid = kinds.has('liquid-oxidizer');
  return solid && liquid ? 'mixed' : solid ? 'solid' : liquid ? 'liquid' : 'none';
}

/** Apply editor choices atomically with module edits; imports remain available
 * to the domain validator, including legacy mixed-tank or invalid drafts. */
export function resolveRocketPropellants(config: RocketConfig): RocketConfig {
  const model = rocketEngineModelById.get(config.engineId);
  const storage = rocketOxidizerStorage(config);
  return {
    ...config,
    fuelMaterialId: model?.engine.fuelId ?? config.fuelMaterialId,
    oxidizerId: storage === 'liquid' ? 'LiquidOxygen'
      : storage === 'solid' ? config.oxidizerId === 'Fertilizer' ? 'Fertilizer' : 'OxyRock'
        : config.oxidizerId,
  };
}

export function rocketModuleCompatibility(config: RocketConfig, moduleId: string): 'fuel' | 'no-oxidizer' | 'oxidizer-storage' | undefined {
  const model = rocketEngineModelById.get(config.engineId);
  const module = rocketModuleById.get(moduleId);
  if (!model || !module) return undefined;
  if (module.storageKind === 'fuel' && !model.allowsLiquidFuelTank) return 'fuel';
  if (module.storageKind === 'solid-oxidizer' || module.storageKind === 'liquid-oxidizer') {
    if (!model.usesOxidizer) return 'no-oxidizer';
    const storage = rocketOxidizerStorage(config);
    if (storage === 'mixed' || (module.storageKind === 'solid-oxidizer' && storage === 'liquid')
      || (module.storageKind === 'liquid-oxidizer' && storage === 'solid')) return 'oxidizer-storage';
  }
  return undefined;
}
