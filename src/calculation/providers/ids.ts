import { ROCKET_CALCULATION_PROVIDER_IDS } from '../../data/rocketEngineModels';

export const CALCULATION_PROVIDER_IDS = Object.freeze([
  'static-recipe',
  'electrobank',
  'electrobank-explosion',
  'manual-work',
  'manual-generator',
  'robot-energy',
  'critter',
  'plant',
  'geyser',
  'thermal-transition',
  'temperature-change',
  'duplicant',
  'duplicant-facility',
  'bionic',
  'sap-tree',
  'radbolt-generator',
  'algae-habitat',
  'ice-machine',
  'data-miner',
  'fluid-pump',
  'steam-turbine',
  'research-reactor',
  'geothermal-heat-pump',
  'liquid-tepidizer',
  'heat-transfer',
  'farm-station',
  'power-control-station',
  'egg-transform',
  ...ROCKET_CALCULATION_PROVIDER_IDS,
] as const);

export type BuiltInCalculationProviderId = typeof CALCULATION_PROVIDER_IDS[number];

export const CALCULATION_PROVIDER_ID_SET: ReadonlySet<string> = new Set(CALCULATION_PROVIDER_IDS);

export type ProcessCalculationBinding = Readonly<{
  providerId: BuiltInCalculationProviderId;
  /** Stable provider-specific variant, normally the process/recipe id. */
  variantId?: string;
}>;
