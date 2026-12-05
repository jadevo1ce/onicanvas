import type { ResearchReactorNodeConfig } from '../types';

export const RESEARCH_REACTOR_ID = 'NuclearReactor';
export const RESEARCH_REACTOR_PROCESS_ID = 'b:NuclearReactor#thermal';

// Current local Assembly-CSharp.dll (NuclearReactorConfig / Reactor).
export const RESEARCH_REACTOR_FUEL_CAPACITY_KG = 180;
export const RESEARCH_REACTOR_REACTION_MASS_TARGET_KG = 60;
export const RESEARCH_REACTOR_FUEL_CONSUMPTION_KG_S = 1 / 60;
export const RESEARCH_REACTOR_WASTE_MASS_MULTIPLIER = 100;
export const RESEARCH_REACTOR_REACTION_STRENGTH_KDTU_KG_S = 100;
export const RESEARCH_REACTOR_COOLANT_BATCH_KG = 30;
export const RESEARCH_REACTOR_COOLANT_CAPACITY_KG = 90;
export const RESEARCH_REACTOR_COOLANT_PIPE_LIMIT_KG_S = 10;
export const RESEARCH_REACTOR_COOLANT_OUTPUT_TEMP_C = 400;
export const RESEARCH_REACTOR_WASTE_DUMP_KG = 100;
export const RESEARCH_REACTOR_MAX_VENT_PRESSURE_KG = 150;
export const RESEARCH_REACTOR_MELTDOWN_TEMP_C = 2726.85;

// Water is stable in liquid pipes from -0.65°C through 99.35°C in the current
// element dump. ONI has no latent-heat term, so the coolant ledger can use the
// same SHC across Water -> Steam.
export const RESEARCH_REACTOR_WATER_MIN_TEMP_C = -0.65;
export const RESEARCH_REACTOR_WATER_MAX_TEMP_C = 99.35;
export const RESEARCH_REACTOR_WATER_SHC = 4.179;

export const RESEARCH_REACTOR_FUEL_RATE_G_S =
  RESEARCH_REACTOR_FUEL_CONSUMPTION_KG_S * 1000;
export const RESEARCH_REACTOR_WASTE_RATE_G_S =
  RESEARCH_REACTOR_FUEL_RATE_G_S * RESEARCH_REACTOR_WASTE_MASS_MULTIPLIER;
export const RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S =
  RESEARCH_REACTOR_REACTION_MASS_TARGET_KG
  * RESEARCH_REACTOR_REACTION_STRENGTH_KDTU_KG_S;

export const DEFAULT_RESEARCH_REACTOR_NODE_CONFIG: Required<ResearchReactorNodeConfig> = {
  mode: 'heat',
  coolantInputTempC: 25,
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function normalizeResearchReactorNodeConfig(
  config: ResearchReactorNodeConfig = {},
): Required<ResearchReactorNodeConfig> {
  return {
    mode: config.mode === 'coolant' ? 'coolant' : 'heat',
    coolantInputTempC: Number.isFinite(config.coolantInputTempC)
      ? clamp(
        Number(config.coolantInputTempC),
        RESEARCH_REACTOR_WATER_MIN_TEMP_C,
        RESEARCH_REACTOR_WATER_MAX_TEMP_C,
      )
      : DEFAULT_RESEARCH_REACTOR_NODE_CONFIG.coolantInputTempC,
  };
}

export type ResearchReactorPort = {
  materialId: string;
  rate: number;
  temperatureC?: number;
};

export type ResearchReactorNodePorts = {
  inputs: ResearchReactorPort[];
  outputs: ResearchReactorPort[];
  meta: {
    config: Required<ResearchReactorNodeConfig>;
    fuelRateGs: number;
    wasteRateGs: number;
    directHeatKDTUPerS: number;
    coolantFlowGs: number;
    coolantOutputTempC: number;
  };
};

/**
 * Planning ledger for a continuously fueled, full 60 kg reaction core.
 *
 * heat:
 *   The coolant channel is abstracted as Heat. Nuclear Waste remains a mass
 *   byproduct without a fixed temperature because its temperature is stateful.
 *
 * coolant:
 *   Water flow is the ideal steady flow that can absorb the full 6000 kDTU/s
 *   while heating from the selected inlet temperature to the 400°C vent
 *   threshold. The emitted superheated Water immediately becomes Steam.
 */
export function researchReactorNodePorts(
  config: ResearchReactorNodeConfig = {},
): ResearchReactorNodePorts {
  const cfg = normalizeResearchReactorNodeConfig(config);
  const coolantFlowGs = cfg.mode === 'coolant'
    ? RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S
      / (RESEARCH_REACTOR_WATER_SHC * (RESEARCH_REACTOR_COOLANT_OUTPUT_TEMP_C - cfg.coolantInputTempC))
      * 1000
    : 0;
  return {
    inputs: [
      { materialId: 'EnrichedUranium', rate: RESEARCH_REACTOR_FUEL_RATE_G_S },
      ...(cfg.mode === 'coolant'
        ? [{ materialId: 'Water', rate: coolantFlowGs, temperatureC: cfg.coolantInputTempC }]
        : []),
    ],
    outputs: [
      { materialId: 'NuclearWaste', rate: RESEARCH_REACTOR_WASTE_RATE_G_S },
      ...(cfg.mode === 'coolant'
        ? [{ materialId: 'Steam', rate: coolantFlowGs, temperatureC: RESEARCH_REACTOR_COOLANT_OUTPUT_TEMP_C }]
        : [{ materialId: 'Heat', rate: RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S }]),
    ],
    meta: {
      config: cfg,
      fuelRateGs: RESEARCH_REACTOR_FUEL_RATE_G_S,
      wasteRateGs: RESEARCH_REACTOR_WASTE_RATE_G_S,
      directHeatKDTUPerS: RESEARCH_REACTOR_DIRECT_HEAT_KDTU_S,
      coolantFlowGs,
      coolantOutputTempC: RESEARCH_REACTOR_COOLANT_OUTPUT_TEMP_C,
    },
  };
}
