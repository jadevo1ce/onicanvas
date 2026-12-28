import type { IceMachineNodeConfig } from '../types';

export const ICE_MACHINE_ID = 'IceMachine';
export const ICE_MACHINE_PROCESS_ID = 'b:IceMachine#freeze';

export const ICE_MACHINE_WATER_STORAGE_KG = 60;
export const ICE_MACHINE_OUTPUT_STORAGE_KG = 300;
export const ICE_MACHINE_DELIVERY_REFILL_KG = 12;
export const ICE_MACHINE_DELIVERY_MINIMUM_KG = 10;
export const ICE_MACHINE_TARGET_TEMPERATURE_C = -20;
export const ICE_MACHINE_FREEZE_TEMPERATURE_C = -0.65;
export const ICE_MACHINE_HEAT_REMOVAL_KDTU_S = 80;
export const ICE_MACHINE_SELF_HEAT_KDTU_S = 12;
export const ICE_MACHINE_EXHAUST_HEAT_KDTU_S = 4;
export const ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S =
  ICE_MACHINE_SELF_HEAT_KDTU_S + ICE_MACHINE_EXHAUST_HEAT_KDTU_S;
export const ICE_MACHINE_NET_HEAT_DELETION_KDTU_S =
  ICE_MACHINE_HEAT_REMOVAL_KDTU_S - ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S;
export const ICE_MACHINE_POWER_W = 240;

// Current U59 elements.json / Assembly-CSharp.dll values. ONI has no latent heat.
export const WATER_SPECIFIC_HEAT_KDTU_KG_K = 4.179;
export const ICE_SPECIFIC_HEAT_KDTU_KG_K = 2.05;

export const ICE_MACHINE_MIN_INPUT_TEMPERATURE_C = ICE_MACHINE_FREEZE_TEMPERATURE_C;
// Bottled Water can remain liquid through the normal +3 K phase hysteresis.
export const ICE_MACHINE_MAX_INPUT_TEMPERATURE_C = 102.35;

export const DEFAULT_ICE_MACHINE_NODE_CONFIG: Readonly<Required<IceMachineNodeConfig>> = {
  inputTemperatureC: 20,
  outputMaterialId: 'Ice',
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function normalizeIceMachineNodeConfig(
  config: Partial<IceMachineNodeConfig> | undefined,
): Required<IceMachineNodeConfig> {
  return {
    inputTemperatureC: clamp(
      Number.isFinite(config?.inputTemperatureC)
        ? Number(config?.inputTemperatureC)
        : DEFAULT_ICE_MACHINE_NODE_CONFIG.inputTemperatureC,
      ICE_MACHINE_MIN_INPUT_TEMPERATURE_C,
      ICE_MACHINE_MAX_INPUT_TEMPERATURE_C,
    ),
    outputMaterialId: config?.outputMaterialId === 'Snow' ? 'Snow' : 'Ice',
  };
}

/**
 * Heat removed from one kilogram of delivered Water until the selected solid
 * reaches -20 C. IceMachine manually changes the element at Water.lowTemp,
 * bypassing the ordinary 3 K phase hysteresis. There is no latent-heat term.
 */
export function iceMachineCoolingKDTUPerKg(inputTemperatureC: number): number {
  const inputC = normalizeIceMachineNodeConfig({ inputTemperatureC }).inputTemperatureC;
  const liquidCooling = WATER_SPECIFIC_HEAT_KDTU_KG_K
    * Math.max(0, inputC - ICE_MACHINE_FREEZE_TEMPERATURE_C);
  const solidCooling = ICE_SPECIFIC_HEAT_KDTU_KG_K
    * (ICE_MACHINE_FREEZE_TEMPERATURE_C - ICE_MACHINE_TARGET_TEMPERATURE_C);
  return liquidCooling + solidCooling;
}

export function iceMachineNodePorts(config: Partial<IceMachineNodeConfig> = {}) {
  const normalized = normalizeIceMachineNodeConfig(config);
  const coolingKDTUPerKg = iceMachineCoolingKDTUPerKg(normalized.inputTemperatureC);
  const throughputGs = ICE_MACHINE_HEAT_REMOVAL_KDTU_S / coolingKDTUPerKg * 1000;
  const batchSeconds = ICE_MACHINE_WATER_STORAGE_KG / (throughputGs / 1000);
  return {
    inputs: [
      { materialId: 'Water', rate: throughputGs },
    ],
    outputs: [
      {
        materialId: normalized.outputMaterialId,
        rate: throughputGs,
        temperatureC: ICE_MACHINE_TARGET_TEMPERATURE_C,
      },
      // Cooling is already reflected in the solid's temperature and throughput.
      // Only heat released to the room belongs on the canvas Heat network.
      { materialId: 'Heat', rate: ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S },
    ],
    meta: {
      config: normalized,
      throughputGs,
      coolingKDTUPerKg,
      batchSeconds,
      grossHeatRemovalKDTUPerS: ICE_MACHINE_HEAT_REMOVAL_KDTU_S,
      environmentHeatKDTUPerS: ICE_MACHINE_ENVIRONMENT_HEAT_KDTU_S,
      netHeatDeletionKDTUPerS: ICE_MACHINE_NET_HEAT_DELETION_KDTU_S,
      grossCoolingDTUPerJ: ICE_MACHINE_HEAT_REMOVAL_KDTU_S * 1000 / ICE_MACHINE_POWER_W,
      netCoolingDTUPerJ: ICE_MACHINE_NET_HEAT_DELETION_KDTU_S * 1000 / ICE_MACHINE_POWER_W,
    },
  };
}
