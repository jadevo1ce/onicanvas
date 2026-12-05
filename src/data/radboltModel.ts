import type { RadboltGeneratorConfig } from '../types';

export const HIGH_ENERGY_PARTICLE_ID = 'HighEnergyParticle';
export const HIGH_ENERGY_PARTICLE_NAME = '辐射粒子';
export const RADBOLT_GENERATOR_ID = 'HighEnergyParticleSpawner';
export const RADBOLT_GENERATOR_PROCESS_ID = `b:${RADBOLT_GENERATOR_ID}#radiation`;
export const MANUAL_RADBOLT_GENERATOR_ID = 'ManualHighEnergyParticleSpawner';
export const MANUAL_RADBOLT_URANIUM_RECIPE_ID = 'ManualHighEnergyParticleSpawner_I_UraniumOre_O_DepletedUranium';
export const MANUAL_RADBOLT_ENRICHED_RECIPE_ID = 'ManualHighEnergyParticleSpawner_I_EnrichedUranium_O_DepletedUranium';
export const DIAMOND_PRESS_ID = 'DiamondPress';
export const DIAMOND_PRESS_RECIPE_ID = 'DiamondPress_I_RefinedCarbon_O_Diamond';
export const DIAMOND_PRESS_PROCESS_ID = `cr:${DIAMOND_PRESS_RECIPE_ID}`;

export const RADBOLT_RADS_PER_PARTICLE_PER_CYCLE = 10;
export const RADBOLT_GENERATOR_DEFAULT_RADS_PER_CYCLE = 4000;
export const RADBOLT_MAX_HAZARD_RADS_PER_CYCLE = 4000;
export const RADBOLT_GENERATOR_STORAGE_CAPACITY = 500;
export const RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MIN = 50;
export const RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MAX = 500;
export const RADBOLT_GENERATOR_MIN_POWER_W = 60;
export const RADBOLT_GENERATOR_MAX_POWER_W = 480;
export const RADBOLT_GENERATOR_POWER_PER_RAD_PER_SECOND = 286;

export const MANUAL_RADBOLT_RECIPE_SECONDS = 40;
export const MANUAL_RADBOLT_ACTIVE_RADIATION_RADS_PER_CYCLE = 120;
export const MANUAL_RADBOLT_ACTIVE_RADIATION_RADIUS_CELLS = 3;
export const MANUAL_RADBOLT_POWER_W = 0;
export const MANUAL_RADBOLT_HEAT_KDTU_PER_S = 0;

export type ManualRadboltRecipeSpec = {
  id: string;
  fuelMaterialId: 'UraniumOre' | 'EnrichedUranium';
  fuelKg: number;
  depletedUraniumKg: number;
  radbolts: number;
  seconds: number;
};

export const MANUAL_RADBOLT_RECIPES: readonly ManualRadboltRecipeSpec[] = [
  {
    id: MANUAL_RADBOLT_URANIUM_RECIPE_ID,
    fuelMaterialId: 'UraniumOre',
    fuelKg: 1,
    depletedUraniumKg: 0.5,
    radbolts: 5,
    seconds: MANUAL_RADBOLT_RECIPE_SECONDS,
  },
  {
    id: MANUAL_RADBOLT_ENRICHED_RECIPE_ID,
    fuelMaterialId: 'EnrichedUranium',
    fuelKg: 1,
    depletedUraniumKg: 0.8,
    radbolts: 25,
    seconds: MANUAL_RADBOLT_RECIPE_SECONDS,
  },
] as const;

const manualRadboltRecipeById = new Map(MANUAL_RADBOLT_RECIPES.map((recipe) => [recipe.id, recipe]));

export const DIAMOND_PRESS_RECIPE_SECONDS = 80;
export const DIAMOND_PRESS_POWER_W = 240;
export const DIAMOND_PRESS_REFINED_CARBON_KG = 100;
export const DIAMOND_PRESS_DIAMOND_KG = 100;
export const DIAMOND_PRESS_RADBOLTS = 1000;
export const DIAMOND_PRESS_STORAGE_CAPACITY = 2000;

const KG_CYCLE_TO_GS = 1000 / 600; // count 也按「个/周期」复用统一内部速率通道。

export type RadboltPort = { materialId: string; rate: number };
export type NormalizedRadboltGeneratorConfig = { radiationRadsPerCycle: number };

export const DEFAULT_RADBOLT_GENERATOR_CONFIG: NormalizedRadboltGeneratorConfig = {
  radiationRadsPerCycle: RADBOLT_GENERATOR_DEFAULT_RADS_PER_CYCLE,
};

export function normalizeRadboltGeneratorConfig(config: Partial<RadboltGeneratorConfig> = {}): NormalizedRadboltGeneratorConfig {
  const raw = config.radiationRadsPerCycle ?? RADBOLT_GENERATOR_DEFAULT_RADS_PER_CYCLE;
  const radiationRadsPerCycle = Number.isFinite(raw) ? Math.max(0, raw) : RADBOLT_GENERATOR_DEFAULT_RADS_PER_CYCLE;
  return { radiationRadsPerCycle };
}

