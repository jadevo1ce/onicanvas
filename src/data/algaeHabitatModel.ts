import type { AlgaeHabitatConfig } from '../types';

export const ALGAE_HABITAT_ID = 'AlgaeHabitat';
export const ALGAE_HABITAT_PROCESS_ID = 'b:AlgaeHabitat#0';

export const ALGAE_HABITAT_ALGAE_G_S = 30;
export const ALGAE_HABITAT_WATER_G_S = 300;
export const ALGAE_HABITAT_OXYGEN_G_S = 40;
export const ALGAE_HABITAT_LIT_OXYGEN_MULTIPLIER = 1.1;
export const ALGAE_HABITAT_DIRTY_WATER_G_S = 290.33336;
export const ALGAE_HABITAT_CARBON_DIOXIDE_G_S = 0.3333333;
export const ALGAE_HABITAT_MIN_OUTPUT_TEMPERATURE_C = 30;
export const ALGAE_HABITAT_DIRTY_WATER_STORAGE_KG = 360;

export const DEFAULT_ALGAE_HABITAT_CONFIG: Readonly<Required<AlgaeHabitatConfig>> = {
  lit: false,
  ambientCO2: false,
};

export function normalizeAlgaeHabitatConfig(
  config: Partial<AlgaeHabitatConfig> | undefined,
): Required<AlgaeHabitatConfig> {
  return {
    lit: config?.lit === true,
    ambientCO2: config?.ambientCO2 === true,
  };
}

export function algaeHabitatPorts(config: Partial<AlgaeHabitatConfig> = {}) {
  const normalized = normalizeAlgaeHabitatConfig(config);
  const inputs = [
    { materialId: 'Algae', rate: ALGAE_HABITAT_ALGAE_G_S },
    { materialId: 'Water', rate: ALGAE_HABITAT_WATER_G_S },
  ];
  if (normalized.ambientCO2) {
    inputs.push({ materialId: 'CarbonDioxide', rate: ALGAE_HABITAT_CARBON_DIOXIDE_G_S });
  }
  return {
    inputs,
    outputs: [
      {
        materialId: 'Oxygen',
        rate: ALGAE_HABITAT_OXYGEN_G_S * (normalized.lit ? ALGAE_HABITAT_LIT_OXYGEN_MULTIPLIER : 1),
      },
      { materialId: 'DirtyWater', rate: ALGAE_HABITAT_DIRTY_WATER_G_S },
    ],
    meta: {
      config: normalized,
      minimumOutputTemperatureC: ALGAE_HABITAT_MIN_OUTPUT_TEMPERATURE_C,
      dirtyWaterStorageCapacityKg: ALGAE_HABITAT_DIRTY_WATER_STORAGE_KG,
    },
  };
}