export function radboltCountToInternalRate(countPerCycle: number): number {
  return countPerCycle * KG_CYCLE_TO_GS;
}

export function manualRadboltRecipeSpec(recipeId: string): ManualRadboltRecipeSpec | undefined {
  return manualRadboltRecipeById.get(recipeId);
}

export function manualRadboltParticlePort(recipeId: string): (RadboltPort & {
  radboltsPerBatch: number;
  radboltsPerCycle: number;
  seconds: number;
}) | undefined {
  const recipe = manualRadboltRecipeSpec(recipeId);
  if (!recipe) return undefined;
  const radboltsPerCycle = (recipe.radbolts / recipe.seconds) * 600;
  return {
    materialId: HIGH_ENERGY_PARTICLE_ID,
    rate: radboltCountToInternalRate(radboltsPerCycle),
    radboltsPerBatch: recipe.radbolts,
    radboltsPerCycle,
    seconds: recipe.seconds,
  };
}

export function radboltsPerCycleFromRadiation(radiationRadsPerCycle: number): number {
  return Math.max(0, radiationRadsPerCycle / RADBOLT_RADS_PER_PARTICLE_PER_CYCLE);
}

export function radboltGeneratorPowerW(radiationRadsPerCycle: number): number {
  if (!Number.isFinite(radiationRadsPerCycle) || radiationRadsPerCycle <= 0) return 0;
  return Math.min(
    RADBOLT_GENERATOR_MAX_POWER_W,
    Math.max(
      RADBOLT_GENERATOR_MIN_POWER_W,
      (radiationRadsPerCycle / 600) * RADBOLT_GENERATOR_POWER_PER_RAD_PER_SECOND,
    ),
  );
}

export function radboltGeneratorPorts(config: Partial<RadboltGeneratorConfig> = {}): {
  inputs: RadboltPort[];
  outputs: RadboltPort[];
  meta: {
    radiationRadsPerCycle: number;
    radboltsPerCycle: number;
    radboltsPerSecond: number;
    powerW: number;
    storageCapacity: number;
    launchThresholdMin: number;
    launchThresholdMax: number;
  };
} {
  const cfg = normalizeRadboltGeneratorConfig(config);
  const radboltsPerCycle = radboltsPerCycleFromRadiation(cfg.radiationRadsPerCycle);
  return {
    inputs: [],
    outputs: [{ materialId: HIGH_ENERGY_PARTICLE_ID, rate: radboltCountToInternalRate(radboltsPerCycle) }],
    meta: {
      radiationRadsPerCycle: cfg.radiationRadsPerCycle,
      radboltsPerCycle,
      radboltsPerSecond: radboltsPerCycle / 600,
      powerW: radboltGeneratorPowerW(cfg.radiationRadsPerCycle),
      storageCapacity: RADBOLT_GENERATOR_STORAGE_CAPACITY,
      launchThresholdMin: RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MIN,
      launchThresholdMax: RADBOLT_GENERATOR_LAUNCH_THRESHOLD_MAX,
    },
  };
}

export function diamondPressPorts(): {
  inputs: RadboltPort[];
  outputs: RadboltPort[];
  meta: {
    seconds: number;
    refinedCarbonKg: number;
    diamondKg: number;
    radbolts: number;
    radboltsPerCycle: number;
    storageCapacity: number;
  };
} {
  const refinedCarbonRate = (DIAMOND_PRESS_REFINED_CARBON_KG * 1000) / DIAMOND_PRESS_RECIPE_SECONDS;
  const diamondRate = (DIAMOND_PRESS_DIAMOND_KG * 1000) / DIAMOND_PRESS_RECIPE_SECONDS;
  const radboltsPerCycle = (DIAMOND_PRESS_RADBOLTS / DIAMOND_PRESS_RECIPE_SECONDS) * 600;
  return {
    inputs: [
      { materialId: 'RefinedCarbon', rate: refinedCarbonRate },
      { materialId: HIGH_ENERGY_PARTICLE_ID, rate: radboltCountToInternalRate(radboltsPerCycle) },
    ],
    outputs: [{ materialId: 'Diamond', rate: diamondRate }],
    meta: {
      seconds: DIAMOND_PRESS_RECIPE_SECONDS,
      refinedCarbonKg: DIAMOND_PRESS_REFINED_CARBON_KG,
      diamondKg: DIAMOND_PRESS_DIAMOND_KG,
      radbolts: DIAMOND_PRESS_RADBOLTS,
      radboltsPerCycle,
      storageCapacity: DIAMOND_PRESS_STORAGE_CAPACITY,
    },
  };
}
